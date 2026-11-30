import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import Decimal from 'decimal.js';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  workbenchServiceGetMyCommissionEstimate,
  workbenchServiceGetWorkbenchOverview,
  workbenchServiceListMyCommissionApplications,
  workbenchServicePreviewMyCommissionApplication,
} from '@/services/roncin/workbenchService';
import { ensureListResponse, unwrapPage } from '@/utils/api';

export const workbenchOverviewKey = ['workbench', 'overview'] as const;
export const applicationsKey = ['monthly-commission'] as const;
const previewKey = [...applicationsKey, 'preview'] as const;

export function workbenchOverviewOptions(organizationId?: string) {
  return queryOptions({
    queryKey: [...workbenchOverviewKey, { organizationId }],
    queryFn: async () => {
      const response = await workbenchServiceGetWorkbenchOverview();
      if (!response?.data) throw new Error('工作台数据加载失败');
      return response.data;
    },
    meta: { silent: true },
  });
}

export function useMyCommissionAccess() {
  const { initialState } = useInitialState();
  const user = initialState?.currentUser;
  const access = useAccess();
  return Boolean(
    user?.id &&
      access.canAccessPlatform &&
      access.canOperateOrganization(user.currentOrganization?.id),
  );
}

export function myCommissionApplicationsOptions(
  params: API.WorkbenchServiceListMyCommissionApplicationsParams,
) {
  return queryOptions({
    queryKey: [...applicationsKey, 'applications', params],
    queryFn: async () =>
      unwrapPage(
        ensureListResponse(
          await workbenchServiceListMyCommissionApplications(params),
          '申请记录加载失败',
        ),
      ),
    refetchOnWindowFocus: true,
    meta: { silent: true },
  });
}

export function useMyCommissionApplications(
  params: API.WorkbenchServiceListMyCommissionApplicationsParams,
  enabled: boolean,
) {
  return useQuery({ ...myCommissionApplicationsOptions(params), enabled });
}

export function useMyCommission() {
  const enabled = useMyCommissionAccess();
  const { initialState } = useInitialState();
  const organizationId = initialState?.currentUser?.currentOrganization?.id;
  const overview = useQuery({
    ...workbenchOverviewOptions(organizationId),
    enabled,
  });
  const eligible = enabled && overview.data?.hasCommissionEligibility === true;
  const estimate = useQuery({
    queryKey: [...applicationsKey, 'estimate'],
    enabled: eligible,
    refetchOnMount: 'always',
    meta: { silent: true },
    queryFn: async () => {
      const response = await workbenchServiceGetMyCommissionEstimate();
      if (!response?.data) throw new Error('累计预估加载失败');
      return response.data;
    },
  });
  const preview = useQuery({
    queryKey: previewKey,
    enabled: eligible,
    refetchOnMount: 'always',
    meta: { silent: true },
    queryFn: async () => {
      const response = await workbenchServicePreviewMyCommissionApplication({});
      if (!response?.data) throw new Error('申请预览加载失败');
      return response.data;
    },
  });

  return { enabled, eligible, overview, estimate, preview };
}

export function useResubmissionPreview(
  applicationId?: string,
  expectedVersion?: string,
) {
  const enabled = useMyCommissionAccess();
  return useQuery({
    // 重提成功后原版本不再可预览，申请列表刷新时无需重查这个确认快照。
    queryKey: [
      'workbench',
      'commission-resubmission-preview',
      { applicationId, expectedVersion },
    ],
    enabled: enabled && Boolean(applicationId && expectedVersion),
    refetchOnMount: 'always',
    meta: { silent: true },
    queryFn: async () => {
      const response = await workbenchServicePreviewMyCommissionApplication({
        applicationId,
        expectedVersion,
      });
      if (!response?.data) throw new Error('重提预览加载失败');
      return response.data;
    },
  });
}

export function useRefreshMyCommission() {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: applicationsKey }),
      client.invalidateQueries({ queryKey: workbenchOverviewKey }),
    ]);
  };
}

export function previewBlockReason(preview?: API.FinanceCommissionEstimate) {
  if (!preview) return undefined;
  if (new Decimal(preview.totalCommissionAmount ?? '0').isNegative())
    return '当前净额为负，将在以后的申请中抵扣。';
  if (!preview.lines?.length)
    return '截至上月末暂无新增可计提订单。本月已核销或对冲的订单下月计入。';
  return undefined;
}
