import type { ProFormInstance } from '@ant-design/pro-components';
import {
  ProFormDateRangePicker,
  ProFormDigit,
  ProFormSwitch,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import dayjs from 'dayjs';
import React from 'react';
import {
  GuardedModalForm,
  HintTip,
  MODAL_SIZE,
  ProFormSearchableSelect,
} from '@/components/ui';
import type { RuleValues } from '../types';
import type { EmployeeOption } from './commissionRuleShared';

type CommissionRuleFormModalProps = {
  open: boolean;
  editingRule: API.FinanceCommissionRule | undefined;
  formRef: React.RefObject<ProFormInstance | undefined>;
  employeeOptions: EmployeeOption[];
  searchEmployees: (keyword?: string) => void;
  onEmployeeSelectionChange: (ids: string[]) => void;
  onCancel: () => void;
  onFinish: (values: RuleValues) => Promise<boolean>;
};

/** 提成方案新建 / 编辑表单弹窗 */
export default function CommissionRuleFormModal({
  open,
  editingRule,
  formRef,
  employeeOptions,
  searchEmployees,
  onEmployeeSelectionChange,
  onCancel,
  onFinish,
}: CommissionRuleFormModalProps) {
  const editingReached =
    Boolean(editingRule?.enabled) &&
    Boolean(editingRule?.effectiveFrom) &&
    (editingRule?.effectiveFrom ?? '') <= dayjs().format('YYYY-MM-DD');

  return (
    <GuardedModalForm<RuleValues>
      name="commissionRuleEditor"
      formRef={formRef}
      dateFormatter={false}
      key={editingRule?.id || 'new-rule'}
      title={
        <>
          {editingRule ? '编辑提成方案' : '新建提成方案'}
          {editingRule?.legacyReadonly ? (
            <HintTip
              tone="warning"
              title="迁移前历史旧规则为只读"
              content="该规则没有任何员工分配且已停用，不能编辑或重新启用；请复制为新方案并重新分配员工。"
            />
          ) : null}
        </>
      }
      open={open}
      width={MODAL_SIZE.MD}
      modalProps={{
        destroyOnHidden: true,
        onCancel,
      }}
      initialValues={{
        name: editingRule?.name,
        personnelRole: editingRule?.personnelRole,
        calculationBasis: editingRule?.calculationBasis || 'REALIZED_PROFIT',
        ratePercent: editingRule ? Number(editingRule.ratePercent) : undefined,
        effectiveRange:
          editingRule?.effectiveFrom || editingRule?.effectiveTo
            ? [
                editingRule.effectiveFrom
                  ? dayjs(editingRule.effectiveFrom)
                  : null,
                editingRule.effectiveTo ? dayjs(editingRule.effectiveTo) : null,
              ]
            : undefined,
        enabled: editingRule ? Boolean(editingRule.enabled) : true,
        note: editingRule?.note,
      }}
      onFinish={onFinish}
    >
      <ProFormText
        name="name"
        label="方案名称"
        disabled={Boolean(editingRule?.legacyReadonly)}
        rules={[{ required: true, message: '请输入方案名称' }]}
      />
      <ProFormSearchableSelect
        name="personnelRole"
        label="提成人员身份"
        disabled={Boolean(editingRule)}
        placeholder="请选择提成人员身份（业务员 / 操作员 / 客服）"
        rules={[{ required: true, message: '请选择人员身份' }]}
        options={[
          { value: 'SALES', label: '业务员' },
          { value: 'OPERATOR', label: '操作员' },
          { value: 'CUSTOMER_SERVICE', label: '客服' },
        ]}
        extra="人员身份表示适用员工按哪一种订单提成归属参与计算；方案生效后不可修改。"
      />
      <ProFormSearchableSelect
        name="calculationBasis"
        label="计提口径"
        disabled={Boolean(editingRule && editingReached)}
        rules={[{ required: true, message: '请选择计提口径' }]}
        options={[
          {
            value: 'REALIZED_PROFIT',
            label: '已实现毛利（不含税，推荐，按收入配比分摊成本）',
          },
          {
            value: 'REALIZED_REVENUE',
            label: '已实现收入（不含税，按来源单分摊收入全额）',
          },
        ]}
      />
      <ProFormDigit
        name="ratePercent"
        label="提成比例（%）"
        min={0.0001}
        max={100}
        fieldProps={{ precision: 4 }}
        disabled={Boolean(editingRule && editingReached)}
        rules={[{ required: true, message: '请输入提成比例' }]}
      />
      <ProFormDateRangePicker
        name="effectiveRange"
        label="生效区间"
        dependencies={['enabled']}
        rules={[
          ({ getFieldValue }) => ({
            validator: async (_, range) => {
              const start = range?.[0];
              const end = range?.[1];
              if (!editingRule && getFieldValue('enabled') && !start) {
                throw new Error('启用方案请选择生效起始日');
              }
              if (start && (!start.isValid() || (end && !end.isValid()))) {
                throw new Error('请选择有效的生效区间');
              }
              if (start && end?.isBefore(start, 'day')) {
                throw new Error('生效结束日不能早于起始日');
              }
              if (
                !editingRule &&
                getFieldValue('enabled') &&
                start?.isBefore(dayjs(), 'day')
              ) {
                throw new Error('新启用方案的起始日必须是当天或未来日期');
              }
            },
          }),
        ]}
        fieldProps={{
          allowEmpty: [true, true],
          disabled: [Boolean(editingRule && editingReached), false],
        }}
        extra={
          editingRule && editingReached
            ? '方案已生效：起始日不可修改，终止日只能选择当天或未来日期。'
            : '新启用方案的起始日必须是当天或未来日期，终止日可留空。'
        }
      />
      <ProFormSwitch
        name="enabled"
        label="启用"
        disabled={Boolean(editingRule && editingReached)}
      />
      <ProFormTextArea
        name="note"
        label="方案说明"
        fieldProps={{ maxLength: 500 }}
        disabled={Boolean(editingRule?.legacyReadonly)}
      />
      {!editingRule && (
        <ProFormSearchableSelect
          name="employeeIds"
          label="适用员工"
          extra="同一批员工共享方案的身份、口径、比例与有效期；个别员工比例不同请另建方案。启用方案必须至少分配一名员工。"
          fieldProps={{
            mode: 'multiple',
            onChange: (ids: string[]) => onEmployeeSelectionChange(ids),
            filterOption: false,
            onSearch: (value: string) => {
              searchEmployees(value);
            },
            onDropdownVisibleChange: (visible: boolean) => {
              if (visible) {
                searchEmployees();
              }
            },
          }}
          options={employeeOptions}
          placeholder="搜索当前组织员工"
        />
      )}
    </GuardedModalForm>
  );
}
