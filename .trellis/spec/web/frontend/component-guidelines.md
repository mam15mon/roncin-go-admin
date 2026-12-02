# 组件规范（纯白高密度企业级视觉）

全站统一纯白高密度视觉，公共模板由 `@/components/ui` 导出，新页面优先复用；
动手前先查[复用能力导航](./capability-navigation.md)，已有领域能力（建账工作台、
审计展示、状态映射等）直接消费 `features/` 公开入口，不复制实现。

## 表单操作成本

- 首屏围绕当前业务动作组织内容。能由已选费用、当前公司或已存业务事实唯一确定的值由系统带入，不要求操作人员再次填写；需业务判断的必填值继续明确校验。
- 普通流程只展示当下必要的输入。特殊处理、预计值和低频配置按实际场景渐进展开；不能因为数据库或接口有字段就把全部字段铺成表单，也不堆叠技术说明卡片。
- 默认值须有明确业务依据，服务端保持权威并验证范围；不使用静默纠错、假默认值或未授权的配置回退来缩短表单。
- 账单创建日期由服务端在建账时记录，建账和编辑表单只读展示。到期日展示可直接确认；需要调整时在共享表单片段切换「按账期天数」或「指定日期」。具体见[账单契约](../../server/backend/finance-bill-currency.md)。

## 页面类型 → 模板

| 页面类型 | 模板 | 要点 |
|----------|------|------|
| 整页分节表单 / 详情页 | `PageHeaderShell` + `SectionCard` + `StickyFooterBar` | 吸顶导航（返回列表、层级路径、编码 Tag、主操作组）；区块卡片带 `3px × 15px` 品牌蓝竖标（`#1677ff`）、白底细边框（`#f0f0f0`），支持 `collapsible`；底部吸底操作栏（左摘要、右取消+提交） |
| 订单多品类表单 | `OrderFormTemplate` | 配置式分节结构，不另造表单骨架 |
| 主数据 / 通用 CRUD | `MasterDataTemplate` | 顶部指标统计卡、关键字+下拉筛选、标准分页表格、快捷模态表单 |
| 表格列表页 | ProTable 高密度样式 | 搜索卡片与表格卡片细边框微圆角，操作列靠右 |

- 表格密度样式不得给内部 `.ant-table-measure-row` 测量行增加内边距或高度；
  横向滚动 `.ant-table-content` 和固定表头 `.ant-table-body` 两种结构均须保持测量行零高，
  不能隐藏或移除测量行而破坏列宽同步。嵌套表格真实表头须保留。
- 操作列宽度须容纳完整按钮、图标、间距及当前密度的单元格内边距，默认右对齐；
  不用文本省略号截断「更多」等操作入口。布局改动用真实浏览器验证三档密度与窄屏滚动。
- 客商「业务身份」弹窗仅展示单位名称、可多选的身份选项及取消/保存操作；
  勾选状态直接表达当前身份，不重复堆叠当前角色摘要、单选快捷按钮与大块规则说明。

## 侧栏展开与收起

- 侧栏、固定顶栏与 ProLayout 正文占位统一使用 `0.2s ease`，不能各用一套动画曲线。
  只为尺寸和位置声明所需过渡，避免 `transition: all` 带动无关布局属性。
- 首级菜单在两态均保留 36px 高的行和固定左侧图标槽；48px 折叠侧栏中图标中心位于
  24px。禁止通过自动外边距或切换居中方式，让图标先跳到仍在运动的侧栏中央。
- 菜单标签通过 ProLayout 的 `menuItemRender` / `subMenuItemRender` 公开插槽渲染；
  文字用透明度和裁切隐藏，保留无障碍名称，装饰图标标记 `aria-hidden`。
- 折叠悬停浮层与展开内联菜单不能共享正在退场的菜单实例；通过公开的
  `menuContentRender` 为两种模式设置独立 React key，切换时立即销毁旧菜单浮层。
  必须覆盖「当前业务子菜单已展开 → 收起 → 悬停浮层 → 再展开」场景。
- 响应式表格只将固定列释放策略、滚动容器与吸顶偏移纳入布局状态，不将每一帧的原始
  宽度写入 React state。宽度变化但策略不变时不重绘；列偏好或选择列宽变化时仍须以实际
  容器宽度重新判定，不能以跳过状态更新为由缓存过期宽度。
- 动画回归须在真实浏览器检查中间帧，同时验证连续反向切换、折叠悬停子菜单及移动端关闭。
  用例见 `web/tests/e2e/sidebar-motion.e2e.ts`，仅检查最终宽度的单测不能证明动画平滑。

## 资源列表分类页签

- 同层页签用于业务分类时，分类须互斥且覆盖该列表的记录范围，不把「全部」与其子集
  并列作为默认分类；独立属性（如启用 / 停用）保留为筛选条件。
- 多属性组合须明确归类顺序：客户先按黑名单状态分组，未拉黑客户再分正式客户和散客；
  供应商、国外代理按正常合作与黑名单分组。不要给没有相应业务属性的配置资源新增状态。
- 已由页签确定的属性不再提供重复筛选。搜索、重置、分页、返回恢复及导出使用同一份
  已提交分类条件；分类动作成功后切到目标页签，失败保留原页签，禁止仅在当前页本地过滤。
- 客商角色范围、启停与散客零值语义见[往来单位黑名单契约](../../server/backend/partner-role-blacklist.md)。

## 海空运列表主分单关系

- 列表保持一行一张订单；订单编号、主单 MBL、分单 HBL 是独立身份，不构造订单父子关系。
- 海运出口在订单编号附近展示主分单两行信息；复用 `masterBlNo` 稳定列键，已有个人列顺序、显隐与冻结偏好继续生效。
- 页面在行映射中消费 `seaDocumentSummary.houseNo` 与单证结构，通用模板只消费展示模型；禁止从旧 `shippingDocuments` 推断海运出口 HBL，禁止逐行再请求详情。
- 仅明确的 DIRECT 结构展示「直单 · 无分单」；HOUSE 缺号展示未填写，结构缺失或未知不得判成直单。
- 关联票数来自 `seaMasterBill.memberCount`，表示同一主单当前活动关联的订单数（含本票），不是 HBL 数或本页行数。零或未返回的数量不猜成一票；不以当前分页计数代替服务端投影。
- 四类订单列表启用主分单展示；海运消费 seaDocumentSummary，空运消费 airExport 的明确模式、MAWB 与 HAWB。回归覆盖同主单不同分单、DIRECT、HOUSE 缺号、未知结构、计数缺省/零/非零；禁止航空从海运结构推断。

## 订单表单可读性与标题层级

- `SectionCard` 仅标题栏使用极淡蓝底 `#f7faff`；内容区、弹窗与操作区保持白色，
  避免大面积蓝底与内部白底控件、流程节点产生割裂。
- 输入、数字、下拉与日期控件统一消费 `web/config/theme.ts` 的组件 token：白底
  `#ffffff`、中性灰边框 `#c3cbd6`、悬停边框 `#69b1ff`，聚焦保留品牌蓝；
  弹层与禁用背景保持各自语义，不逐页覆盖控件底色。文本域、树选择、级联与时间选择
  复用所属 Input / Select / DatePicker 的主题。
- 占位提示统一消费 `web/config/theme.ts` 的 `colorTextPlaceholder`（当前 `#5b6b82`），
  在控件底色上对比度至少 4.5:1；不使用全局 `::placeholder !important` 覆盖主题。
- 禁用控件文字统一消费主题 `colorTextDisabled: '#5b6b82'`，与占位提示保持同一文字色，
  不再让已填值比空值提示更浅；输入、下拉、日期、数字等控件通过禁用背景、边框及交互
  状态表达不可编辑，不在业务页面逐项覆盖文字颜色。
- 海运“业务与客户”卡先展示委托单位、委托单位代码和托运类型，再展示编号信息；
  新建与详情共用相同顺序，字段校验与人员带入保持原契约。
- 订单新建/详情页标题使用 18px；外层 `SectionCard` 保留品牌蓝竖标，内部
  `TemplateFieldGroup` 与操作备注小节使用 13px、中等字重和留白，不重复蓝竖标。
- 海运详情的提单模式使用蓝色标签展示当前值，不用禁用单选组承载只读信息；
  新建保留模式选择，详情变更继续走提单信息区原有的预览与确认流程。

## 订单详情页头操作层级

- 海运订单新建页的创建和取消操作集中在固定页头，不重复展示吸底操作栏；创建结果待确认时继续由页头提供确认入口。
- 海运与空运订单详情统一由吸顶页头保存，重置修改保留在页头「更多操作」中。详情共享的 `OrderFormTemplate` 显式传入 `submitter={false}`，整票保存入口只在页头。
- 海运进口、空运进口详情将订单状态胶囊与相应操作放入「进口服务」卡标题右侧的 `extra`。出口详情继续用独立的订单状态区。

- 订单详情的编号、状态与主要动作使用 `OrderPageHeader` 的同行布局，窄屏自然换行；
  不改变费用页、拆票工作台等页面的独立操作行。
- 常用动作按「费用录入 → 单证制作 → 附件 → 审核订单/撤销审核 → 保存 → 更多操作」排列，仅保存为蓝色主按钮。
  附件按 `attachment.read` 显示，复用列表的 `AttachmentModal`；上传和解除引用还须具备
  `attachment.register`、处于订单所属公司且业务允许写入，审核锁定后仍可查看和下载。
  切换订单或草稿工作区时重挂附件面板，避免旧订单面板或在途上传继续沿用。
  更多菜单按业务操作、查询/工具、重置分隔；类型扩展通过 `actionMenuItems` 贡献动作，
  调用方将它们交给 `businessMenuItems`，保留权限裁剪、服务端禁用原因及写入口校验。
- 撤销审核记录由 `OrderLockControl.renderActions` 提供打开回调并入详情菜单；费用审核入口
  仍可使用该组件默认完整动作。审核快照、版本校验、弹窗与请求仍归锁控件所有。
- 审核弹窗使用 `useOrderFeeReview` 读取全量当前有效费用，汇总下分应收/应付逐笔完整
  展示业务字段、税务信息和备注；不分页截取，不提供审核意见输入，亏损可直接确认。
  明细加载中、失败或费用版本与本次锁快照不一致时禁止提交，重试不得绕过版本校验。
- 未审核标签使用中性灰，已审核标签使用蓝色信息态；加载、失败和未知保留各自反馈。
  锁定时保存/导出/重置继续禁用，异常查看和记录查询按已有权限可用。
- 面向用户统一称“订单审核”，状态为“未审核 / 已审核”；`审核订单` 打开核对弹窗，
  `确认审核` 成功后自动锁定业务资料和费用，不另造锁定步骤。原解锁入口称
  “撤销审核 / 申请撤销审核 / 紧急撤销审核”，只统一展示用语，不改变后端锁状态、
  权限、版本、幂等或钉钉审批路径。撤销申请历史明确称“撤销审核记录”，不冒充完整审核历史。
- 订单列表悬停审核状态继续展示简短费用摘要；点击后的“订单审核”弹窗打开即通过
  `useOrderFeeReview(orderId)` 加载全部有效费用，复用 `OrderLockFeeDetails` 分应收/应付
  逐笔展示。必须保留加载、失败重试和空费用反馈，关闭或换单不混用旧订单明细；
  费用页不再展示「订单审核」区块或审核／锁定操作，审核入口保留在订单列表和详情。
  费用页保留页头只读锁定状态、费用写入锁校验及费用补录补审；普通费用读取分支和
  仅审核人读取补审的分支均遵循此约定。
- 费用录入页的应收／应付表保持可编辑行常开，各自标题右侧整表保存，只提交本侧
  新增及有改动的行；不再展示操作列或逐行编辑、保存、删除入口，列设置也不列出操作列。
  删除统一在表格上方勾选后确认，已保存费用复用批量删除接口及逐费删除能力，
  未保存新增行只移除本地草稿，不向服务端提交临时 ID。删除后只从本侧已采纳快照移除
  明确删除的行，不重新加载并覆盖其他费用的输入或版本基线；保存一侧时保留另一侧输入。

## 订单列表箱型箱量

- 订单编号的已审核锁标识使用单元格内的金色实心背景水印，绝对定位且不占文字宽度，
  不追加到编号末尾；水印不拦截点击，悬停保留审核锁提示，无障碍名称包含审核状态。

- 海运列表有箱计划时，行摘要转换必须等待当前组织的 `getMasterDataOptions` 在途缓存完成；
  不读取首次渲染时可能为空的箱型映射，也不靠额外刷新补救竞态。
- 箱型优先展示字典 `code`（如 `1×20GP, 1×40HQ`），无代码时展示名称；字典缺项明确
  标为“箱型缺失”并保留数量，禁止把 `containerSpecId` 或 UUID 当作显示名称。
- 空运及无箱计划的列表不为该摘要额外加载字典；箱型摘要在窄列内换行，不撑宽整列。

## 集运／跨境模式与自拼汇总退役

- 四类海空运订单不再提供集运／跨境模式输入、隐藏默认值或列表自拼汇总入口；
  公共列表模板不保留仅供自拼汇总使用的回调。普通拼箱与共享主单能力继续使用现有入口。
- 财务 `/finance/fees` 的菜单、页签及工作台提示统一为“费用明细”，标题仍来自路由配置。
- 完整接口、Schema 与生成约束见[退役契约](../../server/backend/shipment-mode-retirement.md)。

## 表单标签与控件标识

- 单字段标签的 `htmlFor` 必须指向实际可关联控件的 `id`；复合字段绑定其中的主输入框。
  自定义输入包装器必须把 Form 注入的 `id`、`aria-*` 等属性传递到实际输入节点。
- 单选组、复选组与箱量等多控件字段使用 `fieldset/legend` 命名分组；订单模板复用
  `TemplateControlGroup`，不把 `label` 指向组容器，也不只删除 `htmlFor` 留下孤立标签。
  每个实际输入须具有 `id` 或 `name`；纯展示字段可使用关联的 `output`。
- 回归检查覆盖所有 `label.control`（包括不带 `for` 的标签）及实际输入的 `id/name`，
  不能只扫描 `label[for]`，也不能因 `display:none` 排除第三方占位输入：浏览器仍会报告其缺失标识。
- ProForm 防隐式提交占位框通过 `patches/@ant-design__pro-components@3.1.14-6.patch`
  补齐内部 `name`，ESM/CommonJS 两个入口同步；保持 `type="text"` 与原有表单提交行为，
  内部名字不得进入业务载荷。升级该依赖时重新核对上游占位框与补丁适用性。

## 同语义控件与文案统一口径（2026-11-17 审查确认）

B/C 类结论已由用户逐项确认。[前端控件与排版一致性审查](../../../tasks/archive/2026-11/11-17-frontend-ui-consistency-audit/research/audit-findings.md)

- **二选一/少选项表单字段一律单选圆点**（`Radio.Group` / `ProFormRadio.Group`），包括提单模式、
  航空单证模式、托运类型、实际装箱方式、计费重量来源。按钮组（`optionType="button"`、
  `Segmented`）只用于不改数据的视图切换（如 HBL 输出版本预览）；禁止用实心按钮对充当表单字段。
  详情只读值仍按「海运订单提单模式展示」用标签呈现。
- **重量/体积单位**：界面标签统一 `KG`、`CBM`，写作「名称（KG）」「名称（CBM）」全角括号；
  只读摘要同样带括号单位，不写「毛重 KG：」。HBL/AWB 等印字正文按单证惯例，不受此约束。
- **新建默认值留空**：委托毛重/体积/件数、货值/保费、贸易条款、件数单位不预填 0、0.00、CIF、
  CTNS 等；未填与显式 0 保持可区分（对应 ProtoJSON 存在性语义）。
- **按钮文案**：刷新统一「刷新」；返回写明去处「返回订单」「返回列表」，不用「取消返回」；
  预览统一「预览 / 打印 / 下载」（半角斜杠两侧空格）。
- **订单单证页签**：海运 MBL/HBL 与空运 MAWB/HAWB 统一卡片式页签，页签带单号；
  主分单模式默认打开本票分单，直单只显示主单。
- **共享运输资料**：海运共同航程（本票可编辑）与空运共同航线（跨票须预览影响后修改）业务规则不同，
  展示形态保持各自现状，只统一维护入口的位置与叫法。
- **页面标题**：页面大标题与菜单名一致；表格卡片标题用「X列表」或明确内容名，不与页面标题重复。
- **标签冒号**：可编辑表单字段标签在上、不加冒号；「标签：值」全角冒号只用于只读 Descriptions 摘要。
- **筛选控件**：币种筛选用币种下拉而非自由文本；下拉筛选空值占位统一「全部X」（如「全部状态」）；
  关键字筛选统一叫「综合搜索」，检索范围写在占位中。
- **数值与时间**：数量/重量/体积统一 `trimDecimal`；周期类日期（如汇率生效周）只显示日期。
- **列表骨架**：表格工具入口（列设置、刷新等）与页面操作同处一行，表格不再单起只放图标的工具栏行，
  不同时提供「刷新」按钮与刷新图标；序号列固定为首列；列表默认每页 20 条；窄屏只固定最必要的右侧列（异常、操作）。
- **筛选区**：`SearchFilterTemplate` 默认每项 6/24 栅格，避免占位与日期区间截断；列设置入口始终与查询/重置同组靠右。
- **页头**：列表与设置中心页面标题为纯文字、不显示面包屑，蓝色竖标只用于分节卡片；`PageHeaderShell`
  的主要操作放 `extra`（页头右侧），不放另起一行的 `actions`；主操作放表格卡右上，不放筛选卡。
- **指标颜色**：绿色只表示利润或正向结果，待处理金额用橙色，中性金额用蓝色，异常/逾期大于 0 用红色。

## 弹窗统一（业务界面不使用抽屉，2026-11-20）

- 业务界面的详情、列表下钻、历史记录、工作台与表单一律用弹窗：只读或列表类用
  `BusinessModal`（`@/components/ui`），纯字段详情用 `DescriptionsDetailModal`，挂在
  父实体下的子表用 `SubEntityModalTemplate`，表单继续用 `GuardedModalForm` / `ModalForm`。
  `pnpm run check:architecture` 的「业务界面使用抽屉」规则拦截 antd `Drawer`、
  ProComponents `DrawerForm` 与 `antd/es|lib/drawer` 深路径导入，无豁免。手机端导航
  菜单由 ProLayout 内置，不在此列。
- 宽度只用 `MODAL_SIZE` 档位：SM 520 确认/驳回、MD 680 普通表单/简短历史、LG 960
  纯字段详情、XL 1200 以表格或多列明细为主的详情与工作台（960 会截断明细表）、
  FULL 90vw 文档预览。页面不写数值宽度。
- `BusinessModal` 统一关闭后销毁、蒙层点击不关闭、内容区限高 70vh 内部滚动并预留滚动条
  位置；底栏固定「关闭」在左，业务主操作排在其右（原抽屉页头操作移到底栏）；内容自带
  提交区或文档预览用 `hideFooter` / `fullHeight`。
- 弹窗内可再开一层弹窗（如提成详情中的新增调整），不再往下叠。
- 测试环境不派发动画结束事件：`renderWithApp` 关闭 antd 动效（`motion: false`），弹窗即时
  打开、关闭与卸载；未使用该包装的弹窗用例断言「在文档中」，不断言可见性。

## 统计卡（全站统一，2026-11-20）

- 页面顶部统计/指标卡一律用 `StatCardGrid`（`@/components/ui`）：卡片按数量平分并铺满一行，
  不用 Row/Col 的 24 栅格（5 张时 `floor(24/5)` 会在行尾留空）；窄屏按单卡最小 180px 换行，
  末行卡片拉伸铺满。样式统一为财务台账样式（小号 Card、antd Statistic 默认字号、8px 圆角）。
- `FinanceLedgerTemplate` 的 `metricCards` 与 `MasterDataTemplate` 的统计区都经由它渲染；
  数据未取得时传 `pending` 显示「-」，不伪造零值。

## 阻断原因与说明的收纳（不铺提示条，2026-11-20）

- 「不能… / 请先… / 只读 / 无权限 / 未开放」这类**阻断原因**：对应操作照常显示并置灰，原因放在
  悬停说明里——按钮用 `ReasonButton`（`disabledReason`），表格行内操作用 `RowAction`
  （`disabledReason`），确认框（`AsyncPopconfirm` / Popconfirm）同时 `disabled`。没有单一按钮可挂时
  （如整张表单受保护、整页只读），在弹窗或分节标题旁放 `HintTip tone="warning"`。
- 口径、规则、使用说明等**说明性文字**：放在标题、表头工具栏或字段旁的 `HintTip`（ⓘ 悬停）；
  `SettingTableTemplate` 用 `hint`，`MasterDataTemplate` 的 `notice` 以表头 ⓘ 呈现。
- 仍用 `Alert` 的只有：加载/提交失败、外部变动「已经发生变动，请重新刷新」（需持续提示并带刷新）、
  需要立即注意的业务风险（亏损、超期、信用、汇率/字段已变化、结果待确认、未保存修改、执行后果确认）、
  成功反馈、带数据的结果摘要，以及整页/整窗不可用且无其他内容可显示的空状态。
- `HintTip` 图标的可访问名称默认取 `title`，无标题时为「说明」，可用 `label` 指定；放进弹窗标题会
  进入对话框可访问名称，测试按标题前缀匹配弹窗。测试中先悬停图标或置灰按钮外层再断言说明文字。

## 公共键盘交互

- `HeaderDropdown` 的 `keyboardAccessible` 为显式 opt-in；企业资源、设置中心和组织切换启用，
  其它调用方默认行为不变。复用 Antd Dropdown/Menu 与原生 button，hover/click 都可打开；
  Enter/Space 使用原生 click，ArrowDown 在触发层打开，键盘打开自动聚焦菜单。
  触发器具有 aria-haspopup/aria-expanded；Escape 关闭并返回触发器焦点，不另建菜单键盘体系。
- `SectionCard` 仅 `collapsible` 标题使用原生 type=button；`aria-expanded` 与真实 collapsed
  同步，`aria-controls` 关联 useId 生成的唯一内容 ID。受控与非受控均保留原回调契约，
  折叠内容 hidden 保挂载；非折叠标题不加入焦点，extra 仍独立，点击不得触发折叠。
- 页签、关闭按钮、折叠标题使用品牌 focus-visible 反馈，不改变控件尺寸；鼠标点击不持久
  显示键盘焦点装饰。页签关闭按钮 Enter/Space 停止冒泡，避免同时激活父 tab；关闭仍走
  未保存确认与已确认查询清理。
- 必须验证三个菜单的 Enter/Space/ArrowDown、Escape 返回焦点与原 hover/权限过滤；
  可折叠标题两种状态模式、独立 extra、唯一关联 ID；页签/关闭键盘焦点与点击路径。

## 页面容器与宽度规范 (Container & Width Standards)

- 全站页面统一以 `<PageContainer>` 作为顶级骨架，全局布局遵循 `web/config/defaultSettings.ts` 中的 `contentWidth: 'Fluid'` 流式全屏自适应，底色统一使用 `#f5f7fa`。
- **严禁在任何页面、工作台或模板中私自硬编码 `maxWidth: 1440` 或自定义水平居中外层容器**。
- 吸顶页头（`PageHeaderShell`）、业务分节卡片（`SectionCard`）、数据表格与吸底操作栏（`StickyFooterBar`）在任何屏幕分辨率下必须 100% 满屏平铺与贴边对齐，仅保留全局统一的 12px 内容区内边距。

## 窄屏导航与海空运表单

- `components/layout/workspaceMenus.tsx` 的 `buildWorkspaceMenus(access)` 为企业资源/设置项
  唯一权限过滤构造；HeaderMenus 与移动 Drawer 共用，`toMobileWorkspaceMenus` 仅映射为
  ProLayout 菜单并排除空组。不得为移动展示取消业务详情 `hideInMenu`。
- AppLayout 依据 Grid 的 md 断点，仅移动时用官方 `menuDataRender` 追加菜单；顶栏快捷菜单
  仅 `<768px` 隐藏，768px 保留桌面入口。带 query 的设置页签按实际目标匹配 selectedKey，
  菜单 Link 仅在 `item.isMobile` 为 true 时传递 `item.onClick`，保留移动端点击后关
  Drawer 的默认动作；桌面端点击菜单保持原折叠状态。ProLayout 注入的回调会直接
  执行 `onCollapse(true)`，不能无条件绑定。回归须同时覆盖桌面/移动业务菜单跳转
  与收起回调，以及移动端带 query 的补充菜单关闭抽屉。
- `OrderFormTemplate` 的右侧浮动表单导航默认收起，正文不为展开面板或收起浮标预留右侧宽度。只读详情仍可展开导航并跳转分节。
- 海运单证标题/长标签与箱计划使用具名 class，在 `<768px` 支持 wrap/min-width:0；
  通知人 Segmented 使用组件公开 semantic classNames 限定本组件 label/item 换行和收缩，
  不全局改 Antd 内部类，不用整页 overflow-x:hidden 裁切。FormRow 已具备窄屏单列，不因
  子项 intrinsic 宽度错误重复改模板网格；先测出真正溢出元素，再最薄修复。
- 验证 375/390/767/768/769px 与1440px、公司及系统工作区、权限过滤和 query 高亮/关抽屉；
  海空运新建/详情、海运空及有值箱计划、DIRECT/HOUSE 与只读状态均测稳定 scrollWidth，并核对桌面四列底栅格、窄屏单列及浮动导航的展开与跳转。
  宽表的横向滚动继续归属自身容器，不能以隐藏宽表换取整页宽度通过。

## Ant Design Pro / ProComponents 状态与请求核心范式

- **表格数据流一律走官方 `request` 协议**：严禁在外层自建 `data/loading/query` 状态去架空 ProTable；服务端分页列表与搜索一律优先通过 ProTable 的 `request={(params) => Promise<{ data, success, total }>}` 消费接口，由组件内建引擎自动调度分页与防竞态。
- **刷新与重置一律走官方 `actionRef`**：新增、编辑、删除或启停操作成功后，统一通过 `actionRef.current?.reload()` 触发列表刷新，严禁层层透传手写的 `reload/fetchList` 触发式回调。
- **模态表单生命周期一律走 `ModalForm.onFinish`**：异步提交必须返回 Promise，由 ProComponents 自动接管提交中 loading 态与成功关闭，严禁在外部手工维护 `confirmLoading` 镜像状态。
- **编辑弹窗的未保存保护**：当前可编辑模态表单统一使用 `@/components/ui` 的 `GuardedModalForm`，保留官方 Promise、`formRef` 和受控/trigger 打开方式；仅用户 `onValuesChange` 标脏，明确 `onFinish === true`、关闭或更换编辑对象才清理。角色权限、图片、关联条目等 Form 外的待提交状态用 `useUnsavedChangesGuard` 显式接入真实编辑事件；搜索、展开、初始化和候选自动回填不标脏。保存失败仍保留输入和脏状态，不用外部 loading 镜像替代官方生命周期。
- **自定义 Hook 依赖防护**：在封装涉及异步请求的 Hook 时，纯动作型回调（如 api 函数、数据转换 map 函数）必须使用 `useRef` 保障引用稳定性，严禁将未 memoize 的内联函数作为 `useCallback` 依赖引发渲染死循环（`Maximum update depth exceeded`）。

## 金额与数量显示规范 (Amount Display Standards)

### Convention: 金额展示统一 `formatAmount`，比率/数量统一 `trimDecimal`

**What**：后端 decimal 字符串固定 8 位小数（如 `15362.50000000`），展示层一律经
`web/src/utils/format.ts` 格式化，禁止原串渲染：

- **金额类**（费用金额、折本币、已核销/未核销、汇兑损益、提成、税额、信用额度、
  余额等）：`formatAmount`（千分位 + 固定两位小数）。
- **比率与数量类**（汇率、提成比例 %、数量、单价）：`trimDecimal`（去尾零、
  变长小数）；`6.7183` 强制两位会失真。
- **CSV/Excel 导出金额单元格**：两位小数但**不带千分位**（`Number(v).toFixed(2)`，
  参考 `commissionExport.ts` 的 `csvAmount`），避免逗号被表格软件按文本解析。
- **表单输入框与提交载荷**保持原始字符串；展示格式化只作用于渲染层，预览文案
  （如「数量 × 单价 = 金额」）中金额同样走 `formatAmount`。
- **空值口径**：`formatAmount(null/undefined)` → `-`；汇总统计需要显式零时用
  `formatAmount(value ?? '0')` → `0.00`。同一实体在列表、详情、导出入口口径一致。
- 提成模块 `decimalText` 已委托 `formatAmount`（2026-09 全站统一），仅是展示别名，
  不得再用于汇率、比例等非金额字段。

**Why**：金额直接渲染后端串会出现 `15362.50000000` 式尾零；各页自写 `toFixed(8)`、
正则去尾零或 `decimalText` 会产生 `15362.5` 与 `15,362.50` 并存的口径漂移。

**Wrong vs Correct**：

```tsx
// 错误：后端 decimal 原串直接渲染（8 位尾零），或手写 toFixed/正则冒充格式化
{row.totalAmount} {row.currency}
`${selectedCashAmount.toFixed(8)} ${scope.currency}`
`${trimDecimal(record.totalAmount)} ${record.currency}`

// 正确：金额走 formatAmount，比率/数量走 trimDecimal
{formatAmount(row.totalAmount)} {row.currency}
`${formatAmount(selectedCashAmount.toFixed(2))} ${scope.currency}`
{trimDecimal(row.exchangeRate)}
```

**Related**：`web/src/utils/format.ts`（唯一真相源）；AGENTS.md「金额显示规范」；
导出金额参考 `src/pages/finance/commissions/commissionExport.ts`。

## 表格窄屏与横向滚动（全站统一）

- **公共入口**：产品表格统一从 `@/components/ui` 使用 `ResponsiveTable`、
  `ResponsiveProTable`、`ResponsiveEditableProTable`；公共模板内部从
  `../responsive-table` 导入，避免经聚合入口形成循环。三个组件保持官方泛型、
  Table ref/静态组件以及业务 props，不托管 `request`、`actionRef`、持久化列偏好或编辑状态；
  统一拖拽列宽由该层保存会话内状态，详见[列设置契约](./column-settings.md)。
- **宽度规则**：先由业务与列设置输出实际显示列，再计算横向宽度。隐藏列不计入，
  分组列递归求和；数字或像素宽度直接使用，未指定宽度的列按 160px 预留阅读空间，
  选择/展开列另计。百分比等非像素列使用官方 `max-content`。已有显式 `scroll.x`
  可覆盖默认值，但不得把陈旧的整表宽度常量留给可隐藏列的列表；`scroll.y` 保留。
  少列表格通过官方 `min-width: 100%` 铺满容器，长描述仍可按原有渲染换行。
- **固定区规则**：以表格容器实际宽度判定，不能只看窗口宽度。尚未测量、容器小于
  640px、固定区占用超过 60%，或固定区外不足 240px 时解除固定；普通列、分组、
  选择/展开均参与，原始列配置与用户偏好不修改。正常列不因窄屏自动隐藏；业务、权限
  和用户主动隐藏继续生效。
- **滚动归属**：默认复用官方 `scroll`/`sticky`，最近存在纵向溢出的 `auto/scroll`
  祖先管理弹层滚动，普通页面使用窗口。业务页头/参数页签的吸顶高度参与表头避让；
  显式 `sticky: false` 或官方 sticky 参数仍可覆盖。祖先尺寸或滚动状态变化需重新测量。
  禁止给 `.ant-table` 错层增加横向滚动，或在外层裁掉官方吸附滚动条。
- **工具栏**：窄屏按钮和筛选工具组允许换行，并限制到容器宽度；禁止用裁切整页的方式
  掩盖超宽按钮组。表格内容的横向滚动不应带动整页。

```tsx
import { ResponsiveProTable as ProTable } from '@/components/ui';

// 先应用已有列设置；仅显式保留业务需要的纵向高度。
<ProTable columns={columnSettings.columns} scroll={{ y: 400 }} request={request} />;
```

验证至少覆盖窄容器与宽容器、首尾横向访问、选择/固定列、列隐藏后的总宽度、小表自然
铺满、长表中段吸底条及弹窗/抽屉/嵌套/编辑。保留业务定向回归，几何验收使用真实浏览器；
jsdom 和 CSS 字符串断言不能证明列可达或滚动条可操作。

## 表格列设置（全站统一）

具体类型、逐列冻结、身份隔离、错误矩阵与验证见 [列设置契约](./column-settings.md)。

- 所有表格经 `useColumnSettings`/`ColumnSettingsEntry` 接入唯一齿轮入口，原生
  `options.setting` 关闭；大弹窗全量多列铺排并编号，显隐、排序、多列冻结与恢复默认即时生效、自动持久化。
- 订单审核确认弹窗与订单锁定弹窗中的只读费用核对表为明确例外：固定展示完整列，不提供列设置入口，
  不读取持久化列偏好；完整费用通过表格自身横向滚动查看。
- 冻结按字段 key 保存，普通列可自选左右多列，面板编号与最终区域顺序一致；
  结构列保留锚点，操作列保持必显并提供右冻结选择。缺省偏好消费真实用户/组织。
- 订单费用专有存储复用公共冻结能力，应收/应付共享；Responsive窄屏临时解冻不回写
  偏好，Pro/Editable适配官方列状态与逻辑固定位置，保留业务请求和编辑状态。
- `advanced` 承载财务宽表高级内容，经「更多设置」二级弹窗打开，由内容自行维护状态。

## 侧边栏

- 折叠收起宽度基准 48px，菜单项固定 36px 居中圆角卡片；折叠时彻底隐藏文本与
  展开箭头，图标正中居中。
- 含子级的菜单项折叠态 Hover 弹出纯白圆角子菜单浮层（`.ant-menu-submenu-popup`）。

## 固定顶部栏与侧栏宽度

- `web/src/global.less` 中仅 `.ant-pro-layout-header` 外层负责侧栏偏移与扣减宽度：展开 208px、折叠 48px。外层 `padding: 0`、不透明白底，滚动后仍完整覆盖正文；内部 `.ant-pro-global-header` 始终 `width: 100%`、`margin-inline: 0`，水平留白由内部 padding 提供。
- 折叠规则按实际 ProLayout 根下的 `.ant-pro-sider.ant-layout-sider-collapsed` 匹配，避免依赖失效的兄弟结构或历史类名；桌面折叠规则 `min-width: 768px`，移动外层覆盖规则 `max-width: 767px`，与 ProLayout 移动判定一致；折叠选择器不得压过移动规则。
- `AppLayout` 的 `menu.collapsedWidth` 读取 `layoutDimensions.collapsedSiderWidth` 同步设置组件的折叠占位。只修改侧栏 CSS 会保留组件默认 64px 占位，使页签和正文与 48px 顶部栏错位。
- 布局缺口验证使用真实浏览器：展开、折叠及滚动前后比较外层/内层尺寸，header 高 48px，页签栏紧接其下；检查左右边缘命中顶部栏或页签而非正文，并覆盖移动端与响应式边界。jsdom/happy-dom 和 CSS 字符串断言不能证明覆盖范围。

## 全站共享布局尺寸

- **唯一入口**：`web/config/layout.ts` 的 `layoutDimensions` 管理侧栏宽、header/页签高、内容留白、公共页面区块外间距、表单导航几何参数和吸底栏尺寸；`layoutLayers` 分别管理公共布局层级。组件的数值配置直接读取它们，禁止在 `defaultSettings`、`AppLayout` 或公共模板另写第二份默认值。
- **CSS桥接**：`layoutCssVariables` 将尺寸/偏移导出为 `--roncin-<kebab-case-key>: <number>px`，层级为 `--roncin-layer-<key>: <number>`；`main.tsx` 在 React 首次渲染前安装到 `document.documentElement`，body portal 与页面继承同一份变量。样式用 `var(...)`，不在CSS重复默认值或加另一套fallback。
- **派生关系**：`layoutOffsets.topStackHeight = headerHeight + tagsHeight`；页头与参数页业务Tabs的 `top` 用 `calc(var(--roncin-header-height) + var(--roncin-tags-height))`。客商正文展开导航时使用 `formNavigatorContentReserve = formNavigatorWidth + formNavigatorContentGap`，收起时使用 `formNavigatorCollapsedWidth + formNavigatorContentGap`。订单浮动导航在两种状态下均不占正文宽度。侧栏菜单底部留白等于触发区高度加独立间隙。
- **语义边界**：同值不是同义。内容横向留白、区块外间距、滚动落点间隙、footer内边距分别配置；普通字体、列宽、Card内部间距和控件容量由既有 `theme.ts` / dialog-sizes 或所属组件管理。没有证据的页面局部视口高度不拆成顶部栈加补数。
- **滚动定位**：需要数值运算时使用TS配置；经验默认 `formScrollOffset`、`formNavigatorTopOffset`、`tableErrorOffset` 独立管理，保留调用方完整offset覆盖。`measureStickyTopOffset`继续优先实测页头底边，再加 `formScrollGap`，不得把动态页头高度改成固定猜测值；悬浮大纲在滚动、窗口缩放及页头尺寸变化时同步测量，避免盖住页头操作。默认参数显式标注 `number`，避免 `as const` 配置把入参收窄为数值字面量。
- **响应式与验证**：CSS变量不能作为媒体查询条件，当前ProLayout移动断点仍固定 `<768px`；不要为参数去重添加编译机制。尺寸改动先跑受影响行为测试，然后用真实浏览器验证默认与一组替代配置的组件占位、CSS解析、吸顶偏移、导航避让及滚动落点；验证后恢复默认配置，禁止提交替代尺寸或临时产物。

```tsx
// 组件数值与样式从同一配置派生。
menu={{ collapsedWidth: layoutDimensions.collapsedSiderWidth }}
style={{ top: 'calc(var(--roncin-header-height) + var(--roncin-tags-height))' }}
```

## 权限相关组件

- 按钮级权限复用路由级 `access` 的同一判断结果（如
  `access.canExportFinanceCommissions`），不在页面里硬编码第二套规则。

- 角色「数据访问范围」配置已退役，新增/编辑不提供范围控件或隐藏默认载荷，列表不显示范围列/筛选；工作台仅展示角色名称。有效权限范围由服务端工作台推导，前端继续消费 permissionCapabilities。

### 权限分类与查找

- 角色配置与权限字典统一消费 `/admin/permissions` 的 `group` 路径，以 `·`
  分隔模块、业务线和功能；分类选项从完整响应生成，不从当前筛选结果生成，
  不在前端维护另一份权限归属表。新增权限只需更新后端清单并按正式流程同步。
- 权限字典可组合模块与关键词筛选；关键词覆盖名称、权限码、完整分组及说明。
  角色配置在全局浏览与搜索结果中显示完整归属，例如「费用管理 → 账单」，
  防止同名资源混淆。标题和提示使用业务中文。
- 搜索、清除与切换模块只改变可见结果，不改变已选权限。单项和批量勾选继续
  通过后端 `requires` 驱动依赖补齐/级联取消，禁止用展示分类推导授权。
- 回归验证必须覆盖模块与关键词组合、无结果与清除恢复、接口新增分类自然出现，
  以及角色筛选前后的选择保留和依赖联动。

## 多页签导航（TagsView 页面复用）

- 海运出口列表、新建、各订单详情及费用录入、拆票、HBL 等页面按各自路径建立稳定页签；其他已配置归组的菜单内部页面继续共用菜单页签。
- 页签记录最后访问的完整地址（`path`，包含 `pathname`、`search`、`hash`）；切换离开再切回时无缝恢复最后停留的内部页面与筛选状态。
- 页签标题随当前子页面动态呈现：列表与新建直接使用路由标题；订单详情、费用录入与拆票在
  `routeUtils` 中统一使用中性占位标题（`订单详情` / `订单费用录入` / `订单拆票`），由页面在
  数据加载成功后经 `roncin:update-tab-title` 事件回填带单号的真实标题；标题变更不影响页签稳定 key。
- 通用 layout 不维护订单类型字典：未注册订单类型（如 `/orders/sea-import`）的页签标题回落
  中性「订单管理」，不得显示未开放业务名。
- 需要共用页签的内部整页子路由在 `src/components/layout/routeUtils.ts` 的 `TAB_KEY_RULES` 与测试矩阵中集中登记；独立页签使用各自路径。

### 复用页面的业务数据隔离

- TagsView 菜单内部从实体 A 导航到实体 B 时，React 可能复用同一个页面组件实例；所有与实体相关的页面状态（选择项、汇总、弹窗、编辑对象、工作台上下文）必须绑定当前业务 ID。渲染和提交前均校验状态所属 ID，不能只依赖 `useEffect` 在切换后清空。
- 异步请求同时记录“请求所属业务 ID”和单调递增请求序号；仅当业务 ID 仍等于当前路由且序号仍为最新时，才允许写入状态。该规则同时适用于成功、失败、卸载、延迟回填和手工刷新路径。
- 含内部预览、选择或提交状态的工作台，在业务 ID 变化时使用稳定的业务 ID 作为 React `key` 重新挂载；提交载荷中的实体 ID/子项 ID 必须来自同一个已校验上下文。
- ProTable 等自行保存数据源的组件除拦截迟到响应外，还应在业务 ID 变化时重新挂载或立即提供空数据，禁止 B 加载期间暂时显示 A 的旧行。
- 回归测试必须在**同一个组件实例**内把路由参数从 A 改为 B，并至少覆盖：切换后立即隐藏 A、B 先返回/A 后返回、A 迟到失败、B 失败、组件卸载和已打开提交工作台。通过重新挂载页面得到的测试不能证明页面复用安全。

```tsx
// 错误：迟到的 A 响应可以覆盖当前 B。
const result = await loadEntity(id);
setEntity(result);

// 正确：响应的业务 ID 和请求序号都必须仍然属于当前页面。
const requestedId = id;
const requestSequence = ++requestSequenceRef.current;
const result = await loadEntity(requestedId);
if (
  requestedId === activeIdRef.current &&
  requestSequence === requestSequenceRef.current
) {
  setEntity({ id: requestedId, value: result });
}
```

## 页头与面包屑规范 (PageHeaderShell / OrderPageHeader)

- **面包屑契约**：`breadcrumbs` 仅传**上级路径**，所有节点必须对应真实存在的实体页面（禁止加入无实体页面的折叠菜单或纯重定向路由，如“订单管理”）；分隔符全站统一使用 `/`；支持真实链接语义（优先基于 react-router `Link` 的 `href`），支持快捷点击与右键新标签打开；当前页面名称**仅由 `title` 渲染**，不在 `breadcrumbs` 末尾重复输出且不可点击。
- **层级命名统一**：
  - 列表页：不显示路由级面包屑及顶部业务状态快捷切签，仅通过页面标题和当前菜单表达所在位置；状态筛选统一放在筛选表单中；
  - 新建页：`海运出口`，标题为 `新建订单`，主要返回按钮为 `返回列表`；
  - 详情页：`海运出口`，标题为 `[订单号]`（未加载时为 `[ID]`），主要返回按钮为 `返回列表`；
  - 费用页：`海运出口 / [订单号]`，标题为 `费用录入`，主要返回按钮为 `返回订单详情`；
  - 拆票页：`海运出口 / [订单号]`，标题为 `拆票`，主要返回按钮为 `返回订单详情`。
- **业务菜单名统一**：菜单名统一使用“海运出口”（或注册定义的 `navigationTitle`，由页面显式传入 `OrderPageHeader`），禁止在面包屑中混用“海运出口订单”或“海运出口订单列表”，页头组件不得再查任何类型字典。
- **单一边界与异常兜底**：
  - 详情与费用页面的加载中与 404/未找到档案状态必须保留公共页头与返回路径；
  - 无效业务类型（如未知 kind）明确展示 404 错误状态，禁止静默回退为海运出口；
  - 订单编号与操作按钮在各工作台间保持一致定位，避免在同一页面内提供多个重复的返回入口。

## 订单类型三类真相边界（order-kinds 注册表）

订单类型相关代码必须区分三类所有权，不得互相越权：

| 真相 | 唯一所有者 | 边界 |
|------|-----------|------|
| 订单类型元数据与表单/详情适配入口 | `pages/orders/order-kinds/` 注册表（`ORDER_KIND_REGISTRY` + `getOrderKindDefinition`） | kind、业务枚举、贸易方向、运输方式、标题、Sections、默认值、创建/更新转换、详情扩展组件 |
| 订单操作能力（谁能做什么） | 后端权限 Manifest + `access.canOrder` + `order.allowedActions` | 前端不得在注册表或组件内维护第二套 capability 集合；类型扩展组件的存在只表达 UI 实现位置 |
| 表单生命周期（草稿、dirty、恢复、resetTo） | `OrderFormTemplate` | 页面与类型扩展不得读写草稿键或 dirty；外部重置只经 `actionsRef.resetTo` |

注册契约：

- 注册项以 `satisfies Record<OrderKind, OrderKindDefinition>` 穷尽约束。当前已注册 `sea-export`、`sea-import`、`air-export` 和 `air-import`，陆运（LAND）和铁路（RAIL）未上线。
- `getOrderKindDefinition(kindOrPath?)` 接受直接 kind 或 `/orders/<kind>` 路径；空值、未知、未注册类型一律返回 `undefined`，页面据此展示 404，禁止默认 Sea/Air 兜底，未知类型不得进入数据 Hook 或发起请求。API 只返回业务枚举时使用 `getOrderKindDefinitionByBusinessType` 反查已注册定义（如财务费用详情的订单链接），不得在各页维护数字枚举到路由的第二套映射。
- 页面（列表/新建/详情/费用）与列表查询、资源 Hook 只消费注册定义；`common.ts` 只保留跨类型共享的选项、搜索与主数据工具，不再维护类型字典。
- 运输方式（`OrderTransportMode`）相关的地点主数据、站点装载与候选项选择必须穷尽分发（如 `searchOrderLocations`、`fetchOrderMasterData`、`resolveOrderLocationOptions`）；land/rail 显式抛「尚未开放」，不得静默落入机场/空运分支。
- 通用 layout（`routeUtils`）不得维护订单 kind 字典：订单动态路由页签用中性占位标题，真实标题由订单页加载后经 `roncin:update-tab-title` 回填。
- 公共 `OrderListTemplate` 不反向依赖页面注册表：删除其本地 kind 联合与 kindMap，业务类型列只消费页面查询已映射好的 `businessType` 文案。

有状态类型详情扩展（`OrderKindDefinition.DetailFeatures`）：

- 扩展是正常 React 组件（如 `SeaExportDetailFeatures`），合法持有 Hook、请求序号与本地状态；禁止从注册字典动态调用 Hook，也禁止把全部 setter 塞进巨型 context。
- 页面以 `key={orderFormIdentity}` 重挂载扩展；扩展内请求必须同时校验请求序号、目标身份与实例存活，旧实例的同步续体不得对旧订单再发起请求。
- 扩展经 render-prop 贡献 `actionMenuItems`（类型专属业务操作，统一收进「更多操作」）、`moreMenuItems`（置于通用菜单项之前）、`appendSections`（置于审计时间线之前）、`overlays` 与 `refreshTypeState`。
- `OrderDetailFeaturesContext` 只提供业务输入与命令（订单身份、写入口校验、`refreshOrderAndLock`、绑定业务类型的 `canOrder`、搜索函数与候选项）；不暴露草稿键、dirty setter、显式刷新令牌或模板 actions ref。
- 扩展的普通刷新走 `refreshOrderAndLock`（不清草稿、不 `resetTo`）；显式刷新令牌完全由通用详情页持有（见 state-management.md）。
- 通用详情组件（`detail.tsx`、`OrderDetailHeader`）不得直接 import Sea 覆盖层或品类服务；类型专属菜单经 `businessMenuItems` 插槽注入，通用 Header 不认识具体业务动作。

## 往来单位选择器与快捷建档（散客契约）

后端契约与完整口径见 `../../server/backend/partner-casual-contract.md`，此处只约束前端交互：

- **快捷建档角色由上下文决定，单选**：订单侧（`PartnerQuickAddSelect`）按触发字段静默写入单一角色；费用侧（`QuickAddPartnerModal`）客商类型为单选，经 `defaultRole` prop 由调用方按当前费用方向预选（应收→客户、应付→供应商、方向未选默认客户）。多角色勾选属主档维护，快捷弹窗不得提供。
- **快捷新增弹窗默认勾选「单次合作」**，可取消；提交透传 `isCasual`。
- **选择器元数据经契约字段渲染，不污染 label**：候选项携带 `isCasual` 时经 `optionRender` 动态渲染 `<Tag>散客</Tag>`；`label` 只拼 `legalName (code)`，禁止拼入散客等业务标注文本（防止单证 / 合同字符串污染，选中值不得出现多余前缀）。
- **散客交互的软硬边界**：向散客供应商出款时对方账户动态标星必填（服务端刚性）；散客应收账单按账期推导或指定的到期日晚于账单日期时，显示黄色现结预警并允许提交。

## antd6 API 契约（禁用弃用用法，2026-09 清理后口径）

2026-09 清理时源码侧弃用用法已清零。后续按改动范围使用本地
`pnpm --dir web exec antd lint <修改文件> --only deprecated` 核查，不将历史清理结果
当作每次变更后自动成立的验收结论；新代码禁止再次引入以下旧写法：

- Alert `message` → `title`；Space `direction` → `orientation`；Spin `tip` → `description`。
- Drawer `width` → `size`（支持 `number | string`）；Drawer/Modal `destroyOnClose` →
  `destroyOnHidden`（ProForm `modalProps` 透传同样适用）；Modal `maskClosable` →
  `mask={{ closable }}`。
- Select 顶层 `filterOption` / `onSearch` / `optionFilterProp` 必须并入
  `showSearch={{ ... }}` 对象（传对象即开启搜索，布尔 `showSearch` 一并吸收）；
  `onDropdownVisibleChange` → `onOpenChange`；`filterOption={false}` 表服务端
  过滤，语义保持。
- Timeline items 元素 `children` → `content`。
- Input/InputNumber `addonAfter` → `Space.Compact`（+ `Space.Addon`）；ProForm
  字段改用字段级 `addonAfter`（pro 自渲染，不透传 InputNumber）。
- `List` 已整体弃用（下个大版本移除）：一律用 `Listy`（`items` + `rowKey` +
  `itemRender`，行内容 JSX 原样迁移；`rowKey` 必须显式给出，缺省会触发
  React key 警告）。
- antd `message`/`modal` 静态导入改 `App.useApp()`，避免「can not consume
  context」警告。
- 依赖 antd 内部实现细节（如 `.ant-form-item-has-error` 类名）的工具逻辑，
  必须收拢选择器常量并配「升级哨兵测试」：用真实 antd 渲染断言该细节仍存在
  （范例：`formErrorAntdContract.test.tsx`），antd 升级移除时测试显式失败，
  不允许静默失效。

## 海运订单提单模式展示

- 用户界面区分「有货代分单（HOUSE）」与「仅船公司主单（DIRECT）」；HOUSE 只表示存在 HBL，不等于本公司签发，签发主体仍单独选择。
- DIRECT 下保留 MBL 与提单模式入口，完整隐藏 HBL 分节、页签、导航入口及占位提示；不能仅让分节内部返回空内容而留下外层卡片。
- 切到 DIRECT 后分单字段不参与必填校验，提交不携带 HBL；切回 HOUSE 后恢复分单表单与校验。详情模式切换仍遵循原有权限、预览与执行流程。
- 回归验证覆盖初始 DIRECT、HOUSE → DIRECT → HOUSE、分节导航同步及提交数据；保留三个签发主体合法值，不因文案调整擅自设置默认签发方。

## 海运表单条件字段与页签过渡

- 危险品字段使用约 180ms 高度展开与淡入过渡，取消选择时平滑收起并清空原有三字段。
  动画容器收起后不留间距；保挂载期间通过 `inert`、`aria-hidden`、禁用与条件规则
  停用隐藏字段的聚焦和校验，不因动画改变普通货物的提交行为。
- MBL/HBL 页签保留 `forceRender` 与各自表单值，过渡不得通过卸载重建表单实现。
  两类动画均尊重 `prefers-reduced-motion`；浏览器验证中间帧、快速切换及数据保留，
  单测覆盖业务交互，不用 CSS 字符串断言替代真实动画验证。

## 海运订单草稿船期

- 共用 `SeaScheduleDateFields` 的 ETD、ETA 在新建与整单草稿保存时均必填，
  使用 `ProFormDatePicker` 只显示和选择日期，不提供时分秒，不自动补默认日期。
- ETA 按日比较不得早于 ETD，同一天允许保存；改 ETD 后保留已输入的 ETA，
  由依赖校验显示冲突，不静默清空日期。
- 创建、更新和共享主单候选请求对 ETD/ETA 统一使用所选本地日零点序列化，
  保留现有 RFC3339 请求格式；截关等其它时间字段不变。
- 服务端在 Create/UpdateDraft 共用的 `normalizeOrder` 中复核必填、RFC3339
  格式及真实时刻先后关系；完整矩阵见[海运出口契约](../../server/backend/sea-export-document-contract.md)。
- 界面字段保留 ETD/ETA 标签，并用中文缺失提示明确预计离港/预计到港口径。

## 海运提单正文与件重尺对比

- `SeaDocumentSection` 的 MBL/HBL 正文使用普通容器，保留最外层分节卡片与输入框，
  不再嵌套带边框、阴影的正文 Card；内部小节用加粗标题与留白区分。
- `SeaBillContentFormFields(showCargoMeasurements=false)` 使用紧凑无框网格，顶部三列
  仅显示一次件数及单位、毛重（KGS）、体积（CBM），桌面左侧统一显示「委托／实际」
  行标签，委托值紧邻对应实际输入。窄屏按指标成组，局部显示委托／实际，保持相邻。
  不增加表格横竖线；去掉重复可见字段标签时保留完整可访问名称。
- 对比矩阵内显式重置 `output` 的 padding/margin，避免已有样式的 15px 顶部内边距
  推偏数字；标题、只读数字与输入文字采用一致的列内起点，行标签与数值统一行高。
  验证必须用真实浏览器测文字位置和行中心，不能只检查输入框三列同行。
- 委托编辑字段只在「货物与商业」注册一次；摘要读取订单级 `totalPackages`、
  `totalPackageUnit`、`totalGrossWeightKg`、`totalVolumeCbm`，使用支持未注册值的
  `Form.useWatch(name, { form, preserve: true })`。数量经 `trimDecimal` 展示，
  空值为 `-`，零保留为 `0`，未填写单位时不补默认单位。
- 对比区的委托件数和单位分列，单位列宽与下方选择框一致。实际毛重、体积的静态
  展示也用 `trimDecimal`，输入中保留用户正在键入的小数，仍限制最多三位精度。
- 实际值沿用 `seaMasterBillContent` / `seaHouseBill.content` 独立路径；委托源变更
  只更新摘要，点击「带入委托件重尺」才复制到当前提单，不能自动覆盖已录实际值。
- 回归验证覆盖摘要随源变化、零值/空值、带入只影响当前提单、页签及 HOUSE/DIRECT
  切换保留实际值、只读状态，以及桌面三列和窄屏同指标就近对照。

## 订单列表状态展示

- 列表区分三类信息：「进程」表达退关与完结事实，「操作进度」表达当前主流程节点，
  「异常」表达活动异常；异常不能覆盖进程，完结不能覆盖退关历史。
- `pages/orders/list-query.ts` 负责将服务端 `terminationStatus`、`closureStatus` 映射为
  可并存的进程标签；公共 `OrderListTemplate` 只渲染行模型，不从 `rawRecord` 解读领域枚举。
  进程列保留 `dataIndex: 'stage'`、操作进度列保留 `dataIndex: 'statusName'`，维持列偏好身份。

| 退关状态 | 完结状态 | 进程标签 |
| --- | --- | --- |
| `ACTIVE` | `OPEN` | 正常运作 |
| `TERMINATING` | `OPEN` | 退关中 |
| `TERMINATED` | `OPEN` | 已退关 |
| `ACTIVE` | `CLOSED` | 已完结 |
| `TERMINATED` | `CLOSED` | 已退关、已完结（同一单元格同时显示） |

- 主流程文案继续复用 `getOrderFlowStatusText(flowStatus, businessType)`，保留海运/空运差异；
  不根据放单节点或收付款核销进度推断已完结。
- 完结与审核锁定分别表达业务进度与内容冻结，真正最终状态为“完结 + 审核锁定”。
  `getOrderBusinessWritePolicy` 不得因 `closureStatus=CLOSED` 禁用编辑；ACTIVE 且未锁定时，
  完结后仍可改资料和未建账费用，已建账费用先按权限回退；人工锁定后禁止普通编辑，费用走补录补审。
  审核入口独立消费服务端 `canLock`，不能套用普通内容写策略禁止完结后的审核。
- 「已退关」筛选只约束 `terminationStatus=TERMINATED`，因此可包含已完结订单；
  不为匹配单标签展示而擅自添加 `closureStatus=OPEN`。
- 组织隔离的订单列表中，「操作人员」列只展示 `operatorName`（未分配为 `-`），
  不再拼接 `operatorBranch` 公司名称。
- 必需回归：退关后完结的双标签在同一单元格可见；活动异常不改变进程；操作进度列标题和
  海空运节点文案正确。禁止用 `closureStatus === CLOSED ? '已完结' : ...` 的互斥优先级覆盖退关事实。

## 海运出口订单三维状态卡

### 1. Scope / Trigger

- 海运出口订单详情的主流程、退关和结案统一在“订单状态”卡片操作；列表“更多”与详情页头
  不得重复提供同一状态动作。
- 新增或调整订单状态入口时必须遵循本节，避免前端复制状态机、误用业务锁门禁或后台刷新
  卸载表单。

### 2. Signatures

状态卡只消费详情接口的权威投影：

```ts
type OrderStatusProjection = Pick<
  API.Order,
  | 'flowStatus'
  | 'terminationStatus'
  | 'closureStatus'
  | 'allowedActions'
  | 'allowedTargetFlowStatuses'
  | 'version'
>;
```

写入继续使用生成客户端：`orderServiceTransitionOrderStatus`、
`orderServiceTransitionOrderTermination`、`orderServiceTransitionOrderClosure`；页面不得自行拼接
URL 或新增平行请求封装。

### 3. Contracts

- 主流程可点击节点仅来自 `allowedTargetFlowStatuses`；`flowStatus` 的枚举顺序只用于展示已完成
  节点，禁止用于推导迁移边。
- 状态动作必须同时受当前工作台与 `allowedActions` 约束；主流程和
  `ACTIVE → TERMINATING` 额外复用业务锁写策略。
- `TERMINATING → TERMINATED/ACTIVE`、`TERMINATED → ACTIVE`、完结是生命周期命令，
  不得因业务锁状态被前端禁用；反结案独立要求未审核锁定，入口与确认提交前均复核最新锁状态，
  锁状态加载、同步或失败时保持禁用；服务端行锁内做最终校验。
- 主流程目标固定为用户点击的节点；确认框不得再提供目标状态下拉框。主流程、完结与反结案
  不提供备注输入，请求不携带原因；状态悬停仅展示操作人和本地时间。退关相关操作保留原因输入
  与备注展示，退关和恢复原因按服务端契约必填。
- 生成客户端失败可能被统一请求层消费为 `undefined`；仅在 `response?.data` 存在时提示成功、
  执行刷新或关闭确认流程。
- 状态成功后普通刷新详情和锁状态，不调用 `OrderFormTemplate.actionsRef.resetTo`。已有订单数据的
  React Query `isFetching` 期间必须保留当前表单实例；整页骨架只用于首次无数据加载。

### 4. Validation & Error Matrix

| 条件 | 前端行为 |
| --- | --- |
| 目标不在 `allowedTargetFlowStatuses` | 只读节点，不发请求 |
| 当前工作台不是订单所属公司 | 所有状态动作禁用并提示切换工作台 |
| 订单已锁定 | 禁用主流程、发起退关和反结案；反结案提示先解锁，不误拦完成/取消/恢复/完结 |
| `OPEN` 但无 `CLOSE` 动作 | 显示禁用的“未完结/完结订单”按钮和原因提示 |
| `TERMINATING` 同时可完成或取消 | 使用明确菜单让用户选择，不默认执行任一动作 |
| 请求返回空响应 | 不提示成功、不刷新、不伪造本地状态 |
| 并发版本冲突 | 保留服务端稳定错误；刷新后由新版本重绘状态卡 |
| 后台重查中已有订单数据 | 保留表单与未保存输入，不切换整页骨架 |

### 5. Good / Base / Bad Cases

- Good：`SPACE_ALLOCATED` 响应同时返回拖车和截单两个目标，状态卡同时开放两个节点。
- Base：`DRAFT` 的主流程只开放“已订舱”；收到 `CLOSE` 时可直接完结，不要求先到已放单。
  未返回完结动作或有待审费用变更时，按钮仍按服务端资格禁用。
- Bad：前端写 `if (flowStatus === DRAFT) next = BOOKED`，或对所有生命周期动作统一套
  `businessWritesDisabled`。
- Bad：状态成功后 `isFetching=true` 就返回整页骨架，导致含未保存内容的表单卸载。

### 6. Tests Required

- 组件测试：单目标、已配舱双目标、未来节点只读、退关三态、结案两态及禁用原因。
- 页面测试：工作台门禁；锁定时主流程/发起退关/反结案禁用，但完成/取消/恢复/完结不误拦；
  弹窗打开后提交前再次复核动作。
- 请求测试：携带当前 `version`；空响应不成功；完结与反结案允许空原因；反结案确认期间锁定后不发请求。
- 刷新测试：成功后详情和锁状态均刷新；已有订单的重查期间用户未保存输入仍存在。
- 收口测试：列表菜单和详情页头不再出现重复状态入口。

### 7. Wrong vs Correct

```tsx
// 错误：复制状态机，并让后台刷新卸载表单。
const next = order.flowStatus === DRAFT ? BOOKED : SPACE_ALLOCATED;
if (isFetching) return <Skeleton />;

// 正确：服务端投影决定动作；仅首次无数据时展示骨架。
const targets = new Set(order.allowedTargetFlowStatuses ?? []);
const canTransition = order.allowedActions?.includes(TRANSITION_FLOW);
if (isFetching && !order) return <Skeleton />;
```

## 快捷创建的失败结果

统一请求层通知过的失败可能返回 `undefined`。快捷建档必须先检查响应再读取 `.data`；返回空结果时保留输入，不触发成功回调、不关闭弹窗，也不追加技术错误。`QuickCreateModal` 只在取得非空成功结果后重置表单；成功响应缺少业务 ID 仍须报错，不得伪装创建成功。

多模块下拉快捷建档的覆盖入口、共享组件、权限和候选资格、关闭重开与迟到响应规则见[下拉候选快捷创建](./quick-create-selects.md)。新入口应消费对应领域能力；公共下拉底部按钮只负责展示。

## 路由标题的唯一配置

- `web/config/routes.ts` 的 `name` 是菜单基础名，`pageTitle` 为有意差异的展示标题，
  可用仅解释路由参数的 resolver 设置 SE/SI/AE/AI 新建标题；不从页面注册表反向导入。
- `components/layout/routeUtils.ts` 从配置匹配标题与重定向，不能新增第二张手工标题表。
  航空共享主单等具体路由优先于泛型详情；`hideInMenu` 不排除标题；无布局路由
  不建立业务页签。未知 kind 中性回退；页签身份与动态单号事件各司其职。
- 回归覆盖新增普通 name 路由自动生效、菜单短名差异、两处历史遗漏、重定向
  /orders、/partners、/settings 及过期动态事件不污染其他路径。

财务台账的状态与范围规则见 [财务列表快照与汇总](./finance-ledger-snapshots.md)，
公共模板不得把所有财务实体都投影成费用利润。


航空订单的运输、重量与主分单组合见 [航空订单就近工作区](./air-order-workspace.md)。
