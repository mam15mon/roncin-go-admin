import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PartnerRoleType } from '@/enums.generated';
import { history } from '@/router/history';
import {
  partnerServiceExportPartners,
  partnerServiceListPartners,
  partnerServiceSetPartnerEnabled,
  partnerServiceSetPartnerRoleBlacklist,
} from '@/services/roncin/partnerService';
import Partners from './index';

const routeState = vi.hoisted(() => ({
  pathname: '/partners/customers',
  canUpdate: true,
}));

const xlsxMock = vi.hoisted(() => ({
  utils: {
    aoa_to_sheet: vi.fn(() => ({})),
    book_new: vi.fn(() => ({})),
    book_append_sheet: vi.fn(),
  },
  writeFile: vi.fn(),
}));

vi.mock('xlsx', () => xlsxMock);

vi.mock('@/router/history', () => ({
  history: {
    get location() {
      return { ...window.location, pathname: routeState.pathname };
    },
    push: vi.fn(),
  },
}));

vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canOperateOrganization: () => true,
    canOperateBusiness: true,
    canManagePartners: true,
    canImportPartners: true,
    canUpdatePartners: routeState.canUpdate,
  }),
}));

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {
    ...actual,
    useLocation: () => ({ pathname: routeState.pathname }),
  };
});

vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceListPartners: vi.fn(),
  partnerServiceExportPartners: vi.fn(),
  partnerServiceImportPartners: vi.fn(),
  partnerServiceSetPartnerEnabled: vi.fn(),
  partnerServiceSetPartnerRoleBlacklist: vi.fn(),
}));

describe('Partners 列表页', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routeState.pathname = '/partners/customers';
    routeState.canUpdate = true;
  });

  it.each([true, false])(
    '主档 enabled=%s 确认后从列表切换状态',
    async (enabled) => {
      const record = {
        id: 'partner-status',
        legalName: '多身份档案',
        enabled,
        roles: [
          { type: 1, enabled: true },
          { type: 3, enabled: true },
        ],
      };
      vi.mocked(partnerServiceListPartners).mockResolvedValue({
        data: [record],
        total: 1,
      });
      vi.mocked(partnerServiceSetPartnerEnabled).mockResolvedValue({
        data: { ...record, enabled: !enabled },
      });
      render(
        <App>
          <Partners />
        </App>,
      );
      await screen.findByText('多身份档案');
      fireEvent.click(screen.getByRole('button', { name: /更多/ }));
      const action = enabled ? '停用' : '启用';
      fireEvent.click(await screen.findByText(`${action}主档`));
      const dialog = await screen.findByRole('dialog');
      expect(
        within(dialog).getAllByText(`${action}往来单位主档？`).length,
      ).toBeGreaterThan(0);
      expect(within(dialog).getByText(/所有.*业务身份/)).toBeInTheDocument();
      expect(partnerServiceSetPartnerEnabled).not.toHaveBeenCalled();
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: new RegExp(action.split('').join('\\s*')),
        }),
      );
      await waitFor(() =>
        expect(partnerServiceSetPartnerEnabled).toHaveBeenCalledWith(
          { partnerId: record.id },
          { partnerId: record.id, enabled: !enabled },
          { skipErrorHandler: true },
        ),
      );
      await waitFor(() =>
        expect(partnerServiceListPartners).toHaveBeenCalledTimes(2),
      );
    },
  );

  it('仅导入权限时隐藏主档启停操作', async () => {
    routeState.canUpdate = false;
    vi.mocked(partnerServiceListPartners).mockResolvedValue({
      data: [{ id: 'readonly', legalName: '只读档案', enabled: true }],
      total: 1,
    });
    render(
      <App>
        <Partners />
      </App>,
    );
    await screen.findByText('只读档案');
    expect(
      screen.getByRole('button', { name: /导入 Excel/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /更多/ }));
    expect(await screen.findByText('账户/合同')).toBeInTheDocument();
    expect(screen.queryByText('停用主档')).not.toBeInTheDocument();
  });

  it('正式客户与散客分开查询，保留合作类型列并移除重复筛选', async () => {
    const regular = {
      id: 'regular-1',
      legalName: '长期正式合作公司',
      roles: [
        { type: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER, enabled: true },
      ],
    };
    const casual = {
      id: 'casual-1',
      legalName: '单次合作散客公司',
      isCasual: true,
      roles: [
        { type: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER, enabled: true },
      ],
    };
    vi.mocked(partnerServiceListPartners).mockImplementation(
      async (params) => ({
        data: params.isCasual ? [casual] : [regular],
        total: 1,
      }),
    );
    render(
      <App>
        <Partners />
      </App>,
    );
    expect(await screen.findByText('长期正式合作公司')).toBeInTheDocument();
    expect(screen.queryByText('单次合作散客公司')).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '正式客户' })).toBeChecked();
    expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
      expect.objectContaining({ isCasual: false, blacklisted: false }),
    );
    expect(
      screen.getByRole('columnheader', { name: '合作类型' }),
    ).toBeInTheDocument();
    expect(screen.getByText('正式')).toBeInTheDocument();
    expect(
      screen.queryByText('合作类型', { selector: '.ant-select-placeholder' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '散客' }));
    expect(await screen.findByText('单次合作散客公司')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText('长期正式合作公司')).not.toBeInTheDocument(),
    );
    expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
      expect.objectContaining({ isCasual: true, blacklisted: false }),
    );
  });

  it('国外代理列表页隐藏合作类型列与散客筛选', async () => {
    routeState.pathname = '/partners/foreign-agents';
    vi.mocked(partnerServiceListPartners).mockResolvedValue({
      data: [
        {
          id: 'fa-1',
          code: 'AGT-001',
          legalName: 'Apex Global Logistics Ltd.',
          enabled: true,
          roles: [{ type: 3, enabled: true }],
        },
      ],
      total: 1,
    } as never);

    render(
      <App>
        <Partners />
      </App>,
    );

    expect(
      await screen.findByText('Apex Global Logistics Ltd.'),
    ).toBeInTheDocument();

    // 国外代理不应有合作类型表头与快捷筛选
    expect(
      screen.queryByRole('columnheader', { name: '合作类型' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('合作类型')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('radio', { name: '散客' }),
    ).not.toBeInTheDocument();
  });

  it('列表页展示导出 Excel 与导入 Excel 按钮，并在操作列提供编辑与更多操作菜单', async () => {
    routeState.pathname = '/partners/customers';
    vi.mocked(partnerServiceListPartners).mockResolvedValue({
      data: [
        {
          id: 'p-1',
          code: 'CUST-001',
          legalName: '测试转换角色公司',
          enabled: true,
          roles: [{ type: 1, enabled: true }],
        },
      ],
      total: 1,
    } as never);

    render(
      <App>
        <Partners />
      </App>,
    );

    expect(await screen.findByText('测试转换角色公司')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /导出 Excel/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /导入 Excel/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /编辑/ })).toBeInTheDocument();

    const moreBtn = screen.getByRole('button', { name: /更多/ });
    expect(moreBtn).toBeInTheDocument();
    fireEvent.click(moreBtn);

    expect(await screen.findByText('业务身份')).toBeInTheDocument();
    expect(screen.getByText('账户/合同')).toBeInTheDocument();
  });

  it('客户、供应商、国外代理列表点击新建分别跳转到对应的 /create 地址', async () => {
    vi.mocked(partnerServiceListPartners).mockResolvedValue({
      data: [],
      total: 0,
    } as never);

    // 1. 客户列表页 -> /partners/customers/create
    routeState.pathname = '/partners/customers';
    const { unmount: unmountCust } = render(
      <App>
        <Partners />
      </App>,
    );
    const createCustBtn = await screen.findByRole('button', {
      name: /新增客户/,
    });
    fireEvent.click(createCustBtn);
    expect(history.push).toHaveBeenCalledWith('/partners/customers/create');
    unmountCust();

    // 2. 供应商列表页 -> /partners/suppliers/create
    routeState.pathname = '/partners/suppliers';
    const { unmount: unmountSupp } = render(
      <App>
        <Partners />
      </App>,
    );
    const createSuppBtn = await screen.findByRole('button', {
      name: /新增供应商/,
    });
    fireEvent.click(createSuppBtn);
    expect(history.push).toHaveBeenCalledWith('/partners/suppliers/create');
    unmountSupp();

    // 3. 国外代理列表页 -> /partners/foreign-agents/create
    routeState.pathname = '/partners/foreign-agents';
    const { unmount: unmountAgent } = render(
      <App>
        <Partners />
      </App>,
    );
    const createAgentBtn = await screen.findByRole('button', {
      name: /新增国外代理/,
    });
    fireEvent.click(createAgentBtn);
    expect(history.push).toHaveBeenCalledWith(
      '/partners/foreign-agents/create',
    );
    unmountAgent();
  });

  it('供应商列表直接移出当前供应商角色的黑名单，不弹窗且不修改客户角色', async () => {
    routeState.pathname = '/partners/suppliers';
    vi.mocked(partnerServiceListPartners).mockResolvedValue({
      data: [
        {
          id: 'p-blacklist',
          code: 'PARTNER-001',
          legalName: '多角色合作单位',
          enabled: true,
          roles: [
            { type: 1, enabled: true, blacklisted: false },
            { type: 2, enabled: true, blacklisted: true },
          ],
        },
      ],
      total: 1,
    } as never);
    vi.mocked(partnerServiceSetPartnerRoleBlacklist).mockResolvedValue({
      success: true,
      data: { id: 'p-blacklist' },
    });

    render(
      <App>
        <Partners />
      </App>,
    );

    expect(await screen.findByText('多角色合作单位')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /更多/ }));
    fireEvent.click(await screen.findByText('移出黑名单'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('变更原因与说明')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(partnerServiceSetPartnerRoleBlacklist).toHaveBeenCalledWith(
        { id: 'p-blacklist' },
        {
          id: 'p-blacklist',
          roleType: 2,
          blacklisted: false,
        },
      );
    });
    await waitFor(() => {
      expect(partnerServiceListPartners).toHaveBeenCalledTimes(2);
    });
  });

  it('切换黑名单视图后请求携带 blacklisted 参数并保持当前角色类型，切回正式客户后恢复', async () => {
    vi.mocked(partnerServiceListPartners).mockResolvedValue({
      data: [
        {
          id: 'p-blacklist-view',
          code: 'CUST-BL',
          legalName: '黑名单视图客户公司',
          enabled: true,
          roles: [
            {
              type: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
              enabled: true,
              blacklisted: true,
              blacklistReason: '长期拖欠运费',
              blacklistedBy: 'admin',
              blacklistedByName: '张风控',
              blacklistedAt: '2026-09-01T10:00:00Z',
            },
          ],
        },
      ],
      total: 1,
    } as never);

    render(
      <App>
        <Partners />
      </App>,
    );

    expect(await screen.findByText('黑名单视图客户公司')).toBeInTheDocument();
    // 正式客户仅查询未拉黑的非散客
    expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
      expect.objectContaining({
        role: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
        blacklisted: false,
        isCasual: false,
      }),
    );
    // 初始视图不展示拉黑信息列
    expect(
      screen.queryByRole('columnheader', { name: '拉黑信息' }),
    ).not.toBeInTheDocument();

    // 切到黑名单视图：请求携带 blacklisted: true，role 保持客户类型
    fireEvent.click(screen.getByRole('radio', { name: '黑名单' }));
    await waitFor(() => {
      expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
        expect.objectContaining({
          role: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
          blacklisted: true,
        }),
      );
    });
    // 黑名单视图展示「拉黑信息」列与当前角色的拉黑原因
    expect(
      screen.getByRole('columnheader', { name: '拉黑信息' }),
    ).toBeInTheDocument();
    expect(screen.getByText('长期拖欠运费')).toBeInTheDocument();
    // 操作人优先显示联查回填的姓名，而不是 UUID
    expect(screen.getByText(/张风控/)).toBeInTheDocument();
    expect(screen.queryByText(/admin/)).not.toBeInTheDocument();

    // 切回正式客户：排除黑名单和散客，隐藏拉黑信息列
    fireEvent.click(screen.getByRole('radio', { name: '正式客户' }));
    await waitFor(() => {
      expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
        expect.objectContaining({
          role: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
          blacklisted: false,
        }),
      );
    });
    expect(
      screen.queryByRole('columnheader', { name: '拉黑信息' }),
    ).not.toBeInTheDocument();
  });

  it('导出走 ExportPartners 接口且列头不变，黑名单视图导出携带 blacklisted', async () => {
    vi.mocked(partnerServiceListPartners).mockResolvedValue({
      data: [
        {
          id: 'p-export',
          code: 'CUST-EXP',
          legalName: '导出测试公司',
          enabled: true,
          roles: [
            {
              type: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
              enabled: true,
            },
          ],
        },
      ],
      total: 1,
    } as never);
    vi.mocked(partnerServiceExportPartners).mockResolvedValue({
      data: [
        {
          code: 'CUST-EXP',
          legalName: '导出测试公司',
          enabled: true,
          roles: [
            {
              type: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
              enabled: false,
              blacklisted: true,
            },
          ],
          contacts: [{ name: '王联系', phone: '13800000000' }],
          updatedAt: '2026-09-20T08:00:00Z',
        },
      ],
    } as never);

    render(
      <App>
        <Partners />
      </App>,
    );

    expect(await screen.findByText('导出测试公司')).toBeInTheDocument();

    // 正式客户导出：与列表共用未拉黑及正式客户条件
    fireEvent.click(screen.getByRole('button', { name: /导出 Excel/ }));
    await waitFor(() => {
      expect(partnerServiceExportPartners).toHaveBeenLastCalledWith({
        keyword: undefined,
        role: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
        enabled: undefined,
        blacklisted: false,
        isCasual: false,
      });
    });
    expect(
      await screen.findByText('成功导出 1 条数据至 Excel'),
    ).toBeInTheDocument();
    // ListPartners 只承担表格分页请求，不再出现超限 pageSize 的全量拉取
    for (const call of vi.mocked(partnerServiceListPartners).mock.calls) {
      expect((call[0] as { pageSize?: number }).pageSize).toBeLessThanOrEqual(
        200,
      );
    }
    // 导出列头与文件名保持现状
    expect(xlsxMock.utils.aoa_to_sheet).toHaveBeenCalledTimes(1);
    const [aoa] = xlsxMock.utils.aoa_to_sheet.mock.calls[0] as unknown as [
      string[][],
    ];
    expect(aoa[0]).toEqual([
      '单位编码',
      '企业名称',
      '统一社会信用代码',
      '注册地址',
      '启用状态',
      '业务角色',
      '主要联系人',
      '更新时间',
    ]);
    expect(xlsxMock.writeFile).toHaveBeenLastCalledWith(
      expect.anything(),
      '正式客户档案列表.xlsx',
    );

    // 切到黑名单视图导出：携带 blacklisted: true，文件名带黑名单前缀
    fireEvent.click(screen.getByRole('radio', { name: '黑名单' }));
    await waitFor(() => {
      expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
        expect.objectContaining({ blacklisted: true }),
      );
    });
    fireEvent.click(screen.getByRole('button', { name: /导出 Excel/ }));
    await waitFor(() => {
      expect(partnerServiceExportPartners).toHaveBeenLastCalledWith({
        keyword: undefined,
        role: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
        enabled: undefined,
        blacklisted: true,
        isCasual: undefined,
      });
    });
    expect(
      await screen.findByText('成功导出 1 条数据至 Excel'),
    ).toBeInTheDocument();
    expect(xlsxMock.writeFile).toHaveBeenLastCalledWith(
      expect.anything(),
      '黑名单客户档案列表.xlsx',
    );
  });
});
