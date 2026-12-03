import { useQueries } from '@tanstack/react-query';
import { type Key, useCallback, useEffect, useState } from 'react';
import { calculateExactFeeTotal, normalizeDecimalInput } from '@/utils/decimal';
import {
  type FeeExchangeRateError,
  type FeeExchangeRateInput,
  fetchFeeExchangeRate,
} from '../../fee-exchange-rate';
import { validExchangeRateOverride, validTaxRateInput } from './feeSave';
import type { FeeRowPreview } from './orderFeeOptionalColumns';

/** 行内编辑时汇率列的实时预览状态。 */
type ExchangeRatePreview = {
  status: 'loading' | 'resolved' | 'missing' | 'error';
  rate?: string;
};

/** 行内编辑时总金额列的实时预览。 */

type RowEditPreview = Omit<FeeRowPreview, 'rate'> & {
  rate?: ExchangeRatePreview;
};

type OrderFeePreviewOptions = {
  orderId: string;
  reloadToken: number;
  receivableEditable: Key[];
  payableEditable: Key[];
  feeSettings?: API.OrderFeeSettingOption[];
  loadFees?: () => Promise<API.OrderFee[]>;
  refreshDirty: (direction: number) => void;
};

export function useOrderFeePreviews({
  orderId,
  reloadToken,
  receivableEditable,
  payableEditable,
  feeSettings,
  loadFees,
  refreshDirty,
}: OrderFeePreviewOptions) {
  // 行内编辑的实时预览：按行 key 记录汇率解析进度、总金额与费用代码，
  // 币种/单价/数量/费用项目变化即刷新，保存后以后端落库值为准。
  const [draftRowPreviews, setRowPreviews] = useState<
    Record<string, RowEditPreview>
  >({});
  const rateScope = `${orderId}:${reloadToken}`;
  const [rateRequests, setRateRequests] = useState<{
    scope: string;
    rows: Record<string, FeeExchangeRateInput>;
  }>({ scope: rateScope, rows: {} });
  const editableRows = new Set(
    [...receivableEditable, ...payableEditable].map(String),
  );
  const requestedRows =
    rateRequests.scope === rateScope
      ? Object.entries(rateRequests.rows).filter(([key]) =>
          editableRows.has(key),
        )
      : [];
  // 相同订单、方向和币种共用一个查询，避免多行同时编辑时重复取同一参考汇率。
  const rateInputs = [
    ...new Map(
      requestedRows.map(([, input]) => [
        `${input.direction}:${input.currency}`,
        input,
      ]),
    ).values(),
  ];
  const rateQueries = useQueries({
    queries: rateInputs.map((input) => ({
      queryKey: ['orders', 'row-fee-exchange-rate', { ...input, reloadToken }],
      queryFn: async ({
        signal,
      }: {
        signal: AbortSignal;
      }): Promise<ExchangeRatePreview> => {
        try {
          return {
            status: 'resolved',
            rate: await fetchFeeExchangeRate(input, signal),
          };
        } catch (error) {
          if (
            (error as FeeExchangeRateError).reason ===
            'FEE_EXCHANGE_RATE_MISSING'
          )
            return { status: 'missing' };
          throw error;
        }
      },
    })),
  });
  const rowPreviews: Record<string, RowEditPreview> = { ...draftRowPreviews };
  for (const [key, input] of requestedRows) {
    const index = rateInputs.findIndex(
      (item) =>
        item.direction === input.direction && item.currency === input.currency,
    );
    const query = rateQueries[index];
    const rate: ExchangeRatePreview = query.isError
      ? { status: 'error' }
      : (query.data ?? { status: 'loading' });
    rowPreviews[key] = { ...rowPreviews[key], rate };
  }
  useEffect(() => {
    setRowPreviews((prev) => {
      const activeKeys = new Set(
        [...receivableEditable, ...payableEditable].map(String),
      );
      const next: Record<string, RowEditPreview> = {};
      let changed = false;
      for (const [key, preview] of Object.entries(prev)) {
        if (activeKeys.has(key)) {
          next[key] = preview;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [receivableEditable, payableEditable]);
  // 事件只更新查询参数，汇率数据和请求状态由当前行所订阅的 Query 管理。
  const resolveRowRatePreview = (
    rowKey: Key | undefined,
    direction: number,
    currency?: string,
  ) => {
    const key = String(rowKey ?? '');
    setRateRequests((previous) => {
      const rows = previous.scope === rateScope ? previous.rows : {};
      if (!currency) {
        if (!rows[key]) return previous;
        const { [key]: _removed, ...remaining } = rows;
        return { scope: rateScope, rows: remaining };
      }
      if (
        rows[key]?.currency === currency &&
        rows[key]?.direction === direction
      )
        return previous;
      return {
        scope: rateScope,
        rows: { ...rows, [key]: { orderId, direction, currency } },
      };
    });
  };
  // 单价/数量/币种变化后重算总金额预览，并同步行内单价供不含税单价列
  // 实时折算；输入不完整时保留空预览，避免显示保存前的值。
  const refreshAmountPreview = (
    rowKey: Key | undefined,
    form?: {
      getFieldValue: (name: [Key | undefined, string]) => unknown;
    },
  ) => {
    const key = String(rowKey ?? '');
    const quantity = form?.getFieldValue([rowKey, 'quantity']);
    const unitPrice = form?.getFieldValue([rowKey, 'unitPrice']);
    const currency = form?.getFieldValue([rowKey, 'currency']);
    const total = calculateExactFeeTotal(
      String(quantity ?? ''),
      String(unitPrice ?? ''),
    );
    const unitPriceInput = unitPrice
      ? normalizeDecimalInput(String(unitPrice))
      : '';
    const hasUnitPrice =
      unitPriceInput !== '' && Number.isFinite(Number(unitPriceInput));
    const feeSettingId = form?.getFieldValue([rowKey, 'feeSettingId']);
    const catalogTaxRate = feeSettings?.find(
      (item) => item.id === feeSettingId,
    )?.taxRate;
    // 税率列可编辑时，行内输入的有效税率优先于目录默认税率参与折算预览。
    const taxInput = String(
      form?.getFieldValue([rowKey, 'taxRate']) ?? '',
    ).trim();
    const taxRate =
      taxInput !== '' && validTaxRateInput(taxInput)
        ? normalizeDecimalInput(taxInput)
        : catalogTaxRate;
    setRowPreviews((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        // 空字符串明确表示当前输入已清空，计算列不能复用保存前的值。
        unitPrice: hasUnitPrice ? unitPriceInput : '',
        taxRate: taxRate ?? '',
        amount: total
          ? { total, currency: String(currency || 'CNY') }
          : undefined,
      },
    }));
  };

  // 选择费用项目后同步预览费用代码与默认税率列。
  const setRowFeeOptionPreview = (
    rowKey: Key | undefined,
    option?: { feeCode?: string; taxRate?: string },
  ) => {
    const key = String(rowKey ?? '');
    setRowPreviews((prev) => {
      const current = prev[key];
      const next: RowEditPreview = { ...current };
      let changed = false;
      if (option?.feeCode !== undefined) {
        next.feeCode = option.feeCode;
        changed = true;
      }
      if (option?.taxRate !== undefined) {
        next.taxRate = option.taxRate;
        changed = true;
      }
      if (!changed) return prev;
      return { ...prev, [key]: next };
    });
  };

  // 行内手工汇率：格式有效时进入预览参与折本币金额，清空或无效时回到系统/当前汇率。
  const setRowRateOverride = (rowKey: Key | undefined, raw?: string) => {
    const key = String(rowKey ?? '');
    const text = normalizeDecimalInput(String(raw ?? '').trim());
    const rateOverride =
      text !== '' && validExchangeRateOverride(text) ? text : undefined;
    setRowPreviews((prev) => {
      const current = prev[key];
      if (current?.rateOverride === rateOverride) return prev;
      return { ...prev, [key]: { ...current, rateOverride } };
    });
  };

  /**
   * 已存手工汇率行的「改回系统汇率」开关：状态写入行表单值 useSystemExchangeRate 随保存
   * 提交；开启时清空手工输入并预览系统汇率，关闭时撤销预览回到当前手工汇率。
   */
  const setRowRateReset = (
    direction: number,
    form: {
      setFieldValue: (name: [string, string], value: unknown) => void;
    },
    key: string,
    enabled: boolean,
    currency?: string,
  ) => {
    form.setFieldValue([key, 'useSystemExchangeRate'], enabled || undefined);
    if (enabled) {
      form.setFieldValue([key, 'exchangeRateOverride'], undefined);
      setRowRateOverride(key, undefined);
    }
    setRowPreviews((prev) => {
      const current = prev[key];
      if (Boolean(current?.rateReset) === enabled) return prev;
      return {
        ...prev,
        [key]: { ...current, rateReset: enabled || undefined },
      };
    });
    if (!loadFees)
      resolveRowRatePreview(key, direction, enabled ? currency : undefined);
    refreshDirty(direction);
  };

  const resetPreviews = useCallback((scope: string) => {
    setRowPreviews({});
    setRateRequests({ scope, rows: {} });
  }, []);

  const forgetRowPreviews = (rowIds: Set<string>) => {
    setRateRequests((previous) => ({
      ...previous,
      rows: Object.fromEntries(
        Object.entries(previous.rows).filter(([key]) => !rowIds.has(key)),
      ),
    }));
    setRowPreviews((prev) => {
      const kept = Object.entries(prev).filter(([key]) => !rowIds.has(key));
      return kept.length === Object.keys(prev).length
        ? prev
        : Object.fromEntries(kept);
    });
  };

  const clearRowRateReset = (rowKey: Key | undefined) => {
    setRowPreviews((prev) =>
      prev[String(rowKey)]?.rateReset
        ? {
            ...prev,
            [String(rowKey)]: {
              ...prev[String(rowKey)],
              rateReset: undefined,
            },
          }
        : prev,
    );
  };

  return {
    rowPreviews,
    resolveRowRatePreview,
    refreshAmountPreview,
    setRowFeeOptionPreview,
    setRowRateOverride,
    setRowRateReset,
    clearRowRateReset,
    resetPreviews,
    forgetRowPreviews,
  };
}

export type OrderFeePreviews = ReturnType<typeof useOrderFeePreviews>;
