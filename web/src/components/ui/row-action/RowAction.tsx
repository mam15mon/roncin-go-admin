import { Tooltip } from 'antd';
import React from 'react';

export type RowActionProps = {
  icon?: React.ReactNode;
  children: React.ReactNode;
  onClick?: () => void;
  /** 危险操作（删除、取消、作废、反转等）使用红色。 */
  danger?: boolean;
  /** 不可操作的原因：提供时置灰不可点击，悬停展示原因；不隐藏入口。 */
  disabledReason?: string;
};

const dangerColor = '#ff4d4f';
const disabledStyle: React.CSSProperties = {
  color: 'rgba(0, 0, 0, 0.25)',
  cursor: 'not-allowed',
};

/**
 * 表格操作列的统一操作项：可用时为链接，不可用时置灰保留并悬停说明原因，
 * 让各台账「为什么不能操作」的交互保持一致。权限不足时由调用方直接不渲染。
 */
export function RowAction({
  icon,
  children,
  onClick,
  danger = false,
  disabledReason,
}: RowActionProps) {
  const content = (
    <>
      {icon ? <>{icon} </> : null}
      {children}
    </>
  );
  if (disabledReason) {
    return (
      <Tooltip title={disabledReason}>
        <span aria-disabled="true" style={disabledStyle}>
          {content}
        </span>
      </Tooltip>
    );
  }
  return (
    <a onClick={onClick} style={danger ? { color: dangerColor } : undefined}>
      {content}
    </a>
  );
}
