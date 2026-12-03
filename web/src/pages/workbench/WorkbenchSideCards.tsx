import {
  AppstoreOutlined,
  BellOutlined,
  SafetyCertificateOutlined,
  TableOutlined,
} from '@ant-design/icons';
import {
  Button,
  Descriptions,
  Empty,
  Listy,
  Space,
  Tag,
  Typography,
} from 'antd';
import React from 'react';
import { useAccess } from '@/app/access';
import { SectionCard } from '@/components/ui';
import { businessTypeMeta, statusText } from '@/constants/statusMeta';
import {
  ORDER_BUSINESS_ROUTES,
  orderListPath,
} from '@/features/orders/navigation';
import { history } from '@/router/history';
import { formatDate } from '@/utils/format';
import { orderFlowStatusText, orderTerminationStatusText } from './display';
import { OrderDetailsButton, WorkbenchBusinessTag } from './OrderReference';
import {
  useWorkbenchTodoAccess,
  type WorkbenchTodoKind,
} from './useWorkbenchTodoAccess';

const { Text, Paragraph } = Typography;

type RecentOrder = API.WorkbenchRecentOrder;
type Todos = API.WorkbenchTodoSummary;

/** 我负责的近期订单：仅本人真实协作归属的最近海空运进出口订单，无数据时不渲染本卡。 */
export function RecentOrdersCard({
  orders,
  onOpen,
}: {
  orders?: RecentOrder[];
  onOpen: () => void;
}) {
  const list = orders ?? [];
  if (list.length === 0) {
    return null;
  }
  const listPath = orderListPath(list[0].businessType);
  return (
    <div data-testid="recent-orders-card">
      <SectionCard
        title={
          <Space size={8}>
            <TableOutlined style={{ color: '#1677ff' }} />
            <span>我负责的近期订单</span>
            <Tag color="blue">{list.length} 票</Tag>
          </Space>
        }
        extra={
          <>
            <Button size="small" onClick={onOpen}>
              查看全部
            </Button>
            <Button
              size="small"
              disabled={!listPath}
              onClick={() => {
                if (listPath) history.push(listPath);
              }}
            >
              订单列表
            </Button>
          </>
        }
      >
        <Listy<RecentOrder>
          rowKey="orderId"
          items={list}
          itemRender={(item) => (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <Space size={8} wrap>
                <WorkbenchBusinessTag businessType={item.businessType} />
                <Text strong copyable={Boolean(item.orderNo)}>
                  {item.orderNo || '-'}
                </Text>
                <Text type="secondary">{item.customerName || '-'}</Text>
                <Tag color="processing">
                  {orderFlowStatusText(item.flowStatus, item.businessType)}
                </Tag>
                {item.terminationStatus &&
                item.terminationStatus !== 'ACTIVE' ? (
                  <Tag color="red">
                    {orderTerminationStatusText(item.terminationStatus)}
                  </Tag>
                ) : null}
                <Text type="secondary" style={{ fontSize: 12 }}>
                  下单 {formatDate(item.orderDate || item.createdAt, 'date')}
                </Text>
              </Space>
              <OrderDetailsButton order={item} />
            </div>
          )}
        />
      </SectionCard>
    </div>
  );
}

/**
 * 可靠作业待办：只统计本人协作订单上可由现有事实准确判定的未建账费用与
 * 进行中异常；无任何待办时不渲染本卡，不虚构未建模的责任与时限。
 */
export function TodosCard({
  todos,
  onOpen,
}: {
  todos?: Todos;
  onOpen: (kind: WorkbenchTodoKind) => void;
}) {
  const access = useWorkbenchTodoAccess();
  const unbilledFeeCount = access.fees ? (todos?.unbilledFeeCount ?? 0) : 0;
  const openAbnormalCount = access.abnormal
    ? (todos?.openAbnormalCount ?? 0)
    : 0;
  if (unbilledFeeCount === 0 && openAbnormalCount === 0) {
    return null;
  }
  return (
    <div data-testid="todos-card">
      <SectionCard
        title={
          <Space size={8}>
            <BellOutlined style={{ color: '#faad14' }} />
            <span>我的作业待办</span>
          </Space>
        }
      >
        <Space orientation="vertical" size={8} style={{ width: '100%' }}>
          {unbilledFeeCount > 0 ? (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <Text>协作订单上的未建账费用</Text>
              <Space size={8}>
                <Tag color="warning">{unbilledFeeCount} 笔</Tag>
                <Button type="link" size="small" onClick={() => onOpen('fees')}>
                  查看明细
                </Button>
              </Space>
            </div>
          ) : null}
          {openAbnormalCount > 0 ? (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <Text>协作订单上的进行中异常</Text>
              <Space size={8}>
                <Tag color="red">{openAbnormalCount} 件</Tag>
                <Button
                  type="link"
                  size="small"
                  onClick={() => onOpen('abnormal')}
                >
                  查看明细
                </Button>
              </Space>
            </div>
          ) : null}
        </Space>
      </SectionCard>
    </div>
  );
}

/** 账号边界：登录身份、当前组织与授权范围的固定事实。 */
export function AccountBoundaryCard({
  user,
  defaultCollapsed = false,
}: {
  user?: API.CurrentUser;
  defaultCollapsed?: boolean;
}) {
  const orgCode = user?.currentOrganization?.code || '-';
  return (
    <div data-testid="account-card">
      <SectionCard
        collapsible
        defaultCollapsed={defaultCollapsed}
        title={
          <Space size={8}>
            <SafetyCertificateOutlined style={{ color: '#52c41a' }} />
            <span>账号与数据边界</span>
          </Space>
        }
      >
        <Descriptions column={{ xs: 1, sm: 2 }} size="small">
          <Descriptions.Item label="用户登录名">
            <Text copyable style={{ fontFamily: 'monospace' }}>
              {user?.username || '-'}
            </Text>
          </Descriptions.Item>
          <Descriptions.Item label="显示名称">
            <Text strong>{user?.displayName || '-'}</Text>
          </Descriptions.Item>
          <Descriptions.Item label="组织统一编码">
            <Text copyable style={{ fontFamily: 'monospace' }}>
              {orgCode}
            </Text>
          </Descriptions.Item>
          <Descriptions.Item label="已分配角色" span="filled">
            {user?.roleScopes && user.roleScopes.length > 0 ? (
              <Space wrap size={[6, 6]}>
                {user.roleScopes.map((scope) => (
                  <Tag
                    key={scope.roleCode}
                    color="cyan"
                    variant="filled"
                    style={{ padding: '2px 8px', fontSize: 12 }}
                  >
                    {scope.roleName || scope.roleCode}
                  </Tag>
                ))}
              </Space>
            ) : (
              <Text type="secondary">暂无已分配角色</Text>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="功能权限授权数" span="filled">
            <Text strong>{user?.permissions?.length ?? 0} 项</Text>
          </Descriptions.Item>
        </Descriptions>
        <Paragraph style={{ fontSize: 12, color: '#64748b', marginBottom: 0 }}>
          所有单据创建、流转与核销均受当前组织边界和授权策略约束；工作台仅展示
          服务端判定您有权查看的模块与数据。
        </Paragraph>
      </SectionCard>
    </div>
  );
}

/** 快捷入口复用全站权限判定。 */
export function QuickEntriesCard() {
  const access = useAccess();
  const groups = [
    {
      name: '订单业务',
      entries: Object.entries(ORDER_BUSINESS_ROUTES).map(([type, kind]) => ({
        visible: access.canOrder(Number(type), 'read'),
        title: `${statusText(businessTypeMeta, Number(type))}订单`,
        path: `/orders/${kind}`,
      })),
    },
    {
      name: '财务结算与报表',
      entries: [
        {
          visible: access.canReadFinanceFees,
          title: '费用明细',
          path: '/finance/fees',
        },
        {
          visible: access.canReadFinanceBills,
          title: '账单管理',
          path: '/finance/bills',
        },
        {
          visible: access.canReadFinanceInvoices,
          title: '开票记录',
          path: '/finance/invoices',
        },
        {
          visible: access.canReadFinanceCashflows,
          title: '收付管理',
          path: '/finance/cashflows',
        },
        {
          visible: access.canReadFinanceVerifications,
          title: '核销管理',
          path: '/finance/verifications',
        },
        {
          visible: access.canReadFinanceNettings,
          title: '对冲管理',
          path: '/finance/nettings',
        },
        {
          visible: access.canReadFinanceCommissions,
          title: '提成台账',
          path: '/finance/commissions',
        },
        {
          visible: access.canReadFinanceReports,
          title: '财务报表',
          path: '/finance/reports',
        },
        {
          visible: access.canReadExchangeRates,
          title: '汇率管理',
          path: '/finance/exchange-rates',
        },
      ],
    },
    {
      name: '客户与主数据',
      entries: [
        {
          visible: access.canReadPartners,
          title: '客户管理',
          path: '/partners/customers',
        },
        {
          visible: access.canReadMasterData,
          title: '主数据',
          path: '/master-data',
        },
      ],
    },
  ]
    .map(({ name, entries }) => ({
      name,
      entries: entries.filter(({ visible }) => visible),
    }))
    .filter(({ entries }) => entries.length > 0);

  return (
    <div data-testid="quick-entries-card">
      <SectionCard
        title={
          <Space size={8}>
            <AppstoreOutlined />
            快捷入口
          </Space>
        }
      >
        {groups.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="当前账号暂无已授权的业务入口"
          />
        ) : (
          <Space orientation="vertical" size={10}>
            {groups.map(({ name, entries }) => (
              <div key={name} className="workbench-entry-group">
                <Text strong>{name}</Text>
                <Space wrap size={[8, 8]}>
                  {entries.map(({ path, title }) => (
                    <Button
                      key={path}
                      size="small"
                      onClick={() => history.push(path)}
                    >
                      {title}
                    </Button>
                  ))}
                </Space>
              </div>
            ))}
          </Space>
        )}
      </SectionCard>
    </div>
  );
}
