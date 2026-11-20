import {
  CheckOutlined,
  CloseCircleOutlined,
  DollarOutlined,
  DownloadOutlined,
  EyeOutlined,
  PlusOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { PageContainer } from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  DatePicker,
  Segmented,
  Space,
  Tag,
  Typography,
} from 'antd';
import Decimal from 'decimal.js';
import { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import {
  type FinanceLedgerMatchedSummary,
  type FinanceLedgerMetricCard,
  FinanceLedgerTemplate,
  RowAction,
  SearchFilterTemplate,
} from '@/components/ui';
import {
  FilterSettingsEntry,
  type FilterSettingsField,
  useFilterSettings,
} from '@/components/ui/filter-settings';
import { FinanceCommissionStatus } from '@/enums.generated';
import { financeErrorReasons } from '@/errorReasons.generated';
import {
  commissionLedgerSummaryConfig,
  mapMatchedSummary,
  useLedgerSelectionScope,
} from '@/features/finance/ledger-summary';
import {
  settlementServiceCancelCommission,
  settlementServiceCancelCommissionAdjustment,
  settlementServiceConfirmCommission,
  settlementServiceConfirmCommissionAdjustment,
  settlementServiceExportCommissions,
  settlementServiceGetCommission,
  settlementServiceListCommissions,
  settlementServiceMarkCommissionAdjustmentPaid,
} from '@/services/roncin/settlementService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
  unwrapPage,
} from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount, trimDecimal } from '@/utils/format';
import { makeVersionActions } from '@/utils/versionActions';
import {
  buildCommissionExportFileName,
  type CommissionQueryFilters,
  type CommissionSearchValues,
  normalizeCommissionFilters,
  serializeCommissionCsv,
} from './commissionExport';
import CommissionAdjustmentModal from './components/CommissionAdjustmentModal';
import CommissionApplicationsPanel from './components/CommissionApplicationsPanel';
import CommissionCreateModal from './components/CommissionCreateModal';
import CommissionDetailDrawer from './components/CommissionDetailDrawer';
import CommissionPaymentModal from './components/CommissionPaymentModal';
import CommissionRulesDrawer from './components/CommissionRulesDrawer';
import PendingDecreasePanel from './components/PendingDecreasePanel';
import {
  calculationBasisMeta,
  calculationBasisText,
  commissionSourceNo,
  commissionStatusMeta,
  decimalText,
  getBusinessReason,
  isReversalAdjustment,
  personnelRoleMeta,
  personnelRoleText,
} from './types';

const { RangePicker } = DatePicker;

/** 筛选设置可选字段：默认全部可见，与改造前显示集合一致。 */
const commissionFilterFields: FilterSettingsField[] = [
  { name: 'keyword', label: '综合搜索', defaultVisible: true },
  { name: 'status', label: '提成状态', defaultVisible: true },
  { name: 'commissionMonth', label: '归属月份', defaultVisible: true },
];

type CommissionView = 'ledger' | 'pending-decrease' | 'applications';

/** 指标卡按状态取筛选结果的 CNY 有效提成；不同本币的提成在 CNY 侧可直接相加。 */
function cnyAmountOf(summary: FinanceLedgerMatchedSummary, status: string) {
  return summary.amounts
    .filter((item) => item.direction === status && item.baseAmount)
    .reduce((sum, item) => sum.plus(item.baseAmount ?? 0), new Decimal(0))
    .toFixed();
}

export default function FinanceCommissionsPage() {
  const access = useAccess();
  const { initialState } = useInitialState();
  const currentUser = initialState?.currentUser;
  const organizationId = currentUser?.currentOrganization?.id;
  const hasCompanyScope = Boolean(
    currentUser?.id && access.canOperateOrganization(organizationId),
  );
  const getModalOwnerSignal = useModalOwnerSignal();
  const { message, modal } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [view, setView] = useState<CommissionView>('ledger');

  const searchFiltersRef = useRef<CommissionQueryFilters>({});
  const { selectionScope, commitFilters } = useLedgerSelectionScope(
    (filters: CommissionQueryFilters) => {
      searchFiltersRef.current = filters;
    },
    () => searchFiltersRef.current,
  );
  const [matchedSummary, setMatchedSummary] =
    useState<FinanceLedgerMatchedSummary>();
  const filterSettings = useFilterSettings({
    pageKey: 'finance:commissions',
    fields: commissionFilterFields,
  });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);
  const queryClient = useQueryClient();
  const [detailId, setDetailId] = useState<string>();
  const detailQuery = useQuery({
    queryKey: ['finance', 'commission-detail', { id: detailId }],
    enabled:
      hasCompanyScope && access.canReadFinanceCommissions && Boolean(detailId),
    meta: { errorMessage: '提成明细加载失败' },
    queryFn: async ({ signal }) => {
      if (!detailId) throw new Error('缺少提成标识');
      const response = await settlementServiceGetCommission(
        { id: detailId },
        { signal, skipErrorHandler: true },
      );
      if (!response?.data?.id || response.success === false)
        throw new Error('提成明细加载失败');
      return response.data;
    },
  });
  const detail = detailQuery.data;
  const detailOpen = Boolean(detailId);
  const detailLoading = detailQuery.isFetching;
  const [adjustmentModalOpen, setAdjustmentModalOpen] = useState(false);
  const [paymentRecord, setPaymentRecord] = useState<API.FinanceCommission>();
  const [exporting, setExporting] = useState(false);

  const reload = () => actionRef.current?.reload();

  const exportCommissions = async () => {
    if (
      !hasCompanyScope ||
      !organizationId ||
      !access.canExportFinanceCommissions
    )
      return;
    try {
      setExporting(true);
      const filters = searchFiltersRef.current;
      const response = await settlementServiceExportCommissions({
        ...filters,
        organizationId,
      });
      const content = serializeCommissionCsv(response.data ?? []);
      if (!content) {
        message.warning('当前筛选条件下没有可导出的提成');
        return;
      }

      const url = URL.createObjectURL(
        new Blob([content], { type: 'text/csv;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = buildCommissionExportFileName(filters);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      message.success(`成功导出 ${response.data?.length ?? 0} 条提成`);
    } catch (error) {
      message.error(getErrorMessage(error, '提成导出失败'));
    } finally {
      setExporting(false);
    }
  };
  const commissionActions = makeVersionActions<API.FinanceCommission>(
    { modal, message },
    getModalOwnerSignal,
  );
  const adjustmentActions = makeVersionActions<API.FinanceCommissionAdjustment>(
    {
      modal,
      message,
    },
    getModalOwnerSignal,
  );

  const openDetailById = (commissionId?: string) => {
    if (!commissionId || !hasCompanyScope || !access.canReadFinanceCommissions)
      return;
    setDetailId(commissionId);
  };

  const openDetail = (record: API.FinanceCommission) => {
    if (
      !hasCompanyScope ||
      !access.canOperateOrganization(record.organizationId)
    )
      return;
    return openDetailById(record.id);
  };

  const refreshDetail = async () => {
    await queryClient.invalidateQueries({ queryKey: ['finance'] });
    reload();
  };

  const transitionAdjustment = (
    record: API.FinanceCommissionAdjustment,
    target: 'CONFIRMED' | 'PAID',
  ) => {
    if (
      !record.id ||
      !record.version ||
      !hasCompanyScope ||
      !access.canManageFinanceCommissions ||
      !access.canOperateOrganization(record.organizationId)
    )
      return;
    const adjustmentID = record.id;
    const adjustmentVersion = record.version;
    const isReversal = isReversalAdjustment(record.sourceType);
    const isDecrease = record.direction === 'DECREASE';

    let action = '确认调整';
    let content =
      '确认后该增减金额会计入有效提成；冲减不会被允许把有效提成降到零以下。';
    if (target === 'PAID') {
      if (isReversal) {
        action = '标记已追回';
        content =
          '该操作表示来源反转（反核销或反对冲）冲减款项已实际追回，完成后不可取消。';
      } else if (isDecrease) {
        action = '标记已扣回';
        content = '该操作表示冲减金额已实际扣回，完成后不可取消。';
      } else {
        action = '标记已发放';
        content = '该操作表示增提金额已实际发放，完成后不可取消。';
      }
    }

    modal
      .confirm({
        title: `${action} ${record.adjustmentNo}？`,
        content,
        onOk: async () => {
          try {
            const body = {
              id: adjustmentID,
              expectedVersion: adjustmentVersion,
            };
            if (target === 'CONFIRMED') {
              const writeResponse1 =
                await settlementServiceConfirmCommissionAdjustment(
                  { id: adjustmentID },
                  body,
                );
              if (!isWriteResponse(writeResponse1, true))
                return Promise.reject();
            } else {
              const writeResponse2 =
                await settlementServiceMarkCommissionAdjustmentPaid(
                  { id: adjustmentID },
                  body,
                );
              if (!isWriteResponse(writeResponse2, true))
                return Promise.reject();
            }
            message.success(`${action}成功`);
            await refreshDetail();
          } catch (error) {
            const reason = getBusinessReason(error);
            if (
              reason ===
              financeErrorReasons.FINANCE_COMMISSION_ADJUSTMENT_EXCEEDS
            ) {
              modal.warning({
                title: '冲减金额超限',
                content: '冲减后的有效提成不能小于零，请检查调整金额。',
              });
              throw error;
            }
            if (
              reason ===
              financeErrorReasons.FINANCE_COMMISSION_ADJUSTMENT_TRANSITION
            ) {
              message.warning('调整状态已变化，已刷新详情');
              await refreshDetail();
              throw error;
            }
            message.error(getErrorMessage(error, `${action}失败`));
            throw error;
          }
        },
      })
      .then(
        () => {},
        () => {},
      );
  };

  const cancelAdjustment = (record: API.FinanceCommissionAdjustment) => {
    if (
      !hasCompanyScope ||
      !access.canManageFinanceCommissions ||
      !access.canOperateOrganization(record.organizationId)
    )
      return;
    adjustmentActions.confirm(
      record,
      `取消调整 ${record.adjustmentNo}？`,
      async ({ id, expectedVersion }, reason): Promise<false | undefined> => {
        try {
          const writeResponse3 =
            await settlementServiceCancelCommissionAdjustment(
              { id },
              { id, expectedVersion, reason },
            );
          if (!isWriteResponse(writeResponse3, true)) return false;
          message.success('调整已取消');
          await refreshDetail();
        } catch (error) {
          message.error(getErrorMessage(error, '取消调整失败'));
          return false;
        }

        return undefined;
      },
      {
        placeholder: '请输入取消原因（必填）',
        requiredMessage: '请输入取消原因',
      },
    );
  };

  const transition = async (
    record: API.FinanceCommission,
    target: 'CONFIRMED' | 'PAID',
  ) => {
    if (
      !record.id ||
      !record.version ||
      !hasCompanyScope ||
      !access.canManageFinanceCommissions ||
      !access.canOperateOrganization(record.organizationId)
    )
      return;
    if (target === 'PAID') {
      setPaymentRecord(record);
      return;
    }
    const id = record.id;
    const version = record.version;
    const action = target === 'CONFIRMED' ? '确认' : '标记已发放';
    modal
      .confirm({
        title: `${action}提成 ${record.commissionNo}？`,
        content:
          target === 'CONFIRMED'
            ? '系统会重新核对来源单（核销或对冲）、账单费用、提成规则和客户人员归属；来源发生变化时将拒绝确认。'
            : '该操作表示提成已实际发放，完成后不可取消。',
        onOk: async () => {
          try {
            const body = { id, expectedVersion: version };
            const writeResponse4 = await settlementServiceConfirmCommission(
              { id },
              body,
            );
            if (!isWriteResponse(writeResponse4, true)) return Promise.reject();
            message.success(`${action}成功`);
            reload();
            if (detail?.id === id) {
              await refreshDetail();
            }
          } catch (error) {
            const reason = getBusinessReason(error);
            if (
              reason === financeErrorReasons.FINANCE_COMMISSION_SOURCE_CHANGED
            ) {
              modal.warning({
                title: '提成来源已经变化',
                content:
                  '请取消当前草稿，然后根据最新来源单、费用和人员归属重新生成。',
              });
              throw error;
            }
            if (
              reason === financeErrorReasons.FINANCE_COMMISSION_UNCONFIRMED_FEES
            ) {
              modal.warning({
                title: '关联订单存在未建账费用',
                content: '请先建账或删除未建账费用，再确认提成。',
              });
              throw error;
            }
            if (reason === financeErrorReasons.FINANCE_COMMISSION_TRANSITION) {
              message.warning('提成状态已变化，页面已刷新');
              reload();
              if (detail?.id === id) await refreshDetail();
              throw error;
            }
            message.error(getErrorMessage(error, `${action}失败`));
            throw error;
          }
        },
      })
      .then(
        () => {},
        () => {},
      );
  };

  const cancel = (record: API.FinanceCommission) => {
    if (
      !hasCompanyScope ||
      !access.canManageFinanceCommissions ||
      !access.canOperateOrganization(record.organizationId)
    )
      return;
    commissionActions.confirm(
      record,
      `取消提成 ${record.commissionNo}？`,
      async ({ id, expectedVersion }, reason): Promise<false | undefined> => {
        try {
          const writeResponse5 = await settlementServiceCancelCommission(
            { id },
            { id, expectedVersion, reason },
          );
          if (!isWriteResponse(writeResponse5, true)) return false;
          message.success('提成已取消');
          reload();
          if (detail?.id === id) {
            await refreshDetail();
          }
        } catch (error) {
          message.error(getErrorMessage(error, '取消提成失败'));
          return false;
        }

        return undefined;
      },
      {
        placeholder: '请输入取消原因（必填）',
        requiredMessage: '请输入取消原因',
      },
    );
  };

  const columns: ProColumns<API.FinanceCommission>[] = [
    {
      title: '序号',
      dataIndex: 'index',
      valueType: 'index',
      width: 55,
      fixed: 'left',
    },
    {
      title: '提成编号',
      dataIndex: 'commissionNo',
      width: 170,
      copyable: true,
      search: false,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      valueType: 'select',
      valueEnum: Object.fromEntries(
        Object.entries(commissionStatusMeta).map(([key, value]) => [
          key,
          value.text,
        ]),
      ),
      render: (_, record) => {
        const meta =
          commissionStatusMeta[
            record.status ??
              FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_DRAFT
          ];
        return <Tag color={meta.color}>{meta.text}</Tag>;
      },
    },
    {
      title: '来源单号',
      dataIndex: 'verificationNo',
      width: 170,
      copyable: true,
      search: false,
      render: (_, record) => commissionSourceNo(record),
    },
    {
      title: '归属日期',
      dataIndex: 'commissionDate',
      width: 110,
      search: false,
      renderText: (value) => value || '-',
    },
    {
      title: '提成员工',
      dataIndex: 'employeeName',
      width: 160,
      search: false,
    },
    {
      title: '考核角色',
      dataIndex: 'personnelRole',
      width: 110,
      valueType: 'select',
      valueEnum: personnelRoleMeta,
      renderText: (value) => personnelRoleText(value),
    },
    {
      title: '规则名称',
      dataIndex: 'ruleName',
      width: 160,
      search: false,
      render: (_, record) => (
        <Space size={4}>
          <span>{record.ruleName || '-'}</span>
          <Tag style={{ fontSize: 11 }}>{`v${record.ruleVersion || 0}`}</Tag>
        </Space>
      ),
    },
    {
      title: '计提口径',
      dataIndex: 'calculationBasis',
      width: 110,
      valueType: 'select',
      valueEnum: calculationBasisMeta,
      renderText: (value) => calculationBasisText(value),
    },
    {
      title: '分摊成本（不含税）',
      dataIndex: 'allocatedCost',
      width: 140,
      align: 'right',
      search: false,
      renderText: (value, record) =>
        `${decimalText(value)} ${record.baseCurrency}`,
    },
    {
      title: '已实现毛利（不含税）',
      dataIndex: 'realizedProfit',
      width: 140,
      align: 'right',
      search: false,
      render: (_, record) => (
        <strong>{`${decimalText(record.realizedProfit)} ${record.baseCurrency}`}</strong>
      ),
    },
    {
      title: '比例',
      dataIndex: 'ratePercent',
      width: 80,
      align: 'right',
      search: false,
      renderText: (value) => `${trimDecimal(value)}%`,
    },
    {
      title: '原始/有效提成',
      dataIndex: 'commissionAmount',
      width: 180,
      align: 'right',
      search: false,
      render: (_, record) => {
        if (
          record.status ===
          FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_CANCELLED
        ) {
          return (
            <Space vertical size={0}>
              <Typography.Text type="secondary" delete>
                {`快照 ${decimalText(record.commissionAmount)} ${record.baseCurrency}`}
              </Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                已取消，不计入应发
              </Typography.Text>
            </Space>
          );
        }
        return (
          <Space vertical size={0}>
            <span>{`原始 ${decimalText(record.commissionAmount)} ${record.baseCurrency}`}</span>
            <strong style={{ color: '#1677ff' }}>
              {`有效 ${decimalText(record.effectiveCommissionAmount || record.commissionAmount)} ${record.baseCurrency}`}
            </strong>
          </Space>
        );
      },
    },
    {
      title: 'CNY 提成',
      dataIndex: 'cnyEffectiveCommissionAmount',
      width: 180,
      align: 'right',
      search: false,
      render: (_, record) => {
        if (
          record.status ===
          FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_CANCELLED
        ) {
          return (
            <Space vertical size={0}>
              <Typography.Text type="secondary" delete>
                {`有效快照 ${decimalText(record.cnyEffectiveCommissionAmount)} CNY`}
              </Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {`原始 ${decimalText(record.cnyCommissionAmount)} · 调整 ${decimalText(record.cnyAdjustmentAmount)}，不计入应发`}
              </Typography.Text>
            </Space>
          );
        }
        return (
          <Space vertical size={0}>
            <strong style={{ color: '#1677ff' }}>
              {`有效 ${decimalText(record.cnyEffectiveCommissionAmount)} CNY`}
            </strong>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {`原始 ${decimalText(record.cnyCommissionAmount)} · 调整 ${decimalText(record.cnyAdjustmentAmount)}`}
            </Typography.Text>
          </Space>
        );
      },
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 190,
      render: (_, record) => {
        const canManage =
          access.canManageFinanceCommissions &&
          access.canOperateOrganization(record.organizationId);
        return [
          <RowAction
            key="detail"
            icon={<EyeOutlined />}
            onClick={() => openDetail(record)}
          >
            详情
          </RowAction>,
          canManage &&
          record.status ===
            FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_DRAFT ? (
            <RowAction
              key="confirm"
              icon={<CheckOutlined />}
              onClick={() => transition(record, 'CONFIRMED')}
            >
              确认
            </RowAction>
          ) : null,
          canManage &&
          record.status ===
            FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_CONFIRMED ? (
            <RowAction
              key="paid"
              icon={<DollarOutlined />}
              onClick={() => transition(record, 'PAID')}
            >
              标记发放
            </RowAction>
          ) : null,
          canManage ? (
            <RowAction
              key="cancel"
              danger
              icon={<CloseCircleOutlined />}
              onClick={() => cancel(record)}
              disabledReason={
                record.status ===
                FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_PAID
                  ? '提成已发放，不能取消'
                  : record.status ===
                      FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_CANCELLED
                    ? '提成已取消'
                    : undefined
              }
            >
              取消
            </RowAction>
          ) : null,
        ].filter(Boolean);
      },
    },
  ];

  const metricCards: FinanceLedgerMetricCard[] = [
    {
      key: 'count',
      title: '筛选提成笔数',
      value: matchedSummary?.count ?? 0,
      suffix: '笔',
    },
    ...[
      { status: 'DRAFT', title: '待确认提成' },
      { status: 'CONFIRMED', title: '待发放提成', valueColor: '#1677ff' },
      { status: 'PAID', title: '已发放提成', valueColor: '#389e0d' },
    ].map(({ status, title, valueColor }) => ({
      key: status,
      title,
      value: matchedSummary
        ? `${formatAmount(cnyAmountOf(matchedSummary, status))} CNY`
        : '-',
      valueColor,
    })),
  ];

  const viewSwitch = (
    <Segmented
      key="commission-view"
      value={view}
      onChange={(value) => setView(value as CommissionView)}
      options={[
        { label: '提成台账', value: 'ledger' },
        { label: '月度申请', value: 'applications' },
        { label: '待执行调整', value: 'pending-decrease' },
      ]}
    />
  );
  const pageTitle = '提成管理';
  const pageSubTitle = '业务人员业绩提成核算、规则配置与发放台账';

  return (
    <>
      {view === 'ledger' ? (
        <FinanceLedgerTemplate<API.FinanceCommission, Record<string, unknown>>
          pageTitle={pageTitle}
          pageSubTitle={pageSubTitle}
          headerExtra={viewSwitch}
          headerTitle="提成结算列表"
          actionRef={actionRef}
          columns={columns}
          columnSettingsKey="finance:commission-list"
          metricCards={metricCards}
          search={false}
          customSearch={
            <SearchFilterTemplate<CommissionSearchValues>
              layout="grid"
              collapsible={false}
              colSpan={6}
              visibleNames={filterSettings.visibleNames}
              items={[
                {
                  name: 'keyword',
                  label: '综合搜索',
                  placeholder: '提成单号、员工名称或业务单号',
                  span: 6,
                },
                {
                  name: 'status',
                  label: '提成状态',
                  type: 'select',
                  placeholder: '全部状态',
                  span: 4,
                  options: [
                    {
                      label: '草稿',
                      value:
                        FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_DRAFT,
                    },
                    {
                      label: '已确认',
                      value:
                        FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_CONFIRMED,
                    },
                    {
                      label: '已发放',
                      value:
                        FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_PAID,
                    },
                    {
                      label: '已取消',
                      value:
                        FinanceCommissionStatus.FINANCE_COMMISSION_STATUS_CANCELLED,
                    },
                  ],
                },
                {
                  name: 'commissionMonth',
                  label: '归属月份',
                  type: 'custom',
                  // 字段合计 16 栅格，给查询/重置与筛选设置留足 8 栅格，与其他台账同行展示。
                  span: 6,
                  render: () => (
                    <RangePicker
                      picker="month"
                      allowEmpty={[true, true]}
                      placeholder={['开始月份', '结束月份']}
                      style={{ width: '100%' }}
                    />
                  ),
                },
              ]}
              onSearch={(values) => {
                commitFilters(normalizeCommissionFilters(values));
                actionRef.current?.reload(true);
              }}
              onReset={() => {
                commitFilters({});
                actionRef.current?.reload(true);
              }}
              extraRight={
                <FilterSettingsEntry
                  fields={commissionFilterFields}
                  visibleNames={filterSettings.visibleNames}
                  onChange={filterSettings.setVisible}
                  onReset={filterSettings.reset}
                />
              }
            />
          }
          primaryActionText="生成提成"
          primaryActionIcon={<PlusOutlined />}
          onPrimaryAction={
            hasCompanyScope && access.canManageFinanceCommissions
              ? () => setCreateModalOpen(true)
              : undefined
          }
          // 提成导出需权限并写审计，由服务端按完整筛选条件导出，不提供当前页导出。
          exportButton={
            hasCompanyScope && access.canExportFinanceCommissions ? (
              <Button
                icon={<DownloadOutlined />}
                loading={exporting}
                onClick={exportCommissions}
              >
                导出提成
              </Button>
            ) : null
          }
          extraToolBarActions={[
            <Button
              key="rules"
              icon={<SettingOutlined />}
              disabled={!hasCompanyScope}
              onClick={() => setRulesDrawerOpen(true)}
            >
              {access.canConfigureFinanceCommissions ? '考核规则' : '查看规则'}
            </Button>,
          ]}
          summaryConfig={commissionLedgerSummaryConfig}
          selectionScope={selectionScope}
          onAcceptedSnapshot={(snapshot) =>
            setMatchedSummary(snapshot.matchedSummary)
          }
          request={async (params) => {
            if (!hasCompanyScope || !access.canReadFinanceCommissions)
              return { data: [], success: false, total: 0 };
            const response = await settlementServiceListCommissions(
              {
                page: params.current ?? 1,
                pageSize: params.pageSize ?? 20,
                ...searchFiltersRef.current,
                organizationId,
              },
              { skipErrorHandler: true },
            );
            ensureListResponse(response, '提成列表加载失败，请稍后重试');
            return {
              ...toTableRequest(response),
              total: unwrapPage(response).total,
              matchedSummary: mapMatchedSummary(response.matchedSummary),
            };
          }}
        />
      ) : (
        <PageContainer
          header={{
            title: pageTitle,
            subTitle: pageSubTitle,
            extra: viewSwitch,
          }}
          style={{ backgroundColor: '#f5f7fa' }}
        >
          {view === 'pending-decrease' ? (
            <PendingDecreasePanel
              onOpenCommissionDetail={(commissionId) =>
                void openDetailById(commissionId)
              }
            />
          ) : (
            <CommissionApplicationsPanel />
          )}
        </PageContainer>
      )}

      <CommissionCreateModal
        open={createModalOpen}
        onOpenChange={setCreateModalOpen}
        onSuccess={reload}
      />
      {paymentRecord && (
        <CommissionPaymentModal
          key={`${paymentRecord.id}:${paymentRecord.version}`}
          record={paymentRecord}
          onClose={() => setPaymentRecord(undefined)}
          onPaid={() => {
            setPaymentRecord(undefined);
            reload();
            void refreshDetail();
          }}
        />
      )}
      <CommissionDetailDrawer
        open={detailOpen}
        onClose={() => {
          setDetailId(undefined);
        }}
        detail={detail}
        loading={detailLoading}
        canManage={
          access.canManageFinanceCommissions &&
          access.canOperateOrganization(detail?.organizationId)
        }
        onOpenAdjustment={() => setAdjustmentModalOpen(true)}
        onTransitionAdjustment={transitionAdjustment}
        onCancelAdjustment={cancelAdjustment}
      />

      <CommissionAdjustmentModal
        open={adjustmentModalOpen}
        onOpenChange={setAdjustmentModalOpen}
        detail={detail}
        onSuccess={refreshDetail}
      />

      <CommissionRulesDrawer
        open={rulesDrawerOpen}
        onClose={() => setRulesDrawerOpen(false)}
        canManage={access.canConfigureFinanceCommissions}
      />
    </>
  );
}
