'use strict';

const http = require('node:http');
const OpenAI = require('openai');

const PORT = Number(process.env.PORT || 3001);
const GRAFANA_URL = (process.env.GRAFANA_URL || 'http://localhost:3000').replace(/\/+$/, '');
const GRAFANA_USER = process.env.GRAFANA_USERNAME || 'admin';
const GRAFANA_PASS = process.env.GRAFANA_PASSWORD || 'admin';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

const authHeader = 'Basic ' + Buffer.from(`${GRAFANA_USER}:${GRAFANA_PASS}`).toString('base64');

async function grafanaFetch(path) {
  const res = await fetch(`${GRAFANA_URL}${path}`, {
    headers: { Authorization: authHeader, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Grafana ${res.status} on ${path}`);
  }
  return res.json();
}

async function queryPrometheus(promql) {
  try {
    const data = await grafanaFetch(
      `/api/datasources/proxy/uid/prometheus/api/v1/query?query=${encodeURIComponent(promql)}`
    );
    return { ok: true, query: promql, result: (data.data?.result || []).slice(0, 15) };
  } catch (err) {
    return { ok: false, query: promql, error: err.message, result: [] };
  }
}

async function queryLoki(logql, lookbackMinutes) {
  const endNs = BigInt(Date.now()) * 1000000n;
  const startNs = endNs - BigInt(lookbackMinutes) * 60n * 1000000000n;
  try {
    const data = await grafanaFetch(
      `/api/datasources/proxy/uid/loki/loki/api/v1/query_range?query=${encodeURIComponent(logql)}&start=${startNs}&end=${endNs}&limit=25`
    );
    const lines = [];
    for (const stream of data.data?.result || []) {
      const svc = stream.stream?.service_name || 'unknown';
      for (const [ts, line] of stream.values || []) {
        lines.push({ service_name: svc, timestamp_ns: ts, line: line.slice(0, 300) });
      }
    }
    return { ok: true, query: logql, count: lines.length, lines: lines.slice(0, 20) };
  } catch (err) {
    return { ok: false, query: logql, error: err.message, lines: [] };
  }
}

async function queryTempo(service) {
  const q = service && service !== 'all'
    ? `{ resource.service.name="${service}" && status=error }`
    : `{ status=error }`;
  try {
    const data = await grafanaFetch(
      `/api/datasources/proxy/uid/tempo/api/search?q=${encodeURIComponent(q)}&limit=10`
    );
    const traces = (data.traces || []).map((t) => ({
      traceID: t.traceID,
      rootServiceName: t.rootServiceName,
      rootTraceName: t.rootTraceName,
      durationMs: t.durationMs,
    }));
    return { ok: true, query: q, traces };
  } catch (err) {
    return { ok: false, query: q, error: err.message, traces: [] };
  }
}

const INCIDENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'incident_title',
    'severity',
    'affected_microservice',
    'probable_root_cause',
    'supporting_metrics',
    'relevant_trace_ids',
    'relevant_log_evidence',
    'customer_business_impact',
    'recommended_remediation',
    'confidence_level',
    'remaining_uncertainties',
  ],
  properties: {
    incident_title: { type: 'string' },
    severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
    affected_microservice: { type: 'string' },
    probable_root_cause: { type: 'string' },
    supporting_metrics: { type: 'array', items: { type: 'string' } },
    relevant_trace_ids: { type: 'array', items: { type: 'string' } },
    relevant_log_evidence: { type: 'array', items: { type: 'string' } },
    customer_business_impact: { type: 'string' },
    recommended_remediation: { type: 'array', items: { type: 'string' } },
    confidence_level: { type: 'string', enum: ['high', 'medium', 'low'] },
    remaining_uncertainties: { type: 'array', items: { type: 'string' } },
  },
};

async function collectEvidence(lookbackMinutes, service) {
  const [promUp, lokiFaults, tempoErrors] = await Promise.all([
    queryPrometheus('up'),
    queryLoki('{job="docker"} | json | severity=~"warn|warning|error|ERROR|WARN"', lookbackMinutes),
    queryTempo(service),
  ]);
  return { prometheus: promUp, loki: lokiFaults, tempo: tempoErrors };
}

async function analyzeWithOpenAI(evidence) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY environment variable is not set');
  }
  const client = new OpenAI({ apiKey, timeout: 25000 });
  const response = await client.responses.create({
    model: OPENAI_MODEL,
    max_output_tokens: 1200,
    input: [
      {
        role: 'system',
        content:
          'You are a Senior SRE analyzing LocalKart observability telemetry from Grafana (Prometheus, Loki, Tempo). ' +
          'ONLY cite metrics, trace IDs, and log lines present in the provided JSON evidence. Never invent telemetry. ' +
          'Clearly distinguish verified evidence from AI hypotheses, and recommend safe fixes without executing them.',
      },
      {
        role: 'user',
        content: `Analyze this live LocalKart telemetry evidence and produce a structured incident report:\n\n${JSON.stringify(evidence)}`,
      },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: 'incident_report',
        strict: true,
        schema: INCIDENT_SCHEMA,
      },
    },
  });
  return JSON.parse(response.output_text);
}

const HTML_UI = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>LocalKart AI Incident Analyst</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 900px; margin: 2rem auto; padding: 0 1rem; background: #0f172a; color: #e2e8f0; }
    button { background: #f97316; color: #fff; border: 0; padding: 0.7rem 1.2rem; border-radius: 6px; font-weight: 600; cursor: pointer; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .card { background: #1e293b; border-radius: 8px; padding: 1rem 1.25rem; margin-top: 1rem; }
    pre { background: #020617; padding: 0.75rem; border-radius: 6px; overflow-x: auto; font-size: 0.85rem; }
    .badge { display: inline-block; padding: 0.2rem 0.5rem; border-radius: 4px; background: #dc2626; font-size: 0.8rem; text-transform: uppercase; }
  </style>
</head>
<body>
  <h1>LocalKart — AI Incident Analyst</h1>
  <p>Queries live Grafana (Prometheus, Loki, Tempo) and generates a structured OpenAI incident report.</p>
  <button id="btn" onclick="analyze()">Analyze Incident</button>
  <div id="out"></div>
  <script>
    async function analyze() {
      const btn = document.getElementById('btn');
      const out = document.getElementById('out');
      btn.disabled = true;
      out.innerHTML = '<div class="card">Collecting Grafana telemetry and analyzing...</div>';
      try {
        const res = await fetch('/api/analyze-incident', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ lookbackMinutes: 15, service: 'all' }) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Request failed');
        const a = data.ai_analysis;
        out.innerHTML = \`
          <div class="card">
            <span class="badge">\${a.severity}</span> <strong>\${a.incident_title}</strong>
            <p><b>Affected Service:</b> \${a.affected_microservice} | <b>Confidence:</b> \${a.confidence_level}</p>
            <p><b>Probable Root Cause (AI Hypothesis):</b> \${a.probable_root_cause}</p>
            <p><b>Business Impact:</b> \${a.customer_business_impact}</p>
            <h3>Recommended Remediation</h3>
            <ul>\${a.recommended_remediation.map(r => '<li>' + r + '</li>').join('')}</ul>
          </div>
          <div class="card">
            <h3>Verified Telemetry Evidence (Grafana)</h3>
            <pre>\${JSON.stringify(data.verified_evidence, null, 2)}</pre>
          </div>\`;
      } catch (e) {
        out.innerHTML = '<div class="card">Error: ' + e.message + '</div>';
      } finally {
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(HTML_UI);
  }
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', grafana_url: GRAFANA_URL }));
  }
  if (req.method === 'POST' && req.url === '/api/analyze-incident') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        const lookbackMinutes = Math.min(60, Math.max(1, Number(parsed.lookbackMinutes || 15)));
        const service = typeof parsed.service === 'string' ? parsed.service : 'all';

        const verified_evidence = await collectEvidence(lookbackMinutes, service);
        const ai_analysis = await analyzeWithOpenAI(verified_evidence);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          generated_at: new Date().toISOString(),
          verified_evidence,
          ai_analysis,
        }, null, 2));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(`LocalKart Incident Analyst listening on http://localhost:${PORT}`);
});
