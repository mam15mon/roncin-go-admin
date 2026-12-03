import { ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Descriptions, Input } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ResponsiveTable as Table } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { formatAmount } from '@/utils/format';
import type { useVerificationAllocations } from './useVerificationAllocations';
import type { VerificationAllocationDraft } from './verification-allocation';
import { SHORTFALL_ID } from './verification-draft';

export function VerificationAllocationTable({
  currency,
  note,
  onNoteChange,
  draft: {
    allocationAmount,
    allocations,
    autoAllocate,
    billById,
    cashflowById,
    selectedBillAmount,
    selectedCashAmount,
    setAllocations,
    validationMessage,
  },
  markDraftDirty,
}: {
  currency: string;
  note?: string;
  onNoteChange: (note: string) => void;
  draft: Pick<
    ReturnType<typeof useVerificationAllocations>,
    | 'allocationAmount'
    | 'allocations'
    | 'autoAllocate'
    | 'billById'
    | 'cashflowById'
    | 'selectedBillAmount'
    | 'selectedCashAmount'
    | 'setAllocations'
    | 'validationMessage'
  >;
  markDraftDirty: () => void;
}) {
  const allocationColumns: ColumnsType<VerificationAllocationDraft> = [
    {
      title: '资金流水',
      dataIndex: 'cashflowId',
      render: (id) =>
        id === SHORTFALL_ID
          ? '本次差额收付款'
          : cashflowById.get(id)?.flowNo || id,
    },
    {
      title: '账单',
      dataIndex: 'billId',
      render: (id) => billById.get(id)?.billNo || id,
    },
    {
      title: '本次核销金额',
      dataIndex: 'amount',
      width: 210,
      render: (value, _record, index) => (
        <Input
          aria-label={`第 ${index + 1} 行核销金额`}
          value={value}
          suffix={currency}
          onChange={(event) => {
            markDraftDirty();
            setAllocations((current) =>
              current.map((item, itemIndex) =>
                itemIndex === index
                  ? { ...item, amount: event.target.value.trim() }
                  : item,
              ),
            );
          }}
        />
      ),
    },
  ];

  const allocationColumnSettings = useColumnSettings<
    ColumnsType<VerificationAllocationDraft>[number]
  >({
    tableKey: 'finance:verification-allocations',
    columns: allocationColumns,
  });

  return (
    <Card
      size="small"
      title="核销分配"
      style={{ marginTop: 12 }}
      extra={
        <Button icon={<ReloadOutlined />} onClick={autoAllocate}>
          按余额自动分配
        </Button>
      }
    >
      <Descriptions
        size="small"
        column={3}
        items={[
          {
            key: 'cash',
            label: '已选资金余额',
            children: `${formatAmount(selectedCashAmount.toFixed(2))} ${currency}`,
          },
          {
            key: 'allocation',
            label: '本次分配',
            children: `${formatAmount(allocationAmount.toFixed(2))} ${currency}`,
          },
          {
            key: 'bill',
            label: '已选账单余额',
            children: `${formatAmount(selectedBillAmount.toFixed(2))} ${currency}`,
          },
        ]}
      />
      {validationMessage && allocations.length > 0 ? (
        <Alert
          type="error"
          showIcon
          title={validationMessage}
          style={{ marginBottom: 12 }}
        />
      ) : null}
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          marginBottom: 8,
        }}
      >
        {allocationColumnSettings.entry}
      </div>
      <Table
        size="small"
        rowKey={(item) => `${item.cashflowId}:${item.billId}`}
        columns={allocationColumnSettings.columns}
        dataSource={allocations}
        pagination={false}
        locale={{ emptyText: '选择资金和账单后，点击“按余额自动分配”' }}
      />
      <Input.TextArea
        aria-label="核销备注"
        value={note}
        maxLength={500}
        placeholder="核销备注（选填）"
        style={{ marginTop: 12 }}
        onChange={(event) => {
          markDraftDirty();
          onNoteChange(event.target.value);
        }}
      />
    </Card>
  );
}
