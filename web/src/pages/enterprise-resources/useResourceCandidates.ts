import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormInstance } from 'antd';
import { Form } from 'antd';
import React, { useCallback, useState } from 'react';
import {
  enterpriseResourceServiceSearchEnterpriseResourceAssigneeOptions,
  enterpriseResourceServiceSearchEnterpriseResourcePartnerOptions,
} from '@/services/roncin/enterpriseResourceService';
import { ensureListResponse, unwrapList } from '@/utils/api';
import type { EditorValues } from './resourceConstants';

export type CandidateOption = { label: string; value: string };

export function toPartnerOptions(
  partners: API.EnterpriseResourcePartnerOption[],
): CandidateOption[] {
  return partners.flatMap(({ id, code, name }) =>
    id
      ? [{ value: id, label: [code, name].filter(Boolean).join(' ') || id }]
      : [],
  );
}

/** 只保留已选项的历史名称，不把旧关键词的全部候选混进当前结果。 */
function withSelectedCandidates(
  current: CandidateOption[],
  history: CandidateOption[],
  selected: string[],
): CandidateOption[] {
  const ids = new Set(selected);
  return [
    ...new Map(
      [...history.filter((option) => ids.has(option.value)), ...current].map(
        (option) => [option.value, option],
      ),
    ).values(),
  ];
}

export function useResourceCandidates({
  form,
  associationPartners,
  batchAssignees,
}: {
  form: FormInstance<EditorValues>;
  associationPartners: string[];
  batchAssignees: string[];
}) {
  const queryClient = useQueryClient();
  const [partnerKeyword, setPartnerKeyword] = useState<string>();
  const [listedPartnerOptions, setListedPartnerOptions] = useState<
    CandidateOption[]
  >([]);
  const [editorPartnerOptions, setEditorPartnerOptions] = useState<
    CandidateOption[]
  >([]);
  const [assigneeKeyword, setAssigneeKeyword] = useState<string>();
  const [partnerFilterId, setPartnerFilterId] = useState<string>();
  const [assigneeFilterId, setAssigneeFilterId] = useState<string>();
  const searchPartners = useCallback(
    (keyword = '') => setPartnerKeyword(keyword.trim()),
    [],
  );
  const searchAssignees = useCallback(
    (keyword = '') => setAssigneeKeyword(keyword.trim()),
    [],
  );
  const partnerQuery = useQuery({
    queryKey: [
      'enterprise-resources',
      'partner-options',
      { keyword: partnerKeyword },
    ],
    enabled: partnerKeyword !== undefined,
    meta: { errorMessage: '企业候选加载失败' },
    queryFn: async ({ signal }) => {
      const response =
        await enterpriseResourceServiceSearchEnterpriseResourcePartnerOptions(
          { page: 1, pageSize: 50, keyword: partnerKeyword || undefined },
          { signal, skipErrorHandler: true },
        );
      return toPartnerOptions(
        unwrapList(ensureListResponse(response, '企业候选加载失败')),
      );
    },
  });
  const assigneeQuery = useQuery({
    queryKey: [
      'enterprise-resources',
      'assignee-options',
      { keyword: assigneeKeyword },
    ],
    enabled: assigneeKeyword !== undefined,
    meta: { errorMessage: '人员候选加载失败' },
    queryFn: async ({ signal }) => {
      const response =
        await enterpriseResourceServiceSearchEnterpriseResourceAssigneeOptions(
          { page: 1, pageSize: 50, keyword: assigneeKeyword || undefined },
          { signal, skipErrorHandler: true },
        );
      return unwrapList(
        ensureListResponse(response, '人员候选加载失败'),
      ).flatMap((item) =>
        item.id
          ? [
              {
                value: item.id,
                label: item.displayName ?? item.username ?? item.id,
              },
            ]
          : [],
      );
    },
  });
  const editingPartners =
    Form.useWatch('partnerIds', { form, preserve: true }) ?? [];
  const editingAssignees =
    Form.useWatch('assigneeIds', { form, preserve: true }) ?? [];
  const partnerOptions = withSelectedCandidates(
    [
      ...(!partnerKeyword ? listedPartnerOptions : []),
      ...(partnerQuery.data ?? []),
    ],
    [
      ...queryClient
        .getQueriesData<CandidateOption[]>({
          queryKey: ['enterprise-resources', 'partner-options'],
        })
        .flatMap(([, options]) => options ?? []),
      ...listedPartnerOptions,
      ...editorPartnerOptions,
    ],
    [
      ...editingPartners,
      ...associationPartners,
      ...(partnerFilterId ? [partnerFilterId] : []),
    ],
  );
  const assigneeOptions = withSelectedCandidates(
    assigneeQuery.data ?? [],
    queryClient
      .getQueriesData<CandidateOption[]>({
        queryKey: ['enterprise-resources', 'assignee-options'],
      })
      .flatMap(([, options]) => options ?? []),
    [
      ...editingAssignees,
      ...batchAssignees,
      ...(assigneeFilterId ? [assigneeFilterId] : []),
    ],
  );

  return {
    partnerOptions,
    assigneeOptions,
    searchPartners,
    searchAssignees,
    setPartnerFilterId,
    setAssigneeFilterId,
    setEditorPartnerOptions,
    captureListedPartners(records: API.EnterpriseResource[]) {
      setListedPartnerOptions(
        toPartnerOptions(records.flatMap((record) => record.partners ?? [])),
      );
    },
  };
}
