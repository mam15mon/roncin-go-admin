package data

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	kratoserrors "github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/airhousewaybillversion"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/airmasterwaybillhistory"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/airmasterwaybillorderlink"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderimporthandling"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlifecycleevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebillversion"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
)

type orderDeletionFixture struct {
	*airExportFixture
	ctx context.Context
	uc  *biz.OrderUsecase
}

type draftDeletionOrder struct {
	*biz.Order
	masterID, houseID, transportID uuid.UUID
	masterNo, houseNo              string
}

func newOrderDeletionFixture(t *testing.T) *orderDeletionFixture {
	t.Helper()
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	base := createOrderPostgresFixture(t, data)
	air := createAirExportFixture(t, base)
	return &orderDeletionFixture{airExportFixture: air, ctx: t.Context(), uc: base.newUsecase()}
}

func (f *orderDeletionFixture) createDraft(t *testing.T, kind biz.OrderBusinessType, ref int, shared *draftDeletionOrder) *draftDeletionOrder {
	t.Helper()
	var input *biz.Order
	if kind.IsAir() {
		number := 1234567 + ref
		input = airInputForBusiness(f.airExportFixture, kind, fmt.Sprintf("781-%07d%d", number, number%7), "H-"+uuid.NewString()[:8])
		if shared != nil {
			input.AirExportInput.MasterWaybillID = &shared.masterID
			input.AirExportInput.ExpectedMasterVersion = shared.AirExport.Master.Version
		}
	} else {
		input = f.validInput()
		if kind.IsImport() {
			input = seaImportInput(f.orderPostgresFixture, false)
		}
		input.SeaMasterBillInput.MasterNo = fmt.Sprintf("DELETE%d", ref)
		if shared != nil {
			input.SeaMasterBillInput.CandidateID = &shared.masterID
			input.SeaMasterBillInput.ExpectedCandidateVersion = &shared.SeaMasterBill.Version
			input.SeaMasterBillInput.CandidateTEID = &shared.transportID
			input.SeaMasterBillInput.ExpectedCandidateTEVersion = &shared.SeaMasterBill.TransportExecutionVersion
		}
	}
	created, err := f.uc.Create(f.ctx, f.organizationID, f.actorID, input)
	if err != nil {
		t.Fatal(err)
	}
	result := &draftDeletionOrder{Order: created}
	if kind.IsAir() {
		result.masterID, result.masterNo = created.AirExport.Master.ID, created.AirExport.Master.Content.MasterNo
		result.houseID, result.houseNo = created.AirExport.House.ID, created.AirExport.House.HouseNo
	} else {
		docs, err := NewSeaDocumentRepo(f.data).GetSeaOrderDocuments(f.ctx, f.organizationID, created.ID)
		if err != nil {
			t.Fatal(err)
		}
		result.masterID, result.masterNo = docs.MasterBill.ID, docs.MasterBill.MasterNo
		result.houseID, result.houseNo = docs.HouseBill.ID, docs.HouseBill.HouseNo
		result.transportID = created.SeaMasterBill.TransportExecutionID
	}
	return result
}

func (f *orderDeletionFixture) deleteDraft(order *draftDeletionOrder, version uint64) error {
	return f.uc.DeleteDraft(f.ctx, f.organizationID, f.actorID, order.ID, version, " 误建草稿 ")
}

func (f *orderDeletionFixture) assertDeleted(t *testing.T, order *draftDeletionOrder, expectMaster bool) {
	t.Helper()
	db, ctx := f.data.db, f.ctx
	if db.Order.Query().Where(orderent.IDEQ(order.ID)).ExistX(ctx) ||
		db.OrderPersonnel.Query().Where(orderpersonnel.OrderIDEQ(order.ID)).ExistX(ctx) ||
		db.OrderCommissionAttribution.Query().Where(ordercommissionattribution.OrderIDEQ(order.ID)).ExistX(ctx) ||
		db.OrderImportHandling.Query().Where(orderimporthandling.OrderIDEQ(order.ID)).ExistX(ctx) ||
		db.OrderLifecycleEvent.Query().Where(orderlifecycleevent.OrderIDEQ(order.ID)).ExistX(ctx) {
		t.Fatal("已删除订单仍有建单资料")
	}
	if order.BusinessType.IsAir() {
		if _, err := db.AirHouseWaybill.Get(ctx, order.houseID); !ent.IsNotFound(err) ||
			db.AirHouseWaybillVersion.Query().Where(airhousewaybillversion.HouseWaybillIDEQ(order.houseID)).ExistX(ctx) ||
			db.AirMasterWaybillOrderLink.Query().Where(airmasterwaybillorderlink.OrderIDEQ(order.ID)).ExistX(ctx) {
			t.Fatalf("空运分单、版本或关联未清理: %v", err)
		}
		_, err := db.AirMasterWaybill.Get(ctx, order.masterID)
		if (expectMaster && err != nil) || (!expectMaster && !ent.IsNotFound(err)) ||
			db.AirMasterWaybillHistory.Query().Where(airmasterwaybillhistory.MasterWaybillIDEQ(order.masterID)).ExistX(ctx) != expectMaster {
			t.Fatalf("空运主单或历史保留状态不正确: %v", err)
		}
	} else {
		if _, err := db.SeaHouseBill.Get(ctx, order.houseID); !ent.IsNotFound(err) ||
			db.SeaHouseBillVersion.Query().Where(seahousebillversion.HouseBillIDEQ(order.houseID)).ExistX(ctx) ||
			db.SeaMasterBillOrderLink.Query().Where(seamasterbillorderlink.OrderIDEQ(order.ID)).ExistX(ctx) {
			t.Fatalf("海运分单、版本或关联未清理: %v", err)
		}
		_, masterErr := db.SeaMasterBill.Get(ctx, order.masterID)
		_, transportErr := db.SeaTransportExecution.Get(ctx, order.transportID)
		if (expectMaster && (masterErr != nil || transportErr != nil)) ||
			(!expectMaster && (!ent.IsNotFound(masterErr) || !ent.IsNotFound(transportErr))) {
			t.Fatalf("海运母单或航次保留状态不正确: %v %v", masterErr, transportErr)
		}
	}
	log := db.AuditLog.Query().Where(auditlog.ActionEQ("order.delete"), auditlog.ResourceIDEQ(order.ID.String())).OnlyX(ctx)
	want := map[string]string{"order_no": order.OrderNo, "business_type": string(order.BusinessType), "customer_id": order.CustomerID.String(),
		"master_no": order.masterNo, "house_no": order.houseNo, "reason": "误建草稿"}
	var details map[string]string
	if err := json.Unmarshal(log.Details, &details); err != nil {
		t.Fatal(err)
	}
	for key, expected := range want {
		if details[key] != expected {
			t.Fatalf("删除审计 %s = %q，期望 %q", key, details[key], expected)
		}
	}
	if log.OrganizationID == nil || *log.OrganizationID != f.organizationID || log.UserID == nil || *log.UserID != f.actorID {
		t.Fatal("删除审计缺少所属公司或操作人")
	}
}

func TestOrderDraftDeleteReleasesExclusiveMasterPostgres(t *testing.T) {
	f := newOrderDeletionFixture(t)
	for _, kind := range []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessSI, biz.OrderBusinessAE, biz.OrderBusinessAI} {
		t.Run(string(kind), func(t *testing.T) {
			draft := f.createDraft(t, kind, 0, nil)
			if !slices.Contains(draft.AllowedActions, biz.OrderActionDelete) {
				t.Fatalf("新建订单缺少删除动作: %v", draft.AllowedActions)
			}
			if err := f.deleteDraft(draft, draft.Version); err != nil {
				t.Fatal(err)
			}
			f.assertDeleted(t, draft, false)

			recreated := f.createDraft(t, kind, 0, nil)
			if recreated.masterNo != draft.masterNo || recreated.masterID == draft.masterID {
				t.Fatal("释放的主单号应能用于独立重建")
			}
		})
	}
}

func TestOrderDraftDeletePreservesSharedMasterPostgres(t *testing.T) {
	f := newOrderDeletionFixture(t)
	for _, kind := range []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessSI, biz.OrderBusinessAE, biz.OrderBusinessAI} {
		t.Run(string(kind), func(t *testing.T) {
			other := f.createDraft(t, kind, 1, nil)
			draft := f.createDraft(t, kind, 1, other)
			if err := f.deleteDraft(draft, draft.Version); err != nil {
				t.Fatal(err)
			}
			f.assertDeleted(t, draft, true)
			survivor, err := f.uc.Get(f.ctx, f.organizationID, other.ID)
			if err != nil || survivor.Version != other.Version {
				t.Fatalf("同主单其他票或版本发生变化: %+v %v", survivor, err)
			}
			if kind.IsAir() {
				if survivor.AirExport.Master.ID != other.masterID || survivor.AirExport.House.ID != other.houseID {
					t.Fatal("同主单其他票的空运关联或分单发生变化")
				}
			} else if !f.data.db.SeaMasterBillOrderLink.Query().Where(seamasterbillorderlink.OrderIDEQ(other.ID),
				seamasterbillorderlink.MasterBillIDEQ(other.masterID), seamasterbillorderlink.TransportExecutionIDEQ(other.transportID)).ExistX(f.ctx) {
				t.Fatal("同主单其他票的海运关联发生变化")
			}
		})
	}
}

func TestOrderDraftDeleteBlocksDownstreamPostgres(t *testing.T) {
	f := newOrderDeletionFixture(t)
	ctx, db := f.ctx, f.data.db
	cases := []struct {
		kind  biz.OrderBusinessType
		name  string
		setup func(*draftDeletionOrder)
	}{
		{biz.OrderBusinessSE, "订单费用", func(o *draftDeletionOrder) {
			db.OrderFee.Create().SetOrderID(o.ID).SetIdempotencyKey(uuid.NewString()).SetDirection(orderfee.DirectionRECEIVABLE).
				SetFeeCode("BASE").SetFeeName("测试费用").SetSettlementPartyID(f.partnerID).SetBillingUnit("票").SetQuantity("1").
				SetUnitPrice("10").SetTotalAmount("10").SetNetAmount("10").SetTaxAmount("0").SetCurrency("CNY").SetExchangeRate("1").
				SetExchangeRateSource(orderfee.ExchangeRateSourceSYSTEM).SetExchangeRateDate("2026-12-01").
				SetBaseCurrency("CNY").SetBaseCurrencyAmount("10").SaveX(ctx)
		}},
		{biz.OrderBusinessSE, "订单附件", func(o *draftDeletionOrder) {
			asset := db.OrderAttachmentAsset.Create().SetOrganizationID(f.organizationID).SetObjectKey(uuid.NewString()).
				SetFileName("附件.pdf").SetMimeType("application/pdf").SetFileSize(1).SaveX(ctx)
			db.OrderAttachment.Create().SetOrderID(o.ID).SetAssetID(asset.ID).SetDocType("OTHER").SetIdempotencyKey(uuid.NewString()).SaveX(ctx)
		}},
		{biz.OrderBusinessSE, "生命周期记录", func(o *draftDeletionOrder) {
			db.OrderLifecycleEvent.Create().SetOrderID(o.ID).SetDimension(orderlifecycleevent.DimensionCLOSURE).
				SetFromStatus("CLOSED").SetToStatus("OPEN").SetAction("transition").SaveX(ctx)
		}},
		{biz.OrderBusinessSI, "进口服务事件", func(o *draftDeletionOrder) {
			db.OrderImportHandlingEvent.Create().SetOrderID(o.ID).SetActorID(f.actorID).SetOccurredAt(time.Now()).
				SetBefore(json.RawMessage(`{}`)).SetAfter(json.RawMessage(`{}`)).SaveX(ctx)
		}},
		{biz.OrderBusinessSI, "已承接的进口服务", func(o *draftDeletionOrder) {
			db.OrderImportHandling.Update().Where(orderimporthandling.OrderIDEQ(o.ID)).
				SetState(json.RawMessage(`{"steps":[{"kind":"ARRIVAL","undertaken":true}]}`)).SaveX(ctx)
		}},
		{biz.OrderBusinessSE, "已审核锁定", func(o *draftDeletionOrder) {
			db.Order.UpdateOneID(o.ID).SetLockedAt(time.Now()).SetLockedBy(f.actorID).
				SetLockSource(orderent.LockSourceMANUAL).SetLockGeneration(1).SaveX(ctx)
		}},
		{biz.OrderBusinessAE, "分单已签发", func(o *draftDeletionOrder) {
			db.AirHouseWaybill.UpdateOneID(o.houseID).SetStatus("RELEASED").SaveX(ctx)
		}},
	}
	for i, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			draft := f.createDraft(t, tc.kind, 10+i, nil)
			tc.setup(draft)
			err := f.deleteDraft(draft, draft.Version)
			if !errors.Is(err, biz.ErrOrderDeleteBlocked) || kratoserrors.Code(err) != 409 || !strings.Contains(kratoserrors.FromError(err).Message, tc.name) {
				t.Fatalf("有下游记录的订单必须返回具体阻断原因: %v", err)
			}
			if !db.Order.Query().Where(orderent.IDEQ(draft.ID)).ExistX(ctx) ||
				db.AuditLog.Query().Where(auditlog.ActionEQ("order.delete"), auditlog.ResourceIDEQ(draft.ID.String())).ExistX(ctx) {
				t.Fatal("被阻断的操作不得删除订单或写成功审计")
			}
		})
	}
}

func TestOrderDraftDeleteConflictAndAuditRollbackPostgres(t *testing.T) {
	f := newOrderDeletionFixture(t)
	ctx, db := f.ctx, f.data.db
	order := f.createDraft(t, biz.OrderBusinessSE, 2, nil)
	var masterVersionID uuid.UUID
	if err := f.data.WithTx(ctx, func(tx *ent.Tx) error {
		master := tx.SeaMasterBill.GetX(ctx, order.masterID)
		version, err := createMasterVersion(ctx, tx, master, nil, f.actorID, "ORDER_LOCK", nil, nil, nil, nil)
		if err != nil {
			return err
		}
		masterVersionID = version.ID
		return master.Update().SetCurrentVersionID(version.ID).Exec(ctx)
	}); err != nil {
		t.Fatal(err)
	}
	if err := f.deleteDraft(order, order.Version+1); !errors.Is(err, biz.ErrOrderDeleteConflict) || kratoserrors.Code(err) != 409 {
		t.Fatalf("版本冲突必须返回 409: %v", err)
	}
	const constraint = "test_reject_order_draft_delete_audit"
	if _, err := f.data.sqlDB.ExecContext(ctx, "ALTER TABLE audit_logs ADD CONSTRAINT "+constraint+" CHECK (action <> 'order.delete')"); err != nil {
		t.Fatal(err)
	}
	auditErr := f.deleteDraft(order, order.Version)
	var pgErr *pgconn.PgError
	if !errors.As(auditErr, &pgErr) || pgErr.ConstraintName != constraint {
		t.Fatalf("删除必须因审计写入失败而回滚: %v", auditErr)
	}
	if !db.Order.Query().Where(orderent.IDEQ(order.ID)).ExistX(ctx) ||
		!db.OrderPersonnel.Query().Where(orderpersonnel.OrderIDEQ(order.ID)).ExistX(ctx) ||
		!db.OrderCommissionAttribution.Query().Where(ordercommissionattribution.OrderIDEQ(order.ID)).ExistX(ctx) ||
		!db.OrderLifecycleEvent.Query().Where(orderlifecycleevent.OrderIDEQ(order.ID)).ExistX(ctx) ||
		!db.SeaMasterBillOrderLink.Query().Where(seamasterbillorderlink.OrderIDEQ(order.ID)).ExistX(ctx) ||
		!db.SeaHouseBillVersion.Query().Where(seahousebillversion.HouseBillIDEQ(order.houseID)).ExistX(ctx) ||
		db.AuditLog.Query().Where(auditlog.ActionEQ("order.delete"), auditlog.ResourceIDEQ(order.ID.String())).ExistX(ctx) {
		t.Fatal("审计失败必须恢复订单、建单资料和单证关联")
	}
	master := db.SeaMasterBill.GetX(ctx, order.masterID)
	house := db.SeaHouseBill.GetX(ctx, order.houseID)
	if master.CurrentVersionID == nil || *master.CurrentVersionID != masterVersionID || house.CurrentVersionID == nil {
		t.Fatal("审计失败必须恢复母单与分单的当前版本")
	}
	if _, err := db.SeaTransportExecution.Get(ctx, order.transportID); err != nil {
		t.Fatalf("审计失败必须恢复航次: %v", err)
	}
	if _, err := f.data.sqlDB.ExecContext(ctx, "ALTER TABLE audit_logs DROP CONSTRAINT "+constraint); err != nil {
		t.Fatal(err)
	}
	if err := f.deleteDraft(order, order.Version); err != nil {
		t.Fatalf("撤销审计故障后原版本应可重试: %v", err)
	}
	f.assertDeleted(t, order, false)
	if _, err := db.SeaMasterBillVersion.Get(ctx, masterVersionID); !ent.IsNotFound(err) {
		t.Fatalf("母单独占版本未随母单清理: %v", err)
	}
}
