import { useRef } from 'react';
import {
  OrderAllowedAction,
  OrderClosureStatus,
  OrderTerminationStatus,
} from '@/enums.generated';
import type { OrderStatusSectionActions } from '../components/detail/OrderStatusSection';
import {
  confirmOrderClosure,
  confirmOrderFlow,
  confirmOrderTermination,
} from '../order-detail-transitions';
import type { OrderBusinessWritePolicy } from '../use-order-lock-state';
import type {
  OrderDetailApp,
  OrderDetailData,
  OrderDetailLockState,
} from './types';
import type { OrderDetailExternalSync } from './useOrderDetailExternalSync';

type Options = {
  data: Pick<OrderDetailData, 'order' | 'loadData'>;
  refreshLockState: OrderDetailLockState['refresh'];
  lockWritePolicy: OrderBusinessWritePolicy;
  reopenBlockedReason?: string;
  ensureBusinessWriteAllowed: () => boolean;
  canOperateOrganization: (organizationId?: string) => boolean;
  sync: Pick<
    OrderDetailExternalSync,
    'changeNotice' | 'explicitRefreshTokenRef'
  >;
  app: OrderDetailApp;
  getModalOwnerSignal: () => AbortSignal;
};

export function useOrderDetailStatusActions({
  data: { order, loadData },
  refreshLockState,
  lockWritePolicy,
  reopenBlockedReason,
  ensureBusinessWriteAllowed,
  canOperateOrganization,
  sync: { changeNotice, explicitRefreshTokenRef },
  app: { modal, message },
  getModalOwnerSignal,
}: Options) {
  const statusTransitionConfirmOpenRef = useRef(false);
  const reopenBlockedReasonRef = useRef(reopenBlockedReason);
  reopenBlockedReasonRef.current = reopenBlockedReason;
  const orderRef = useRef(order);
  orderRef.current = order;

  if (!order) return undefined;

  const businessWritesDisabled = lockWritePolicy.disabled;
  const ensureStatusActionAllowed = (
    action: number,
    options: {
      requiresBusinessWrite?: boolean;
      targetFlowStatus?: number;
    } = {},
  ) => {
    const currentOrder = orderRef.current;
    if (!currentOrder) {
      message.warning('订单数据已失效，请刷新后重试');
      return false;
    }
    if (!canOperateOrganization(currentOrder.organizationId)) {
      message.warning('请切换至订单所属分公司工作台办理');
      return false;
    }
    if (
      action === OrderAllowedAction.ORDER_ALLOWED_ACTION_CLOSE &&
      currentOrder.feeReview?.hasPendingChange === true
    ) {
      message.warning('存在待审费用变更，请先处理后再完结');
      return false;
    }
    if (
      action === OrderAllowedAction.ORDER_ALLOWED_ACTION_REOPEN &&
      reopenBlockedReasonRef.current
    ) {
      message.warning(reopenBlockedReasonRef.current);
      return false;
    }
    if (currentOrder.allowedActions?.includes(action) !== true) {
      message.warning('订单状态已变化，请刷新后重试');
      return false;
    }
    if (
      options.targetFlowStatus !== undefined &&
      currentOrder.allowedTargetFlowStatuses?.includes(
        options.targetFlowStatus,
      ) !== true
    ) {
      message.warning('该目标状态当前不可流转，请刷新后重试');
      return false;
    }
    if (options.requiresBusinessWrite) {
      return ensureBusinessWriteAllowed();
    }
    return true;
  };

  const refreshStatusState = async (updatedOrder?: API.Order) => {
    const token = explicitRefreshTokenRef.current;
    const results = await Promise.allSettled([loadData(), refreshLockState()]);
    if (token !== explicitRefreshTokenRef.current) return;
    if (
      results[0].status === 'fulfilled' &&
      updatedOrder &&
      order &&
      results[0].value?.order
    ) {
      changeNotice.acceptTransition(
        order,
        updatedOrder,
        results[0].value.order,
      );
    }
    if (results.some((result) => result.status === 'rejected')) {
      message.warning('状态已更新，但最新数据刷新失败，请手动刷新');
    }
  };

  const openStatusConfirmation = (
    open: (
      afterClose: () => void,
      onCompleted: (updatedOrder: API.Order) => Promise<void>,
    ) => boolean,
  ) => {
    if (statusTransitionConfirmOpenRef.current) return;
    statusTransitionConfirmOpenRef.current = true;
    const token = explicitRefreshTokenRef.current;
    const opened = open(
      () => {
        statusTransitionConfirmOpenRef.current = false;
      },
      async (updatedOrder) => {
        if (token !== explicitRefreshTokenRef.current) return;
        await refreshStatusState(updatedOrder);
      },
    );
    if (!opened) statusTransitionConfirmOpenRef.current = false;
  };

  const confirmFlow = (targetStatus: number) => {
    if (
      !ensureStatusActionAllowed(
        OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW,
        { requiresBusinessWrite: true, targetFlowStatus: targetStatus },
      )
    ) {
      return;
    }
    openStatusConfirmation((afterClose, onCompleted) =>
      confirmOrderFlow({ modal, message }, order, targetStatus, onCompleted, {
        afterClose,
        signal: getModalOwnerSignal(),
        canSubmit: () =>
          ensureStatusActionAllowed(
            OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW,
            { requiresBusinessWrite: true, targetFlowStatus: targetStatus },
          ),
      }),
    );
  };

  const confirmTermination = (targetStatus: number) => {
    const action =
      targetStatus ===
      OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATING
        ? OrderAllowedAction.ORDER_ALLOWED_ACTION_START_TERMINATION
        : targetStatus ===
            OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATED
          ? OrderAllowedAction.ORDER_ALLOWED_ACTION_COMPLETE_TERMINATION
          : OrderAllowedAction.ORDER_ALLOWED_ACTION_CANCEL_TERMINATION;
    const requiresBusinessWrite =
      action === OrderAllowedAction.ORDER_ALLOWED_ACTION_START_TERMINATION;
    if (!ensureStatusActionAllowed(action, { requiresBusinessWrite })) return;
    openStatusConfirmation((afterClose, onCompleted) =>
      confirmOrderTermination(
        { modal, message },
        order,
        targetStatus,
        onCompleted,
        {
          afterClose,
          signal: getModalOwnerSignal(),
          canSubmit: () =>
            ensureStatusActionAllowed(action, { requiresBusinessWrite }),
        },
      ),
    );
  };

  const confirmClosure = (targetStatus: number) => {
    const action =
      targetStatus === OrderClosureStatus.ORDER_CLOSURE_STATUS_CLOSED
        ? OrderAllowedAction.ORDER_ALLOWED_ACTION_CLOSE
        : OrderAllowedAction.ORDER_ALLOWED_ACTION_REOPEN;
    if (!ensureStatusActionAllowed(action)) return;
    openStatusConfirmation((afterClose, onCompleted) =>
      confirmOrderClosure(
        { modal, message },
        order,
        targetStatus,
        onCompleted,
        {
          afterClose,
          signal: getModalOwnerSignal(),
          canSubmit: () => ensureStatusActionAllowed(action),
        },
      ),
    );
  };

  const canOperateOrderWorkspace = canOperateOrganization(order.organizationId);
  const hasServerAction = (action: number) =>
    order.allowedActions?.includes(action) === true;
  const canUseAction = (action: number) =>
    canOperateOrderWorkspace && hasServerAction(action);
  const flowDisabledReason = !canOperateOrderWorkspace
    ? '请切换至订单所属分公司工作台办理'
    : !hasServerAction(OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW)
      ? '当前账号无状态流转权限'
      : lockWritePolicy.reason;
  const statusActions: OrderStatusSectionActions = {
    transitionFlow: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW,
    )
      ? confirmFlow
      : undefined,
    flowDisabled: businessWritesDisabled,
    flowDisabledReason,
    startTermination: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_START_TERMINATION,
    )
      ? {
          onClick: () =>
            confirmTermination(
              OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATING,
            ),
          disabled: businessWritesDisabled,
          disabledReason: lockWritePolicy.reason,
        }
      : undefined,
    completeTermination: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_COMPLETE_TERMINATION,
    )
      ? {
          onClick: () =>
            confirmTermination(
              OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATED,
            ),
        }
      : undefined,
    cancelTermination: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_CANCEL_TERMINATION,
    )
      ? {
          onClick: () =>
            confirmTermination(
              OrderTerminationStatus.ORDER_TERMINATION_STATUS_ACTIVE,
            ),
        }
      : undefined,
    close: canUseAction(OrderAllowedAction.ORDER_ALLOWED_ACTION_CLOSE)
      ? {
          onClick: () =>
            confirmClosure(OrderClosureStatus.ORDER_CLOSURE_STATUS_CLOSED),
          disabled: order.feeReview?.hasPendingChange === true,
          disabledReason:
            order.feeReview?.hasPendingChange === true
              ? '存在待审费用变更，请先处理后再完结'
              : undefined,
        }
      : undefined,
    closureDisabledReason: canOperateOrderWorkspace
      ? order.feeReview?.hasPendingChange === true
        ? '存在待审费用变更，请先处理后再完结'
        : '当前订单暂不可完结'
      : '请切换至订单所属分公司工作台办理',
    reopenDisabledReason: reopenBlockedReason,
    reopen: canUseAction(OrderAllowedAction.ORDER_ALLOWED_ACTION_REOPEN)
      ? {
          onClick: () =>
            confirmClosure(OrderClosureStatus.ORDER_CLOSURE_STATUS_OPEN),
          disabled: Boolean(reopenBlockedReason),
          disabledReason: reopenBlockedReason,
        }
      : undefined,
  };

  return { statusActions, canOperateOrderWorkspace };
}
