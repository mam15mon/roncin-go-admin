import { Button, Modal, type ModalProps, Space } from 'antd';
import type { ReactNode } from 'react';
import { MODAL_SIZE, type ModalSizeKey } from '../dialog-sizes';

export type BusinessModalProps = {
  open: boolean;
  title: ReactNode;
  /** 统一宽度档位，默认 LG（业务详情）。 */
  size?: ModalSizeKey;
  loading?: boolean;
  /** 底部操作：默认只有「关闭」；传入的操作排在「关闭」右侧。 */
  footer?: ReactNode;
  /** 不显示底栏（内容自带提交区或纯预览）。 */
  hideFooter?: boolean;
  /** 关闭按钮文案，默认「关闭」。 */
  closeText?: string;
  /** 内容区不限高（如 PDF 预览自带滚动容器）。 */
  fullHeight?: boolean;
  onClose: () => void;
  afterOpenChange?: ModalProps['afterOpenChange'];
  zIndex?: number;
  children?: ReactNode;
};

/**
 * 全站业务弹窗外壳：统一宽度档位、关闭后销毁、蒙层点击不关闭，内容超高时在弹窗内
 * 滚动并预留滚动条位置，避免出现滚动条时布局跳动。业务界面不再使用抽屉。
 */
export function BusinessModal({
  open,
  title,
  size = 'LG',
  loading,
  footer,
  hideFooter = false,
  closeText = '关闭',
  fullHeight = false,
  onClose,
  afterOpenChange,
  zIndex,
  children,
}: BusinessModalProps) {
  return (
    <Modal
      title={title}
      open={open}
      width={MODAL_SIZE[size]}
      loading={loading}
      destroyOnHidden
      mask={{ closable: false }}
      centered={size === 'FULL'}
      zIndex={zIndex}
      afterOpenChange={afterOpenChange}
      styles={{
        body: fullHeight
          ? undefined
          : { maxHeight: '70vh', overflowY: 'auto', scrollbarGutter: 'stable' },
      }}
      footer={
        hideFooter ? null : (
          <Space>
            <Button onClick={onClose}>{closeText}</Button>
            {footer}
          </Space>
        )
      }
      onCancel={onClose}
    >
      {children}
    </Modal>
  );
}
