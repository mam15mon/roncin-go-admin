import { InfoCircleOutlined } from '@ant-design/icons';
import { Button, type ButtonProps, Tooltip } from 'antd';
import type { ReactNode } from 'react';

export type HintTipProps = {
  /** 悬停说明首行（可选，加粗）。 */
  title?: ReactNode;
  /** 悬停说明正文。 */
  content?: ReactNode;
  /** 图标可访问名称，默认取标题文本或「说明」。 */
  label?: string;
  /** 阻断原因用警示色，说明文字用次要色。 */
  tone?: 'info' | 'warning';
};

/**
 * 不占版面的 ⓘ 说明：口径、规则、不可操作原因等放在悬停浮层里，
 * 不以大块提示条铺在界面上。放在分节标题、弹窗标题或字段标签旁。
 */
export function HintTip({
  title,
  content,
  label,
  tone = 'info',
}: HintTipProps) {
  const overlay =
    title && content ? (
      <div style={{ maxWidth: 360 }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>{title}</div>
        <div>{content}</div>
      </div>
    ) : (
      <div style={{ maxWidth: 360 }}>{title ?? content}</div>
    );
  return (
    <Tooltip title={overlay}>
      <InfoCircleOutlined
        role="img"
        aria-label={label ?? (typeof title === 'string' ? title : '说明')}
        tabIndex={0}
        style={{
          color: tone === 'warning' ? '#faad14' : 'rgba(0, 0, 0, 0.45)',
          cursor: 'help',
          marginInline: 4,
          fontSize: 14,
        }}
      />
    </Tooltip>
  );
}

export type ReasonButtonProps = ButtonProps & {
  /** 不可操作原因；有值时按钮置灰并在悬停时说明，不隐藏入口。 */
  disabledReason?: ReactNode;
};

/** 带不可用原因的按钮：撤销/删除/增删等操作受阻时置灰，悬停说明需先处理什么。 */
export function ReasonButton({
  disabledReason,
  disabled,
  ...props
}: ReasonButtonProps) {
  if (!disabledReason) return <Button disabled={disabled} {...props} />;
  return (
    <Tooltip title={<div style={{ maxWidth: 360 }}>{disabledReason}</div>}>
      {/* 禁用按钮不触发鼠标事件，外包一层承接悬停。 */}
      <span style={{ display: 'inline-block', cursor: 'not-allowed' }}>
        <Button
          {...props}
          disabled
          style={{ ...props.style, pointerEvents: 'none' }}
        />
      </span>
    </Tooltip>
  );
}
