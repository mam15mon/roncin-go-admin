package biz

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
)

var (
	ErrOrderDeleteInvalidArgument = errors.BadRequest("ORDER_DELETE_INVALID_ARGUMENT", "请提供有效的订单、版本和删除原因（1 至 500 个字）")
	ErrOrderDeleteConflict        = errors.Conflict("ORDER_DELETE_CONFLICT", "订单已被更新，请刷新后重试")
	ErrOrderDeleteBlocked         = errors.Conflict("ORDER_DELETE_BLOCKED", "当前订单不能删除")
)

func NewOrderDeleteBlocked(message string) error {
	return errors.Conflict(ErrOrderDeleteBlocked.Reason, message)
}

// ValidateOrderDraftDeletionState 同时用于动作投影和订单锁内状态校验。
func ValidateOrderDraftDeletionState(businessType OrderBusinessType, flow OrderFlowStatus, termination OrderTerminationStatus, closure OrderClosureStatus, locked bool) error {
	switch {
	case !businessType.IsSea() && !businessType.IsAir():
		return NewOrderDeleteBlocked("当前订单品类不支持删除")
	case termination != OrderTerminationActive:
		return NewOrderDeleteBlocked("已进入终止流程的订单不能删除")
	case closure != OrderClosureOpen:
		return NewOrderDeleteBlocked("已结案的订单不能删除")
	case locked:
		return NewOrderDeleteBlocked("已审核锁定的订单不能删除")
	case businessType.IsImport() && flow != OrderFlowImportNotApplicable:
		return NewOrderDeleteBlocked("已开展进口服务的订单不能删除")
	case !businessType.IsImport() && flow != OrderFlowDraft:
		return NewOrderDeleteBlocked("只有草稿状态的出口订单可以删除")
	default:
		return nil
	}
}

func (uc *OrderUsecase) DeleteDraft(ctx context.Context, organizationID, actorID, id uuid.UUID, expectedVersion uint64, reason string) error {
	reason = strings.TrimSpace(reason)
	if organizationID == uuid.Nil || actorID == uuid.Nil || id == uuid.Nil || expectedVersion == 0 || reason == "" || utf8.RuneCountInString(reason) > 500 {
		return ErrOrderDeleteInvalidArgument
	}
	return uc.repo.DeleteDraft(ctx, organizationID, actorID, id, expectedVersion, reason)
}
