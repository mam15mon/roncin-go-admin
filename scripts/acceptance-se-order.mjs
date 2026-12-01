import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  invoiceRegistrationForBills,
  requireSuccessfulBillBatch,
} from './acceptance-finance-fixtures.mjs';
import { withDisposablePostgres } from './run-acceptance-se-order-disposable.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const stamp = randomBytes(5).toString('hex').toUpperCase();
const currency = 'CNY';
const zero = '0.00000000';
const one = '1.00000000';
const orderPermission = (operation) => `business.order.se.${operation}`;
const financePermission = (operation) => `system.finance.${operation}`;
const operations = [
  'read', 'create', 'update', 'transition', 'personnel.read', 'cargo_item.create', 'fee.create', 'fee.update',
].map(orderPermission);
const review = [orderPermission('lock')];
const finance = [
  'fee.read', 'bill.create', 'invoice.create', 'invoice.exempt', 'cashflow.create',
  'verification.create', 'commission.configure', 'commission.manage',
].map(financePermission);
const outsidePermissions = [
  ...['read', 'update', 'fee.create'].map(orderPermission),
  ...[
    'fee.read', 'bill.update', 'invoice.update', 'invoice.exempt', 'cashflow.update',
    'verification.delete', 'commission.manage',
  ].map(financePermission),
];

function git(...args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trimEnd();
}

function client(baseURL, signal) {
  const cookies = new Map();
  async function raw(path, method = 'GET', body) {
    const response = await fetch(`${baseURL}${path}`, {
      method,
      redirect: 'error',
      headers: {
        Cookie: [...cookies.values()].join('; '),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(';', 1)[0];
      cookies.set(pair.slice(0, pair.indexOf('=')), pair);
    }
    return { status: response.status, ok: response.ok, body: await response.json() };
  }
  async function request(path, method, body) {
    const response = await raw(path, method, body);
    assert(response.ok && response.body.success === true,
      `${method ?? 'GET'} ${path} 失败（HTTP ${response.status} ${response.body.reason ?? ''}）`);
    return response.body;
  }
  return {
    raw,
    async get(path) { return (await request(path)).data; },
    async post(path, body) { return (await request(path, 'POST', body)).data; },
    async put(path, body) { return (await request(path, 'PUT', body)).data; },
    request,
  };
}

async function denied(api, label, expectedStatus, expectedReason, ...args) {
  const response = await api.raw(...args);
  const { status, body: { reason } } = response;
  assert.deepEqual({ status, reason }, { status: expectedStatus, reason: expectedReason },
    `${label}应返回 ${expectedStatus} ${expectedReason}，实际为 ${status} ${reason ?? ''}`);
  return { action: label, status, reason };
}

function checkFields(actual, fields, label) {
  assert(actual, `${label}缺少对象`);
  for (const [name, value] of Object.entries(fields)) {
    assert.deepEqual(actual[name], value,
      `${label}的 ${name} 应为 ${JSON.stringify(value)}，实际为 ${JSON.stringify(actual[name])}`);
  }
}

function only(items, label) {
  assert.equal(items?.length, 1, `${label}应恰有一条记录`);
  return items[0];
}

async function login(api, credentials, organizationId) {
  await api.post('/api/v1/auth/login', { ...credentials, organizationId, rememberMe: false });
  const current = await api.get('/api/v1/auth/me');
  assert.equal(current.currentOrganization.id, organizationId, '登录后工作台与显式指定公司不一致');
  return current;
}

async function switchWorkspace(api, organizationId) {
  await api.post('/api/v1/auth/switch-organization', { organizationId });
  const current = await api.get('/api/v1/auth/me');
  assert.equal(current.currentOrganization.id, organizationId, '切换后工作台与显式指定组织不一致');
}

async function actor(admin, newClient, company, code, name, permissionKeys) {
  const role = await admin.post('/api/v1/admin/roles', { code, name, permissionKeys });
  checkFields(role, { organizationId: company.id, code, enabled: true }, '验收业务角色');
  const credentials = { username: code, password: randomBytes(24).toString('base64url') };
  const user = await admin.post('/api/v1/admin/users', {
    ...credentials, displayName: name, roleIds: [role.id],
  });
  const api = newClient();
  const me = await login(api, credentials, company.id);
  assert.equal(me.id, user.id, '验收会话用户错误');
  assert.equal(only(me.roleScopes, '验收会话角色').roleCode, code, '验收会话角色错误');
  assert.deepEqual((me.organizations ?? []).map(({ id }) => id), [company.id], '验收会话应仅有本公司成员资格');
  assert(permissionKeys.every((key) => me.permissions.includes(key)), '验收会话缺少显式角色权限');
  assert(!me.permissions.includes('system.role.create'), '验收业务角色不应拥有角色管理权限');
  return { api, id: user.id, role: code };
}

async function prepare({ baseURL, signal, bootstrap, psql }) {
  const newClient = () => client(baseURL, signal);
  const admin = newClient();
  // 系统工作台 ID 来自刚完成 bootstrap 的独立库，登录也明确指定组织。
  const systemId = await psql("SELECT id FROM organizations WHERE kind = 'system' AND code = 'SYSTEM';");
  assert.match(systemId, /^[\da-f-]{36}$/u, '独立库应恰有一个系统工作台');
  const system = await login(admin, bootstrap, systemId);
  assert.equal(system.currentOrganization.code, 'SYSTEM');
  const company = await admin.post('/api/v1/admin/organizations', {
    code: 'SE_ACCEPT_A', name: '海运验收公司甲', kind: 2, baseCurrency: currency,
  });
  const otherCompany = await admin.post('/api/v1/admin/organizations', {
    code: 'SE_ACCEPT_B', name: '海运验收公司乙', kind: 2, baseCurrency: currency,
  });
  assert.notEqual(company.id, otherCompany.id);
  const carrier = await admin.post('/api/v1/master-data/shipping-lines', {
    scacCode: 'ZQSE', nameZh: '海运验收船公司', nameEn: 'Acceptance Carrier', countryCode: 'CN',
  });
  const billingUnit = await admin.post('/api/v1/finance/billing-units', {
    code: 'SE_ACCEPT_JOB', name: '验收票', sortOrder: 1,
  });

  await switchWorkspace(admin, company.id);
  const operator = await actor(admin, newClient, company, 'se_ops', '海运验收操作员', operations);
  const reviewer = await actor(admin, newClient, company, 'se_review', '海运验收审核员', review);
  const accountant = await actor(admin, newClient, company, 'se_finance', '海运验收财务', finance);
  const customer = await admin.post('/api/v1/partners', {
    code: 'SE_ACCEPT_CUSTOMER', legalName: '海运验收客户', roles: [{ type: 1, enabled: true }],
    assignments: [3, 4].map((role) => ({ role, userId: operator.id })),
  });
  const supplier = await admin.post('/api/v1/partners', {
    code: 'SE_ACCEPT_SUPPLIER', legalName: '海运验收供应商', roles: [{ type: 2, enabled: true }],
  });
  const bankAccount = (party, usage, accountNo) => admin.post(`/api/v1/partners/${party.id}/accounts`, {
    partnerId: party.id,
    account: {
      name: '验收结算账户', accountHolder: party.legalName, currency, bankName: '验收银行',
      accountNo, usage, enabled: true,
    },
  });
  const receivableAccount = await bankAccount(customer, 1, 'SEACC001');
  const payableAccount = await bankAccount(supplier, 2, 'SEACC002');
  const profile = await admin.post(`/api/v1/partners/${customer.id}/invoice-profiles`, {
    partnerId: customer.id, invoiceTitle: customer.legalName,
    taxpayerIdentificationNo: '91310000123456789A', defaultInvoiceType: 'DIGITAL_NORMAL', isDefault: true,
  });
  const service = await admin.post('/api/v1/finance/taxable-services', {
    name: '海运验收应税服务', defaultTaxRate: '6',
  });
  const feeSetting = await admin.post('/api/v1/finance/fee-settings', {
    feeCode: 'SE_ACCEPT_FREIGHT', nameZh: '验收海运费', defaultCurrency: currency,
    billingUnitId: billingUnit.id, taxableServiceId: service.id, taxRate: '6',
  });
  const numberRules = await admin.get('/api/v1/master-data/number-rules');
  const orderRule = numberRules.find((rule) => rule.documentType === 1 && rule.enabled);
  const invoiceRule = numberRules.find((rule) => rule.documentType === 11);
  assert(orderRule?.id && invoiceRule?.id, '目标公司缺少订单或发票编号规则');
  if (!invoiceRule.enabled) {
    const { id, prefix, dateFormat, sequenceLength, resetPolicy } = invoiceRule;
    await admin.put(`/api/v1/master-data/number-rules/${id}`, {
      id, prefix, dateFormat, sequenceLength, resetPolicy, enabled: true,
    });
  }
  await switchWorkspace(admin, otherCompany.id);
  const outsider = await actor(admin, newClient, otherCompany, 'se_other', '外公司验收员', outsidePermissions);

  return {
    company, otherCompany, operator, reviewer, accountant, outsider, carrier, customer, supplier,
    receivableAccount, payableAccount, profile, feeSetting, billingUnit, orderRule,
  };
}

function businessDate(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

function dayOffset(date, days) {
  return new Date(Date.parse(`${date}T00:00:00+08:00`) + days * 86_400_000);
}

async function createOrder({ operator, company, customer, carrier, orderRule }, today) {
  const api = operator.api;
  const reference = `SE-ACC-${stamp}`;
  const masterNo = `ACCMBL${stamp}`;
  const houseNo = `ACCHBL${stamp}`;
  const declarationCutoffAt = dayOffset(today, 1).toISOString().replace('.000Z', 'Z');
  const created = await api.post('/api/v1/orders', {
    businessType: 1, tradeDirection: 1, tradeTerm: 3, paymentTerm: 1, shipmentType: 2,
    customerId: customer.id, shippingLineId: carrier.id,
    personnelAssignments: [2, 3, 4].map((role) => ({ role, userId: operator.id })),
    orderDate: dayOffset(today, 0).toISOString(),
    etd: dayOffset(today, 7).toISOString(), eta: dayOffset(today, 21).toISOString(), declarationCutoffAt,
    customerReferenceNo: reference, goodsDescription: '验收海运出口货物',
    totalPackages: 10, totalPackageUnit: 'CTNS', totalGrossWeightKg: 1250.5, totalVolumeCbm: 12.6,
    seaMasterBill: { masterNo },
    seaDocument: { documentStructure: 3, houseBill: { houseNo, issuerSource: 1 } },
    idempotencyKey: `order-${stamp}`,
  });
  assert(created.orderNo?.startsWith(`${orderRule.prefix ?? ''}SE`), '订单号未使用 SE 编号规则');
  checkFields(created, {
    organizationId: company.id, customerId: customer.id, flowStatus: 1, version: '1',
    businessType: 1, tradeDirection: 1, terminationStatus: 1, closureStatus: 1,
  }, '新建海运出口订单');

  const path = `/api/v1/orders/${created.id}`;
  const notes = '订舱前复核海运出口资料';
  const update = { id: created.id, expectedVersion: created.version, seaMasterBill: { masterNo } };
  const updated = await api.put(path, { ...update, notes });
  checkFields(updated, { notes, version: '2' }, '订单草稿更新');
  await denied(api, '旧版本订单写入', 409, 'ORDER_STATUS_CONFLICT', path, 'PUT', {
    ...update, notes: '旧版本不应覆盖',
  });
  const cargo = await api.post(`${path}/cargo-items`, {
    orderId: created.id, cargoName: '验收货物', packageCount: 10,
    grossWeightKg: 1250.5, volumeCbm: 12.6, netWeightKg: 1180,
  });
  const savedCargo = only(await api.get(`${path}/cargo-items`), '实际货物明细');
  checkFields(savedCargo, {
    id: cargo.id, orderId: created.id, packageCount: 10, grossWeightKg: 1250.5, volumeCbm: 12.6,
  }, '持久化货物明细');

  const beforeBooking = await api.get(path);
  await api.post(`${path}/status`, {
    id: created.id, expectedVersion: beforeBooking.version, targetFlowStatus: 2, reason: '验收订舱完成',
  });
  const order = await api.get(path);
  checkFields(order, {
    flowStatus: 2, notes, customerReferenceNo: reference, declarationCutoffAt,
    totalPackages: 10, totalGrossWeightKg: 1250.5, totalVolumeCbm: 12.6,
  }, '订舱后订单详情');
  const documents = await api.get(`${path}/sea-documents`);
  const personnel = await api.get(`${path}/personnel`);
  for (const role of [2, 3, 4]) {
    checkFields(personnel.find((item) => item.role === role), { userId: operator.id }, '订单人员分工');
  }
  assert(order.seaMasterBill.transportExecutionId, '订单未关联运输执行');
  checkFields(order.seaDocumentSummary, { documentStructure: 3, houseNo }, '订单单证摘要');
  checkFields(documents.masterBill, { id: order.seaMasterBill.masterBillId, masterNo, shippingLineId: carrier.id }, '主单');
  checkFields(documents.houseBill, {
    masterBillId: documents.masterBill.id, orderId: order.id, houseNo, issuerOrganizationId: company.id,
  }, '分单');
  const listed = await api.get(`/api/v1/orders?page=1&pageSize=10&businessType=1&keyword=${order.orderNo}`);
  assert(listed?.some(({ id }) => id === order.id), '列表无法按订单号检索验收订单');
  return { order, path, documents, cargo: savedCargo };
}

async function createFees({ operator, accountant, customer, supplier, billingUnit, feeSetting, receivableAccount, payableAccount }, path, order) {
  const api = operator.api;
  const lines = [
    { direction: 'RECEIVABLE', code: 1, party: customer, account: receivableAccount,
      net: '100.00000000', gross: '106.00000000', tax: '6.00000000' },
    { direction: 'PAYABLE', code: 2, party: supplier, account: payableAccount,
      net: '40.00000000', gross: '42.40000000', tax: '2.40000000' },
  ];
  for (const line of lines) {
    const input = {
      orderId: order.id, direction: line.code, settlementPartyId: line.party.id, quantity: '1',
      unitPrice: line.net, currency, feeSettingId: feeSetting.id, billingUnitId: billingUnit.id,
      taxInclusive: false,
    };
    const fee = await api.post(`${path}/fees`, { ...input, idempotencyKey: `fee-${line.direction}-${stamp}` });
    checkFields(fee, {
      direction: line.code, orderId: order.id, settlementPartyId: line.party.id, currency, baseCurrency: currency,
      netAmount: line.net, taxAmount: line.tax, totalAmount: line.gross, baseCurrencyAmount: line.gross,
      baseCurrencyNetAmount: line.net, exchangeRate: one,
    }, '新建费用');
    assert(!fee.hasActiveBill, '新建费用不应已被账单占用');
    Object.assign(line, { fee, input });
  }
  const [orderFees, financial] = await Promise.all([
    api.get(`${path}/fees`), accountant.api.get(`/api/v1/finance/fees/orders/${order.id}`),
  ]);
  assert.equal(orderFees.length, 2, '订单应恰有两行费用');
  assert.equal(financial.fees.length, 2, '财务台账应恰有两行费用');
  for (const { fee } of lines) {
    checkFields(financial.fees.find(({ id }) => id === fee.id), {
      financialProgress: 1, totalAmount: fee.totalAmount, settlementPartyId: fee.settlementPartyId, canBill: true,
    }, '未建账费用台账');
    checkFields(orderFees.find(({ id }) => id === fee.id), { canEdit: true }, '审核前订单费用');
  }
  return lines;
}

async function lockOrder({ operator, reviewer, accountant }, path, order, documents) {
  const state = await reviewer.api.get(`${path}/lock-state`);
  assert(state.canLock && !state.isLocked && state.feeContentFingerprint, '审核员未取得可锁单的费用快照');
  checkFields(state.feeSummary, {
    baseCurrency: currency, receivable: '106.00000000', payable: '42.40000000',
    profit: '63.60000000', receivableCount: 1, payableCount: 1,
  }, '人工审核时的含税费用及利润');
  const locked = await reviewer.api.post(`${path}/lock`, {
    orderId: order.id, expectedOrderVersion: state.orderVersion, idempotencyKey: `lock-${stamp}`,
    expectedFeeContentVersion: state.feeContentVersion, feeContentFingerprint: state.feeContentFingerprint,
    comment: '验收复核订单资料、单证和应收应付费用',
  });
  assert(locked.state.isLocked && locked.lockRecord.masterBillVersionId, '审核后未锁单或未冻结主单版本');
  checkFields(locked.lockRecord, {
    lockSource: 'MANUAL', lockedBy: reviewer.id, masterBillId: documents.masterBill.id,
    feeContentFingerprint: state.feeContentFingerprint,
  }, '人工审核锁记录');
  const house = only(locked.lockRecord.houseBillSnapshots, '分单快照');
  checkFields(house, {
    houseBillId: documents.houseBill.id, houseNoSnapshot: documents.houseBill.houseNo,
  }, '锁单分单快照');
  assert(house.houseBillVersionId, '审核未固化分单版本');
  const [mbl, hbl] = await Promise.all(
    [locked.lockRecord.masterBillVersionId, house.houseBillVersionId]
      .map((id, index) => operator.api.get(`${path}/sea-documents/versions/${id}?documentType=${index + 1}`)),
  );
  checkFields(mbl, { id: locked.lockRecord.masterBillVersionId, documentNo: documents.masterBill.masterNo }, '不可变主单版本');
  checkFields(hbl, { id: house.houseBillVersionId, documentNo: documents.houseBill.houseNo }, '不可变分单版本');
  const lockedFees = await operator.api.get(`${path}/fees`);
  assert.equal(lockedFees.length, 2, '审核锁后费用数量改变');
  assert(lockedFees.every((fee) => !fee.canEdit), '审核锁后费用应拒绝普通编辑');
  const ledger = await accountant.api.get(`/api/v1/finance/fees/orders/${order.id}`);
  assert.equal(ledger.fees.length, 2, '审核锁后财务费用数量改变');
  assert(ledger.fees.every((fee) => fee.orderLocked && fee.canBill), '审核锁后费用应继续允许财务建账');
  await denied(operator.api, '审核锁后更新订单', 409, 'ORDER_BUSINESS_LOCKED', path, 'PUT', {
    id: order.id, expectedVersion: locked.state.orderVersion, notes: '锁单后不应覆盖',
    seaMasterBill: { masterNo: documents.masterBill.masterNo },
  });
  return locked;
}

async function createBills({ accountant, company, operator }, path, order, lines) {
  const api = accountant.api;
  const previewPath = '/api/v1/finance/bill-batches/preview';
  const groupingPolicy = { mode: 1, splitByOrder: true, splitByTaxRate: true };
  const common = { organizationId: company.id, feeIds: lines.map(({ fee }) => fee.id), groupingPolicy };
  const initial = await api.post(previewPath, common);
  assert.equal(initial.length, 2, '应收应付须拆成两个建账预览组');
  const accountFor = (group) => lines.find(({ direction }) => direction === group.direction).account.id;
  const preview = await api.post(previewPath, {
    ...common, groupConfigs: initial.map((group) => ({
      groupKey: group.groupKey, settlementAccountId: accountFor(group),
    })),
  });
  assert.equal(preview.length, 2, '配置账户后建账组数改变');
  for (const line of lines) {
    const group = preview.find(({ direction }) => direction === line.direction);
    checkFields(group, {
      orderId: order.id, orderNo: order.orderNo, currency, baseCurrency: currency,
      settlementPartyId: line.party.id, configurationComplete: true,
      totalAmount: line.gross, netAmount: line.net, taxAmount: line.tax,
    }, '建账预览组');
    assert(group.groupToken, '已配置的建账组缺少令牌');
    assert.equal(only(group.fees, '预览费用').id, line.fee.id);
  }
  const batch = requireSuccessfulBillBatch(await api.request('/api/v1/finance/bill-batches', 'POST', {
    organizationId: company.id, groupingPolicy, idempotencyKey: `batch-${stamp}`,
    groups: preview.map((group) => ({
      groupKey: group.groupKey, groupToken: group.groupToken, feeIds: group.fees.map(({ id }) => id),
      settlementAccountId: accountFor(group), statementTitle: '海运闭环验收账单', paymentTermsDays: 30,
    })),
  }), 2);
  assert(batch.batchNo, '建账缺少批次编号');
  checkFields(only(batch.baseTotals, '批次本币汇总'), {
    baseCurrency: currency, totalBaseAmount: '148.40000000',
  }, '批次本币汇总');
  for (const line of lines) {
    const created = batch.bills.find(({ direction }) => direction === line.direction);
    const billPath = `/api/v1/finance/bills/${created.id}`;
    const bill = await api.get(billPath);
    checkFields(bill, {
      batchId: batch.id, batchNo: batch.batchNo, organizationId: company.id, settlementPartyId: line.party.id,
      currency, baseCurrency: currency, totalAmount: line.gross, netAmount: line.net, taxAmount: line.tax,
      baseCurrencyAmount: line.gross, settlementAccountId: line.account.id, settlementAccountCurrency: currency,
      businessStatus: 1, settlementProgress: 1, invoiceProgress: 2, verifiedAmount: zero, unverifiedAmount: line.gross,
    }, '已持久化未开票账单');
    checkFields(only(bill.lines, '账单费用行'), {
      orderId: order.id, orderFeeId: line.fee.id, active: true, totalAmount: line.gross, netAmount: line.net,
      taxAmount: line.tax,
    }, '账单费用行');
    Object.assign(line, { bill, billPath });
  }
  const fees = await operator.api.get(`${path}/fees`);
  assert.equal(fees.length, 2, '建账后订单费用数改变');
  assert(fees.every((fee) => fee.hasActiveBill && !fee.canEdit), '建账后费用应被占用');
  const ledger = await api.get(`/api/v1/finance/fees/orders/${order.id}`);
  assert.equal(ledger.fees.length, 2, '建账后财务费用数量改变');
  assert(ledger.fees.every((fee) => !fee.canBill), '建账后费用不可重复建账');
  return batch;
}

async function createCashflows({ accountant, company }, lines, today) {
  for (const line of lines) {
    const cashflow = await accountant.api.post('/api/v1/finance/cashflows', {
      organizationId: company.id, direction: line.direction, settlementPartyId: line.party.id,
      currency, amount: line.gross, transactionDate: today, ourAccount: '验收基本账户',
      paymentMethod: '银行转账', bankReferenceNo: `SE-CASH-${line.code}-${stamp}`,
      idempotencyKey: `cashflow-${line.code}-${stamp}`,
    });
    assert(cashflow.flowNo, '收付流水缺少单号');
    checkFields(cashflow, {
      direction: line.direction, organizationId: company.id, settlementPartyId: line.party.id,
      currency, baseCurrency: currency, amount: line.gross, exchangeRate: one, baseAmount: line.gross,
      verifiedAmount: zero, unverifiedAmount: line.gross, transactionDate: today,
    }, '资金流水');
    Object.assign(line, {
      cashflow, verificationInput: {
        allocations: [{ cashflowId: cashflow.id, billId: line.bill.id, amount: line.gross }],
        verificationDate: today,
      },
    });
  }
}

async function invoiceOrExempt({ accountant, profile, company }, [ar, ap], today) {
  const api = accountant.api;
  const verificationPath = '/api/v1/finance/verifications';
  const noInvoice = await denied(api, '未开票且未免票时核销', 409, 'FINANCE_VERIFICATION_INVOICE_REQUIRED',
    verificationPath, 'POST', { ...ar.verificationInput, idempotencyKey: `no-invoice-${stamp}` });
  checkFields(await api.get(ar.billPath), {
    invoiceProgress: 2, settlementProgress: 1, verifiedAmount: zero, unverifiedAmount: ar.gross,
  }, '前置条件拒绝后的应收账单');

  const taxInvoiceNo = `ACC-SE-TAX-${stamp}`;
  const invoice = only(await api.post('/api/v1/finance/invoices/register', {
    idempotencyKey: `invoice-${stamp}`,
    records: [invoiceRegistrationForBills([ar.bill], {
      invoiceProfileId: profile.id, taxInvoiceNo, invoiceDate: today,
    })],
  }), '登记发票');
  assert(invoice.recordNo, '发票登记缺少记录编号');
  const persisted = await api.get(`/api/v1/finance/invoices/${invoice.id}`);
  checkFields(persisted, {
    status: 2, organizationId: company.id, settlementPartyId: ar.party.id, direction: ar.direction,
    currency, baseCurrency: currency, invoiceProfileId: profile.id, taxInvoiceNo, totalAmount: ar.gross,
    netAmount: ar.net, taxAmount: ar.tax, baseCurrencyAmount: ar.gross,
  }, '已登记应收发票');
  const link = only(persisted.billLinks, '发票账单关联');
  checkFields(link, { billId: ar.bill.id, billNo: ar.bill.billNo, amount: ar.gross, taxAmount: ar.tax, active: true }, '发票账单关联');
  checkFields(only(link.fees, '发票费用分配'), {
    billId: ar.bill.id, orderFeeId: ar.fee.id, amount: ar.gross, netAmount: ar.net, taxAmount: ar.tax,
  }, '发票费用分配');

  const reason = '验收样例应付无需供应商发票';
  await api.post(`${ap.billPath}/invoice-exemption`, {
    id: ap.bill.id, expectedVersion: ap.bill.version, reason,
  });
  const [issued, exempted] = await Promise.all([api.get(ar.billPath), api.get(ap.billPath)]);
  checkFields(issued, { invoiceProgress: 4, businessStatus: 3 }, '全额开票应收账单');
  checkFields(exempted, { invoiceProgress: 1, businessStatus: 3 }, '免票应付账单');
  const exemption = only(exempted.invoiceExemptions, '应付免票决定');
  checkFields(exemption, { markedBy: accountant.id, reason, revokedAt: undefined }, '有效免票记录');
  ar.bill = issued;
  ap.bill = exempted;
  return { invoice: persisted, exemption, noInvoice };
}

async function verifySettlement({ accountant, operator, company }, path, order, lines) {
  const api = accountant.api;
  for (const line of lines) {
    const verification = await api.post('/api/v1/finance/verifications', {
      ...line.verificationInput, idempotencyKey: `verify-${line.code}-${stamp}`,
    });
    assert(verification.verificationNo, '核销缺少单号');
    checkFields(verification, {
      direction: line.direction, organizationId: company.id, settlementPartyId: line.party.id,
      currency, baseCurrency: currency, amount: line.gross, baseAmount: line.gross,
      billBaseAmount: line.gross, cashflowBaseAmount: line.gross, exchangeGainLoss: zero,
      verificationDate: line.verificationInput.verificationDate,
    }, '核销记录');
    checkFields(only(verification.allocations, '核销分配'), {
      billId: line.bill.id, billNo: line.bill.billNo, cashflowId: line.cashflow.id, cashflowNo: line.cashflow.flowNo,
      amount: line.gross, billBaseAmount: line.gross, cashflowBaseAmount: line.gross, exchangeGainLoss: zero,
    }, '核销分配');
    line.verification = verification;
    line.bill = await api.get(line.billPath);
    checkFields(line.bill, {
      verifiedAmount: line.gross, unverifiedAmount: zero, settlementProgress: 3,
      invoiceProgress: line.code === 1 ? 4 : 1, businessStatus: 5, completed: true,
    }, '结清账单');
    line.cashflow = only(await api.get(
      `/api/v1/finance/cashflows?page=1&pageSize=10&direction=${line.direction}&settlementPartyId=${line.party.id}`,
    ), '持久化资金流水');
    checkFields(line.cashflow, {
      id: verification.allocations[0].cashflowId, verifiedAmount: line.gross, unverifiedAmount: zero,
    }, '已分配资金流水');
  }
  const [ledger, verificationList, lockState] = await Promise.all([
    api.get(`/api/v1/finance/fees/orders/${order.id}`),
    api.get('/api/v1/finance/verifications?page=1&pageSize=10'),
    operator.api.get(`${path}/lock-state`),
  ]);
  for (const line of lines) {
    // 费用台账只按有效发票事实判断开票。免票账单可完成，对应费用仍为已核销未开票。
    const ledgerFee = ledger.fees.find(({ id }) => id === line.fee.id);
    checkFields(ledgerFee, {
      verifiedAmount: line.gross, unverifiedAmount: zero, financialProgress: line.code === 1 ? 7 : 4,
    }, '结清费用台账');
    line.feeLedgerProgress = ledgerFee.financialProgress;
    checkFields(verificationList.find(({ id }) => id === line.verification.id), {
      verificationNo: line.verification.verificationNo, amount: line.gross,
    }, '持久化核销');
  }
  assert.equal(lockState.lockSource, 'MANUAL', '结算不得改变人工审核锁来源');
}

function checkCommission(estimate, order, rule) {
  const line = only(estimate.lines, '订单销售提成计提');
  checkFields(line, {
    lineType: 'ORDER', orderId: order.id, orderNo: order.orderNo, personnelRole: 'SALES', baseCurrency: currency,
    receivableSnapshot: '100.00000000', payableSnapshot: '40.00000000', realizedRevenueSnapshot: '100.00000000',
    commissionAmount: '6.00000000', cnyCommissionAmount: '6.00000000', cnyExchangeRate: one,
  }, '销售提成明细');
  const basis = only(JSON.parse(line.rulesSnapshot).bases, '提成方案快照');
  checkFields(basis, { ruleId: rule.id, basis: 'REALIZED_PROFIT', rate: '10', baseAmount: '60' }, '提成方案计算基数');
  return line;
}

async function commission({ company, operator, accountant }, psql, order, lines, today) {
  const api = accountant.api;
  const employee = operator.api;
  const thisMonth = `${today.slice(0, 7)}-01`;
  const priorDate = businessDate(dayOffset(thisMonth, -1));
  const rule = await api.post('/api/v1/finance/commission-rules', {
    organizationId: company.id,
    rule: {
      name: '海运闭环验收销售方案', personnelRole: 'SALES', employeeIds: [operator.id],
      calculationBasis: 'REALIZED_PROFIT', ratePercent: '10', effectiveFrom: today, enabled: true,
    },
  });
  const path = '/api/v1/workbench/commission-applications';
  const before = await employee.get(`${path}/preview`);
  assert.equal(before.coverageTo, priorDate, '月度提成预览的截止日不是上月末');
  assert.equal(before.lines?.length ?? 0, 0, '本月核销不应提前进入上月申请');
  const estimate = await employee.get('/api/v1/workbench/commission-estimate');
  checkCommission(estimate, order, rule);

  // 在临时库模拟方案和核销均在上月生效。正式接口禁止新方案追溯生效。
  const ids = lines.map(({ verification }) => verification.id);
  for (const id of [company.id, operator.id, rule.id, ...ids]) assert.match(id, /^[\da-f-]{36}$/u, '月结夹具的标识不合法');
  for (const date of [today, priorDate]) assert.match(date, /^\d{4}-\d{2}-\d{2}$/u);
  const changed = await psql(`
    WITH rule AS (
      UPDATE finance_commission_rules SET effective_from = '${priorDate}'
      WHERE id = '${rule.id}' AND organization_id = '${company.id}' AND effective_from = '${today}'
      RETURNING id
    ), assignment AS (
      UPDATE finance_commission_rule_assignments SET effective_from = '${priorDate}'
      WHERE rule_id = '${rule.id}' AND organization_id = '${company.id}' AND employee_id = '${operator.id}'
        AND effective_from = '${today}'
      RETURNING id
    ), verifications AS (
      UPDATE finance_verifications
      SET created_at = TIMESTAMPTZ '${priorDate} 12:00:00+08:00'
      WHERE organization_id = '${company.id}'
        AND id IN ('${ids.join("','")}')
        AND (created_at AT TIME ZONE 'Asia/Shanghai')::date = DATE '${today}'
      RETURNING id
    ) SELECT (SELECT count(*) FROM rule), (SELECT count(*) FROM assignment), (SELECT count(*) FROM verifications);
  `);
  assert.equal(changed, '1|1|2', '模拟跨月必须仅影响本次工作台的单一方案、单一分配与两笔核销');
  const preview = await employee.get(`${path}/preview`);
  checkFields(preview, {
    coverageTo: priorDate, baseCurrency: currency, totalCommissionAmount: '6.00000000', totalCnyCommissionAmount: '6.00000000',
  }, '月度提成申请预览');
  checkCommission(preview, order, rule);
  const submitted = await employee.post(`${path}/submit`, {});
  checkFields(submitted, {
    status: 1, lineCount: 1, coverageTo: priorDate, applicationMonth: today.slice(0, 7),
    baseCurrency: currency, totalCommissionAmount: '6.00000000', totalCnyCommissionAmount: '6.00000000',
  }, '员工已提交月度提成申请');
  const financePath = `/api/v1/finance/commission-applications/${submitted.id}`;
  const approved = await api.post(`${financePath}/approve`, {
    id: submitted.id, expectedVersion: submitted.version,
  });
  checkFields(approved, { status: 3, decidedBy: accountant.id, employeeId: operator.id }, '财务已审批提成');
  await api.post('/api/v1/finance/commission-applications/paid', {
    items: [{ id: approved.id, expectedVersion: approved.version }],
  });
  const detail = await api.get(financePath);
  const paid = detail.application;
  checkFields(paid, {
    id: submitted.id, status: 4, paidBy: accountant.id, employeeId: operator.id, organizationId: company.id,
    totalCommissionAmount: '6.00000000', version: String(BigInt(approved.version) + 1n),
  }, '持久化已发放提成申请');
  assert(paid.paidAt, '已发放提成申请缺少发放时间');
  checkCommission(detail, order, rule);
  const own = await employee.get(`${path}/${submitted.id}`);
  checkFields(own.application, { id: submitted.id, status: 4, version: paid.version }, '员工回读已发放提成');
  return { estimate, priorDate, rule, paid, financePath };
}

async function closeOrder({ operator }, path, order, documents) {
  const api = operator.api;
  const current = await api.get(path);
  await api.post(`${path}/closure`, {
    id: order.id, expectedVersion: current.version, targetStatus: 2, reason: '海运出口闭环验收完结',
  });
  const closed = await api.get(path);
  checkFields(closed, { closureStatus: 2, flowStatus: 7, terminationStatus: 1 }, '订单完结');
  assert.equal(closed.seaDocumentSummary.houseNo, documents.houseBill.houseNo, '完结后分单改变');
  assert((await api.get(`${path}/lock-state`)).isLocked, '完结后人工审核锁丢失');
  return closed;
}

async function isolation({ company, otherCompany, operator, accountant, outsider }, path, order, lines, invoice, commissionResult) {
  const api = outsider.api;
  const [ar, ap] = lines;
  const ledgerPath = `/api/v1/finance/fees/orders/${order.id}`;
  const invoicePath = `/api/v1/finance/invoices/${invoice.id}`;
  const commissionPath = commissionResult.financePath;
  const verifications = '/api/v1/finance/verifications';
  const listQuery = '?page=1&pageSize=10';
  const lists = [
    `/api/v1/orders${listQuery}&businessType=1&keyword=${order.orderNo}`,
    `/api/v1/finance/fees${listQuery}&keyword=${order.orderNo}`,
    `/api/v1/finance/bills${listQuery}`, `/api/v1/finance/invoices${listQuery}`,
    `/api/v1/finance/cashflows${listQuery}`, `${verifications}${listQuery}`,
    `/api/v1/finance/commission-applications${listQuery}`,
  ];
  const snapshot = () => Promise.all([
    operator.api.get(path), operator.api.get(`${path}/sea-documents`), operator.api.get(`${path}/cargo-items`),
    operator.api.get(`${path}/fees`), operator.api.get(`${path}/lock-state`), accountant.api.get(ledgerPath),
    ...lines.map(({ billPath }) => accountant.api.get(billPath)), accountant.api.get(invoicePath),
    accountant.api.get(`/api/v1/finance/cashflows${listQuery}`), accountant.api.get(`${verifications}${listQuery}`),
    accountant.api.get(commissionPath),
  ]);
  const before = await snapshot();
  const rejects = [];
  rejects.push(await denied(api, '切换至无成员资格公司', 403, 'AUTH_ORGANIZATION_FORBIDDEN',
    '/api/v1/auth/switch-organization', 'POST', { organizationId: company.id }));
  const foreignPrincipal = await api.get('/api/v1/auth/me');
  assert.equal(foreignPrincipal.currentOrganization.id, otherCompany.id, '拒绝切换后外公司会话的工作台改变');
  const foreignLists = await Promise.all(lists.map((route) => api.get(route)));
  assert(foreignLists.every((items) => (items?.length ?? 0) === 0), '外公司列表泄露了目标经营数据');

  const outside = [
    ['订单详情', 403, 'AUTH_PERMISSION_DENIED', path],
    ['单证详情', 403, 'AUTH_PERMISSION_DENIED', `${path}/sea-documents`],
    ['订单费用', 403, 'AUTH_PERMISSION_DENIED', `${path}/fees`],
    ['财务费用详情', 400, 'FINANCE_LEDGER_INVALID_ARGUMENT', ledgerPath],
    ['账单详情', 404, 'FINANCE_BILL_NOT_FOUND', ar.billPath],
    ['发票详情', 404, 'FINANCE_INVOICE_NOT_FOUND', invoicePath],
    ['提成申请详情', 404, 'FINANCE_COMMISSION_APPLICATION_NOT_FOUND', commissionPath],
    ['修改订单', 403, 'AUTH_PERMISSION_DENIED', path, 'PUT', {
      id: order.id, expectedVersion: order.version, notes: '跨公司写入应被拒绝',
    }],
    ['新增费用', 403, 'AUTH_PERMISSION_DENIED', `${path}/fees`, 'POST', {
      ...ar.input, idempotencyKey: `outside-fee-${stamp}`,
    }],
    ['修改账单', 404, 'FINANCE_BILL_NOT_FOUND', ar.billPath, 'PUT', {
      id: ar.bill.id, expectedVersion: ar.bill.version, settlementAccountId: ar.account.id,
      note: '跨公司修改账单应被拒绝',
    }],
    ['撤销免票', 404, 'FINANCE_BILL_NOT_FOUND', `${ap.billPath}/invoice-exemption/revoke`, 'POST', {
      id: ap.bill.id, expectedVersion: ap.bill.version, reason: '跨公司撤销应被拒绝',
    }],
    ['作废发票', 404, 'FINANCE_INVOICE_NOT_FOUND', `${invoicePath}/cancel`, 'POST', {
      id: invoice.id, expectedVersion: invoice.version, reason: '跨公司作废应被拒绝',
    }],
    ['删除流水', 404, 'FINANCE_CASHFLOW_NOT_FOUND',
      `/api/v1/finance/cashflows/${ar.cashflow.id}?expectedVersion=${ar.cashflow.version}`, 'DELETE'],
    ['反核销', 404, 'FINANCE_VERIFICATION_NOT_FOUND',
      `${verifications}/${ar.verification.id}?expectedVersion=${ar.verification.version}`, 'DELETE'],
    ['审批提成', 404, 'FINANCE_COMMISSION_APPLICATION_NOT_FOUND', `${commissionPath}/approve`, 'POST', {
      id: commissionResult.paid.id, expectedVersion: commissionResult.paid.version,
    }],
  ];
  for (const [label, status, reason, ...args] of outside) {
    rejects.push(await denied(api, label, status, reason, ...args));
  }
  assert.deepEqual(await snapshot(), before, '越权尝试后目标公司的订单、单证、费用或财务事实发生变化');
  return { rejects, emptyScopedLists: lists.length, originalDataUnchanged: true };
}

async function stage(report, name, run) {
  report.stages[name] = { result: 'RUNNING' };
  try {
    const details = await run();
    report.stages[name] = { result: 'PASS', ...details };
  } catch (error) {
    report.stages[name] = { result: 'FAIL', error: error.message };
    throw error;
  }
}

async function acceptance(runtime, report) {
  const today = businessDate(new Date());
  report.businessDate = today;
  let fixtures;
  await stage(report, 'workspaces', async () => {
    fixtures = await prepare(runtime);
    const { company, otherCompany, operator, reviewer, accountant, outsider } = fixtures;
    return {
      organization: { id: company.id, code: company.code, baseCurrency: company.baseCurrency },
      otherOrganization: { id: otherCompany.id, code: otherCompany.code },
      roles: { operator: operator.role, reviewer: reviewer.role, accounting: accountant.role, outside: outsider.role },
    };
  });
  let shipment;
  await stage(report, 'orderAndDocuments', async () => {
    shipment = await createOrder(fixtures, today);
    const { order, documents, cargo } = shipment;
    return {
      orderId: order.id, orderNo: order.orderNo, customerReferenceNo: order.customerReferenceNo,
      states: ['DRAFT', 'BOOKED'], staleWriteRejected: true, masterNo: documents.masterBill.masterNo,
      houseNo: documents.houseBill.houseNo, transportExecutionId: order.seaMasterBill.transportExecutionId,
      cargo: { packages: cargo.packageCount, grossWeightKg: cargo.grossWeightKg, volumeCbm: cargo.volumeCbm },
    };
  });
  const { path, order, documents } = shipment;
  let lines;
  await stage(report, 'fees', async () => {
    lines = await createFees(fixtures, path, order);
    return { lines: lines.map(({ fee, direction, net, tax, gross }) => ({ id: fee.id, direction, net, tax, gross, currency })) };
  });
  await stage(report, 'manualReview', async () => {
    const locked = await lockOrder(fixtures, path, order, documents);
    const { id, masterBillVersionId, houseBillSnapshots } = locked.lockRecord;
    return {
      lockId: id, masterBillVersionId, houseBillVersionId: houseBillSnapshots[0].houseBillVersionId,
      source: locked.state.lockSource, grossProfit: locked.state.feeSummary.profit,
    };
  });
  await stage(report, 'billing', async () => {
    const batch = await createBills(fixtures, path, order, lines);
    return {
      batchNo: batch.batchNo, status: 'UNINVOICED',
      bills: lines.map(({ bill }) => ({ billNo: bill.billNo, direction: bill.direction, amount: bill.totalAmount })),
    };
  });
  let invoicing;
  await stage(report, 'invoiceAndExemption', async () => {
    await createCashflows(fixtures, lines, today);
    invoicing = await invoiceOrExempt(fixtures, lines, today);
    const { invoice, exemption, noInvoice } = invoicing;
    return {
      noInvoiceVerification: noInvoice,
      receivable: { progress: 'FULL', recordNo: invoice.recordNo, taxInvoiceNo: invoice.taxInvoiceNo, gross: invoice.totalAmount, tax: invoice.taxAmount },
      payable: { progress: 'NOT_REQUIRED', exemptionId: exemption.id, reason: exemption.reason },
    };
  });
  await stage(report, 'settlement', async () => {
    await verifySettlement(fixtures, path, order, lines);
    return {
      status: 'COMPLETED',
      lines: lines.map(({ bill, cashflow, verification, feeLedgerProgress }) => ({
        billNo: bill.billNo, cashflowNo: cashflow.flowNo, verificationNo: verification.verificationNo,
        direction: bill.direction, verified: bill.verifiedAmount, remaining: bill.unverifiedAmount,
        exchangeGainLoss: verification.exchangeGainLoss,
        feeLedgerProgress: feeLedgerProgress === 7 ? 'COMPLETED' : 'VERIFIED_UNINVOICED',
      })),
    };
  });
  let commissionResult;
  await stage(report, 'commission', async () => {
    commissionResult = await commission(fixtures, runtime.psql, order, lines, today);
    const { paid, rule, priorDate } = commissionResult;
    return {
      ruleId: rule.id, ratePercent: '10', netRealizedRevenue: '100.00000000', netCost: '40.00000000',
      amount: paid.totalCommissionAmount, currency: paid.baseCurrency, applicationId: paid.id,
      applicationMonth: paid.applicationMonth, coverageTo: paid.coverageTo,
      states: ['PENDING_REVIEW', 'APPROVED', 'PAID'], simulatedVerificationCreatedDate: priorDate,
    };
  });
  let closed;
  await stage(report, 'closure', async () => {
    closed = await closeOrder(fixtures, path, order, documents);
    return { flowStatus: 'DOCUMENT_RELEASED', terminationStatus: 'ACTIVE', closureStatus: 'CLOSED', version: closed.version };
  });
  await stage(report, 'crossCompanyIsolation', () =>
    isolation(fixtures, path, closed, lines, invoicing.invoice, commissionResult));
}

const report = { gate: 'acceptance:se-order', sample: stamp, startedAt: new Date().toISOString(), stages: {} };
try {
  const status = git('-c', 'core.quotePath=false', 'status', '--short', '--untracked-files=all');
  report.git = { sha: git('rev-parse', 'HEAD'), dirty: status !== '', status: status ? status.split('\n') : [] };
  assert.equal(process.argv.length, 2, '一次性海运验收不接受参数。请运行 pnpm run acceptance:se-order');
  await withDisposablePostgres((runtime) => acceptance(runtime, report), report.stages);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.error = error instanceof AggregateError ? error.errors.map((item) => item.message) : error.message;
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  console.log(JSON.stringify(report, null, 2));
}
