import { ProForm } from '@ant-design/pro-components';
import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { ConfigProvider, Form } from 'antd';
import { describe, expect, it, vi } from 'vitest';
import { PartnerRoleType } from '@/enums.generated';
import BasicInfoSection from './BasicInfoSection';

vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListAdministrativeRegions: vi
    .fn()
    .mockResolvedValue({ success: true }),
}));

const baseProps = {
  collapsed: false,
  onCollapseChange: vi.fn(),
  roleLabel: '客户',
  userSelectOptions: [{ label: '张三', value: 'user-a' }],
  aliases: [],
  onTianyanchaVerify: vi.fn(),
};

const COMMISSION_STAFF_LABELS = ['操作人员', '业务人员', '客服人员'] as const;

async function pickSelectOption(combobox: Element, name: string) {
  fireEvent.mouseDown(combobox);
  fireEvent.click(await screen.findByRole('option', { name }));
  await waitFor(() =>
    expect(combobox).toHaveAttribute('aria-expanded', 'false'),
  );
}

function Host({
  roleType,
  roleTypes,
  onFinish,
}: {
  roleType: number;
  roleTypes?: number[];
  onFinish: (values: unknown) => void;
}) {
  return (
    <ConfigProvider theme={{ token: { motion: false } }} virtual={false}>
      <ProForm
        layout="horizontal"
        submitter={false}
        onFinish={onFinish}
        initialValues={{
          legalName: '测试客户有限公司',
          roleTypes,
        }}
      >
        <Form.Item name="roleTypes" noStyle />
        <BasicInfoSection {...baseProps} roleType={roleType} />
        <button type="submit">提交</button>
      </ProForm>
    </ConfigProvider>
  );
}

function expectCommissionStaffRequired(required: boolean) {
  for (const label of COMMISSION_STAFF_LABELS) {
    const labelElement = screen.getByText(label).closest('label');
    expect(labelElement).not.toBeNull();
    if (required) {
      expect(labelElement).toHaveClass('ant-form-item-required');
    } else {
      expect(labelElement).not.toHaveClass('ant-form-item-required');
    }
  }
}

describe('BasicInfoSection 责任人员分配矩阵', () => {
  const customerRole = PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER;
  const supplierRole = PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER;
  const foreignAgentRole = PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT;

  it.each([
    ['客户视图', customerRole, undefined],
    ['供应商视图打开兼客户档案', supplierRole, [supplierRole, customerRole]],
    [
      '国外代理视图打开兼客户档案',
      foreignAgentRole,
      [foreignAgentRole, customerRole],
    ],
  ])('%s的三岗必填，同一人补全三岗后可提交', async (_, roleType, roleTypes) => {
    const onFinish = vi.fn();
    renderWithClient(
      <Host roleType={roleType} roleTypes={roleTypes} onFinish={onFinish} />,
    );

    expectCommissionStaffRequired(true);
    const submit = screen.getByRole('button', { name: '提交' });
    fireEvent.click(submit);
    for (const label of COMMISSION_STAFF_LABELS) {
      expect(await screen.findByText(`请选择${label}`)).toBeVisible();
    }
    expect(onFinish).not.toHaveBeenCalled();

    for (const label of COMMISSION_STAFF_LABELS) {
      await pickSelectOption(screen.getByLabelText(label), '张三');
    }
    fireEvent.click(submit);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish).toHaveBeenCalledWith(
      expect.objectContaining({
        assignOperatorUser: 'user-a',
        assignSalesUser: 'user-a',
        assignServiceUser: 'user-a',
      }),
    );
  });

  it.each([
    ['纯供应商', supplierRole],
    ['纯国外代理', foreignAgentRole],
  ])('%s档案的三岗选填，空岗可提交', async (_, roleType) => {
    const onFinish = vi.fn();
    renderWithClient(
      <Host roleType={roleType} roleTypes={[roleType]} onFinish={onFinish} />,
    );

    expectCommissionStaffRequired(false);

    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
  });
});
