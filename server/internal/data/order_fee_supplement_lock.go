package data

import (
	"context"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
)

// lockOrdersForFeeEconomics 固定顺序锁定经济来源关联的完整订单集合，并在锁内重验。
func lockOrdersForFeeEconomics(ctx context.Context, tx *ent.Tx, organizationID, orderID uuid.UUID) (*ent.Order, error) {
	order, err := tx.Order.Query().Where(orderent.IDEQ(orderID), orderent.OrganizationIDEQ(organizationID)).ForUpdate().Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrOrderNotFound, nil)
	}
	return order, nil
}

func lockOrderForSupplementInternal(ctx context.Context, tx *ent.Tx, organizationID, orderID uuid.UUID) (*biz.OrderFeeSupplementLockEvidence, error) {
	order, err := lockOrdersForFeeEconomics(ctx, tx, organizationID, orderID)
	if err != nil {
		return nil, err
	}
	return supplementLockEvidenceForOrder(ctx, tx.Client(), organizationID, orderID, order)
}

func supplementLockEvidenceForOrder(ctx context.Context, client *ent.Client, organizationID, orderID uuid.UUID, order *ent.Order) (*biz.OrderFeeSupplementLockEvidence, error) {
	if order.TerminationStatus == orderent.TerminationStatusTERMINATED {
		return nil, biz.ErrOrderTerminated
	}
	if order.TerminationStatus != orderent.TerminationStatusACTIVE {
		return nil, biz.ErrOrderTerminationInProgress
	}
	if err := validateOrderApprovalSnapshot(ctx, client, order); err != nil {
		return nil, err
	}
	record, err := currentManualOrderLock(ctx, client, order)
	if err != nil {
		return nil, err
	}
	businessType, err := orderAccessBusinessType(order.BusinessType)
	if err != nil {
		return nil, err
	}
	return &biz.OrderFeeSupplementLockEvidence{
		LockRecordID:             &record.ID,
		ApprovedFeeReviewEventID: order.ApprovedFeeReviewEventID,
		FeeContentVersion:        order.FeeContentVersion,
		FeeReviewVersion:         order.FeeReviewVersion,
		OrderNo:                  order.OrderNo,
		BusinessType:             string(businessType),
		BusinessLocked:           order.LockedAt != nil,
		BusinessLockGeneration:   order.LockGeneration,
	}, nil
}

func (r *orderFeeSupplementRepo) LockOrderForSupplement(ctx context.Context, organizationID, orderID uuid.UUID) (*biz.OrderFeeSupplementLockEvidence, error) {
	var evidence *biz.OrderFeeSupplementLockEvidence
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		result, lockErr := lockOrderForSupplementInternal(ctx, tx, organizationID, orderID)
		if lockErr != nil {
			return lockErr
		}
		evidence = result
		return nil
	})
	if err != nil {
		return nil, err
	}
	return evidence, nil
}

func (r *orderFeeSupplementRepo) HasRealtimeLockGrant(ctx context.Context, organizationID, orderID, userID uuid.UUID, isBootstrapAdmin bool) (bool, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return false, err
	}
	_, transactional := transactionFromContext(ctx)
	return hasOrderReviewPermission(ctx, client, organizationID, orderID, userID, transactional)
}

// ---------------------------------------------------------------------------
// 申请持久化
// ---------------------------------------------------------------------------
