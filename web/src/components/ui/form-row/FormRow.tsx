import { GridContext } from '@ant-design/pro-components';
import { createStyles } from 'antd-style';
import React from 'react';

/**
 * FormRow 表单行模板（纯白高密度企业级视觉规范）。
 *
 * 基于 CSS Grid 的多列模板，跨行共享列边界（row-2 中线 = row-4 第二列边界 = row-6 第三列边界）：
 * - row-2 对半：一行两等分（对应旧 24 栅格 12/12）；
 * - row-3 三分：一行三等分（对应旧 8/8/8）；
 * - row-4 四分：一行四等分（对应旧 6/6/6/6）；
 * - row-5 五分：一行五等分，1200px 以下降为三列；
 * - row-6 六分：一行六等分（对应 24 栅格 4/4/4/4/4/4，配合 FormCell 1格/2格/3格 弹性跨列）；
 *   1200px 以下降为三列，长字段跨 2 列仍保持相对宽度。
 * 子元素按顺序直接落入网格（字段组件自带 Form.Item，无需再包 Row/Col）；
 * 992px 以下自动降级为单列。
 */
const useStyles = createStyles(({ css }) => ({
  grid: css`
    display: grid;
    width: 100%;
    /* 行间距 12 / 列间距 16 */
    gap: 12px 16px;
    @media (max-width: 992px) {
      & > * {
        grid-column: auto !important;
      }
    }
  `,
  // row-2 对半
  row2: css`
    grid-template-columns: repeat(2, minmax(0, 1fr));
    @media (max-width: 992px) {
      grid-template-columns: minmax(0, 1fr);
    }
  `,
  // row-3 三分
  row3: css`
    grid-template-columns: repeat(3, minmax(0, 1fr));
    @media (max-width: 992px) {
      grid-template-columns: minmax(0, 1fr);
    }
  `,
  // row-4 四分
  row4: css`
    grid-template-columns: repeat(4, minmax(0, 1fr));
    @media (max-width: 992px) {
      grid-template-columns: minmax(0, 1fr);
    }
  `,
  // row-5 五分
  row5: css`
    grid-template-columns: repeat(5, minmax(0, 1fr));
    @media (max-width: 1200px) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    @media (max-width: 992px) {
      grid-template-columns: minmax(0, 1fr);
    }
  `,
  // row-6 六分
  row6: css`
    grid-template-columns: repeat(6, minmax(0, 1fr));
    @media (max-width: 1200px) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    @media (max-width: 992px) {
      grid-template-columns: minmax(0, 1fr);
    }
  `,
}));

export interface FormRowProps {
  /** 列数：2 对半 / 3 三分 / 4 四分 / 5 五分 / 6 六分，默认 4 */
  cols?: 2 | 3 | 4 | 5 | 6;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

const COLS_CLASS_MAP = {
  2: 'row2',
  3: 'row3',
  4: 'row4',
  5: 'row5',
  6: 'row6',
} as const;

// FormRow 内关闭 pro-form 的 grid 列包装：分列由网格自身负责，
// 字段直接作为网格项铺满列宽，避免字段被包上 Col 后继承外层
// Row 的 gutter 内边距造成 8px 错位。
const NON_GRID_CONTEXT = { grid: false };

export function FormRow({
  cols = 4,
  className,
  style,
  children,
}: FormRowProps) {
  const { styles, cx } = useStyles();
  return (
    <GridContext.Provider value={NON_GRID_CONTEXT}>
      <div
        className={cx(styles.grid, styles[COLS_CLASS_MAP[cols]], className)}
        style={style}
      >
        {children}
      </div>
    </GridContext.Provider>
  );
}

/**
 * FormRow 内的跨列单元：长内容字段（客户、船名、港口等）跨 2 列，
 * 短字段（编号、日期）占 1 列；`full` 独占整行。992px 以下随网格降为单列。
 */
export function FormCell({
  span = 1,
  children,
}: {
  span?: 1 | 2 | 3 | 'full';
  children?: React.ReactNode;
}) {
  return (
    <div
      style={{
        gridColumn: span === 'full' ? '1 / -1' : `span ${span}`,
        minWidth: 0,
      }}
    >
      {children}
    </div>
  );
}
