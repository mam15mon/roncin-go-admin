import { ReloadOutlined } from '@ant-design/icons';
import {
  type ActionType,
  PageContainer,
  type ProFormInstance,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Descriptions,
  Modal,
  Radio,
  Result,
  Space,
  Tag,
  Typography,
} from 'antd';
import dayjs from 'dayjs';
import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  GuardedModalForm,
  HintTip,
  PageHeaderShell,
  ProFormSearchableSelect,
  ReasonButton,
  ResponsiveProTable,
  SectionCard,
} from '@/components/ui';
import { getOrderFlowStatusText } from '@/constants/statusMeta';
import { history } from '@/router/history';
import {
  airExportServiceGetAirMasterWaybill,
  airExportServiceLinkAirMasterWaybill,
  airExportServiceListAirLinkCandidates,
  airExportServicePreviewAirMasterWaybillUpdate,
  airExportServiceUpdateAirMasterWaybill,
} from '@/services/roncin/airExportService';
import { ensureListResponse, isWriteResponse } from '@/utils/api';
import { formatDate, trimDecimal } from '@/utils/format';
import { useAirMasterChangeNotice } from './air-master-change-notice';
import { searchOrderLocations } from './common';
import AirWeightPanel from './order-kinds/air-export/AirWeightPanel';
import { serializeAirMaster } from './order-kinds/air-export/form-adapter';
import {
  airBusinessTypeCode,
  requireAirMasterIdentity,
} from './order-kinds/air-export/identity';
import { getOrderKindDefinition } from './order-kinds/registry';
import type { OrderKindDefinition } from './order-kinds/types';
import { AirMasterFields } from './templates/components/air/AirMasterFields';
import { AirWaybillFields } from './templates/components/air/AirWaybillFields';

type MasterEditValues = { input: API.AirMasterWaybillInput; reason: string };

/** 摘要沿用货量表单的三位精度，消除 double 汇总与差值的二进制尾数，仅用于展示。 */
/** 主单历史动作与服务端 `writeAirMasterHistory` 写入值一一对应；未知值原样展示，便于发现契约漂移。 */
const AIR_MASTER_HISTORY_ACTION_LABELS: Record<string, string> = {
  CREATE_LINK: '建票关联',
  END_LINK: '终止关联',
  RESTORE_LINK: '恢复关联',
  UPDATE: '修改共同资料',
};

export function formatAirMasterHistoryAction(action?: string): string {
  if (!action) return '-';
  return AIR_MASTER_HISTORY_ACTION_LABELS[action] ?? action;
}

/** 单位为空串、件数为 0 时 ProtoJSON 会省略字段：缺单位只显示件数，缺件数按 0。 */
export function formatPackagesByUnit(items?: API.AirPackageTotal[]): string {
  return (
    items
      ?.map(
        (item) => `${item.packages ?? 0}${item.unit ? ` ${item.unit}` : ''}`,
      )
      .join(' / ') || '-'
  );
}

function formatCargoSummary(value?: number): string {
  return value === undefined ? '-' : trimDecimal(Number(value.toFixed(3)));
}

export default function AirMasterPage() {
  const { masterId = '' } = useParams<{ masterId: string }>();
  const { pathname } = useLocation();
  const { initialState } = useInitialState();
  const organizationId = initialState?.currentUser?.currentOrganization?.id;
  const definition = getOrderKindDefinition(pathname);
  if (definition?.transportMode !== 'air')
    return <Result status="404" title="未开放的航空业务" />;
  return (
    <AirMasterContent
      key={`${organizationId}:${definition.kind}:${masterId}`}
      masterId={masterId}
      definition={definition}
    />
  );
}

function AirMasterContent({
  masterId,
  definition,
}: {
  masterId: string;
  definition: OrderKindDefinition;
}) {
  const { pathname } = useLocation();
  const { kind, businessType } = definition;
  const businessTypeCode = airBusinessTypeCode(businessType);
  const { modal } = App.useApp();
  const access = useAccess();
  const queryClient = useQueryClient();
  const { initialState } = useInitialState();
  const organizationId = initialState?.currentUser?.currentOrganization?.id;
  const canRead = access.canOrder(businessType, 'read');
  const canUpdate = access.canOrder(businessType, 'update');
  const canRestore = canUpdate && access.canOrder(businessType, 'transition');
  const [editOpen, setEditOpen] = useState(false);
  const [editSnapshot, setEditSnapshot] =
    useState<API.GetAirMasterWaybillResponse>();
  const [editOwner, setEditOwner] = useState('');
  const [editSession, setEditSession] = useState(0);
  const editSessionRef = useRef(0);
  const editRevision = useRef(0);
  const editingScope = useRef('');
  editingScope.current = `${organizationId}:${masterId}:${editOpen}`;
  useLayoutEffect(
    () => () => {
      editingScope.current = '';
      editSessionRef.current += 1;
      editRevision.current += 1;
    },
    [],
  );
  const [editDirty, setEditDirty] = useState(false);
  // 共同资料写入与写后重读期间暂停变动检查；成功后弹窗关闭，下次打开时复位。
  const [editWritePending, setEditWritePending] = useState(false);
  const [chooseModeOpen, setChooseModeOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'DIRECT' | 'HOUSE'>();
  const [linkSnapshot, setLinkSnapshot] = useState<API.AirMasterWaybill>();
  const [linkSession, setLinkSession] = useState(0);
  const linkSessionRef = useRef(0);
  const linkRevision = useRef(0);
  const alive = useRef(true);
  const canRestoreRef = useRef(canRestore);
  canRestoreRef.current = canRestore;
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      linkSessionRef.current += 1;
    };
  }, []);
  const [impact, setImpact] = useState<{
    values: MasterEditValues;
    response: API.PreviewAirMasterWaybillUpdateResponse;
  }>();
  const previewImpactMutation = useMutation({
    mutationFn: (
      payload: Parameters<
        typeof airExportServicePreviewAirMasterWaybillUpdate
      >[1],
    ) =>
      airExportServicePreviewAirMasterWaybillUpdate(
        { id: payload.id ?? '' },
        payload,
      ),
    meta: { silent: true },
  });
  const memberRef = useRef<ActionType | undefined>(undefined);
  const linkForm = useRef<
    | ProFormInstance<{
        orderId: string;
        expectedOrderVersion: string;
        houseNo: string;
        reason: string;
      }>
    | undefined
  >(undefined);
  const query = useQuery({
    queryKey: [
      'air-orders',
      'master',
      masterId,
      { organizationId, businessType },
    ],
    enabled: Boolean(masterId && canRead && organizationId),
    queryFn: async ({ signal }) => {
      const response = await airExportServiceGetAirMasterWaybill(
        { id: masterId, page: 1, pageSize: 20 },
        { signal },
      );
      if (response?.success === false || !response?.data)
        throw new Error('主单加载失败');
      requireAirMasterIdentity(
        response.data,
        masterId,
        organizationId,
        businessType,
      );
      return response;
    },
  });
  const current = query.data;
  const master = current?.data;
  const input = master?.content;
  const totals = current?.totals;
  const attachMode = master?.documentMode;
  const canAttach =
    query.isSuccess &&
    master?.canAttach === true &&
    (!attachMode || attachMode === 'DIRECT' || attachMode === 'HOUSE');
  const editingMaster =
    editOwner === `${organizationId}:${masterId}`
      ? editSnapshot?.data
      : undefined;
  const masterChanged = useAirMasterChangeNotice({
    baseline: editingMaster ? editSnapshot : undefined,
    session: editSession,
    organizationId,
    businessType,
    enabled:
      editOpen && canRead && pathname === `/orders/${kind}/masters/${masterId}`,
    ownWritePending: editWritePending,
  });
  const acceptEditSnapshot = (snapshot: API.GetAirMasterWaybillResponse) => {
    setEditSnapshot(structuredClone(snapshot));
    setEditOwner(`${organizationId}:${masterId}`);
    editSessionRef.current += 1;
    editRevision.current += 1;
    setEditSession(editSessionRef.current);
    setEditDirty(false);
    setEditWritePending(false);
    setImpact(undefined);
  };
  const reload = async () => {
    await Promise.all([
      query.refetch(),
      queryClient.invalidateQueries({ queryKey: ['air-weight'] }),
    ]);
    memberRef.current?.reload();
  };
  const refreshEditor = async () => {
    const session = editSessionRef.current;
    const revision = editRevision.current;
    const scope = editingScope.current;
    const result = await query.refetch();
    if (!result.isSuccess || !result.data) return false;
    if (
      scope !== editingScope.current ||
      session !== editSessionRef.current ||
      revision !== editRevision.current
    )
      return false;
    acceptEditSnapshot(result.data);
    memberRef.current?.reload();
    return true;
  };
  const requestRefresh = () => {
    if (!editOpen || !editingMaster) {
      void reload();
      return;
    }
    if (editDirty) {
      modal.confirm({
        title: '刷新会覆盖尚未保存的主单修改，是否继续？',
        okText: '确认刷新',
        cancelText: '保留编辑',
        onOk: refreshEditor,
      });
      return;
    }
    void refreshEditor();
  };
  if (!canRead) return <Result status="403" title="无权查看空运主单" />;
  if (query.isError && !current)
    return (
      <Result
        status="error"
        title="主单加载失败"
        extra={<Button onClick={() => void query.refetch()}>重试</Button>}
      />
    );
  return (
    <PageContainer
      title={false}
      breadcrumbRender={false}
      loading={query.isPending}
    >
      <PageHeaderShell
        title={input?.masterNo || '共享航空主运单'}
        subTitle="共同运输事实、真实成员与计费重量"
        onBack={() => history.push(`/orders/${kind}`)}
        tags={
          <Tag color="blue">
            MAWB
            {attachMode === 'DIRECT'
              ? ' · 直单'
              : attachMode === 'HOUSE'
                ? ' · 主分单'
                : ''}
          </Tag>
        }
        extra={
          <Space wrap>
            <Button
              disabled={!query.isSuccess}
              onClick={() =>
                history.push(`/orders/${kind}/masters/${masterId}/awb`)
              }
            >
              MAWB 制作归档
            </Button>
            {access.canOrder(businessType, 'create') && (
              <ReasonButton
                type="primary"
                disabled={!canAttach}
                disabledReason={master?.attachBlockedReason}
                onClick={() => {
                  if (!canAttach) return;
                  if (attachMode) {
                    history.push(
                      `/orders/${kind}/new?masterId=${masterId}&documentMode=${attachMode}`,
                    );
                    return;
                  }
                  setCreateMode(undefined);
                  setChooseModeOpen(true);
                }}
              >
                从本主单继续建票
              </ReasonButton>
            )}
            {canUpdate && (
              <>
                {canRestore && (
                  <Button
                    onClick={() => {
                      if (!master || !query.isSuccess) return;
                      setLinkSnapshot(structuredClone(master));
                      setLinkSession(++linkSessionRef.current);
                      linkRevision.current += 1;
                    }}
                  >
                    恢复关联已终止订单
                  </Button>
                )}
                <Button
                  disabled={!query.isSuccess}
                  onClick={() => {
                    if (!current) return;
                    acceptEditSnapshot(current);
                    setEditOpen(true);
                  }}
                >
                  修改共同资料
                </Button>
              </>
            )}
            <Button icon={<ReloadOutlined />} onClick={requestRefresh}>
              刷新
            </Button>
          </Space>
        }
      />
      <Space
        orientation="vertical"
        size={12}
        style={{ width: '100%', marginTop: 12 }}
      >
        {query.isError && current && (
          <Alert
            type="error"
            title="主单刷新失败，已保留当前资料与编辑输入。"
          />
        )}
        <SectionCard title="共同运输与单证">
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 2, lg: 4 }}
            items={[
              {
                key: 'airline',
                label: '航空公司',
                children: master?.airlineName || '-',
              },
              {
                key: 'origin',
                label: '起运机场',
                children: master?.originAirportName || '-',
              },
              {
                key: 'destination',
                label: '目的机场',
                children: master?.destinationAirportName || '-',
              },
              {
                key: 'flight',
                label: '航班号',
                children: input?.flightNo || '-',
              },
              {
                key: 'etd',
                label: '计划起飞',
                children: formatDate(input?.etd, 'minute'),
              },
              {
                key: 'eta',
                label: '计划到达',
                children: formatDate(input?.eta, 'minute'),
              },
              {
                key: 'departure',
                label: '实际起飞',
                children: formatDate(input?.actualDepartureAt, 'minute'),
              },
              {
                key: 'arrival',
                label: '实际到达',
                children: formatDate(input?.actualArrivalAt, 'minute'),
              },
              {
                key: 'cutoff',
                label: '截单时间',
                children: formatDate(input?.documentCutoffAt, 'minute'),
              },
              {
                key: 'customs',
                label: '报关截止',
                children: formatDate(input?.customsCutoffAt, 'minute'),
              },
              {
                key: 'status',
                label: '主单单证',
                children:
                  input?.status === 'RELEASED'
                    ? '已签发'
                    : input?.status === 'CONFIRMED'
                      ? '已确认'
                      : '资料待完善',
              },
              { key: 'notes', label: '备注', children: input?.notes || '-' },
            ]}
          />
          {[
            ['截单', input?.documentCutoffAt],
            ['报关', input?.customsCutoffAt],
          ]
            .filter(([, at]) => at && dayjs(at).isBefore(dayjs()))
            .map(([label, at]) => (
              <Alert
                key={label}
                type="warning"
                showIcon
                title={`${label}截止时间已过：${formatDate(at, 'minute')}`}
                description="请在推进对应节点时记录处理原因。资料缺失仍会阻止操作；超时提示不代表已向外部提交成功。"
                style={{ marginTop: 8 }}
              />
            ))}
        </SectionCard>
        <SectionCard
          title={
            <>
              成员货量与主单申报核对
              <HintTip
                title="申报值和成员合计独立保留，差异仅提示"
                content="以上为订单摘要，下面的重量参考取实际货物明细；不会自动覆盖成员订单或分摊费用。"
              />
            </>
          }
        >
          {totals?.complete ? (
            <Descriptions
              size="small"
              column={{ xs: 1, sm: 3 }}
              items={[
                {
                  key: 'packages',
                  label: '成员订单申报件数合计',
                  children: formatPackagesByUnit(totals.packagesByUnit),
                },
                {
                  key: 'gross',
                  label: '成员订单申报毛重（KG）',
                  children: formatCargoSummary(totals.grossWeightKg),
                },
                {
                  key: 'volume',
                  label: '成员订单申报体积（CBM）',
                  children: formatCargoSummary(totals.volumeCbm),
                },
                {
                  key: 'declaredPackages',
                  label: '主单申报件数',
                  children: input?.declaredPackages ?? '-',
                },
                {
                  key: 'declaredGross',
                  label: '主单申报毛重（KG）/ 差异',
                  children: `${formatCargoSummary(input?.declaredGrossWeightKg)} / ${input?.declaredGrossWeightKg === undefined ? '-' : formatCargoSummary(input.declaredGrossWeightKg - (totals.grossWeightKg || 0))}`,
                },
                {
                  key: 'declaredVolume',
                  label: '主单申报体积（CBM）/ 差异',
                  children: `${formatCargoSummary(input?.declaredVolumeCbm)} / ${input?.declaredVolumeCbm === undefined ? '-' : formatCargoSummary(input.declaredVolumeCbm - (totals.volumeCbm || 0))}`,
                },
              ]}
            />
          ) : (
            <Typography.Text type="secondary">
              无法完整核对批次
              <HintTip
                tone="warning"
                content="当前权限不足以查看完整成员及汇总；不会展示隐藏成员的数据。"
              />
            </Typography.Text>
          )}
        </SectionCard>
        <SectionCard title="真实活动成员">
          <ResponsiveProTable<API.AirMasterMember>
            rowKey="orderId"
            actionRef={memberRef}
            search={false}
            options={false}
            size="small"
            pagination={{ defaultPageSize: 20 }}
            request={async ({ current: page, pageSize }) => {
              const response = await airExportServiceGetAirMasterWaybill({
                id: masterId,
                page: page || 1,
                pageSize: pageSize || 20,
              });
              if (response?.success === false)
                throw new Error('成员列表加载失败');
              requireAirMasterIdentity(
                response?.data,
                masterId,
                organizationId,
                businessType,
              );
              return {
                data: response.members || [],
                total: response.total || 0,
                success: true,
              };
            }}
            columns={[
              {
                title: '订单',
                dataIndex: 'orderNo',
                render: (_, item) => (
                  <a
                    onClick={() =>
                      history.push(`/orders/${kind}/${item.orderId}`)
                    }
                  >
                    {item.orderNo}
                  </a>
                ),
              },
              { title: '客户', dataIndex: 'customerName', ellipsis: true },
              {
                title: '分单号',
                dataIndex: 'houseNo',
                render: (_, item) =>
                  master?.documentMode === 'DIRECT'
                    ? '直单（无 HAWB）'
                    : item.houseNo || '-',
              },
              {
                title: '计划确认计费重（KG）',
                render: (_, item) =>
                  `${trimDecimal(item.confirmedChargeableWeightKg)}${item.confirmationStale ? '（依据已变化）' : ''}`,
              },
              {
                title: '件数',
                render: (_, item) =>
                  `${item.packages ?? '-'} ${item.packageUnit || ''}`,
              },
              {
                title: '毛重（KG）',
                render: (_, item) => trimDecimal(item.grossWeightKg),
              },
              {
                title: '体积（CBM）',
                render: (_, item) => trimDecimal(item.volumeCbm),
              },
              {
                title: '状态',
                render: (_, item) =>
                  `${getOrderFlowStatusText(item.flowStatus, businessTypeCode)} · ${item.locked ? '已锁定' : '未锁定'}`,
              },
              {
                title: '分单单证',
                render: (_, item) =>
                  master?.documentMode === 'DIRECT'
                    ? '不适用（直单）'
                    : item.houseStatus === 'RELEASED'
                      ? '已签发'
                      : item.houseStatus === 'CONFIRMED'
                        ? '已确认'
                        : '待完善',
              },
            ]}
          />
        </SectionCard>
        <AirWeightPanel
          key={masterId}
          scope="MASTER"
          targetId={masterId}
          businessType={businessType}
          canUpdate={canUpdate && !current?.blockedReasons?.length}
          onConfirmed={() => {
            memberRef.current?.reload();
          }}
        />
        <SectionCard title="主单及关联历史">
          <ResponsiveProTable<API.AirMasterHistory>
            rowKey="id"
            search={false}
            options={false}
            size="small"
            pagination={{ defaultPageSize: 20 }}
            request={async ({ current: page, pageSize }) => {
              const response = await airExportServiceGetAirMasterWaybill({
                id: masterId,
                page: page || 1,
                pageSize: pageSize || 20,
              });
              if (response?.success === false)
                throw new Error('主单历史加载失败');
              requireAirMasterIdentity(
                response?.data,
                masterId,
                organizationId,
                businessType,
              );
              return {
                data: response.history || [],
                total: response.historyTotal || 0,
                success: true,
              };
            }}
            params={{ version: master?.version }}
            columns={[
              { title: '版本', dataIndex: 'version', width: 70 },
              {
                title: '操作',
                dataIndex: 'action',
                render: (_, item) => formatAirMasterHistoryAction(item.action),
              },
              { title: '原因', dataIndex: 'reason', ellipsis: true },
              {
                title: '时间',
                render: (_, item) => formatDate(item.occurredAt, 'datetime'),
                width: 180,
              },
            ]}
          />
        </SectionCard>
      </Space>
      <Modal
        title="选择新票单证模式"
        open={chooseModeOpen}
        onCancel={() => setChooseModeOpen(false)}
        okText="继续建票"
        okButtonProps={{
          disabled: !createMode || !canAttach || Boolean(attachMode),
        }}
        onOk={() => {
          if (!createMode || !canAttach || attachMode) return;
          setChooseModeOpen(false);
          history.push(
            `/orders/${kind}/new?masterId=${masterId}&documentMode=${createMode}`,
          );
        }}
      >
        <Radio.Group
          value={createMode}
          onChange={(event) => setCreateMode(event.target.value)}
          options={[
            { label: '直单（DIRECT，无 HAWB）', value: 'DIRECT' },
            { label: '主分单（HOUSE，每票一份 HAWB）', value: 'HOUSE' },
          ]}
        />
      </Modal>
      {editOpen && editingMaster && (
        <GuardedModalForm<MasterEditValues>
          key={editSession}
          title={
            <>
              修改共享主单共同资料
              <HintTip
                title="运输资料与运单印字正文分别保存"
                content="正文路线与航班仅用于单证印字，不会改写运输机场和时刻；运价与其他费用合计由服务端计算，与订单经营费用独立。"
              />
            </>
          }
          open
          onOpenChange={(open) => {
            if (editSession !== editSessionRef.current) return;
            if (!open) editSessionRef.current += 1;
            setEditOpen(open);
          }}
          guardIdentity={editSession}
          width={1000}
          initialValues={{ input: structuredClone(editingMaster.content) }}
          modalProps={{ destroyOnHidden: true }}
          onValuesChange={() => {
            editRevision.current += 1;
            setEditDirty(true);
            setImpact(undefined);
          }}
          submitter={{
            searchConfig: {
              submitText: impact?.response.canExecute
                ? '确认影响并提交'
                : '预览影响',
            },
          }}
          onFinish={async (values) => {
            if (!canUpdate) return false;
            const session = editSessionRef.current;
            const revision = editRevision.current;
            const scope = editingScope.current;
            const stillCurrent = () =>
              session === editSessionRef.current &&
              revision === editRevision.current &&
              scope === editingScope.current;
            const payload = {
              id: masterId,
              expectedVersion: editingMaster.version,
              input: serializeAirMaster(values.input),
            };
            if (!impact) {
              const response = await previewImpactMutation.mutateAsync(payload);
              if (
                !response?.inputFingerprint ||
                response.success === false ||
                !stillCurrent()
              )
                return false;
              setImpact({ values, response });
              return false;
            }
            if (!impact.response.canExecute) return false;
            setEditWritePending(true);
            let saved = false;
            try {
              const response = await airExportServiceUpdateAirMasterWaybill(
                { id: masterId },
                {
                  ...payload,
                  inputFingerprint: impact.response.inputFingerprint,
                  reason: values.reason,
                },
              );
              if (!isWriteResponse(response, true)) return false;
              if (!stillCurrent()) return false;
              requireAirMasterIdentity(
                response.data,
                masterId,
                organizationId,
                businessType,
              );
              await reload();
              saved = stillCurrent();
              return saved;
            } finally {
              if (!saved) setEditWritePending(false);
            }
          }}
        >
          {masterChanged && (
            <Alert
              type="warning"
              showIcon
              title="这个主单已经发生变动，请重新刷新。"
              description="当前输入已保留；刷新成功后才能采用最新主单资料。"
              action={<Button onClick={requestRefresh}>刷新主单资料</Button>}
              style={{ marginBottom: 12 }}
            />
          )}
          <AirMasterFields
            props={{
              searchLocations: (keyword) =>
                searchOrderLocations('air', keyword),
              locationOptions: [],
            }}
            prefix={['input']}
            master={editingMaster}
          />
          <AirWaybillFields prefix={['input', 'waybillContent']} />
          <ProFormTextArea
            name="reason"
            label="修改原因"
            rules={[
              { required: true, whitespace: true, message: '请输入修改原因' },
            ]}
            fieldProps={{ maxLength: 500 }}
          />
          {impact && (
            <Alert
              type={impact.response.canExecute ? 'info' : 'error'}
              showIcon
              title={
                impact.response.canExecute
                  ? `影响 ${impact.response.members?.length || 0} 票订单，确认后统一修改`
                  : '共享修改被阻止'
              }
              description={
                <>
                  <div>
                    {impact.response.members
                      ?.map((item) => item.orderNo)
                      .join('、')}
                  </div>
                  {impact.response.blockedReasons?.map((reason) => (
                    <div key={reason}>{reason}</div>
                  ))}
                </>
              }
            />
          )}
        </GuardedModalForm>
      )}
      {linkSnapshot && canRestore && (
        <GuardedModalForm<{
          orderId: string;
          expectedOrderVersion: string;
          houseNo: string;
          reason: string;
        }>
          key={linkSession}
          title={
            <>
              明确恢复关联已终止订单
              <HintTip
                title="恢复该票在本主单下的有效关联并保留历史"
                content="仅可选择原属本主单且已终止的订单；恢复时建立新关联并保留历史，不支持跨主单改配。服务端会复核所有受影响成员及版本。"
              />
            </>
          }
          formRef={linkForm}
          open
          onOpenChange={(open) => {
            if (linkSession !== linkSessionRef.current) return;
            if (!open) {
              linkSessionRef.current += 1;
              setLinkSnapshot(undefined);
            }
          }}
          onValuesChange={() => {
            linkRevision.current += 1;
          }}
          guardIdentity={`${masterId}:${linkSession}`}
          modalProps={{ destroyOnHidden: true }}
          onFinish={async (values) => {
            if (!canRestoreRef.current) return false;
            const revision = linkRevision.current;
            const stillCurrent = () =>
              alive.current &&
              canRestoreRef.current &&
              linkSession === linkSessionRef.current &&
              revision === linkRevision.current;
            const response = await airExportServiceLinkAirMasterWaybill(
              { id: masterId },
              {
                id: masterId,
                orderId: values.orderId,
                expectedOrderVersion: values.expectedOrderVersion,
                reason: values.reason,
                ...(linkSnapshot.documentMode === 'HOUSE'
                  ? { houseNo: values.houseNo }
                  : {}),
                expectedMasterVersion: linkSnapshot.version,
              },
            );
            if (!isWriteResponse(response, true)) return false;
            if (!stillCurrent()) return false;
            requireAirMasterIdentity(
              response.data,
              masterId,
              organizationId,
              businessType,
            );
            await reload();
            return stillCurrent();
          }}
        >
          <ProFormSearchableSelect
            name="orderId"
            label="选择空运订单"
            rules={[{ required: true, message: '请选择订单' }]}
            request={async ({ keyWords }) => {
              const response = ensureListResponse(
                await airExportServiceListAirLinkCandidates({
                  id: masterId,
                  keyword: keyWords,
                  page: 1,
                  pageSize: 50,
                }),
                '订单候选加载失败',
              );
              if (!alive.current || linkSession !== linkSessionRef.current)
                return [];
              return (response.data || []).map((item) => ({
                value: item.orderId || '',
                label: `${item.orderNo} · ${item.customerName || ''}`,
                order: item,
              }));
            }}
            fieldProps={{
              filterOption: false,
              onChange: (_value, option) => {
                const selected = Array.isArray(option) ? option[0] : option;
                if (selected && 'order' in selected) {
                  const order = selected.order as API.AirMasterMember;
                  linkForm.current?.setFieldsValue({
                    expectedOrderVersion: order.orderVersion,
                    houseNo: order.houseNo,
                  });
                }
              },
            }}
          />
          <ProFormText name="expectedOrderVersion" hidden />
          {linkSnapshot.documentMode === 'HOUSE' && (
            <ProFormText
              name="houseNo"
              label="目标主单内分单号"
              rules={[{ required: true, message: '请输入分单号' }]}
            />
          )}
          <ProFormTextArea
            name="reason"
            label="关联原因"
            rules={[{ required: true, message: '请输入关联原因' }]}
          />
        </GuardedModalForm>
      )}
    </PageContainer>
  );
}
