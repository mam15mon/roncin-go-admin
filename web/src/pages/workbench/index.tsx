import { ReloadOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Alert, Avatar, Button, Skeleton, Space, Typography } from 'antd';
import { useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  MyCommissionCard,
  useMyCommissionAccess,
} from '@/features/finance/commission-monthly';
import { ORDER_BUSINESS_ROUTES } from '@/features/orders/navigation';
import BusinessPulseCard from './BusinessPulseCard';
import ExchangeRatesCard from './ExchangeRatesCard';
import FinanceSummaryCard from './FinanceSummaryCard';
import MyReceivablesCard, {
  MyReceivablesModal,
  useMyReceivables,
} from './MyReceivablesCard';
import MyRecentOrdersModal from './MyRecentOrdersModal';
import MyTodosModal from './MyTodosModal';
import NewOrderAction from './NewOrderAction';
import SystemWorkbench from './SystemWorkbench';
import UpcomingSchedulesCard from './UpcomingSchedulesCard';
import { useWorkbenchOverview } from './useWorkbenchOverview';
import {
  useWorkbenchTodoAccess,
  type WorkbenchTodoKind,
} from './useWorkbenchTodoAccess';
import WorkbenchKpiStrip from './WorkbenchKpiStrip';
import {
  AccountBoundaryCard,
  QuickEntriesCard,
  RecentOrdersCard,
  TodosCard,
} from './WorkbenchSideCards';
import './workbench.css';

const { Text, Title } = Typography;

function CompanyWorkbench({ user }: { user?: API.CurrentUser }) {
  const access = useAccess();
  const queryClient = useQueryClient();
  const organizationId = user?.currentOrganization?.id;
  const canOperate = access.canOperateBusiness && Boolean(organizationId);
  const canReadOrders =
    canOperate &&
    Object.keys(ORDER_BUSINESS_ROUTES).some((type) =>
      access.canOrder(Number(type), 'read'),
    );
  const displayName = user?.displayName || user?.username || '用户';
  const { loading, data, error, isFetching, reload } = useWorkbenchOverview(
    organizationId,
    canOperate,
  );
  const receivables = useMyReceivables(organizationId, canOperate);
  const refreshKey = ['workbench', organizationId];
  const isRefreshing = useIsFetching({ queryKey: refreshKey }) > 0;
  const todoAccess = useWorkbenchTodoAccess();
  const showCommission = useMyCommissionAccess() && canOperate;

  const [todoKind, setTodoKind] = useState<WorkbenchTodoKind>();
  const [list, setList] = useState<'orders' | 'receivables'>();
  const refresh = () =>
    Promise.all([
      reload(),
      queryClient.refetchQueries({ queryKey: refreshKey, type: 'active' }),
    ]);
  const openTodos = (kind: WorkbenchTodoKind) => {
    setTodoKind(kind);
    void reload();
  };
  const openOrders = () => setList('orders');
  const openReceivables = () => setList('receivables');

  return (
    <PageContainer
      title={
        <Space size={12} align="center">
          <Avatar size={44} src={user?.avatarUrl} className="workbench-avatar">
            {displayName.charAt(0).toUpperCase()}
          </Avatar>
          <div>
            <Title level={4} style={{ margin: 0 }}>
              您好，{displayName}
            </Title>
            <Text type="secondary">欢迎登录 Roncin 国际货代协同管理平台</Text>
          </div>
        </Space>
      }
      extra={
        canOperate && (
          <Space wrap size={8}>
            <NewOrderAction />
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={(isFetching || isRefreshing) && !loading}
              onClick={() => void refresh()}
            >
              刷新
            </Button>
          </Space>
        )
      }
    >
      <div className="workbench-stack">
        {error && (
          <Alert
            type="error"
            showIcon
            title="工作台数据加载失败"
            action={
              <Button size="small" danger onClick={() => void refresh()}>
                重试
              </Button>
            }
          />
        )}
        {canOperate && (
          <WorkbenchKpiStrip
            overview={data}
            canReadOrders={canReadOrders}
            todoAccess={todoAccess}
            receivables={receivables.data}
            onOrders={openOrders}
            onTodos={openTodos}
            onReceivables={openReceivables}
          />
        )}
        {loading && (
          <div data-testid="workbench-loading">
            <Skeleton active paragraph={{ rows: 2 }} />
          </div>
        )}
        <div className="workbench-columns">
          <div className="workbench-stack">
            {canReadOrders && data && (
              <UpcomingSchedulesCard overview={data.orderOverview} />
            )}
            {canReadOrders && (
              <RecentOrdersCard
                orders={data?.recentOrders}
                onOpen={openOrders}
              />
            )}
            {showCommission && <MyCommissionCard />}
          </div>
          <div className="workbench-stack">
            {data && <TodosCard todos={data.todos} onOpen={openTodos} />}
            {data?.finance && <FinanceSummaryCard finance={data.finance} />}
            {canOperate && (
              <MyReceivablesCard
                bills={receivables.data?.data}
                onOpen={openReceivables}
              />
            )}
            <ExchangeRatesCard organizationId={organizationId} />
          </div>
        </div>
        <BusinessPulseCard organizationId={organizationId} />
        <QuickEntriesCard />
        <AccountBoundaryCard user={user} defaultCollapsed />
      </div>
      {canOperate && todoKind && (
        <MyTodosModal
          initialKind={todoKind}
          onClose={() => setTodoKind(undefined)}
          onRefresh={() => void reload()}
        />
      )}
      {canReadOrders && list === 'orders' && (
        <MyRecentOrdersModal onClose={() => setList(undefined)} />
      )}
      {canOperate && list === 'receivables' && (
        <MyReceivablesModal onClose={() => setList(undefined)} />
      )}
    </PageContainer>
  );
}

export default function Workbench() {
  const access = useAccess();
  const { initialState } = useInitialState();
  const user = initialState?.currentUser;
  return access.isSystemWorkspace ? (
    <SystemWorkbench />
  ) : (
    <CompanyWorkbench
      key={`${user?.id}:${user?.currentOrganization?.id}`}
      user={user}
    />
  );
}
