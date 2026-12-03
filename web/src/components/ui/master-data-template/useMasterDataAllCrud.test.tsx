import { createTestQueryClient } from '@root/tests/queryClientTestUtils';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { BaseMasterDataItem } from './types';
import {
  type UseMasterDataAllCrudOptions,
  useMasterDataAllCrud,
} from './useMasterDataAllCrud';

type ApiItem = { id?: string; code?: string; name?: string; enabled?: boolean };
type FormValues = { name: string };
type Options = UseMasterDataAllCrudOptions<
  BaseMasterDataItem,
  ApiItem,
  FormValues
>;

const queryKey = ['master-data', 'shipping-agents'] as const;
const wireItem = { id: 'agent-1', code: 'AGENT', name: '船代公司' };

function mapItem(item: ApiItem): BaseMasterDataItem {
  if (!item.id || !item.code || !item.name)
    throw new Error('船代响应缺少必填字段');
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    enabled: item.enabled ?? false,
  };
}

function mount(
  options: Pick<Options, 'fetchAll' | 'createItem' | 'updateItem'>,
) {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return {
    queryClient,
    ...renderHook(
      () =>
        useMasterDataAllCrud<BaseMasterDataItem, ApiItem, FormValues>({
          queryKey,
          entityName: '船代',
          mapItem,
          ...options,
        }),
      { wrapper },
    ),
  };
}

describe('useMasterDataAllCrud', () => {
  it('传递 AbortSignal 并将全量响应映射成行模型', async () => {
    const fetchAll = vi
      .fn<Options['fetchAll']>()
      .mockResolvedValue({ data: [wireItem] });
    const { result, queryClient } = mount({ fetchAll });

    await waitFor(() => expect(result.current.hasData).toBe(true));
    expect(fetchAll).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal));
    expect(result.current.data).toEqual([{ ...wireItem, enabled: false }]);
    expect(result.current.loading).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(result.current.error).toBeNull();
    expect(queryClient.getQueryCache().find({ queryKey })?.meta).toEqual({
      silent: true,
    });
  });

  it('卸载时取消尚未返回的全量请求', () => {
    const fetchAll = vi.fn<Options['fetchAll']>(() => new Promise(() => {}));
    const { result, unmount } = mount({ fetchAll });
    const signal = fetchAll.mock.calls[0]?.[0];

    expect(result.current.loading).toBe(true);
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it('首次响应缺失时暴露错误，重试成功的空列表仍为已加载', async () => {
    const fetchAll = vi
      .fn<Options['fetchAll']>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ success: true })
      .mockRejectedValueOnce(new Error('网关超时'));
    const { result } = mount({ fetchAll });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.hasData).toBe(false);
    expect(result.current.error?.message).toBe('船代主数据加载失败');

    await act(() => result.current.reload());
    await waitFor(() => expect(result.current.hasData).toBe(true));
    expect(result.current.data).toEqual([]);
    expect(result.current.isError).toBe(false);
    expect(result.current.error).toBeNull();

    await act(() => result.current.reload());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.hasData).toBe(true);
    expect(result.current.data).toEqual([]);
    expect(result.current.error?.message).toBe('网关超时');
  });

  it('新增、编辑和启用均验证写入报文，每次成功仅失效一次指定查询', async () => {
    const createItem = vi.fn<NonNullable<Options['createItem']>>();
    const updateItem = vi.fn<NonNullable<Options['updateItem']>>();
    const { result, queryClient } = mount({
      fetchAll: async () => ({ data: [wireItem] }),
      createItem,
      updateItem,
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await waitFor(() => expect(result.current.hasData).toBe(true));

    const record = mapItem(wireItem);
    const values = { name: '新船代' };
    const operations = [
      { write: createItem, run: () => result.current.handleCreate(values) },
      {
        write: updateItem,
        run: () => result.current.handleUpdate(record.id, values),
      },
      {
        write: updateItem,
        run: () => result.current.handleToggleActive(record),
      },
    ];

    for (const { write, run } of operations) {
      invalidate.mockClear();
      for (const response of [
        undefined,
        { success: false, data: wireItem },
        { success: true },
        { success: true, data: { name: values.name } },
      ]) {
        write.mockResolvedValueOnce(response);
        await act(async () => expect(await run()).toBe(false));
      }

      write.mockResolvedValueOnce({ data: { id: record.id } });
      await act(async () =>
        expect(run()).rejects.toThrow('船代响应缺少必填字段'),
      );
      expect(invalidate).not.toHaveBeenCalled();

      write.mockResolvedValueOnce({ data: wireItem });
      await act(async () => expect(await run()).toBe(true));
      expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey });
    }

    expect(createItem).toHaveBeenLastCalledWith(values);
    expect(updateItem).toHaveBeenCalledWith(record.id, values, false, record);
    expect(updateItem).toHaveBeenLastCalledWith(
      record.id,
      record,
      true,
      record,
    );
  });
});
