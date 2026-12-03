import { ArrowRightOutlined } from '@ant-design/icons';
import { Space } from 'antd';
import type { ReactNode } from 'react';
import { SectionCard } from '@/components/ui';
import type { WorkbenchTodoKind } from './useWorkbenchTodoAccess';

type Props = {
  overview?: API.GetWorkbenchOverviewData;
  canReadOrders: boolean;
  todoAccess: { fees: boolean; abnormal: boolean };
  receivables?: { total: number; data: API.WorkbenchMyReceivable[] };
  onOrders: () => void;
  onTodos: (kind: WorkbenchTodoKind) => void;
  onReceivables: () => void;
};

function Metric({
  title,
  value,
  detail,
  priority,
  onClick,
}: {
  title: string;
  value?: number;
  detail: ReactNode;
  priority?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      className={
        onClick ? 'workbench-kpi workbench-kpi-action' : 'workbench-kpi'
      }
    >
      <SectionCard
        title={title}
        extra={onClick && <ArrowRightOutlined aria-hidden="true" />}
      >
        <div
          className={
            priority
              ? 'workbench-kpi-value workbench-warning'
              : 'workbench-kpi-value'
          }
        >
          {value ?? '-'}
        </div>
        <div className="workbench-secondary">{detail}</div>
      </SectionCard>
      {onClick && (
        <button
          type="button"
          className="workbench-kpi-hitarea"
          aria-label={title}
          onClick={onClick}
        />
      )}
    </div>
  );
}

export default function WorkbenchKpiStrip({
  overview,
  canReadOrders,
  todoAccess,
  receivables,
  onOrders,
  onTodos,
  onReceivables,
}: Props) {
  const orders = overview?.orderOverview;
  const active = overview ? (orders?.activeOrderCount ?? 0) : undefined;
  const unlocked = overview ? (orders?.unlockedOrderCount ?? 0) : '-';
  const schedules = overview ? (orders?.upcomingScheduleCount ?? 0) : undefined;
  const fees = todoAccess.fees ? (overview?.todos?.unbilledFeeCount ?? 0) : 0;
  const abnormal = todoAccess.abnormal
    ? (overview?.todos?.openAbnormalCount ?? 0)
    : 0;
  const finance = overview?.finance;
  const corrections = finance?.pendingCorrectionApprovalCount ?? 0;
  const commissions = finance?.canReadCommission
    ? (finance.pendingCommissionApplicationCount ?? 0)
    : 0;
  const overdue = receivables?.data.filter(
    (bill) => (bill.overdueDays ?? 0) > 0,
  ).length;

  return (
    <div className="workbench-kpis">
      {canReadOrders && (
        <>
          <Metric
            title="进行中协作订单"
            value={active}
            detail={`未锁定 ${unlocked} 票`}
            onClick={onOrders}
          />
          <Metric
            title="7天内船期/航班"
            value={schedules}
            detail="临期离港/到港"
            priority={(schedules ?? 0) > 0}
          />
        </>
      )}
      {(todoAccess.fees || todoAccess.abnormal) && (
        <Metric
          title="我的作业待办"
          value={overview ? fees + abnormal : undefined}
          detail={
            <Space size={[8, 0]} wrap>
              {todoAccess.fees && (
                <span>未建账 {overview ? fees : '-'} 笔</span>
              )}
              {todoAccess.abnormal && (
                <span>异常 {overview ? abnormal : '-'} 件</span>
              )}
            </Space>
          }
          onClick={
            fees + abnormal > 0
              ? () => onTodos(fees > 0 ? 'fees' : 'abnormal')
              : undefined
          }
        />
      )}
      {(finance?.canReadCommission || corrections > 0) && (
        <Metric
          title="财务与审批待办"
          value={corrections + commissions}
          detail={
            <Space size={[8, 0]} wrap>
              <span>补审 {corrections} 条</span>
              {finance?.canReadCommission && (
                <span>提成待审 {commissions} 份</span>
              )}
            </Space>
          }
        />
      )}
      {((receivables?.total ?? 0) > 0 ||
        overview?.hasCommissionEligibility) && (
        <Metric
          title="我的待回款账单"
          value={receivables?.total}
          detail={
            <span className={overdue ? 'workbench-warning' : undefined}>
              {receivables && receivables.total > receivables.data.length
                ? '本页逾期'
                : '逾期'}{' '}
              {overdue ?? '-'} 笔
            </span>
          }
          onClick={onReceivables}
        />
      )}
    </div>
  );
}
