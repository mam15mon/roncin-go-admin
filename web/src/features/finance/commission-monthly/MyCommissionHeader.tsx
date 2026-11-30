import { DollarOutlined } from '@ant-design/icons';
import { Badge, Button } from 'antd';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { BusinessModal } from '@/components/ui';
import { latestRejectedParams, MyCommissionPanel } from './MyCommissionPanel';
import {
  useMyCommissionAccess,
  useMyCommissionApplications,
} from './useMyCommission';

export function MyCommissionHeader({ slot }: { slot: HTMLElement | null }) {
  const [open, setOpen] = useState(false);
  const enabled = useMyCommissionAccess();
  const rejected = useMyCommissionApplications(latestRejectedParams, enabled);
  if (!enabled) return null;
  const hasRejected = Boolean(rejected.data?.total);
  const label = hasRejected ? '我的提成，有已驳回申请' : '我的提成';
  return (
    <>
      {slot &&
        createPortal(
          <Badge dot={hasRejected}>
            <Button
              type="text"
              size="small"
              className="roncin-header-menu-btn"
              icon={<DollarOutlined />}
              onClick={() => setOpen(true)}
              aria-label={label}
            >
              我的提成
            </Button>
          </Badge>,
          slot,
        )}
      {open && (
        <BusinessModal
          open
          title="我的提成"
          size="XL"
          onClose={() => setOpen(false)}
        >
          <MyCommissionPanel showLines />
        </BusinessModal>
      )}
    </>
  );
}
