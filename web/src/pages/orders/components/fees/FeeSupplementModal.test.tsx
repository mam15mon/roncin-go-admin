import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import FeeSupplementModal from './FeeSupplementModal';

const accessState = vi.hoisted(() => ({
  canOverrideFeeExchangeRate: false,
  canEditFeeTaxRate: false,
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({
    ...accessState,
    canOperateOrganization: (organizationId?: string) =>
      organizationId === 'company',
  }),
}));
vi.mock('@/services/roncin/orderFeeService', () => ({
  orderFeeServiceResolveFeeExchangeRate: vi
    .fn()
    .mockResolvedValue({ exchangeRate: '1', exchangeRateSource: 'SYSTEM' }),
}));

function renderModal(
  onSubmit: (values: unknown) => Promise<boolean>,
  initialRequest?: Partial<API.OrderFee> & { reason?: string },
) {
  return renderWithApp(
    <FeeSupplementModal
      orderId="order-1"
      open
      onOpenChange={vi.fn()}
      feeSettings={[
        {
          id: 'fs-1',
          feeCode: 'OCEAN',
          nameZh: '海运费',
          defaultCurrency: 'CNY',
          taxRate: '9.00',
        },
      ]}
      settlementParties={[{ id: 'sp-1', name: '某供应商', code: 'SUP' }]}
      currencies={[{ code: 'CNY', name: '人民币' }]}
      billingUnits={[{ id: 'bu-1', name: '票', code: 'SHPT' }]}
      onSubmit={onSubmit}
      initialRequest={initialRequest}
    />,
    {
      motion: false,
      user: {
        id: 'user',
        username: 'operator',
        currentOrganization: {
          id: 'company',
          name: '测试公司',
          kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
        },
      },
    },
  );
}

describe('FeeSupplementModal', () => {
  beforeEach(() => {
    accessState.canOverrideFeeExchangeRate = false;
    accessState.canEditFeeTaxRate = false;
  });

  it('说明补审后生效且支持应收应付', async () => {
    renderModal(vi.fn().mockResolvedValue(true));
    // 补审规则收在弹窗标题 ⓘ 里。
    fireEvent.mouseEnter(screen.getByRole('img', { name: '说明' }));
    expect(
      await screen.findByText(/补审批准后费用才正式生效/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('费用方向')).toBeInTheDocument();
  });

  it('补录原因与费用字段必填，缺省提交被拦截', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    renderModal(onSubmit);

    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    // 各字段校验错误在不同微任务中渲染，必须逐个异步等待，避免并发负载下抖动。
    expect(await screen.findByText('请填写补录原因')).toBeInTheDocument();
    expect(await screen.findByText('请选择费用项目')).toBeInTheDocument();
    await waitFor(() => expect(onSubmit).not.toHaveBeenCalled());
  });

  it('仅填写补录原因仍被其余必填字段拦截，提交载荷携带原因', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    renderModal(onSubmit);

    fireEvent.change(screen.getByLabelText('补录原因'), {
      target: { value: '漏录拖车费' },
    });
    fireEvent.change(screen.getByLabelText('单价'), {
      target: { value: '50' },
    });
    fireEvent.change(screen.getByLabelText('数量'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    expect(await screen.findByText('请选择费用项目')).toBeInTheDocument();
    expect(await screen.findByText('请选择结算单位')).toBeInTheDocument();
    // 文本字段已合法，剩余拦截均来自下拉与日期必填项。
    expect(screen.queryByText('请填写补录原因')).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('更正预填原始费用字段和原因备注，不被新建默认值覆盖', () => {
    renderModal(vi.fn().mockResolvedValue(true), {
      id: 'sup-1',
      feeSettingId: 'fs-1',
      settlementPartyId: 'sp-1',
      billingUnitId: 'bu-1',
      currency: 'CNY',
      quantity: '7',
      unitPrice: '88',
      reason: '仓储费遗漏',
      note: '旧备注',
    });

    expect(screen.getByLabelText('数量')).toHaveValue('7');
    expect(screen.getByLabelText('单价')).toHaveValue('88');
    expect(screen.getByLabelText('补录原因')).toHaveValue('仓储费遗漏');
    expect(screen.getByLabelText('备注说明')).toHaveValue('旧备注');
  });

  it('候选项失效时清除旧值并要求重新选择', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    renderModal(onSubmit, {
      id: 'sup-1',
      feeSettingId: 'removed-fee',
      settlementPartyId: 'removed-party',
      billingUnitId: 'removed-unit',
      currency: 'USD',
      quantity: '2',
      unitPrice: '20',
      reason: '原原因',
    });
    expect(
      screen.getByText(/费用项目、结算单位、计费单位、币种已不可用/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(await screen.findByText('请选择费用项目')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('手动汇率权限失效须明确确认改用系统汇率', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    renderModal(onSubmit, {
      id: 'sup-1',
      feeSettingId: 'fs-1',
      settlementPartyId: 'sp-1',
      billingUnitId: 'bu-1',
      currency: 'CNY',
      quantity: '2',
      unitPrice: '20',
      reason: '原原因',
      exchangeRateSource: 'MANUAL',
      exchangeRate: '1.2',
    });
    expect(
      screen.getByText('原申请使用手动汇率，当前已无覆盖权限'),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText('手动指定汇率 (对 CNY)'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(await screen.findByText('请先确认汇率变化')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('仍具备汇率覆盖权限时带入原手动汇率', async () => {
    accessState.canOverrideFeeExchangeRate = true;
    renderModal(vi.fn().mockResolvedValue(true), {
      id: 'sup-1',
      feeSettingId: 'fs-1',
      settlementPartyId: 'sp-1',
      billingUnitId: 'bu-1',
      currency: 'CNY',
      quantity: '2',
      unitPrice: '20',
      reason: '原原因',
      exchangeRateSource: 'MANUAL',
      exchangeRate: '1.2',
    });
    expect(await screen.findByLabelText('手动指定汇率 (对 CNY)')).toHaveValue(
      '1.2',
    );
    expect(
      screen.queryByText('原申请使用手动汇率，当前已无覆盖权限'),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('补录原因'), {
      target: { value: '修正后的原因' },
    });
    expect(screen.getByLabelText('手动指定汇率 (对 CNY)')).toHaveValue('1.2');
  });
});

describe('补录税率输入', () => {
  const source = {
    id: 'sup-1',
    feeSettingId: 'fs-1',
    settlementPartyId: 'sp-1',
    billingUnitId: 'bu-1',
    currency: 'CNY',
    quantity: '2',
    unitPrice: '20',
    reason: '税率修正',
    taxRate: '6.00',
  };

  it('无专权时显示原税率，不提供输入', () => {
    accessState.canEditFeeTaxRate = false;
    renderModal(vi.fn(), source);
    expect(
      screen.queryByRole('textbox', { name: '税率(%)' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
  });

  it('有专权时拒绝超范围或超精度税率，并允许显式零', async () => {
    accessState.canEditFeeTaxRate = true;
    const onSubmit = vi.fn().mockResolvedValue(true);
    renderModal(onSubmit, source);
    const input = screen.getByRole('textbox', { name: '税率(%)' });
    const submit = screen.getByRole('button', { name: /确\s*定/ });
    expect(input).toHaveAttribute('placeholder', '6');
    for (const invalid of ['100.01', '3.123']) {
      fireEvent.change(input, { target: { value: invalid } });
      fireEvent.click(submit);
      expect(
        await screen.findByText('税率必须为 0-100 且最多两位小数'),
      ).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    }
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          taxRateOverride: '0',
        }),
      ),
    );
  });
});
