import type { FormItemProps } from 'antd';
import { Button, Form, Input, Tag } from 'antd';
import type { NamePath } from 'antd/es/form/interface';
import React, { useEffect, useState } from 'react';

export type CollapsibleNotesRevealField = {
  name: (string | number)[];
};

export type CollapsibleNotesFieldProps = {
  /** 表单字段名；在 Form.List 内可传相对路径。 */
  name: NamePath;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  /** 字数上限；提供时显示计数，未提供时沿用字段原有不限长度的约定。 */
  maxLength?: number;
  rules?: FormItemProps['rules'];
  /** 用作卡内小节标题时使用次级标题色。 */
  sectionHeading?: boolean;
  /** 测试定位前缀，最终 testid 为 `${testIdPrefix}-${字段路径以「.」拼接}`。 */
  testIdPrefix?: string;
  /**
   * 隐藏区域报错定位链路：提交校验失败、滚动定位前通知命中的字段展开。
   * 传入的 fields.name 为完整字段路径，命中 revealName（默认等于 name）时展开。
   */
  subscribeReveal?: (
    reveal: (fields: CollapsibleNotesRevealField[]) => void,
  ) => () => void;
  /** 报错定位使用的完整字段路径；name 为 Form.List 相对路径时必须提供。 */
  revealName?: (string | number)[];
};

type NotesControlProps = Omit<
  CollapsibleNotesFieldProps,
  'name' | 'rules' | 'testIdPrefix' | 'revealName'
> & {
  revealKey: string;
  value?: string;
  onChange?: (value: string) => void;
  id?: string;
};

function namePathOf(name: NamePath): (string | number)[] {
  return Array.isArray(name) ? [...name] : [name as string | number];
}

/**
 * 备注折叠输入：空内容初始收起、有内容初始展开，展开后直接编辑。
 *
 * - 折叠只隐藏输入框（display:none），字段与校验规则常驻 Form store，值不丢失；
 *   收起有内容时展示「有备注」标记与首行摘要。
 * - 用户手动收起或展开后，后续回填数据不再覆盖该选择；字段校验出错时自动展开。
 */
function NotesControl({
  label,
  placeholder,
  disabled,
  maxLength,
  sectionHeading = false,
  subscribeReveal,
  revealKey,
  value,
  onChange,
  id,
}: NotesControlProps) {
  const { status } = Form.Item.useStatus();
  const hasContent = Boolean(typeof value === 'string' && value.trim());
  // null 表示用户尚未手动干预，展开态跟随是否有内容。
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
  const expanded = manualExpanded ?? hasContent;

  useEffect(() => {
    if (status === 'error') setManualExpanded(true);
  }, [status]);

  useEffect(
    () =>
      subscribeReveal?.((fields) => {
        if (fields.some((field) => field.name.join('.') === revealKey)) {
          setManualExpanded(true);
        }
      }),
    [subscribeReveal, revealKey],
  );

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          minHeight: 24,
          marginBottom: 4,
        }}
      >
        <span
          style={{
            fontSize: 13,
            fontWeight: 500,
            color: sectionHeading ? '#475569' : 'rgba(0, 0, 0, 0.88)',
          }}
        >
          {label}
        </span>
        {hasContent && !expanded ? <Tag color="blue">有备注</Tag> : null}
        <Button
          type="link"
          size="small"
          disabled={disabled}
          onClick={() => setManualExpanded(!expanded)}
          style={{ padding: 0, height: 'auto', fontSize: 12 }}
        >
          {expanded ? '收起' : '展开'}
        </Button>
      </div>
      {expanded ? null : (
        // 收起态显示与输入框等高的预览条：空值提示可添加，有内容显示首行摘要；
        // 点击即展开编辑。真实开关仍是上方「展开」按钮，预览条不重复进入读屏。
        <div
          aria-hidden="true"
          onClick={disabled ? undefined : () => setManualExpanded(true)}
          style={{
            height: 32,
            padding: '0 11px',
            display: 'flex',
            alignItems: 'center',
            border: `1px dashed ${hasContent ? '#c3cbd6' : '#d5dce5'}`,
            borderRadius: 6,
            background: disabled ? '#f5f7fa' : '#ffffff',
            color: hasContent ? '#334155' : '#5b6b82',
            fontSize: 13,
            cursor: disabled ? 'not-allowed' : 'text',
            overflow: 'hidden',
            whiteSpace: 'nowrap',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {hasContent
              ? value?.trim().split('\n')[0]
              : disabled
                ? '暂无备注'
                : `点击添加${label}`}
          </span>
        </div>
      )}
      <div style={expanded ? undefined : { display: 'none' }}>
        <Input.TextArea
          id={id}
          aria-label={label}
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          maxLength={maxLength}
          showCount={maxLength !== undefined}
          autoSize={{ minRows: 4, maxRows: 6 }}
        />
      </div>
    </>
  );
}

/**
 * 全站统一的备注字段：标题行带展开/收起，空备注收起为一行虚线预览条。
 * 只用于可选的补充说明；必填的正文内容仍用常规输入框。
 */
export function CollapsibleNotesField({
  name,
  rules,
  testIdPrefix = 'notes',
  revealName,
  ...controlProps
}: CollapsibleNotesFieldProps) {
  const nameKey = namePathOf(name).join('.');
  const revealKey = (revealName ?? namePathOf(name)).join('.');
  return (
    <div data-testid={`${testIdPrefix}-${nameKey}`} style={{ width: '100%' }}>
      <Form.Item name={name} rules={rules}>
        <NotesControl {...controlProps} revealKey={revealKey} />
      </Form.Item>
    </div>
  );
}
