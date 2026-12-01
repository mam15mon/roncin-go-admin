import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { enterpriseResourceServiceSearchEnterpriseResourceCountryOptions } from '@/services/roncin/enterpriseResourceService';
import { ensureListResponse, unwrapList } from '@/utils/api';

type CountryOption = { label: string; value: string };

const countryOptionsKey = ['enterprise-resources', 'country-options'] as const;
const countryOptionsError = '国家/地区候选加载失败';

export function useCountryOptions({
  enabled,
  selectedCode,
}: {
  enabled: boolean;
  selectedCode?: string;
}): {
  countryOptions: CountryOption[];
  countryLoading: boolean;
  searchCountries: (keyword?: string) => void;
} {
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const [keyword, setKeyword] = useState('');
  const searchCountries = useCallback(
    (value = '') => setSearchText(value.trim()),
    [],
  );

  useEffect(() => {
    const timer = setTimeout(() => setKeyword(searchText), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const query = useQuery({
    queryKey: [...countryOptionsKey, { keyword }],
    enabled,
    meta: { errorMessage: countryOptionsError },
    queryFn: async ({ signal }) => {
      const response =
        await enterpriseResourceServiceSearchEnterpriseResourceCountryOptions(
          { page: 1, pageSize: 50, keyword: keyword || undefined },
          { signal, skipErrorHandler: true },
        );
      return unwrapList(
        ensureListResponse(response, countryOptionsError),
      ).flatMap(({ code, name, nameEn }): CountryOption[] => {
        if (!code) return [];
        const countryName =
          name && nameEn ? `${name} (${nameEn})` : name || nameEn;
        return [
          {
            value: code,
            label: countryName ? `${code} - ${countryName}` : code,
          },
        ];
      });
    },
  });

  const currentOptions = enabled ? (query.data ?? []) : [];
  const selectedOption =
    selectedCode && !currentOptions.some(({ value }) => value === selectedCode)
      ? (queryClient
          .getQueriesData<CountryOption[]>({ queryKey: countryOptionsKey })
          .flatMap(([, options]) => options ?? [])
          .find(({ value }) => value === selectedCode) ?? {
          value: selectedCode,
          label: selectedCode,
        })
      : undefined;

  return {
    countryOptions: selectedOption
      ? [selectedOption, ...currentOptions]
      : currentOptions,
    countryLoading: enabled && (searchText !== keyword || query.isFetching),
    searchCountries,
  };
}
