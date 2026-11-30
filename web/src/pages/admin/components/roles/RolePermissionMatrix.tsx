import { SearchOutlined } from '@ant-design/icons';
import { Button, Checkbox, Empty, Input, Segmented, Tag, Tooltip } from 'antd';
import { useMemo, useState } from 'react';
import { SectionCard } from '@/components/ui';
import { matchesSearch } from '@/utils/search';
import { getPermissionGroupSegments } from '../permissionGrouping';
import {
  buildPermissionMatrix,
  type PermissionAction,
} from './permissionMatrix';

type Filter = 'all' | 'selected' | 'sensitive' | 'unselected';

const levels = [
  { id: 'read', label: '只读查看' },
  { id: 'regular', label: '常规操作' },
  { id: 'sensitive', label: '高危敏感操作' },
] as const;

const filters = [
  { value: 'all', label: '全部' },
  { value: 'selected', label: '已选' },
  { value: 'sensitive', label: '仅看高危' },
  { value: 'unselected', label: '未选' },
] satisfies { value: Filter; label: string }[];

export default function RolePermissionMatrix({
  permissions,
  selected,
  disabled,
  onToggle,
  onSelectRegular,
}: {
  permissions: API.AdminPermission[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (key: string, checked: boolean) => void;
  onSelectRegular: (keys: string[]) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [module, setModule] = useState('');
  const model = useMemo(
    () => buildPermissionMatrix(permissions),
    [permissions],
  );
  const normalized = keyword.trim();
  const show = (action: PermissionAction) =>
    (filter !== 'selected' || selected.has(action.key)) &&
    (filter !== 'unselected' || !selected.has(action.key)) &&
    (filter !== 'sensitive' || action.level === 'sensitive') &&
    matchesSearch(
      normalized,
      action.name,
      action.description,
      action.group,
      action.key,
    );

  const visibleModules = model.modules
    .filter(({ id }) => !module || module === id)
    .map((item) => ({
      ...item,
      resources: item.resources
        .map((resource) => ({
          ...resource,
          visibleActions: resource.allActions.filter(show),
        }))
        .filter(({ visibleActions }) => visibleActions.length),
    }))
    .filter(({ resources }) => resources.length);

  function selectRegular(actions: PermissionAction[]) {
    onSelectRegular(
      actions
        .filter(({ level }) => level !== 'sensitive')
        .map(({ key }) => key),
    );
  }

  const bulkDisabled = (actions: PermissionAction[]) =>
    disabled ||
    !actions.some(
      ({ key, level }) => level !== 'sensitive' && !selected.has(key),
    );

  return (
    <SectionCard
      title="权限配置矩阵"
      bodyStyle={{ padding: 0 }}
      extra={
        <Button
          type="link"
          size="small"
          className="role-matrix-preview-link"
          href="#role-capability-preview"
          onClick={(event) => {
            event.preventDefault();
            const preview = document.getElementById('role-capability-preview');
            preview?.focus({ preventScroll: true });
            preview?.scrollIntoView({ block: 'start' });
          }}
        >
          查看能力预览
        </Button>
      }
    >
      <div className="role-matrix-toolbar">
        <div className="role-matrix-search">
          <Input
            aria-label="搜索权限"
            allowClear
            prefix={<SearchOutlined aria-hidden="true" />}
            placeholder="搜索名称、说明、分组或权限码"
            value={keyword}
            onChange={(event) => {
              if (!keyword.trim() && event.target.value.trim()) setModule('');
              setKeyword(event.target.value);
            }}
          />
          <Segmented<Filter>
            aria-label="选择权限筛选条件"
            options={filters}
            value={filter}
            onChange={setFilter}
          />
        </div>
        <fieldset
          className="role-matrix-module-tabs"
          aria-label="按权限模块筛选"
        >
          <Button
            size="small"
            type={module ? 'text' : 'default'}
            aria-pressed={!module}
            onClick={() => setModule('')}
          >
            全部模块
          </Button>
          {model.modules.map(({ id, name }) => (
            <Button
              key={id}
              size="small"
              type={module === id ? 'default' : 'text'}
              aria-pressed={module === id}
              onClick={() => setModule(id)}
            >
              {name}
            </Button>
          ))}
        </fieldset>
      </div>
      {visibleModules.length === 0 && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="没有匹配的权限"
          className="role-matrix-empty"
        >
          <Button
            size="small"
            onClick={() => {
              setKeyword('');
              setFilter('all');
              setModule('');
            }}
          >
            清除筛选
          </Button>
        </Empty>
      )}
      {visibleModules.map((item) => {
        const allVisibleActions = item.resources.flatMap(
          ({ visibleActions }) => visibleActions,
        );
        return (
          <section
            key={item.id}
            className="role-matrix-module"
            aria-label={item.name}
          >
            <header>
              <h3>{item.name}</h3>
              <Button
                size="small"
                type="link"
                disabled={bulkDisabled(allVisibleActions)}
                onClick={() => selectRegular(allVisibleActions)}
              >
                全选常规读写
              </Button>
            </header>
            {item.resources.map((resource) => (
              <section
                key={resource.id}
                className="role-matrix-resource"
                aria-label={resource.fullPath}
              >
                <div className="role-matrix-resource-header">
                  <h4>
                    {getPermissionGroupSegments(resource.fullPath)
                      .slice(1)
                      .join(' / ') || resource.name}
                  </h4>
                  <Button
                    size="small"
                    type="link"
                    disabled={bulkDisabled(resource.visibleActions)}
                    onClick={() => selectRegular(resource.visibleActions)}
                  >
                    全选常规读写
                  </Button>
                </div>
                {levels.map(({ id, label }) => {
                  const actions = resource.visibleActions.filter(
                    (action) => action.level === id,
                  );
                  if (!actions.length) return null;
                  return (
                    <div
                      key={id}
                      className={`role-matrix-level role-matrix-level-${id}`}
                    >
                      <div className="role-matrix-level-label">
                        <Tag
                          color={
                            id === 'sensitive'
                              ? 'error'
                              : id === 'read'
                                ? 'default'
                                : 'blue'
                          }
                          variant="filled"
                        >
                          {label}
                        </Tag>
                      </div>
                      <div className="role-matrix-actions">
                        {actions.map(({ key, name, description }) => (
                          <div key={key} className="role-matrix-action">
                            <Tooltip title={key}>
                              <Checkbox
                                disabled={disabled}
                                checked={selected.has(key)}
                                onChange={(event) =>
                                  onToggle(key, event.target.checked)
                                }
                              >
                                {name}
                              </Checkbox>
                            </Tooltip>
                            {description && (
                              <div className="role-matrix-description">
                                {description}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </section>
            ))}
          </section>
        );
      })}
    </SectionCard>
  );
}
