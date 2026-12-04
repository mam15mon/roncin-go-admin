import { renderWithApp } from '@root/tests/renderWithApp';
import { act, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminOrganizationKind } from '@/enums.generated';
import OrgDetailCard from './OrgDetailCard';
import OrgInspectorPanel from './OrgInspectorPanel';

vi.mock('@/components/ui/column-settings', () => ({
  useColumnSettings: ({ columns }: { columns: unknown[] }) => ({
    columns,
    entry: null,
  }),
}));

const company: API.AdminOrganization = {
  id: 'company-1',
  kind: AdminOrganizationKind.ORGANIZATION_KIND_COMPANY,
  code: 'TEST',
  name: '测试公司',
  nameEn: 'Confirmed Company Name Co., Ltd',
};
const headquarters: API.AdminOrganization = {
  id: 'system-1',
  kind: AdminOrganizationKind.ORGANIZATION_KIND_SYSTEM,
  code: 'HQ',
  name: '总部',
  baseCurrency: '',
  enabled: true,
};
const common = {
  selectedOrg: company,
  directChildren: [],
  totalDescendantCount: 0,
  canCreate: false,
  canUpdate: false,
  onOpenCreateChild: vi.fn(),
  onOpenEdit: vi.fn(),
};

describe('公司详情英文名称', () => {
  it('树表详情展示英文名称，非公司不展示该档案字段', () => {
    const view = renderWithApp(
      <OrgDetailCard {...common} onSelectOrg={vi.fn()} />,
    );
    expect(screen.getByText('公司英文名称')).toBeVisible();
    expect(screen.getByText(company.nameEn as string)).toBeVisible();
    view.rerender(
      <OrgDetailCard
        {...common}
        selectedOrg={{ ...company, kind: 3 }}
        onSelectOrg={vi.fn()}
      />,
    );
    expect(screen.queryByText('公司英文名称')).toBeNull();
  });

  it('默认拓扑视图的详情面板也展示公司英文名称', () => {
    renderWithApp(
      <OrgInspectorPanel
        {...common}
        open
        onClose={vi.fn()}
        onSelectNode={vi.fn()}
      />,
    );
    expect(screen.getByText('公司英文名称')).toBeVisible();
    expect(screen.getByText(company.nameEn as string)).toBeVisible();
  });
});

describe('组织档案本币展示', () => {
  it('总部树表不显示本币详情，下级表对空值显示纯文本占位', async () => {
    const { container } = renderWithApp(
      <OrgDetailCard
        {...common}
        selectedOrg={headquarters}
        directChildren={[
          { ...company, name: '未返回本币的公司' },
          {
            ...company,
            id: 'company-2',
            name: '本币为空的公司',
            baseCurrency: '',
          },
          {
            ...company,
            id: 'company-3',
            name: '已有本币的公司',
            baseCurrency: 'USD',
          },
        ]}
        totalDescendantCount={3}
        onSelectOrg={vi.fn()}
      />,
    );
    await act(async () => {});

    const descriptions = container.querySelector('.ant-descriptions');
    expect(descriptions).toHaveTextContent('总部');
    expect(descriptions).not.toHaveTextContent('本币');
    expect(screen.getByRole('columnheader', { name: '本币' })).toBeVisible();
    for (const name of [/未返回本币的公司/, /本币为空的公司/]) {
      const row = within(screen.getByRole('row', { name }));
      const currencyCell = row.getByRole('cell', { name: '-' });
      expect(currencyCell).toHaveTextContent('-');
      expect(currencyCell.querySelector('.ant-tag')).toBeNull();
    }
    expect(screen.getByRole('cell', { name: 'USD' })).toBeVisible();
  });

  it('拓扑详情隐藏总部本位币，公司无本币时显示纯文本占位', () => {
    const props = {
      ...common,
      open: true,
      onClose: vi.fn(),
      onSelectNode: vi.fn(),
    };
    const view = renderWithApp(
      <OrgInspectorPanel {...props} selectedOrg={headquarters} />,
    );

    expect(screen.getByText('总部')).toBeVisible();
    expect(screen.queryByText('本位币种')).not.toBeInTheDocument();

    view.rerender(<OrgInspectorPanel {...props} />);
    const row = screen.getByRole('row', { name: '本位币种 -' });
    const currencyCell = within(row).getByRole('cell', { name: '-' });
    expect(currencyCell).toBeVisible();
    expect(currencyCell.querySelector('.ant-tag')).toBeNull();
  });
});
