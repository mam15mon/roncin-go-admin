import { SaveOutlined } from '@ant-design/icons';
import type { ProFormInstance } from '@ant-design/pro-components';
import { PageContainer } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, Result, Space, Tag } from 'antd';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useParams } from 'react-router';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  clearFormDraft,
  getFormDraftKey,
  getFormDraftScope,
  prepareFormDraftClear,
} from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { OrderFormTemplate } from '@/components/ui/order-template/OrderFormTemplate';
import type { OrderFormTemplateActions } from '@/components/ui/order-template/types';
import { SeaDocumentStructure } from '@/enums.generated';
import { searchShippingLineOptions } from '@/features/master-data/shipping-lines';
import { history } from '@/router/history';
import {
  orderServiceCreateOrder,
  orderServiceGetOrder,
} from '@/services/roncin/orderService';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import type { RequestOptions } from '@/utils/requestClient';
import { generateUUID } from '@/utils/uuid';
import {
  PARTNER_ROLES,
  searchPartnersByRole,
  searchShippingAgentOptions,
} from './common';
import OrderPageHeader from './components/OrderPageHeader';
import {
  loadOrderCopyContext,
  resolveOrderCopyCreateRequest,
} from './order-copy-context';
import type { CreateOrderFormValues } from './order-kinds/form-values';
import { getOrderKindDefinition } from './order-kinds/registry';
import {
  getSeaHouseOrderCreateSource,
  resolveSeaHouseOrderCreateRequest,
} from './sea-house-order-context';
import { revealSeaFormErrors } from './templates';
import { airDocumentImportPatch } from './templates/air-document-import';
import type {
  SeaHouseOrderCreateSource,
  TemplateProps,
} from './templates/types';
import { useOrderCreateOptions } from './use-order-create-options';
import { useSeaOrderCreate } from './use-sea-order-create';

export default function NewOrderPage() {
  const params = useParams<{ kind: string }>();
  const { search } = useLocation();
  const { initialState } = useInitialState();
  const kind = params.kind ?? '';
  const copyRequest = resolveOrderCopyCreateRequest(kind, search);
  const sourceRequest =
    copyRequest ?? resolveSeaHouseOrderCreateRequest(kind, search);
  const draftScope = getFormDraftScope(
    initialState?.currentUser?.id,
    initialState?.currentUser?.currentOrganization?.id,
  );
  return (
    <NewOrderContent
      key={`${kind}:${sourceRequest.error ? 'invalid' : 'create'}:${sourceRequest.draftPathname}:${copyRequest ? draftScope : ''}`}
      kind={kind}
      sourceRequest={sourceRequest}
      initialState={initialState}
      draftScope={draftScope}
    />
  );
}

function NewOrderContent({
  kind,
  sourceRequest,
  initialState,
  draftScope,
}: {
  kind: string;
  sourceRequest: {
    draftPathname: string;
    error?: string;
    sourceOrderId?: string;
    mode?: 'copy';
    copyFromOrderId?: string;
  };
  initialState: ReturnType<typeof useInitialState>['initialState'];
  draftScope: ReturnType<typeof getFormDraftScope>;
}) {
  const formRef = useRef<ProFormInstance | undefined>(undefined);
  const actionsRef = useRef<
    OrderFormTemplateActions<CreateOrderFormValues> | undefined
  >(undefined);
  const navigatedRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [dirty, setDirty] = useState(false);
  // 创建幂等键：每次提交意图一个键；失败重试沿用同键，成功后重新生成，
  // 配合后端同键同意图重放返回原单，避免超时重试造成重复订单。
  const createIdempotencyKeyRef = useRef(generateUUID());
  const { message, modal } = App.useApp();
  const access = useAccess();
  const organizationId = initialState?.currentUser?.currentOrganization?.id;
  const creatorUserId = initialState?.currentUser?.id;
  // 实例卸载即失效，覆盖 A→B→A 以及 StrictMode 的 setup/cleanup 往返。
  const instanceGenerationRef = useRef(0);
  useLayoutEffect(() => {
    instanceGenerationRef.current += 1;
    return () => {
      instanceGenerationRef.current += 1;
    };
  }, []);

  const definition = getOrderKindDefinition(kind);
  const isSea = definition?.transportMode === 'sea';
  const seaCreate = useSeaOrderCreate(
    isSea
      ? getFormDraftKey(
          resolveTabKey(`/orders/${kind}/new`),
          sourceRequest.draftPathname,
          draftScope,
        )
      : undefined,
  );
  // create 权限同时门控候选项请求（无权限不发请求）与页面 403 兜底。
  const canCreate = access.canOrder(definition?.businessType ?? '', 'create');
  const canReadSource = access.canOrder(definition?.businessType ?? '', 'read');
  const { sourceOrderId, copyFromOrderId, mode } = sourceRequest;
  const canUseSource = Boolean(
    (sourceOrderId || copyFromOrderId) &&
      canCreate &&
      canReadSource &&
      organizationId &&
      access.canOperateOrganization(organizationId),
  );
  const sourceQuery = useQuery({
    queryKey: [
      'orders',
      'sea-house-create-source',
      { organizationId, sourceOrderId, businessType: definition?.businessType },
    ],
    enabled: Boolean(sourceOrderId && !sourceRequest.error && canUseSource),
    refetchOnMount: 'always',
    queryFn: async () => {
      if (!sourceOrderId || !organizationId) {
        throw new Error('缺少来源订单或当前公司');
      }
      const response = await orderServiceGetOrder(
        { id: sourceOrderId },
        { skipErrorHandler: true },
      );
      if (response?.success === false)
        throw new Error('来源订单读取失败，请重试。');
      return getSeaHouseOrderCreateSource(
        response?.data,
        sourceOrderId,
        organizationId,
        definition?.businessType,
      );
    },
    // 错误由页面 Result 展示，避免与查询全局通知重复。
    meta: { silent: true },
  });
  // 每个创建实例先完成本次来源读取，再固定初始化上下文；缓存旧值和后续
  // 背景刷新均不能替换当前表单正在使用的来源身份或覆盖已恢复草稿。
  const [source, setSource] = useState<SeaHouseOrderCreateSource>();
  useLayoutEffect(() => {
    if (sourceQuery.isFetchedAfterMount && sourceQuery.isSuccess) {
      setSource((initialized) => initialized ?? sourceQuery.data);
    }
  }, [
    sourceQuery.data,
    sourceQuery.isFetchedAfterMount,
    sourceQuery.isSuccess,
  ]);

  const canReadCopyPersonnel = Boolean(
    copyFromOrderId &&
      definition &&
      access.canOrder(definition.businessType, 'personnel.read'),
  );
  const canUseCopy = canUseSource && Boolean(creatorUserId);
  const copyQuery = useQuery({
    queryKey: [
      'orders',
      'copy-create-source',
      {
        copyFromOrderId,
        organizationId,
        creatorUserId,
        businessType: definition?.businessType,
        canReadCopyPersonnel,
      },
    ],
    enabled: Boolean(copyFromOrderId && canUseCopy),
    refetchOnMount: 'always',
    queryFn: ({ signal }) => {
      if (
        !definition ||
        !copyFromOrderId ||
        !organizationId ||
        !creatorUserId
      ) {
        throw new Error('缺少复制来源订单或当前工作区身份。');
      }
      return loadOrderCopyContext({
        definition,
        copyFromOrderId,
        organizationId,
        creatorUserId,
        canReadPersonnel: canReadCopyPersonnel,
        signal,
      });
    },
    meta: { silent: true },
  });
  const [copy, setCopy] =
    useState<Awaited<ReturnType<typeof loadOrderCopyContext>>>();
  useLayoutEffect(() => {
    if (copyQuery.isFetchedAfterMount && copyQuery.isSuccess) {
      setCopy((initialized) => initialized ?? copyQuery.data);
    }
  }, [copyQuery.data, copyQuery.isFetchedAfterMount, copyQuery.isSuccess]);

  const {
    loading,
    error,
    retry,
    cargoCategoryOptions,
    locationOptions,
    searchLocations,
    currencyOptions,
    containerSpecOptions,
    personnelOptions,
  } = useOrderCreateOptions(
    definition,
    canCreate &&
      !sourceRequest.error &&
      (!sourceOrderId || canUseSource) &&
      (!copyFromOrderId || canUseCopy),
  );

  const templateProps = useMemo<TemplateProps>(
    () => ({
      businessType: definition?.businessType,
      orderKind: definition?.kind,
      cargoCategoryOptions,
      locationOptions,
      searchLocations,
      currencyOptions,
      containerSpecOptions,
      searchCustomers: (keyword?: string, requestOptions?: RequestOptions) =>
        searchPartnersByRole(PARTNER_ROLES.CUSTOMER, keyword, requestOptions),
      searchShippingLines: searchShippingLineOptions,
      searchBookingAgents: (
        keyword?: string,
        requestOptions?: RequestOptions,
      ) =>
        searchPartnersByRole(PARTNER_ROLES.SUPPLIER, keyword, requestOptions),
      searchForeignAgents: (
        keyword?: string,
        requestOptions?: RequestOptions,
      ) =>
        searchPartnersByRole(
          PARTNER_ROLES.FOREIGN_AGENT,
          keyword,
          requestOptions,
        ),
      searchShippingAgents: searchShippingAgentOptions,
      setCustomerCode: (code?: string) =>
        formRef.current?.setFieldValue('customerCode', code ?? ''),
      personnelOptions,
      organizationId,
      seaHouseOrderCreateSource: source,
      onAirDocumentImport: (...args) =>
        actionsRef.current?.applyValues(airDocumentImportPatch(...args)),
      creator: initialState?.currentUser?.id
        ? {
            userId: initialState.currentUser.id,
            displayName:
              initialState.currentUser.displayName ||
              initialState.currentUser.username ||
              initialState.currentUser.id,
          }
        : undefined,
    }),
    [
      definition,
      cargoCategoryOptions,
      locationOptions,
      searchLocations,
      currencyOptions,
      containerSpecOptions,
      personnelOptions,
      initialState,
      organizationId,
      source,
    ],
  );

  const sections = useMemo(
    () => definition?.form.buildSections(templateProps) ?? [],
    [definition, templateProps],
  );
  const initialValues = useMemo(
    () => ({
      ...definition?.form.buildCreateDefaults({
        creator: templateProps.creator,
        cargoCategoryOptions,
      }),
      ...(source
        ? {
            shippingLineId: source.shippingLineId,
            seaMasterBillMasterNo: source.masterNo,
            seaDocumentStructure:
              SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_HOUSE,
          }
        : {}),
      ...copy?.values,
    }),
    [
      definition,
      cargoCategoryOptions,
      templateProps.creator?.userId,
      templateProps.creator?.displayName,
      source,
      copy,
    ],
  );

  const completeSeaCreate = (createdId: string) => {
    if (navigatedRef.current) return;
    // 先清守卫与草稿再导航，避免成功写入仍触发放弃编辑提示。
    flushSync(() => actionsRef.current?.resetTo());
    clearFormDraft(
      getFormDraftKey(
        resolveTabKey(`/orders/${kind}/new`),
        sourceRequest.draftPathname,
        draftScope,
      ),
    );
    navigatedRef.current = true;
    message.success('创建订单成功');
    history.push(`/orders/${kind}/${createdId}`);
    try {
      seaCreate.clear();
    } catch {
      /* 已确认 ID 留存，下次恢复直接进入原订单。 */
    }
  };
  const confirmCreate = async () => {
    const generation = instanceGenerationRef.current;
    try {
      const id = await seaCreate.submit();
      if (id && generation === instanceGenerationRef.current)
        completeSeaCreate(id);
    } catch (error) {
      if (generation === instanceGenerationRef.current)
        message.error(getErrorMessage(error, '确认创建结果失败'));
    }
  };
  const submitCreate = () => {
    if (
      isSea &&
      (seaCreate.status === 'unknown' || seaCreate.status === 'success')
    )
      void confirmCreate();
    else formRef.current?.submit();
  };
  const createBusy = isSea ? seaCreate.status === 'sending' : submitting;
  const createLabel =
    isSea && seaCreate.status === 'unknown'
      ? '确认创建结果'
      : isSea && seaCreate.status === 'success'
        ? '进入已创建订单'
        : '创建订单';

  if (mode === 'copy' && sourceRequest.error) {
    return (
      <PageContainer>
        <Result
          status="warning"
          title="无法复制订单新建"
          subTitle={sourceRequest.error}
          extra={
            <Button
              type="primary"
              onClick={() =>
                history.push(`/orders/${definition?.kind ?? 'sea-export'}`)
              }
            >
              返回订单列表
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (!definition) {
    return (
      <PageContainer>
        <Result
          status="404"
          title="无效的订单业务类型"
          subTitle={`未知的业务类型路径 "${kind}"，请选择有效业务入口。`}
          extra={
            <Button
              type="primary"
              onClick={() => history.push('/orders/sea-export')}
            >
              返回海运出口订单
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (!canCreate) {
    return <Result status="403" title="无权新建此类订单" />;
  }

  if (copyFromOrderId && !canUseCopy) {
    return (
      <PageContainer>
        <Result status="403" title="无权在当前公司读取来源订单并复制新建" />
      </PageContainer>
    );
  }

  if (
    isSea &&
    seaCreate.frozen &&
    (loading ||
      error ||
      (sourceOrderId && !source) ||
      (copyFromOrderId && !copy))
  ) {
    return (
      <PageContainer>
        <Result
          status="warning"
          title="本次创建结果待确认"
          subTitle={
            seaCreate.error ||
            '原提交内容已保留；确认结果不需要重新加载来源资料或候选项。'
          }
          extra={
            <Button
              type="primary"
              loading={createBusy}
              disabled={seaCreate.status === 'blocked'}
              onClick={submitCreate}
            >
              {createLabel}
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (sourceRequest.error || (sourceOrderId && !canUseSource)) {
    return (
      <PageContainer>
        <Result
          status={sourceRequest.error ? 'warning' : '403'}
          title={
            sourceRequest.error
              ? '无法从此订单新增分单'
              : '无权读取来源订单或新建分单'
          }
          subTitle={sourceRequest.error}
        />
      </PageContainer>
    );
  }

  if (sourceOrderId && !source) {
    return (
      <PageContainer>
        <Result
          status={sourceQuery.isError ? 'warning' : 'info'}
          title={
            sourceQuery.isError ? '来源订单加载失败' : '正在读取来源主单...'
          }
          subTitle={
            sourceQuery.isError
              ? getErrorMessage(sourceQuery.error, '无法读取来源订单，请重试。')
              : undefined
          }
          extra={
            sourceQuery.isError ? (
              <Button type="primary" onClick={() => void sourceQuery.refetch()}>
                重新加载来源订单
              </Button>
            ) : undefined
          }
        />
      </PageContainer>
    );
  }

  if (copyFromOrderId && !copy) {
    return (
      <PageContainer>
        <Result
          status={copyQuery.isError ? 'warning' : 'info'}
          title={
            copyQuery.isError
              ? '复制来源订单加载失败'
              : '正在读取复制来源订单...'
          }
          subTitle={
            copyQuery.isError
              ? getErrorMessage(
                  copyQuery.error,
                  '无法读取复制来源订单，请重试。',
                )
              : undefined
          }
          extra={
            copyQuery.isError ? (
              <Button type="primary" onClick={() => void copyQuery.refetch()}>
                重新加载来源订单
              </Button>
            ) : undefined
          }
        />
      </PageContainer>
    );
  }

  if (error && !loading) {
    return (
      <PageContainer
        title={false}
        breadcrumbRender={false}
        header={{
          title: false,
          breadcrumb: undefined,
          style: { padding: 0 },
        }}
        style={{ marginTop: 0 }}
      >
        <OrderPageHeader
          page="create"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          subTitle="填写业务委托与配舱信息"
        />
        <Card
          variant="borderless"
          style={{
            marginTop: 12,
            borderRadius: 8,
            border: '1px solid #f0f0f0',
            backgroundColor: '#ffffff',
          }}
        >
          <Result
            status="warning"
            title="主数据加载失败"
            subTitle={
              error.message ||
              '无法获取创建订单所需的主数据，请检查网络或重试。'
            }
            extra={
              <Button type="primary" onClick={retry}>
                重新加载
              </Button>
            }
          />
        </Card>
      </PageContainer>
    );
  }

  const handleFinish = async (submittedValues: CreateOrderFormValues) => {
    // 复制正文可能在尚未打开的单证页签里。读取完整表单存储，保留预填值和用户修改。
    const values = copy
      ? (formRef.current?.getFieldsFormatValue?.(true) ?? submittedValues)
      : submittedValues;
    const clearSubmittedDraft = prepareFormDraftClear(
      getFormDraftKey(
        resolveTabKey(`/orders/${kind}/new`),
        sourceRequest.draftPathname,
        draftScope,
      ),
    );
    const generation = instanceGenerationRef.current;
    const isCurrentInstance = () =>
      generation === instanceGenerationRef.current;
    if (isSea) {
      try {
        const createdId = await seaCreate.submit(
          definition.form.buildCreatePayload(values),
        );
        if (!createdId) return false;
        clearSubmittedDraft();
        if (!isCurrentInstance()) return true;
        completeSeaCreate(createdId);
        return true;
      } catch (error) {
        if (isCurrentInstance())
          message.error(getErrorMessage(error, '创建订单失败'));
        return false;
      }
    }
    setSubmitting(true);
    try {
      const response = await orderServiceCreateOrder(
        {
          ...definition.form.buildCreatePayload(values),
          // 空运表单没有船代编辑项，从复制快照带入此公共字段。
          ...(copy &&
            values.shippingAgentId && {
              shippingAgentId: values.shippingAgentId,
            }),
          idempotencyKey: createIdempotencyKeyRef.current,
        },
        // 当前实例统一反馈写入错误，失效实例的迟到失败不触发全局通知。
        { skipErrorHandler: true },
      );
      if (!isWriteResponse(response, true)) return false;
      if (response?.data?.id) clearSubmittedDraft();
      if (!isCurrentInstance()) return Boolean(response?.data?.id);
      // 创建结果必须以服务端返回的订单 ID 为准；空响应或缺失 ID 时
      // 不提示成功、不跳转、不轮换幂等键，保留表单供同键重试确认，
      // 避免响应丢失时重复建单。
      const createdId = response?.data?.id;
      if (!createdId) {
        message.error(
          '服务端未返回订单编号，创建结果待确认；表单已保留，请再次点击创建订单确认（不会重复建单）',
        );
        return false;
      }
      createIdempotencyKeyRef.current = generateUUID();
      message.success('创建订单成功');
      // 先同步清除实时守卫与草稿，再交给全局路由守卫执行成功导航。
      flushSync(() => actionsRef.current?.resetTo());
      navigatedRef.current = true;
      history.push(`/orders/${definition.kind}/${createdId}`);
      return true;
    } catch (error: unknown) {
      if (!isCurrentInstance()) return false;
      message.error(getErrorMessage(error, '创建订单失败'));
      return false;
    } finally {
      if (isCurrentInstance()) setSubmitting(false);
    }
  };

  const cancelCreate = () => {
    const listPath = `/orders/${definition.kind}`;
    if (!dirty) {
      history.push(listPath);
      return;
    }
    const generation = instanceGenerationRef.current;
    modal.confirm({
      title: '取消新建订单',
      content: '当前修改尚未保存，是否放弃并返回列表？',
      okText: '放弃并返回',
      cancelText: '继续编辑',
      onOk: () => {
        if (generation !== instanceGenerationRef.current) return;
        actionsRef.current?.resetTo();
        history.push(listPath);
      },
    });
  };

  return (
    <OrderFormTemplate<CreateOrderFormValues>
      tabKey={resolveTabKey(`/orders/${definition.kind}/new`)}
      draftPathname={sourceRequest.draftPathname}
      draftScope={draftScope}
      loading={loading}
      loadingTip="正在加载业务模板与主数据..."
      formRef={formRef}
      actionsRef={actionsRef}
      editingDisabled={isSea && seaCreate.frozen}
      prependSections={[
        ...(copy
          ? [
              {
                key: 'copy-source',
                title: '复制来源',
                content: (
                  <Alert
                    showIcon
                    type="info"
                    title={`已从订单 ${copy.orderNo} 复制基础资料，请补充主单号、分单号（如适用）、船期/航班及业务编号后提交。`}
                  />
                ),
              },
            ]
          : []),
        ...(isSea &&
        (seaCreate.status === 'unknown' ||
          seaCreate.status === 'success' ||
          seaCreate.status === 'blocked')
          ? [
              {
                key: 'create-result',
                title: '创建结果',
                content: (
                  <Alert
                    showIcon
                    type="warning"
                    title={
                      seaCreate.error ||
                      (seaCreate.status === 'success'
                        ? '订单已创建，请进入订单详情'
                        : '创建结果待确认，输入已冻结')
                    }
                    description="请使用下方确认按钮读取本次创建结果，确认期间不会重新创建另一张订单。"
                  />
                ),
              },
            ]
          : []),
      ]}
      header={
        <OrderPageHeader
          page="create"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          subTitle="填写业务委托与配舱信息"
          actions={
            loading ? undefined : (
              <Space size={8}>
                {dirty && (
                  <Tag color="warning" style={{ margin: 0 }}>
                    未保存
                  </Tag>
                )}
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={createBusy}
                  disabled={isSea && seaCreate.status === 'blocked'}
                  onClick={submitCreate}
                >
                  {createLabel}
                </Button>
                <Button
                  disabled={createBusy || (isSea && seaCreate.frozen)}
                  onClick={cancelCreate}
                >
                  取消
                </Button>
              </Space>
            )
          }
        />
      }
      sections={sections}
      initialValues={initialValues}
      onFinish={handleFinish}
      onDirtyChange={setDirty}
      onRevealError={({ errorFields }) => revealSeaFormErrors(errorFields)}
      submitter={false}
    />
  );
}
