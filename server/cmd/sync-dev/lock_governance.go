package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	correctionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeecorrectionrequest"
	orderlockrecordent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlockrecord"
	orderunlockrequestent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderunlockrequest"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seamasterbillversionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillversion"
	seatransportexecutionversionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecutionversion"
	"github.com/shopspring/decimal"
	"time"
)

type lockSeedSpec struct {
	manualLockedBy uuid.UUID
}

// ensureOrderLockedWithRecord 模拟真实锁定链路：为已具备 ACTIVE 主单关系的订单
// 创建 SE 单证不可变版本快照、订单锁字段与锁定记录。已存在种子锁定记录时直接
// 返回；订单已被真实业务锁定（锁代次大于零）时不改写既有锁事实。仅支持
// DIRECT 单证结构，HOUSE 锁定还需要 HBL 版本与快照，不在本种子范围。
func ensureOrderLockedWithRecord(ctx context.Context, sc *seedContext, ord *ent.Order, spec lockSeedSpec) (*ent.OrderLockRecord, error) {
	tx := sc.tx
	company := sc.company

	idemKey := "DEV-LOCK-" + ord.OrderNo
	existing, _ := tx.OrderLockRecord.Query().Where(
		orderlockrecordent.OrganizationIDEQ(company.ID),
		orderlockrecordent.IdempotencyKeyEQ(idemKey),
	).First(ctx)
	if existing != nil {
		return existing, nil
	}
	if ord.LockGeneration > 0 {
		byGen, err := tx.OrderLockRecord.Query().Where(
			orderlockrecordent.OrderIDEQ(ord.ID),
			orderlockrecordent.GenerationEQ(ord.LockGeneration),
		).First(ctx)
		if err != nil && !ent.IsNotFound(err) {
			return nil, err
		}
		if byGen == nil {
			return nil, fmt.Errorf("订单 %s 已有锁代次 %d 但无锁定记录，跳过种子锁定", ord.OrderNo, ord.LockGeneration)
		}
		return byGen, nil
	}

	link, err := tx.SeaMasterBillOrderLink.Query().Where(
		seamasterbillorderlinkent.OrganizationIDEQ(company.ID),
		seamasterbillorderlinkent.OrderIDEQ(ord.ID),
		seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
	).First(ctx)
	if err != nil {
		return nil, fmt.Errorf("订单 %s 缺少 ACTIVE 主单关系: %w", ord.OrderNo, err)
	}
	hblCount, err := tx.SeaHouseBill.Query().Where(
		seahousebillent.OrganizationIDEQ(company.ID),
		seahousebillent.OrderIDEQ(ord.ID),
	).Count(ctx)
	if err != nil {
		return nil, err
	}
	if hblCount > 0 {
		return nil, fmt.Errorf("订单 %s 为 HOUSE 结构，种子锁定仅支持 DIRECT", ord.OrderNo)
	}
	mbl, err := tx.SeaMasterBill.Get(ctx, link.MasterBillID)
	if err != nil {
		return nil, err
	}
	exec, err := tx.SeaTransportExecution.Get(ctx, link.TransportExecutionID)
	if err != nil {
		return nil, err
	}

	lockedAt := time.Now().UTC()
	if ord.LockedAt != nil {
		lockedAt = *ord.LockedAt
	}
	lockGeneration := uint64(1)
	orderVersionAtLock := ord.Version + 1

	var manualActor *uuid.UUID
	orderUpdate := tx.Order.UpdateOne(ord).
		SetLockedAt(lockedAt).
		SetLockGeneration(lockGeneration).
		SetLockSource(orderent.LockSourceMANUAL).
		SetVersion(orderVersionAtLock)
	recordCreate := tx.OrderLockRecord.Create().
		SetOrganizationID(company.ID).
		SetOrderID(ord.ID).
		SetOrderNo(ord.OrderNo).
		SetBusinessType(orderlockrecordent.BusinessTypeSE).
		SetGeneration(lockGeneration).
		SetLockSource(orderlockrecordent.LockSourceMANUAL).
		SetLockedAt(lockedAt).
		SetOrderVersionAtLock(orderVersionAtLock).
		SetIdempotencyKey(idemKey).
		SetRequestFingerprint("DEV-LOCK-FP-" + ord.OrderNo).
		SetMasterBillID(mbl.ID).
		SetTransportExecutionID(exec.ID)
	orderUpdate = orderUpdate.SetLockedBy(spec.manualLockedBy)
	recordCreate = recordCreate.SetLockedBy(spec.manualLockedBy)
	manualActor = &spec.manualLockedBy
	snapshot, fingerprint, err := data.LoadOrderFeeReviewSnapshot(ctx, tx.Client(), ord.ID)
	if err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(snapshot)
	if err != nil {
		return nil, err
	}
	recordCreate = recordCreate.SetFeeSnapshot(encoded).SetFeeContentVersion(ord.FeeContentVersion).
		SetFeeContentFingerprint(fingerprint).SetReviewComment("开发演示：订单与费用已核对，订单已锁定")

	if _, err := orderUpdate.Save(ctx); err != nil {
		return nil, err
	}

	mblVersionID, err := ensureSeedMasterBillVersion(ctx, tx, company.ID, mbl, manualActor)
	if err != nil {
		return nil, err
	}
	teVersionID, err := ensureSeedTransportExecutionVersion(ctx, tx, company.ID, exec, manualActor)
	if err != nil {
		return nil, err
	}
	rec, err := recordCreate.
		SetMasterBillVersionID(mblVersionID).
		SetTransportExecutionVersionID(teVersionID).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	return rec, nil
}

// ensureSeedMasterBillVersion 为锁定快照创建 MBL 不可变版本；开发种子使用稳定
// 占位内容哈希，后续真实锁定会按内容哈希比对并自行生成新版本。
func ensureSeedMasterBillVersion(ctx context.Context, tx *ent.Tx, orgID uuid.UUID, mbl *ent.SeaMasterBill, actorID *uuid.UUID) (uuid.UUID, error) {
	if mbl.CurrentVersionID != nil {
		return *mbl.CurrentVersionID, nil
	}
	nextNo := uint64(1)
	latest, _ := tx.SeaMasterBillVersion.Query().
		Where(seamasterbillversionent.MasterBillIDEQ(mbl.ID)).
		Order(ent.Desc(seamasterbillversionent.FieldVersionNo)).
		First(ctx)
	if latest != nil {
		nextNo = latest.VersionNo + 1
	}
	created, err := tx.SeaMasterBillVersion.Create().SetBusinessType("SE").
		SetOrganizationID(orgID).
		SetMasterBillID(mbl.ID).
		SetVersionNo(nextNo).
		SetSourceEntityVersion(mbl.Version).
		SetShippingLineID(mbl.ShippingLineID).
		SetMasterNo(mbl.MasterNo).
		SetNormalizedMasterNo(mbl.NormalizedMasterNo).
		SetStatus(seamasterbillversionent.Status(mbl.Status)).
		SetContentHash("devseed-mbl-" + mbl.MasterNo).
		SetSource(seamasterbillversionent.SourceORDER_LOCK).
		SetNillableCreatedBy(actorID).
		Save(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if _, err := tx.SeaMasterBill.UpdateOneID(mbl.ID).SetCurrentVersionID(created.ID).Save(ctx); err != nil {
		return uuid.Nil, err
	}
	return created.ID, nil
}

// ensureSeedTransportExecutionVersion 为锁定快照创建航次执行不可变版本，语义与
// MBL 版本一致。
func ensureSeedTransportExecutionVersion(ctx context.Context, tx *ent.Tx, orgID uuid.UUID, exec *ent.SeaTransportExecution, actorID *uuid.UUID) (uuid.UUID, error) {
	if exec.CurrentVersionID != nil {
		return *exec.CurrentVersionID, nil
	}
	nextNo := uint64(1)
	latest, _ := tx.SeaTransportExecutionVersion.Query().
		Where(seatransportexecutionversionent.TransportExecutionIDEQ(exec.ID)).
		Order(ent.Desc(seatransportexecutionversionent.FieldVersionNo)).
		First(ctx)
	if latest != nil {
		nextNo = latest.VersionNo + 1
	}
	created, err := tx.SeaTransportExecutionVersion.Create().
		SetOrganizationID(orgID).
		SetTransportExecutionID(exec.ID).
		SetVersionNo(nextNo).
		SetSourceEntityVersion(exec.Version).
		SetShippingLineID(exec.ShippingLineID).
		SetNillableOriginLocationID(exec.OriginLocationID).
		SetNillableDischargeLocationID(exec.DischargeLocationID).
		SetVesselName(exec.VesselName).
		SetVoyageNo(exec.VoyageNo).
		SetContentHash("devseed-te-" + exec.VesselName + "-" + exec.VoyageNo).
		SetSource(seatransportexecutionversionent.SourceORDER_LOCK).
		SetNillableCreatedBy(actorID).
		Save(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if _, err := tx.SeaTransportExecution.UpdateOneID(exec.ID).SetCurrentVersionID(created.ID).Save(ctx); err != nil {
		return uuid.Nil, err
	}
	return created.ID, nil
}

// 8. 统一人工审核锁、钉钉解锁审批与锁后费用变更补审
func seedOrderLockGovernance(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company

	zhaofang := sc.users["zhaofang"]
	zhangqiang := sc.users["zhangqiang"]
	if zhaofang == nil || zhangqiang == nil {
		return fmt.Errorf("缺少订单锁治理所需测试员工 (zhaofang/zhangqiang)")
	}

	// 已结清订单仍由明确的人工审核人员审核并锁定。
	ord2 := sc.orders["SE26090002"]
	if ord2 == nil {
		return fmt.Errorf("缺少订单 SE26090002")
	}
	lockRec2, err := ensureOrderLockedWithRecord(ctx, sc, ord2, lockSeedSpec{manualLockedBy: zhaofang.ID})
	if err != nil {
		return fmt.Errorf("锁定订单 SE26090002: %w", err)
	}

	// 销售张强对已审核订单发起钉钉解锁审批（审批中）
	unlockExists, _ := tx.OrderUnlockRequest.Query().Where(
		orderunlockrequestent.OrganizationIDEQ(co.ID),
		orderunlockrequestent.IdempotencyKeyEQ("DEV-UNLOCK-SE26090002"),
	).Exist(ctx)
	if !unlockExists {
		_, err := tx.OrderUnlockRequest.Create().
			SetOrganizationID(co.ID).
			SetOrderID(ord2.ID).
			SetOrderNo(ord2.OrderNo).
			SetBusinessType(orderunlockrequestent.BusinessTypeSE).
			SetLockRecordID(lockRec2.ID).
			SetLockGeneration(lockRec2.Generation).
			SetRequestedBy(zhangqiang.ID).
			SetRequestedAt(time.Now().UTC()).
			SetReason("客户要求更正提单收货人抬头，需解锁改单后重新提交锁定").
			SetExpectedOrderVersion(lockRec2.OrderVersionAtLock).
			SetIdempotencyKey("DEV-UNLOCK-SE26090002").
			SetRequestFingerprint("DEV-UNLOCK-FP-SE26090002").
			SetRoute(orderunlockrequestent.RouteDINGTALK_APPROVAL).
			SetStatus(orderunlockrequestent.StatusPENDING_APPROVAL).
			SetDingtalkProcessInstanceID("DEV-DING-SE26090002-0001").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建解锁审批申请: %w", err)
		}
	}

	// 仅新建演示票创建锁后待补审 ADD；批准前不进入正式费用。
	ord4, err := tx.Order.Query().Where(orderent.OrganizationIDEQ(co.ID), orderent.OrderNoEQ("SE26090004")).First(ctx)
	if err != nil {
		return err
	}
	if !sc.newOrderIDs[ord4.ID] {
		return nil
	}
	lockRec4, err := ensureOrderLockedWithRecord(ctx, sc, ord4, lockSeedSpec{manualLockedBy: zhaofang.ID})
	if err != nil {
		return err
	}
	snapshot, _, err := data.LoadOrderFeeReviewSnapshot(ctx, tx.Client(), ord4.ID)
	if err != nil {
		return err
	}
	if len(snapshot.Fees) == 0 {
		return fmt.Errorf("演示订单缺少费用模板")
	}
	after := *snapshot.Fees[0]
	after.ID = uuid.New()
	after.Direction = biz.OrderFeePayable
	after.Quantity = decimal.NewFromInt(1)
	after.UnitPrice = decimal.NewFromInt(780)
	after.TotalAmount = decimal.NewFromInt(780)
	after.NetAmount = decimal.NewFromInt(780)
	after.TaxAmount = decimal.Zero
	after.BaseCurrencyAmount = after.TotalAmount.Mul(after.ExchangeRate).RoundBank(8)
	after.HasActiveBill = false
	payload, err := json.Marshal(&after)
	if err != nil {
		return err
	}
	_, err = tx.OrderFeeCorrectionRequest.Create().SetOrganizationID(co.ID).SetOrderID(ord4.ID).
		SetOperation(correctionent.OperationADD).SetAfterSnapshot(payload).
		SetLockRecordID(lockRec4.ID).SetLockGeneration(lockRec4.Generation).
		SetApprovedFeeContentVersion(ord4.FeeContentVersion).SetApprovedFeeReviewVersion(ord4.FeeReviewVersion).
		SetReason("目的港拖车附加费漏录，供应商账单已核对，申请补审").
		SetIdempotencyKey("DEV-CORRECTION-SE26090004-TRUCK").SetRequestFingerprint(biz.FeeReviewHash(payload)).
		SetRequestedBy(sc.users["wangli"].ID).SetRequestedAt(time.Now().UTC()).Save(ctx)
	if err != nil {
		return err
	}

	return nil
}

// 7. 提成方案与分配
