import { Alert, Button } from 'antd';
import React from 'react';
import { formatAmount } from '@/utils/format';
import SettlementSection from './components/SettlementSection';
import { hasInvalidCreditCurrency } from './creditLimit';
import type { usePartnerDetailData } from './partner-detail-data';

export function PartnerDetailSettlement({
  details: {
    baseCurrency,
    canSaveSettlement,
    canWriteSettlementRules,
    isCreate,
    settlementRuleQuery,
    showSettlement,
    showSettlementFields,
  },
  collapsed,
  onCollapseChange,
}: {
  details: Pick<
    ReturnType<typeof usePartnerDetailData>,
    | 'baseCurrency'
    | 'canSaveSettlement'
    | 'canWriteSettlementRules'
    | 'isCreate'
    | 'settlementRuleQuery'
    | 'showSettlement'
    | 'showSettlementFields'
  >;
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
}) {
  if (!showSettlement) return null;

  return (
    <>
      {!isCreate && settlementRuleQuery.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          title={
            canWriteSettlementRules
              ? '收款约定加载失败，原资料和输入已保留，请重试后保存'
              : '收款约定加载失败，可重试查看；普通档案资料仍可保存'
          }
          action={
            <Button
              loading={settlementRuleQuery.isFetching}
              onClick={() => void settlementRuleQuery.refetch()}
            >
              重新加载收款约定
            </Button>
          }
        />
      )}
      {hasInvalidCreditCurrency(settlementRuleQuery.data, baseCurrency) && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title={`原信用额度为 ${formatAmount(Number(settlementRuleQuery.data?.creditLimitMinor) / 100)} ${settlementRuleQuery.data?.creditCurrency || '币种缺失'}，${canSaveSettlement ? `请重新填写 ${baseCurrency || '公司本币'} 额度` : '请由有收款约定编辑权限的人员维护'}`}
        />
      )}
      {showSettlementFields && (
        <SettlementSection
          collapsed={collapsed}
          onCollapseChange={onCollapseChange}
          baseCurrency={baseCurrency}
          disabled={!canSaveSettlement}
          requireCreditLimit={
            canSaveSettlement &&
            hasInvalidCreditCurrency(settlementRuleQuery.data, baseCurrency)
          }
        />
      )}
    </>
  );
}
