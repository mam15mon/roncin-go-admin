import { Form } from 'antd';
import { FormRow, ProFormSearchableSelect } from '@/components/ui';
import { defaultSelectFilterOption } from '@/components/ui/searchable-select/utils';
import {
  SEA_BILL_FORM_OPTIONS,
  SEA_FREIGHT_TERM_OPTIONS,
  SEA_RELEASE_TYPE_OPTIONS,
  SEA_TRANSPORT_TERM_OPTIONS,
} from './seaDocumentSectionConstants';

export function SeaBillContentTermsFields({
  namePathPrefix,
  disabled,
}: {
  namePathPrefix: (string | number)[];
  disabled: boolean;
}) {
  const form = Form.useFormInstance();

  return (
    <FormRow cols={4}>
      <ProFormSearchableSelect
        label="付款方式"
        name={[...namePathPrefix, 'freightTerms']}
        placeholder="请选择付款方式"
        disabled={disabled || undefined}
        options={SEA_FREIGHT_TERM_OPTIONS}
        fieldProps={{
          style: { width: '100%' },
          showSearch: true,
          filterOption: defaultSelectFilterOption,
          allowClear: true,
          onChange: (val) => {
            if (form) {
              const str = String(val ?? '');
              if (str.includes('COLLECT') || str.includes('到付')) {
                form.setFieldValue('paymentTerm', 2);
              } else {
                form.setFieldValue('paymentTerm', 1);
              }
            }
          },
        }}
      />
      <ProFormSearchableSelect
        label="运输条款"
        name={[...namePathPrefix, 'transportTerms']}
        placeholder="请选择运输条款"
        disabled={disabled || undefined}
        options={SEA_TRANSPORT_TERM_OPTIONS}
        fieldProps={{
          style: { width: '100%' },
          showSearch: true,
          filterOption: (input, option) =>
            defaultSelectFilterOption(input.replace(/[\s\-_/]/g, ''), {
              ...option,
              label: String(option?.label ?? '').replace(/[\s\-_/]/g, ''),
              value: String(option?.value ?? '').replace(/[\s\-_/]/g, ''),
            }),
          allowClear: true,
        }}
      />
      <ProFormSearchableSelect
        label="提单形式"
        name={[...namePathPrefix, 'billForm']}
        placeholder="请选择提单形式"
        disabled={disabled || undefined}
        options={SEA_BILL_FORM_OPTIONS}
        fieldProps={{
          style: { width: '100%' },
          allowClear: true,
          showSearch: true,
          filterOption: defaultSelectFilterOption,
        }}
      />
      <ProFormSearchableSelect
        label="放单方式"
        name={[...namePathPrefix, 'releaseType']}
        placeholder="请选择放单方式"
        disabled={disabled || undefined}
        options={SEA_RELEASE_TYPE_OPTIONS}
        fieldProps={{
          style: { width: '100%' },
          allowClear: true,
          showSearch: true,
          filterOption: defaultSelectFilterOption,
        }}
      />
    </FormRow>
  );
}
