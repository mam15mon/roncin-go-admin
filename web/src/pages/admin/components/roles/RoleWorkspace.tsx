import { SafetyCertificateOutlined, WarningOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Tooltip,
} from 'antd';
import { useMemo, useRef, useState } from 'react';
import { createPermissionCapabilityChecker } from '@/access';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { useTabCloseGuard } from '@/components/layout/tabCloseGuard';
import { PageHeaderShell, SectionCard, StickyFooterBar } from '@/components/ui';
import { history } from '@/router/history';
import {
  adminServiceCreateRole,
  adminServiceUpdateRole,
} from '@/services/roncin/adminService';
import { isWriteResponse } from '@/utils/api';
import {
  billCreate,
  feeLedgerRead,
  feeRateOverride,
  feeTaxEdit,
  getPermissionGroupSegments,
  isSensitivePermission,
  nettingCreate,
} from '../permissionGrouping';
import {
  applyPermissionLinkage,
  closeGrantableSelection,
} from './permissionLinkage';
import RoleCapabilityPreview from './RoleCapabilityPreview';
import RolePermissionMatrix from './RolePermissionMatrix';
import {
  permissionCatalogQuery,
  type RoleWorkspaceRoute,
  roleListQuery,
  roleListUrl,
} from './roleData';
import {
  type BusinessLine,
  basePermission,
  businessLines,
  getTemplateBusinessLines,
  getTemplateKeys,
  orderKey,
  type RoleTemplateKey,
  roleTemplates,
} from './roleTemplates';
import './roleWorkspace.less';

const titleByMode = { create: '新建角色', edit: '编辑角色', copy: '复制角色' };
const templateOptions = Object.keys(roleTemplates) as RoleTemplateKey[];

type RoleFields = { name: string; enabled: boolean };
const returnToRoleList = () => history.replace(roleListUrl);

export default function RoleWorkspace({
  route,
}: {
  route: RoleWorkspaceRoute;
}) {
  const access = useAccess();
  const { initialState } = useInitialState();
  const currentUser = initialState?.currentUser;
  const workspace = currentUser?.currentOrganization;
  const canEdit =
    access.canReadRoles &&
    access.canReadOrganizations &&
    access.canReadPermissions &&
    Boolean(workspace?.id) &&
    (route.mode === 'edit' ? access.canUpdateRoles : access.canCreateRoles);
  const roles = useQuery({ ...roleListQuery, enabled: canEdit });
  const catalog = useQuery({ ...permissionCatalogQuery, enabled: canEdit });
  const accessChecker = useMemo(
    () => createPermissionCapabilityChecker(currentUser),
    [currentUser],
  );
  const source =
    'id' in route ? roles.data?.find(({ id }) => id === route.id) : undefined;
  const title = titleByMode[route.mode];

  if (!canEdit || !catalog.data || ('id' in route && !source)) {
    return (
      <>
        <PageHeaderShell
          title={title}
          onBack={returnToRoleList}
          backText="返回角色列表"
        />
        <SectionCard title="角色权限">
          {!canEdit ? (
            <Alert
              type="warning"
              showIcon
              title="当前工作区没有配置此角色的权限"
            />
          ) : catalog.isError || roles.isError ? (
            <Alert
              type="error"
              showIcon
              title="加载角色或可授予权限失败"
              action={
                <Button
                  size="small"
                  onClick={() => {
                    void catalog.refetch();
                    void roles.refetch();
                  }}
                >
                  重新加载
                </Button>
              }
            />
          ) : catalog.isPending || roles.isPending ? (
            <Spin aria-label="加载角色权限" />
          ) : (
            <Alert type="warning" showIcon title="当前工作区没有找到此角色" />
          )}
        </SectionCard>
      </>
    );
  }

  return (
    <RoleWorkspaceForm
      key={`${workspace?.id}:${route.mode}:${source?.id ?? ''}`}
      mode={route.mode}
      source={source}
      workspace={workspace}
      catalog={catalog.data}
      canGrant={accessChecker}
      roles={roles.data ?? []}
      catalogError={catalog.isError || ('id' in route && roles.isError)}
      onRetry={() => {
        void catalog.refetch();
        void roles.refetch();
      }}
    />
  );
}

function RoleWorkspaceForm({
  mode,
  source,
  workspace,
  catalog,
  canGrant,
  roles,
  catalogError,
  onRetry,
}: {
  mode: RoleWorkspaceRoute['mode'];
  source?: API.AdminRole;
  workspace: API.CurrentUser['currentOrganization'];
  catalog: API.AdminPermission[];
  canGrant: (key: string) => boolean;
  roles: API.AdminRole[];
  catalogError: boolean;
  onRetry: () => void;
}) {
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<RoleFields>();
  const editingId = mode === 'edit' ? source?.id : undefined;
  const index = useMemo(() => {
    const byKey = new Map(
      catalog.flatMap((permission) =>
        permission.key ? [[permission.key, permission] as const] : [],
      ),
    );
    const requires = Object.fromEntries(
      [...byKey].map(([key, entry]) => [key, entry.requires ?? []]),
    );
    const entitled = new Set([...byKey.keys()].filter((key) => canGrant(key)));
    const available = new Set(
      closeGrantableSelection([...entitled], entitled, requires),
    );
    const sensitive = (key: string) =>
      isSensitivePermission(key, byKey.get(key)?.name);
    return {
      byKey,
      requires,
      available,
      sensitive,
      pool: catalog.filter(({ key }) => key && available.has(key)),
    };
  }, [canGrant, catalog]);
  const grantable = (keys: string[]) =>
    closeGrantableSelection(keys, index.available, index.requires);

  const [baseline] = useState(() => ({
    permissions:
      mode === 'edit' ? [...new Set(source?.permissionKeys ?? [])] : [],
    fields: {
      name:
        mode === 'edit'
          ? (source?.name ?? '')
          : mode === 'copy' && source?.name
            ? `${source.name}（副本）`
            : '',
      enabled: mode === 'edit' ? (source?.enabled ?? false) : true,
    },
  }));
  const [selectedKeys, setSelectedKeys] = useState(() => {
    if (mode === 'edit') return baseline.permissions;
    if (mode === 'copy') return grantable(source?.permissionKeys ?? []);
    return grantable([basePermission]);
  });
  const [template, setTemplate] = useState<RoleTemplateKey>('sales');
  const [lines, setLines] = useState<BusinessLine[]>(() =>
    businessLines.map(({ code }) => code),
  );
  const [copyId, setCopyId] = useState<string>();
  const [omittedCount, setOmittedCount] = useState(() =>
    mode === 'copy'
      ? (source?.permissionKeys ?? []).filter(
          (key) => !index.available.has(key),
        ).length
      : 0,
  );
  const [cascade, setCascade] = useState<{
    removed: string[];
    next: string[];
  }>();
  const savedOrDiscarded = useRef(false);
  const name = Form.useWatch('name', form);
  const selected = useMemo(() => new Set(selectedKeys), [selectedKeys]);
  const original = new Set(baseline.permissions);
  const added = selectedKeys.filter((key) => !original.has(key)).length;
  const removed = baseline.permissions.filter(
    (key) => !selected.has(key),
  ).length;
  const hasUnsavedChanges = () => {
    const fields = form.getFieldsValue();
    return (
      !savedOrDiscarded.current &&
      (added > 0 ||
        removed > 0 ||
        fields.name !== baseline.fields.name ||
        (editingId !== undefined && fields.enabled !== baseline.fields.enabled))
    );
  };
  useTabCloseGuard({
    tabKey: '/admin',
    isDirty: hasUnsavedChanges,
    message: '角色有未保存的修改，是否放弃并离开？',
  });

  const unavailable = selectedKeys.filter((key) => !index.available.has(key));
  const canReadFees =
    selected.has(feeLedgerRead) ||
    businessLines.some(({ code }) => selected.has(orderKey(code, 'fee.read')));
  const missingFeeRead =
    !canReadFees && (selected.has(feeRateOverride) || selected.has(feeTaxEdit));
  const missingBillCreate =
    selected.has(nettingCreate) && !selected.has(billCreate);
  const sensitiveCount = selectedKeys.filter(index.sensitive).length;
  const moduleCount = new Set(
    selectedKeys.flatMap((key) => {
      const permission = index.byKey.get(key);
      return permission
        ? getPermissionGroupSegments(permission.group).slice(0, 1)
        : [];
    }),
  ).size;
  const templateLines = getTemplateBusinessLines(template);
  const enabledLines: ReadonlySet<BusinessLine> = new Set(
    templateLines.map(({ code }) => code),
  );
  const templateKeys = grantable(getTemplateKeys(template, lines));
  const templateSensitiveCount = templateKeys.filter(index.sensitive).length;

  const saveRole = useMutation({
    mutationFn: ({ name: roleName, enabled: roleEnabled }: RoleFields) =>
      editingId
        ? adminServiceUpdateRole(
            { id: editingId },
            {
              id: editingId,
              name: roleName.trim(),
              enabled: roleEnabled,
              permissionKeys: selectedKeys,
            },
          )
        : adminServiceCreateRole({
            code: '',
            name: roleName.trim(),
            permissionKeys: selectedKeys,
          }),
    meta: { errorMessage: '保存角色失败' },
  });

  function leave() {
    if (saveRole.isPending) return;
    const discard = () => {
      savedOrDiscarded.current = true;
      returnToRoleList();
    };
    if (!hasUnsavedChanges()) {
      discard();
      return;
    }
    modal.confirm({
      title: '放弃未保存的角色修改？',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: discard,
    });
  }

  function replaceSelection(keys: string[]) {
    const retained = baseline.permissions.filter(
      (key) => !index.available.has(key),
    );
    setSelectedKeys([...new Set([...grantable(keys), ...retained])]);
  }

  function addRegularPermissions(keys: string[]) {
    const additions = keys.flatMap((key) => {
      const closure = grantable([key]);
      return closure.some(
        (required) => index.sensitive(required) && !selected.has(required),
      )
        ? []
        : closure;
    });
    setSelectedKeys([...new Set([...selectedKeys, ...additions])]);
  }

  function toggle(key: string, checked: boolean) {
    if (checked) {
      const closure = grantable([key]);
      const sensitivePrerequisites = closure.filter(
        (required) =>
          required !== key &&
          !selected.has(required) &&
          index.sensitive(required),
      );
      if (sensitivePrerequisites.length) {
        modal.confirm({
          title: '同时授予高危前置权限？',
          content: sensitivePrerequisites
            .map((required) => index.byKey.get(required)?.name ?? required)
            .join('、'),
          okText: '确认授予',
          cancelText: '取消',
          onOk: () =>
            setSelectedKeys([...new Set([...selectedKeys, ...closure])]),
        });
      } else {
        setSelectedKeys([...new Set([...selectedKeys, ...closure])]);
      }
      return;
    }
    const requested = selectedKeys.filter((item) => item !== key);
    const next = applyPermissionLinkage(
      selectedKeys,
      requested,
      index.requires,
    );
    const nextSet = new Set(next);
    const affected = requested.filter(
      (item) => index.available.has(item) && !nextSet.has(item),
    );
    const retained = requested.filter((item) => !index.available.has(item));
    const confirmed = [...new Set([...next, ...retained])];
    if (affected.length) setCascade({ removed: affected, next: confirmed });
    else setSelectedKeys(confirmed);
  }

  function copyPermissions() {
    const role = roles.find(({ id }) => id === copyId);
    if (!role) return;
    const keys = role.permissionKeys ?? [];
    replaceSelection(keys);
    setOmittedCount(keys.filter((key) => !index.available.has(key)).length);
  }

  const disabled = catalogError || saveRole.isPending;
  const title = titleByMode[mode];

  return (
    <Form<RoleFields>
      className="role-workspace"
      form={form}
      layout="vertical"
      initialValues={baseline.fields}
      onFinish={(values) => {
        if (disabled || unavailable.length > 0) return;
        saveRole.mutate(values, {
          onSuccess: (response) => {
            if (!isWriteResponse(response, true)) return;
            savedOrDiscarded.current = true;
            message.success(editingId ? '角色已成功更新' : '角色已成功创建');
            void queryClient.invalidateQueries({
              queryKey: roleListQuery.queryKey,
            });
            returnToRoleList();
          },
        });
      }}
      disabled={saveRole.isPending}
    >
      <PageHeaderShell
        title={title}
        onBack={leave}
        backText="返回角色列表"
        breadcrumbs={[{ label: '角色权限' }]}
        tags={
          <Space size={6} wrap>
            {workspace?.name && (
              <Tag color="blue" variant="filled">
                {workspace.name}
              </Tag>
            )}
            <Tag
              color={sensitiveCount ? 'error' : 'default'}
              variant="filled"
              icon={<WarningOutlined />}
            >
              高危权限 {sensitiveCount} 项
            </Tag>
          </Space>
        }
      />
      <SectionCard title="角色资料" bodyStyle={{ padding: '10px 14px' }}>
        <div className="role-workspace-fields">
          <Form.Item
            className="role-workspace-field"
            name="name"
            label="角色名称"
            rules={[
              { required: true, whitespace: true, message: '请输入角色名称' },
            ]}
          >
            <Input
              placeholder={
                mode === 'copy' && source?.name
                  ? `例如：${source.name}（副本）`
                  : '例如：海运操作主管'
              }
            />
          </Form.Item>
          <div className="role-workspace-description">
            <label htmlFor="role-workspace-description">角色说明</label>
            <Input
              id="role-workspace-description"
              value="角色说明暂未开放"
              readOnly
            />
          </div>
          {editingId && (
            <Form.Item
              className="role-workspace-field"
              name="enabled"
              label="启用角色"
              valuePropName="checked"
              tooltip="停用后，成员将失去此角色授予的权限"
            >
              <Switch size="small" />
            </Form.Item>
          )}
        </div>
      </SectionCard>
      <SectionCard title="岗位起始模板" bodyStyle={{ padding: '10px 14px' }}>
        <div className="role-template-controls">
          <fieldset
            className="role-template-group role-template-options"
            aria-label="岗位模板"
          >
            {templateOptions.map((key) => (
              <Button
                key={key}
                size="small"
                type={template === key ? 'primary' : 'default'}
                ghost={template === key}
                aria-pressed={template === key}
                disabled={disabled}
                onClick={() => setTemplate(key)}
              >
                {roleTemplates[key].label}
              </Button>
            ))}
          </fieldset>
          <div className="role-template-group">
            <span className="role-template-lines-label">业务线</span>
            <Checkbox.Group<BusinessLine>
              aria-label="目标业务线"
              options={businessLines.map(({ code, label, name }) => ({
                label: (
                  <Tooltip title={name}>
                    {label} {code}
                  </Tooltip>
                ),
                value: code,
                disabled: !enabledLines.has(code),
              }))}
              value={lines.filter((line) => enabledLines.has(line))}
              onChange={(next) =>
                setLines([
                  ...lines.filter((line) => !enabledLines.has(line)),
                  ...next,
                ])
              }
              disabled={disabled}
            />
            <Button
              type="primary"
              disabled={disabled || templateKeys.length === 0}
              onClick={() => {
                replaceSelection(templateKeys);
                setOmittedCount(0);
              }}
            >
              应用模板
            </Button>
          </div>
          <div className="role-template-hint">
            <span>
              {roleTemplates[template].description}。应用后替换当前可配置权限。
            </span>
            <Tag variant="filled">可授予 {templateKeys.length} 项</Tag>
            {templateSensitiveCount > 0 && (
              <Tag color="error" variant="filled">
                含 {templateSensitiveCount} 项高危
              </Tag>
            )}
          </div>
          <div className="role-template-group role-template-copy">
            <Select<string>
              className="role-template-select"
              aria-label="选择要复制的角色"
              placeholder="选择要复制的角色"
              allowClear
              showSearch={{ optionFilterProp: 'label' }}
              value={copyId}
              onChange={setCopyId}
              disabled={disabled}
              options={roles.flatMap(({ id, name: roleName, code }) =>
                id && id !== editingId
                  ? [{ value: id, label: roleName || code || id }]
                  : [],
              )}
            />
            <Button disabled={disabled || !copyId} onClick={copyPermissions}>
              从已有角色复制
            </Button>
            <Button
              type="text"
              disabled={disabled}
              onClick={() => {
                replaceSelection([basePermission]);
                setOmittedCount(0);
              }}
            >
              重置为基础访问
            </Button>
          </div>
        </div>
      </SectionCard>
      {catalogError && (
        <Alert
          className="role-workspace-alert"
          showIcon
          type="error"
          title="加载可授予权限失败，暂不能保存"
          action={
            <Button size="small" onClick={onRetry}>
              重新加载
            </Button>
          }
        />
      )}
      {unavailable.length > 0 && (
        <Alert
          className="role-workspace-alert"
          type="warning"
          showIcon
          title="角色包含当前不可授予的权限，暂不能保存"
          description={unavailable
            .map((key) => index.byKey.get(key)?.name ?? key)
            .join('、')}
        />
      )}
      {omittedCount > 0 && (
        <Alert
          className="role-workspace-alert"
          type="info"
          showIcon
          title={`已跳过 ${omittedCount} 项当前不可授予的源角色权限`}
        />
      )}
      <div className="role-workspace-grid">
        <div className="role-workspace-main">
          {missingFeeRead && (
            <Alert
              className="role-workspace-alert"
              showIcon
              type="warning"
              title="为单票调汇率 / 调税率补齐费用查看入口"
              description="勾选费用总台账查看或任一业务线的订单费用查看即可使用专权。无需勾选订单费用编辑权即可保存汇率或税率。"
              action={
                <Button
                  size="small"
                  disabled={disabled || !index.available.has(feeLedgerRead)}
                  onClick={() => toggle(feeLedgerRead, true)}
                >
                  补齐费用总台账查看
                </Button>
              }
            />
          )}
          {missingBillCreate && (
            <Alert
              className="role-workspace-alert"
              showIcon
              type="warning"
              title="发起对冲还需要创建账单"
              action={
                <Button
                  size="small"
                  disabled={disabled || !index.available.has(billCreate)}
                  onClick={() => toggle(billCreate, true)}
                >
                  补齐创建账单
                </Button>
              }
            />
          )}
          <RolePermissionMatrix
            permissions={index.pool}
            selected={selected}
            disabled={disabled}
            onToggle={toggle}
            onSelectRegular={addRegularPermissions}
          />
        </div>
        <RoleCapabilityPreview
          permissionKeys={selectedKeys}
          workspace={workspace}
          moduleCount={moduleCount}
          sensitiveCount={sensitiveCount}
        />
      </div>
      <StickyFooterBar
        className="role-workspace-footer"
        info={
          <Space size={8} wrap>
            <SafetyCertificateOutlined />
            <strong>{name?.trim() || '未命名角色'}</strong>
            <Tag color="success" variant="filled">
              +{added} 新增
            </Tag>
            <Tag color={removed ? 'error' : 'default'} variant="filled">
              -{removed} 移除
            </Tag>
          </Space>
        }
      >
        <Button onClick={leave} disabled={saveRole.isPending}>
          取消
        </Button>
        <Button
          type="primary"
          htmlType="submit"
          disabled={catalogError || unavailable.length > 0}
          loading={saveRole.isPending}
        >
          保存角色
        </Button>
      </StickyFooterBar>
      {cascade && (
        <CascadeConfirmation
          removed={cascade.removed}
          names={index.byKey}
          onCancel={() => setCascade(undefined)}
          onConfirm={() => {
            setSelectedKeys(cascade.next);
            setCascade(undefined);
          }}
        />
      )}
    </Form>
  );
}

function CascadeConfirmation({
  removed,
  names,
  onCancel,
  onConfirm,
}: {
  removed: string[];
  names: ReadonlyMap<string, API.AdminPermission>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open
      title={`将同步取消以下 ${removed.length} 项关联权限`}
      onCancel={onCancel}
      onOk={onConfirm}
      okText="确认取消权限"
      cancelText="保留勾选"
      okButtonProps={{ danger: true }}
      centered
    >
      <ul className="role-cascade-list">
        {removed.map((key) => (
          <li key={key}>{names.get(key)?.name ?? key}</li>
        ))}
      </ul>
    </Modal>
  );
}
