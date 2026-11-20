import { requireSuccessfulBillBatch, invoiceRegistrationForBills, withAcceptanceSystemWorkspace, prepareAcceptanceCompany, verifyFeeBillDeletionLifecycle } from './acceptance-finance-fixtures.mjs';

const baseURL = (
  process.env.RONCIN_ACCEPTANCE_BASE_URL || 'http://127.0.0.1:8000'
).replace(/\/$/, '');
const apply = process.argv.includes('--apply');

function requireEnvironment(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

async function readJSON(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${response.url} 返回了非 JSON 响应`);
  }
}

async function login() {
  const response = await fetch(`${baseURL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      username: requireEnvironment('BOOTSTRAP_ADMIN_USERNAME'),
      password: requireEnvironment('BOOTSTRAP_ADMIN_PASSWORD'),
    }),
  });
  const body = await readJSON(response);
  if (!response.ok) {
    throw new Error(
      `管理员登录失败（HTTP ${response.status}）：${body.message || '未知错误'}`,
    );
  }
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .join('; ');
  if (!cookie) throw new Error('管理员登录成功但响应未设置会话 Cookie');
  return cookie;
}

function createClient(cookie) {
  async function raw(path, options = {}) {
    const response = await fetch(`${baseURL}${path}`, {
      ...options,
      headers: {
        cookie,
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    const rotatedCookie = response.headers.getSetCookie().map((value) => value.split(';', 1)[0]).join('; ');
    if (rotatedCookie) cookie = rotatedCookie;
    return { response, body: await readJSON(response) };
  }
  return {
    raw,
    async request(path, options = {}) {
      const result = await raw(path, options);
      if (!result.response.ok) {
        throw new Error(
          `${options.method || 'GET'} ${path} 失败（HTTP ${result.response.status}）：${result.body.message || '未知错误'}`,
        );
      }
      return result.body;
    },
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const cookie = await login();
const client = createClient(cookie);
const { request, raw } = client;
await prepareAcceptanceCompany(request, { allowCreate: apply });
const [me, rules] = await Promise.all([
  request('/api/v1/auth/me'),
  request('/api/v1/master-data/number-rules'),
]);
const billRule = rules.data?.find(
  (item) =>
    item.documentType === 2 || item.documentType === 'DOCUMENT_TYPE_BILL',
);
const batchRule = rules.data?.find(
  (item) =>
    item.documentType === 14 ||
    item.documentType === 'DOCUMENT_TYPE_BILL_BATCH',
);
const writeOffRule = rules.data?.find(
  (item) =>
    item.documentType === 4 || item.documentType === 'DOCUMENT_TYPE_WRITE_OFF',
);
const receiptPaymentRule = rules.data?.find(
  (item) =>
    item.documentType === 5 ||
    item.documentType === 'DOCUMENT_TYPE_RECEIPT_PAYMENT',
);
assert(me.data?.id, '当前登录用户缺少用户编号');
assert(me.data?.currentOrganization?.id, '当前登录用户没有可用组织');
assert(billRule?.enabled, '当前组织没有启用的账单编号规则');
assert(batchRule?.enabled, '当前组织没有启用的账单批次编号规则');
assert(writeOffRule?.enabled, '当前组织没有启用的核销编号规则');
assert(receiptPaymentRule?.enabled, '当前组织没有启用的收付编号规则');

if (!apply) {
  console.log(
    '财务批量转账单验收前置条件检查通过。追加 --apply 执行真实闭环。',
  );
  process.exit(0);
}

const stamp = new Date()
  .toISOString()
  .replace(/[-:.TZ]/g, '')
  .slice(0, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const customerName = `财务验收客户 ${stamp}`;
const customerResponse = await request('/api/v1/partners', {
  method: 'POST',
  body: JSON.stringify({
    code: `ACC-CUST-${stamp}`,
    legalName: customerName,
    unifiedSocialCreditCode: `91310000ACC${stamp.slice(-7)}`,
    registeredAddress: '财务自动验收地址',
    roles: [{ type: 1, enabled: true }],
    contacts: [
      {
        name: '财务验收联系人',
        phone: '13800000000',
        isPrimary: true,
      },
    ],
    aliases: [{ aliasName: `ACC CUSTOMER ${stamp}`, sortOrder: 1 }],
    profile: {
      nameEn: `Acceptance Customer ${stamp}`,
      countryCode: 'CN',
      businessTypes: [1],
      remark: '财务批量转账单自动验收创建',
    },
    assignments: [
      {
        role: 3,
        userId: me.data.id,
        organizationId: me.data.currentOrganization.id,
      },
      {
        role: 4,
        userId: me.data.id,
        organizationId: me.data.currentOrganization.id,
      },
    ],
  }),
});
const customer = customerResponse.data;
assert(customer?.id, '验收客户创建失败');
// 账单必须固化结算账户快照：为客户创建 CNY 应收结算账户。
const accountResponse = await request(`/api/v1/partners/${customer.id}/accounts`, {
  method: 'POST',
  body: JSON.stringify({
    partnerId: customer.id,
    account: {
      name: `验收结算账户${stamp}`,
      accountHolder: customer.legalName,
      currency: 'CNY',
      bankName: '验收银行',
      accountNo: `ACC${stamp}`,
      usage: 1, // PARTNER_ACCOUNT_USAGE_RECEIVABLE
      isDefaultReceivable: true,
      enabled: true,
    },
  }),
});
const settlementAccount = accountResponse.data;
assert(settlementAccount?.id, '验收结算账户创建失败');
// 海运出口订单必须选择船公司并提供主单信息（047b3e79 起为强约束）。
const shippingLineResponse = await withAcceptanceSystemWorkspace(request, () => request('/api/v1/master-data/shipping-lines', {
  method: 'POST',
  body: JSON.stringify({
    scacCode: `A${Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')}`,
    nameZh: `验收船公司${stamp}`,
    nameEn: `Acceptance Carrier ${stamp}`,
    countryCode: 'CN',
  }),
}));
const shippingLine = shippingLineResponse.data;
assert(shippingLine?.id, '验收船公司创建失败');
const orderInput = {
    personnelAssignments: [2, 3, 4].map((role) => ({ userId: me.data.id, role })),
    customerId: customer.id,
    shippingLineId: shippingLine.id,
    seaMasterBill: { masterNo: `ACCMB${stamp}` },
    seaDocument: { documentStructure: 2 }, // SEA_DOCUMENT_STRUCTURE_DIRECT 直单
    businessType: 1,
    tradeDirection: 1,
    tradeTerm: 3,
    paymentTerm: 1,
    shipmentType: 2,
    goodsDescription: '财务批量转账单自动验收货物',
    totalPackages: 2,
    totalGrossWeightKg: 200,
    totalVolumeCbm: 2,
    customerReferenceNo: `ACC-FIN-${stamp}`,
    orderDate: new Date().toISOString(),
    // 显式提供完整航期；出口费用汇率按 ETD 解析，不使用录入日回退。
    etd: new Date().toISOString(),
    eta: new Date(Date.now() + 86_400_000).toISOString(),
  };
const orderResponse = await request('/api/v1/orders', { method: 'POST', body: JSON.stringify(orderInput) });
const order = orderResponse.data;
assert(order?.id && order?.orderNo, '验收订单创建失败');

if (apply) {
  const invoiceRule = rules.data?.find((item) => item.documentType === 11);
  if (invoiceRule && !invoiceRule.enabled) {
    await request(`/api/v1/master-data/number-rules/${invoiceRule.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        id: invoiceRule.id,
        prefix: 'INV',
        dateFormat: 1,
        sequenceLength: 5,
        resetPolicy: 1,
        enabled: true,
      }),
    });
  }

  const createdUnit = await withAcceptanceSystemWorkspace(request, () => request('/api/v1/finance/billing-units', {
    method: 'POST',
    body: JSON.stringify({
      code: `UNIT_AR_${stamp.slice(-6)}`,
      name: '票',
      sortOrder: 1,
      isContainerUnit: false,
    }),
  }));
  const billingUnit = createdUnit.data;
  assert(billingUnit?.id, '应收验收计费单位创建失败');

  const createdService = await request('/api/v1/finance/taxable-services', {
    method: 'POST',
    body: JSON.stringify({
      name: `基础物流服务_${stamp.slice(-6)}`,
      defaultTaxRate: '0.00',
    }),
  });
  const taxableService = createdService.data;
  assert(taxableService?.id, '应收验收应税服务创建失败');

  await request('/api/v1/finance/fee-settings', {
    method: 'POST',
    body: JSON.stringify({
      feeCode: `FEE_AR_${stamp.slice(-6)}`,
      nameZh: '海运运费',
      defaultCurrency: 'CNY',
      billingUnitId: billingUnit.id,
      taxableServiceId: taxableService.id,
      taxRate: '0.00',
      sortOrder: 1,
    }),
  });


}

const options = await request(`/api/v1/orders/${order.id}/fee-options`);
const feeSetting = options.feeSettings?.find(
  (item) => item.id && item.defaultBillingUnitId && item.taxRate != null,
);
const settlementParty = options.settlementParties?.find(
  (item) => item.id === customer.id,
);
assert(feeSetting?.id, '没有可用于验收的启用费用设置');
assert(feeSetting.defaultBillingUnitId, '费用设置缺少默认计费单位');
assert(settlementParty?.id, '费用选项中未返回验收客户');
assert(options.baseCurrency, '费用选项缺少本位币');
assert(
  options.customerId === customer.id &&
    options.customerName === customer.legalName,
  '订单费用选项未返回委托单位名称',
);

const createdFees = [];
for (const [index, price] of ['100.00', '25.00'].entries()) {
  const response = await request(`/api/v1/orders/${order.id}/fees`, {
    method: 'POST',
    body: JSON.stringify({
      orderId: order.id,
      direction: 1,
      settlementPartyId: settlementParty.id,
      quantity: '1',
      unitPrice: price,
      currency: options.baseCurrency,
      feeSettingId: feeSetting.id,
      billingUnitId: feeSetting.defaultBillingUnitId,
      idempotencyKey: `acc-fin-fee-${stamp}-${index}`,
      taxInclusive: true,
      note: '财务批量转账单自动验收',
    }),
  });
  // 费用无独立状态与确认动作：是否建账由有效账单关联（hasActiveBill）表达。
  assert(response.data?.hasActiveBill !== true, '新建费用不应携带有效账单关联');
  createdFees.push(response.data);
}

const feeIds = createdFees.map((fee) => fee.id);
const billLifecycle = await verifyFeeBillDeletionLifecycle(request, raw, {
  organizationId: me.data.currentOrganization.id, orderInput, settlementAccountId: settlementAccount.id, stamp,
  feeInput: { direction: 1, settlementPartyId: settlementParty.id, quantity: '1', unitPrice: '7.25', currency: options.baseCurrency, feeSettingId: feeSetting.id, billingUnitId: feeSetting.defaultBillingUnitId, taxInclusive: true },
});

const progressEnumMap = {
  UNSPECIFIED: 0,
  UNBILLED: 1,
  UNVERIFIED_UNINVOICED: 2,
  INVOICED_UNVERIFIED: 3,
  VERIFIED_UNINVOICED: 4,
  INVOICED_PARTIALLY_VERIFIED: 5,
  PARTIALLY_VERIFIED_UNINVOICED: 6,
  COMPLETED: 7,
};

async function assertFeeFinancialProgress(expected, message) {
  const expectedNum =
    typeof expected === 'number' ? expected : progressEnumMap[expected];
  const expectedStr =
    typeof expected === 'string'
      ? expected
      : Object.keys(progressEnumMap).find(
          (k) => progressEnumMap[k] === expected,
        );
  const ledger = await request(
    `/api/v1/finance/fees?page=1&pageSize=200&keyword=${encodeURIComponent(order.orderNo)}`,
  );
  const currentFees = (ledger.data || []).filter((item) =>
    feeIds.includes(item.id),
  );
  assert(
    currentFees.length === feeIds.length &&
      currentFees.every((item) => item.financialProgress === expectedNum),
    `${message}，实际 ${currentFees.map((item) => item.financialProgress).join(',')}`,
  );
  return currentFees;
}
await assertFeeFinancialProgress('UNBILLED', '费用创建后应为账单未建立');
const feesBeforeBilling = await request(`/api/v1/orders/${order.id}/fees`);
assert(
  feeIds.every(
    (id) =>
      feesBeforeBilling.data?.find((item) => item.id === id)?.hasActiveBill !==
      true,
  ),
  '建账前费用不应投影有效账单关联',
);
const feeLedgerByCustomer = await request(
  `/api/v1/finance/fees?page=1&pageSize=200&customerId=${customer.id}`,
);
const ledgerOrderFees = (feeLedgerByCustomer.data || []).filter(
  (item) => item.orderId === order.id,
);
assert(
  ledgerOrderFees.length === createdFees.length &&
    ledgerOrderFees.every(
      (item) =>
        item.customerId === customer.id &&
        item.customerName === customer.legalName &&
        item.settlementPartyId === settlementParty.id &&
        item.settlementPartyName === customer.legalName,
    ),
  '费用台账未同时返回或按委托单位、结算单位正确筛选',
);
const initialPreview = await request('/api/v1/finance/bill-batches/preview', {
  method: 'POST',
  body: JSON.stringify({
    feeIds,
    groupingPolicy: { mode: 1, splitByOrder: true, splitByTaxRate: true },
    organizationId: me.data.currentOrganization.id,
  }),
});
assert(
  initialPreview.data?.length === 1,
  `同订单同税率费用应拆成 1 组，实际 ${initialPreview.data?.length || 0}`,
);
assert(
  initialPreview.data[0].fees?.length === 2,
  '初次预览分组未包含全部费用',
);
assert(
  initialPreview.data[0].configurationComplete !== true,
  '初次预览未配置账户时应为待补齐状态',
);
assert(initialPreview.data?.every((group) => !group.groupToken), '初次预览不应签发创建令牌');
assert(initialPreview.data?.every((group) => /^\d{4}-\d{2}-\d{2}$/.test(group.billDate || '')), '初次预览必须返回服务端自动创建日期');

const preview = await request('/api/v1/finance/bill-batches/preview', {
  method: 'POST',
  body: JSON.stringify({
    feeIds,
    groupingPolicy: { mode: 1, splitByOrder: true, splitByTaxRate: true },
    organizationId: me.data.currentOrganization.id,
    groupConfigs: initialPreview.data.map((group) => ({
      groupKey: group.groupKey,
      settlementAccountId: settlementAccount.id,
    })),
  }),
});
assert(preview.data?.every((group) => group.groupToken), '配置结算账户后预览未签发创建令牌');

const createBody = (idempotencyKey) => ({
  groupingPolicy: { mode: 1, splitByOrder: true, splitByTaxRate: true },
  organizationId: me.data.currentOrganization.id,
  idempotencyKey,
  groups: preview.data.map((group) => ({
    groupKey: group.groupKey,
    groupToken: group.groupToken,
    feeIds: (group.fees || []).map((item) => item.id),
    statementTitle: customer.legalName,
    paymentTermsDays: 30,
    settlementAccountId: settlementAccount.id,
    note: '财务批量转账单自动验收',
  })),
});
const sharedKey = `acc-fin-batch-${stamp}-shared`;
const concurrentRetries = await Promise.all([
  raw('/api/v1/finance/bill-batches', {
    method: 'POST',
    body: JSON.stringify(createBody(sharedKey)),
  }),
  raw('/api/v1/finance/bill-batches', {
    method: 'POST',
    body: JSON.stringify(createBody(sharedKey)),
  }),
]);
assert(
  concurrentRetries.every((item) => item.response.ok),
  '相同幂等键的并发请求必须全部重放为成功响应',
);
const batch = requireSuccessfulBillBatch(concurrentRetries[0].body, preview.data.length);
requireSuccessfulBillBatch(concurrentRetries[1].body, preview.data.length);
assert(
  concurrentRetries[1].body.data?.id === batch?.id,
  '相同幂等键的并发请求未返回同一个批次',
);
assert(batch?.id && batch?.batchNo, '批量建单响应缺少批次信息');
assert(batch.bills?.length === 1, '批量建单结果账单数不正确');
assert(batch.bills[0].lines?.length === 2, '账单未固化两条费用明细');
assert(batch.bills[0].billDate === preview.data[0].billDate, '账单创建日期必须与服务端预览日期一致');

const idempotentRetry = await request('/api/v1/finance/bill-batches', {
  method: 'POST',
  body: JSON.stringify(createBody(sharedKey)),
});
requireSuccessfulBillBatch(idempotentRetry, preview.data.length);
assert(idempotentRetry.data?.id === batch.id, '相同幂等请求未返回原批次');

const competingKey = await raw('/api/v1/finance/bill-batches', {
  method: 'POST',
  body: JSON.stringify(createBody(`acc-fin-batch-${stamp}-competing`)),
});
assert(
  competingKey.response.status === 200 && competingKey.body.results?.every((group) => group.success !== true && group.error),
  '不同幂等键重复占用同一费用必须逐组返回冲突',
);

const confirmedBatch = { data: batch };
assert(batch.bills.every((bill) => bill.status === 2), '创建账单应直接为已确认');
const feesAfterBilling = await request(`/api/v1/orders/${order.id}/fees`);
assert(
  feeIds.every(
    (id) =>
      feesAfterBilling.data?.find((item) => item.id === id)?.hasActiveBill ===
      true,
  ),
  '建账确认后费用应投影有效账单关联',
);
await assertFeeFinancialProgress(
  'UNVERIFIED_UNINVOICED',
  '账单确认后应为未核销未开票',
);

let profile;
const profileResponse = await request(
  `/api/v1/partners/${customer.id}/invoice-profiles`,
);
profile = (profileResponse.data || []).find((item) => item.enabled);
if (!profile) {
  const saved = await request(
    `/api/v1/partners/${customer.id}/invoice-profiles`,
    {
      method: 'POST',
      body: JSON.stringify({
        partnerId: customer.id,
        invoiceTitle: customer.legalName,
        taxpayerIdentificationNo:
          customer.unifiedSocialCreditCode || `91310000ACC${stamp}`,
        registeredAddress: customer.registeredAddress || '',
        registeredPhone: '',
        bankName: '',
        bankAccount: '',
        defaultInvoiceType: 'DIGITAL_NORMAL',
        isDefault: true,
      }),
    },
  );
  profile = saved.data;
}
assert(
  profile?.invoiceTitle && profile?.taxpayerIdentificationNo,
  '开票资料不完整',
);
const primaryProfile = profile;

const secondaryProfileResponse = await request(
  `/api/v1/partners/${customer.id}/invoice-profiles`,
  {
    method: 'POST',
    body: JSON.stringify({
      partnerId: customer.id,
      invoiceTitle: `${customer.legalName} 验收抬头 ${stamp}`,
      taxpayerIdentificationNo: profile.taxpayerIdentificationNo,
      registeredAddress: customer.registeredAddress || '',
      registeredPhone: '',
      bankName: '',
      bankAccount: '',
      defaultInvoiceType: 'DIGITAL_NORMAL',
      isDefault: false,
    }),
  },
);
const createdSecondaryProfile = secondaryProfileResponse.data;
const updatedSecondaryProfileResponse = await request(
  `/api/v1/partners/${customer.id}/invoice-profiles/${createdSecondaryProfile.id}`,
  {
    method: 'PUT',
    body: JSON.stringify({
      partnerId: customer.id,
      id: createdSecondaryProfile.id,
      invoiceTitle: createdSecondaryProfile.invoiceTitle,
      taxpayerIdentificationNo:
        createdSecondaryProfile.taxpayerIdentificationNo,
      registeredAddress: createdSecondaryProfile.registeredAddress || '',
      registeredPhone: createdSecondaryProfile.registeredPhone || '',
      bankName: createdSecondaryProfile.bankName || '',
      bankAccount: createdSecondaryProfile.bankAccount || '',
      defaultInvoiceType: createdSecondaryProfile.defaultInvoiceType,
      isDefault: true,
      enabled: true,
      expectedVersion: createdSecondaryProfile.version,
    }),
  },
);
const secondaryProfile = updatedSecondaryProfileResponse.data;
const profilesAfterCreate = await request(
  `/api/v1/partners/${customer.id}/invoice-profiles`,
);
const enabledProfiles = (profilesAfterCreate.data || []).filter(
  (item) => item.enabled,
);
assert(enabledProfiles.length >= 2, '同一客户未能保存多套开票抬头');
assert(
  enabledProfiles.filter((item) => item.isDefault).length === 1,
  '同一客户的默认开票抬头不是唯一项',
);
assert(secondaryProfile.isDefault, '新指定的默认开票抬头未生效');
const removeDefaultResult = await raw(
  `/api/v1/partners/${customer.id}/invoice-profiles/${secondaryProfile.id}`,
  {
    method: 'PUT',
    body: JSON.stringify({
      partnerId: customer.id,
      id: secondaryProfile.id,
      invoiceTitle: secondaryProfile.invoiceTitle,
      taxpayerIdentificationNo: secondaryProfile.taxpayerIdentificationNo,
      registeredAddress: secondaryProfile.registeredAddress || '',
      registeredPhone: secondaryProfile.registeredPhone || '',
      bankName: secondaryProfile.bankName || '',
      bankAccount: secondaryProfile.bankAccount || '',
      defaultInvoiceType: secondaryProfile.defaultInvoiceType,
      isDefault: false,
      enabled: true,
      expectedVersion: secondaryProfile.version,
    }),
  },
);
assert(
  removeDefaultResult.response.status === 409,
  `存在启用抬头时不应允许取消唯一默认抬头，实际 HTTP ${removeDefaultResult.response.status}：${removeDefaultResult.body.message || '无错误消息'}`,
);
assert(
  removeDefaultResult.body.reason ===
    'PARTNER_INVOICE_PROFILE_DEFAULT_REQUIRED',
  '取消唯一默认抬头未返回明确业务错误',
);
profile = enabledProfiles.find((item) => item.id === primaryProfile.id);
assert(profile && !profile.isDefault, '原默认抬头未正确切换为非默认抬头');

const invoiceResponse = await request('/api/v1/finance/invoices/register', {
  method: 'POST', body: JSON.stringify({ idempotencyKey: `acc-fin-invoice-${stamp}`, records: [invoiceRegistrationForBills(confirmedBatch.data.bills, { invoiceProfileId: profile.id, invoiceType: 'DIGITAL_NORMAL', taxInvoiceNo: `ACC-TAX-${stamp}`, invoiceDate: today, note: '财务批量转账单自动验收' })] }),
});
const invoice = invoiceResponse.data?.[0];
assert(invoice?.id && invoice?.recordNo, '创建开票记录失败');
assert(invoice.invoiceTitle === profile.invoiceTitle, '发票未固化开票抬头快照');
assert(
  invoice.taxpayerIdentificationNo === profile.taxpayerIdentificationNo,
  '发票未固化纳税人识别号快照',
);
assert(invoice.lines?.length >= 1, '发票未按费用项目和税率生成税务明细');
assert(
  invoice.lines.every(
    (line) => line.taxRate != null && Number(line.sourceLineCount) > 0,
  ),
  '发票税务明细缺少税率或来源行数',
);

const detail = await request(`/api/v1/finance/invoices/${invoice.id}`);
assert(
  detail.data?.lines?.length === invoice.lines.length,
  '开票详情未回显税务明细',
);
const issuedInvoiceResponse = { data: invoice };
assert(invoice.status === 2, '发票登记必须直接形成有效开票事实');
await assertFeeFinancialProgress(
  'INVOICED_UNVERIFIED',
  '登记发票后应为已开票未核销',
);

const confirmedBill = confirmedBatch.data.bills[0];
assert(
  confirmedBill.totalAmount === '125.00000000',
  `验收账单金额应为 125.00000000，实际 ${confirmedBill.totalAmount}`,
);
const cashflowBody = (amount, idempotencyKey) => ({
  organizationId: me.data.currentOrganization.id,
  direction: 'RECEIVABLE',
  settlementPartyId: customer.id,
  currency: confirmedBill.currency,
  amount,
  exchangeRate: '1',
  baseCurrency: confirmedBill.baseCurrency,
  transactionDate: today,
  ourAccount: '验收基本户',
  counterpartyAccount: '验收客户账户',
  paymentMethod: '银行转账',
  bankReferenceNo: `ACC-BANK-${stamp}-${amount}`,
  note: '财务资金核销自动验收',
  idempotencyKey,
});
const sharedCashflowKey = `acc-fin-cashflow-${stamp}-shared`;
const concurrentCashflows = await Promise.all([
  raw('/api/v1/finance/cashflows', {
    method: 'POST',
    body: JSON.stringify(cashflowBody('40.00000000', sharedCashflowKey)),
  }),
  raw('/api/v1/finance/cashflows', {
    method: 'POST',
    body: JSON.stringify(cashflowBody('40.00000000', sharedCashflowKey)),
  }),
]);
assert(
  concurrentCashflows.every((item) => item.response.ok),
  '相同幂等键的并发收款请求必须全部重放为成功响应',
);
assert(
  concurrentCashflows[0].body.data?.id === concurrentCashflows[1].body.data?.id,
  '相同幂等键的并发收款请求未返回同一资金流水',
);
const cashflowA = concurrentCashflows[0].body.data;
const cashflowBResponse = await request('/api/v1/finance/cashflows', {
  method: 'POST',
  body: JSON.stringify(
    cashflowBody('85.00000000', `acc-fin-cashflow-${stamp}-b`),
  ),
});
const cashflowB = cashflowBResponse.data;
const filteredCashflows = await request(
  `/api/v1/finance/cashflows?page=1&pageSize=200&direction=RECEIVABLE&settlementPartyId=${customer.id}&currency=${confirmedBill.currency}`,
);
assert(
  [cashflowA.id, cashflowB.id].every((id) =>
    filteredCashflows.data.some((item) => item.id === id),
  ),
  '核销候选条件未返回刚保存的资金流水',
);
assert(
  filteredCashflows.data.every(
    (item) =>
      item.direction === 'RECEIVABLE' &&
      item.settlementPartyId === customer.id &&
      item.currency === confirmedBill.currency,
  ),
  '资金流水候选接口未按方向、结算单位和币种隔离',
);

const verificationBody = (cashflowId, amount, idempotencyKey) => ({
  allocations: [{ cashflowId, billId: confirmedBill.id, amount }],
  verificationDate: today,
  note: '财务资金核销自动验收',
  idempotencyKey,
});
const sharedVerificationKey = `acc-fin-verification-${stamp}-shared`;
const concurrentVerifications = await Promise.all([
  raw('/api/v1/finance/verifications', {
    method: 'POST',
    body: JSON.stringify(
      verificationBody(
        cashflowA.id,
        '40.00000000',
        sharedVerificationKey,
      ),
    ),
  }),
  raw('/api/v1/finance/verifications', {
    method: 'POST',
    body: JSON.stringify(
      verificationBody(
        cashflowA.id,
        '40.00000000',
        sharedVerificationKey,
      ),
    ),
  }),
]);
assert(
  concurrentVerifications.every((item) => item.response.ok),
  '相同幂等键的并发核销请求必须全部重放为成功响应',
);
assert(
  concurrentVerifications[0].body.data?.id ===
    concurrentVerifications[1].body.data?.id,
  '相同幂等键的并发核销请求未返回同一核销记录',
);
const verificationA = concurrentVerifications[0].body.data;
await assertFeeFinancialProgress(
  'INVOICED_PARTIALLY_VERIFIED',
  '首笔部分核销后应为已开票部分核销',
);

const commissionRuleResponse = await request(
  '/api/v1/finance/commission-rules',
  {
    method: 'POST',
    body: JSON.stringify({
      organizationId: me.data.currentOrganization.id,
      rule: {
        name: `ACC-COMMISSION-${stamp}`,
        personnelRole: 'SALES',
        employeeIds: [me.data.id],
        calculationBasis: 'REALIZED_PROFIT',
        ratePercent: '10',
        effectiveFrom: today,
        effectiveTo: today,
        enabled: true,
        note: '提成可解释化自动验收',
      },
    }),
  },
);
assert(commissionRuleResponse.data?.id, '创建提成方案失败');
const monthlyEstimate = (await request('/api/v1/workbench/commission-estimate')).data;
const monthlyLine = monthlyEstimate.lines?.find((line) => line.orderId === order.id);
assert(monthlyLine?.commissionAmount === '4.00000000', '40 元回款按 10% 应累计 4 元提成');
const orderLockBeforeDelete = await request(`/api/v1/orders/${order.id}/lock-state`);

const overAllocated = await raw('/api/v1/finance/verifications', {
  method: 'POST',
  body: JSON.stringify(
    verificationBody(
      cashflowB.id,
      '85.00000001',
      `acc-fin-verification-${stamp}-over`,
    ),
  ),
});
assert(
  overAllocated.response.status === 409 &&
    overAllocated.body.reason === 'FINANCE_VERIFICATION_BALANCE',
  '超过资金余额的核销必须返回明确余额冲突',
);

const verificationBResponse = await request('/api/v1/finance/verifications', {
  method: 'POST',
  body: JSON.stringify(
    verificationBody(
      cashflowB.id,
      '85.00000000',
      `acc-fin-verification-${stamp}-b`,
    ),
  ),
});
const verificationB = verificationBResponse.data;
await assertFeeFinancialProgress(
  'COMPLETED',
  '账单全额核销且已开票后应为已完成',
);

const balancesAfterFullVerification = await Promise.all([
  request(
    '/api/v1/finance/cashflows?page=1&pageSize=200',
  ),
  request(
    '/api/v1/finance/bills?page=1&pageSize=200&status=FINANCE_BILL_STATUS_CONFIRMED',
  ),
]);
const cashflowsAfterFullVerification = balancesAfterFullVerification[0].data;
const billsAfterFullVerification = balancesAfterFullVerification[1].data;
assert(
  [cashflowA.id, cashflowB.id].every(
    (id) =>
      cashflowsAfterFullVerification.find((item) => item.id === id)
        ?.unverifiedAmount === '0.00000000',
  ),
  '两笔资金完成核销后仍存在未核销余额',
);
assert(
  billsAfterFullVerification.find((item) => item.id === confirmedBill.id)
    ?.unverifiedAmount === '0.00000000',
  '账单完成核销后仍存在未核销余额',
);

const deleteAllocatedCashflow = await raw(
  `/api/v1/finance/cashflows/${cashflowB.id}?expectedVersion=${cashflowB.version}`,
  { method: 'DELETE' },
);
assert(
  deleteAllocatedCashflow.response.status === 409 &&
    deleteAllocatedCashflow.body.reason === 'FINANCE_CASHFLOW_DELETE_BLOCKED',
  '核销引用应阻止删除流水',
);
const deleteOlderVerification = await raw(
  `/api/v1/finance/verifications/${verificationA.id}?expectedVersion=${verificationA.version}`,
  { method: 'DELETE' },
);
assert(
  deleteOlderVerification.response.status === 409 &&
    deleteOlderVerification.body.reason === 'FINANCE_VERIFICATION_DELETE_BLOCKED',
  '同账单较早的核销必须等待后续结算删除',
);
await request(`/api/v1/finance/verifications/${verificationB.id}?expectedVersion=${verificationB.version}`, { method: 'DELETE' });
await assertFeeFinancialProgress('INVOICED_PARTIALLY_VERIFIED', '删除后续核销后恢复部分核销');
await request(`/api/v1/finance/cashflows/${cashflowB.id}?expectedVersion=${cashflowB.version}`, { method: 'DELETE' });
await request(`/api/v1/finance/verifications/${verificationA.id}?expectedVersion=${verificationA.version}`, { method: 'DELETE' });
const estimateAfterDelete = (await request('/api/v1/workbench/commission-estimate')).data;
assert(!estimateAfterDelete.lines?.some((line) => line.orderId === order.id), '删完未申请的回款后预估订单差额归零');
const orderLockAfterDelete = await request(`/api/v1/orders/${order.id}/lock-state`);
assert(
  orderLockAfterDelete.data?.orderId === order.id &&
    orderLockAfterDelete.data.isLocked !== true &&
    (orderLockAfterDelete.data.lockGeneration ?? '0') === (orderLockBeforeDelete.data.lockGeneration ?? '0'),
  '删除核销保持人工审核锁与锁周期',
);
await assertFeeFinancialProgress(
  'INVOICED_UNVERIFIED',
  '全部删除核销后应恢复为已开票未核销',
);
const balancesAfterDelete = await Promise.all([
  request('/api/v1/finance/cashflows?page=1&pageSize=200'),
  request(
    '/api/v1/finance/bills?page=1&pageSize=200&status=FINANCE_BILL_STATUS_CONFIRMED',
  ),
]);
assert(
  balancesAfterDelete[0].data.find((item) => item.id === cashflowA.id)
    ?.unverifiedAmount === '40.00000000',
  '删除核销后资金余额未恢复',
);
assert(
  balancesAfterDelete[1].data.find((item) => item.id === confirmedBill.id)
    ?.unverifiedAmount === '125.00000000',
  '全部删除核销后账单余额未恢复',
);

console.log('费用、账单、开票、收付、核销、提成预估与倒序删除真实 API 闭环验收通过。');
console.log(
  JSON.stringify(
    {
      orderNo: order.orderNo,
      feeCount: feeIds.length,
      feeCustomerAndSettlementPartyVerified: true,
      feeFinancialProgressVerified: true,
      previewGroupCount: preview.data.length,
      batchNo: batch.batchNo,
      billNos: confirmedBatch.data.bills.map((bill) => bill.billNo),
      invoiceRecordNo: invoice.recordNo,
      invoiceLineCount: invoice.lines.length,
      invoiceProfileCount: enabledProfiles.length,
      selectedNonDefaultProfile: !profile.isDefault,
      concurrentIdempotentReplayVerified: true,
      competingKeyConflictVerified: true,
      idempotentRetryVerified: true,
      defaultProfileProtectionVerified: true,
      billLifecycle,
      cashflowNos: [cashflowA.flowNo, cashflowB.flowNo],
      verificationNos: [
        verificationA.verificationNo,
        verificationB.verificationNo,
      ],
      cashflowConcurrentIdempotencyVerified: true,
      verificationConcurrentIdempotencyVerified: true,
      monthlyCommissionEstimate: monthlyLine.commissionAmount,
      settlementDeleteOrderVerified: true,
      cashflowDependencyVerified: true,
      overAllocationRejected: true,
      reverseBalanceRecoveryVerified: true,
      cashflowCandidateFilterVerified: true,
    },
    null,
    2,
  ),
);
