import { useQuery } from '@tanstack/react-query';
import { masterDataServiceListAdministrativeRegions } from '@/services/roncin/masterDataService';
import { ensureListResponse, unwrapList } from '@/utils/api';

export type AdministrativeRegionOption = {
  value: string;
  label: string;
  level: number;
  children?: AdministrativeRegionOption[];
};

export function buildAdministrativeRegionTree(
  items: API.AdministrativeRegion[],
) {
  const options: AdministrativeRegionOption[] = [];
  const byCode = new Map<string, API.AdministrativeRegion>();
  const optionsByCode = new Map<string, AdministrativeRegionOption>();

  for (const item of items) {
    if (item.enabled === false) continue;
    const { code, name, level } = item;
    if (!code || !name || (level !== 1 && level !== 2 && level !== 3)) {
      throw new Error('行政区划数据缺少有效的编码、名称或层级');
    }
    byCode.set(code, item);
    optionsByCode.set(code, { value: code, label: name, level });
  }

  const sortedOptions = [...optionsByCode.values()].sort((left, right) =>
    left.value.localeCompare(right.value),
  );
  for (const option of sortedOptions) {
    const parentCode = byCode.get(option.value)?.parentCode;
    if (parentCode) {
      const parent = optionsByCode.get(parentCode);
      if (parent) {
        parent.children ??= [];
        parent.children.push(option);
      }
    } else if (option.level === 1) {
      options.push(option);
    }
  }

  return { options, byCode };
}

const regionFields = ['provinceCode', 'cityCode', 'districtCode'] as const;

export function splitRegionPath(
  regionCodes: string[] | undefined,
  byCode: Map<string, API.AdministrativeRegion>,
) {
  const address = { provinceCode: '', cityCode: '', districtCode: '' };

  regionCodes?.forEach((code, index) => {
    const level = byCode.get(code)?.level;
    const field = level === undefined ? undefined : regionFields[level - 1];
    if (field) {
      address[field] = code;
    } else {
      const fallbackField = regionFields[index];
      if (fallbackField) address[fallbackField] ||= code;
    }
  });

  return address;
}

export function toRegionPath(address?: {
  provinceCode?: string;
  cityCode?: string;
  districtCode?: string;
}): string[] | undefined {
  if (!address) return undefined;
  const path = [
    address.provinceCode,
    address.cityCode,
    address.districtCode,
  ].filter((code): code is string => Boolean(code));
  return path.length > 0 ? path : undefined;
}

const emptyTree = buildAdministrativeRegionTree([]);

export function useAdministrativeRegionTree(enabled = true) {
  const { data, isLoading } = useQuery({
    queryKey: ['master-data', 'administrative-regions', 'tree'],
    enabled,
    staleTime: 30 * 60 * 1000,
    queryFn: async ({ signal }) => {
      const response = await masterDataServiceListAdministrativeRegions(
        {},
        { signal, skipErrorHandler: true },
      );
      const items = unwrapList(
        ensureListResponse(response, '行政区划数据加载失败'),
      );
      return buildAdministrativeRegionTree(items);
    },
    meta: { errorMessage: '行政区划数据加载失败' },
  });

  return { ...(data ?? emptyTree), isLoading };
}
