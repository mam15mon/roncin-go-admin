// @ts-ignore
/* eslint-disable */
import { request } from "@/utils/requestClient";

/** 此处后端没有提供注释 POST /api/v1/finance/bill-batches */
export async function settlementServiceCreateBillBatch(
  body: API.CreateBillBatchRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateBillBatchResponse>("/api/v1/finance/bill-batches", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/finance/bill-batches/preview */
export async function settlementServicePreviewBillBatch(
  body: API.PreviewBillBatchRequest,
  options?: { [key: string]: any }
) {
  return request<API.PreviewBillBatchResponse>(
    "/api/v1/finance/bill-batches/preview",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/bill-settlement-account-candidates */
export async function settlementServiceListBillSettlementAccountCandidates(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListBillSettlementAccountCandidatesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListBillSettlementAccountCandidatesResponse>(
    "/api/v1/finance/bill-settlement-account-candidates",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/bill-settlement-account-update-candidates */
export async function settlementServiceListBillSettlementAccountUpdateCandidates(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListBillSettlementAccountUpdateCandidatesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListBillSettlementAccountUpdateCandidatesResponse>(
    "/api/v1/finance/bill-settlement-account-update-candidates",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/bills */
export async function settlementServiceListBills(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListBillsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListBillsResponse>("/api/v1/finance/bills", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/finance/bills */
export async function settlementServiceCreateBill(
  body: API.CreateBillRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateBillResponse>("/api/v1/finance/bills", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/finance/bills/${param0} */
export async function settlementServiceGetBill(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetBillParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetBillResponse>(`/api/v1/finance/bills/${param0}`, {
    method: "GET",
    params: { ...queryParams },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 PUT /api/v1/finance/bills/${param0} */
export async function settlementServiceUpdateBill(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceUpdateBillParams,
  body: API.UpdateBillRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdateBillResponse>(`/api/v1/finance/bills/${param0}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    params: { ...queryParams },
    data: body,
    ...(options || {}),
  });
}

/** DeleteBill 物理删除账单：释放全部费用，并清除指向该账单的已失效发票、核销、对冲关联。 DELETE /api/v1/finance/bills/${param0} */
export async function settlementServiceDeleteBill(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceDeleteBillParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteBillResponse>(`/api/v1/finance/bills/${param0}`, {
    method: "DELETE",
    params: {
      ...queryParams,
    },
    ...(options || {}),
  });
}

/** ListBillFeeCandidates 返回可加入指定账单的未建账费用：同公司、同收付方向、同币种与本币、同结算单位，
 服务端关键字（费用代码、费用名称、订单号）过滤并分页。 GET /api/v1/finance/bills/${param0}/fee-candidates */
export async function settlementServiceListBillFeeCandidates(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListBillFeeCandidatesParams,
  options?: { [key: string]: any }
) {
  const { billId: param0, ...queryParams } = params;
  return request<API.ListBillFeeCandidatesResponse>(
    `/api/v1/finance/bills/${param0}/fee-candidates`,
    {
      method: "GET",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** UpdateBillFees 在同一请求中为账单增加与移除费用；存在有效发票、核销或对冲（含草稿对冲）时拒绝，
 不允许移除最后一条费用（释放全部费用请删除账单）。 POST /api/v1/finance/bills/${param0}/fees:update */
export async function settlementServiceUpdateBillFees(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceUpdateBillFeesParams,
  body: API.UpdateBillFeesRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdateBillFeesResponse>(
    `/api/v1/finance/bills/${param0}/fees:update`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 免票与撤销保留独立决定及原因，不产生虚构发票或核销事实。 POST /api/v1/finance/bills/${param0}/invoice-exemption */
export async function settlementServiceSetBillInvoiceExemption(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceSetBillInvoiceExemptionParams,
  body: API.SetBillInvoiceExemptionRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.SetBillInvoiceExemptionResponse>(
    `/api/v1/finance/bills/${param0}/invoice-exemption`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/bills/${param0}/invoice-exemption/revoke */
export async function settlementServiceRevokeBillInvoiceExemption(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceRevokeBillInvoiceExemptionParams,
  body: API.RevokeBillInvoiceExemptionRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.RevokeBillInvoiceExemptionResponse>(
    `/api/v1/finance/bills/${param0}/invoice-exemption/revoke`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/bills/creation-candidates */
export async function settlementServiceListBillCreationCandidates(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListBillCreationCandidatesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListBillCreationCandidatesResponse>(
    "/api/v1/finance/bills/creation-candidates",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/cashflows */
export async function settlementServiceListCashflows(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListCashflowsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListCashflowsResponse>("/api/v1/finance/cashflows", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/finance/cashflows */
export async function settlementServiceCreateCashflow(
  body: API.CreateCashflowRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateCashflowResponse>("/api/v1/finance/cashflows", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 DELETE /api/v1/finance/cashflows/${param0} */
export async function settlementServiceDeleteCashflow(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceDeleteCashflowParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteCashflowResponse>(
    `/api/v1/finance/cashflows/${param0}`,
    {
      method: "DELETE",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** ListCommissionApplications 组织内申请批次列表：按员工/状态/提交月过滤，服务端分页。 GET /api/v1/finance/commission-applications */
export async function settlementServiceListCommissionApplications(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListCommissionApplicationsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListCommissionApplicationsResponse>(
    "/api/v1/finance/commission-applications",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** GetCommissionApplication 单张申请详情：申请头审计字段与明细快照下钻。 GET /api/v1/finance/commission-applications/${param0} */
export async function settlementServiceGetCommissionApplication(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetCommissionApplicationParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetCommissionApplicationResponse>(
    `/api/v1/finance/commission-applications/${param0}`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** ApproveCommissionApplication 整单批准：expected_version 防并发审批；批准只
 确认申请内提成计算结果，不代表银行付款或工资发放。 POST /api/v1/finance/commission-applications/${param0}/approve */
export async function settlementServiceApproveCommissionApplication(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceApproveCommissionApplicationParams,
  body: API.ApproveCommissionApplicationRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.ApproveCommissionApplicationResponse>(
    `/api/v1/finance/commission-applications/${param0}/approve`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** RejectCommissionApplication 整单驳回：原因必填；员工可删除申请或按原提交月重新计算。 POST /api/v1/finance/commission-applications/${param0}/reject */
export async function settlementServiceRejectCommissionApplication(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceRejectCommissionApplicationParams,
  body: API.RejectCommissionApplicationRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.RejectCommissionApplicationResponse>(
    `/api/v1/finance/commission-applications/${param0}/reject`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/commission-applications/export */
export async function settlementServiceExportCommissionApplications(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceExportCommissionApplicationsParams,
  options?: { [key: string]: any }
) {
  return request<API.ExportCommissionApplicationsResponse>(
    "/api/v1/finance/commission-applications/export",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/commission-applications/paid */
export async function settlementServiceMarkCommissionApplicationsPaid(
  body: API.MarkCommissionApplicationsPaidRequest,
  options?: { [key: string]: any }
) {
  return request<API.MarkCommissionApplicationsPaidResponse>(
    "/api/v1/finance/commission-applications/paid",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/commission-estimate */
export async function settlementServiceGetEmployeeCommissionEstimate(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetEmployeeCommissionEstimateParams,
  options?: { [key: string]: any }
) {
  return request<API.GetEmployeeCommissionEstimateResponse>(
    "/api/v1/finance/commission-estimate",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/commission-manual-adjustments */
export async function settlementServiceListCommissionManualAdjustments(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListCommissionManualAdjustmentsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListCommissionManualAdjustmentsResponse>(
    "/api/v1/finance/commission-manual-adjustments",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/commission-manual-adjustments */
export async function settlementServiceCreateCommissionManualAdjustment(
  body: API.CreateCommissionManualAdjustmentRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateCommissionManualAdjustmentResponse>(
    "/api/v1/finance/commission-manual-adjustments",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 DELETE /api/v1/finance/commission-manual-adjustments/${param0} */
export async function settlementServiceDeleteCommissionManualAdjustment(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceDeleteCommissionManualAdjustmentParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteCommissionManualAdjustmentResponse>(
    `/api/v1/finance/commission-manual-adjustments/${param0}`,
    {
      method: "DELETE",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/commission-rules */
export async function settlementServiceListCommissionRules(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListCommissionRulesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListCommissionRulesResponse>(
    "/api/v1/finance/commission-rules",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/commission-rules */
export async function settlementServiceCreateCommissionRule(
  body: API.CreateCommissionRuleRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateCommissionRuleResponse>(
    "/api/v1/finance/commission-rules",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 PUT /api/v1/finance/commission-rules/${param0} */
export async function settlementServiceUpdateCommissionRule(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceUpdateCommissionRuleParams,
  body: API.UpdateCommissionRuleRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdateCommissionRuleResponse>(
    `/api/v1/finance/commission-rules/${param0}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** CopyCommissionRule 实现【复制为新方案】：新方案以当天或未来日期生效，源方案
 终止日衔接为新方案生效日前一日。按 commission.manage 可写组织过滤。 POST /api/v1/finance/commission-rules/${param0}/copy */
export async function settlementServiceCopyCommissionRule(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceCopyCommissionRuleParams,
  body: API.CopyCommissionRuleRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.CopyCommissionRuleResponse>(
    `/api/v1/finance/commission-rules/${param0}/copy`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** AssignCommissionRuleEmployees / RemoveCommissionRuleEmployees 为方案名单的独立
 增删入口：expected_version 防并发覆盖；已生效方案只允许当天或未来的变更生效日，
 不物理删除历史分配。按 commission.manage 可写组织过滤。 POST /api/v1/finance/commission-rules/${param0}/employees/assign */
export async function settlementServiceAssignCommissionRuleEmployees(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceAssignCommissionRuleEmployeesParams,
  body: API.AssignCommissionRuleEmployeesRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.AssignCommissionRuleEmployeesResponse>(
    `/api/v1/finance/commission-rules/${param0}/employees/assign`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/commission-rules/${param0}/employees/remove */
export async function settlementServiceRemoveCommissionRuleEmployees(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceRemoveCommissionRuleEmployeesParams,
  body: API.RemoveCommissionRuleEmployeesRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.RemoveCommissionRuleEmployeesResponse>(
    `/api/v1/finance/commission-rules/${param0}/employees/remove`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/commissions/employees */
export async function settlementServiceListCommissionEmployees(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListCommissionEmployeesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListCommissionEmployeesResponse>(
    "/api/v1/finance/commissions/employees",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** GetBilledFeeEditPolicy 获取账单创建后的费用修改策略。 GET /api/v1/finance/custom-settings/billed-fee-edit-policy */
export async function settlementServiceGetBilledFeeEditPolicy(options?: {
  [key: string]: any;
}) {
  return request<API.GetBilledFeeEditPolicyResponse>(
    "/api/v1/finance/custom-settings/billed-fee-edit-policy",
    {
      method: "GET",
      ...(options || {}),
    }
  );
}

/** UpdateBilledFeeEditPolicy 更新账单创建后的费用修改策略。 PUT /api/v1/finance/custom-settings/billed-fee-edit-policy */
export async function settlementServiceUpdateBilledFeeEditPolicy(
  body: API.UpdateBilledFeeEditPolicyRequest,
  options?: { [key: string]: any }
) {
  return request<API.UpdateBilledFeeEditPolicyResponse>(
    "/api/v1/finance/custom-settings/billed-fee-edit-policy",
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** GetCreditLimitControlPolicy 获取往来单位信用额度管控策略。 GET /api/v1/finance/custom-settings/credit-limit-control-policy */
export async function settlementServiceGetCreditLimitControlPolicy(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetCreditLimitControlPolicyParams,
  options?: { [key: string]: any }
) {
  return request<API.GetCreditLimitControlPolicyResponse>(
    "/api/v1/finance/custom-settings/credit-limit-control-policy",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** UpdateCreditLimitControlPolicy 更新往来单位信用额度管控策略。 PUT /api/v1/finance/custom-settings/credit-limit-control-policy */
export async function settlementServiceUpdateCreditLimitControlPolicy(
  body: API.UpdateCreditLimitControlPolicyRequest,
  options?: { [key: string]: any }
) {
  return request<API.UpdateCreditLimitControlPolicyResponse>(
    "/api/v1/finance/custom-settings/credit-limit-control-policy",
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** ListFeeLedger 获取当前组织全部业务线的应收应付费用总台账。 GET /api/v1/finance/fees */
export async function settlementServiceListFeeLedger(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListFeeLedgerParams,
  options?: { [key: string]: any }
) {
  return request<API.ListFeeLedgerResponse>("/api/v1/finance/fees", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/finance/fees/orders/${param0} */
export async function settlementServiceGetFeeLedgerOrderDetail(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetFeeLedgerOrderDetailParams,
  options?: { [key: string]: any }
) {
  const { orderId: param0, ...queryParams } = params;
  return request<API.GetFeeLedgerOrderDetailResponse>(
    `/api/v1/finance/fees/orders/${param0}`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/invoice-creation/party-profiles */
export async function settlementServiceListInvoiceProfilesForParty(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListInvoiceProfilesForPartyParams,
  options?: { [key: string]: any }
) {
  return request<API.ListInvoiceProfilesForPartyResponse>(
    "/api/v1/finance/invoice-creation/party-profiles",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/invoices */
export async function settlementServiceListInvoices(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListInvoicesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListInvoicesResponse>("/api/v1/finance/invoices", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/finance/invoices/${param0} */
export async function settlementServiceGetInvoice(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetInvoiceParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetInvoiceResponse>(`/api/v1/finance/invoices/${param0}`, {
    method: "GET",
    params: { ...queryParams },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/finance/invoices/${param0}/cancel */
export async function settlementServiceCancelInvoice(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceCancelInvoiceParams,
  body: API.CancelInvoiceRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.CancelInvoiceResponse>(
    `/api/v1/finance/invoices/${param0}/cancel`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/invoices/${param0}/red-flush */
export async function settlementServiceRedFlushInvoice(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceRedFlushInvoiceParams,
  body: API.RedFlushInvoiceRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.RedFlushInvoiceResponse>(
    `/api/v1/finance/invoices/${param0}/red-flush`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      params: { ...queryParams },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/invoices/${param0}/revision-impact */
export async function settlementServiceGetInvoiceRevisionImpact(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetInvoiceRevisionImpactParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetInvoiceRevisionImpactResponse>(
    `/api/v1/finance/invoices/${param0}/revision-impact`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/invoices/creation-bills */
export async function settlementServiceListInvoiceCreationBills(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListInvoiceCreationBillsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListInvoiceCreationBillsResponse>(
    "/api/v1/finance/invoices/creation-bills",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/invoices/creation-profiles */
export async function settlementServiceListInvoiceProfilesForBill(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListInvoiceProfilesForBillParams,
  options?: { [key: string]: any }
) {
  return request<API.ListInvoiceProfilesForBillResponse>(
    "/api/v1/finance/invoices/creation-profiles",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/invoices/register */
export async function settlementServiceRegisterInvoices(
  body: API.RegisterInvoicesRequest,
  options?: { [key: string]: any }
) {
  return request<API.RegisterInvoicesResponse>(
    "/api/v1/finance/invoices/register",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/invoices/revise */
export async function settlementServiceReviseInvoiceRegistrations(
  body: API.ReviseInvoiceRegistrationsRequest,
  options?: { [key: string]: any }
) {
  return request<API.ReviseInvoiceRegistrationsResponse>(
    "/api/v1/finance/invoices/revise",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 对冲单：按组织、结算单位和账单币种预览双方未结余额，提交即生效，按同账单结算顺序删除。 GET /api/v1/finance/nettings */
export async function settlementServiceListNettings(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListNettingsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListNettingsResponse>("/api/v1/finance/nettings", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/finance/nettings */
export async function settlementServiceCreateNetting(
  body: API.CreateNettingRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateNettingResponse>("/api/v1/finance/nettings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/finance/nettings/${param0} */
export async function settlementServiceGetNetting(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceGetNettingParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetNettingResponse>(`/api/v1/finance/nettings/${param0}`, {
    method: "GET",
    params: { ...queryParams },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 DELETE /api/v1/finance/nettings/${param0} */
export async function settlementServiceDeleteNetting(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceDeleteNettingParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteNettingResponse>(
    `/api/v1/finance/nettings/${param0}`,
    {
      method: "DELETE",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/nettings/preview */
export async function settlementServicePreviewNetting(
  body: API.PreviewNettingRequest,
  options?: { [key: string]: any }
) {
  return request<API.PreviewNettingResponse>(
    "/api/v1/finance/nettings/preview",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/settlement-party-options */
export async function settlementServiceListFinanceSettlementPartyOptions(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListFinanceSettlementPartyOptionsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListFinanceSettlementPartyOptionsResponse>(
    "/api/v1/finance/settlement-party-options",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/verifications */
export async function settlementServiceListVerifications(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListVerificationsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListVerificationsResponse>(
    "/api/v1/finance/verifications",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/finance/verifications */
export async function settlementServiceCreateVerification(
  body: API.CreateVerificationRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateVerificationResponse>(
    "/api/v1/finance/verifications",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 DELETE /api/v1/finance/verifications/${param0} */
export async function settlementServiceDeleteVerification(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceDeleteVerificationParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteVerificationResponse>(
    `/api/v1/finance/verifications/${param0}`,
    {
      method: "DELETE",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/verifications/bill-candidates */
export async function settlementServiceListVerificationBillCandidates(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListVerificationBillCandidatesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListVerificationBillCandidatesResponse>(
    "/api/v1/finance/verifications/bill-candidates",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/finance/verifications/cashflow-candidates */
export async function settlementServiceListVerificationCashflowCandidates(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.SettlementServiceListVerificationCashflowCandidatesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListVerificationCashflowCandidatesResponse>(
    "/api/v1/finance/verifications/cashflow-candidates",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}
