import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { Alert, Button } from 'antd';
import { useRef, useState } from 'react';
import { BusinessModal, ResponsiveProTable } from '@/components/ui';

export default function WorkbenchListModal<T extends object>({
  title,
  rowKey,
  columns,
  request,
  onClose,
}: {
  title: string;
  rowKey: keyof T & string;
  columns: ProColumns<T>[];
  request: (params: {
    page: number;
    pageSize: number;
  }) => Promise<{ data: T[]; total: number }>;
  onClose: () => void;
}) {
  const actionRef = useRef<ActionType>(undefined);
  const [failed, setFailed] = useState(false);
  return (
    <BusinessModal open title={title} size="XL" onClose={onClose}>
      <ResponsiveProTable<T>
        actionRef={actionRef}
        rowKey={rowKey}
        columns={columns}
        size="small"
        search={false}
        cardProps={false}
        options={false}
        request={async ({ current = 1, pageSize = 20 }) => {
          setFailed(false);
          return {
            ...(await request({ page: current, pageSize })),
            success: true,
          };
        }}
        onRequestError={() => setFailed(true)}
        tableRender={(_, table) =>
          failed ? (
            <Alert
              type="error"
              showIcon
              title={`${title}加载失败`}
              action={
                <Button
                  size="small"
                  onClick={() => actionRef.current?.reload()}
                >
                  重试
                </Button>
              }
            />
          ) : (
            table
          )
        }
        pagination={{
          defaultPageSize: 20,
          pageSizeOptions: [20, 50, 100, 200],
          showTotal: (total) => `共 ${total} 票`,
        }}
      />
    </BusinessModal>
  );
}
