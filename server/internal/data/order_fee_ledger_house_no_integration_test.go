package data

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	seahouse "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	sealink "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
)

func TestFeeLedgerHouseNoProjectionPostgres(t *testing.T) {
	f, _, order, fee := reviewFixture(t)
	repo := NewSettlementRepo(f.data)
	assertHouse := func(expected string) {
		t.Helper()
		result, err := repo.ListFeeLedger(f.ctx, []uuid.UUID{f.organizationID}, biz.FeeLedgerFilter{Page: 1, PageSize: 20})
		if err != nil {
			t.Fatal(err)
		}
		if len(result.Items) != 1 || result.Items[0].Fee.ID != fee.ID || result.Items[0].Fee.OrderHouseNo != expected {
			t.Fatalf("列表分单号应为%q: %+v", expected, result.Items)
		}
		detail, err := repo.GetFeeLedgerOrderDetail(f.ctx, []uuid.UUID{f.organizationID}, order.ID)
		if err != nil {
			t.Fatal(err)
		}
		if len(detail.Items) != 1 || detail.Items[0].Fee.OrderHouseNo != expected {
			t.Fatalf("详情分单号应为%q: %+v", expected, detail.Items)
		}
	}
	assertHouse("")
	link := f.data.db.SeaMasterBillOrderLink.Query().Where(sealink.OrderIDEQ(order.ID)).OnlyX(f.ctx)
	f.data.db.SeaMasterBillOrderLink.UpdateOne(link).SetDocumentStructure(sealink.DocumentStructureHOUSE).SaveX(f.ctx)
	no := "HBL-" + f.suffix
	house := f.data.db.SeaHouseBill.Create().SetOrganizationID(f.organizationID).SetOrderID(order.ID).SetMasterBillID(link.MasterBillID).SetHouseNo(no).SetNormalizedHouseNo(no).SetIssuerSource(seahouse.IssuerSourceSELF_ORGANIZATION).SetIssuerOrganizationID(f.organizationID).SaveX(f.ctx)
	assertHouse(no)
	f.data.db.SeaHouseBill.UpdateOne(house).SetStatus(seahouse.StatusVOIDED).SaveX(f.ctx)
	assertHouse("")
}

func TestFeeLedgerAirHouseNoFollowsReadableMasterLinkPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	f := newFeeLedgerPostgresFixture(t, data)
	ctx := t.Context()
	data.db.Order.UpdateOneID(f.orderID).SetBusinessType(order.BusinessTypeAE).SaveX(ctx)
	feeID := f.createLedgerFee("house-no", "300")
	airline := data.db.Airline.Create().SetIataCode("LT").SetNameEn("Ledger Test").SetCountryCode("CN").SaveX(ctx)
	airport := data.db.Airport.Create().SetIataCode("LGR").SetNameEn("Ledger Airport").SetCountryCode("CN").SaveX(ctx)
	master := data.db.AirMasterWaybill.Create().SetBusinessType("AE").SetOrganizationID(f.organizationID).
		SetAirlineID(airline.ID).SetOriginAirportID(airport.ID).SetDestinationAirportID(airport.ID).SetMasterNo("78112345675").SaveX(ctx)
	link := data.db.AirMasterWaybillOrderLink.Create().SetDocumentMode("HOUSE").SetOrganizationID(f.organizationID).
		SetOrderID(f.orderID).SetMasterWaybillID(master.ID).SaveX(ctx)
	house := data.db.AirHouseWaybill.Create().SetOrganizationID(f.organizationID).SetMasterWaybillID(master.ID).
		SetOrderID(f.orderID).SetHouseNo("HAWB-123").SaveX(ctx)
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		data.db.AirHouseWaybill.DeleteOne(house).ExecX(cleanupCtx)
		data.db.AirMasterWaybillOrderLink.DeleteOne(link).ExecX(cleanupCtx)
		data.db.AirMasterWaybill.DeleteOne(master).ExecX(cleanupCtx)
	})

	repo := NewSettlementRepo(data)
	assertHouse := func(expected string) {
		t.Helper()
		result, err := repo.ListFeeLedger(ctx, []uuid.UUID{f.organizationID}, biz.FeeLedgerFilter{Page: 1, PageSize: 20})
		if err != nil {
			t.Fatal(err)
		}
		if item := findFeeLedgerItem(result.Items, feeID); item == nil || item.Fee.OrderHouseNo != expected {
			t.Fatalf("空运分单号应为 %q，实际 %+v", expected, item)
		}
	}
	assertHouse("HAWB-123")
	at := time.Now().UTC().Truncate(time.Microsecond)
	data.db.AirMasterWaybillOrderLink.UpdateOne(link).SetStatus("ENDED").SetEndedAt(at).
		SetEndedReason("订单终止").SaveX(ctx)
	assertHouse("")
	data.db.Order.UpdateOneID(f.orderID).SetTerminationStatus(order.TerminationStatusTERMINATED).
		SetTerminationType(order.TerminationTypeOTHER).SetTerminationReason("台账测试终止").
		SetTerminatedAt(at).SetTerminatedBy(f.actorID).SaveX(ctx)
	assertHouse("HAWB-123")
}
