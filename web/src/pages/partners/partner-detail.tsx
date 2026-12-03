import { CheckCircleOutlined } from '@ant-design/icons';
import { PageContainer, ProForm } from '@ant-design/pro-components';
import { Button, Result, Space, Spin, Tag, Typography } from 'antd';
import React, { useState } from 'react';
import { PageHeaderShell, StickyFooterBar } from '@/components/ui';
import { history } from '@/router/history';
import PartnerAnchorNav from './components/PartnerAnchorNav';
import {
  PARTNER_ROLE_VIEWS,
  usePartnerDetailData,
} from './partner-detail-data';
import { usePartnerDetailForm } from './partner-detail-form';
import { usePartnerDetailSave } from './partner-detail-save';
import { PartnerDetailSections } from './partner-detail-sections';

const { Text } = Typography;

export { isValidPartnerId, UUID_REGEX } from './partner-detail-data';

export default function PartnerDetailPage() {
  const details = usePartnerDetailData();
  const form = usePartnerDetailForm(details);
  const {
    canOperate,
    canReadAccounts,
    canReadAudit,
    canReadContracts,
    canReadShippingPresets,
    canSave,
    identity,
    isCreate,
    isCustomer,
    isInvalidId,
    listUrl,
    loading,
    partner,
    partnerDetailQuery,
    partnerId,
    roleColor,
    roleLabel,
    roleType,
    showSettlement,
    showSettlementFields,
  } = details;
  const { formRef, isDirty, markDirty, saving, sectionErrors, snapshotRef } =
    form;
  // 操作记录默认收起。
  const [activeCollapseKeys, setActiveCollapseKeys] = useState<string[]>([
    'basic',
    'settlement',
    'accounts',
    'contacts',
    'presets',
    'contracts',
    'remark',
  ]);
  // 表单导航浮层折叠状态：展开时内容区按导航宽度与间隙预留右侧空间，避免遮挡控件
  const [navCollapsed, setNavCollapsed] = useState(true);

  const handleSubmit = usePartnerDetailSave({
    details,
    form,
    expandSection: (key) =>
      setActiveCollapseKeys((previous) =>
        Array.from(new Set([...previous, key])),
      ),
  });

  const displayTitle = partner?.legalName
    ? partner.legalName
    : isCreate
      ? `新建${roleLabel}`
      : `${roleLabel}详情`;
  const roleTag = <Tag color={roleColor}>{roleLabel}</Tag>;
  const currentRole = partner?.roles?.find((role) => role.type === roleType);
  const isBlacklisted =
    currentRole?.blacklisted ||
    (partner && 'blacklisted' in partner && partner.blacklisted === true);
  const otherEnabledRoles = Object.values(PARTNER_ROLE_VIEWS).filter(
    (roleView) =>
      roleView.roleType !== roleType &&
      partner?.roles?.some(
        (role) => role.type === roleView.roleType && role.enabled,
      ),
  );

  const visibleSectionKeys = [
    'basic',
    ...(showSettlementFields ? ['settlement'] : []),
    ...(partnerId && canReadAccounts ? ['accounts'] : []),
    'contacts',
    ...(partnerId && canReadShippingPresets ? ['presets'] : []),
    ...(partnerId && canReadContracts ? ['contracts'] : []),
    'remark',
    ...(partnerId && canReadAudit ? ['logs'] : []),
  ];
  const allSectionsExpanded = visibleSectionKeys.every((key) =>
    activeCollapseKeys.includes(key),
  );

  const toggleSection = (key: string, collapsed: boolean) => {
    setActiveCollapseKeys((prev) =>
      collapsed
        ? prev.filter((k) => k !== key)
        : prev.includes(key)
          ? prev
          : [...prev, key],
    );
  };

  if (isInvalidId) {
    return (
      <PageContainer
        title={false}
        breadcrumbRender={false}
        header={{
          title: false,
          breadcrumb: undefined,
          style: { padding: 0 },
        }}
        style={{ backgroundColor: '#f5f7fa' }}
      >
        <div style={{ padding: 48, textAlign: 'center' }}>
          <Spin description="无效的档案标识，正在返回列表..." />
        </div>
      </PageContainer>
    );
  }

  if (partnerId && !partner) {
    return (
      <PageContainer title={false} breadcrumbRender={false}>
        <PageHeaderShell
          title={`${roleLabel}详情`}
          onBack={() => history.push(listUrl)}
          tags={roleTag}
        />
        {loading ? (
          <Spin description="正在加载档案详情..." />
        ) : (
          <Result
            status="error"
            title="加载档案详情失败"
            subTitle="请重试加载档案，已填写的信息不会被清除。"
            extra={
              <Button
                type="primary"
                loading={partnerDetailQuery.isFetching}
                onClick={() => void partnerDetailQuery.refetch()}
              >
                重试
              </Button>
            }
          />
        )}
      </PageContainer>
    );
  }

  return (
    <PageContainer
      title={false}
      breadcrumbRender={false}
      header={{
        title: false,
        breadcrumb: undefined,
        style: { padding: 0 },
      }}
      style={{ backgroundColor: '#f5f7fa' }}
    >
      {/* 1. 页头 */}
      <PageHeaderShell
        title={displayTitle}
        onBack={() => history.push(listUrl)}
        breadcrumbs={[{ label: `${roleLabel}管理`, href: listUrl }]}
        tags={
          <Space size={6} wrap>
            {roleTag}
            {partner?.code && (
              <Tag variant="filled" style={{ fontFamily: 'monospace' }}>
                {partner.code}
              </Tag>
            )}
            {partner?.isCasual && (
              <Tag color="warning">{isCustomer ? '散客' : '单次合作'}</Tag>
            )}
            {partner && (
              <Tag color={partner.enabled ? 'success' : 'default'}>
                {partner.enabled ? '正常启用' : '已停用'}
              </Tag>
            )}
            {isBlacklisted && <Tag color="error">黑名单</Tag>}
            {otherEnabledRoles.map(({ roleType, roleLabel }) => (
              <Tag key={roleType} color="default">
                兼{roleLabel}
              </Tag>
            ))}
          </Space>
        }
        extra={
          <Button
            size="small"
            onClick={() =>
              setActiveCollapseKeys(
                allSectionsExpanded ? ['basic'] : visibleSectionKeys,
              )
            }
          >
            {allSectionsExpanded ? '全部收起' : '全部展开'}
          </Button>
        }
      />

      {/* 2. 档案表单 */}
      <Spin spinning={loading}>
        <ProForm
          key={identity}
          formRef={formRef}
          onValuesChange={() => {
            markDirty();
            snapshotRef.current();
          }}
          submitter={false}
          disabled={!canOperate}
          layout="horizontal"
          style={{
            paddingRight: navCollapsed
              ? 'calc(var(--roncin-form-navigator-collapsed-width) + var(--roncin-form-navigator-content-gap))'
              : 'calc(var(--roncin-form-navigator-width) + var(--roncin-form-navigator-content-gap))',
            transition: 'padding-right 0.25s ease',
          }}
        >
          <PartnerDetailSections
            details={details}
            form={form}
            activeCollapseKeys={activeCollapseKeys}
            toggleSection={toggleSection}
          />
        </ProForm>
      </Spin>

      {/* 3. 底部操作栏 */}
      <StickyFooterBar
        info={
          <Space size={12} wrap>
            <Text type="secondary" style={{ fontSize: 13 }}>
              当前档案：
              <Text strong style={{ color: 'rgba(0, 0, 0, 0.88)' }}>
                {isCreate ? `${roleLabel}新建` : displayTitle}
              </Text>
            </Text>
            {isDirty && (
              <Text
                role="status"
                style={{
                  color: '#854d0e',
                  fontSize: 12,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: '#d97706',
                  }}
                />
                有未保存更改
              </Text>
            )}
          </Space>
        }
      >
        <Button onClick={() => history.push(listUrl)} disabled={saving}>
          取消
        </Button>
        {canSave && (
          <Button
            type="primary"
            onClick={handleSubmit}
            loading={saving}
            icon={<CheckCircleOutlined />}
            style={{ minWidth: 120 }}
          >
            {saving ? '保存中...' : `保存${roleLabel}档案`}
          </Button>
        )}
      </StickyFooterBar>

      {/* 4. 楼层大纲与错误定位导航 */}
      {!loading && (
        <PartnerAnchorNav
          sectionErrors={sectionErrors}
          partnerId={partnerId}
          showSettlement={showSettlement}
          canReadAccounts={canReadAccounts}
          canReadShippingPresets={canReadShippingPresets}
          canReadContracts={canReadContracts}
          canReadAudit={canReadAudit}
          roleLabel={roleLabel}
          onActiveCollapseKeysChange={setActiveCollapseKeys}
          onCollapsedChange={setNavCollapsed}
        />
      )}
    </PageContainer>
  );
}
