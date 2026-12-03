import type { ActionType, ProColumns } from '@ant-design/pro-components';
import type { Key, RefObject } from 'react';
import type { FeeBillTrackingView } from './feeBillTracking';
import type { FeeColumnPreferenceScope } from './feeColumnPreference';
import type { FeeSideSummary } from './feeSummary';

export type OrderFeeDraftActions = {
  discard: () => void;
  hasDraft: () => boolean;
};

export interface OrderFeeTableTabsProps {
  draftActionsRef?: RefObject<OrderFeeDraftActions | undefined>;
  orderId: string;
  receivableActionRef: RefObject<ActionType | undefined>;
  payableActionRef: RefObject<ActionType | undefined>;
  receivableSummary?: FeeSideSummary;
  payableSummary?: FeeSideSummary;
  selectedReceivableFeeIds: Key[];
  setSelectedReceivableFeeIds: (keys: Key[]) => void;
  selectedPayableFeeIds: Key[];
  setSelectedPayableFeeIds: (keys: Key[]) => void;
  setAllReceivableItems: (items: API.OrderFee[]) => void;
  setAllPayableItems: (items: API.OrderFee[]) => void;
  setReceivableSummary: (summary: FeeSideSummary) => void;
  setPayableSummary: (summary: FeeSideSummary) => void;
  canCreateFinanceBills: boolean;
  canCreateFees: boolean;
  canUpdateFees: boolean;
  canDeleteFees: boolean;
  /** 订单费用税率更改权限（access.canEditFeeTaxRate）；无权限时税率列只读。 */
  canEditFeeTaxRate?: boolean;
  /** 订单费用汇率覆盖权限（access.canOverrideFeeExchangeRate）；无权限时汇率列只读。 */
  canOverrideFeeExchangeRate?: boolean;
  /** 外部「刷新」确认丢弃草稿后递增，两表整体重建并重新加载。 */
  reloadToken?: number;
  /** 任一侧存在未保存修改时通知页面（刷新前确认用）。 */
  onDraftChange?: (hasDraft: boolean) => void;
  feeWritesDisabled: boolean;
  /**
   * 行内输入与新增入口是否按审核状态锁定。父级在审核状态后台重读期间沿用最近确认
   * 的状态，避免保存后整表收起成只读文本再展开造成跳动；未传入时与
   * feeWritesDisabled 一致。提交与财务动作始终由 feeWritesDisabled 判定。
   */
  feeRowsLocked?: boolean;
  feeRowsLockedReason?: string;
  loadFees?: () => Promise<API.OrderFee[]>;
  onOpenBillWorkbench: (feeIds: string[]) => void;
  getTableColumns?: (direction: number) => ProColumns<API.OrderFee>[];

  feeSettings?: API.OrderFeeSettingOption[];
  settlementParties?: { id?: string; name?: string; code?: string }[];
  currencies?: API.Currency[];
  billingUnits?: API.BillingUnit[];
  order?: API.Order;
  customerName?: string;
  onOpenQuickAddFee?: () => void;
  /** 快捷新建往来单位；direction 为发起入口所在侧，决定默认往来角色。 */
  onOpenQuickAddPartner?: (direction: number) => void;
  /** 列偏好隔离范围（用户 + 当前组织）；缺省时设置仅当前页面会话内生效。 */
  columnSettingScope?: FeeColumnPreferenceScope;
  /** 关联账单投影；仅当页面具备财务费用读取权限时提供，两表共用一次查询。 */
  feeBillTracking?: FeeBillTrackingView;
  /** 费用写入成功后的通知（页面据此刷新关联账单投影）。 */
  onFeeSaved?: (feeContentVersion?: string) => void;
  /** 任一侧整表保存或批量删除进行中；父级据此暂停外部变动比较，避免把本人写入当成外部变动。 */
  onSavingChange?: (saving: boolean) => void;
}

export type ResolvedOrderFeeTableTabsProps = OrderFeeTableTabsProps &
  Required<
    Pick<
      OrderFeeTableTabsProps,
      | 'canEditFeeTaxRate'
      | 'canOverrideFeeExchangeRate'
      | 'feeRowsLocked'
      | 'reloadToken'
    >
  >;
