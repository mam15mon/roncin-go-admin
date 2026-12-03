import { Card, Col, DatePicker, Row, Select, Tag, Typography } from 'antd';
import type { Dispatch, SetStateAction } from 'react';
import { defaultSelectFilterOption } from '@/components/ui/searchable-select/utils';
import { PartnerRoleType } from '@/enums.generated';
import {
  PartnerQuickCreateSelect,
  PartnerSelectOptionTags,
} from '@/features/partners';
import type { useVerificationCandidates } from './useVerificationCandidates';
import type { VerificationScope } from './verification-draft';

export function VerificationScopeForm({
  open,
  canOperate,
  scope,
  setScope,
  candidates: {
    creditInterventionActive,
    currencyOptions,
    partnerOptions,
    resolveCreatedOption,
    selectPartyOption,
    setPartnerKeyword,
    setSelectedPartyOption,
  },
  invalidateSubmitSession,
  resetScopeSelections,
  markDraftDirty,
}: {
  open: boolean;
  canOperate: boolean;
  scope: VerificationScope;
  setScope: Dispatch<SetStateAction<VerificationScope>>;
  candidates: Pick<
    ReturnType<typeof useVerificationCandidates>,
    | 'creditInterventionActive'
    | 'currencyOptions'
    | 'partnerOptions'
    | 'resolveCreatedOption'
    | 'selectPartyOption'
    | 'setPartnerKeyword'
    | 'setSelectedPartyOption'
  >;
  invalidateSubmitSession: () => void;
  resetScopeSelections: () => void;
  markDraftDirty: () => void;
}) {
  return (
    <Card size="small" style={{ marginBottom: 12 }}>
      <Row gutter={12}>
        <Col span={4}>
          <Typography.Text>核销方向</Typography.Text>
          <Select
            aria-label="核销方向"
            value={scope.direction}
            style={{ width: '100%', marginTop: 6 }}
            options={[
              { value: 'RECEIVABLE', label: '应收核销' },
              { value: 'PAYABLE', label: '应付核销' },
            ]}
            onChange={(direction) => {
              invalidateSubmitSession();
              resetScopeSelections();
              setScope((value) => ({ ...value, direction }));
            }}
          />
        </Col>
        <Col span={12}>
          <Typography.Text>结算单位</Typography.Text>
          <PartnerQuickCreateSelect
            sessionIdentity={`verification:${scope.direction}:${scope.currency}`}
            active={open}
            defaultRole={
              scope.direction === 'PAYABLE'
                ? PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER
                : PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER
            }
            isOptionDisabled={(option) =>
              creditInterventionActive && option.creditExceeded === true
            }
            resolveCreatedOption={resolveCreatedOption}
            onCreated={(option) => setSelectedPartyOption(option)}
            showSearch={{
              filterOption: false,
              onSearch: (keyword) => setPartnerKeyword(keyword),
            }}
            aria-label="结算单位"
            value={scope.settlementPartyId}
            style={{ width: '100%', marginTop: 6 }}
            placeholder={
              canOperate ? '请选择结算单位' : '请在公司工作区办理核销'
            }
            disabled={!canOperate}
            options={partnerOptions}
            optionRender={(option) => (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  width: '100%',
                }}
              >
                <span>{option.label}</span>
                <PartnerSelectOptionTags
                  data={option.data as { creditExceeded?: boolean }}
                />
              </div>
            )}
            onChange={(settlementPartyId, selected) => {
              invalidateSubmitSession();
              resetScopeSelections();
              const option = Array.isArray(selected) ? selected[0] : selected;
              selectPartyOption(settlementPartyId, option);
              setScope((value) => ({ ...value, settlementPartyId }));
            }}
          />
        </Col>
        <Col span={4}>
          <Typography.Text>币种</Typography.Text>
          <Select
            showSearch={{ filterOption: defaultSelectFilterOption }}
            aria-label="核销币种"
            value={scope.currency}
            options={currencyOptions}
            style={{ width: '100%', marginTop: 6 }}
            onChange={(currency) => {
              invalidateSubmitSession();
              resetScopeSelections();
              setScope((value) => ({ ...value, currency }));
            }}
          />
        </Col>
        <Col span={4}>
          <Typography.Text>核销日期</Typography.Text>
          <DatePicker
            aria-label="核销日期"
            value={scope.verificationDate}
            style={{ width: '100%', marginTop: 6 }}
            onChange={(verificationDate) => {
              if (!verificationDate) return;
              markDraftDirty();
              setScope((value) => ({ ...value, verificationDate }));
            }}
          />
        </Col>
      </Row>
      <Tag
        color={scope.direction === 'RECEIVABLE' ? 'blue' : 'orange'}
        style={{ marginTop: 12 }}
      >
        候选已按所属公司、方向、结算单位和币种隔离
      </Tag>
    </Card>
  );
}
