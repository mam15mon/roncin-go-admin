# 复用能力导航

> 开发新页面前先查本表：已有能力直接消费公开入口，不复制实现。
> 导航只列「场景 → 入口 → 职责 → 不可放入内容」；细节读入口文件与关联 spec。
> 新能力只有出现真实跨模块使用才提取进来；提取后必须更新本表。

## 按场景找入口

| 场景 | 入口 | 职责 | 不可放入内容 |
|------|------|------|--------------|
| 异步写确认气泡 | [`web/src/components/ui/async-popconfirm/index.ts`](../../../../web/src/components/ui/async-popconfirm/index.ts) | `AsyncPopconfirm`：沿用官方 Promise loading；回调 `false` 或 reject 保留弹层，成功关闭；调用方验证报文并负责已有错误反馈 | 领域请求、响应契约猜测、重复通知；本地同步确认仍用原生 Popconfirm |
| 全站共享布局尺寸与层级 | [`web/config/layout.ts`](../../../../web/config/layout.ts) | 组件数值、CSS变量及顶部栈/导航避让派生尺寸；main首次渲染前安装到html | 普通控件主题、表格列宽、页面专属图形尺寸与媒体查询条件 |
| 财务四报表 | `pages/finance/reports/ReportShell.tsx`、`reportModel.ts`（[契约](../../server/backend/finance-reports.md)） | 本模块只读列表官方采纳、筛选/完整导出与局部月图；双口径/账龄由专属领域适配 | 跨公司查询、当前页代总额、迟到导出下载、混币种图 |
| 七类财务行与筛选汇总投影 | [`features/finance/ledger-summary`](../../../../web/src/features/finance/ledger-summary/index.ts) | 将各实体真实金额字段与 matchedSummary 转为稳定展示桶；费用明细差额与整单有效利润区分，选择筛选身份派生 | 把流水amount当费用totalAmount、默认CNY、吞缺少正式汇总为当前页 |
| 财务列表金额与采纳快照 | [`components/ui/finance-ledger-template`](../../../../web/src/components/ui/finance-ledger-template/FinanceLedgerTemplate.tsx)（[契约](./finance-ledger-snapshots.md)） | 官方采纳后同步指标、底栏和导出；单行已选/筛选汇总，选择范围及稳定展示金额模型；`exportButton` 以审计导出替换默认当前页导出 | 直接在request写指标状态、本页代全部、把六类实体强套费用字段 |
| 页面骨架、分节表单/详情、CRUD 列表 | [`web/src/components/ui/index.ts`](../../../../web/src/components/ui/index.ts) | `PageHeaderShell`/`SectionCard`/`StickyFooterBar`、`OrderFormTemplate`、`MasterDataTemplate`、`FinanceLedgerTemplate`、`OrderListTemplate`、`SearchFilterTemplate`（grid/bar/custom 三模式列表搜索区，内置已提交条件 chips 回显与单个删除/清除全部，消费方零改动生效）等视觉与结构模板 | 领域请求、领域状态映射；模板内不发起新领域请求 |
| 进出口订单五卡片表单架构 | [`web/src/pages/orders/templates/`](../../../../web/src/pages/orders/templates/)（`components/FieldGroup.tsx`、`components/sea/SeaCollapsibleNotesField.tsx`） | 海运/空运进出口共用 new/detail 页面骨架与 `OrderFormTemplate`，kind 差异只落在 `order-kinds/registry` + `templates/{sea,air}-template.tsx` 的五卡片分节（业务与客户/订舱与运输/货物/单证/内部人员）；卡内小节竖标统一 `TemplateFieldGroup`，备注统一 `SeaCollapsibleNotesField`（全站 `CollapsibleNotesField` 接入订单报错定位链路，name 支持嵌套路径），空运复用 `Sea*` 共享件为既定先例 | 新订单 kind 另起平铺模板或第二套小节/备注组件；为对齐视觉在 kind 间复制粘贴字段定义 |
| 航空运单结构化正文（订单模块内） | `pages/orders/templates/components/air/AirWaybillFields.tsx`、`order-kinds/air-export/form-adapter.ts`（[合同](../../server/backend/air-waybill-content-and-mode.md)） | 主单、分单、只读历史分别绑定正文路径；印字/声明/费用/纯日期及空子消息序列化；`air-save-baseline.ts`只采纳确切写入版本 | 共用可变正文、虚构直单HAWB、运输/经营费用混入正文、探测新版本替换编辑基线 |
| 航空就近运输与货物工作区（订单模块内） | `order-kinds/air-export/AirTransportMaintenance.tsx`、`AirCargoWorkspace.tsx`、`AirWeightPanel.tsx` | 独立预览影响/提交、完整货量汇总及本票重量确认；`airTransportSnapshot`只刷新展示不替换草稿基线 | 共同运输成功重置整票、以未保存货量确认重量、混用ORDER/MASTER或两种来源 |
| 航空主分运单制作（订单模块内） | `pages/orders/awb/AwbEditor.tsx`、`use-awb-data.ts`、`pdf/AwbPdfPreview.tsx`（[合同](../../server/backend/air-waybill-production.md)） | 按真实MAWB/HAWB、公司及AE/AI身份维护保存快照；版本与输入保护，按需生成A4正文及续页 | 用未保存输入冒充新版本、DIRECT造HAWB、借最新基线提交旧稿、从工作区猜印发主体 |
| 海空运PDF共用工具（订单模块内） | `pages/orders/documents/pdf/font.ts`、`text.ts`、`PdfBlobView.tsx` | 同域字体、字形覆盖与字宽断行、同一Blob预览下载打印及URL回收；HBL/AWB各自保留模型和版式 | 通用制单平台、航空深引HBL业务模型、重新拼正文生成不同下载稿 |
| 空运进口与共享航空页面 | `pages/orders/order-kinds/air-import/definition.ts`、`air-master.tsx`、`order-kinds/air-export/identity.ts`（[合同](../../server/backend/air-import-contract.md)） | 组合公共航空映射，按AI路由/真实类型/当前公司查询候选及主单；进口服务保存仅在航空身份版本未变时推进整票Order+1 | 复制一套AE页面、硬编码AE权限/缓存/链接、服务保存reset主表或借后续版本 |
| 进口按票服务（订单模块内） | `pages/orders/import-handling/ImportHandlingPanel.tsx`、`model.ts`（[合同](../../server/backend/order-import-handling.md)） | 到货/换单/清关/提货/派送承接与实际完成、人员附件、原因和事件，独立服务成功基线与整票草稿保护 | 任意流程平台、共享到达自动完成、服务保存覆盖整票输入、回填迟到Order版本 |
| 表格操作列操作项 | [`web/src/components/ui/row-action/index.ts`](../../../../web/src/components/ui/row-action/index.ts) | `RowAction`：可用时为链接（`danger` 红色），提供 `disabledReason` 时置灰不可点击并悬停说明原因；撤销/删除类操作不可用时置灰不隐藏，前进类操作（确认、发放）仅在适用时显示；服务端阻断原因由各实体投影（如 `deleteBlockedReason`、`reverseBlockedReason`、`cancelBlockedReason`） | 无权限时的入口（调用方直接不渲染）；页面自写置灰样式或第二套 Tooltip 规则 |
| 备注折叠输入 | [`web/src/components/ui/collapsible-notes-field/index.ts`](../../../../web/src/components/ui/collapsible-notes-field/index.ts) | `CollapsibleNotesField`：全站可选备注/补充说明统一入口，标题行展开/收起、空值收起为虚线预览条、有内容默认展开，折叠时字段常驻表单、校验出错自动展开；`maxLength` 按字段原有约定传入，`subscribeReveal` 接入隐藏区域报错定位 | 必填正文内容、表格行内编辑；页面另写 `Input.TextArea` 备注或第二套折叠样式 |
| 表单多列栅格与跨列 | [`web/src/components/ui/form-row/FormRow.tsx`](../../../../web/src/components/ui/form-row/FormRow.tsx) | `FormRow` 2–6 列等分网格（6 列 1200px 下降为 3 列、992px 下单列）；`FormCell span={1\|2\|3\|'full'}` 让长值跨列，海运订单五卡片以 6 列为底栅格、行距 `rowGap: 4` | 页面另写 `gridTemplateColumns`、超过 3 的 span（窄屏 3 列会溢出）、为对齐硬编码像素宽度 |
| 表格窄屏展示与横向滚动 | [`web/src/components/ui/responsive-table/index.ts`](../../../../web/src/components/ui/responsive-table/index.ts) | `ResponsiveTable` / `ResponsiveProTable` / `ResponsiveEditableProTable`：实际可见列宽、统一拖拽调宽/双击展开还原、窄容器固定区、官方吸附滚动条与弹层滚动归属 | 业务请求、编辑状态、列偏好；页面复制滚动适配；以整页裁切掩盖溢出 |
| 组织切换落点 | [`web/src/router/organizationSwitchDestination.ts`](../../../../web/src/router/organizationSwitchDestination.ts)、[`web/src/router/workspaceTabs.ts`](../../../../web/src/router/workspaceTabs.ts) | 从集中路由和新 access 保留功能位置、详情回列表、共享子页签可见性；AppLayout 隔离异步工作区转换 | 复制权限码、保留旧实体查询、仅凭菜单可见性放行 |
| TagsView 草稿与未保存编辑保护 | [`web/src/components/layout/formDraft.ts`](../../../../web/src/components/layout/formDraft.ts)、[`web/src/components/layout/tabCloseGuard.ts`](../../../../web/src/components/layout/tabCloseGuard.ts)、[`web/src/components/layout/useRouteLeaveGuard.ts`](../../../../web/src/components/layout/useRouteLeaveGuard.ts)、[`web/src/components/layout/useUnsavedChangesGuard.ts`](../../../../web/src/components/layout/useUnsavedChangesGuard.ts)、[`web/src/components/ui/GuardedModalForm.tsx`](../../../../web/src/components/ui/GuardedModalForm.tsx) | 页签草稿恢复、每页签多守卫、关闭范围确认、前后台原生刷新或关窗保护；ModalForm 生命周期接入实时守卫 | 初始化误标脏、保存失败或变只读清 dirty、重复确认、全局匿名扫描、跨组织保留闭包 |
| 分节表单程序带入与可选草稿 | [`web/src/components/ui/order-template/types.ts`](../../../../web/src/components/ui/order-template/types.ts) | `applyValues` 合并用户主动带入并同步标脏，`resetTo` 建立干净基线；订单详情、新建与独立 HBL 编辑保存完整草稿和相应基线 | 恢复旧格式草稿或另造缓存；用 `setFieldsValue` 带入却遗漏保护；用 `applyValues` 初始化 |
| 业务列表页签查询恢复 | [`web/src/components/ui/list-query-state/index.tsx`](../../../../web/src/components/ui/list-query-state/index.tsx) | 工作区实例内已提交filters/labels/pagination、关闭清理及代际拒绝旧事件；布局与多个业务列表共同消费 | 请求结果、loading、选中行、未提交草稿；全局匿名Map或KeepAlive |
| 统计卡 | [`web/src/components/ui/stat-card-grid/index.ts`](../../../../web/src/components/ui/stat-card-grid/index.ts) | `StatCardGrid`：按卡片数平分铺满一行、窄屏换行且末行拉伸，`pending` 显示「-」；财务台账与主数据模板共用 | Row/Col 按 24 栅格平分统计卡；各页自写统计卡样式 |
| 悬停说明与置灰原因 | [`web/src/components/ui/hint-tip/index.ts`](../../../../web/src/components/ui/hint-tip/index.ts) | `HintTip`（ⓘ 悬停说明，`tone` 区分说明/阻断）；`ReasonButton`（`disabledReason` 时置灰且悬停说明原因，结构固定不重挂载） | 用 `Alert` 铺阻断原因或口径说明；隐藏不可用的撤销类入口 |
| 业务弹窗外壳 | [`web/src/components/ui/business-modal/index.ts`](../../../../web/src/components/ui/business-modal/index.ts) | `BusinessModal`：`MODAL_SIZE` 档位、关闭后销毁、蒙层不关闭、内容区限高滚动并预留滚动条位置、底栏「关闭」+ 业务操作；`DescriptionsDetailModal`（纯字段详情）基于它 | 业务界面使用抽屉；页面自写弹窗宽度与滚动样式 |
| 子实体列表弹窗 | [`web/src/components/ui/sub-entity-modal/index.ts`](../../../../web/src/components/ui/sub-entity-modal/index.ts) | `SubEntityModalTemplate`：父实体下子表（集装箱、货物明细）的列表弹窗，内部新增/编辑为一层 `GuardedModalForm` | 再叠第三层弹窗 |
| 表格列设置 | [`web/src/components/ui/column-settings/index.ts`](../../../../web/src/components/ui/column-settings/index.ts) | `useColumnSettings`/`ColumnSettingsEntry`：齿轮大弹窗全量铺排、编号排序及逐列左右冻结，返回 `{ columns, entry }`；专有存储复用 `applyColumnFreeze`/`orderColumnKeys`；`advanced` 经「更多设置」二级弹窗注入；缺省消费真实认证身份，偏好按用户+组织+表格标识本地持久化 | 业务请求与数据流；各页面另造第二套设置 UI；禁止新增保存确认步骤，所有视图偏好即时生效和持久化 |
| 筛选项设置 | [`web/src/components/ui/filter-settings/index.ts`](../../../../web/src/components/ui/filter-settings/index.ts) | `useFilterSettings`/`FilterSettingsEntry`/`omitHiddenFilterValues`：页面声明可选字段与默认可见集合，经 `SearchFilterTemplate` 的 `visibleNames` 生效；偏好按页面+用户+公司存本浏览器，仅存字段名，身份未就绪不读写，存储失败提示一次；移除字段清值并刷新，`useListQueryState({ sanitizeRestored })` 恢复时剔除隐藏值；当前接入费用台账、账单、发票、提成台账、收付、核销和对冲 | 公司工作区/权限范围当筛选字段；调整筛选项顺序；服务端同步偏好 |
| 业务状态标签/文案 | [`web/src/constants/statusMeta.ts`](../../../../web/src/constants/statusMeta.ts) | `orderFeeStatusMeta` 等各实体状态元数据与通用 `statusTag`/`statusText`/`makeValueEnum` | 页面自写「状态→颜色/文字」映射；不新建平行的全局状态渲染体系 |
| 账单业务进度 | [`web/src/features/finance/bill-status/index.ts`](../../../../web/src/features/finance/bill-status/index.ts) | `billBusinessStatusMeta`、`billSettlementProgressMeta`、`billInvoiceProgressMeta` 映射服务端推导的待办、结算和开票进度；`billFeeLockFactLabels` 与 `isBillFieldProtected` 表达费用锁定事实 | 将业务进度与费用占用事实（`hasActiveBill`）混同 |
| 财务进度文案映射 | [`web/src/features/finance/fee-progress/index.ts`](../../../../web/src/features/finance/fee-progress/index.ts) | `feeLedgerProgressLabels`：整张关联账单开票与核销综合进度的文字/颜色（财务费用台账与订单费用关联账单列共用） | 行配色 key、台账请求与列配置逻辑（留在各调用方）；不得另建第二套进度文案 |
| 发票多记录登记与修订 | [`web/src/features/finance/invoice-registration/index.ts`](../../../../web/src/features/finance/invoice-registration/index.ts) | `InvoiceRegistrationEditor`（独立登记与组内共用，逐账单/费用明确含税额；单账单单费用自动带入、建议税额预填可改、手改保护、差额展示与主动“按可登记余额分配”）；`InvoiceRegistrationModal`（当前公司、原票全量影响与修订对照、独立权限、输入会话及未知结果同键重试）；`InvoiceAllocationDetails`/`InvoiceRevisionHistory`（原分配及结构化前后业务历史）；`INVOICE_TYPE_OPTIONS`/`invoiceTypeLabel`/`isSpecialInvoiceType`（六类票种选项、中文名与专票判定，台账、导出、抬头维护共用） | 静默按来源税率补税或补尾差、覆盖用户手改值；将部分登记当票齐；原始 JSON、内部版本/UUID 直接展示；用当前主档覆盖原票抬头快照；各页自写票种字面量或中文名映射 |
| 账单建账工作台 | [`web/src/features/finance/bill-creation/index.ts`](../../../../web/src/features/finance/bill-creation/index.ts) | `BillCreationWorkbench` 及 Props（订单费用、财务费用、账单列表三入口共用）；账户快建只刷新当前叶子；按组复用发票登记编辑器及多笔资金/差额核销草稿，统一组合提交与逐项错误回显；未知结果冻结原请求同键确认，冻结及过期会话不回填 | 账单页私有表单弹窗（`BillEditModal` 等留页面）；串联独立财务写请求代替组合；未经真实共用不上提新组件 |
| 账单到期设置 | [`web/src/features/finance/bill-creation/index.ts`](../../../../web/src/features/finance/bill-creation/index.ts) | `BillDueSettings`、`initialBillDueSettings`、`billDueResult`、`billDuePayload` 供建账和编辑共用；保留显式零账期，按方式提交账期或纯日期，散客预警消费同一最终到期日 | 服务端只读创建日期与保护事实由各入口传入，账单页私有弹窗保留在页面 |
| 核销工作台 | [`web/src/features/finance/verification-workbench/index.ts`](../../../../web/src/features/finance/verification-workbench/index.ts) | `VerificationWorkbench`（核销管理、账单管理、收付管理三入口共用）；支持 `initialContext` 带入同公司方向/结算单位/币种与预选单据/流水，外层门控与会话隔离，补录差额收付款合并提交 | 跨公司预选或静默覆盖当前工作区；在业务列表页面内复制核销分配逻辑 |
| 审计记录展示 | [`web/src/features/audit/index.ts`](../../../../web/src/features/audit/index.ts) | 审计操作/对象/明细的展示转换（管理端审计页与业务页审计分区共用） | 在管理页与业务页各自复制转换逻辑 |
| 收付登记支付方式 | [`features/finance/cashflow-entry`](../../../../web/src/features/finance/cashflow-entry/index.ts) | 收付列表、登记表单、CSV 与核销差额登记共用支付方式候选和名称 | 资金写请求、核销金额计算或跨页深引 |
| 汇兑损益展示 | [`web/src/features/finance/exchange-gain-loss/index.ts`](../../../../web/src/features/finance/exchange-gain-loss/index.ts) | `ExchangeGainLossTag`（对冲汇差、核销已实现损益共用展示） | 损益口径与计算逻辑（留在调用方） |
| 人员候选标签 | [`features/personnel`](../../../../web/src/features/personnel/index.ts) | 全站统一仅显示姓名，缺名显示未命名人员；订单创建人姓名取订单详情投影，不依赖可编辑候选 | 拼接公司/部门/团队后缀、登录账号、跨公司成员查询 |
| 往来单位候选标签 | [`web/src/features/partners/index.ts`](../../../../web/src/features/partners/index.ts) | `PartnerSelectOptionTags`、`searchPartnerOptions` 与 `PartnerOption`（核销、收付、订单等共用） | 往来单位领域展示回流通用 `components/` |
| 往来单位下拉快捷创建 | [`features/partners`](../../../../web/src/features/partners/index.ts)（[契约](./quick-create-selects.md)） | `PartnerQuickCreateSelect`：单选/多选成功选用、身份及父会话隔离、按用途确认候选资格 | 创建多角色平台、绕过财务信用或原候选条件、覆盖父表单草稿 |
| 收付与核销结算单位候选 | [`features/finance/settlement-party-options`](../../../../web/src/features/finance/settlement-party-options/index.ts) | 原用途候选请求与稳定映射，普通搜索和新增后资格确认共用 | 权限或信用策略硬编码、直接选用未经用途验证的客商 |
| 科目与应税劳务快捷创建 | [`features/finance/fee-catalog`](../../../../web/src/features/finance/fee-catalog/index.ts)（[契约](./quick-create-selects.md)） | `FeeSettingQuickCreateModal`、`TaxableServiceQuickCreateSelect`：费用录入、补录与设置共用，百分数税率及嵌套建档 | 反向导入订单页面、把6%写成0.06、全局刷新业务草稿 |
| 结算账户快捷创建 | [`features/partners/settlement-account`](../../../../web/src/features/partners/settlement-account/index.ts) | `SettlementAccountQuickCreateModal`、`settlementAccountLabel`：建账和账单编辑共用，固定结算单位/币种/用途 | 改挂来源、受保护账单仍开放新增回填、跨会话使用旧响应 |
| 信用额度干预提示 | [`web/src/features/finance/credit-control/index.ts`](../../../../web/src/features/finance/credit-control/index.ts) | `useCreditLimitIntervention` 与 `disableCreditExceededOptions` 信用控制查询和候选禁用 | 业务查询 Hook 放全局 `hooks/` |
| 异步竞态防护 | [`web/src/hooks/`](../../../../web/src/hooks/) | `useAsyncGuard` 等命令/UI 副作用生命周期保护 | 以竞态工具替代 Query 管理服务端查询；任何业务查询 Hook（领域 Hook 进 features） |
| 订单候选取数 | [`features/orders/options`](../../../../web/src/features/orders/options/index.ts) | 字典、首批港口/机场、人员的纯请求助手；缓存归当前工作区 QueryClient，消费方按完整身份建 key | 模块 Map/Promise 缓存、额外 clear 协议、把缓存键隔离误认为命令迟到响应保护 |
| 四类订单业务导航 | [`features/orders/navigation`](../../../../web/src/features/orders/navigation/index.ts) | `ORDER_BUSINESS_ROUTES`、`orderListPath`、`orderDetailPath`统一SE/SI/AE/AI身份与列表/详情/费用路径，订单注册、工作台及通知白名单共同消费 | 未知类型默认海运出口、各页复制业务类型名称或链接表、导航能力代替真实读取权限 |
| 订单费用维护入口 | [`pages/orders/fees.tsx`](../../../../web/src/pages/orders/fees.tsx) | 订单列表“费用核算”和详情“费用录入”统一进入 `/orders/<kind>/<id>/fees`，使用现有费用读取权限 | 重新引入快速费用弹窗或另建平行的费用维护界面 |
| 订单审核与费用摘要 | [`features/orders/fee-review`](../../../../web/src/features/orders/fee-review/index.ts) | `FeeReviewStatus`、`FeeReviewSummary`、`useOrderFeeReview` 与意见计数规则；只读摘要/全部当前有效费用/历史，当前审核状态源自人工订单锁；审核弹窗逐笔展示费用、不输入意见；费用台账按 order_locked 筛选，逐费消费服务端能力 | 审核资格／建账资格在前端自行推算；引用页面私有审批弹窗；将机器人消息当审批结果 |
| 费用更正历史与审批 | [`features/orders/fee-correction`](../../../../web/src/features/orders/fee-correction/index.ts) | `FeeCorrectionSection`：订单与财务费用详情共用的申请历史、原/新费用、批准时利润及提成快照、动态财务进度、审批与撤回；审批资格消费服务端，预览绑定版本和指纹；锁后 ADD/REPLACE/VOID，源费占账先回退 | 费用录入表单留在订单页面；不在前端推算提成或金融结清，不导入页面私有表单 |
| 主数据 DTO 公共字段转换（模块内复用） | [`pages/master-data/components/masterDataMapper.ts`](../../../../web/src/pages/master-data/components/masterDataMapper.ts) | `mapPersistedMasterDataFields` 统一身份、来源、启停、排序、更新时间；通用/专用 mapper 组合入口，区分 ProtoJSON 零值和业务必填 | 将专有字段规则塞入公共表格、全局按字段名补值、因 TS `?` 猜 Proto optional |
| 币种候选 | [`features/master-data/currencies`](../../../../web/src/features/master-data/currencies/index.ts) | `currencyQueryOptions` / `currencyOptionsQueryOptions` 共享原始缓存与观察者投影；纯请求 `getCurrencies` / `getCurrencyOptions` 供原生表单，启停按 `CURRENCY_QUERY_PREFIX` 及明确的 `currencyDependent` 聚合失效 | 模块 Promise、forceRefresh、Query 外本地候选镜像，逐页维护第二层缓存 |
| 船公司候选 | [`features/master-data/shipping-lines`](../../../../web/src/features/master-data/shipping-lines/index.ts) | `searchShippingLineOptions` 服务端关键字搜索 | 循环翻页拼接全量 |
| 全站名称与拼音搜索 | [`utils/search.ts`](../../../../web/src/utils/search.ts)、[`components/ui/searchable-select`](../../../../web/src/components/ui/searchable-select/index.ts) | 本地原文/全拼/首字母、JSX候选文本与费用英文别名；远程关闭本地过滤，契约见 [拼音搜索](./pinyin-search.md) | 逐页复制文本匹配、远程结果二次过滤、循环翻页拉全量 |
| 通用候选类型 | [`types/select-option.ts`](../../../../web/src/types/select-option.ts) | `SelectOption` 基础字段，业务类型按领域组合 | 散客、信用超额等业务字段 |
| 权限判定 | [`web/src/app/access.tsx`](../../../../web/src/app/access.tsx)、[`web/src/access.ts`](../../../../web/src/access.ts) | 按钮与路由使用 `useAccess`；角色候选复用 `createPermissionCapabilityChecker` 消费 auth/me 有效能力（键名来自生成物） | 页面硬编码第二套权限规则、将全量字典当作可授予候选 |
| CSV 序列化与下载 | [`web/src/utils/csv.ts`](../../../../web/src/utils/csv.ts) | `CsvColumn`/`serializeCsv`/`downloadCsv`：BOM、CRLF、文本公式防护、数值精度与下载清理；财务字段映射留各页 `ledgerExport.ts` | 从界面 `dataIndex` 推断业务导出、循环翻页获取全量、重新计算业务金额 |
| 通行密钥认证与本人维护 | [`features/auth/passkeys`](../../../../web/src/features/auth/passkeys/index.ts) | 登录页与 OAuth 回调共用 WebAuthn 登录/可选注册，头像菜单维护本人通行密钥；原生浏览器仪式、挑战生命周期与来源能力提示 | 自行验签、存储私钥、绕过 HTTPS/RP 来源校验、导入登录页面内部实现 |
| 认证业务查询缓存 | [`web/src/components/layout/OrganizationWorkspace.tsx`](../../../../web/src/components/layout/OrganizationWorkspace.tsx) | 用户+工作台独立 QueryClient Provider，身份缺失不挂业务，卸载清理缓存与迟到反馈；组件通过 `useQueryClient` 消费 | 业务直接导入公开登录预热单例、只在普通 effect 清缓存 |
| 后端请求 | [`web/src/services/roncin/`](../../../../web/src/services/roncin/) | OpenAPI 生成客户端（禁手改） | 页面自拼后端主机地址 |

| 月度提成明细 | [features/finance/commission-monthly](../../../../web/src/features/finance/commission-monthly/index.ts) | 财务申请与员工申请/预估共用月度累计、已申请与本次金额的展示 | 页面自行重算提成、页面间深引 |

## 何时提取新能力（单一路径）

1. **先搜索**：本表 + `rg` 符号名，确认能力不存在。
2. **私有就近**：单一页面用的实现留在该页面/页面 `components/`。
3. **真实跨模块使用再提取**：出现第二个模块消费时提取到
   `web/src/features/<领域>/<能力>/`，经 `index.ts` 公开入口导出最小面。
4. **验证边界**：提取后运行 `pnpm run check:architecture`，规则见
   [directory-structure.md](./directory-structure.md) 与
   [ADR 0016](../../adr/0016-frontend-module-boundaries.md)。
