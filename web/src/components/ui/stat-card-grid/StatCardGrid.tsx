import type { CSSProperties, ReactNode } from 'react';
import './StatCardGrid.css';

export interface StatCardItem {
  key: string;
  title: ReactNode;
  value: number | string;
  precision?: number;
  prefix?: ReactNode;
  suffix?: ReactNode;
  valueColor?: string;
}

export interface StatCardGridProps {
  items: StatCardItem[];
  /** 数据尚未取得时统一显示「-」，不伪造零值。 */
  pending?: boolean;
  style?: CSSProperties;
}

/** 单卡最小宽度：窄屏时按此换行。 */
const MIN_CARD_WIDTH = 180;
const GAP = 12;

/** 统计卡基准宽度：宽屏时恰好 count 张平分一行，不足最小宽度时换行。 */
export function statCardBasis(count: number) {
  return `max(${MIN_CARD_WIDTH}px, calc((100% - ${(count - 1) * GAP}px) / ${count}))`;
}

function formatStatCardValue(
  { value, precision }: StatCardItem,
  pending: boolean,
) {
  if (pending) return '-';
  if (typeof value === 'string') return value;

  const options =
    precision === undefined
      ? undefined
      : { minimumFractionDigits: precision, maximumFractionDigits: precision };
  return new Intl.NumberFormat('en-US', options).format(value);
}

/**
 * 全站统计卡：卡片按数量平分并铺满一行（不受 24 栅格整除限制）；
 * 窄屏按最小宽度换行，末行卡片拉伸铺满，任何宽度下行尾都不留空。
 */
export function StatCardGrid({
  items,
  pending = false,
  style,
}: StatCardGridProps) {
  if (!items.length) return null;
  const count = items.length;
  // 基准宽度：宽屏时恰好 count 张平分一行；不足最小宽度时换行，末行随 flex-grow 拉伸。
  const basis = statCardBasis(count);
  return (
    <div
      data-testid="stat-card-grid"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: GAP,
        width: '100%',
        marginBottom: 'var(--roncin-page-section-gap)',
        ...style,
      }}
    >
      {items.map((item) => (
        <div
          key={item.key}
          className="roncin-stat-card"
          style={{ flex: `1 1 ${basis}` }}
        >
          <div className="roncin-stat-card-title">{item.title}</div>
          <div
            className="roncin-stat-card-value-row"
            style={{ color: item.valueColor || undefined }}
          >
            {item.prefix != null && (
              <span className="roncin-stat-card-prefix">{item.prefix}</span>
            )}
            <span className="roncin-stat-card-value">
              {formatStatCardValue(item, pending)}
            </span>
            {item.suffix != null && (
              <span className="roncin-stat-card-suffix">{item.suffix}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
