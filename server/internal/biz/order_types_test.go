package biz

import (
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/access"
)

func TestOrderBusinessTypeAccessConversions(t *testing.T) {
	for _, tt := range []struct {
		accessType access.OrderBusinessType
		bizType    OrderBusinessType
	}{
		{access.OrderBusinessSE, OrderBusinessSE},
		{access.OrderBusinessSI, OrderBusinessSI},
		{access.OrderBusinessAE, OrderBusinessAE},
		{access.OrderBusinessAI, OrderBusinessAI},
		{access.OrderBusinessLand, OrderBusinessLand},
		{access.OrderBusinessRail, OrderBusinessRail},
	} {
		t.Run(string(tt.accessType), func(t *testing.T) {
			if got, ok := OrderBusinessTypeFromAccess(tt.accessType); !ok || got != tt.bizType {
				t.Errorf("OrderBusinessTypeFromAccess(%q) = (%q, %t)，预期 (%q, true)", tt.accessType, got, ok, tt.bizType)
			}
			if got, ok := OrderBusinessTypeToAccess(tt.bizType); !ok || got != tt.accessType {
				t.Errorf("OrderBusinessTypeToAccess(%q) = (%q, %t)，预期 (%q, true)", tt.bizType, got, ok, tt.accessType)
			}
		})
	}
}

func TestOrderBusinessTypeAccessConversionsRejectInvalidValues(t *testing.T) {
	for _, value := range []string{"", "UNKNOWN", "se"} {
		if got, ok := OrderBusinessTypeFromAccess(access.OrderBusinessType(value)); ok || got != "" {
			t.Errorf("OrderBusinessTypeFromAccess(%q) = (%q, %t)，预期空值和 false", value, got, ok)
		}
		if got, ok := OrderBusinessTypeToAccess(OrderBusinessType(value)); ok || got != "" {
			t.Errorf("OrderBusinessTypeToAccess(%q) = (%q, %t)，预期空值和 false", value, got, ok)
		}
	}
}
