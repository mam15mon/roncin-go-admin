package data

import (
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/data/ent/migrate"
)

func TestFinanceInvoiceStatusSchemaCheck(t *testing.T) {
	checks := map[string]string{
		"finance_invoices_status_check":                  "status IN ('ISSUED', 'CANCELLED', 'RED_FLUSHED')",
		"finance_invoices_issue_consistency":             "(tax_invoice_no IS NULL AND invoice_date IS NULL AND issued_at IS NULL AND issued_by IS NULL) OR (tax_invoice_no IS NOT NULL AND invoice_date IS NOT NULL AND issued_at IS NOT NULL AND issued_by IS NOT NULL)",
		"finance_invoices_exchange_snapshot_consistency": "(status = 'CANCELLED' AND exchange_rate IS NULL AND exchange_rate_source IS NULL AND exchange_rate_date IS NULL AND base_currency_amount IS NULL) OR (exchange_rate IS NOT NULL AND exchange_rate_source IS NOT NULL AND base_currency_amount IS NOT NULL)",
	}
	annotation := migrate.FinanceInvoicesTable.Annotation
	for name, want := range checks {
		if annotation == nil || annotation.Checks[name] != want {
			t.Fatalf("发票约束 %s 必须与正式迁移一致: %+v", name, annotation)
		}
	}
}
