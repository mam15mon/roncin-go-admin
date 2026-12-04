package data

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	auditent "github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	lifecycle "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlifecycleevent"
	houseent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	masterent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	linkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
)

func restoreFixture(t *testing.T, structure biz.SeaDocumentStructure) (*orderPostgresFixture, *biz.Order, *ent.SeaMasterBillOrderLink) {
	t.Helper()
	d, close := getIntegrationData(t)
	t.Cleanup(close)
	f := newOrderPostgresFixture(t, d)
	in := f.validInput()
	in.SeaDocumentInput.DocumentStructure = &structure
	if structure == biz.SeaDocumentStructureDirect {
		in.SeaDocumentInput.HouseBill = nil
	}
	order, err := f.newUsecase().Create(context.Background(), f.organizationID, f.actorID, in)
	if err != nil {
		t.Fatal(err)
	}
	mustCompleteTermination(t, f.newUsecase(), f, order)
	order, err = NewOrderRepo(d).Get(context.Background(), f.organizationID, order.ID)
	if err != nil {
		t.Fatal(err)
	}
	source := d.db.SeaMasterBillOrderLink.Query().Where(linkent.OrderIDEQ(order.ID)).OnlyX(context.Background())
	return f, order, source
}

func TestSeaOrderRestorePostgres(t *testing.T) {
	for _, structure := range []biz.SeaDocumentStructure{biz.SeaDocumentStructureDirect, biz.SeaDocumentStructureHouse} {
		t.Run(string(structure), func(t *testing.T) {
			f, order, source := restoreFixture(t, structure)
			ctx := context.Background()
			masterBefore := f.data.db.SeaMasterBill.GetX(ctx, source.MasterBillID)
			transportBefore := f.data.db.SeaTransportExecution.GetX(ctx, source.TransportExecutionID)
			restored, err := f.newUsecase().TransitionTermination(ctx, f.organizationID, f.actorID, order.ID, order.Version, biz.OrderTerminationActive, nil, "恢复原运输安排")
			if err != nil {
				t.Fatal(err)
			}
			if restored.TerminationStatus != biz.OrderTerminationActive || restored.Version != order.Version+1 || restored.SeaMasterBill == nil || restored.SeaMasterBill.MasterBillID != source.MasterBillID || restored.SeaMasterBill.TransportExecutionID != source.TransportExecutionID {
				t.Fatalf("恢复状态与关联不完整: %+v", restored)
			}
			if f.data.db.SeaMasterBill.GetX(ctx, source.MasterBillID).Version != masterBefore.Version || f.data.db.SeaTransportExecution.GetX(ctx, source.TransportExecutionID).Version != transportBefore.Version {
				t.Fatal("恢复不可改写主单或航程版本")
			}
			active := f.data.db.SeaMasterBillOrderLink.Query().Where(linkent.OrderIDEQ(order.ID), linkent.StatusEQ(linkent.StatusACTIVE)).OnlyX(ctx)
			old := f.data.db.SeaMasterBillOrderLink.GetX(ctx, source.ID)
			event := f.data.db.OrderLifecycleEvent.Query().Where(lifecycle.OrderIDEQ(order.ID), lifecycle.FromStatusEQ("TERMINATED"), lifecycle.ToStatusEQ("ACTIVE")).OnlyX(ctx)
			if event.ReferenceID == nil || *event.ReferenceID != active.ID {
				t.Fatal("恢复事件应引用新活动关系")
			}
			audit := f.data.db.AuditLog.Query().Where(auditent.OrganizationIDEQ(f.organizationID), auditent.ActionEQ("order.termination.transition")).Order(ent.Desc(auditent.FieldCreatedAt)).FirstX(ctx)
			var details map[string]string
			if err := json.Unmarshal(audit.Details, &details); err != nil {
				t.Fatal(err)
			}
			if details["ended_link_id"] != source.ID.String() || details["new_link_id"] != active.ID.String() {
				t.Fatalf("恢复审计缺少关系证据: %+v", audit.Details)
			}

			if active.ID == source.ID || active.Version != 1 || active.DocumentStructure != source.DocumentStructure || old.Status != linkent.StatusENDED || old.Version != source.Version || !old.EndedAt.Equal(*source.EndedAt) {
				t.Fatal("历史行被改写或新关系错误")
			}
			for range 2 {
				docs, err := NewSeaDocumentRepo(f.data).GetSeaOrderDocuments(ctx, f.organizationID, order.ID)
				if err != nil || docs.MasterBill == nil || docs.MasterBill.ID != source.MasterBillID {
					t.Fatalf("恢复后重新打开单证失败: %v", err)
				}
			}
			if _, _, err := NewSeaDocumentChangeRepo(f.data).ListMasterBillVersions(ctx, f.organizationID, order.ID, 1, 20); err != nil {
				t.Fatal(err)
			}
			if structure == biz.SeaDocumentStructureHouse {
				docs, err := NewSeaDocumentRepo(f.data).GetSeaOrderDocuments(ctx, f.organizationID, order.ID)
				if err != nil || docs.HouseBill == nil {
					t.Fatal("恢复丢失原分单")
				}
			}
			if _, err = f.newUsecase().TransitionTermination(ctx, f.organizationID, f.actorID, order.ID, order.Version, biz.OrderTerminationActive, nil, "旧版本重复恢复"); err == nil {
				t.Fatal("旧版本恢复应拒绝")
			}
		})
	}
}

func TestSeaOrderRestoreBlockedPostgres(t *testing.T) {
	cases := []string{"主单作废", "分单作废", "航程变化", "本票审核锁", "共享成员审核锁", "缺少本次退关关系", "本次退关关系歧义", "直单主单被占用", "审计故障"}
	for _, name := range cases {
		t.Run(name, func(t *testing.T) {
			structure := biz.SeaDocumentStructureHouse
			if name == "直单主单被占用" {
				structure = biz.SeaDocumentStructureDirect
			}
			f, order, source := restoreFixture(t, structure)
			ctx := context.Background()
			beforeEvents := f.data.db.OrderLifecycleEvent.Query().Where(lifecycle.OrderIDEQ(order.ID)).CountX(ctx)
			switch name {
			case "主单作废":
				f.data.db.SeaMasterBill.UpdateOneID(source.MasterBillID).SetStatus(masterent.StatusVOIDED).SaveX(ctx)
			case "分单作废":
				f.data.db.SeaHouseBill.Update().Where(houseent.OrderIDEQ(order.ID)).SetStatus(houseent.StatusVOIDED).SaveX(ctx)
			case "航程变化":
				f.data.db.SeaTransportExecution.UpdateOneID(source.TransportExecutionID).SetVesselName("其他船舶").SaveX(ctx)
			case "本票审核锁":
				mustLockOrderDirectly(t, f.data, f, order.ID)
			case "共享成员审核锁":
				other := f.data.db.Order.Create().SetIdempotencyKey(uuid.NewString()).SetOrganizationID(f.organizationID).SetCustomerID(f.partnerID).SetOrderNo("OTHER" + f.suffix).SetBusinessType(orderent.BusinessTypeSE).SetTradeDirection(orderent.TradeDirectionExport).SetTradeTerm(orderent.TradeTermFOB).SetPaymentTerm(orderent.PaymentTermPREPAID).SaveX(ctx)
				mustLockOrderDirectly(t, f.data, f, other.ID)
				f.data.db.SeaMasterBillOrderLink.Create().SetOrganizationID(f.organizationID).SetOrderID(other.ID).SetMasterBillID(source.MasterBillID).SetTransportExecutionID(source.TransportExecutionID).SetDocumentStructure(linkent.DocumentStructureHOUSE).SaveX(ctx)
			case "直单主单被占用":
				other := f.data.db.Order.Create().SetIdempotencyKey(uuid.NewString()).SetOrganizationID(f.organizationID).SetCustomerID(f.partnerID).SetOrderNo("MEMBER" + f.suffix).SetBusinessType(orderent.BusinessTypeSE).SetTradeDirection(orderent.TradeDirectionExport).SetTradeTerm(orderent.TradeTermFOB).SetPaymentTerm(orderent.PaymentTermPREPAID).SaveX(ctx)
				f.data.db.SeaMasterBillOrderLink.Create().SetOrganizationID(f.organizationID).SetOrderID(other.ID).SetMasterBillID(source.MasterBillID).SetTransportExecutionID(source.TransportExecutionID).SetDocumentStructure(linkent.DocumentStructureHOUSE).SaveX(ctx)
			case "缺少本次退关关系":
				source.Update().SetEndedReason("旧改配").SaveX(ctx)
			case "本次退关关系歧义":
				f.data.db.SeaMasterBillOrderLink.Create().SetOrganizationID(f.organizationID).SetOrderID(order.ID).SetMasterBillID(source.MasterBillID).SetTransportExecutionID(source.TransportExecutionID).SetDocumentStructure(source.DocumentStructure).SetStatus(linkent.StatusENDED).SetEndedAt(*source.EndedAt).SetEndedReason(orderTerminationLinkEndedReason).SaveX(ctx)
			case "审计故障":
				f.data.db.AuditLog.Use(func(next ent.Mutator) ent.Mutator {
					return ent.MutateFunc(func(ctx context.Context, m ent.Mutation) (ent.Value, error) {
						if m.Op().Is(ent.OpCreate) {
							return nil, fmt.Errorf("注入审计失败")
						}
						return next.Mutate(ctx, m)
					})
				})
			}
			baseline := f.data.db.Order.GetX(ctx, order.ID)
			if _, err := f.newUsecase().TransitionTermination(ctx, f.organizationID, f.actorID, order.ID, baseline.Version, biz.OrderTerminationActive, nil, "不得部分恢复"); err == nil {
				t.Fatal("不满足恢复条件应拒绝")
			}
			current := f.data.db.Order.GetX(ctx, order.ID)
			if current.TerminationStatus != orderent.TerminationStatusTERMINATED || current.Version != baseline.Version || f.data.db.OrderLifecycleEvent.Query().Where(lifecycle.OrderIDEQ(order.ID)).CountX(ctx) != beforeEvents {
				t.Fatal("失败产生部分订单状态/事件")
			}
			if count := f.data.db.SeaMasterBillOrderLink.Query().Where(linkent.OrderIDEQ(order.ID), linkent.StatusEQ(linkent.StatusACTIVE)).CountX(ctx); count != 0 {
				t.Fatal("失败留下新活动关系")
			}
		})
	}
}

func TestSeaOrderRestoreConcurrentPostgres(t *testing.T) {
	f, order, _ := restoreFixture(t, biz.SeaDocumentStructureDirect)
	var wg sync.WaitGroup
	results := make(chan error, 2)
	start := make(chan struct{})
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := f.newUsecase().TransitionTermination(context.Background(), f.organizationID, f.actorID, order.ID, order.Version, biz.OrderTerminationActive, nil, "并发恢复")
			results <- err
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	success := 0
	for err := range results {
		if err == nil {
			success++
		}
	}
	if success != 1 {
		t.Fatalf("并发恢复成功%d次", success)
	}
	if count := f.data.db.SeaMasterBillOrderLink.Query().Where(linkent.OrderIDEQ(order.ID), linkent.StatusEQ(linkent.StatusACTIVE)).CountX(context.Background()); count != 1 {
		t.Fatalf("活动关系%d条", count)
	}
}

func TestSeaOrderRestoreClosedUnlockedMemberPostgres(t *testing.T) {
	f, order, source := restoreFixture(t, biz.SeaDocumentStructureHouse)
	ctx := context.Background()
	other := f.data.db.Order.Create().SetIdempotencyKey(uuid.NewString()).SetOrganizationID(f.organizationID).SetCustomerID(f.partnerID).SetOrderNo("CLOSED" + f.suffix).SetBusinessType(orderent.BusinessTypeSE).SetTradeDirection(orderent.TradeDirectionExport).SetTradeTerm(orderent.TradeTermFOB).SetPaymentTerm(orderent.PaymentTermPREPAID).SetFlowStatus(orderent.FlowStatusDOCUMENT_RELEASED).SetClosureStatus(orderent.ClosureStatusCLOSED).SetClosureReason("正常完结").SetClosedAt(time.Now()).SetClosedBy(f.actorID).SaveX(ctx)
	f.data.db.SeaMasterBillOrderLink.Create().SetOrganizationID(f.organizationID).SetOrderID(other.ID).SetMasterBillID(source.MasterBillID).SetTransportExecutionID(source.TransportExecutionID).SetDocumentStructure(linkent.DocumentStructureHOUSE).SaveX(ctx)
	if _, err := f.newUsecase().TransitionTermination(ctx, f.organizationID, f.actorID, order.ID, order.Version, biz.OrderTerminationActive, nil, "同批已完结但未锁可恢复"); err != nil {
		t.Fatal(err)
	}
}

func TestSeaOrderRestoreActionProjection(t *testing.T) {
	now := time.Now()
	for _, state := range []biz.OrderTerminationStatus{biz.OrderTerminationTerminated, biz.OrderTerminationTerminating} {
		order := &biz.Order{BusinessType: biz.OrderBusinessSE, TerminationStatus: state, ClosureStatus: biz.OrderClosureOpen, LockedAt: &now}
		canRestore := false
		for _, action := range orderAllowedActions(order) {
			if action == biz.OrderActionCancelTermination {
				canRestore = true
			}
		}
		if canRestore != (state == biz.OrderTerminationTerminating) {
			t.Fatalf("锁定状态动作错误: %s %v", state, canRestore)
		}
	}
}
