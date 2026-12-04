import { renderWithDataRouter } from '@root/tests/renderWithApp';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import { Form, Input } from 'antd';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getFormDraftKey, hasFormDraft } from '@/components/layout/formDraft';
import { _clearAllTabCloseGuards } from '@/components/layout/tabCloseGuard';
import {
  AuthOrganizationKind,
  OrderBusinessType,
  OrderPersonnelRole,
  SeaDocumentStructure,
  SeaHouseBillIssuerSource,
} from '@/enums.generated';
import { history } from '@/router/history';
import { orderPersonnelServiceListPersonnel } from '@/services/roncin/orderPersonnelService';
import {
  orderServiceCreateOrder,
  orderServiceGetOrder,
} from '@/services/roncin/orderService';
import { seaDocumentServiceGetSeaOrderDocuments } from '@/services/roncin/seaDocumentService';
import NewOrderPage from './new';
import type { CreateOrderFormValues } from './order-kinds/form-values';
import { ORDER_KIND_REGISTRY } from './order-kinds/registry';

vi.mock('@/router/history', () => ({ history: { push: vi.fn() } }));
vi.mock('@/services/roncin/orderService', () => ({
  orderServiceGetOrder: vi.fn(),
  orderServiceCreateOrder: vi.fn(),
}));
vi.mock('@/services/roncin/orderPersonnelService', () => ({
  orderPersonnelServiceListPersonnel: vi.fn(),
}));
vi.mock('@/services/roncin/seaDocumentService', () => ({
  seaDocumentServiceGetSeaOrderDocuments: vi.fn(),
}));
vi.mock('./use-order-create-options', () => {
  const options = {
    loading: false,
    error: null,
    retry: vi.fn(),
    cargoCategoryOptions: [],
    locationOptions: [],
    searchLocations: vi.fn().mockResolvedValue([]),
    currencyOptions: [],
    containerSpecOptions: [],
    personnelOptions: [],
  };
  return { useOrderCreateOptions: () => options };
});
vi.mock('./components/OrderPageHeader', () => ({
  default: ({ actions }: { actions?: React.ReactNode }) => <div>{actions}</div>,
}));

const getOrder = vi.mocked(orderServiceGetOrder);
const getSeaDocuments = vi.mocked(seaDocumentServiceGetSeaOrderDocuments);
const getPersonnel = vi.mocked(orderPersonnelServiceListPersonnel);
const createOrder = vi.mocked(orderServiceCreateOrder);
const sourcePath = '/orders/sea-export/new?copyFromOrderId=source';
const order: API.Order = {
  id: 'source',
  orderNo: 'SE-SOURCE',
  organizationId: 'org',
  businessType: OrderBusinessType.BUSINESS_TYPE_SE,
  customerId: '源客户',
  paymentTerm: 2,
  shippingLineId: '源船司',
  shippingAgentId: 'shipping-agent',
  bookingNo: 'OLD-BOOKING',
  customerReferenceNo: 'OLD-CUSTOMER-REF',
  internalReferenceNo: 'OLD-INTERNAL-REF',
  vesselVoyage: '旧船舶/旧航次',
  goodsDescription: '源货物',
  containerRequests: [
    { id: 'old-container-request', containerSpecId: '40HC', quantity: 2 },
  ],
};
const seaDocuments: API.SeaOrderDocuments = {
  orderId: 'source',
  documentStructure: SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_HOUSE,
  masterBill: { masterNo: 'OLD-MBL', content: { shipperText: '主单发货人' } },
  houseBill: {
    id: 'old-hbl',
    houseNo: 'OLD-HBL',
    issuerSource:
      SeaHouseBillIssuerSource.SEA_HOUSE_BILL_ISSUER_SOURCE_SELF_ORGANIZATION,
    content: { goodsDescriptionText: '分单货描' },
    printDetails: { containersText: 'OLD-CONTAINER' },
  },
};

const formFields = [
  ['customerId', '客户'],
  ['goodsDescription', '货物'],
  ['shippingLineId', '船公司'],
  ['bookingNo', '订舱号'],
  ['customerReferenceNo', '客户业务编号'],
  ['internalReferenceNo', '内部业务编号'],
  ['vesselName', '船名'],
  ['voyageNo', '航次'],
  ['seaMasterBillMasterNo', '主单号'],
  [['seaMasterBillContent', 'shipperText'], '主单发货人'],
  [['seaHouseBill', 'houseNo'], '分单号'],
  [['seaHouseBill', 'content', 'goodsDescriptionText'], '分单正文'],
  ['creatorUserId', '创建人'],
  ['salesUserId', '业务员'],
] satisfies Array<[keyof CreateOrderFormValues | string[], string]>;

function mount({
  permission = ['create', 'read', 'personnel.read'],
  path = sourcePath,
  company = true,
  kind = 'se',
}: {
  permission?: string[];
  path?: string;
  company?: boolean;
  kind?: 'se' | 'ae';
} = {}) {
  return renderWithDataRouter(
    <Routes>
      <Route path="/orders/:kind/new" element={<NewOrderPage />} />
    </Routes>,
    {
      user: {
        id: 'current-user',
        username: 'operator',
        currentOrganization: {
          id: 'org',
          kind: company
            ? AuthOrganizationKind.ORGANIZATION_KIND_COMPANY
            : AuthOrganizationKind.ORGANIZATION_KIND_SYSTEM,
        },
        permissionCapabilities: permission.map((operation) => ({
          key: `business.order.${kind}.${operation}`,
          dataScope: 'organization',
        })),
      },
      routerProps: { initialEntries: [path] },
    },
  );
}

const field = (name: string) => screen.getByRole('textbox', { name });
const copyAlert =
  '已从订单 SE-SOURCE 复制基础资料，请补充主单号、分单号（如适用）、船期/航班及业务编号后提交。';

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  _clearAllTabCloseGuards();
  getOrder.mockResolvedValue({ data: order });
  getSeaDocuments.mockResolvedValue({ data: seaDocuments });
  getPersonnel.mockResolvedValue({
    data: [
      {
        role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_CREATOR,
        userId: 'old-creator',
      },
      {
        role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_SALES,
        userId: 'sales-user',
      },
    ],
  });
  createOrder.mockResolvedValue({ data: { id: 'new-order' } });
  // 保留实际模板、表单、草稿与请求载荷适配，仅缩小渲染字段树。
  vi.spyOn(
    ORDER_KIND_REGISTRY['sea-export'].form,
    'buildSections',
  ).mockImplementation(() => [
    {
      key: 'order-data',
      title: '建单资料',
      content: formFields.map(([name, label]) => (
        <Form.Item key={label} name={name} label={label}>
          <Input />
        </Form.Item>
      )),
    },
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  _clearAllTabCloseGuards();
});

describe('复制订单新建', () => {
  it('预填静态资料并提示补录，提交新海运主分单后清除复制草稿', async () => {
    mount();
    expect(screen.getByText('正在读取复制来源订单...')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(await screen.findByText(copyAlert)).toBeInTheDocument();
    expect(field('客户')).toHaveValue('源客户');
    expect(field('货物')).toHaveValue('源货物');
    expect(field('船公司')).toHaveValue('源船司');
    expect(field('主单发货人')).toHaveValue('主单发货人');
    expect(field('分单正文')).toHaveValue('分单货描');
    expect(field('创建人')).toHaveValue('current-user');
    expect(field('业务员')).toHaveValue('sales-user');
    for (const name of [
      '主单号',
      '分单号',
      '订舱号',
      '客户业务编号',
      '内部业务编号',
      '船名',
      '航次',
    ]) {
      expect(field(name)).toHaveValue('');
    }

    fireEvent.change(field('主单号'), { target: { value: 'NEW-MBL' } });
    fireEvent.change(field('分单号'), { target: { value: 'NEW-HBL' } });
    fireEvent.change(field('客户业务编号'), { target: { value: 'NEW-REF' } });
    const draftKey = getFormDraftKey(
      '/orders/sea-export/new',
      sourcePath,
      'current-user:org',
    );
    expect(hasFormDraft(draftKey)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /创建订单/ }));

    await waitFor(() =>
      expect(history.push).toHaveBeenCalledWith('/orders/sea-export/new-order'),
    );
    expect(getSeaDocuments).toHaveBeenCalledWith(
      { orderId: 'source' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(getPersonnel).toHaveBeenCalledWith(
      { orderId: 'source' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(createOrder).toHaveBeenCalledOnce();
    const [payload] = createOrder.mock.calls[0];
    expect(payload).toMatchObject({
      customerId: '源客户',
      businessType: OrderBusinessType.BUSINESS_TYPE_SE,
      paymentTerm: 2,
      goodsDescription: '源货物',
      customerReferenceNo: 'NEW-REF',
      shippingLineId: '源船司',
      idempotencyKey: expect.any(String),
      seaMasterBill: { masterNo: 'NEW-MBL' },
      seaDocument: {
        documentStructure: SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_HOUSE,
        masterBillContent: { shipperText: '主单发货人' },
        houseBill: {
          houseNo: 'NEW-HBL',
          content: { goodsDescriptionText: '分单货描' },
        },
      },
      personnelAssignments: [
        {
          role: OrderPersonnelRole.ORDER_PERSONNEL_ROLE_SALES,
          userId: 'sales-user',
        },
      ],
    });
    expect(payload.bookingNo).toBeUndefined();
    expect(payload.seaDocument?.houseBill?.id).toBeUndefined();
    expect(payload.seaDocument?.houseBill?.printDetails).toBeUndefined();
    expect(payload.seaMasterBill?.candidateId).toBeUndefined();
    expect(hasFormDraft(draftKey)).toBe(false);
  });

  it('海运单证读取失败时显示重试，重试成功后恢复完整预填', async () => {
    getSeaDocuments.mockRejectedValueOnce(new Error('海运单证暂不可用'));
    mount();
    await screen.findByText('复制来源订单加载失败');
    expect(screen.getByText('海运单证暂不可用')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新加载来源订单' }));
    await screen.findByText(copyAlert);
    expect(field('分单正文')).toHaveValue('分单货描');
    expect(getSeaDocuments).toHaveBeenCalledTimes(2);
  });

  it('空运复制提交独立新主单，未打开的分单正文仍随新单保存', async () => {
    getOrder.mockResolvedValue({
      data: {
        ...order,
        orderNo: 'AE-SOURCE',
        businessType: OrderBusinessType.BUSINESS_TYPE_AE,
        airExport: {
          documentMode: 'HOUSE',
          master: {
            id: 'old-air-master',
            version: '9',
            content: {
              airlineId: 'airline',
              originAirportId: 'origin',
              destinationAirportId: 'destination',
              masterNo: 'OLD-MAWB',
              flightNo: 'OLD-FLIGHT',
              waybillContent: {
                shipperText: '主运单发货人',
                flightText: '旧航班印字',
              },
            },
          },
          house: {
            id: 'old-air-house',
            houseNo: 'OLD-HAWB',
            status: 'ISSUED',
            content: { remarks: '分运单备注' },
          },
        },
      },
    });
    vi.spyOn(
      ORDER_KIND_REGISTRY['air-export'].form,
      'buildSections',
    ).mockReturnValue([
      {
        key: 'air-data',
        title: '空运资料',
        content: (
          <>
            <Form.Item name={['airMaster', 'masterNo']} label="主运单号">
              <Input />
            </Form.Item>
            <Form.Item name={['airMaster', 'flightNo']} label="航班号">
              <Input />
            </Form.Item>
            <Form.Item name="airHouseNo" label="分运单号">
              <Input />
            </Form.Item>
          </>
        ),
      },
    ]);
    mount({
      path: '/orders/air-export/new?copyFromOrderId=source',
      kind: 'ae',
    });
    await screen.findByText(/已从订单 AE-SOURCE 复制基础资料/);
    for (const name of ['主运单号', '航班号', '分运单号']) {
      expect(field(name)).toHaveValue('');
    }
    fireEvent.change(field('主运单号'), { target: { value: 'NEW-MAWB' } });
    fireEvent.change(field('分运单号'), { target: { value: 'NEW-HAWB' } });
    fireEvent.click(screen.getByRole('button', { name: /创建订单/ }));
    await waitFor(() =>
      expect(history.push).toHaveBeenCalledWith('/orders/air-export/new-order'),
    );

    expect(getSeaDocuments).not.toHaveBeenCalled();
    const [payload] = createOrder.mock.calls[0];
    expect(payload).toMatchObject({
      customerId: '源客户',
      shippingAgentId: 'shipping-agent',
      businessType: OrderBusinessType.BUSINESS_TYPE_AE,
      idempotencyKey: expect.any(String),
      airExport: {
        documentMode: 'HOUSE',
        master: {
          masterNo: 'NEW-MAWB',
          airlineId: 'airline',
          originAirportId: 'origin',
          destinationAirportId: 'destination',
          waybillContent: { shipperText: '主运单发货人' },
        },
        house: { houseNo: 'NEW-HAWB', content: { remarks: '分运单备注' } },
      },
    });
    expect(payload.airExport?.masterWaybillId).toBeUndefined();
    expect(payload.airExport?.expectedMasterVersion).toBeUndefined();
    expect(payload.airExport?.master?.flightNo).toBeUndefined();
    expect(
      payload.airExport?.master?.waybillContent?.flightText,
    ).toBeUndefined();
    expect(payload.airExport?.house?.status).toBeUndefined();
  });

  it('没有人员读取权限时仍可复制，且不请求来源人员', async () => {
    mount({ permission: ['create', 'read'] });
    await screen.findByText(copyAlert);
    expect(field('业务员')).toHaveValue('');
    expect(field('创建人')).toHaveValue('current-user');
    expect(getPersonnel).not.toHaveBeenCalled();
  });

  it('缓存后台重查成功后保留用户输入与首次读取的资料', async () => {
    const { queryClient } = mount();
    await screen.findByText(copyAlert);
    fireEvent.change(field('货物'), { target: { value: '本次编辑的货物' } });
    getOrder.mockResolvedValue({
      data: {
        ...order,
        orderNo: 'SE-NEW-SOURCE',
        customerId: '后台改变的客户',
      },
    });
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: ['orders', 'copy-create-source'],
      });
    });
    expect(getOrder).toHaveBeenCalledTimes(2);
    expect(screen.getByText(copyAlert)).toBeInTheDocument();
    expect(field('客户')).toHaveValue('源客户');
    expect(field('货物')).toHaveValue('本次编辑的货物');
  });

  it.each([
    { permission: ['read'], title: '无权新建此类订单' },
    { permission: ['create'], title: '无权在当前公司读取来源订单并复制新建' },
    { company: false, title: '无权新建此类订单' },
    { path: `${sourcePath}&sourceOrderId=source`, title: '无法复制订单新建' },
  ])('在无权操作或参数无效时拦截请求 %o', ({ title, ...options }) => {
    mount(options);
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(getOrder).not.toHaveBeenCalled();
    expect(getSeaDocuments).not.toHaveBeenCalled();
    expect(getPersonnel).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
