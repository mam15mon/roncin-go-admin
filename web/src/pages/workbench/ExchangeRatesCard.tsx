import { useQuery } from '@tanstack/react-query';
import { Button, Typography } from 'antd';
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
  const openRates = () => history.push('/finance/exchange-rates');
  return (
    <SectionCard
      title="本周生效汇率"
      extra={
        active.length > 0 &&
        !rates.isError && (
          <Button type="link" size="small" onClick={openRates}>
            去维护
          </Button>
        )
      }
    >
      {rates.isError ? (
        <Typography.Text type="danger">汇率加载失败</Typography.Text>
      ) : !rates.data ? (
        <p className="workbench-empty-line">正在加载汇率…</p>
      ) : active.length === 0 ? (
        <div className="workbench-action-row">
          <span className="workbench-secondary">本周尚未配置生效汇率</span>
          <Button size="small" type="link" onClick={openRates}>
            去维护
          </Button>
        </div>
      ) : (
        <table className="workbench-rates">
          <thead>
            <tr>
              <th scope="col">币种</th>
              <th scope="col">应收</th>
              <th scope="col">应付</th>
            </tr>
          </thead>
          <tbody>
            {active.map((rate) => (
              <tr key={rate.fromCurrency}>
                <th scope="row">
                  {rate.fromCurrency} → {rate.toCurrency || '-'}
                </th>
                <td>{trimDecimal(rate.arRate)}</td>
                <td>{trimDecimal(rate.apRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}
