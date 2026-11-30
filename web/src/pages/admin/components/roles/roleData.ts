import { queryOptions } from '@tanstack/react-query';
import {
  adminServiceListPermissions,
  adminServiceListRoles,
} from '@/services/roncin/adminService';
import { ensureListResponse, unwrapList } from '@/utils/api';

export const roleListQuery = queryOptions({
  queryKey: ['admin', 'roles'],
  queryFn: async () =>
    unwrapList(
      ensureListResponse(await adminServiceListRoles(), '读取角色失败'),
    ),
});

export const permissionCatalogQuery = queryOptions({
  queryKey: ['admin', 'permissions'],
  queryFn: async () =>
    unwrapList(
      ensureListResponse(
        await adminServiceListPermissions(),
        '加载权限字典失败',
      ),
    ),
  meta: { errorMessage: '加载权限字典失败' },
});

export const roleListUrl = '/admin?tab=roles';

export type RoleWorkspaceRoute =
  | { mode: 'create' }
  | { mode: 'edit' | 'copy'; id: string };

export function getRoleWorkspaceRoute(
  search: string,
): RoleWorkspaceRoute | undefined {
  const query = new URLSearchParams(search);
  if (query.get('tab') !== 'roles') return undefined;
  const mode = query.get('roleAction');
  if (mode === 'create') return { mode };
  const id = query.get('roleId');
  if (id && (mode === 'edit' || mode === 'copy')) return { mode, id };
  return undefined;
}

export function roleWorkspaceUrl(route: RoleWorkspaceRoute) {
  const query = new URLSearchParams({ tab: 'roles', roleAction: route.mode });
  if ('id' in route) query.set('roleId', route.id);
  return `/admin?${query}`;
}

export function roleMembersUrl(roleId: string) {
  return `/admin?${new URLSearchParams({ tab: 'users', roleId })}`;
}
