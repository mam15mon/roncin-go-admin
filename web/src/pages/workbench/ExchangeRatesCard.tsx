import { useQuery } from '@tanstack/react-query';
import { Button, Listy, Space, Typography } from 'antd';
import { useAccess } from '@/app/access';
import { SectionCard } from '@/components/ui';
import { history } from '@/router/history';
import { exchangeRateServiceListExchangeRateSettings } from '@/services/roncin/exchangeRateService';
import { ensureListResponse, unwrapList } from '@/utils/api';
import { trimDecimal } from '@/utils/format';

function currentRates(settings: API.ExchangeRateSetting[], now: number) {
  const ordered = settings
    .filter(
      (rate) =>
        rate.isActive === true &&
        rate.fromCurrency &&
        Date.parse(rate.effectiveFrom ?? '') <= now &&
        now <= Date.parse(rate.effectiveTo ?? ''),
    )
    .sort(
      (a, b) =>
        Date.parse(b.effectiveFrom ?? '') - Date.parse(a.effectiveFrom ?? '') ||
        (Date.parse(b.updatedAt ?? '') || 0) -
          (Date.parse(a.updatedAt ?? '') || 0),
    );
  const byCurrency = new Map<string, API.ExchangeRateSetting>();
  for (const rate of ordered) {
    if (rate.fromCurrency && !byCurrency.has(rate.fromCurrency)) {
      byCurrency.set(rate.fromCurrency, rate);
    }
  }
  return [...byCurrency.values()].sort((a, b) =>
    (a.fromCurrency ?? '').localeCompare(b.fromCurrency ?? ''),
  );
}

export default function ExchangeRatesCard({
  organizationId,
}: {
  organizationId?: string;
}) {
  const access = useAccess();
  const enabled =
    access.canOperateBusiness &&
    access.canReadExchangeRates &&
    Boolean(organizationId);
  const rates = useQuery({
    queryKey: ['workbench', organizationId, 'exchange-rates'],
    enabled,
    queryFn: async () =>
      unwrapList(
        ensureListResponse(
          await exchangeRateServiceListExchangeRateSettings({
            page: 1,
            pageSize: 50,
          }),
          '生效汇率加载失败',
        ),
      ),
    meta: { errorMessage: '生效汇率加载失败' },
  });
  if (!enabled) return null;
  const active = currentRates(rates.data ?? [], Date.now());
  return (
    <SectionCard
      title="本周生效汇率"
      extra={
        <Button
          size="small"
          onClick={() => history.push('/finance/exchange-rates')}
        >
          汇率管理
        </Button>
      }
    >
      {rates.isError ? (
        <Typography.Text type="danger">汇率加载失败</Typography.Text>
      ) : !rates.data ? (
        <Typography.Text type="secondary">正在加载汇率…</Typography.Text>
      ) : active.length === 0 ? (
        <Typography.Text type="secondary">本周尚未配置生效汇率</Typography.Text>
      ) : (
        <Listy
          rowKey={(rate) => rate.fromCurrency ?? ''}
          items={active}
          itemRender={(rate) => (
            <div className="workbench-row">
              <Typography.Text strong>
                {rate.fromCurrency} → {rate.toCurrency || '-'}
              </Typography.Text>
              <Space size={12} wrap>
                <Typography.Text>
                  应收 {trimDecimal(rate.arRate)}
                </Typography.Text>
                <Typography.Text>
                  应付 {trimDecimal(rate.apRate)}
                </Typography.Text>
              </Space>
            </div>
          )}
        />
      )}
    </SectionCard>
  );
}
