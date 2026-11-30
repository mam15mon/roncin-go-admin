import {
  getPermissionGroupSegments,
  isSensitivePermission,
} from '../permissionGrouping';

export type PermissionAction = {
  key: string;
  name: string;
  group: string;
  description?: string;
  level: 'read' | 'regular' | 'sensitive';
};

export type PermissionResource = {
  id: string; // 唯一分组标识，例如 "订单管理 · 海运出口（SE） · 订单"
  module: string; // 顶级服务模块，例如 "订单管理"
  name: string; // 资源名称，例如 "订单" 或 "集装箱"
  fullPath: string; // 完整路径，例如 "订单管理 · 海运出口（SE） · 订单"
  allActions: PermissionAction[];
};

export type PermissionModule = {
  id: string;
  name: string;
  resources: PermissionResource[];
};

export type PermissionMatrixModel = {
  modules: PermissionModule[];
};

const CANONICAL_MODULE_ORDER = [
  '订单管理',
  '费用管理',
  '业务资料',
  '主数据',
  '系统管理',
];

/**
 * 判断是否为查看/只读类权限。
 * 规则：以 .read 结尾，或包含 .read.，或为平台访问基础权限，或中文名称以“查看”/“访问”开头。
 */
export function isReadPermission(key: string, name?: string): boolean {
  const lowerKey = key.toLowerCase();
  const lowerName = (name ?? '').toLowerCase();
  return (
    lowerKey.endsWith('.read') ||
    lowerKey.includes('.read.') ||
    lowerKey === 'system.platform.access' ||
    lowerName.startsWith('查看') ||
    lowerName.startsWith('访问')
  );
}

/**
 * 将平铺的权限清单按业务模块、业务线与功能组织为权限矩阵。
 */
export function buildPermissionMatrix(
  permissions: API.AdminPermission[],
): PermissionMatrixModel {
  // 按分组路径聚合成资源对象
  const resourceMap = new Map<string, PermissionResource>();
  const resourceList: PermissionResource[] = [];

  for (const perm of permissions) {
    if (!perm.key) continue;
    const key = perm.key;
    const name = perm.name ?? perm.key;
    const group = perm.group || '其他功能';
    const level = isSensitivePermission(key, name)
      ? 'sensitive'
      : isReadPermission(key, name)
        ? 'read'
        : 'regular';

    const action: PermissionAction = {
      key,
      name,
      group,
      description: perm.description,
      level,
    };

    const segments = getPermissionGroupSegments(group);
    const moduleName = segments[0] || '其他功能';
    const resourceName =
      segments.length >= 3
        ? segments.slice(2).join(' · ')
        : segments[1] || segments[0];
    const resourceId = group;

    let resource = resourceMap.get(resourceId);
    if (!resource) {
      resource = {
        id: resourceId,
        module: moduleName,
        name: resourceName,
        fullPath: group,
        allActions: [],
      };
      resourceMap.set(resourceId, resource);
      resourceList.push(resource);
    }

    resource.allActions.push(action);
  }

  // 按服务模块聚合
  const moduleMap = new Map<string, PermissionModule>();
  for (const res of resourceList) {
    let mod = moduleMap.get(res.module);
    if (!mod) {
      mod = {
        id: res.module,
        name: res.module,
        resources: [],
      };
      moduleMap.set(res.module, mod);
    }
    mod.resources.push(res);
  }

  // 稳定排序模块：常用规范模块在前，其他模块跟在后面
  const sortedModules: PermissionModule[] = [];
  for (const modName of CANONICAL_MODULE_ORDER) {
    const mod = moduleMap.get(modName);
    if (mod) {
      sortedModules.push(mod);
      moduleMap.delete(modName);
    }
  }
  for (const mod of moduleMap.values()) {
    sortedModules.push(mod);
  }

  return {
    modules: sortedModules,
  };
}
