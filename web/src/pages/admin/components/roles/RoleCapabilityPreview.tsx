import { CheckCircleFilled, MinusCircleOutlined } from '@ant-design/icons';
import { Tag, Typography } from 'antd';
import { useMemo } from 'react';
import buildAccess from '@/access';
import {
  buildWorkspaceMenus,
  toMobileWorkspaceMenus,
} from '@/components/layout/workspaceMenus';
import { SectionCard } from '@/components/ui';
import { AuthOrganizationKind } from '@/enums.generated';
import { buildMenuData } from '@/router/adaptRoutes';
import { businessLines } from './roleTemplates';

const { Text } = Typography;

const orderCapabilityRows = [
  {
    title: '订单锁单与补审',
    action: '订单锁单与补审',
    status: 'canLock',
    label: 'code',
  },
  {
    title: '订单录改费',
    action: '录改费',
    status: 'canEditFees',
    label: 'label',
  },
] as const;

function CapabilityStatus({ active }: { active: boolean }) {
  return (
    <span
      className={active ? 'role-capability-active' : 'role-capability-inactive'}
    >
      {active ? <CheckCircleFilled /> : <MinusCircleOutlined />}
      <span>{active ? '具备' : '未具备'}</span>
    </span>
  );
}

export default function RoleCapabilityPreview({
  permissionKeys,
  workspace,
  moduleCount,
  sensitiveCount,
}: {
  permissionKeys: string[];
  workspace: API.CurrentUser['currentOrganization'];
  moduleCount: number;
  sensitiveCount: number;
}) {
  const preview = useMemo(() => {
    const scope =
      workspace?.kind === AuthOrganizationKind.ORGANIZATION_KIND_SYSTEM
        ? 'all'
        : 'organization';
    const access = buildAccess({
      currentUser: {
        currentOrganization: workspace,
        permissionCapabilities: permissionKeys.map((key) => ({
          key,
          dataScope: scope,
        })),
      },
    });
    const mainMenu = (buildMenuData(access).routes ?? []).map((entry) => ({
      key: entry.path,
      label: entry.name,
      icon: entry.icon,
      children: (entry.routes ?? []).map(({ path, name }) => ({
        key: path,
        label: name,
      })),
    }));
    const workspaceMenu = toMobileWorkspaceMenus(
      buildWorkspaceMenus(access),
    ).map((entry) => ({
      key: entry.key,
      label: entry.name,
      icon: entry.icon,
      children: (entry.children ?? []).map(({ key, name }) => ({
        key,
        label: name,
      })),
    }));
    const canReadFee =
      access.canReadFinanceFees ||
      businessLines.some(({ code }) => access.canOrder(code, 'fee.read'));
    const canMaintainEnterpriseResources =
      access.canCreateEnterpriseResources ||
      access.canUpdateEnterpriseResources ||
      access.canDeleteEnterpriseResources;
    const enterpriseResources = access.canReadEnterpriseResources
      ? canMaintainEnterpriseResources
        ? { label: '可维护', color: 'success' }
        : { label: '仅查看', color: 'blue' }
      : { label: '无权限', color: 'default' };
    return {
      showPersonalCommission:
        access.canAccessPlatform && access.canOperateBusiness,
      menus: [...mainMenu, ...workspaceMenu],
      enterpriseResources,
      orderCapabilities: businessLines.map((line) => ({
        ...line,
        canEditFees:
          access.canOrder(line.code, 'fee.create') &&
          access.canOrder(line.code, 'fee.update'),
        canLock: access.canOrder(line.code, 'lock'),
      })),
      capabilities: [
        {
          label: '单票调汇率',
          active: canReadFee && access.canOverrideFeeExchangeRate,
        },
        { label: '单票调税率', active: canReadFee && access.canEditFeeTaxRate },
        { label: '费用总台账', active: access.canReadFinanceFees },
        {
          label: '建账 · 开票 · 红冲',
          active:
            access.canCreateFinanceBills &&
            access.canCreateFinanceInvoices &&
            access.canUpdateFinanceInvoices,
        },
        {
          label: '收付 · 核销 · 对冲',
          active:
            access.canCreateFinanceCashflows &&
            access.canCreateFinanceVerifications &&
            access.canCreateFinanceNettings &&
            access.canCreateFinanceBills,
        },
        { label: '财务报表', active: access.canReadFinanceReports },
        { label: '公司提成台账', active: access.canReadFinanceCommissions },
        {
          label: '系统权限管理',
          active:
            access.canAccessPlatform &&
            ((access.canReadRoles && access.canManageRoles) ||
              (access.canReadUsers && access.canManageUserMemberships)),
        },
      ],
    };
  }, [permissionKeys, workspace]);

  return (
    <aside
      className="role-workspace-preview"
      id="role-capability-preview"
      aria-label="角色能力预览"
      tabIndex={-1}
    >
      <SectionCard
        title="角色能力预览"
        extra={
          <Tag color="blue" variant="filled">
            实时
          </Tag>
        }
      >
        <dl className="role-preview-stats">
          <div>
            <dt>已选权限</dt>
            <dd>{permissionKeys.length}</dd>
          </div>
          <div>
            <dt>覆盖模块</dt>
            <dd>{moduleCount}</dd>
          </div>
          <div>
            <dt>高危权限</dt>
            <dd className={sensitiveCount ? 'role-preview-risk' : undefined}>
              {sensitiveCount}
            </dd>
          </div>
        </dl>
        <div className="role-preview-section">
          <h3>高频能力自检</h3>
          <div className="role-capability-row">
            <span>企业资源</span>
            <Tag
              className="role-capability-tag"
              color={preview.enterpriseResources.color}
              variant="filled"
            >
              {preview.enterpriseResources.label}
            </Tag>
          </div>
          {orderCapabilityRows.map(({ title, action, status, label }) => (
            <div
              key={title}
              className="role-capability-row role-capability-order"
            >
              <span>{title}</span>
              <div>
                {preview.orderCapabilities.map((line) => {
                  const active = line[status];
                  return (
                    <Tag
                      key={line.code}
                      className="role-capability-tag"
                      color={active ? 'success' : 'default'}
                      variant="filled"
                      icon={
                        active ? (
                          <CheckCircleFilled aria-hidden="true" />
                        ) : undefined
                      }
                      aria-label={`${line.name}${action}：${active ? '具备' : '未具备'}`}
                    >
                      {line[label]}
                    </Tag>
                  );
                })}
              </div>
            </div>
          ))}
          {preview.capabilities.map(({ label, active }) => (
            <div key={label} className="role-capability-row">
              <span>{label}</span>
              <CapabilityStatus active={active} />
            </div>
          ))}
        </div>
        <div className="role-preview-section">
          <h3>可见导航菜单</h3>
          {preview.menus.length ? (
            <ul className="role-preview-menu" aria-label="可见导航菜单">
              {preview.menus.map(({ key, label, icon, children }) => (
                <li key={key}>
                  <div className="role-preview-menu-label">
                    {icon}
                    <span>{label}</span>
                  </div>
                  {children.length > 0 && (
                    <ul>
                      {children.map((item) => (
                        <li key={item.key}>{item.label}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Text type="secondary">当前选择暂无可见菜单。</Text>
          )}
          {preview.showPersonalCommission && (
            <div className="role-personal-commission">
              <Text strong>工作台 · 我的提成：本人自动开放</Text>
              <Text type="secondary">
                按本人提成资格显示，无需公司提成台账权限。
              </Text>
            </div>
          )}
        </div>
      </SectionCard>
    </aside>
  );
}
