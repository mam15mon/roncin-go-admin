import type { RequestOptions } from '@/utils/requestClient';
import type { OrderDetailFormValues } from '../order-kinds/form-values';

export const currentOption = (id?: string, name?: string) =>
  id && name ? { label: name, value: id } : undefined;

export const withSeededOptions = <
  T extends { label: string; value: string | number },
>(
  search: (keyword?: string, requestOptions?: RequestOptions) => Promise<T[]>,
  seeds: Array<{ label: string; value: string | number }>,
) => {
  if (seeds.length === 0) return search;
  return async (keyword?: string, requestOptions?: RequestOptions) => {
    const options = await search(keyword, requestOptions);
    const existing = new Set(options.map((item) => item.value));
    const missing = seeds.filter((seed) => !existing.has(seed.value));
    return [...(missing as T[]), ...options];
  };
};

export function readEditingOrder(values?: OrderDetailFormValues) {
  if (!values) return undefined;
  const master = values.seaMasterBill as API.SeaMasterBillSummary | undefined;
  return {
    masterContentVersion: values.seaMasterBillContentVersion,
    order: {
      id: values.id,
      version: values.version,
      airExport: values.airExport,
      seaMasterBill: master
        ? {
            ...master,
            version:
              values.seaMasterBillExpectedCandidateVersion == null
                ? undefined
                : String(values.seaMasterBillExpectedCandidateVersion),
          }
        : undefined,
      seaDocumentLinkVersion: values.seaDocumentLinkVersion,
      seaDocumentStructure: values.seaDocumentStructure,
    },
  };
}
