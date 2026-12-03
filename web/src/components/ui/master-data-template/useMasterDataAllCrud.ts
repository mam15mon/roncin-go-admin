import {
  type QueryKey,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ensureListResponse, isWriteResponse, unwrapList } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import type { BaseMasterDataItem } from './types';

type WriteResponse<T> = { data?: T; success?: boolean } | undefined;

export interface UseMasterDataAllCrudOptions<
  TItem extends BaseMasterDataItem,
  TApiItem = unknown,
  TFormValues = Record<string, unknown>,
> {
  entityName: string;
  queryKey: QueryKey;
  fetchAll: (
    signal?: AbortSignal,
  ) => Promise<{ data?: TApiItem[]; success?: boolean } | undefined>;
  mapItem: (apiItem: TApiItem) => TItem;
  createItem?: (values: TFormValues) => Promise<WriteResponse<TApiItem>>;
  /** 编辑传入表单值，启停传入原记录。 */
  updateItem?: (
    id: string,
    values: TFormValues | TItem,
    enabled: boolean,
    currentRecord: TItem,
  ) => Promise<WriteResponse<TApiItem>>;
}

type WriteVariables<TItem, TFormValues> =
  | { type: 'create'; values: TFormValues }
  | {
      type: 'update';
      values: TFormValues | TItem;
      enabled: boolean;
      record: TItem;
    };

export function useMasterDataAllCrud<
  TItem extends BaseMasterDataItem,
  TApiItem = unknown,
  TFormValues = Record<string, unknown>,
>({
  entityName,
  queryKey,
  fetchAll,
  mapItem,
  createItem,
  updateItem,
}: UseMasterDataAllCrudOptions<TItem, TApiItem, TFormValues>) {
  const queryClient = useQueryClient();
  const listQuery = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const fallback = `${entityName}主数据加载失败`;
      try {
        const response = ensureListResponse(await fetchAll(signal), fallback);
        return unwrapList(response).map(mapItem);
      } catch (error) {
        throw new Error(getErrorMessage(error, fallback));
      }
    },
    meta: { silent: true },
  });
  const data = listQuery.data ?? [];

  const writeMutation = useMutation({
    mutationFn: async (variables: WriteVariables<TItem, TFormValues>) => {
      const response =
        variables.type === 'create'
          ? await createItem?.(variables.values)
          : await updateItem?.(
              variables.record.id,
              variables.values,
              variables.enabled,
              variables.record,
            );

      if (!isWriteResponse(response, true)) return false;
      if (!response?.data) throw new Error(`${entityName}响应缺少数据`);
      mapItem(response.data);
      await queryClient.invalidateQueries({ queryKey });
      return true;
    },
    meta: { silent: true },
  });

  return {
    data,
    loading: listQuery.isFetching,
    isError: listQuery.isError,
    error: listQuery.error,
    hasData: listQuery.data !== undefined,
    reload: async () => {
      await listQuery.refetch();
    },
    handleCreate: (values: TFormValues) =>
      writeMutation.mutateAsync({ type: 'create', values }),
    handleUpdate: async (id: string, values: TFormValues) => {
      if (!updateItem) return false;
      const record = data.find((item) => item.id === id);
      if (!record) throw new Error(`待更新${entityName}不存在`);
      return writeMutation.mutateAsync({
        type: 'update',
        values,
        enabled: record.enabled,
        record,
      });
    },
    handleToggleActive: (record: TItem) =>
      writeMutation.mutateAsync({
        type: 'update',
        values: record,
        enabled: !record.enabled,
        record,
      }),
  };
}
