import {
  DeleteOutlined,
  FileDoneOutlined,
  PlusOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import { Alert, Button, Space, Tag } from 'antd';
import React from 'react';
import {
  ResponsiveEditableProTable as EditableProTable,
  SectionCard,
} from '@/components/ui';
import { PAYABLE, RECEIVABLE } from './feeConstants';
import { OrderFeeBatchToolbar } from './OrderFeeBatchToolbar';
import { OrderFeeBulkModals } from './OrderFeeBulkModals';
import { orderColumnsByPreference } from './orderFeeOptionalColumns';
import { buildOrderFeeColumns } from './orderFeeTableColumns';
import {
  feeFieldLabels,
  handleFeeRowTab,
  sideName,
} from './orderFeeTableHelpers';
import { resolveFeeEditingPermissions } from './orderFeeTablePermissions';
import type {
  OrderFeeTableTabsProps,
  ResolvedOrderFeeTableTabsProps,
} from './orderFeeTableTypes';
import { useOrderFeeBulkActions } from './useOrderFeeBulkActions';
import { useOrderFeeColumnSettings } from './useOrderFeeColumnSettings';
import { useOrderFeeDrafts } from './useOrderFeeDrafts';
import { useOrderFeeSave, useOrderFeeSideWrites } from './useOrderFeeSave';

export type { OrderFeeDraftActions } from './orderFeeTableTypes';

export default function OrderFeeTableTabs({
  canEditFeeTaxRate = false,
  canOverrideFeeExchangeRate = false,
  reloadToken = 0,
  feeRowsLocked: feeRowsLockedProp,
  ...props
}: OrderFeeTableTabsProps) {
  const options: ResolvedOrderFeeTableTabsProps = {
    ...props,
    canEditFeeTaxRate,
    canOverrideFeeExchangeRate,
    reloadToken,
    feeRowsLocked:
      feeRowsLockedProp === undefined
        ? props.feeWritesDisabled
        : feeRowsLockedProp,
  };
  const {
    orderId,
    receivableActionRef,
    payableActionRef,
    receivableSummary,
    payableSummary,
    selectedReceivableFeeIds,
    selectedPayableFeeIds,
    setSelectedReceivableFeeIds,
    setSelectedPayableFeeIds,
    canCreateFinanceBills,
    canCreateFees,
    canUpdateFees,
    feeRowsLocked,
    feeWritesDisabled,
    getTableColumns,
    settlementParties,
    onSavingChange,
  } = options;
  const permissions = resolveFeeEditingPermissions(options);
  const { canDeleteSavedFees, financeTermsOnly, rowWritesLocked } = permissions;
  const writes = useOrderFeeSideWrites(onSavingChange);
  const { saving } = writes;
  const drafts = useOrderFeeDrafts({ ...options, permissions });
  const {
    hasDraftRow,
    dirty,
    formRefOf,
    handleAddRow,
    loadSide,
    receivableEditable,
    payableEditable,
    refreshDirty,
    rowErrors,
    rowLabelOf,
    setPayableEditableKeys,
    setReceivableEditableKeys,
  } = drafts;
  const { feeColumnPref, columnToolbar } = useOrderFeeColumnSettings({
    ...options,
    columnEditing: drafts.hasDraft,
  });
  const handleSaveSide = useOrderFeeSave({
    ...options,
    drafts,
    permissions,
    writes,
  });
  const bulkActions = useOrderFeeBulkActions({
    ...options,
    canDeleteSavedFees,
    drafts,
    writes,
  });
  const { handleOpenBill, openBulkAction } = bulkActions;

  const renderRowErrors = (direction: number) => {
    const errors = rowErrors[sideName(direction)];
    if (errors.length === 0) return null;
    return (
      <Alert
        type="error"
        showIcon
        style={{ marginBottom: 8 }}
        title="本次保存失败，所有输入已保留"
        description={
          <div>
            {errors.map((item) => (
              <div key={`${item.clientRowId}:${item.field}`}>
                {rowLabelOf(direction, item.clientRowId)}
                {item.field && feeFieldLabels[item.field]
                  ? `（${feeFieldLabels[item.field]}）`
                  : ''}
                ：{item.message}
              </div>
            ))}
            {rowErrors.rateDetail ? <div>{rowErrors.rateDetail}</div> : null}
          </div>
        }
      />
    );
  };

  const renderFeeSection = (direction: number) => {
    const isReceivable = direction === RECEIVABLE;
    const side = sideName(direction);
    const summary = isReceivable ? receivableSummary : payableSummary;
    const selectedIds = isReceivable
      ? selectedReceivableFeeIds
      : selectedPayableFeeIds;
    const setSelectedIds = isReceivable
      ? setSelectedReceivableFeeIds
      : setSelectedPayableFeeIds;
    const actionRef = isReceivable ? receivableActionRef : payableActionRef;
    const editableKeys = isReceivable ? receivableEditable : payableEditable;
    const setKeys = isReceivable
      ? setReceivableEditableKeys
      : setPayableEditableKeys;
    const label = isReceivable ? '应收' : '应付';
    const allColumns = buildOrderFeeColumns(direction, {
      ...options,
      drafts,
      permissions,
    });
    const columns = getTableColumns
      ? allColumns
      : orderColumnsByPreference(allColumns, feeColumnPref);
    return (
      <SectionCard
        title={
          <Space size={8} align="center">
            <span>{`${label}费用`}</span>
            <Tag color="blue">{summary?.count ?? 0}</Tag>
          </Space>
        }
        extra={
          <Space size={8} wrap>
            {columnToolbar}
            {!financeTermsOnly && (
              <OrderFeeBatchToolbar
                selectedCount={selectedIds.length}
                disabled={
                  feeWritesDisabled ||
                  !canUpdateFees ||
                  saving[side] ||
                  selectedIds.length === 0
                }
                onEditSettlementParty={() =>
                  openBulkAction(direction, 'settlementParty')
                }
              />
            )}
            {!financeTermsOnly && (
              <Button
                danger
                icon={<DeleteOutlined aria-hidden />}
                disabled={
                  feeWritesDisabled ||
                  (!canDeleteSavedFees &&
                    selectedIds.some(
                      (id) => !hasDraftRow(direction, String(id)),
                    )) ||
                  selectedIds.length === 0 ||
                  saving[side]
                }
                onClick={() => openBulkAction(direction, 'remove')}
              >
                删除
              </Button>
            )}
            {canCreateFinanceBills && (
              <Button
                key="bill"
                icon={<FileDoneOutlined />}
                disabled={selectedIds.length === 0}
                onClick={() => handleOpenBill(direction)}
              >
                生成账单（{selectedIds.length}）
              </Button>
            )}
            {!financeTermsOnly && (
              <Button
                key="add"
                icon={<PlusOutlined />}
                disabled={feeRowsLocked || !canCreateFees || saving[side]}
                onClick={() => handleAddRow(direction)}
              >
                新增{label}费用
              </Button>
            )}
            <Button
              key="save"
              type="primary"
              icon={<SaveOutlined />}
              loading={saving[side]}
              disabled={rowWritesLocked || !dirty[side]}
              onClick={() => void handleSaveSide(direction)}
            >
              保存{label}费用
            </Button>
          </Space>
        }
      >
        {renderRowErrors(direction)}
        <EditableProTable<API.OrderFee>
          key={`${side}:${orderId}:${reloadToken}`}
          actionRef={actionRef}
          rowKey="id"
          search={false}
          params={{ orderId }}
          bordered
          size="small"
          cardProps={false}
          toolBarRender={false}
          pagination={false}
          scroll={{ x: 'max-content' }}
          recordCreatorProps={false}
          onRow={() => ({ onKeyDownCapture: handleFeeRowTab })}
          editable={{
            type: 'multiple',
            editableKeys,
            onChange: setKeys,
            formProps: {
              formRef: formRefOf(direction),
              disabled: saving[side],
              // EditableProTable.onValuesChange 内部防抖 64ms；用字段事件同步保护紧接着的组织切换。
              onFieldsChange: (fields) => {
                if (fields.some((field) => field.touched))
                  refreshDirty(direction);
              },
            },
            actionRender: () => [],
          }}
          rowSelection={{
            selectedRowKeys: selectedIds,
            onChange: setSelectedIds,
            getCheckboxProps: (record) => ({
              // 新增草稿也可勾选以从顶部移除；财务写入仍只接受真实费用版本。
              disabled:
                saving[side] ||
                !record.id ||
                (!hasDraftRow(direction, String(record.id)) && !record.version),
            }),
          }}
          tableAlertRender={false}
          request={() => loadSide(direction)}
          columns={columns}
        />
      </SectionCard>
    );
  };

  return (
    <>
      {renderFeeSection(RECEIVABLE)}
      {renderFeeSection(PAYABLE)}

      <OrderFeeBulkModals
        actions={bulkActions}
        orderId={orderId}
        feeWritesDisabled={feeWritesDisabled}
        settlementParties={settlementParties}
      />
    </>
  );
}
