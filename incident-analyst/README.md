# LocalKart AI Incident Analyst

Isolated Node.js service that queries live Grafana datasources (Prometheus, Loki, Tempo) and uses the official OpenAI Node.js SDK (Responses API) to generate structured JSON incident reports.

## Setup

```powershell
cd incident-analyst
npm install
$env:OPENAI_API_KEY="sk-..."
# Optional overrides:
# $env:GRAFANA_URL="http://localhost:3000"
# $env:OPENAI_MODEL="gpt-4o-mini"
npm start
```

## Test

- **Web UI:** Open `http://localhost:3001` and click **Analyze Incident**.
- **API (`POST /api/analyze-incident`):**

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3001/api/analyze-incident" -ContentType "application/json" -Body '{"lookbackMinutes":15,"service":"all"}' | ConvertTo-Json -Depth 6
```
