import {
  AuditOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  FileDoneOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { Button, Tag } from 'antd';
import type { ReactNode, Ref } from 'react';
import { SectionCard } from '@/components/ui';
import { history } from '@/router/history';
import { formatDate } from '@/utils/format';
import { amountWithCurrency, workbenchOrderPath } from './display';
import type { WorkbenchTodoKind } from './useWorkbenchTodoAccess';
import type { WorkbenchActions } from './workbenchActions';

function ActionRow({
  icon,
  label,
  status,
  action,
}: {
  icon: ReactNode;
  label: string;
  status: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="workbench-action-row">
      <span className="workbench-action-label">
        {icon}
        {label}
      </span>
      <span className="workbench-action-controls">
        {status}
        {action}
      </span>
    </div>
  );
}

function CorrectionApprovals({ actions }: { actions: WorkbenchActions }) {
  return (
    <div>
      <ActionRow
        icon={<FileDoneOutlined aria-hidden="true" />}
        label="锁后费用更正补审"
        status={<Tag color="warning">{actions.corrections} 条待审</Tag>}
      />
      {actions.correctionsTruncated && (
        <p className="workbench-secondary workbench-approval-note">
          待审数量为部分统计。
        </p>
      )}
      {actions.approvals.length === 0 && (
        <p className="workbench-secondary workbench-approval-note">
          请在对应订单的费用页处理待审申请。
        </p>
      )}
      <ul className="workbench-list workbench-approval-list">
        {actions.approvals.slice(0, 5).map((item) => {
          const path = workbenchOrderPath(
            item.businessType,
            item.orderId,
            true,
          );
          return (
            <li key={item.requestId} className="workbench-list-row">
              <div className="workbench-approval-info">
                <div className="workbench-row-content">
                  <strong>{item.orderNo || '-'}</strong>
                  <span>{item.feeName || item.feeCode || '-'}</span>
                  <span className="workbench-number">
                    {amountWithCurrency(item.amount, item.currency)}
                  </span>
                </div>
                <span className="workbench-secondary">
                  {item.requestedByName || '-'} ·{' '}
                  {formatDate(item.requestedAt, 'minute')}
                </span>
              </div>
              <Button
                type="link"
                size="small"
                disabled={!path}
                onClick={() => {
                  if (path) history.push(path);
                }}
              >
                处理
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function ActionCenterCard({
  actions,
  onOpen,
  ref,
}: {
  actions: WorkbenchActions;
  onOpen: (kind: WorkbenchTodoKind) => void;
  ref?: Ref<HTMLElement>;
}) {
  return (
    <section
      ref={ref}
      aria-label="待办与审批"
      tabIndex={-1}
      className="workbench-action-center"
      data-testid="action-center-card"
    >
      <SectionCard title="待办与审批">
        {actions.fees > 0 && (
          <ActionRow
            icon={<FileTextOutlined aria-hidden="true" />}
            label="未建账费用"
            status={<Tag color="warning">{actions.fees} 笔</Tag>}
            action={
              <Button type="link" size="small" onClick={() => onOpen('fees')}>
                查看明细
              </Button>
            }
          />
        )}
        {actions.abnormal > 0 && (
          <ActionRow
            icon={<ExclamationCircleOutlined aria-hidden="true" />}
            label="进行中异常"
            status={<Tag color="error">{actions.abnormal} 件</Tag>}
            action={
              <Button
                type="link"
                size="small"
                onClick={() => onOpen('abnormal')}
              >
                查看明细
              </Button>
            }
          />
        )}
        {actions.canReadCommission && (
          <ActionRow
            icon={<AuditOutlined aria-hidden="true" />}
            label="月度提成申请"
            status={
              actions.commissions > 0 ? (
                <Tag color="warning">{actions.commissions} 份待审</Tag>
              ) : (
                <span className="workbench-secondary">暂无待审</span>
              )
            }
            action={
              <Button
                type="link"
                size="small"
                onClick={() => history.push('/finance/commissions')}
              >
                {actions.canManageCommission ? '处理' : '查看'}
              </Button>
            }
          />
        )}
        {actions.corrections > 0 && <CorrectionApprovals actions={actions} />}
        {actions.operationsTotal === 0 && actions.approvalsTotal === 0 && (
          <p className="workbench-all-clear">
            <CheckCircleOutlined aria-hidden="true" />
            当前暂无待处理事项
          </p>
        )}
      </SectionCard>
    </section>
  );
}
