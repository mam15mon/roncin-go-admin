import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { App, ConfigProvider } from 'antd';
import { beforeEach, expect, it, vi } from 'vitest';
import ExchangeRateSyncModal, {
  exchangeRatePublishErrorMessage,
  loadLastMarkups,
  saveLastMarkups,
} from './ExchangeRateSyncModal';
import {
  exchangeRateBusinessDate,
  exchangeRateWeekRange,
} from './exchangeRateBusinessDate';

const state = vi.hoisted(() => ({
  fetch: vi.fn(),
  publish: vi.fn(),
  user: { id: 'user-1', currentOrganization: { id: 'company-1', kind: 2 } },
}));
vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({ initialState: { currentUser: state.user } }),
}));
vi.mock('@/services/roncin/exchangeRateService', () => ({
  exchangeRateServiceFetchExchangeRates: state.fetch,
  exchangeRateServiceSyncExchangeRates: state.publish,
}));

const preview = {
  baseCurrency: 'CNY',
  effectiveFrom: '2026-11-29T16:00:00Z',
  effectiveTo: '2026-12-06T15:59:59Z',
  source: '测试报价源',
  rows: [
    {
      fromCurrency: 'USD',
      arRate: '7.12345',
      apRate: '7.23456',
      rate: '7.17895',
    },
  ],
};
function renderModal() {
  const callbacks = { onClose: vi.fn(), onSuccess: vi.fn() };
  return {
    ...renderWithClient(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <App>
          <ExchangeRateSyncModal open baseCurrency="CNY" {...callbacks} />
        </App>
      </ConfigProvider>,
    ),
    ...callbacks,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  state.user = {
    id: 'user-1',
    currentOrganization: { id: 'company-1', kind: 2 },
  };
  state.fetch.mockResolvedValue({ success: true, data: preview });
  state.publish.mockResolvedValue({ success: true });
});

it('原始五位报价仅供比对，原始选项发布合法四位草稿并锁定预览周一', async () => {
  renderModal();
  fireEvent.click(screen.getByRole('button', { name: /抓取牌价/ }));
  await screen.findByDisplayValue('7.1235');
  await waitFor(() => {
    expect(screen.getByText('原价: 7.12345')).toBeVisible();
    expect(screen.getByText(/2026-11-30 ~ 2026-12-06/)).toBeVisible();
  });
  fireEvent.click(screen.getByRole('radio', { name: /原始抓取/ }));
  fireEvent.click(screen.getByRole('button', { name: /确认发布/ }));
  await waitFor(() =>
    expect(state.publish).toHaveBeenCalledWith(
      {
        target: 1,
        targetWeekStart: '2026-11-30',
        rows: [
          {
            fromCurrency: 'USD',
            arRate: '7.1235',
            apRate: '7.2346',
            rate: '7.179',
          },
        ],
      },
      { skipErrorHandler: true },
    ),
  );
});

it('三类手工修改在切换精度时原样保留，其余单元格按所选精度计算', async () => {
  renderModal();
  fireEvent.click(screen.getByRole('button', { name: /抓取牌价/ }));
  await screen.findByDisplayValue('7.1235');
  fireEvent.change(screen.getByPlaceholderText('现汇买入价'), {
    target: { value: '7.3456' },
  });
  fireEvent.click(screen.getByRole('radio', { name: /2 位/ }));
  expect(screen.getByPlaceholderText('现汇买入价')).toHaveValue('7.3456');
  expect(screen.getByPlaceholderText('现汇卖出价')).toHaveValue('7.23');
  fireEvent.change(screen.getByPlaceholderText('现汇卖出价'), {
    target: { value: '7.4567' },
  });
  fireEvent.change(screen.getByPlaceholderText('中行折算价'), {
    target: { value: '7.4' },
  });
  fireEvent.click(screen.getByRole('radio', { name: /原始抓取/ }));
  expect(screen.getByPlaceholderText('现汇买入价')).toHaveValue('7.3456');
  expect(screen.getByPlaceholderText('现汇卖出价')).toHaveValue('7.4567');
  expect(screen.getByPlaceholderText('中行折算价')).toHaveValue('7.4');
  await act(async () => {});
});

it('跨周拒绝提示重新抓取并保留输入，明确列出外源缺失币种', async () => {
  state.fetch.mockResolvedValue({
    success: true,
    data: { ...preview, missingCurrencies: ['HKD', 'EUR'] },
  });
  state.publish.mockRejectedValue(
    Object.assign(new Error('Request failed with status code 409'), {
      response: {
        status: 409,
        data: {
          reason: 'EXCHANGE_RATE_SYNC_WEEK_CHANGED',
          message: '发布目标周与当前周不一致',
        },
      },
    }),
  );
  const callbacks = renderModal();
  fireEvent.click(screen.getByRole('button', { name: /抓取牌价/ }));
  await screen.findByDisplayValue('7.1235');
  await waitFor(() =>
    expect(screen.getByText('外部来源缺少币种：HKD、EUR')).toBeVisible(),
  );
  fireEvent.change(screen.getByPlaceholderText('现汇买入价'), {
    target: { value: '7.3' },
  });
  fireEvent.click(screen.getByRole('button', { name: /确认发布/ }));
  await waitFor(() =>
    expect(
      screen.getByText('目标生效周已变化，请重新抓取牌价后发布'),
    ).toBeVisible(),
  );
  expect(screen.getByPlaceholderText('现汇买入价')).toHaveValue('7.3');
  expect(callbacks.onClose).not.toHaveBeenCalled();
  expect(callbacks.onSuccess).not.toHaveBeenCalled();
});

it('微调记忆按用户、公司、本位币隔离且不读取旧全局键', () => {
  const companyA = {
    userId: 'user-1',
    organizationId: 'company-1',
    baseCurrency: 'CNY',
  };
  const companyB = { ...companyA, organizationId: 'company-2' };
  localStorage.setItem(
    'roncin_exchange_rate_last_markups',
    JSON.stringify({ USD: { apOffset: 9 } }),
  );
  saveLastMarkups(companyA, { USD: { apOffset: 0.1234 } });
  expect(loadLastMarkups(companyA)).toEqual({ USD: { apOffset: 0.1234 } });
  for (const scope of [
    companyB,
    { ...companyA, userId: 'user-2' },
    { ...companyA, baseCurrency: 'USD' },
  ]) {
    expect(loadLastMarkups(scope).USD?.apOffset).not.toBe(0.1234);
    expect(loadLastMarkups(scope).USD?.apOffset).not.toBe(9);
  }
  saveLastMarkups(companyB, { USD: { apOffset: 0.5678 } });
  expect(loadLastMarkups(companyA)).toEqual({ USD: { apOffset: 0.1234 } });
  expect(loadLastMarkups(companyB)).toEqual({ USD: { apOffset: 0.5678 } });
  expect(loadLastMarkups({ baseCurrency: 'CNY' })).toEqual({});
});

it('周日期以固定上海自然日解析，兼容日期字段与空值', () => {
  expect(exchangeRateBusinessDate(preview.effectiveFrom)).toBe('2026-11-30');
  expect(exchangeRateBusinessDate(preview.effectiveTo)).toBe('2026-12-06');
  expect(exchangeRateBusinessDate('2026-11-30')).toBe('2026-11-30');
  expect(exchangeRateBusinessDate('invalid')).toBe('');
  expect(exchangeRateBusinessDate()).toBe('');
  expect(
    exchangeRateWeekRange(preview.effectiveFrom, preview.effectiveTo),
  ).toBe('2026-11-30 ~ 2026-12-06');
  expect(exchangeRateWeekRange(undefined, preview.effectiveTo)).toBe('');
});

it('显式非法基准汇率保留原值并提示字段，不发送发布请求', async () => {
  renderModal();
  fireEvent.click(screen.getByRole('button', { name: /抓取牌价/ }));
  await screen.findByPlaceholderText('中行折算价');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /确认发布/ })).toBeEnabled(),
  );
  for (const value of ['0', '-1', '7.12345']) {
    const rate = screen.getByPlaceholderText('中行折算价');
    fireEvent.change(rate, { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: /确认发布/ }));
    await waitFor(() =>
      expect(
        screen.getAllByText('USD 基准汇率必须大于 0，最多 10 位整数、4 位小数')
          .length,
      ).toBeGreaterThan(0),
    );
    expect(rate).toHaveValue(value);
    expect(state.publish).not.toHaveBeenCalled();
  }
  await act(async () => {});
});

it('非公司工作区禁用抓取与发布，不读取业务接口', async () => {
  state.user = {
    id: 'user-1',
    currentOrganization: { id: 'system-1', kind: 1 },
  };
  renderModal();
  expect(screen.getByRole('button', { name: /抓取牌价/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /确认发布/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /抓取牌价/ }));
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.publish).not.toHaveBeenCalled();
  await act(async () => {});
});

it('发布错误从 HTTP 响应与已归一业务数据提取实际文案', () => {
  expect(
    exchangeRatePublishErrorMessage({
      message: 'Request failed with status code 400',
      response: { data: { message: '第 2 行基准汇率必须大于 0' } },
    }),
  ).toBe('第 2 行基准汇率必须大于 0');
  expect(
    exchangeRatePublishErrorMessage({
      data: {
        reason: 'EXCHANGE_RATE_SYNC_WEEK_CHANGED',
        message: '当前周变化',
      },
    }),
  ).toBe('目标生效周已变化，请重新抓取牌价后发布');
  expect(exchangeRatePublishErrorMessage(new Error('网络不可达'))).toBe(
    '网络不可达',
  );
  expect(exchangeRatePublishErrorMessage(undefined)).toBe('周汇率发布失败');
});
