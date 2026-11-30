/** 周汇率始终按上海业务日显示，不能随浏览器时区移动自然周。 */
export function exchangeRateBusinessDate(value?: string): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function exchangeRateWeekRange(from?: string, to?: string): string {
  const start = exchangeRateBusinessDate(from);
  const end = exchangeRateBusinessDate(to);
  return start && end ? `${start} ~ ${end}` : '';
}
