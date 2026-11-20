import { ReloadOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Col,
  Row,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
} from 'antd';
import React, { useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { SectionCard } from '@/components/ui';
import {
  settlementServiceGetCreditLimitControlPolicy,
  settlementServiceUpdateCreditLimitControlPolicy,
} from '@/services/roncin/settlementService';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatDate } from '@/utils/format';

const { Text, Paragraph } = Typography;

/** 操作人优先展示姓名；姓名不可考时回退展示用户 ID。 */
function policyOperatorLabel(
  policy: API.CreditLimitControlPolicy | undefined,
): string {
  return policy?.updatedByName || policy?.updatedBy || '';
}

export function CustomSettingsPanel() {
  const { message } = App.useApp();
  const { initialState } = useInitialState();
  const access = useAccess();
  const currentUser = initialState?.currentUser;
  const organizationId = currentUser?.currentOrganization?.id;
  const hasCompanyScope = Boolean(
    currentUser?.id &&
      organizationId &&
      access.canOperateOrganization(organizationId),
  );
  const queryClient = useQueryClient();
  const [savingCreditPolicy, setSavingCreditPolicy] = useState(false);
  const creditPolicyQuery = useQuery({
    queryKey: ['finance', 'credit-limit-policy'],
    enabled: hasCompanyScope,
    meta: { errorMessage: '读取信用额度管控策略失败' },
    queryFn: async ({ signal }) => {
      const response = await settlementServiceGetCreditLimitControlPolicy(
        {},
        { signal, skipErrorHandler: true },
      );
      if (!response?.data || response.success === false)
        throw new Error('信用额度管控策略响应不完整');
      return response;
    },
  });
  const creditPolicy = creditPolicyQuery.data?.data;
  const canUpdateCreditPolicy = creditPolicyQuery.data?.canUpdate === true;
  const loadCreditPolicy = () =>
    hasCompanyScope ? creditPolicyQuery.refetch() : Promise.resolve();
  const setCreditPolicy = (policy: API.CreditLimitControlPolicy) => {
    queryClient.setQueryData<API.GetCreditLimitControlPolicyResponse>(
      ['finance', 'credit-limit-policy'],
      (previous) => ({ ...previous, data: policy }),
    );
    void queryClient.invalidateQueries({
      queryKey: ['finance'],
      refetchType: 'none',
    });
    void queryClient.invalidateQueries({ queryKey: ['settlement'] });
  };

  // 保存信用额度管控开关（true 仅提醒；false 直接干预拦截）
  const handleToggleCreditPolicy = async (
    checked: boolean,
  ): Promise<false | undefined> => {
    if (!hasCompanyScope) return false;
    setSavingCreditPolicy(true);
    try {
      const response = await settlementServiceUpdateCreditLimitControlPolicy({
        allowSelectionWhenCreditExceeded: checked,
        expectedVersion: creditPolicy?.version ?? '0',
      });
      if (
        !isWriteResponse(response) ||
        !response.data?.organizationId ||
        !response.data.version
      )
        return false;
      setCreditPolicy(response.data);
      message.success(
        checked
          ? '已开启：超额往来单位仅提醒，仍可选择与录单'
          : '已关闭：超额往来单位将被置灰禁用并在保存时拦截',
      );
    } catch (e) {
      message.error(getErrorMessage(e, '更新信用额度管控策略失败，请刷新重试'));
      await loadCreditPolicy();
    } finally {
      setSavingCreditPolicy(false);
    }

    return undefined;
  };

  return (
    <Spin spinning={creditPolicyQuery.isFetching}>
      <Space vertical size={12} style={{ width: '100%' }}>
        {/* 往来单位信用额度管控策略 */}
        <SectionCard
          title="往来单位信用额度管控策略"
          extra={
            <Button
              type="text"
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => void loadCreditPolicy()}
              loading={savingCreditPolicy}
            >
              刷新
            </Button>
          }
        >
          <div
            style={{
              padding: '16px 20px',
              backgroundColor: '#fafafa',
              borderRadius: 8,
              border: '1px solid #f0f0f0',
            }}
          >
            <Row align="middle" justify="space-between" gutter={[16, 16]}>
              <Col xs={24} md={18}>
                <Space vertical size={6} style={{ width: '100%' }}>
                  <Space align="center" size={8} wrap>
                    <SafetyCertificateOutlined
                      style={{ fontSize: 16, color: '#1677ff' }}
                    />
                    <Text
                      strong
                      style={{ fontSize: 15, color: 'rgba(0, 0, 0, 0.88)' }}
                    >
                      往来户超信用额度后是否可以选择
                    </Text>
                    {creditPolicy ? (
                      creditPolicy.allowSelectionWhenCreditExceeded ? (
                        <Tag color="warning">仅提醒模式</Tag>
                      ) : (
                        <Tag color="error">直接干预模式</Tag>
                      )
                    ) : null}
                  </Space>
                  <Paragraph
                    type="secondary"
                    style={{ margin: 0, fontSize: 13, lineHeight: '22px' }}
                  >
                    开启后（默认），当往来单位应收未核销金额（本币）超出信用额度时，系统仅在选择与建账时提供黄色预警提醒，仍允许选择与录单；关闭后，超额往来单位将被直接干预拦截，在下拉选择器中置灰禁用且无法选择该往来户，订单保存与应收费用录入时服务端也会拒绝入库。
                  </Paragraph>
                  {creditPolicy?.updatedAt && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      最近修改时间：{formatDate(creditPolicy.updatedAt)}
                      {policyOperatorLabel(creditPolicy) &&
                        `（操作人：${policyOperatorLabel(creditPolicy)}）`}
                    </Text>
                  )}
                </Space>
              </Col>
              <Col xs={24} md={6} style={{ textAlign: 'right' }}>
                <Switch
                  checkedChildren="仅提醒"
                  unCheckedChildren="直接干预"
                  aria-label="信用额度管控开关"
                  checked={Boolean(
                    creditPolicy?.allowSelectionWhenCreditExceeded,
                  )}
                  loading={savingCreditPolicy}
                  disabled={
                    !hasCompanyScope ||
                    !canUpdateCreditPolicy ||
                    savingCreditPolicy
                  }
                  onChange={handleToggleCreditPolicy}
                  style={{ minWidth: 70 }}
                />
              </Col>
            </Row>
          </div>
        </SectionCard>
      </Space>
    </Spin>
  );
}

export default CustomSettingsPanel;
