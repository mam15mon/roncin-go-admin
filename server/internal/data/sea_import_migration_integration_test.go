package data

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/migrate"
)

func TestSeaImportSchemaConstraintsPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	fixture := newOrderPostgresFixture(t, d)
	order := d.db.Order.Create().SetOrganizationID(fixture.organizationID).SetCustomerID(fixture.partnerID).
		SetOrderNo("SI-BASELINE").SetIdempotencyKey(uuid.NewString()).SetBusinessType("SI").
		SetTradeDirection("import").SetPaymentTerm("PREPAID").SetFlowStatus("IMPORT_NOT_APPLICABLE").SaveX(ctx)
	for _, statement := range []string{
		"UPDATE orders SET flow_status='BOOKED' WHERE id=$1",
		"UPDATE orders SET business_type='SE' WHERE id=$1",
	} {
		_, err := d.sqlDB.ExecContext(ctx, statement, order.ID)
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != "23514" || pgErr.ConstraintName != "orders_import_flow_applicability_check" {
			t.Errorf("数据库未通过进口流程约束拒绝海运进出口混用: %v", err)
		}
	}
}

func TestSeaImportSchemaMetadata(t *testing.T) {
	checks := migrate.OrdersTable.Annotation.Checks
	if !strings.Contains(checks["orders_flow_status_check"], "IMPORT_COMPLETED") || !strings.Contains(checks["orders_import_flow_applicability_check"], "business_type IN ('SI', 'AI')") {
		t.Fatalf("Ent摘要约束不同源: %+v", checks)
	}
	if !strings.Contains(migrate.OrderLockRecordsTable.Annotation.Checks["order_lock_records_business_type_document_refs_check"], "business_type IN ('SE', 'SI')") {
		t.Fatal("SI审核快照CHECK未同步")
	}
	for _, table := range []string{migrate.OrderImportHandlingsTable.Name, migrate.OrderImportHandlingEventsTable.Name} {
		if table == "" {
			t.Fatal("缺少正式表元数据")
		}
	}
}
