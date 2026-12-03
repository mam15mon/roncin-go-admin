import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PartnerRoleType } from '@/enums.generated';
import {
  partnerServiceExportPartners,
  partnerServiceListPartners,
} from '@/services/roncin/partnerService';
import Partners from './index';

const routeState = vi.hoisted(() => ({
  pathname: '/partners/customers',
}));

const downloadPartnerExcel = vi.hoisted(() => vi.fn());
vi.mock('./partnerExcelDownload', () => ({ downloadPartnerExcel }));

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
  partnerServiceSetPartnerRoleBlacklist: vi.fn(),
}));

describe('企业资源往来单位的互斥分类', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routeState.pathname = '/partners/customers';
  });

  it.each([
    [
      '/partners/suppliers',
      PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER,
      '正式供应商',
    ],
    [
      '/partners/foreign-agents',
      PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT,
      '正式国外代理',
    ],
  ] as const)(
    '%s 三档视图的导出范围与列表一致，并展示合作类型',
    async (pathname, role, regularView) => {
      routeState.pathname = pathname;
      const regular = { id: 'regular-partner', legalName: '长期合作单位' };
      const casual = {
        id: 'casual-partner',
        legalName: '临时合作单位',
        isCasual: true,
      };
      vi.mocked(partnerServiceListPartners).mockImplementation(
        async (params) => {
          const data = params.blacklisted
            ? []
            : [params.isCasual ? casual : regular];
          return { data, total: data.length };
        },
      );
      vi.mocked(partnerServiceExportPartners).mockImplementation(
        async ({ viewTitle }) => ({
          success: true,
          content: 'UEs=',
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          fileName: `${viewTitle}档案列表.xlsx`,
          exportedCount: 1,
        }),
      );
      render(
        <App>
          <Partners />
        </App>,
      );

      expect(screen.getByRole('radio', { name: regularView })).toBeChecked();
      const roleTitle = regularView.replace(/^正式/, '');
      const views = [
        {
          name: regularView,
          viewTitle: regularView,
          blacklisted: false,
          isCasual: false,
          partner: regular,
          tag: '正式',
        },
        {
          name: '单次合作',
          viewTitle: `单次合作${roleTitle}`,
          blacklisted: false,
          isCasual: true,
          partner: casual,
          tag: '单次合作',
        },
        {
          name: '黑名单',
          viewTitle: `黑名单${roleTitle}`,
          blacklisted: true,
          isCasual: undefined,
        },
      ];
      for (const {
        name,
        viewTitle,
        blacklisted,
        isCasual,
        partner,
        tag,
      } of views) {
        if (name !== regularView) {
          fireEvent.click(screen.getByRole('radio', { name }));
        }
        expect(screen.getByRole('radio', { name })).toBeChecked();

        const filters = { role, blacklisted, isCasual };
        await waitFor(() =>
          expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
            expect.objectContaining({ ...filters, page: 1 }),
          ),
        );
        expect(
          screen.getByRole('columnheader', { name: '合作类型' }),
        ).toBeInTheDocument();
        if (partner) {
          const partnerName = await screen.findByText(partner.legalName);
          expect(
            screen.getByText(tag, { selector: 'td .ant-tag' }).closest('tr'),
          ).toBe(partnerName.closest('tr'));
        }
        vi.mocked(partnerServiceExportPartners).mockClear();
        downloadPartnerExcel.mockClear();
        const exportButton = screen.getByRole('button', { name: /导出 Excel/ });
        fireEvent.click(exportButton);
        await waitFor(() =>
          expect(partnerServiceExportPartners).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ ...filters, viewTitle }),
          ),
        );
        await waitFor(() => {
          expect(downloadPartnerExcel).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ fileName: `${viewTitle}档案列表.xlsx` }),
          );
          expect(exportButton).not.toHaveClass('ant-btn-loading');
        });
      }

      fireEvent.click(screen.getByRole('radio', { name: regularView }));
      await waitFor(() =>
        expect(partnerServiceListPartners).toHaveBeenLastCalledWith(
          expect.objectContaining({
            role,
            blacklisted: false,
            isCasual: false,
            page: 1,
          }),
        ),
      );
    },
  );
});
