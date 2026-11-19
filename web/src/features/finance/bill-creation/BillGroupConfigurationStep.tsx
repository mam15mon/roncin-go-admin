import { ReloadOutlined } from '@ant-design/icons';
import type { FormInstance } from 'antd';
import { Button, Flex, Form, Space, Switch, Tag, Typography } from 'antd';
import React from 'react';
import BillBatchSummary from './BillBatchSummary';
import BillGroupCard from './BillGroupCard';
import BillGroupNavigator from './BillGroupNavigator';
import { getPreviewFeeColumns } from './billWorkbenchFeeColumns';
import type {
  BillCreationMode,
  GroupFormValue,
  WorkbenchFormValue,
} from './billWorkbenchHelpers';
import { directionText } from './billWorkbenchHelpers';
import NettingPairsCard from './NettingPairsCard';

const { Text } = Typography;

type BillGroupConfigurationStepProps = {
  mode: BillCreationMode;
  form: FormInstance<WorkbenchFormValue>;
  preview: API.PreviewBillBatchResponse;
  groupingMode: API.BillGroupingPolicy['mode'];
  organizationId?: string;
  sessionIdentity: string;
  loading: boolean;
  frozen?: boolean;
  splitByOrder: boolean;
  splitByTaxRate: boolean;
  onSplitByOrderChange: React.Dispatch<React.SetStateAction<boolean>>;
  onSplitByTaxRateChange: React.Dispatch<React.SetStateAction<boolean>>;
  activeGroupKey?: string;
  onActiveGroupKeyChange: React.Dispatch<
    React.SetStateAction<string | undefined>
  >;
  invalidGroupKeys: Set<string>;
  invalidatePreview: () => void;
  loadPreview: (
    overrideIds?: string[],
    policyOverride?: API.BillGroupingPolicy,
    organizationIdOverride?: string,
  ) => Promise<boolean>;
  onRemoveFee: (feeId?: string) => void;
  onConfigurationChange: () => void;
  onUserEdit?: () => void;
};

/** 建账工作台第 3 步：拆分方式与批次汇总工具条、对冲配对，多张账单时左侧列表、右侧当前账单资料 */
export default function BillGroupConfigurationStep({
  mode,
  form,
  preview,
  groupingMode,
  organizationId,
  sessionIdentity,
  loading,
  frozen,
  splitByOrder,
  splitByTaxRate,
  onSplitByOrderChange,
  onSplitByTaxRateChange,
  activeGroupKey,
  onActiveGroupKeyChange,
  invalidGroupKeys,
  invalidatePreview,
  loadPreview,
  onRemoveFee,
  onConfigurationChange,
  onUserEdit,
}: BillGroupConfigurationStepProps) {
  const groups = preview.data ?? [];
  // 只有一张账单时无需导航，详情占满宽度。
  const showNavigator = groups.length > 1;

  return (
    <Form
      form={form}
      disabled={frozen}
      layout="vertical"
      onValuesChange={(changedValues) => {
        onUserEdit?.();
        if (!changedValues?.groups) return;
        const shouldRefresh = Object.values(changedValues.groups).some(
          (groupValue: Partial<GroupFormValue>) => {
            if (!groupValue || typeof groupValue !== 'object') return false;
            return (
              'settlementAccountId' in groupValue ||
              'estimatedInvoiceCurrency' in groupValue ||
              'estimatedInvoiceRate' in groupValue
            );
          },
        );
        if (shouldRefresh) {
          onConfigurationChange();
        }
      }}
    >
      <Flex
        wrap
        align="center"
        justify="space-between"
        gap={12}
        style={{
          marginBottom: 12,
          padding: '8px 12px',
          border: '1px solid #f0f0f0',
          borderRadius: 8,
          background: '#fafafa',
        }}
      >
        <Space size="middle" wrap>
          <Text strong>拆分方式</Text>
          <Space size={4}>
            <Text type="secondary">按币种</Text>
            <Tag color="blue" style={{ margin: 0 }}>
              固定启用
            </Tag>
          </Space>
          <Space size={4}>
            <Text type="secondary">按订单</Text>
            <Switch
              size="small"
              aria-label="按订单拆分"
              checked={splitByOrder}
              onChange={async (checked) => {
                onSplitByOrderChange(checked);
                invalidatePreview();
                await loadPreview(undefined, {
                  mode: groupingMode,
                  splitByOrder: checked,
                  splitByTaxRate,
                });
              }}
            />
          </Space>
          <Space size={4}>
            <Text type="secondary">按税率</Text>
            <Switch
              size="small"
              aria-label="按税率拆分"
              checked={splitByTaxRate}
              onChange={async (checked) => {
                onSplitByTaxRateChange(checked);
                invalidatePreview();
                await loadPreview(undefined, {
                  mode: groupingMode,
                  splitByOrder,
                  splitByTaxRate: checked,
                });
              }}
            />
          </Space>
        </Space>
        <Space size="middle" wrap>
          <BillBatchSummary
            groups={groups}
            incompleteCount={invalidGroupKeys.size}
          />
          <Button
            size="small"
            icon={<ReloadOutlined />}
            loading={loading}
            disabled={frozen}
            onClick={() => void loadPreview()}
          >
            刷新账单
          </Button>
        </Space>
      </Flex>
      {mode === 'NETTING' && (
        <NettingPairsCard pairs={preview.nettingPairs || []} />
      )}
      {/* 不使用 Row gutter：其负外边距会撑出弹窗滚动容器，产生横向滚动条 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: showNavigator
            ? 'minmax(220px, 260px) minmax(0, 1fr)'
            : 'minmax(0, 1fr)',
          gap: 12,
          alignItems: 'start',
        }}
      >
        {showNavigator && (
          <div style={{ position: 'sticky', top: 0 }}>
            <BillGroupNavigator
              groups={groups}
              splitByTaxRate={splitByTaxRate}
              splitByOrder={splitByOrder}
              activeGroupKey={activeGroupKey}
              invalidGroupKeys={invalidGroupKeys}
              onSelect={onActiveGroupKeyChange}
            />
          </div>
        )}
        <div style={{ minWidth: 0 }}>
          {groups.map((group) => {
            const isCurrent = group.groupKey === activeGroupKey;
            return (
              <div
                key={group.groupKey}
                style={{ display: isCurrent ? 'block' : 'none' }}
              >
                <BillGroupCard
                  group={group}
                  organizationId={organizationId || ''}
                  sessionIdentity={sessionIdentity}
                  feeColumns={getPreviewFeeColumns(
                    frozen ? undefined : onRemoveFee,
                  )}
                  directionText={directionText}
                  onConfigurationChange={onConfigurationChange}
                />
              </div>
            );
          })}
        </div>
      </div>
    </Form>
  );
}
