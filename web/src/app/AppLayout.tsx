import type { MenuDataItem, ProLayoutProps } from '@ant-design/pro-components';
import { ProLayout } from '@ant-design/pro-components';
import { layoutDimensions } from '@root/config/layout';
import { financeReportCenter } from '@root/config/routes';
import { Grid } from 'antd';
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { Link, Outlet, useLocation } from 'react-router';
import { HeaderMenus } from '@/components/layout/HeaderMenus';
import { HeaderTitle } from '@/components/layout/HeaderTitle';
import {
  getOrganizationWorkspaceKey,
  OrganizationWorkspace,
} from '@/components/layout/OrganizationWorkspace';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { WorkspaceRouteLeavePrompt } from '@/components/layout/useRouteLeaveGuard';
import {
  buildWorkspaceMenus,
  resolveWorkspaceMenuKey,
  toMobileWorkspaceMenus,
} from '@/components/layout/workspaceMenus';
import OrganizationSwitcher from '@/components/OrganizationSwitcher';
import { AvatarDropdown } from '@/components/RightContent/AvatarDropdown';
import {
  MyCommissionHeader,
  useMyCommissionAccess,
} from '@/features/finance/commission-monthly';
import { buildMenuData } from '@/router/adaptRoutes';
import { history } from '@/router/history';
import { RouteErrorPage } from '@/router/RouteErrorPage';
import { LOGIN_PATH, PUBLIC_AUTH_PATHS, useInitialState } from './AppProvider';
import { useAccess } from './access';

// 自有标签在展开和收起时保持同一图标槽，避免 Pro 菜单切换模式后重新居中。
function SiderMenuLabel({ item }: { item: MenuDataItem }) {
  return (
    <span className="roncin-sider-menu-label">
      <span className="roncin-sider-menu-icon" aria-hidden="true">
        {item.icon}
      </span>
      <span className="roncin-sider-menu-text">{item.name}</span>
    </span>
  );
}

// ProLayout 壳：插槽与守卫逻辑自 src/app.tsx 的 RunTimeLayoutConfig 原样平移。
// menuItemRender 的 prefetch 属性随 Umi routePrefetch 一并放弃（RR Link 无此能力）。
export function AppLayout() {
  const { initialState, setInitialState } = useInitialState();
  const currentUser = initialState?.currentUser;
  const layoutSettings = initialState?.settings as
    | Partial<ProLayoutProps>
    | undefined;
  const accessState = useAccess();
  const location = useLocation();
  const [workspaceSuspended, setWorkspaceSuspended] = useState(false);
  const [commissionSlot, setCommissionSlot] = useState<HTMLSpanElement | null>(
    null,
  );
  const showMyCommission = useMyCommissionAccess() && !workspaceSuspended;
  const [navigationErrorKey, setNavigationErrorKey] = useState<string>();
  const pendingSwitchRef = useRef<
    | {
        previousLocationKey: string;
        destination: string;
        workspaceKey: string;
        resolve: () => void;
        recover: () => void;
      }
    | undefined
  >(undefined);

  // navigate Promise 表示路由数据已就绪，RouterProvider 的 React 提交仍可能延后。
  // 只有实际观察到目标 location 与新身份后，才重新挂载业务树。
  useLayoutEffect(() => {
    const pending = pendingSwitchRef.current;
    if (
      !pending ||
      location.key === pending.previousLocationKey ||
      getOrganizationWorkspaceKey(currentUser) !== pending.workspaceKey
    )
      return;
    if (location.pathname + location.search !== pending.destination) {
      pending.recover();
      return;
    }
    pendingSwitchRef.current = undefined;
    setNavigationErrorKey(history.hasRouteError ? location.key : undefined);
    setWorkspaceSuspended(false);
    pending.resolve();
  }, [location.key, location.pathname, location.search, currentUser]);

  useEffect(
    () => () => {
      pendingSwitchRef.current?.resolve();
      pendingSwitchRef.current = undefined;
    },
    [],
  );

  const switchWorkspace = (user: API.CurrentUser, destination: string) => {
    let recovering = false;
    const committed = new Promise<void>((resolve) => {
      const pending = {
        previousLocationKey: history.location.key,
        destination,
        workspaceKey: getOrganizationWorkspaceKey(user),
        resolve,
        recover: () => {
          if (pendingSwitchRef.current !== pending) return;
          if (recovering) {
            pendingSwitchRef.current = undefined;
            setNavigationErrorKey(history.location.key);
            setWorkspaceSuspended(false);
            resolve();
            return;
          }
          // 浏览器后退/并发导航可取消尚在加载的目标；只尝试一次安全工作台。
          recovering = true;
          pending.previousLocationKey = history.location.key;
          pending.destination = '/welcome';
          navigate('/welcome');
        },
      };
      const navigate = (path: string) => {
        // 不等待被取消的 lazy Promise；目标提交、替换或卸载均能结束本次切换。
        void Promise.resolve()
          .then(() => history.replace(path))
          .then(() => {
            if (
              pendingSwitchRef.current === pending &&
              history.location.pathname + history.location.search !==
                pending.destination
            )
              pending.recover();
          }, pending.recover);
      };
      pendingSwitchRef.current = pending;
      // API 已成功轮转会话：先同步卸载旧详情及其请求/缓存，再发布新身份。
      flushSync(() => setWorkspaceSuspended(true));
      flushSync(() => {
        setInitialState((state) => ({ ...state, currentUser: user }));
      });
      navigate(destination);
    });
    return committed;
  };

  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const workspaceMenus = useMemo(
    () => buildWorkspaceMenus(accessState),
    [accessState],
  );
  const supplementalMenus = useMemo(
    () => toMobileWorkspaceMenus(workspaceMenus),
    [workspaceMenus],
  );
  const workspaceSelectedKey = resolveWorkspaceMenuKey(
    location.pathname,
    location.search,
    workspaceMenus,
  );
  const menuData = useMemo(() => buildMenuData(accessState), [accessState]);
  const selectedMenuKeys =
    resolveTabKey(location.pathname) === financeReportCenter.path
      ? [financeReportCenter.path]
      : workspaceSelectedKey
        ? isMobile
          ? [workspaceSelectedKey]
          : []
        : undefined;

  // 平移 onPageChange 未登录守卫。
  useEffect(() => {
    if (!currentUser && !PUBLIC_AUTH_PATHS.has(location.pathname)) {
      history.replace(
        `${LOGIN_PATH}?redirect=${encodeURIComponent(location.pathname + location.search + location.hash)}`,
      );
    }
  }, [currentUser, location.pathname, location.search, location.hash]);

  return (
    <ProLayout
      {...layoutSettings}
      location={{ pathname: location.pathname }}
      route={menuData}
      menuDataRender={(items) =>
        isMobile ? [...items, ...supplementalMenus] : items
      }
      menuProps={selectedMenuKeys && { selectedKeys: selectedMenuKeys }}
      menu={{
        locale: false,
        collapsedWidth: layoutDimensions.collapsedSiderWidth,
      }}
      // 两种菜单模式独立挂载，切换时立即销毁旧浮层，避免退场动画叠在内联菜单上。
      menuContentRender={({ collapsed }, dom) => (
        <Fragment key={collapsed ? 'collapsed' : 'expanded'}>{dom}</Fragment>
      )}
      menuHeaderRender={() => (
        <Link
          to="/welcome"
          style={{ display: 'flex', alignItems: 'center', gap: 10 }}
        >
          {typeof layoutSettings?.logo === 'string' ? (
            <img
              src={layoutSettings.logo}
              width="auto"
              height={22}
              alt="logo"
            />
          ) : typeof layoutSettings?.logo === 'function' ? (
            layoutSettings.logo()
          ) : (
            layoutSettings?.logo
          )}
          <h1>{layoutSettings?.title}</h1>
        </Link>
      )}
      collapsedButtonRender={(collapsed, defaultDom) => (
        <div
          className="roncin-sider-bottom-trigger"
          title={collapsed ? '展开侧栏' : '收起侧栏'}
        >
          {defaultDom}
        </div>
      )}
      menuItemRender={(item, dom) =>
        item.path ? (
          <Link
            to={item.path}
            onClick={item.isMobile ? item.onClick : undefined}
            className="roncin-menu-item-link"
          >
            {item.icon ? <SiderMenuLabel item={item} /> : dom}
          </Link>
        ) : (
          dom
        )
      }
      subMenuItemRender={(item, dom) =>
        item.icon ? <SiderMenuLabel item={item} /> : dom
      }
      headerContentRender={() => (
        <div className="roncin-header-content">
          <HeaderTitle />
        </div>
      )}
      actionsRender={() => [
        showMyCommission && (
          <span key="my-commission" ref={setCommissionSlot} />
        ),
        <HeaderMenus key="header-menus" />,
        <OrganizationSwitcher
          key="organization"
          onSwitchWorkspace={switchWorkspace}
        />,
      ]}
      avatarProps={{
        src: currentUser?.avatarUrl,
        title: currentUser?.displayName ?? currentUser?.username,
        render: (_, avatarChildren) => (
          <AvatarDropdown>{avatarChildren}</AvatarDropdown>
        ),
      }}
    >
      {!workspaceSuspended && (
        <OrganizationWorkspace key={getOrganizationWorkspaceKey(currentUser)}>
          <WorkspaceRouteLeavePrompt />
          {showMyCommission && <MyCommissionHeader slot={commissionSlot} />}
          {navigationErrorKey === location.key ? (
            <RouteErrorPage />
          ) : (
            <Outlet />
          )}
        </OrganizationWorkspace>
      )}
    </ProLayout>
  );
}
