import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { PageContainer } from '@ant-design/pro-components';
import { useMutation } from '@tanstack/react-query';
import { App, Button, Popover, Result, Tag } from 'antd';
import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { OrderListTemplate } from '@/components/ui';
import type {
  OrderListAcceptedSnapshot,
  OrderListItem,
} from '@/components/ui/order-list-template/types';
import { TradeDirection } from '@/enums.generated';
import { FeeReviewSummary } from '@/features/orders/fee-review';
import { history } from '@/router/history';
import { downloadCsv, serializeCsv } from '@/utils/csv';
import AbnormalCasePanel, {
  type AbnormalCasePanelRef,
} from './abnormal-case-panel';
import { AIR_VISIBLE_CARGO_COLUMNS, airListColumns } from './air-list-columns';
import AttachmentModal, {
  type AttachmentModalRef,
} from './components/dialogs/AttachmentModal';
import CargoItemModal, {
  type CargoItemModalRef,
} from './components/dialogs/CargoItemModal';
import ContainerModal, {
  type ContainerModalRef,
} from './components/dialogs/ContainerModal';
import ShippingDocumentModal, {
  type ShippingDocumentModalRef,
} from './components/dialogs/ShippingDocumentModal';
import { OrderFeeReviewModal } from './components/fees/fee-review/OrderFeeReview';
import {
  getDocumentsActionLabel,
  openOrderDocuments,
} from './list-documents-action';
import {
  fetchOrderListExport,
  orderExportColumns,
  orderExportFileName,
} from './list-export';
import { queryOrderList } from './list-query';
import { useOrderListResources } from './list-resources';
import { getOrderKindDefinition } from './order-kinds/registry';
import ReleasePodPanel, { type ReleasePodPanelRef } from './release-pod-panel';
import {
  SEA_EXPORT_HIDDEN_COLUMNS,
  seaExportListColumns,
} from './sea-export-list-columns';
import { getOrderBusinessWritePolicy } from './use-order-lock-state';

export default function OrderListPage() {
  const location = useLocation();
  const definition = getOrderKindDefinition(location.pathname);

  const actionRef = useRef<ActionType | undefined>(undefined);
  const attachmentModalRef = useRef<AttachmentModalRef | null>(null);
  const containerModalRef = useRef<ContainerModalRef | null>(null);
  const cargoItemModalRef = useRef<CargoItemModalRef | null>(null);
  const shippingDocumentModalRef = useRef<ShippingDocumentModalRef | null>(
    null,
  );
  const releasePodPanelRef = useRef<ReleasePodPanelRef | null>(null);
  const abnormalCasePanelRef = useRef<AbnormalCasePanelRef | null>(null);

  const access = useAccess();
  const { message } = App.useApp();
  const { initialState } = useInitialState();
  const workspaceId = initialState?.currentUser?.currentOrganization?.id;
  const userId = initialState?.currentUser?.id;
  const canCreateOrder = Boolean(
    definition && access.canOrder(definition.businessType, 'create'),
  );
  const canReadContainers = Boolean(
    definition && access.canOrder(definition.businessType, 'container.read'),
  );
  const canReadAttachments = Boolean(
    definition && access.canOrder(definition.businessType, 'attachment.read'),
  );
  const [activeOrder, setActiveOrder] = useState<API.Order>();
  const canOperateActiveOrder = access.canOperateOrganization(
    activeOrder?.organizationId,
  );
  const [reviewOrderId, setReviewOrderId] = useState<string>();
  useEffect(() => {
    setReviewOrderId(undefined);
    setActiveOrder(undefined);
  }, [workspaceId]);
  const reviewColumns: ProColumns<OrderListItem>[] = [
    {
      title: '订单锁定',
      key: 'feeReview',
      width: 128,
      render: (_, row) => (
        <Popover
          trigger={['hover', 'focus']}
          content={
            <FeeReviewSummary
              compact
              summary={row.rawRecord?.feeReview?.summary}
            />
          }
        >
          <Button
            type="text"
            size="small"
            style={{
              height: 'auto',
              maxWidth: '100%',
              paddingInline: 0,
              flexWrap: 'wrap',
              justifyContent: 'flex-start',
              gap: 2,
              whiteSpace: 'normal',
            }}
            disabled={
              !access.canReadFinanceFees &&
              !access.canOrder(row.rawRecord?.businessType ?? '', 'lock') &&
              !access.canOrder(row.rawRecord?.businessType ?? '', 'fee.read')
            }
            onClick={() => setReviewOrderId(row.id)}
          >
            <Tag color={row.rawRecord?.lockedAt ? 'success' : undefined}>
              {row.rawRecord?.lockedAt ? '已锁定' : '未锁定'}
            </Tag>
            {row.rawRecord?.feeReview?.hasPendingSupplement && (
              <Tag color="warning">待审补录</Tag>
            )}
            {row.rawRecord?.feeReview?.hasPendingCorrection && (
              <Tag color="warning">待审更正</Tag>
            )}
          </Button>
        </Popover>
      ),
    },
  ];
  const {
    ports,
    airports,
    customerMap,
    containerSpecOptions,
    containerSpecMap,
    searchCustomers,
    searchLocations,
    searchOrderPorts,
    searchOrderCarriers,
    searchOrderPersonnel,
  } = useOrderListResources(
    definition &&
      userId &&
      workspaceId &&
      access.canOrder(definition.businessType, 'read')
      ? definition
      : undefined,
    access.canReadPartners,
  );
  const exportOrders = useMutation({
    mutationFn: async ({
      snapshot,
      isCurrent,
    }: {
      snapshot: OrderListAcceptedSnapshot;
      isCurrent: () => boolean;
    }) => {
      if (
        !definition ||
        !userId ||
        !workspaceId ||
        !access.canOrder(definition.businessType, 'read') ||
        !isCurrent()
      )
        return;
      const result = await fetchOrderListExport(
        snapshot,
        definition,
        { organizationId: workspaceId, ports, airports, customerMap },
        isCurrent,
      );
      if (!isCurrent()) return;
      const csv = serializeCsv(
        result.rows,
        orderExportColumns({
          containers: canReadContainers,
          attachments: canReadAttachments,
        }),
      );
      if (!csv) {
        message.info('当前筛选没有可导出的订单');
        return;
      }
      downloadCsv(
        csv,
        orderExportFileName(definition.title, result.generatedAt),
      );
    },
    onError: (error, { isCurrent }) => {
      if (isCurrent())
        message.error(error.message || '订单完整导出失败，请重试。');
    },
    meta: { silent: true },
  });

  if (!definition) {
    return (
      <PageContainer>
        <Result
          status="404"
          title="未知的业务类型"
          subTitle="当前路径未匹配到有效的订单业务类型配置"
        />
      </PageContainer>
    );
  }
  if (
    !workspaceId ||
    !userId ||
    !access.canOrder(definition.businessType, 'read')
  )
    return (
      <PageContainer>
        <Result status="403" title="当前公司尚未就绪或无权查看该类订单" />
      </PageContainer>
    );

  return (
    <>
      <OrderListTemplate
        key={`${userId}:${workspaceId}:${definition.kind}:${canReadContainers}:${canReadAttachments}`}
        queryStateIdentity={{
          tabKey: `/orders/${definition.kind}`,
          listId: `orders:${definition.kind}`,
        }}
        actionRef={actionRef}
        title={definition.title}
        showBillRelations={
          definition.transportMode === 'sea' ||
          definition.transportMode === 'air'
        }
        subTitle={
          definition.transportMode === 'air'
            ? '集中核对主分运单、航班机场、货量与本票确认计费重'
            : `统一维护${definition.title}全流程状态、主分单据、箱量配载、费用核算与业务履约轨迹`
        }
        columnSettingsKey={`orders:${definition.kind}`}
        extraColumns={
          definition.transportMode === 'sea'
            ? seaExportListColumns
            : definition.transportMode === 'air'
              ? airListColumns
              : []
        }
        defaultHiddenColumnKeys={
          definition.transportMode === 'sea'
            ? definition.tradeDirection ===
              TradeDirection.TRADE_DIRECTION_IMPORT
              ? SEA_EXPORT_HIDDEN_COLUMNS.filter((key) => key !== 'eta').concat(
                  'etd',
                )
              : SEA_EXPORT_HIDDEN_COLUMNS
            : definition.transportMode === 'air'
              ? [
                  definition.tradeDirection ===
                  TradeDirection.TRADE_DIRECTION_IMPORT
                    ? 'etd'
                    : 'eta',
                  'airMasterStatus',
                  'airHouseStatus',
                ]
              : []
        }
        defaultVisibleColumnKeys={
          definition.transportMode === 'air' ? AIR_VISIBLE_CARGO_COLUMNS : []
        }
        progressColumnTitle={
          definition.tradeDirection === TradeDirection.TRADE_DIRECTION_IMPORT
            ? '进口服务进度'
            : '操作进度'
        }
        trailingColumns={reviewColumns}
        options={{
          transportMode: definition.transportMode === 'air' ? 'air' : 'sea',
          loadPorts:
            definition.transportMode === 'air'
              ? searchLocations
              : searchOrderPorts,
          loadPartners: access.canReadPartners ? searchCustomers : undefined,
          loadCarriers: searchOrderCarriers,
          loadPersonnel: canCreateOrder ? searchOrderPersonnel : undefined,
        }}
        queryOrders={(params) =>
          queryOrderList(params, definition, {
            organizationId: workspaceId,
            ports,
            airports,
            customerMap,
          })
        }
        exporting={exportOrders.isPending}
        onExportTable={(snapshot, isCurrent) =>
          exportOrders.mutate({ snapshot, isCurrent })
        }
        onCreateOrder={
          canCreateOrder
            ? () => history.push(`/orders/${definition.kind}/new`)
            : undefined
        }
        onViewDetail={(item) =>
          history.push(
            `/orders/${item.orderKind || definition.kind}/${item.id}`,
          )
        }
        onOpenFees={
          access.canOrder(definition.businessType, 'fee.read') ||
          access.canOrder(definition.businessType, 'lock')
            ? (item) =>
                history.push(
                  `/orders/${item.orderKind || definition.kind}/${item.id}/fees`,
                )
            : undefined
        }
        documentsActionLabel={getDocumentsActionLabel(definition.businessType)}
        onOpenDocuments={(item) =>
          openOrderDocuments(
            definition.businessType,
            definition.kind,
            item,
            (path) => history.push(path),
            (record) => {
              setActiveOrder(record);
              shippingDocumentModalRef.current?.open(record);
            },
          )
        }
        onOpenContainers={(item) => {
          setActiveOrder(item.rawRecord);
          item.rawRecord && containerModalRef.current?.open(item.rawRecord);
        }}
        onOpenCargo={(item) => {
          setActiveOrder(item.rawRecord);
          item.rawRecord && cargoItemModalRef.current?.open(item.rawRecord);
        }}
        onOpenAttachments={(item) => {
          setActiveOrder(item.rawRecord);
          item.rawRecord && attachmentModalRef.current?.open(item.rawRecord);
        }}
        onOpenAbnormal={
          access.canOrder(definition.businessType, 'abnormal_case.read')
            ? (item) => {
                setActiveOrder(item.rawRecord);
                item.rawRecord &&
                  abnormalCasePanelRef.current?.open(item.rawRecord);
              }
            : undefined
        }
      />
      <OrderFeeReviewModal
        key={reviewOrderId}
        orderId={reviewOrderId}
        onClose={() => setReviewOrderId(undefined)}
        onChanged={() => actionRef.current?.reload()}
      />
      <AttachmentModal
        ref={attachmentModalRef}
        canRegister={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'attachment.register')
        }
      />
      <ContainerModal
        ref={containerModalRef}
        canCreate={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'container.create')
        }
        canUpdate={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'container.update')
        }
        canRemove={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'container.delete')
        }
        containerSpecOptions={containerSpecOptions}
        containerSpecMap={containerSpecMap}
      />
      <CargoItemModal
        ref={cargoItemModalRef}
        canCreate={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'cargo_item.create')
        }
        canUpdate={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'cargo_item.update')
        }
        canRemove={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'cargo_item.delete')
        }
      />
      <ShippingDocumentModal
        ref={shippingDocumentModalRef}
        canManage={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'update')
        }
        transportMode={definition.transportMode}
      />
      <ReleasePodPanel
        ref={releasePodPanelRef}
        canManage={
          canOperateActiveOrder &&
          access.canOrder(definition.businessType, 'release_pod.create')
        }
      />
      <AbnormalCasePanel
        ref={abnormalCasePanelRef}
        canRead={access.canOrder(definition.businessType, 'abnormal_case.read')}
        canCreate={access.canOrder(
          definition.businessType,
          'abnormal_case.create',
        )}
        canResolve={access.canOrder(
          definition.businessType,
          'abnormal_case.resolve',
        )}
        canDelete={access.canOrder(
          definition.businessType,
          'abnormal_case.delete',
        )}
        businessWriteBlockedReason={
          getOrderBusinessWritePolicy({
            state: {
              isLocked: Boolean(activeOrder?.lockedAt),
              businessType: activeOrder?.businessType,
            },
            loading: false,
            error: null,
            canOperate: canOperateActiveOrder,
            order: activeOrder,
          }).reason
        }
      />
    </>
  );
}
