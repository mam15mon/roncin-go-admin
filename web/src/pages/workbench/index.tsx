import { ReloadOutlined, UserOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Alert, Avatar, Button, Skeleton, Space, Typography } from 'antd';
import { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  MyCommissionCard,
  useMyCommissionAccess,
} from '@/features/finance/commission-monthly';
import { ORDER_BUSINESS_ROUTES } from '@/features/orders/navigation';
import AccountInfoModal from './AccountInfoModal';
import ActionCenterCard from './ActionCenterCard';
import BusinessPulseCard from './BusinessPulseCard';
import ExchangeRatesCard from './ExchangeRatesCard';
import MyBusinessCard, { type MyBusinessTab } from './MyBusinessCard';
import { MyReceivablesModal, useMyReceivables } from './MyReceivables';
import MyRecentOrdersModal from './MyRecentOrdersModal';
import MyTodosModal from './MyTodosModal';
import NewOrderAction from './NewOrderAction';
import SystemWorkbench from './SystemWorkbench';
import { useWorkbenchOverview } from './useWorkbenchOverview';
import {
  useWorkbenchTodoAccess,
  type WorkbenchTodoKind,
} from './useWorkbenchTodoAccess';
import WorkbenchKpiStrip from './WorkbenchKpiStrip';
import { QuickEntriesCard } from './WorkbenchSideCards';
import { getWorkbenchActions } from './workbenchActions';
import './workbench.css';

const { Text, Title } = Typography;

function CompanyWorkbench({ user }: { user?: API.CurrentUser }) {
  const access = useAccess();
  const queryClient = useQueryClient();
  const organizationId = user?.currentOrganization?.id;
  const canOperate = access.canOperateBusiness && Boolean(organizationId);
  const orderTypes = Object.entries(ORDER_BUSINESS_ROUTES);
  const orderListPaths = canOperate
    ? orderTypes
        .filter(([type]) => access.canOrder(Number(type), 'read'))
        .map(([, route]) => `/orders/${route}`)
    : [];
  const canReadOrders = orderListPaths.length > 0;
  const canReviewCorrections =
    canOperate &&
    orderTypes.some(([type]) => access.canOrder(Number(type), 'lock'));
  const displayName = user?.displayName || user?.username || '用户';
  const { loading, data, error, isFetching, reload } = useWorkbenchOverview(
    organizationId,
    canOperate,
  );
  const receivables = useMyReceivables(organizationId, canOperate);
  const refreshKey = ['workbench', organizationId];
  const isRefreshing = useIsFetching({ queryKey: refreshKey }) > 0;
  const todoAccess = useWorkbenchTodoAccess();
  const actions = getWorkbenchActions(
    data,
    todoAccess,
    canReviewCorrections,
    access.canReadFinanceCommissions,
  );
  const showCommission = useMyCommissionAccess() && canOperate;
  const showReceivables =
    canOperate &&
    ((receivables.data?.total ?? 0) > 0 ||
      data?.hasCommissionEligibility === true);

  const [accountOpen, setAccountOpen] = useState(false);
  const [selectedTab, setSelectedTab] = useState<MyBusinessTab>();
  const [todoKind, setTodoKind] = useState<WorkbenchTodoKind>();
  const [list, setList] = useState<'orders' | 'receivables'>();
  const actionCenterRef = useRef<HTMLElement>(null);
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
  const focusApprovals = () => {
    actionCenterRef.current?.focus({ preventScroll: true });
    actionCenterRef.current?.scrollIntoView?.({ block: 'nearest' });
  };

  return (
    <PageContainer
      title={
        <Space size={10} align="center">
          <Avatar size={38} src={user?.avatarUrl} className="workbench-avatar">
            {displayName.charAt(0).toUpperCase()}
          </Avatar>
          <div>
            <Title level={4} className="workbench-greeting">
              您好，{displayName}
            </Title>
            <Text className="workbench-secondary">
              Roncin 国际货代协同管理平台
            </Text>
          </div>
        </Space>
      }
      extra={
        <Space wrap size={8}>
          {canOperate && (
            <>
              <NewOrderAction />
              <Button
                aria-label="刷新"
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={(isFetching || isRefreshing) && !loading}
                onClick={() => void refresh()}
              >
                刷新
              </Button>
            </>
          )}
          {user && (
            <Button
              type="text"
              icon={<UserOutlined aria-hidden="true" />}
              onClick={() => setAccountOpen(true)}
            >
              账号信息
            </Button>
          )}
        </Space>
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
            actions={actions}
            receivables={receivables.data}
            showReceivables={showReceivables}
            onOrders={openOrders}
            onSchedules={() => setSelectedTab('schedules')}
            onTodos={openTodos}
            onApprovals={focusApprovals}
            onReceivables={openReceivables}
          />
        )}
        {loading && (
          <div data-testid="workbench-loading">
            <Skeleton active paragraph={{ rows: 2 }} />
          </div>
        )}
        {canOperate && (
          <div className="workbench-columns">
            <div className="workbench-stack workbench-main">
              {(data || showReceivables) && (
                <MyBusinessCard
                  overview={data}
                  receivables={receivables}
                  orderListPaths={orderListPaths}
                  showReceivables={showReceivables}
                  selectedTab={selectedTab}
                  onTabChange={setSelectedTab}
                  onOpenOrders={openOrders}
                  onOpenReceivables={openReceivables}
                />
              )}
              <BusinessPulseCard organizationId={organizationId} />
              {showCommission && data?.hasCommissionEligibility === true && (
                <MyCommissionCard />
              )}
            </div>
            <div className="workbench-stack workbench-sidebar">
              {data && (
                <ActionCenterCard
                  ref={actionCenterRef}
                  actions={actions}
                  onOpen={openTodos}
                />
              )}
              <ExchangeRatesCard organizationId={organizationId} />
              <QuickEntriesCard />
            </div>
          </div>
        )}
      </div>
      <AccountInfoModal
        user={user}
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
      />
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
      {showReceivables && list === 'receivables' && (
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
