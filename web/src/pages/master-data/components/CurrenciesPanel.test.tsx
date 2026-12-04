import { renderWithApp } from '@root/tests/renderWithApp';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CurrenciesPanel from './CurrenciesPanel';

const { access, mockListCurrencies, mockSetCurrencyEnabled } = vi.hoisted(
  () => ({
    access: { isSystemWorkspace: false, canUpdateMasterDataCurrencies: true },
    mockListCurrencies: vi.fn(),
    mockSetCurrencyEnabled: vi.fn(),
  }),
);

vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListCurrencies: mockListCurrencies,
  masterDataServiceSetCurrencyEnabled: mockSetCurrencyEnabled,
}));

vi.mock('@/app/access', () => ({
  useAccess: () => access,
}));

describe('CurrenciesPanel Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    access.isSystemWorkspace = false;
  });

  afterEach(() => {
    cleanup();
  });

  it('公司工作台展示四张统计卡，保留本位币并禁止停用该行', async () => {
    mockListCurrencies.mockResolvedValue({
      data: [
        {
          id: '1',
          code: 'CNY',
          name: '人民币',
          symbol: '¥',
          minorUnit: 2,
          enabled: true,
          isBaseCurrency: true,
        },
        {
          id: '2',
          code: 'USD',
          name: '美元',
          symbol: '$',
          minorUnit: 2,
          enabled: true,
          isBaseCurrency: false,
        },
        {
          id: '3',
          code: 'AFN',
          name: '阿富汗尼',
          symbol: '؋',
          minorUnit: 2,
          enabled: false,
          isBaseCurrency: false,
        },
      ],
    });

    const { container } = renderWithApp(<CurrenciesPanel />, { motion: false });

    const baseCurrencyStat = screen
      .getByText('组织本位币')
      .closest('.roncin-stat-card');
    expect(baseCurrencyStat).toHaveTextContent('组织本位币-');

    await waitFor(() => {
      expect(mockListCurrencies).toHaveBeenCalledWith(
        { enabledOnly: false },
        expect.objectContaining({ skipErrorHandler: true }),
      );
    });

    expect(await screen.findByText('人民币')).toBeInTheDocument();
    expect(screen.getByText('美元')).toBeInTheDocument();
    expect(screen.getByText('阿富汗尼')).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: '货币名称' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('cell', { name: '2 位小数' })).toHaveLength(3);

    expect(container.querySelectorAll('.roncin-stat-card')).toHaveLength(4);
    const baseCurrencyRow = within(screen.getByRole('row', { name: /人民币/ }));
    expect(baseCurrencyRow.getByText('本位币 (锁定)')).toBeVisible();
    expect(baseCurrencyRow.getByText('锁定启用')).toBeVisible();
    expect(
      baseCurrencyRow.queryByRole('button', { name: /停\s*用/ }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: /美元/ })).getByRole('button', {
        name: /停\s*用/,
      }),
    ).toBeEnabled();
    expect(baseCurrencyStat).toHaveTextContent('组织本位币CNY');

    const notice = '分公司按需启用业务结算币种，本位币默认锁定启用。';
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByRole('img', { name: '维护范围说明' }));
    const tooltip = await screen.findByRole('tooltip');
    await waitFor(() =>
      expect(within(tooltip).getByText(notice)).toBeVisible(),
    );
  });

  it('系统工作台展示三张全局统计卡，启用和停用分别写入全局币种', async () => {
    access.isSystemWorkspace = true;
    let currencies: API.Currency[] = [
      {
        id: '1',
        code: 'CNY',
        name: '人民币',
        enabled: true,
        isBaseCurrency: false,
      },
      { id: '2', code: 'USD', name: '美元' },
    ];
    mockListCurrencies.mockImplementation(async () => ({ data: currencies }));
    mockSetCurrencyEnabled.mockImplementation(
      async (
        _params: API.MasterDataServiceSetCurrencyEnabledParams,
        body: API.SetCurrencyEnabledRequest,
      ) => {
        currencies = currencies.map((currency) =>
          currency.code === body.code
            ? { ...currency, enabled: body.enabled }
            : currency,
        );
        return {
          success: true,
          data: currencies.find(({ code }) => code === body.code),
        };
      },
    );

    const { container } = renderWithApp(<CurrenciesPanel />, { motion: false });
    await screen.findByText('人民币');
    const notice =
      '统一维护国际标准化组织 ISO 4217 全球货币主库，控制各分公司可选用的基础币种范围。';
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    const noticeIcon = screen.getByRole('img', { name: '维护范围说明' });
    fireEvent.mouseEnter(noticeIcon);
    const tooltip = await screen.findByRole('tooltip');
    await waitFor(() =>
      expect(within(tooltip).getByText(notice)).toBeVisible(),
    );
    fireEvent.mouseLeave(noticeIcon);
    const stats = container.querySelectorAll('.roncin-stat-card');
    expect(stats).toHaveLength(3);
    expect(stats[0]).toHaveTextContent('标准货币主库2');
    expect(stats[1]).toHaveTextContent('全局已启用1');
    expect(stats[2]).toHaveTextContent('全局未启用1');
    expect(screen.queryByText('组织本位币')).not.toBeInTheDocument();
    expect(screen.queryByText('本位币 (锁定)')).not.toBeInTheDocument();
    expect(screen.queryByText('锁定启用')).not.toBeInTheDocument();

    const yuan = within(screen.getByRole('row', { name: /人民币/ }));
    const dollars = within(screen.getByRole('row', { name: /美元/ }));
    expect(yuan.getByText('启用')).toBeVisible();
    expect(dollars.getByText('已停用')).toBeVisible();
    const disableYuan = yuan.getByRole('button', { name: /停\s*用/ });
    const enableDollars = dollars.getByRole('button', { name: /启\s*用/ });

    expect(disableYuan).toBeEnabled();
    fireEvent.click(disableYuan);
    fireEvent.click(await screen.findByRole('button', { name: /确\s*定/ }));
    expect(await yuan.findByText('已停用')).toBeVisible();
    await waitFor(() =>
      expect(disableYuan).not.toHaveClass('ant-popover-open'),
    );
    expect(mockSetCurrencyEnabled).toHaveBeenNthCalledWith(
      1,
      { code: 'CNY' },
      { code: 'CNY', enabled: false },
      { skipErrorHandler: true },
    );

    expect(enableDollars).toBeEnabled();
    fireEvent.click(enableDollars);
    fireEvent.click(await screen.findByRole('button', { name: /确\s*定/ }));
    expect(await dollars.findByRole('cell', { name: /^启用$/ })).toBeVisible();
    await waitFor(() =>
      expect(enableDollars).not.toHaveClass('ant-popover-open'),
    );
    expect(mockSetCurrencyEnabled).toHaveBeenNthCalledWith(
      2,
      { code: 'USD' },
      { code: 'USD', enabled: true },
      { skipErrorHandler: true },
    );
  });
});
