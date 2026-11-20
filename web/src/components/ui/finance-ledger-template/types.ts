import type {
  ActionType,
  PageContainerProps,
  ProColumns,
  ProTableProps,
} from '@ant-design/pro-components';
import type { TableProps } from 'antd';
import type React from 'react';
import type { ReactNode } from 'react';
import type { CsvColumn } from '@/utils/csv';
import type { RowColorsConfig } from './RowColorSettings';

/** ProTable 注入到 request 参数中的分页与关键字字段（与筛选表单字段合并） */
export interface FinanceLedgerRequestParams {
  current?: number;
  pageSize?: number;
  keyword?: string;
}

/** ProTable 内置搜索表单配置对象（false 表示关闭内置搜索） */
export type FinanceLedgerSearchConfig = Exclude<
  ProTableProps<FinanceLedgerSummaryItem, Record<string, unknown>>['search'],
  false
>;

export interface FinanceLedgerMetricCard {
  key: string;
  title: string;
  value: number | string;
  precision?: number;
  suffix?: string;
  valueColor?: string;
}

export interface FinanceLedgerSummaryItem {
  id?: string;
  direction?: string | number;
  currency?: string;
  totalAmount?: string | number;
  baseCurrency?: string;
  baseCurrencyAmount?: string | number;
}

/** 领域适配后的金额桶；本币未取得时保留缺失，不能补成零。 */
export interface FinanceLedgerAmount {
  direction: string;
  currency: string;
  amount: string;
  baseCurrency?: string;
  baseAmount?: string;
  unconvertedCount?: number;
}

export interface FinanceLedgerMatchedSummary {
  count: number;
  amounts: FinanceLedgerAmount[];
}

export interface FinanceLedgerSummaryConfig<T> {
  groups: { direction: string; label: string; color?: string }[];
  projectRow: (row: T) => FinanceLedgerAmount;
  profit?: {
    label: string;
    receivableDirection: string;
    payableDirection: string;
  };
}

export interface FinanceLedgerAcceptedSnapshot<T, TSummary> {
  rows: T[];
  total: number;
  summary?: TSummary;
  matchedSummary?: FinanceLedgerMatchedSummary;
}

export interface FinanceBatchActionItem<T = FinanceLedgerSummaryItem> {
  key: string;
  label: string;
  onClick: (selectedKeys: React.Key[], selectedRows: T[]) => void;
  disabled?: boolean;
}

/**
 * 导出二选一：默认按固定业务字段导出选中行/当前页；需权限与审计的服务端全量导出
 * 由调用方传入 exportButton 替换默认按钮（传 null 表示不提供导出）。
 */
export type FinanceLedgerExportProps<T> =
  | {
      /** 固定业务导出字段，不随界面列偏好丢失币种或金额语义。 */
      exportColumns: readonly CsvColumn<T>[];
      exportButton?: undefined;
    }
  | { exportColumns?: undefined; exportButton: ReactNode };

export type FinanceLedgerTemplateProps<
  T extends FinanceLedgerSummaryItem = FinanceLedgerSummaryItem,
  TFilter extends Record<string, unknown> = Record<string, unknown>,
  TSummary = unknown,
> = FinanceLedgerTemplateBaseProps<T, TFilter, TSummary> &
  FinanceLedgerExportProps<T>;

export interface FinanceLedgerTemplateBaseProps<
  T extends FinanceLedgerSummaryItem = FinanceLedgerSummaryItem,
  TFilter extends Record<string, unknown> = Record<string, unknown>,
  TSummary = unknown,
> {
  pagination?: ProTableProps<
    T,
    TFilter & FinanceLedgerRequestParams
  >['pagination'];
  formRef?: ProTableProps<T, TFilter & FinanceLedgerRequestParams>['formRef'];
  form?: ProTableProps<T, TFilter & FinanceLedgerRequestParams>['form'];
  onSubmit?: ProTableProps<T, TFilter & FinanceLedgerRequestParams>['onSubmit'];
  onReset?: ProTableProps<T, TFilter & FinanceLedgerRequestParams>['onReset'];
  pageTitle?: ReactNode;
  pageSubTitle?: ReactNode;
  pageTabs?: Pick<
    PageContainerProps,
    'tabList' | 'tabActiveKey' | 'onTabChange'
  >;
  headerExtra?: ReactNode;
  headerTitle?: string;
  columns: ProColumns<T>[];
  rowKey?: string;
  scrollX?: number | string;
  actionRef?: React.MutableRefObject<ActionType | undefined>;

  // 顶部全局工具栏/筛选插槽（如所属公司选择器，置于指标卡上方）
  topBar?: ReactNode;

  // 顶部宏观统计指标卡配置
  metricCards?: FinanceLedgerMetricCard[];

  // 核心主操作按钮（如“创建账单”）
  primaryActionText?: string;
  primaryActionIcon?: ReactNode;
  onPrimaryAction?: (selectedKeys: React.Key[], selectedRows: T[]) => void;
  primaryActionRequiresSelection?: boolean;

  // 自定义表格行选择配置
  rowSelection?: TableProps<T>['rowSelection'] | false;

  // 批量操作下拉组
  batchActions?: FinanceBatchActionItem<T>[];

  // 导出/导入
  exportFileName?: string;
  onImport?: () => void;

  // 自定义额外工具栏插槽
  extraToolBarActions?: ReactNode[];

  // ProTable 数据源请求；params 为分页字段与 TFilter 筛选字段的合并结果
  request: (params: TFilter & FinanceLedgerRequestParams) => Promise<{
    data: T[];
    total: number;
    success?: boolean;
    summary?: TSummary;
    matchedSummary?: FinanceLedgerMatchedSummary;
  }>;

  /** 只在官方表格采纳响应后通知指标消费方，request 内不得写指标状态。 */
  onAcceptedSnapshot?: (
    snapshot: FinanceLedgerAcceptedSnapshot<T, TSummary>,
  ) => void;
  summaryConfig?: FinanceLedgerSummaryConfig<T>;
  /** 外部已提交筛选/公司身份；分页、排序和未提交输入不得放入该值。 */
  selectionScope?: string;

  // 是否展示底部单行条件汇总（默认 true）
  showSummaryBoard?: boolean;

  // 统一列设置表格标识（业务视图级）；提供时启用内置统一列设置浮层。
  columnSettingsKey?: string;

  /** 无个人偏好时默认隐藏的列，仍可在列设置中开启。 */
  columnSettingsDefaultHiddenKeys?: string[];

  /** 额外结构列 key（如费用台账「属性」列）：始终渲染，不进入设置列表。 */
  columnSettingsStructuralKeys?: string[];

  /** 高级设置内容（如行配色）：提供时列设置浮层底部出现「更多设置」。 */
  advancedSettings?: ReactNode;

  /** 高级设置二级弹窗标题，默认「高级设置」。 */
  advancedSettingsTitle?: string;

  // 7 类业务状态行背景高亮颜色配置
  rowColors?: RowColorsConfig;
  getRowStatusColorKey?: (record: T) => keyof RowColorsConfig | undefined;

  // 整行点击事件（如点击行跳转详情）
  onRowClick?: (record: T, event: React.MouseEvent) => void;

  // ProTable 搜索表单配置覆盖（默认固定 labelWidth: 80 保持对齐）
  search?: FinanceLedgerSearchConfig | false;

  // 自定义嵌入式搜索筛选栏插槽（置于顶部指标统计卡与表格台账之间）
  customSearch?: ReactNode;
}
