// @ts-ignore
/* eslint-disable */
import { request } from "@/utils/requestClient";

/** 此处后端没有提供注释 GET /api/v1/partner-assignment-options */
export async function partnerServiceListPartnerAssignmentOptions(options?: {
  [key: string]: any;
}) {
  return request<API.ListPartnerAssignmentOptionsResponse>(
    "/api/v1/partner-assignment-options",
    {
      method: "GET",
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/partner-assignment-options/search */
export async function partnerServiceSearchPartnerAssignmentOptions(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceSearchPartnerAssignmentOptionsParams,
  options?: { [key: string]: any }
) {
  return request<API.SearchPartnerAssignmentOptionsResponse>(
    "/api/v1/partner-assignment-options/search",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/partners */
export async function partnerServiceListPartners(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnersParams,
  options?: { [key: string]: any }
) {
  return request<API.ListPartnersResponse>("/api/v1/partners", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/partners */
export async function partnerServiceCreatePartner(
  body: API.CreatePartnerRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreatePartnerResponse>("/api/v1/partners", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 静态下载路由必须先注册，避免文件路径被识别为往来单位 ID。 GET /api/v1/partners/${param0} */
export async function partnerServiceGetPartner(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceGetPartnerParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetPartnerResponse>(`/api/v1/partners/${param0}`, {
    method: "GET",
    params: { ...queryParams },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0} */
export async function partnerServiceUpdatePartner(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUpdatePartnerParams,
  body: API.UpdatePartnerRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdatePartnerResponse>(`/api/v1/partners/${param0}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    params: { ...queryParams },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/partners/${param0}/accounts */
export async function partnerServiceListPartnerAccounts(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnerAccountsParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.ListPartnerAccountsResponse>(
    `/api/v1/partners/${param0}/accounts`,
    {
      method: "GET",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/partners/${param0}/accounts */
export async function partnerServiceCreatePartnerAccount(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceCreatePartnerAccountParams,
  body: API.CreatePartnerAccountRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.CreatePartnerAccountResponse>(
    `/api/v1/partners/${param0}/accounts`,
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

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0}/accounts/${param1} */
export async function partnerServiceUpdatePartnerAccount(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUpdatePartnerAccountParams,
  body: API.UpdatePartnerAccountRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, id: param1, ...queryParams } = params;
  return request<API.UpdatePartnerAccountResponse>(
    `/api/v1/partners/${param0}/accounts/${param1}`,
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

/** 此处后端没有提供注释 GET /api/v1/partners/${param0}/attachments */
export async function partnerServiceListPartnerAttachments(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnerAttachmentsParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.ListPartnerAttachmentsResponse>(
    `/api/v1/partners/${param0}/attachments`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/partners/${param0}/attachments */
export async function partnerServiceRegisterPartnerAttachment(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceRegisterPartnerAttachmentParams,
  body: API.RegisterPartnerAttachmentRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.RegisterPartnerAttachmentResponse>(
    `/api/v1/partners/${param0}/attachments`,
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

/** 此处后端没有提供注释 GET /api/v1/partners/${param0}/audit-logs */
export async function partnerServiceListPartnerAuditLogs(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnerAuditLogsParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.ListPartnerAuditLogsResponse>(
    `/api/v1/partners/${param0}/audit-logs`,
    {
      method: "GET",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/partners/${param0}/contracts */
export async function partnerServiceListPartnerContracts(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnerContractsParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.ListPartnerContractsResponse>(
    `/api/v1/partners/${param0}/contracts`,
    {
      method: "GET",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/partners/${param0}/contracts */
export async function partnerServiceCreatePartnerContract(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceCreatePartnerContractParams,
  body: API.CreatePartnerContractRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.CreatePartnerContractResponse>(
    `/api/v1/partners/${param0}/contracts`,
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

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0}/contracts/${param1} */
export async function partnerServiceUpdatePartnerContract(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUpdatePartnerContractParams,
  body: API.UpdatePartnerContractRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, id: param1, ...queryParams } = params;
  return request<API.UpdatePartnerContractResponse>(
    `/api/v1/partners/${param0}/contracts/${param1}`,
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

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0}/enabled */
export async function partnerServiceSetPartnerEnabled(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceSetPartnerEnabledParams,
  body: API.SetPartnerEnabledRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.SetPartnerEnabledResponse>(
    `/api/v1/partners/${param0}/enabled`,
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

/** 此处后端没有提供注释 GET /api/v1/partners/${param0}/invoice-profiles */
export async function partnerServiceListPartnerInvoiceProfiles(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnerInvoiceProfilesParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.ListPartnerInvoiceProfilesResponse>(
    `/api/v1/partners/${param0}/invoice-profiles`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/partners/${param0}/invoice-profiles */
export async function partnerServiceCreatePartnerInvoiceProfile(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceCreatePartnerInvoiceProfileParams,
  body: API.CreatePartnerInvoiceProfileRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.CreatePartnerInvoiceProfileResponse>(
    `/api/v1/partners/${param0}/invoice-profiles`,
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

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0}/invoice-profiles/${param1} */
export async function partnerServiceUpdatePartnerInvoiceProfile(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUpdatePartnerInvoiceProfileParams,
  body: API.UpdatePartnerInvoiceProfileRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, id: param1, ...queryParams } = params;
  return request<API.UpdatePartnerInvoiceProfileResponse>(
    `/api/v1/partners/${param0}/invoice-profiles/${param1}`,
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

/** 此处后端没有提供注释 POST /api/v1/partners/${param0}/role-blacklist */
export async function partnerServiceSetPartnerRoleBlacklist(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceSetPartnerRoleBlacklistParams,
  body: API.SetPartnerRoleBlacklistRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.SetPartnerRoleBlacklistResponse>(
    `/api/v1/partners/${param0}/role-blacklist`,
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

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0}/roles */
export async function partnerServiceUpdatePartnerRoles(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUpdatePartnerRolesParams,
  body: API.UpdatePartnerRolesRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.UpdatePartnerRolesResponse>(
    `/api/v1/partners/${param0}/roles`,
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

/** 此处后端没有提供注释 GET /api/v1/partners/${param0}/roles/${param1}/settlement-rules */
export async function partnerServiceListPartnerSettlementRules(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnerSettlementRulesParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, roleType: param1, ...queryParams } = params;
  return request<API.ListPartnerSettlementRulesResponse>(
    `/api/v1/partners/${param0}/roles/${param1}/settlement-rules`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/partners/${param0}/roles/${param1}/settlement-rules */
export async function partnerServiceCreatePartnerSettlementRule(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceCreatePartnerSettlementRuleParams,
  body: API.CreatePartnerSettlementRuleRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, roleType: param1, ...queryParams } = params;
  return request<API.CreatePartnerSettlementRuleResponse>(
    `/api/v1/partners/${param0}/roles/${param1}/settlement-rules`,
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

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0}/roles/${param1}/settlement-rules/${param2} */
export async function partnerServiceUpdatePartnerSettlementRule(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUpdatePartnerSettlementRuleParams,
  body: API.UpdatePartnerSettlementRuleRequest,
  options?: { [key: string]: any }
) {
  const {
    partnerId: param0,
    roleType: param1,
    id: param2,
    ...queryParams
  } = params;
  return request<API.UpdatePartnerSettlementRuleResponse>(
    `/api/v1/partners/${param0}/roles/${param1}/settlement-rules/${param2}`,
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

/** 此处后端没有提供注释 GET /api/v1/partners/${param0}/shipping-presets */
export async function partnerServiceListPartnerShippingPresets(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceListPartnerShippingPresetsParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.ListPartnerShippingPresetsResponse>(
    `/api/v1/partners/${param0}/shipping-presets`,
    {
      method: "GET",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/partners/${param0}/shipping-presets */
export async function partnerServiceCreatePartnerShippingPreset(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceCreatePartnerShippingPresetParams,
  body: API.CreatePartnerShippingPresetRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, ...queryParams } = params;
  return request<API.CreatePartnerShippingPresetResponse>(
    `/api/v1/partners/${param0}/shipping-presets`,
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

/** 此处后端没有提供注释 PUT /api/v1/partners/${param0}/shipping-presets/${param1} */
export async function partnerServiceUpdatePartnerShippingPreset(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUpdatePartnerShippingPresetParams,
  body: API.UpdatePartnerShippingPresetRequest,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, id: param1, ...queryParams } = params;
  return request<API.UpdatePartnerShippingPresetResponse>(
    `/api/v1/partners/${param0}/shipping-presets/${param1}`,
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

/** 此处后端没有提供注释 DELETE /api/v1/partners/${param0}/shipping-presets/${param1} */
export async function partnerServiceUnlinkPartnerShippingPreset(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceUnlinkPartnerShippingPresetParams,
  options?: { [key: string]: any }
) {
  const { partnerId: param0, id: param1, ...queryParams } = params;
  return request<API.UnlinkPartnerShippingPresetResponse>(
    `/api/v1/partners/${param0}/shipping-presets/${param1}`,
    {
      method: "DELETE",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/partners/export */
export async function partnerServiceExportPartners(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.PartnerServiceExportPartnersParams,
  options?: { [key: string]: any }
) {
  return request<API.ExportPartnersResponse>("/api/v1/partners/export", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/partners/import */
export async function partnerServiceImportPartners(
  body: API.ImportPartnersRequest,
  options?: { [key: string]: any }
) {
  return request<API.ImportPartnersResponse>("/api/v1/partners/import", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/partners/import-template */
export async function partnerServiceDownloadPartnerImportTemplate(options?: {
  [key: string]: any;
}) {
  return request<API.DownloadPartnerImportTemplateResponse>(
    "/api/v1/partners/import-template",
    {
      method: "GET",
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/partners/import/parse */
export async function partnerServiceParsePartnerImportExcel(
  body: API.ParsePartnerImportExcelRequest,
  options?: { [key: string]: any }
) {
  return request<API.ParsePartnerImportExcelResponse>(
    "/api/v1/partners/import/parse",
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
