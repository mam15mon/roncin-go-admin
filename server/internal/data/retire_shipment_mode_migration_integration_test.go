package data

import (
	"context"
	"testing"
)

func TestRetireShipmentModeMigrationColdStartPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	assertShipmentModeRetired(t, data)
	fixture := newOrderPostgresFixture(t, data)
	created, err := fixture.newUsecase().Create(context.Background(), fixture.organizationID, fixture.actorID, fixture.validInput())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.newUsecase().UpdateDraft(context.Background(), fixture.organizationID, fixture.actorID, created.ID, created.Version, fixture.validUpdateInput()); err != nil {
		t.Fatalf("退役后订单更新失败: %v", err)
	}
}

func assertShipmentModeRetired(t *testing.T, data *Data) {
	t.Helper()
	var count int
	err := data.sqlDB.QueryRowContext(context.Background(), `SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='orders' AND column_name='shipment_mode'`).Scan(&count)
	if err != nil || count != 0 {
		t.Fatalf("模式列应已退役: count=%d err=%v", count, err)
	}
}
