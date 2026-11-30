// @ts-ignore
/* eslint-disable */
import { request } from "@/utils/requestClient";

/** ListMyCommissionApplications 返回本人月度提成申请历史，服务端分页并支持状态过滤。 GET /api/v1/workbench/commission-applications */
export async function workbenchServiceListMyCommissionApplications(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServiceListMyCommissionApplicationsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListMyCommissionApplicationsResponse>(
    "/api/v1/workbench/commission-applications",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** GetMyCommissionApplication 返回本人单张申请详情：申请头、提交/决策版本审计
 与明细快照；查询他人申请稳定返回不存在。 GET /api/v1/workbench/commission-applications/${param0} */
export async function workbenchServiceGetMyCommissionApplication(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServiceGetMyCommissionApplicationParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetMyCommissionApplicationResponse>(
    `/api/v1/workbench/commission-applications/${param0}`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 DELETE /api/v1/workbench/commission-applications/${param0} */
export async function workbenchServiceDeleteMyCommissionApplication(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServiceDeleteMyCommissionApplicationParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteMyCommissionApplicationResponse>(
    `/api/v1/workbench/commission-applications/${param0}`,
    {
      method: "DELETE",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** PreviewMyCommissionApplication 预览截至上月末的申请，或按原截止日重算本人已驳回的申请。 GET /api/v1/workbench/commission-applications/preview */
export async function workbenchServicePreviewMyCommissionApplication(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServicePreviewMyCommissionApplicationParams,
  options?: { [key: string]: any }
) {
  return request<API.PreviewMyCommissionApplicationResponse>(
    "/api/v1/workbench/commission-applications/preview",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** ResubmitMyCommissionApplication 显式重提本人被驳回的月度申请：按申请 ID 与
 expected_version 定位原申请（会话固定本人与当前组织），服务端按上游当前
 事实逐笔刷新明细快照金额/方案/指纹（来源失效或提成已被取消/冲销的明细
 剔除并留审计），版本递增并回到财务待审。 POST /api/v1/workbench/commission-applications/resubmit */
export async function workbenchServiceResubmitMyCommissionApplication(
  body: API.ResubmitMyCommissionApplicationRequest,
  options?: { [key: string]: any }
) {
  return request<API.ResubmitMyCommissionApplicationResponse>(
    "/api/v1/workbench/commission-applications/resubmit",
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

/** SubmitMyCommissionApplication 提交本人月度提成申请（仅用于新建）：无业务参数，
 服务端以当前会话组织与本人身份全量重算候选并固化申请头与明细快照；当前
 自然月、空候选与已进入有效申请的提成将被拒绝。当月已存在任何状态的申请头
 时稳定冲突，重提必须走 ResubmitMyCommissionApplication 显式定位原申请。 POST /api/v1/workbench/commission-applications/submit */
export async function workbenchServiceSubmitMyCommissionApplication(
  body: API.SubmitMyCommissionApplicationRequest,
  options?: { [key: string]: any }
) {
  return request<API.SubmitMyCommissionApplicationResponse>(
    "/api/v1/workbench/commission-applications/submit",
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

/** 此处后端没有提供注释 GET /api/v1/workbench/commission-estimate */
export async function workbenchServiceGetMyCommissionEstimate(options?: {
  [key: string]: any;
}) {
  return request<API.GetMyCommissionEstimateResponse>(
    "/api/v1/workbench/commission-estimate",
    {
      method: "GET",
      ...(options || {}),
    }
  );
}

/** ListMyOpenAbnormalCases 返回本人协作订单上的进行中异常明细。 GET /api/v1/workbench/my-open-abnormal-cases */
export async function workbenchServiceListMyOpenAbnormalCases(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServiceListMyOpenAbnormalCasesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListMyOpenAbnormalCasesResponse>(
    "/api/v1/workbench/my-open-abnormal-cases",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** ListMyReceivables 返回与本人提成归属相关的已确认应收未结项，服务端分页。 GET /api/v1/workbench/my-receivables */
export async function workbenchServiceListMyReceivables(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServiceListMyReceivablesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListMyReceivablesResponse>(
    "/api/v1/workbench/my-receivables",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** ListMyRecentOrders 返回本人真实协作且具备对应业务读取权限的近期出口订单，服务端分页。 GET /api/v1/workbench/my-recent-orders */
export async function workbenchServiceListMyRecentOrders(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServiceListMyRecentOrdersParams,
  options?: { [key: string]: any }
) {
  return request<API.ListMyRecentOrdersResponse>(
    "/api/v1/workbench/my-recent-orders",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** ListMyUnbilledFees 返回本人协作订单上仍需记账的未建账费用明细。 GET /api/v1/workbench/my-unbilled-fees */
export async function workbenchServiceListMyUnbilledFees(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.WorkbenchServiceListMyUnbilledFeesParams,
  options?: { [key: string]: any }
) {
  return request<API.ListMyUnbilledFeesResponse>(
    "/api/v1/workbench/my-unbilled-fees",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** GetWorkbenchOverview 返回模块门禁、本人提成状态汇总、近期订单、可靠作业
 待办计数与当前用户有权查看的财务/审批摘要。 GET /api/v1/workbench/overview */
export async function workbenchServiceGetWorkbenchOverview(options?: {
  [key: string]: any;
}) {
  return request<API.GetWorkbenchOverviewResponse>(
    "/api/v1/workbench/overview",
    {
      method: "GET",
      ...(options || {}),
    }
  );
}
