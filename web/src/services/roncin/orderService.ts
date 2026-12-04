// @ts-ignore
/* eslint-disable */
import { request } from "@/utils/requestClient";

/** 此处后端没有提供注释 GET /api/v1/order-personnel-options */
export async function orderServiceListPersonnelOptions(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceListPersonnelOptionsParams,
  options?: { [key: string]: any }
) {
  return request<API.ListPersonnelOptionsResponse>(
    "/api/v1/order-personnel-options",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/order-reference-check */
export async function orderServiceCheckOrderReference(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceCheckOrderReferenceParams,
  options?: { [key: string]: any }
) {
  return request<API.CheckOrderReferenceResponse>(
    "/api/v1/order-reference-check",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/orders */
export async function orderServiceListOrders(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceListOrdersParams,
  options?: { [key: string]: any }
) {
  return request<API.ListOrdersResponse>("/api/v1/orders", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/orders */
export async function orderServiceCreateOrder(
  body: API.CreateOrderRequest,
  options?: { [key: string]: any }
) {
  return request<API.CreateOrderResponse>("/api/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/orders/${param0} */
export async function orderServiceGetOrder(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceGetOrderParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.GetOrderResponse>(`/api/v1/orders/${param0}`, {
    method: "GET",
    params: { ...queryParams },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 PUT /api/v1/orders/${param0} */
export async function orderServiceUpdateOrder(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceUpdateOrderParams,
  body: API.UpdateOrderRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.UpdateOrderResponse>(`/api/v1/orders/${param0}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    params: { ...queryParams },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /api/v1/orders/${param0}/closure */
export async function orderServiceTransitionOrderClosure(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceTransitionOrderClosureParams,
  body: API.TransitionOrderClosureRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.TransitionOrderClosureResponse>(
    `/api/v1/orders/${param0}/closure`,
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

/** 此处后端没有提供注释 POST /api/v1/orders/${param0}/delete */
export async function orderServiceDeleteOrder(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceDeleteOrderParams,
  body: API.DeleteOrderRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.DeleteOrderResponse>(`/api/v1/orders/${param0}/delete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    params: { ...queryParams },
    data: body,
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/orders/${param0}/import-handling */
export async function orderServiceGetImportHandling(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceGetImportHandlingParams,
  options?: { [key: string]: any }
) {
  const { orderId: param0, ...queryParams } = params;
  return request<API.GetImportHandlingResponse>(
    `/api/v1/orders/${param0}/import-handling`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 PUT /api/v1/orders/${param0}/import-handling */
export async function orderServiceSaveImportHandling(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceSaveImportHandlingParams,
  body: API.SaveImportHandlingRequest,
  options?: { [key: string]: any }
) {
  const { orderId: param0, ...queryParams } = params;
  return request<API.SaveImportHandlingResponse>(
    `/api/v1/orders/${param0}/import-handling`,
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

/** 此处后端没有提供注释 GET /api/v1/orders/${param0}/import-handling/events */
export async function orderServiceListImportHandlingEvents(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceListImportHandlingEventsParams,
  options?: { [key: string]: any }
) {
  const { orderId: param0, ...queryParams } = params;
  return request<API.ListImportHandlingEventsResponse>(
    `/api/v1/orders/${param0}/import-handling/events`,
    {
      method: "GET",
      params: {
        ...queryParams,
      },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 GET /api/v1/orders/${param0}/same-batch */
export async function orderServiceListSameBatchOrders(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceListSameBatchOrdersParams,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.ListSameBatchOrdersResponse>(
    `/api/v1/orders/${param0}/same-batch`,
    {
      method: "GET",
      params: { ...queryParams },
      ...(options || {}),
    }
  );
}

/** 此处后端没有提供注释 POST /api/v1/orders/${param0}/status */
export async function orderServiceTransitionOrderStatus(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceTransitionOrderStatusParams,
  body: API.TransitionOrderStatusRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.TransitionOrderStatusResponse>(
    `/api/v1/orders/${param0}/status`,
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

/** 此处后端没有提供注释 POST /api/v1/orders/${param0}/termination */
export async function orderServiceTransitionOrderTermination(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceTransitionOrderTerminationParams,
  body: API.TransitionOrderTerminationRequest,
  options?: { [key: string]: any }
) {
  const { id: param0, ...queryParams } = params;
  return request<API.TransitionOrderTerminationResponse>(
    `/api/v1/orders/${param0}/termination`,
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

/** 此处后端没有提供注释 GET /api/v1/orders/export */
export async function orderServiceExportOrders(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceExportOrdersParams,
  options?: { [key: string]: any }
) {
  return request<API.ExportOrdersResponse>("/api/v1/orders/export", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 GET /api/v1/orders/sea-master-bill-candidate */
export async function orderServiceMatchSeaMasterBillCandidate(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.OrderServiceMatchSeaMasterBillCandidateParams,
  options?: { [key: string]: any }
) {
  return request<API.MatchSeaMasterBillCandidateResponse>(
    "/api/v1/orders/sea-master-bill-candidate",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}
