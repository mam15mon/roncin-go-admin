import type { Key, KeyboardEvent } from 'react';
import { normalizeDecimalInput } from '@/utils/decimal';
import { trimDecimal } from '@/utils/format';
import { RECEIVABLE } from './feeConstants';
import type { FeeSaveRowError } from './feeSave';

/**
 * 数量、单价的校验错误直接显示在输入框下方；ProTable 行内默认放进点击才弹出的气泡，
 * 业务人员只看到红框不知原因。
 */
export const inlineFieldError = { errorType: 'inline' } as Record<
  string,
  unknown
>;

/** 输入框展示用：去掉后端 decimal 的小数尾零（1.0000 → 1），空值原样保留。 */
export const trimDecimalInput = (value?: string) =>
  value ? trimDecimal(value) : value;

/** 已保存费用进入行内表单前，数量与单价按去尾零文本展示；比较与提交仍按数值。 */
export const toFeeFormRow = (fee: API.OrderFee): API.OrderFee => ({
  ...fee,
  quantity: trimDecimalInput(fee.quantity),
  unitPrice: trimDecimalInput(fee.unitPrice),
});

/** 费用行按当前可见列顺序切换输入字段，跳过清空及带入等辅助按钮。 */
export const handleFeeRowTab = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey)
    return;
  const target = event.target;
  if (
    !(
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement
    )
  )
    return;
  const fields = Array.from(
    event.currentTarget.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement
    >('input:not([type="hidden"]):not([type="checkbox"]), textarea'),
  ).filter(
    (field) =>
      !field.disabled &&
      field.tabIndex >= 0 &&
      field.getClientRects().length > 0,
  );
  const index = fields.indexOf(target);
  if (index < 0) return;
  const next = fields[index + (event.shiftKey ? -1 : 1)];
  if (!next) return;
  event.preventDefault();
  event.stopPropagation();
  next.focus();
};

export const positiveDecimalRule =
  (pattern: RegExp, messageText: string) => (_: unknown, value?: string) => {
    if (!value) return Promise.resolve();
    // 先去掉小数尾部零再匹配，避免 "211.04500" 这类合法输入被固定位数正则误拒。
    const normalized = normalizeDecimalInput(String(value));
    if (!pattern.test(normalized) || Number(normalized) <= 0) {
      return Promise.reject(new Error(messageText));
    }
    return Promise.resolve();
  };

/**
 * 计费单位或带入数量变化后重跑数量字段规则；校验失败只展示错误，不抛出。
 * ProTable 列回调给出的 rowKey 可能是 ['id'] 形式的路径，validateFields 按段
 * 精确匹配，须先展平，否则静默匹配不到字段。
 */
export const revalidateQuantity = (
  form: { validateFields: (names: Key[][]) => Promise<unknown> } | undefined,
  rowKey: Key | Key[] | undefined,
) => {
  if (!form || rowKey === undefined) return;
  void form
    .validateFields([[...[rowKey].flat(), 'quantity']])
    .catch(() => undefined);
};

/** 费用字段标签：行错误提示用。 */
export const feeFieldLabels: Record<string, string> = {
  feeSettingId: '费用项目',
  settlementPartyId: '结算单位',
  currency: '币种',
  billingUnitId: '计费单位',
  quantity: '数量',
  unitPrice: '单价',
  taxRate: '税率',
  note: '备注',
  exchangeRateOverride: '汇率',
  version: '版本',
};

export const sideName = (direction: number) =>
  direction === RECEIVABLE ? 'receivable' : 'payable';

export type FeeRowErrors = {
  receivable: FeeSaveRowError[];
  payable: FeeSaveRowError[];
  rateDetail?: string;
};

export function refreshedFeeFormFields(item: API.OrderFee) {
  return {
    feeSettingId: item.feeSettingId,
    feeName: item.feeName,
    feeCode: item.feeCode,
    settlementPartyId: item.settlementPartyId,
    settlementPartyName: item.settlementPartyName,
    currency: item.currency,
    billingUnitId: item.billingUnitId,
    billingUnit: item.billingUnit,
    quantity: trimDecimalInput(item.quantity),
    unitPrice: trimDecimalInput(item.unitPrice),
    note: item.note ?? '',
    taxRate: item.taxRate ?? '',
    exchangeRateOverride: undefined,
    useSystemExchangeRate: undefined,
    quantitySource: item.quantitySource,
  };
}
