import { ReloadOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Result, Space, Spin, Tag } from 'antd';
import { useRef } from 'react';
import { useParams } from 'react-router';
import { OrderBusinessType } from '@/enums.generated';
import { history } from '@/router/history';
import CargoItemModal, {
  type CargoItemModalRef,
} from './components/dialogs/CargoItemModal';
import OrderPageHeader from './components/OrderPageHeader';
import SplitAllocationSection from './components/split/SplitAllocationSection';
import SplitAttachmentsAndNotesSection from './components/split/SplitAttachmentsAndNotesSection';
import SplitBaselineSection from './components/split/SplitBaselineSection';
import SplitConservationSection from './components/split/SplitConservationSection';
import SplitFeesSection from './components/split/SplitFeesSection';
import SplitResultsSection from './components/split/SplitResultsSection';
import { useSplitEditorState } from './split-editor-state';
import {
  SplitBaselineNotices,
  SplitCargoNotice,
  SplitSubmitBar,
} from './split-feedback';

export {
  buildSeaOrderSplitTargets,
  calculateFeeCurrencySummaries,
  type ResultConfig,
} from './splitUtils';

export default function SeaOrderSplitPage() {
  const { id } = useParams<{ id: string }>();
  return <SeaOrderSplitEditor key={`${id}:${history.location.search}`} />;
}

function SeaOrderSplitEditor() {
  const params = useParams<{ id: string }>();
  const orderId = params.id || '';
  const cargoItemModalRef = useRef<CargoItemModalRef>(null);
  const {
    access,
    message,
    canSplit,
    canReassign,
    canReadCargo,
    canCreateCargo,
    ensureSplitEditable,
    lockWritePolicy,
    refreshLockState,
    contextError,
    loadingContext,
    baselineNeedsRefresh,
    cargoChanged,
    splitContext,
    submitting,
    markDirty,
    handleRefresh,
    handleExecuteSplit,
    onCargoChanged,
    allocations,
    triggerPreview,
    previewData,
    previewError,
    previewing,
    canExecuteSplit,
  } = useSplitEditorState(orderId);
  const {
    plan: {
      results,
      containerAssignments,
      cargoAllocations,
      sharedAllocations,
      feeAssignments,
      attAssignments,
      note,
    },
    confirmationForm,
    carrierOptions,
    feeCurrencySummaries,
    setResults,
    setContainerAssignments,
    setCargoAllocations,
    setSharedAllocations,
    setFeeAssignments,
    setAttAssignments,
    setNote,
    setCarrierOptions,
    handleAddResult,
    handleRemoveResult,
  } = allocations;
  const canRecordCargo = canReadCargo && canCreateCargo;

  if (!canSplit) {
    return <Result status="403" title="请进入获授权的分公司工作台办理拆票" />;
  }

  return (
    <PageContainer
      title={false}
      breadcrumbRender={false}
      header={{ title: false, style: { padding: 0 } }}
      style={{ backgroundColor: '#f5f7fa' }}
    >
      <Spin spinning={loadingContext}>
        {/* 顶部 OrderPageHeader */}
        <OrderPageHeader
          page="split"
          orderKind="sea-export"
          navigationTitle="海运出口"
          orderId={orderId}
          orderNo={splitContext?.orderNo}
          subTitle="支持整单部分拆票、HBL/箱货零误差守恒切分、未建账费用整行归属及多票并行派生"
          tags={<Tag color="blue">海运出口 (HOUSE)</Tag>}
          extra={
            <Button icon={<ReloadOutlined />} onClick={handleRefresh}>
              刷新
            </Button>
          }
        />

        <div style={{ paddingBottom: 80 }}>
          <SplitBaselineNotices
            contextError={contextError}
            baselineNeedsRefresh={baselineNeedsRefresh}
            cargoChanged={cargoChanged}
            lockWritePolicy={lockWritePolicy}
            handleRefresh={handleRefresh}
            refreshLockState={refreshLockState}
          />
          <div
            aria-disabled={lockWritePolicy.disabled}
            style={
              lockWritePolicy.disabled
                ? { pointerEvents: 'none', opacity: 0.72 }
                : undefined
            }
          >
            <Space
              orientation="vertical"
              size="middle"
              style={{ width: '100%' }}
            >
              {previewError && (
                <Alert
                  type="error"
                  showIcon
                  title="拆票校验未通过"
                  description={previewError}
                />
              )}

              <SplitBaselineSection
                previewData={previewData}
                splitContext={splitContext}
              />

              {splitContext && (
                <SplitCargoNotice
                  hasCargo={Boolean(splitContext.cargoItems?.length)}
                  canRecordCargo={canRecordCargo}
                  locked={lockWritePolicy.disabled}
                  onRecordCargo={() => {
                    if (!canRecordCargo || !ensureSplitEditable()) return;
                    cargoItemModalRef.current?.open({
                      id: orderId,
                      orderNo: splitContext.orderNo,
                      businessType: OrderBusinessType.BUSINESS_TYPE_SE,
                    });
                  }}
                />
              )}

              <SplitResultsSection
                results={results}
                setResults={(value) => {
                  markDirty();
                  setResults(value);
                }}
                splitContext={splitContext}
                canReassign={canReassign}
                carrierOptions={carrierOptions}
                setCarrierOptions={setCarrierOptions}
                message={message}
                triggerPreview={triggerPreview}
                onAddResult={handleAddResult}
                onRemoveResult={handleRemoveResult}
              />

              <SplitAllocationSection
                splitContext={splitContext}
                results={results}
                containerAssignments={containerAssignments}
                setContainerAssignments={(value) => {
                  markDirty();
                  setContainerAssignments(value);
                }}
                cargoAllocations={cargoAllocations}
                setCargoAllocations={(value) => {
                  markDirty();
                  setCargoAllocations(value);
                }}
                sharedAllocations={sharedAllocations}
                setSharedAllocations={(value) => {
                  markDirty();
                  setSharedAllocations(value);
                }}
              />

              <SplitFeesSection
                splitContext={splitContext}
                results={results}
                feeAssignments={feeAssignments}
                setFeeAssignments={(value) => {
                  markDirty();
                  setFeeAssignments(value);
                }}
                feeCurrencySummaries={feeCurrencySummaries}
              />

              <SplitAttachmentsAndNotesSection
                splitContext={splitContext}
                results={results}
                attAssignments={attAssignments}
                setAttAssignments={(value) => {
                  markDirty();
                  setAttAssignments(value);
                }}
                note={note}
                setNote={(value) => {
                  markDirty();
                  setNote(value);
                }}
                orderId={orderId}
                confirmationForm={confirmationForm}
                onUserEdit={markDirty}
              />

              <SplitConservationSection
                previewData={previewData}
                previewing={previewing}
              />
            </Space>
          </div>
        </div>

        <SplitSubmitBar
          orderId={orderId}
          resultCount={results.length}
          previewData={previewData}
          submitting={submitting}
          canExecuteSplit={canExecuteSplit}
          handleExecuteSplit={handleExecuteSplit}
        />
      </Spin>
      <CargoItemModal
        key={orderId}
        ref={cargoItemModalRef}
        canCreate={!lockWritePolicy.disabled && canCreateCargo}
        canUpdate={
          !lockWritePolicy.disabled &&
          access.canOrder(
            OrderBusinessType.BUSINESS_TYPE_SE,
            'cargo_item.update',
          )
        }
        canRemove={
          !lockWritePolicy.disabled &&
          access.canOrder(
            OrderBusinessType.BUSINESS_TYPE_SE,
            'cargo_item.delete',
          )
        }
        onChanged={(order) => onCargoChanged(order.id)}
      />
    </PageContainer>
  );
}
