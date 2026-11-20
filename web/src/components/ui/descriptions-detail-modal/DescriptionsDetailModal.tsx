import { Descriptions, type DescriptionsProps } from 'antd';
import {
  Children,
  type ComponentProps,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { BusinessModal } from '../business-modal';
import type { ModalSizeKey } from '../dialog-sizes';

type DItemProps = ComponentProps<typeof Descriptions.Item>;

function detailContent(children: ReactNode) {
  return children === null || children === undefined || children === ''
    ? '-'
    : children;
}

function resolveDescriptionItems(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    if (child.type === Fragment) {
      return resolveDescriptionItems(
        (child as ReactElement<{ children?: ReactNode }>).props.children,
      );
    }
    if (child.type === DItem) {
      const { children: content, ...props } = (
        child as ReactElement<DItemProps>
      ).props;
      return (
        <Descriptions.Item {...props}>
          {detailContent(content)}
        </Descriptions.Item>
      );
    }
    return child;
  });
}

/** 详情字段空值统一显示短横线，保留 0 与 false。 */
export function DItem({ children, ...props }: DItemProps) {
  return (
    <Descriptions.Item {...props}>{detailContent(children)}</Descriptions.Item>
  );
}

export type DescriptionsDetailModalProps<T> = {
  open: boolean;
  detail?: T | null;
  loading?: boolean;
  title: ReactNode | ((detail?: T | null) => ReactNode);
  /** 统一宽度档位，默认 XL（字段多、明细宽的单据详情）。 */
  size?: ModalSizeKey;
  column?: DescriptionsProps['column'];
  descriptions: (detail: T) => ReactNode;
  children?: (detail: T) => ReactNode;
  onClose: () => void;
  /** 弹窗底部操作区；默认只有「关闭」。 */
  footer?: ReactNode | ((detail: T) => ReactNode);
  /** 字段表上方的标题行，可放与字段直接相关的操作（如编辑）。 */
  header?: ReactNode | ((detail: T) => ReactNode);
};

/** 只读详情弹窗外壳，字段与明细由调用方提供；内容超高时在弹窗内滚动。 */
export function DescriptionsDetailModal<T>({
  open,
  detail,
  loading = false,
  title,
  size = 'XL',
  column = 2,
  footer,
  header,
  descriptions,
  children,
  onClose,
}: DescriptionsDetailModalProps<T>) {
  return (
    <BusinessModal
      title={typeof title === 'function' ? title(detail) : title}
      open={open}
      size={size}
      loading={loading}
      footer={
        typeof footer === 'function' ? (detail ? footer(detail) : null) : footer
      }
      onClose={onClose}
    >
      {detail ? (
        <>
          {typeof header === 'function' ? header(detail) : header}
          <Descriptions bordered size="small" column={column}>
            {resolveDescriptionItems(descriptions(detail))}
          </Descriptions>
          {children?.(detail)}
        </>
      ) : null}
    </BusinessModal>
  );
}
