import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { workbenchOverviewOptions } from '@/features/finance/commission-monthly';

export function useWorkbenchOverview(
  organizationId: string | undefined,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const options = workbenchOverviewOptions(organizationId);
  const { data, isLoading, isError, isFetching } = useQuery({
    ...options,
    enabled,
    // 返回工作台时同步最新业务事实。
    refetchOnMount: 'always',
  });

  const reload = useCallback(
    () =>
      queryClient.refetchQueries({
        queryKey: options.queryKey,
        exact: true,
        type: 'active',
      }),
    [options.queryKey, queryClient],
  );
  return {
    loading: isLoading,
    data: enabled ? data : undefined,
    error: enabled && isError,
    isFetching,
    reload,
  };
}
