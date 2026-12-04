import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import {
  ContainerOwnership,
  OrderPersonnelRole,
  SeaDocumentStructure,
  SeaHouseBillIssuerSource,
  ShipmentType,
  TradeTerm,
} from '@/enums.generated';
import {
  buildOrderCopyValues,
  resolveOrderCopyCreateRequest,
  validateOrderCopySource,
} from './order-copy-context';
import { ORDER_KIND_REGISTRY } from './order-kinds/registry';

const common = {
  customerId: 'customer',
  tradeTerm: TradeTerm.TRADE_TERM_CIF,
  paymentTerm: 2,
  bookingAgentId: 'booking-agent',
  foreignAgentId: 'foreign-agent',
  shippingAgentId: 'shipping-agent',
  contractNo: 'CONTRACT',
  cargoValue: '100.00',
  cargoCurrency: 'USD',
  insurancePremium: '20.00',
  insuranceCurrency: 'CNY',
  factoryName: '工厂',
  cargoCategoryIds: ['dangerous'],
  unNumber: 'UN1234',
  hazardClass: '3',
  dangerousPackingGroup: 2,
  goodsDescription: '货描',
  totalPackages: 12,
  totalPackageUnit: 'CTNS',
  totalGrossWeightKg: 345,
  totalVolumeCbm: 0,
  specialRequirements: '特殊要求',
  notes: '备注',
  bookingNotes: '订舱备注',
  allocationNotes: '配舱备注',
  operationNotes: '操作备注',
} satisfies API.Order;

const oldDate = '2020-01-02T03:04:05Z';
const oldOrder = {
  id: 'source-id',
  organizationId: 'org',
  orderNo: 'OLD-ORDER',
  customerReferenceNo: 'OLD-CUSTOMER-REF',
  internalReferenceNo: 'OLD-INTERNAL-REF',
  bookingNo: 'OLD-BOOKING',
  etd: oldDate,
  eta: oldDate,
  siCutoff: oldDate,
  docCutoff: oldDate,
  customsCutoff: oldDate,
  vgmCutoff: oldDate,
  cargoReadyAt: oldDate,
  declarationCutoffAt: oldDate,
  receivedAt: oldDate,
  orderDate: oldDate,
  terminationStatus: 2,
  closureStatus: 2,
  flowStatus: 3,
  lockedAt: oldDate,
  version: '9',
  shippingDocuments: [{ id: 'old-shipping-doc' }],
  containerNos: ['OLD-CONTAINER'],
  isShared: true,
  attachmentCount: 2,
  hasActiveException: true,
  feeReview: {},
  ...common,
} satisfies API.Order;

const personnelFields = {
  creatorUserId: 'new-creator',
  operatorUserId: 'operator',
  salesUserId: 'sales',
  customerServiceUserId: 'customer-service',
  documentUserId: 'document',
  commercialUserId: 'commercial',
  associateUserId: 'associate',
  associate2UserId: 'associate-2',
};
const personnel = [
  {
    role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_CREATOR,
    userId: 'old-creator',
  },
  {
    role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_OPERATOR,
    userId: 'operator',
  },
  { role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_SALES, userId: 'sales' },
  {
    role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_CUSTOMER_SERVICE,
    userId: 'customer-service',
  },
  {
    role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_DOCUMENT,
    userId: 'document',
  },
  {
    role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_COMMERCIAL,
    userId: 'commercial',
  },
  {
    role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_ASSOCIATE,
    userId: 'associate',
  },
  {
    role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_ASSOCIATE2,
    userId: 'associate-2',
  },
];

const commonCleared = [
  'id',
  'orderNo',
  'customerReferenceNo',
  'internalReferenceNo',
  'bookingNo',
  'etd',
  'eta',
  'siCutoff',
  'docCutoff',
  'customsCutoff',
  'vgmCutoff',
  'cargoReadyAt',
  'declarationCutoffAt',
  'receivedAt',
  'flowStatus',
  'terminationStatus',
  'closureStatus',
  'lockedAt',
  'version',
  'shippingDocuments',
  'containerNos',
  'isShared',
  'attachmentCount',
  'hasActiveException',
  'feeReview',
  'fees',
];

describe('复制订单新建路由参数', () => {
  it.each(Object.keys(ORDER_KIND_REGISTRY))(
    '规范化 %s 的复制地址与草稿身份',
    (kind) => {
      const pathname = `/orders/${kind}/new`;
      expect(
        resolveOrderCopyCreateRequest(
          kind,
          '?copyFromOrderId=A%2FB+%2B&irrelevant=1',
        ),
      ).toEqual({
        mode: 'copy',
        copyFromOrderId: 'A/B +',
        draftPathname: `${pathname}?copyFromOrderId=A%2FB%20%2B`,
      });
      expect(resolveOrderCopyCreateRequest(kind, '?extra=1')).toBeUndefined();
      expect(
        resolveOrderCopyCreateRequest(kind, '?sourceOrderId=A'),
      ).toBeUndefined();
    },
  );

  it.each([
    ['sea-export', '?sourceOrderId=&copyFromOrderId=ID', /不能同时指定/],
    [
      'air-export',
      '?copyFromOrderId=ID&sourceOrderId=ID&sourceOrderId=ID',
      /不能同时指定/,
    ],
    ['sea-import', '?copyFromOrderId=ID&copyFromOrderId=ID', /只能指定一个/],
    ['air-import', '?copyFromOrderId=%20%09', /非空订单/],
    ['air-import', '?copyFromOrderId=', /非空订单/],
    ['rail-export', '?copyFromOrderId=ID', /未知的订单业务类型/],
  ])('拒绝无效复制入口 %s %s', (kind, search, error) => {
    expect(resolveOrderCopyCreateRequest(kind, search)).toEqual({
      mode: 'copy',
      draftPathname: `/orders/${kind}/new?${new URLSearchParams(search)}`,
      error: expect.stringMatching(error),
    });
  });
});

describe('复制来源订单校验', () => {
  const definition = ORDER_KIND_REGISTRY['sea-export'];
  const valid = { ...oldOrder, businessType: definition.businessType };

  it('接受当前公司中相同业务类型的终止、完结或已锁定来源', () => {
    expect(validateOrderCopySource(valid, 'source-id', 'org', definition)).toBe(
      valid,
    );
  });

  it.each([
    [{ id: 'other' }, /指定的复制来源订单/],
    [{ organizationId: 'other' }, /不属于当前公司/],
    [
      { businessType: ORDER_KIND_REGISTRY['sea-import'].businessType },
      /业务类型不一致/,
    ],
  ])('拒绝身份不匹配的来源 %o', (mismatch, error) => {
    expect(() =>
      validateOrderCopySource(
        { ...valid, ...mismatch },
        'source-id',
        'org',
        definition,
      ),
    ).toThrow(error);
  });
});

describe('复制海运新建表单', () => {
  const staticBill = {
    shipperText: '发货人',
    consigneeText: '收货人',
    notifyPartyText: '通知人',
    secondNotifyPartyText: '第二通知人',
    goodsDescriptionText: '单证货描',
    marksText: '唛头',
    freightTerms: 'PREPAID',
    transportTerms: 'CY-CY',
    clauses: '条款',
  } satisfies API.SeaBillContent;
  const masterContent = {
    ...staticBill,
    packageCount: 200,
    grossWeightKg: 500,
    billForm: 'OLD-FORM',
  };
  const houseContent = { ...staticBill, shipperText: '分单发货人' };
  const oldTransport = {
    shippingLineId: 'line',
    shipmentType: ShipmentType.SHIPMENT_TYPE_FCL,
    containerOwnership: ContainerOwnership.CONTAINER_OWNERSHIP_COC,
    originLocationId: 'origin',
    dischargeLocationId: 'discharge',
    transitLocationId: 'transit',
    destinationLocationId: 'destination',
  };

  it.each([
    ['sea-export', SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_DIRECT],
    ['sea-import', SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_HOUSE],
  ] as const)(
    '%s 保留运输和单证静态资料，清除旧主分单身份与船期',
    (kind, structure) => {
      const definition = ORDER_KIND_REGISTRY[kind];
      const order = {
        ...oldOrder,
        ...oldTransport,
        businessType: definition.businessType,
        containerRequests: [
          {
            id: 'old-request',
            orderId: 'source-id',
            containerSpecId: '40HC',
            quantity: 2,
          },
        ],
        seaMasterBill: {
          masterBillId: 'old-mbl-id',
          masterNo: 'OLD-MBL',
          version: '2',
          transportExecutionId: 'old-voyage-id',
          transportExecutionVersion: '3',
          vesselName: 'OLD-VESSEL',
          voyageNo: 'OLD-VOYAGE',
        },
        seaDocumentLinkVersion: '8',
      };
      const documents: API.SeaOrderDocuments = {
        documentStructure: structure,
        linkVersion: '8',
        masterBill: { version: '2', content: masterContent },
        houseBill: {
          id: 'old-hbl-id',
          houseNo: 'OLD-HBL',
          issuerSource:
            SeaHouseBillIssuerSource.SEA_HOUSE_BILL_ISSUER_SOURCE_OTHER_PARTNER,
          issuerPartnerId: 'issuer',
          note: '签发备注',
          content: houseContent,
          version: '7',
          printDetails: {
            containersText: 'OLD-CONTAINER',
            vesselVoyageText: 'OLD-VESSEL OLD-VOYAGE',
            issueDate: oldDate,
          },
        },
      };
      const values = buildOrderCopyValues(
        definition,
        order,
        'new-creator',
        personnel,
        documents,
      );

      expect(values).toMatchObject({
        ...common,
        ...personnelFields,
        ...oldTransport,
        containerRequests: [{ containerSpecId: '40HC', quantity: 2 }],
        seaDocumentStructure: structure,
        seaMasterBillContent: staticBill,
      });
      expect(values.containerRequests).toEqual([
        { containerSpecId: '40HC', quantity: 2 },
      ]);
      expect(values.seaMasterBillContent).not.toHaveProperty('packageCount');
      expect(values.seaMasterBillContent).not.toHaveProperty('grossWeightKg');
      expect(values.seaMasterBillContent?.billForm).not.toBe('OLD-FORM');
      if (kind === 'sea-import') {
        expect(values.seaHouseBill).toMatchObject({
          houseNo: '',
          issuerSource: documents.houseBill?.issuerSource,
          issuerPartnerId: 'issuer',
          note: '签发备注',
          content: houseContent,
        });
        expect(values.seaHouseBill?.id).toBeUndefined();
        expect(values.seaHouseBill?.expectedVersion).toBeUndefined();
        expect(values.seaHouseBill?.printDetails).toBeUndefined();
      } else {
        expect(values.seaHouseBill).toBeUndefined();
      }
      for (const key of [
        ...commonCleared,
        'vesselName',
        'voyageNo',
        'seaMasterBill',
        'seaMasterBillMasterNo',
        'seaMasterBillCandidateId',
        'seaMasterBillExpectedCandidateVersion',
        'seaMasterBillCandidateTeId',
        'seaMasterBillExpectedCandidateTeVersion',
        'seaMasterBillContentVersion',
        'seaDocumentLinkVersion',
      ])
        expect(values).not.toHaveProperty(key);
      expect(dayjs(values.orderDate).format('YYYY-MM-DD')).toBe(
        dayjs().format('YYYY-MM-DD'),
      );
    },
  );
});

describe('复制空运新建表单', () => {
  const staticWaybill = {
    shipperAccount: 'SH',
    shipperText: '发货人',
    consigneeAccount: 'CN',
    consigneeText: '收货人',
    notifyPartyText: '第一通知人',
    secondNotifyPartyText: '第二通知人',
    agentText: '代理',
    agentIataCode: 'AGENT',
    issuedBy: '印发人',
    departureText: '起飞机场',
    routeTo: '中转机场',
    firstCarrier: '航空公司',
    destinationText: '到达机场',
    clauses: '条款',
    transportTerms: '运输条款',
    goodsDescription: '单证货描',
    marks: '唛头',
    carriageValue: { amount: '200' },
    customsValue: { amount: '300' },
    insuranceValue: { amount: '400' },
    rateLines: [{ pieces: '2', rate: '3' }],
    otherCharges: [{ name: 'DOC', amount: '5' }],
    otherChargesText: '费用说明',
    remarks: '备注',
  } satisfies API.AirWaybillContent;
  const oldWaybill = {
    ...staticWaybill,
    flightText: 'OLD-FLIGHT',
    flightDate: oldDate,
    issueDate: oldDate,
    referenceNumber: 'OLD-REFERENCE',
    carrierSignature: 'OLD-SIGNATURE',
  };

  it.each([
    ['air-export', 'HOUSE'],
    ['air-import', 'DIRECT'],
  ] as const)(
    '%s 带入静态运单正文，新建独立主单并清除原有航班与运单号码',
    (kind, documentMode) => {
      const definition = ORDER_KIND_REGISTRY[kind];
      const oldMaster = {
        airlineId: 'line',
        originAirportId: 'origin',
        destinationAirportId: 'destination',
        notes: '主单备注',
      };
      const order = {
        ...oldOrder,
        businessType: definition.businessType,
        airExport: {
          documentMode,
          linkVersion: '8',
          active: false,
          master: {
            id: 'old-master-id',
            version: '3',
            content: {
              ...oldMaster,
              masterNo: 'OLD-MAWB',
              flightNo: 'OLD-FLIGHT',
              etd: oldDate,
              eta: oldDate,
              actualDepartureAt: oldDate,
              actualArrivalAt: oldDate,
              documentCutoffAt: oldDate,
              customsCutoffAt: oldDate,
              waybillContent: oldWaybill,
            },
          },
          house: {
            id: 'old-house-id',
            houseNo: 'OLD-HAWB',
            version: '4',
            status: 'ISSUED',
            content: { ...oldWaybill, shipperText: '分单发货人' },
          },
        },
      };
      const values = buildOrderCopyValues(
        definition,
        order,
        'new-creator',
        personnel,
      );

      expect(values).toMatchObject({
        ...common,
        ...personnelFields,
        airMasterMode: 'NEW',
        airDocumentMode: documentMode,
        airMaster: { ...oldMaster, waybillContent: staticWaybill },
      });
      for (const key of [
        ...commonCleared,
        'airMasterId',
        'airMasterExpectedVersion',
        'airHouseNo',
        'airHouseStatus',
        'airExport',
      ])
        expect(values).not.toHaveProperty(key);
      for (const key of [
        'masterNo',
        'flightNo',
        'etd',
        'eta',
        'actualDepartureAt',
        'actualArrivalAt',
        'documentCutoffAt',
        'customsCutoffAt',
      ])
        expect(values.airMaster).not.toHaveProperty(key);
      if (documentMode === 'HOUSE')
        expect(values.airHouseContent).toMatchObject({
          ...staticWaybill,
          shipperText: '分单发货人',
        });
      else expect(values.airHouseContent).toBeUndefined();
      for (const content of [
        values.airMaster?.waybillContent,
        values.airHouseContent,
      ]) {
        for (const key of [
          'flightText',
          'flightDate',
          'issueDate',
          'referenceNumber',
          'carrierSignature',
        ])
          expect(content?.[key as keyof API.AirWaybillContent]).toBeUndefined();
      }
      expect(values.airMaster?.waybillContent?.otherCharges).not.toBe(
        oldWaybill.otherCharges,
      );
      expect(dayjs(values.orderDate).format('YYYY-MM-DD')).toBe(
        dayjs().format('YYYY-MM-DD'),
      );
    },
  );
});
