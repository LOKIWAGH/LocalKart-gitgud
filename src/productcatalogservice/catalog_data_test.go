package main

import (
	"os"
	"strings"
	"testing"

	pb "github.com/GoogleCloudPlatform/microservices-demo/src/productcatalogservice/genproto"
)

func TestLocalKartCatalog(t *testing.T) {
	var catalog pb.ListProductsResponse
	if err := loadCatalogFromLocalFile(&catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Products) < 8 {
		t.Fatalf("expected at least 8 Mumbai products, got %d", len(catalog.Products))
	}
	seen := make(map[string]bool, len(catalog.Products))
	for _, product := range catalog.Products {
		if product.Id == "" || seen[product.Id] {
			t.Errorf("missing or duplicate product ID %q", product.Id)
		}
		seen[product.Id] = true
		if product.GetPriceUsd().GetCurrencyCode() != "INR" || product.GetPriceUsd().GetUnits() <= 0 {
			t.Errorf("%s has an invalid INR price", product.Name)
		}
		if !strings.HasPrefix(product.Picture, "/static/img/products/") {
			t.Errorf("%s has an invalid picture path %q", product.Name, product.Picture)
			continue
		}
		if _, err := os.Stat("../frontend" + product.Picture); err != nil {
			t.Errorf("%s picture is unavailable: %v", product.Name, err)
		}
	}
}
