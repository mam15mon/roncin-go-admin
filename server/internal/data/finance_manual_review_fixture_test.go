package data

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	lockent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlockrecord"
)

// seedManualOrderReviewForTest 为隔离数据库夹具建立当前整票批准证据。
// 测试中直接修改费用后必须显式重建批准，不能依靠运行期兼容或回退。
func seedManualOrderReviewForTest(t *testing.T, d *Data, orderID, actorID uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	err := d.WithTx(ctx, func(tx *ent.Tx) error {
		client := tx.Client()
		o, err := client.Order.Query().Where(orderent.IDEQ(orderID)).ForUpdate().Only(ctx)
		if err != nil {
			return err
		}
		snapshot, fingerprint, err := loadFeeReviewSnapshot(ctx, client, orderID)
		if err != nil {
			return err
		}
		payload, err := json.Marshal(snapshot)
		if err != nil {
			return err
		}
		now := time.Now().UTC()
		if o.LockedAt != nil {
			_, err := client.OrderLockRecord.Update().Where(lockent.OrderIDEQ(orderID), lockent.UnlockedAtIsNil()).SetUnlockedAt(now).SetUnlockedBy(actorID).SetOrderVersionAtUnlock(o.Version).SetUnlockReason("测试重审").SetUnlockMode(lockent.UnlockModeROLE_DIRECT).Save(ctx)
			if err != nil {
				return err
			}
		}
		create := client.OrderLockRecord.Create().SetOrganizationID(o.OrganizationID).SetOrderID(o.ID).SetOrderNo(o.OrderNo).SetBusinessType(lockent.BusinessType(o.BusinessType)).SetGeneration(o.LockGeneration + 1).SetLockedBy(actorID).SetLockedAt(now).SetOrderVersionAtLock(o.Version + 1).SetFeeSnapshot(payload).SetFeeContentVersion(o.FeeContentVersion).SetFeeContentFingerprint(fingerprint).SetReviewComment("集成夹具人工审核").SetIdempotencyKey(uuid.NewString()).SetRequestFingerprint(fingerprint)
		if biz.OrderBusinessType(o.BusinessType).IsSea() {
			snapshot, snapshotErr := createSeaOrderLockSnapshot(ctx, tx, o.OrganizationID, o.ID, &actorID)
			if snapshotErr != nil {
				return snapshotErr
			}
			create.SetMasterBillID(snapshot.MasterBillID).SetMasterBillVersionID(snapshot.MasterBillVersionID).SetTransportExecutionID(snapshot.TransportExecutionID).SetTransportExecutionVersionID(snapshot.TransportExecutionVersionID)
		}
		_, err = create.Save(ctx)
		if err != nil {
			return err
		}
		return client.Order.UpdateOneID(orderID).SetLockedAt(now).SetLockedBy(actorID).SetLockSource(orderent.LockSourceMANUAL).SetLockGeneration(o.LockGeneration + 1).AddVersion(1).Exec(ctx)

	})
	if err != nil {
		t.Fatalf("建立整票费用批准夹具: %v", err)
	}
}

// markCommissionPaidForTest 通过真实预览及净额发放契约登记付款。
