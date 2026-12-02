import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Form, Select } from 'antd';
import { useInitialState } from '@/app/AppProvider';
import { defaultSelectFilterOption } from '@/components/ui';
import { PartnerAssignmentRole } from '@/enums.generated';
import { formatPersonnelLabel } from '@/features/personnel';
import { partnerServiceListPartnerAssignmentOptions } from '@/services/roncin/partnerService';
import { ensureListResponse, unwrapList } from '@/utils/api';

export type CustomerRequiredStaffValues = {
  assignSalesUser?: string;
  assignOperatorUser?: string;
  assignServiceUser?: string;
};

const staffFields = [
  {
    name: 'assignSalesUser',
    label: '业务人员',
    role: PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_SALES,
  },
  {
    name: 'assignOperatorUser',
    label: '操作人员',
    role: PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_OPERATOR,
  },
  {
    name: 'assignServiceUser',
    label: '客服人员',
    role: PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_CUSTOMER_SERVICE,
  },
] as const;

export function buildCustomerRequiredAssignments(
  values: CustomerRequiredStaffValues,
): API.PartnerAssignmentInput[] {
  return staffFields.map(({ name, label, role }) => {
    const userId = values[name];
    if (!userId) throw new Error(`请选择${label}`);
    return { role, userId };
  });
}

type CustomerRequiredStaffFieldsProps = {
  active?: boolean;
  disabled?: boolean;
  options?: { label: string; value: string }[];
};

const loadError = '人员候选加载失败';

export function CustomerRequiredStaffFields({
  active = true,
  disabled,
  options,
}: CustomerRequiredStaffFieldsProps) {
  const { initialState } = useInitialState();
  const organizationId = initialState?.currentUser?.currentOrganization?.id;
  const shouldFetch =
    active && options === undefined && Boolean(organizationId);
  const staffQuery = useQuery({
    queryKey: ['partners', 'customer-assignment-options', organizationId],
    enabled: shouldFetch,
    queryFn: async () => {
      const response = await partnerServiceListPartnerAssignmentOptions({
        skipErrorHandler: true,
      });
      return unwrapList(ensureListResponse(response, loadError)).flatMap(
        (person) =>
          person.userId
            ? [{ label: formatPersonnelLabel(person), value: person.userId }]
            : [],
      );
    },
    meta: { silent: true },
  });

  return (
    <>
      {shouldFetch && staffQuery.isError && (
        <Alert
          type="warning"
          showIcon
          title={loadError}
          action={
            <Button
              size="small"
              loading={staffQuery.isFetching}
              onClick={() => void staffQuery.refetch()}
            >
              重试
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      )}
      {staffFields.map(({ name, label }) => (
        <Form.Item
          key={name}
          name={name}
          label={label}
          rules={[{ required: true, message: `请选择${label}` }]}
        >
          <Select
            showSearch={{ filterOption: defaultSelectFilterOption }}
            allowClear
            placeholder="选择人员"
            disabled={disabled || undefined}
            loading={shouldFetch && staffQuery.isFetching}
            options={options ?? staffQuery.data}
          />
        </Form.Item>
      ))}
    </>
  );
}
