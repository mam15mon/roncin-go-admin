import { ArrowRightOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';
import type { useMyReceivables } from './MyReceivables';
import type { WorkbenchTodoKind } from './useWorkbenchTodoAccess';
import type { WorkbenchActions } from './workbenchActions';

type Props = {
  overview?: API.GetWorkbenchOverviewData;
  canReadOrders: boolean;
  actions: WorkbenchActions;
  receivables?: ReturnType<typeof useMyReceivables>['data'];
  showReceivables: boolean;
  onOrders: () => void;
  onSchedules: () => void;
  onTodos: (kind: WorkbenchTodoKind) => void;
  onApprovals: () => void;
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
  const content = (
    <>
      <span className="workbench-kpi-title">
        {title}
        {onClick && <ArrowRightOutlined aria-hidden="true" />}
      </span>
      <span
        className={`workbench-kpi-value${priority ? ' workbench-warning' : ''}`}
      >
        {value ?? '-'}
      </span>
      <span className="workbench-secondary">{detail}</span>
    </>
  );
  return onClick ? (
    <button
      type="button"
      className="workbench-kpi"
      aria-label={title}
      onClick={onClick}
    >
      {content}
    </button>
  ) : (
    <div className="workbench-kpi">{content}</div>
  );
}

export default function WorkbenchKpiStrip({
  overview,
  canReadOrders,
  actions,
  receivables,
  showReceivables,
  onOrders,
  onSchedules,
  onTodos,
  onApprovals,
  onReceivables,
}: Props) {
  const orders = overview?.orderOverview;
  const active = overview ? (orders?.activeOrderCount ?? 0) : undefined;
  const unlocked = overview ? (orders?.unlockedOrderCount ?? 0) : '-';
  const schedules = overview ? (orders?.upcomingScheduleCount ?? 0) : undefined;
  const { operationsTotal, approvalsTotal, showOperations, showApprovals } =
    actions;
  const actionDetail = [
    showOperations ? `作业 ${overview ? operationsTotal : '-'}` : undefined,
    showApprovals ? `审批 ${overview ? approvalsTotal : '-'}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  const overdue = receivables?.data.filter(
    (bill) => (bill.overdueDays ?? 0) > 0,
  ).length;
  let openActions: (() => void) | undefined;
  if (approvalsTotal > 0) {
    openActions = onApprovals;
  } else if (operationsTotal > 0) {
    openActions = () => onTodos(actions.fees > 0 ? 'fees' : 'abnormal');
  }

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
            title="7天内临期航次"
            value={schedules}
            detail="离港 ETD / 到港 ETA"
            priority={(schedules ?? 0) > 0}
            onClick={onSchedules}
          />
        </>
      )}
      {(showOperations || showApprovals) && (
        <Metric
          title="待办与审批"
          value={overview ? operationsTotal + approvalsTotal : undefined}
          detail={actionDetail}
          onClick={openActions}
        />
      )}
      {showReceivables && (
        <Metric
          title="我的待回款"
          value={receivables?.total}
          detail={
            <span className={overdue ? 'workbench-danger' : undefined}>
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
