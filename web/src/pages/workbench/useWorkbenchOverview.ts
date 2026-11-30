import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import {
  workbenchOverviewKey,
  workbenchOverviewOptions,
} from '@/features/finance/commission-monthly';

export function useWorkbenchOverview(organizationId?: string) {
  const queryClient = useQueryClient();
  const { data, isPending, isError } = useQuery({
    ...workbenchOverviewOptions(organizationId),
    // 返回工作台时同步最新业务事实。
    refetchOnMount: 'always',
  });

  const reload = useCallback(
    () => queryClient.refetchQueries({ queryKey: workbenchOverviewKey }),
    [queryClient],
  );
  return { loading: isPending, data, error: isError, reload };
}
