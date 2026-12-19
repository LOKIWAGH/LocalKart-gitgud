package main

import (
	"testing"

	pb "github.com/GoogleCloudPlatform/microservices-demo/src/checkoutservice/genproto"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestComputeOrderTotalINR(t *testing.T) {
	shipping := &pb.Money{CurrencyCode: "INR", Units: 50, Nanos: 0}
	items := []*pb.OrderItem{
		{
			Item: &pb.CartItem{ProductId: "OLJCESPC7Z", Quantity: 2},
			Cost: &pb.Money{CurrencyCode: "INR", Units: 100, Nanos: 500000000},
		},
	}

	got := computeOrderTotal("INR", shipping, items)
	if got.CurrencyCode != "INR" || got.Units != 251 || got.Nanos != 0 {
		t.Fatalf("unexpected INR total: got %+v, want 251.0 INR", got)
	}
}

func TestIsRetryablePaymentError(t *testing.T) {
	if !isRetryablePaymentError(status.Error(codes.Unavailable, "transient")) {
		t.Fatal("expected Unavailable to be retryable")
	}
	if !isRetryablePaymentError(status.Error(codes.DeadlineExceeded, "timeout")) {
		t.Fatal("expected DeadlineExceeded to be retryable")
	}
	if isRetryablePaymentError(status.Error(codes.InvalidArgument, "bad card")) {
		t.Fatal("expected InvalidArgument not to be retryable")
	}
}

func TestRetryBackoffWithJitterBounded(t *testing.T) {
	for attempt := 1; attempt <= 5; attempt++ {
		d := retryBackoffWithJitter(attempt)
		if d < 50*1e6 || d > 600*1e6 {
			t.Fatalf("backoff out of bounds for attempt %d: %v", attempt, d)
		}
	}
}
