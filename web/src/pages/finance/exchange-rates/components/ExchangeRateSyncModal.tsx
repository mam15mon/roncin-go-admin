import {
  HistoryOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
  SyncOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import type { TableColumnsType } from 'antd';
import {
  Alert,
  App,
  Button,
  ConfigProvider,
  Flex,
  Input,
  Modal,
  Radio,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import React, { useEffect, useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { ResponsiveTable as Table } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import {
  AuthOrganizationKind,
  ExchangeRateSyncTarget,
} from '@/enums.generated';
import {
  exchangeRateServiceFetchExchangeRates,
  exchangeRateServiceSyncExchangeRates,
} from '@/services/roncin/exchangeRateService';
import { isWriteResponse } from '@/utils/api';
import { exchangeRatePattern, isPositiveExactDecimal } from '@/utils/decimal';
import { getErrorMessage } from '@/utils/errorMessage';
import { trimDecimal } from '@/utils/format';
import type { RequestError } from '@/utils/requestClient';
import {
  exchangeRateBusinessDate,
  exchangeRateWeekRange,
} from './exchangeRateBusinessDate';

const { Text } = Typography;

export function exchangeRatePublishErrorMessage(error: unknown): string {
  const requestError = error as RequestError | undefined;
  const envelope = requestError?.response?.data ?? requestError?.data;
  const reason = envelope?.reason;
  if (reason === 'EXCHANGE_RATE_SYNC_WEEK_CHANGED') {
    return '目标生效周已变化，请重新抓取牌价后发布';
  }
  return envelope?.message || getErrorMessage(error, '周汇率发布失败');
}

export type ExchangeRateSyncTargetValue = 'CURRENT_WEEK' | 'NEXT_WEEK';
export type ExchangeRatePrecision = '4' | '3' | '2' | 'raw';

export interface ExchangeRateSyncDraftRow {
  fromCurrency: string;
  arRate: string;
  apRate: string;
  rate: string;
  conversionPath: string;
}

export interface ExchangeRateMarkupItem {
  arOffset?: number;
  apOffset?: number;
  rateOffset?: number;
}

export type ExchangeRateMarkupMap = Record<string, ExchangeRateMarkupItem>;

/**
 * 预置贵司执行了 34 周的经典商业加点模板：
 * USD/GBP/EUR/CHF: +0.02, AUD/SGD: +0.015, HKD: +0.002, THB: +0.0005
 */
export const DEFAULT_COMPANY_MARKUPS: ExchangeRateMarkupMap = {
  USD: { apOffset: 0.02 },
  GBP: { apOffset: 0.02 },
  EUR: { apOffset: 0.02 },
  CHF: { apOffset: 0.02 },
  AUD: { apOffset: 0.015 },
  SGD: { apOffset: 0.015 },
  HKD: { apOffset: 0.002 },
  THB: { apOffset: 0.0005 },
};

export interface ExchangeRateMarkupScope {
  userId?: string;
  organizationId?: string;
  baseCurrency: string;
}

export const markupStorageKey = (
  scope: ExchangeRateMarkupScope,
): string | undefined =>
  scope.userId && scope.organizationId && scope.baseCurrency
    ? `roncin:exchange-rate-markups:v1:${encodeURIComponent(scope.userId)}:${encodeURIComponent(scope.organizationId)}:${encodeURIComponent(scope.baseCurrency)}`
    : undefined;

export const loadLastMarkups = (
  scope: ExchangeRateMarkupScope,
): ExchangeRateMarkupMap => {
  const key = markupStorageKey(scope);
  if (!key) return {};
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // 忽略异常
  }
  return DEFAULT_COMPANY_MARKUPS;
};

export const saveLastMarkups = (
  scope: ExchangeRateMarkupScope,
  markups: ExchangeRateMarkupMap,
) => {
  const key = markupStorageKey(scope);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(markups));
  } catch {
    // 忽略异常
  }
};

interface ExchangeRateSyncPreviewData {
  target?: number;
  baseCurrency?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  source?: string;
  fallbackUsed?: boolean;
  rows?: API.ExchangeRateSyncPreviewRow[];
  missingCurrencies?: string[];
}

const CURRENCY_CN_NAMES: Record<string, string> = {
  CNY: '人民币',
  USD: '美元',
  EUR: '欧元',
  HKD: '港币',
  GBP: '英镑',
  JPY: '日元',
  AUD: '澳元',
  CAD: '加元',
  SGD: '新加坡元',
  CHF: '瑞士法郎',
  NZD: '新西兰元',
  THB: '泰铢',
  KRW: '韩元',
  MYR: '林吉特',
  RUB: '卢布',
  AED: '迪拉姆',
  SAR: '里亚尔',
  BRL: '雷亚尔',
  INR: '印度卢比',
  PHP: '菲律宾比索',
  IDR: '印尼卢比',
  ZAR: '兰特',
  SEK: '瑞典克朗',
  NOK: '挪威克朗',
  DKK: '丹麦克朗',
  TRY: '土耳其里拉',
  HUF: '福林',
  PLN: '兹罗提',
  ILS: '谢克尔',
  EGP: '埃及镑',
};

const formatRateValue = (val: string, prec: ExchangeRatePrecision): string => {
  if (!val) return '';
  if (prec === 'raw') {
    return trimDecimal(Number(val).toFixed(4));
  }
  const num = Number(val);
  if (!Number.isFinite(num)) return val;
  return num.toFixed(Number(prec));
};

interface ExchangeRateSyncModalProps {
  open: boolean;
  baseCurrency: string;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * ExchangeRateSyncModal 牌价一键同步弹窗：
 * - 本周/预设下周切换、实时抓取中行/新浪专线牌价预览；
 * - 精度选择器（4位中行标准/3位/2位/原始抓取），无损切换；
 * - 商业加点与微调记忆（自动记住上次各币种微调量，支持一键套用与还原）；
 * - 严格固定单元格高度与基线对齐，杜绝错位对不齐与 -0.0000 噪音；
 * - 实时计算买卖点差 (AP - AR)，倒挂鲜明警示；
 * - 财务终审「确认发布」；抓取失败显式引导手工录入。
 */
export function ExchangeRateSyncModal({
  open,
  baseCurrency,
  onClose,
  onSuccess,
}: ExchangeRateSyncModalProps) {
  const { initialState } = useInitialState();
  const user = initialState?.currentUser;
  const company = user?.currentOrganization;
  const markupScope: ExchangeRateMarkupScope = {
    userId: user?.id,
    organizationId:
      company?.kind === AuthOrganizationKind.ORGANIZATION_KIND_COMPANY
        ? company.id
        : undefined,
    baseCurrency,
  };
  const workspaceReady = Boolean(markupStorageKey(markupScope));
  const editedCells = useRef(new Set<string>());
  const { markDirty, resetDirty } = useUnsavedChangesGuard({
    enabled: open,
    identity: markupStorageKey(markupScope),
  });
  const { message } = App.useApp();
  const [target, setTarget] =
    useState<ExchangeRateSyncTargetValue>('CURRENT_WEEK');
  const [precision, setPrecision] = useState<ExchangeRatePrecision>('4');
  const fetchRates = useMutation({
    meta: { silent: true },
    mutationFn: async (effectiveTarget: ExchangeRateSyncTargetValue) => {
      const response = await exchangeRateServiceFetchExchangeRates({
        target:
          effectiveTarget === 'NEXT_WEEK'
            ? ExchangeRateSyncTarget.EXCHANGE_RATE_SYNC_TARGET_NEXT_WEEK
            : ExchangeRateSyncTarget.EXCHANGE_RATE_SYNC_TARGET_CURRENT_WEEK,
      });
      if (!response?.data || response.success === false)
        throw new Error('抓取结果为空');
      return response.data;
    },
  });
  const fetching = fetchRates.isPending;
  const resetFetch = fetchRates.reset;
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string>();
  const [preview, setPreview] = useState<
    ExchangeRateSyncPreviewData | undefined
  >();
  const [rawRows, setRawRows] = useState<ExchangeRateSyncDraftRow[]>([]);
  const [draftRows, setDraftRows] = useState<ExchangeRateSyncDraftRow[]>([]);
  const fetchError = fetchRates.error
    ? getErrorMessage(fetchRates.error, '牌价抓取失败')
    : undefined;

  useEffect(() => {
    if (!open) {
      setTarget('CURRENT_WEEK');
      setPrecision('4');
      setPreview(undefined);
      setPublishError(undefined);
      setRawRows([]);
      setDraftRows([]);
      editedCells.current.clear();
      resetFetch();
    }
  }, [open, resetFetch]);

  const applyPreview = (
    data: ExchangeRateSyncPreviewData,
    currentPrecision: ExchangeRatePrecision = precision,
  ) => {
    editedCells.current.clear();
    setPublishError(undefined);
    setPreview(data);
    const raw: ExchangeRateSyncDraftRow[] = (data.rows ?? []).map((row) => ({
      fromCurrency: row.fromCurrency ?? '',
      arRate: row.arRate ? trimDecimal(row.arRate) : '',
      apRate: row.apRate ? trimDecimal(row.apRate) : '',
      rate: row.rate ? trimDecimal(row.rate) : '',
      conversionPath: row.conversionPath ?? '',
    }));
    setRawRows(raw);
    setDraftRows(
      raw.map((row) => ({
        ...row,
        arRate: formatRateValue(row.arRate, currentPrecision),
        apRate: formatRateValue(row.apRate, currentPrecision),
        rate: formatRateValue(row.rate, currentPrecision),
      })),
    );
  };

  const handlePrecisionChange = (nextPrec: ExchangeRatePrecision) => {
    if (draftRows.length) markDirty();
    setPrecision(nextPrec);
    setDraftRows((currentDrafts) =>
      currentDrafts.map((draft) => {
        const raw = rawRows.find((r) => r.fromCurrency === draft.fromCurrency);
        const baseAR = raw?.arRate || draft.arRate;
        const baseAP = raw?.apRate || draft.apRate;
        const baseRate = raw?.rate || draft.rate;
        return {
          ...draft,
          arRate: editedCells.current.has(`${draft.fromCurrency}:arRate`)
            ? draft.arRate
            : formatRateValue(baseAR, nextPrec),
          apRate: editedCells.current.has(`${draft.fromCurrency}:apRate`)
            ? draft.apRate
            : formatRateValue(baseAP, nextPrec),
          rate: editedCells.current.has(`${draft.fromCurrency}:rate`)
            ? draft.rate
            : formatRateValue(baseRate, nextPrec),
        };
      }),
    );
  };

  const handleFetch = (nextTarget?: ExchangeRateSyncTargetValue) => {
    if (publishing || !workspaceReady) return;
    const effectiveTarget = nextTarget ?? target;
    if (nextTarget) setTarget(nextTarget);
    fetchRates.mutate(effectiveTarget, {
      onSuccess: (data) => applyPreview(data, precision),
      onError: () => {
        setPreview(undefined);
        setRawRows([]);
        setDraftRows([]);
      },
    });
  };

  const updateDraft = (
    fromCurrency: string,
    field: keyof ExchangeRateSyncDraftRow,
    value: string,
  ) => {
    editedCells.current.add(`${fromCurrency}:${field}`);
    markDirty();
    setDraftRows((rows) =>
      rows.map((row) =>
        row.fromCurrency === fromCurrency ? { ...row, [field]: value } : row,
      ),
    );
  };

  // 一键套用上次记住的微调加点（如 USD +0.02、EUR +0.02 等）
  const handleApplyLastMarkups = () => {
    if (draftRows.length) markDirty();
    const markups = loadLastMarkups(markupScope);
    let appliedCount = 0;
    setDraftRows((rows) =>
      rows.map((row) => {
        const raw = rawRows.find((r) => r.fromCurrency === row.fromCurrency);
        const rule = markups[row.fromCurrency];
        if (!rule || !raw) return row;

        let nextAR = Number(raw.arRate);
        let nextAP = Number(raw.apRate);
        let nextRate = Number(raw.rate);

        if (rule.arOffset) {
          nextAR += rule.arOffset;
        }
        if (rule.apOffset) {
          nextAP += rule.apOffset;
        }
        if (rule.rateOffset) {
          nextRate += rule.rateOffset;
        }

        appliedCount += 1;
        for (const field of ['arRate', 'apRate', 'rate']) {
          editedCells.current.add(`${row.fromCurrency}:${field}`);
        }
        return {
          ...row,
          arRate: formatRateValue(String(nextAR), precision),
          apRate: formatRateValue(String(nextAP), precision),
          rate: formatRateValue(String(nextRate), precision),
        };
      }),
    );
    message.success(
      `已套用 ${appliedCount} 个币种的上次微调加点（如 USD +0.02、EUR +0.02 等）`,
    );
  };

  // 一键还原为中行抓取的原始牌价
  const handleRestoreRaw = () => {
    editedCells.current.clear();
    if (draftRows.length) markDirty();
    setDraftRows(
      rawRows.map((row) => ({
        ...row,
        arRate: formatRateValue(row.arRate, precision),
        apRate: formatRateValue(row.apRate, precision),
        rate: formatRateValue(row.rate, precision),
      })),
    );
    message.info('已还原为中行原始抓取牌价');
  };

  const handlePublish = async (): Promise<false | undefined> => {
    if (draftRows.length === 0 || publishing || fetching || !workspaceReady)
      return false;
    const targetWeekStart = exchangeRateBusinessDate(preview?.effectiveFrom);
    if (!targetWeekStart) {
      setPublishError('预览生效周缺失，请重新抓取牌价');
      return false;
    }
    const fields = {
      arRate: '应收汇率',
      apRate: '应付汇率',
      rate: '基准汇率',
    } as const;
    for (const row of draftRows) {
      for (const field of ['arRate', 'apRate', 'rate'] as const) {
        if (field === 'rate' && !row.rate.trim()) continue;
        if (
          !isPositiveExactDecimal(row[field], exchangeRatePattern) ||
          Number(row[field]) <= 0
        ) {
          setPublishError(
            `${row.fromCurrency} ${fields[field]}必须大于 0，最多 10 位整数、4 位小数`,
          );
          return false;
        }
      }
    }
    setPublishError(undefined);
    setPublishing(true);
    try {
      const writeResponse1 = await exchangeRateServiceSyncExchangeRates(
        {
          target:
            target === 'NEXT_WEEK'
              ? ExchangeRateSyncTarget.EXCHANGE_RATE_SYNC_TARGET_NEXT_WEEK
              : ExchangeRateSyncTarget.EXCHANGE_RATE_SYNC_TARGET_CURRENT_WEEK,
          targetWeekStart,
          rows: draftRows.map((row) => ({
            fromCurrency: row.fromCurrency,
            arRate: row.arRate,
            apRate: row.apRate,
            rate: row.rate,
          })),
        },
        { skipErrorHandler: true },
      );
      if (!isWriteResponse(writeResponse1)) return false;

      // 自动保存本次的微调加点量（对比 rawRows 计算差值），方便下次一键继承
      const currentMarkups: ExchangeRateMarkupMap = {};
      for (const draft of draftRows) {
        const raw = rawRows.find((r) => r.fromCurrency === draft.fromCurrency);
        if (!raw) continue;
        const arDiff = Number(draft.arRate) - Number(raw.arRate);
        const apDiff = Number(draft.apRate) - Number(raw.apRate);
        const rateDiff = draft.rate.trim()
          ? Number(draft.rate) - Number(raw.rate)
          : 0;

        const hasAR = Math.abs(arDiff) >= 0.0001;
        const hasAP = Math.abs(apDiff) >= 0.0001;
        const hasRate = Math.abs(rateDiff) >= 0.0001;

        if (hasAR || hasAP || hasRate) {
          currentMarkups[draft.fromCurrency] = {
            arOffset: hasAR ? Number(arDiff.toFixed(6)) : 0,
            apOffset: hasAP ? Number(apDiff.toFixed(6)) : 0,
            rateOffset: hasRate ? Number(rateDiff.toFixed(6)) : 0,
          };
        }
      }
      if (Object.keys(currentMarkups).length > 0) {
        saveLastMarkups(markupScope, currentMarkups);
      }

      resetDirty();
      message.success('周汇率已发布生效，本次微调加点已自动记忆');
      onSuccess();
      onClose();
    } catch (error) {
      setPublishError(exchangeRatePublishErrorMessage(error));
    } finally {
      setPublishing(false);
    }

    return undefined;
  };

  const weekRange = exchangeRateWeekRange(
    preview?.effectiveFrom,
    preview?.effectiveTo,
  );

  // 严格计算加点偏移量：阈值过滤舍入噪声，绝不出现 -0.0000 或 +0.0000
  const getMarkupOffset = (
    currentVal?: string,
    rawVal?: string,
  ): string | null => {
    if (!currentVal || !rawVal) return null;
    const curr = Number(currentVal);
    const raw = Number(rawVal);
    if (!Number.isFinite(curr) || !Number.isFinite(raw)) return null;
    const diff = curr - raw;
    if (Math.abs(diff) < 0.0001) return null;
    const p = precision === 'raw' ? 4 : Number(precision);
    const sign = diff > 0 ? `+${diff.toFixed(p)}` : diff.toFixed(p);
    if (sign === '+0.0000' || sign === '-0.0000' || Number(sign) === 0) {
      return null;
    }
    return sign;
  };

  const columns: TableColumnsType<ExchangeRateSyncDraftRow> = [
    {
      title: '币种',
      dataIndex: 'fromCurrency',
      width: 110,
      render: (currency: string) => {
        const name = CURRENCY_CN_NAMES[currency];
        return (
          <div
            style={{
              height: 56,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            }}
          >
            <Text strong style={{ fontSize: 14 }}>
              {currency}
            </Text>
            {name && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {name}
              </Text>
            )}
          </div>
        );
      },
    },
    {
      title: '应收汇率（买入价）',
      dataIndex: 'arRate',
      width: 165,
      render: (_, row) => {
        const raw = rawRows.find((r) => r.fromCurrency === row.fromCurrency);
        const offsetInfo = getMarkupOffset(row.arRate, raw?.arRate);
        return (
          <div
            style={{
              height: 56,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <Input
              value={row.arRate}
              placeholder="现汇买入价"
              onChange={(event) =>
                updateDraft(row.fromCurrency, 'arRate', event.target.value)
              }
            />
            <div
              style={{
                height: 20,
                display: 'flex',
                alignItems: 'center',
                overflow: 'hidden',
              }}
            >
              {offsetInfo ? (
                <Tag
                  color="blue"
                  style={{
                    fontSize: 11,
                    margin: 0,
                    lineHeight: '18px',
                    padding: '0 6px',
                  }}
                >
                  加点 {offsetInfo}
                </Tag>
              ) : (
                <Text type="secondary" style={{ fontSize: 11 }}>
                  原价: {raw?.arRate || '-'}
                </Text>
              )}
            </div>
          </div>
        );
      },
    },
    {
      title: '应付汇率（卖出价）',
      dataIndex: 'apRate',
      width: 165,
      render: (_, row) => {
        const raw = rawRows.find((r) => r.fromCurrency === row.fromCurrency);
        const offsetInfo = getMarkupOffset(row.apRate, raw?.apRate);
        return (
          <div
            style={{
              height: 56,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <Input
              value={row.apRate}
              placeholder="现汇卖出价"
              onChange={(event) =>
                updateDraft(row.fromCurrency, 'apRate', event.target.value)
              }
            />
            <div
              style={{
                height: 20,
                display: 'flex',
                alignItems: 'center',
                overflow: 'hidden',
              }}
            >
              {offsetInfo ? (
                <Tag
                  color="blue"
                  style={{
                    fontSize: 11,
                    margin: 0,
                    lineHeight: '18px',
                    padding: '0 6px',
                  }}
                >
                  加点 {offsetInfo}
                </Tag>
              ) : (
                <Text type="secondary" style={{ fontSize: 11 }}>
                  原价: {raw?.apRate || '-'}
                </Text>
              )}
            </div>
          </div>
        );
      },
    },
    {
      title: (
        <Tooltip title="应付汇率（卖出价）与应收汇率（买入价）之差。正数表示正常保守记账点差，负数表示买卖倒挂风险。">
          <Space size={2} align="center">
            <span>买卖点差</span>
            <InfoCircleOutlined style={{ fontSize: 12, color: '#8c8c8c' }} />
          </Space>
        </Tooltip>
      ),
      key: 'spread',
      width: 115,
      render: (_, row) => {
        const ar = Number(row.arRate);
        const ap = Number(row.apRate);
        const p = precision === 'raw' ? 4 : Number(precision);
        if (
          !Number.isFinite(ar) ||
          !Number.isFinite(ap) ||
          !row.arRate ||
          !row.apRate
        ) {
          return (
            <div
              style={{
                height: 56,
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Text type="secondary">-</Text>
            </div>
          );
        }
        const diff = ap - ar;
        const formatted = diff.toFixed(p);
        return (
          <div
            style={{
              height: 56,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {diff > 0 ? (
              <Tag color="success" style={{ margin: 0 }}>
                +{formatted}
              </Tag>
            ) : diff < 0 ? (
              <Tag color="error" style={{ margin: 0 }}>
                倒挂 {formatted}
              </Tag>
            ) : (
              <Tag style={{ margin: 0 }}>0.{'0'.repeat(p)}</Tag>
            )}
          </div>
        );
      },
    },
    {
      title: '基准汇率（折算价）',
      dataIndex: 'rate',
      width: 145,
      render: (_, row) => {
        const raw = rawRows.find((r) => r.fromCurrency === row.fromCurrency);
        const offsetInfo = getMarkupOffset(row.rate, raw?.rate);
        return (
          <div
            style={{
              height: 56,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <Input
              value={row.rate}
              placeholder="中行折算价"
              onChange={(event) =>
                updateDraft(row.fromCurrency, 'rate', event.target.value)
              }
            />
            <div
              style={{
                height: 20,
                display: 'flex',
                alignItems: 'center',
                overflow: 'hidden',
              }}
            >
              {offsetInfo ? (
                <Tag
                  color="blue"
                  style={{
                    fontSize: 11,
                    margin: 0,
                    lineHeight: '18px',
                    padding: '0 6px',
                  }}
                >
                  微调 {offsetInfo}
                </Tag>
              ) : (
                <Text type="secondary" style={{ fontSize: 11 }}>
                  原折算: {raw?.rate || '-'}
                </Text>
              )}
            </div>
          </div>
        );
      },
    },
    {
      title: '来源 / 换算路径',
      dataIndex: 'conversionPath',
      ellipsis: true,
      render: (text: string) => (
        <div
          style={{
            height: 56,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Tooltip title={text} placement="topLeft">
            <span style={{ cursor: 'pointer' }}>{text}</span>
          </Tooltip>
        </div>
      ),
    },
  ];

  const columnSettings = useColumnSettings<
    TableColumnsType<ExchangeRateSyncDraftRow>[number]
  >({
    tableKey: 'finance:exchange-sync-preview',
    columns,
    // 「买卖点差」表头是 Tooltip 包裹的 ReactNode，设置面板用纯文本名。
    titleOverrides: { spread: '买卖点差' },
  });

  return (
    <Modal
      title={
        baseCurrency === 'CNY'
          ? '从中国银行同步周汇率'
          : `一键同步周汇率（本币 ${baseCurrency}）`
      }
      open={open}
      onCancel={() => {
        if (!publishing) onClose();
      }}
      closable={!publishing}
      mask={{ closable: !publishing }}
      keyboard={!publishing}
      width={1000}
      style={{ top: 28 }}
      destroyOnHidden
      footer={[
        <Button key="cancel" disabled={publishing} onClick={onClose}>
          取消
        </Button>,
        <Button
          key="publish"
          type="primary"
          loading={publishing}
          disabled={
            draftRows.length === 0 || fetching || publishing || !workspaceReady
          }
          onClick={handlePublish}
        >
          确认发布
        </Button>,
      ]}
    >
      <ConfigProvider componentDisabled={publishing}>
        <Flex vertical gap={12} style={{ width: '100%' }}>
          <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
            <Space wrap align="center">
              <Text strong>目标生效周：</Text>
              <Tag
                color="blue"
                style={{ fontSize: 13, padding: '2px 8px', margin: 0 }}
              >
                本周（周一至周日）
              </Tag>
              <Button
                type="primary"
                ghost
                icon={<SyncOutlined />}
                loading={fetching}
                disabled={publishing || !workspaceReady}
                onClick={() => handleFetch()}
              >
                抓取牌价
              </Button>
            </Space>

            {draftRows.length > 0 && (
              <Space align="center" wrap>
                <Text strong>小数精度：</Text>
                <Radio.Group
                  value={precision}
                  onChange={(e) => handlePrecisionChange(e.target.value)}
                  optionType="button"
                  buttonStyle="solid"
                  options={[
                    { label: '4 位（中行标准）', value: '4' },
                    { label: '3 位', value: '3' },
                    { label: '2 位（对账简化）', value: '2' },
                    { label: '原始抓取（发布保留 4 位）', value: 'raw' },
                  ]}
                />
                <Button
                  icon={<HistoryOutlined />}
                  onClick={handleApplyLastMarkups}
                  title="按上次发布的微调偏好（如 USD +0.02、EUR +0.02 等）自动计算加点"
                >
                  套用上次微调
                </Button>
                <Button
                  icon={<ReloadOutlined />}
                  onClick={handleRestoreRaw}
                  title="恢复为中行原始抓取牌价（清除所有加点微调）"
                >
                  还原原价
                </Button>
              </Space>
            )}
          </Flex>

          {fetchError && (
            <Alert
              type="error"
              showIcon
              title="牌价抓取失败"
              description={`${fetchError}。请检查网络后重试，或使用「新建汇率」手工录入本周汇率，单据不会因此受阻。`}
            />
          )}
          {publishError && <Alert type="error" showIcon title={publishError} />}

          {preview && (
            <>
              {Boolean(preview.missingCurrencies?.length) && (
                <Alert
                  type="warning"
                  showIcon
                  title={`外部来源缺少币种：${preview.missingCurrencies?.join('、')}`}
                  description="这些币种未进入发布草稿，请另行手工维护对应周汇率。"
                />
              )}
              <Alert
                type={preview.fallbackUsed ? 'warning' : 'info'}
                showIcon={preview.fallbackUsed}
                icon={preview.fallbackUsed ? <WarningOutlined /> : undefined}
                title={`数据来源：${preview.source ?? '-'}（${weekRange}）`}
                description={
                  preview.fallbackUsed
                    ? '主数据源暂不可用，已启用备选来源换算，请逐行核对后再发布。'
                    : '请核对各币种建议值。支持直接修改或「套用上次微调」加点，系统会自动记住本次微调幅度。确认无误后点击「确认发布」生效。'
                }
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                {columnSettings.entry}
              </div>
              <Table<ExchangeRateSyncDraftRow>
                rowKey="fromCurrency"
                size="small"
                pagination={false}
                dataSource={draftRows}
                scroll={{ y: 400 }}
                columns={columnSettings.columns}
              />
            </>
          )}
        </Flex>
      </ConfigProvider>
    </Modal>
  );
}

export default ExchangeRateSyncModal;
