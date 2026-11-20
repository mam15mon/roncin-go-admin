# 设计：抽屉统一改为弹窗

## 公共能力（`web/src/components/ui`）

1. **尺寸**：`dialog-sizes/constants.ts` 保留 `MODAL_SIZE`（SM 520 / MD 680 / LG 960 /
   XL 1200），新增 `FULL: '90vw'` 供 PDF 预览；删除 `DRAWER_SIZE` 与 `DrawerSizeKey`。
2. **通用业务弹窗外壳 `BusinessModal`**（新目录 `business-modal/`）：基于 antd `Modal`，固定
   - `destroyOnHidden`，蒙层点击不关闭（Esc 与右上角关闭可用）；
   - 内容区 `maxHeight: 70vh`、`overflowY: auto`、`scrollbarGutter: stable`；
   - 默认底部只有「关闭」，`footer` 传入的操作放在「关闭」右侧；`footer={null}` 时无底栏；
   - `size` 取 `MODAL_SIZE` 键（默认 `LG`）。
   页面不再直接写 Modal 宽度和滚动样式。
3. **只读详情**：`DescriptionsDetailModal` 改为基于 `BusinessModal`；目录
   `descriptions-detail-drawer/` 更名为 `descriptions-detail-modal/`，删除未使用的
   `DescriptionsDetailDrawer`。
4. **子实体列表**：`SubEntityDrawerTemplate` 更名为 `SubEntityModalTemplate`（目录
   `sub-entity-modal/`），外层改 `BusinessModal`，`drawerTitle/drawerWidth` 改为 `title/size`；
   内部新增/编辑仍用 `GuardedModalForm`，即弹窗上一层表单弹窗。

## 页面改造约定

- 抽屉 `extra` 中的操作移到 `BusinessModal` 的 `footer`（主操作）或内容区首个
  `SectionCard` 的右上操作插槽（与某分节相关的操作）。
- 原抽屉内 `Descriptions` + 明细表的详情：字段区保持 `Descriptions`，明细表放进
  `SectionCard`（标题带笔数），表格贴边（`roncin-section-card--flush`）。
- 原抽屉内 `Tabs` 的界面（客商档案、提成方案等）：Tabs 直接放在弹窗内容区。
- 抽屉内又打开弹窗/抽屉的二级界面：二级统一为弹窗，最多一层叠加；不出现三层。
- 宽度映射：以表格或多列明细为主的弹窗一律 XL（实测 960 会截断明细表）；纯字段/简短内容
  原 ≤680 → MD，其余 → LG；PDF 预览 90vw → FULL。
- 打开/关闭状态、`useModalOwnerSignal` 归属、数据请求的 `enabled` 条件不变；原 `onClose`
  对应 `onCancel`。

## 防回退检查

`web/scripts/check-architecture.mjs` 增加规则：产品文件从 `antd` 命名导入 `Drawer`，或从
`@ant-design/pro-components` 导入 `DrawerForm`，判为违规（无豁免清单），配套
`check-architecture.test.mjs` 用例。规范写入 `.trellis/spec/web/frontend/component-guidelines.md`，
能力导航同步 `BusinessModal`、`SubEntityModalTemplate`。

## 测试影响

依赖 `.ant-drawer` 选择器或 `Drawer` 模拟的用例改为按弹窗（`role="dialog"` / `.ant-modal`）断言；
页面测试中 `@/components/ui` 的模拟补齐新导出。

## 风险与取舍

- 大型工作台（订单锁定、共享箱）由右侧整屏变为 1200 居中弹窗，可视高度由 70vh 限制，
  内部滚动；如浏览器实测明显拥挤，对这两处使用 `FULL` 档。
- 弹窗叠弹窗时蒙层叠加，视觉上略重；限制为一层。
