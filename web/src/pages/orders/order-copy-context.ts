import dayjs from 'dayjs';
import { OrderPersonnelRole, SeaDocumentStructure } from '@/enums.generated';
import { ORDER_BUSINESS_ROUTES } from '@/features/orders/navigation';
import { orderPersonnelServiceListPersonnel } from '@/services/roncin/orderPersonnelService';
import { orderServiceGetOrder } from '@/services/roncin/orderService';
import { seaDocumentServiceGetSeaOrderDocuments } from '@/services/roncin/seaDocumentService';
import { ensureListResponse, unwrapList } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import type { CreateOrderFormValues } from './order-kinds/form-values';
import type { OrderKind, OrderKindDefinition } from './order-kinds/types';
import { seaBillContentFormValues } from './sea-document-form';

export function buildOrderCopyCreatePath(kind: OrderKind, orderId: string) {
  return `/orders/${kind}/new?copyFromOrderId=${encodeURIComponent(orderId)}`;
}

export function resolveOrderCopyCreateRequest(kind: string, search: string) {
  const params = new URLSearchParams(search);
  const values = params.getAll('copyFromOrderId');
  if (values.length === 0) return undefined;

  const orderKind = Object.values(ORDER_BUSINESS_ROUTES).find(
    (registeredKind) => registeredKind === kind,
  );
  const copyFromOrderId = values[0].trim();
  let error: string | undefined;
  if (params.has('sourceOrderId')) {
    error = '不能同时指定复制来源订单与新增分单来源订单。';
  } else if (values.length !== 1 || !copyFromOrderId) {
    error = '复制来源订单参数无效，只能指定一个非空订单。';
  } else if (!orderKind) {
    error = '无法复制订单，未知的订单业务类型。';
  }

  if (error || !orderKind) {
    const sourceParams = new URLSearchParams(
      [...params].filter(([name]) =>
        ['copyFromOrderId', 'sourceOrderId'].includes(name),
      ),
    );
    return {
      mode: 'copy' as const,
      draftPathname: `/orders/${kind}/new?${sourceParams}`,
      error,
    };
  }

  return {
    mode: 'copy' as const,
    copyFromOrderId,
    draftPathname: buildOrderCopyCreatePath(orderKind, copyFromOrderId),
  };
}

export function validateOrderCopySource(
  order: API.Order | undefined,
  copyFromOrderId: string,
  currentOrganizationId: string,
  definition: OrderKindDefinition,
) {
  if (!order?.id || order.id !== copyFromOrderId) {
    throw new Error('无法读取指定的复制来源订单，请重试。');
  }
  if (
    !currentOrganizationId ||
    order.organizationId !== currentOrganizationId
  ) {
    throw new Error('复制来源订单不属于当前公司，请在对应公司工作台操作。');
  }
  if (order.businessType !== definition.businessType) {
    throw new Error('复制来源订单与当前新建订单的业务类型不一致。');
  }
  return order;
}

function copySeaBillContent(content?: API.SeaBillContent) {
  return seaBillContentFormValues({
    shipperText: content?.shipperText,
    consigneeText: content?.consigneeText,
    notifyPartyText: content?.notifyPartyText,
    secondNotifyPartyText: content?.secondNotifyPartyText,
    goodsDescriptionText: content?.goodsDescriptionText,
    marksText: content?.marksText,
    freightTerms: content?.freightTerms,
    transportTerms: content?.transportTerms,
    clauses: content?.clauses,
  });
}

function copySeaValues(
  order: API.Order,
  documents?: API.SeaOrderDocuments,
): Partial<CreateOrderFormValues> {
  const structure = documents?.documentStructure;
  if (
    structure !== SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_DIRECT &&
    structure !== SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_HOUSE
  ) {
    throw new Error('复制来源订单的海运单证结构无效，请重试。');
  }
  const house = documents?.houseBill;
  const direct =
    structure === SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_DIRECT;
  return {
    shippingLineId: order.shippingLineId,
    shipmentType: order.shipmentType,
    containerOwnership: order.containerOwnership,
    originLocationId: order.originLocationId,
    dischargeLocationId: order.dischargeLocationId,
    transitLocationId: order.transitLocationId,
    destinationLocationId: order.destinationLocationId,
    containerRequests: order.containerRequests?.map(
      ({ containerSpecId, quantity }) => {
        if (!containerSpecId || quantity == null) {
          throw new Error('复制来源订单的箱型箱量资料不完整，请重试。');
        }
        return { containerSpecId, quantity };
      },
    ),
    seaDocumentStructure: structure,
    seaMasterBillContent: copySeaBillContent(documents?.masterBill?.content),
    ...(direct
      ? { seaHouseBill: undefined }
      : house && {
          seaHouseBill: {
            houseNo: '',
            issuerSource: house.issuerSource ?? 0,
            issuerPartnerId: house.issuerPartnerId,
            note: house.note,
            content: copySeaBillContent(house.content),
          },
        }),
  };
}

function copyAirWaybillContent(content?: API.AirWaybillContent) {
  if (!content) return undefined;
  return structuredClone({
    shipperAccount: content.shipperAccount,
    shipperText: content.shipperText,
    consigneeAccount: content.consigneeAccount,
    consigneeText: content.consigneeText,
    notifyPartyText: content.notifyPartyText,
    secondNotifyPartyText: content.secondNotifyPartyText,
    agentText: content.agentText,
    agentIataCode: content.agentIataCode,
    agentAccount: content.agentAccount,
    issuedBy: content.issuedBy,
    departureText: content.departureText,
    routeTo: content.routeTo,
    firstCarrier: content.firstCarrier,
    routeTo2: content.routeTo2,
    carrier2: content.carrier2,
    routeTo3: content.routeTo3,
    carrier3: content.carrier3,
    destinationText: content.destinationText,
    accountingInformation: content.accountingInformation,
    information1: content.information1,
    information2: content.information2,
    currency: content.currency,
    chargeCode: content.chargeCode,
    weightPayment: content.weightPayment,
    otherPayment: content.otherPayment,
    sci: content.sci,
    handlingInformation: content.handlingInformation,
    marks: content.marks,
    goodsDescription: content.goodsDescription,
    clauses: content.clauses,
    transportTerms: content.transportTerms,
    otherChargesText: content.otherChargesText,
    destinationCurrency: content.destinationCurrency,
    currencyConversionRate: content.currencyConversionRate,
    destinationCollectCharge: content.destinationCollectCharge,
    chargesAtDestination: content.chargesAtDestination,
    totalCollect: content.totalCollect,
    shipperCertification: content.shipperCertification,
    carrierExecution: content.carrierExecution,
    remarks: content.remarks,
    carriageValue: content.carriageValue,
    customsValue: content.customsValue,
    insuranceValue: content.insuranceValue,
    rateLines: content.rateLines,
    otherCharges: content.otherCharges,
    prepaid: content.prepaid,
    collect: content.collect,
    asArranged: content.asArranged,
  } satisfies API.AirWaybillContent);
}

function copyAirValues(air?: API.AirOrderInfo): Partial<CreateOrderFormValues> {
  const mode = air?.documentMode;
  if (mode !== 'DIRECT' && mode !== 'HOUSE') {
    throw new Error('复制来源订单的空运单证模式无效，请重试。');
  }
  const master = air?.master?.content;
  return {
    airMasterMode: 'NEW',
    airDocumentMode: mode,
    airMaster: {
      airlineId: master?.airlineId,
      originAirportId: master?.originAirportId,
      destinationAirportId: master?.destinationAirportId,
      notes: master?.notes,
      waybillContent: copyAirWaybillContent(master?.waybillContent),
    },
    airHouseContent:
      mode === 'HOUSE' ? copyAirWaybillContent(air?.house?.content) : undefined,
  };
}

/** 只投影新建允许带入的字段，源订单的身份、状态和动态业务数据不进入表单。 */
export function buildOrderCopyValues(
  definition: OrderKindDefinition,
  order: API.Order,
  creatorUserId: string,
  personnel: API.OrderPersonnel[],
  seaDocuments?: API.SeaOrderDocuments,
): Partial<CreateOrderFormValues> {
  const userForRole = (role: OrderPersonnelRole) =>
    personnel.find((item) => item.role === role)?.userId;
  return {
    customerId: order.customerId,
    tradeTerm: order.tradeTerm,
    paymentTerm: order.paymentTerm,
    bookingAgentId: order.bookingAgentId,
    foreignAgentId: order.foreignAgentId,
    shippingAgentId: order.shippingAgentId,
    contractNo: order.contractNo,
    cargoValue: order.cargoValue,
    cargoCurrency: order.cargoCurrency,
    insurancePremium: order.insurancePremium,
    insuranceCurrency: order.insuranceCurrency,
    factoryName: order.factoryName,
    cargoCategoryIds: [...(order.cargoCategoryIds ?? [])],
    unNumber: order.unNumber,
    hazardClass: order.hazardClass,
    dangerousPackingGroup: order.dangerousPackingGroup,
    goodsDescription: order.goodsDescription,
    totalPackages: order.totalPackages,
    totalPackageUnit: order.totalPackageUnit,
    totalGrossWeightKg: order.totalGrossWeightKg,
    totalVolumeCbm: order.totalVolumeCbm,
    specialRequirements: order.specialRequirements,
    notes: order.notes,
    bookingNotes: order.bookingNotes,
    allocationNotes: order.allocationNotes,
    operationNotes: order.operationNotes,
    orderDate: dayjs(),
    creatorUserId,
    operatorUserId: userForRole(
      OrderPersonnelRole.ORDER_PERSONNEL_ROLE_OPERATOR,
    ),
    salesUserId: userForRole(OrderPersonnelRole.ORDER_PERSONNEL_ROLE_SALES),
    customerServiceUserId: userForRole(
      OrderPersonnelRole.ORDER_PERSONNEL_ROLE_CUSTOMER_SERVICE,
    ),
    documentUserId: userForRole(
      OrderPersonnelRole.ORDER_PERSONNEL_ROLE_DOCUMENT,
    ),
    commercialUserId: userForRole(
      OrderPersonnelRole.ORDER_PERSONNEL_ROLE_COMMERCIAL,
    ),
    associateUserId: userForRole(
      OrderPersonnelRole.ORDER_PERSONNEL_ROLE_ASSOCIATE,
    ),
    associate2UserId: userForRole(
      OrderPersonnelRole.ORDER_PERSONNEL_ROLE_ASSOCIATE2,
    ),
    ...(definition.transportMode === 'sea'
      ? copySeaValues(order, seaDocuments)
      : copyAirValues(order.airExport)),
  };
}

async function loadSeaDocuments(orderId: string, signal: AbortSignal) {
  const message = '复制来源订单的海运单证读取失败，请重试。';
  const response = await seaDocumentServiceGetSeaOrderDocuments(
    { orderId },
    { skipErrorHandler: true, signal },
  ).catch((error: unknown) => {
    throw new Error(getErrorMessage(error, message), { cause: error });
  });
  if (
    response?.success === false ||
    !response?.data ||
    (response.data.orderId && response.data.orderId !== orderId)
  ) {
    throw new Error(message);
  }
  return response.data;
}

export async function loadOrderCopyContext({
  definition,
  copyFromOrderId,
  organizationId,
  creatorUserId,
  canReadPersonnel,
  signal,
}: {
  definition: OrderKindDefinition;
  copyFromOrderId: string;
  organizationId: string;
  creatorUserId: string;
  canReadPersonnel: boolean;
  signal: AbortSignal;
}) {
  const options = { skipErrorHandler: true, signal };
  const response = await orderServiceGetOrder({ id: copyFromOrderId }, options);
  const order = validateOrderCopySource(
    response?.success === false ? undefined : response?.data,
    copyFromOrderId,
    organizationId,
    definition,
  );
  const [seaDocuments, personnelResponse] = await Promise.all([
    definition.transportMode === 'sea'
      ? loadSeaDocuments(copyFromOrderId, signal)
      : undefined,
    canReadPersonnel
      ? orderPersonnelServiceListPersonnel(
          { orderId: copyFromOrderId },
          options,
        )
      : undefined,
  ]);
  const personnel = canReadPersonnel
    ? unwrapList(
        ensureListResponse(
          personnelResponse,
          '复制来源订单的协作人员读取失败，请重试。',
        ),
      )
    : [];
  return {
    orderNo: order.orderNo || copyFromOrderId,
    values: buildOrderCopyValues(
      definition,
      order,
      creatorUserId,
      personnel,
      seaDocuments,
    ),
  };
}
