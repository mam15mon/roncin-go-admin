/** 计算新增权限的完整依赖，并移除因取消前置权限而失效的已选项。 */
export function applyPermissionLinkage(
  previousKeys: string[],
  nextKeys: string[],
  requiresByPermission: Readonly<Record<string, string[]>>,
): string[] {
  const previous = new Set(previousKeys);
  const result = new Set(nextKeys);
  const expanded = new Set<string>();

  const expand = (key: string) => {
    if (expanded.has(key)) return;
    expanded.add(key);
    for (const required of requiresByPermission[key] ?? []) {
      result.add(required);
      expand(required);
    }
  };
  for (const key of nextKeys) {
    if (!previous.has(key)) expand(key);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const key of result) {
      if (
        (requiresByPermission[key] ?? []).some(
          (required) => !result.has(required),
        )
      ) {
        result.delete(key);
        changed = true;
      }
    }
  }
  return [...result];
}

/** 只返回整条前置依赖链都能授予的权限，避免模板或批量操作越权补齐。 */
export function closeGrantableSelection(
  requestedKeys: string[],
  available: ReadonlySet<string>,
  requiresByPermission: Readonly<Record<string, string[]>>,
): string[] {
  const grantable = requestedKeys.filter((key) => {
    if (!available.has(key)) return false;
    const closure = applyPermissionLinkage([], [key], requiresByPermission);
    return closure.every((required) => available.has(required));
  });
  return applyPermissionLinkage([], grantable, requiresByPermission);
}
