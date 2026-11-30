// @ts-ignore
/* eslint-disable */
import { request } from "@/utils/requestClient";

/** 此处后端没有提供注释 GET /api/v1/admin/audit-logs */
export async function adminServiceListAuditLogs(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceListAuditLogsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListAuditLogsResponse>("/api/v1/admin/audit-logs", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/admin/dingtalk/authorizations */
export async function adminServiceBatchAuthorizeDingTalkUsers(
  body: API.BatchAuthorizeDingTalkUsersRequest,
  options?: { [key: string]: any }
) {
  return request<API.BatchAuthorizeDingTalkUsersResponse>(
    "/api/v1/admin/dingtalk/authorizations",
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

/** 此处后端没有提供注释 POST /api/v1/admin/dingtalk/directory-syncs */
export async function adminServiceStartDingTalkDirectorySync(
  body: API.StartDingTalkDirectorySyncRequest,
  options?: { [key: string]: any }
) {
  return request<API.StartDingTalkDirectorySyncResponse>(
    "/api/v1/admin/dingtalk/directory-syncs",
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

/** 此处后端没有提供注释 GET /api/v1/admin/dingtalk/directory-syncs/${param0} */
export async function adminServiceGetDingTalkDirectorySync(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceGetDingTalkDirectorySyncParams,
  options?: { [key: string]: any }
) {
  const { taskId: param0, ...queryParams } = params;
  return request<API.GetDingTalkDirectorySyncResponse>(
    `/api/v1/admin/dingtalk/directory-syncs/${param0}`,
    {
      method: "GET",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/admin/dingtalk/directory-syncs/latest */
export async function adminServiceGetLatestDingTalkDirectorySync(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceGetLatestDingTalkDirectorySyncParams,
  options?: { [key: string]: any }
) {
  return request<API.GetLatestDingTalkDirectorySyncResponse>(
    "/api/v1/admin/dingtalk/directory-syncs/latest",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/admin/notification-tests/preview */
export async function adminServicePreviewNotificationTest(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServicePreviewNotificationTestParams,
  options?: { [key: string]: any }
) {
  return request<API.PreviewNotificationTestResponse>(
    "/api/v1/admin/notification-tests/preview",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/admin/notification-tests/send */
export async function adminServiceSendNotificationTest(
  body: API.SendNotificationTestRequest,
  options?: { [key: string]: any }
) {
  return request<API.SendNotificationTestResponse>(
    "/api/v1/admin/notification-tests/send",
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

/** 此处后端没有提供注释 GET /api/v1/admin/notification-tests/types */
export async function adminServiceListNotificationTestTypes(options?: {
  [key: string]: any;
}) {
  return request<API.ListNotificationTestTypesResponse>(
    "/api/v1/admin/notification-tests/types",
    {
      method: "GET",
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/admin/organizations */
export async function adminServiceListOrganizations(options?: {
  [key: string]: any;
}) {
  return request<API.ListOrganizationsResponse>("/api/v1/admin/organizations", {
    method: "GET",
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/admin/organizations */
export async function adminServiceCreateOrganization(
  body: API.CreateOrganizationRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateOrganizationResponse>(
    "/api/v1/admin/organizations",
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

/** 此处后端没有提供注释 PUT /api/v1/admin/organizations/${param0} */
export async function adminServiceUpdateOrganization(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceUpdateOrganizationParams,
  body: API.UpdateOrganizationRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdateOrganizationResponse>(
    `/api/v1/admin/organizations/${param0}`,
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

/** ListOrganizationRoles 返回组织所属工作区的角色候选，供成员新建、编辑及角色查看。
 允许查看角色、编辑用户或新建用户的调用者；仅有用户写权限时返回启用角色的候选资料。 GET /api/v1/admin/organizations/${param0}/roles */
export async function adminServiceListOrganizationRoles(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceListOrganizationRolesParams,
  options?: { [key: string]: any }
) {
  const { organizationId: param0, ...queryParams } = params;
  return request<API.ListOrganizationRolesResponse>(
    `/api/v1/admin/organizations/${param0}/roles`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/admin/permissions */
export async function adminServiceListPermissions(options?: {
  [key: string]: any;
}) {
  return request<API.ListPermissionsResponse>("/api/v1/admin/permissions", {
    method: "GET",
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/admin/roles */
export async function adminServiceListRoles(options?: { [key: string]: any }) {
  return request<API.ListRolesResponse>("/api/v1/admin/roles", {
    method: "GET",
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/admin/roles */
export async function adminServiceCreateRole(
  body: API.CreateRoleRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateRoleResponse>("/api/v1/admin/roles", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 PUT /api/v1/admin/roles/${param0} */
export async function adminServiceUpdateRole(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceUpdateRoleParams,
  body: API.UpdateRoleRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdateRoleResponse>(`/api/v1/admin/roles/${param0}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    params: { ...queryParams },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 DELETE /api/v1/admin/roles/${param0} */
export async function adminServiceDeleteRole(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceDeleteRoleParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteRoleResponse>(`/api/v1/admin/roles/${param0}`, {
    method: "DELETE",
    params: { ...queryParams },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/admin/users */
export async function adminServiceListUsers(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceListUsersParams,
  options?: { [key: string]: any }
) {
  return request<API.ListUsersResponse>("/api/v1/admin/users", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/admin/users */
export async function adminServiceCreateUser(
  body: API.CreateUserRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateUserResponse>("/api/v1/admin/users", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 PUT /api/v1/admin/users/${param0} */
export async function adminServiceUpdateUser(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceUpdateUserParams,
  body: API.UpdateUserRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdateUserResponse>(`/api/v1/admin/users/${param0}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    params: { ...queryParams },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/admin/users/${param0}/dingtalk-authorization */
export async function adminServiceAuthorizeDingTalkUser(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceAuthorizeDingTalkUserParams,
  body: API.AuthorizeDingTalkUserRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.AuthorizeDingTalkUserResponse>(
    `/api/v1/admin/users/${param0}/dingtalk-authorization`,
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

/** 此处后端没有提供注释 GET /api/v1/admin/users/${param0}/memberships */
export async function adminServiceListUserMemberships(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceListUserMembershipsParams,
  options?: { [key: string]: any }
) {
  const { userId: param0, ...queryParams } = params;
  return request<API.ListUserMembershipsResponse>(
    `/api/v1/admin/users/${param0}/memberships`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 PUT /api/v1/admin/users/${param0}/memberships/${param1} */
export async function adminServiceUpdateUserMembership(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceUpdateUserMembershipParams,
  body: API.UpdateUserMembershipRequest,
  options?: { [key: string]: any }
) {
  const { userId: param0, id: param1, ...queryParams } = params;
  return request<API.UpdateUserMembershipResponse>(
    `/api/v1/admin/users/${param0}/memberships/${param1}`,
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

/** 此处后端没有提供注释 DELETE /api/v1/admin/users/${param0}/memberships/${param1} */
export async function adminServiceDeleteUserMembership(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceDeleteUserMembershipParams,
  options?: { [key: string]: any }
) {
  const { userId: param0, id: param1, ...queryParams } = params;
  return request<API.DeleteUserMembershipResponse>(
    `/api/v1/admin/users/${param0}/memberships/${param1}`,
    {
      method: "DELETE",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/admin/users/${param0}/memberships:batchCreate */
export async function adminServiceCreateUserMemberships(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceCreateUserMembershipsParams,
  body: API.CreateUserMembershipsRequest,
  options?: { [key: string]: any }
) {
  const { userId: param0, ...queryParams } = params;
  return request<API.CreateUserMembershipsResponse>(
    `/api/v1/admin/users/${param0}/memberships:batchCreate`,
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

/** 此处后端没有提供注释 PUT /api/v1/admin/users/${param0}/password */
export async function adminServiceResetUserPassword(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceResetUserPasswordParams,
  body: API.ResetUserPasswordRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.ResetUserPasswordResponse>(
    `/api/v1/admin/users/${param0}/password`,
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

/** TerminateUser 办理员工离职，保留全局账号、外部身份和历史业务记录。 POST /api/v1/admin/users/${param0}/termination */
export async function adminServiceTerminateUser(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.AdminServiceTerminateUserParams,
  body: API.TerminateUserRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.TerminateUserResponse>(
    `/api/v1/admin/users/${param0}/termination`,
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
