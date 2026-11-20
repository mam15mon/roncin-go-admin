# 实施计划：抽屉统一改为弹窗

## 批次

1. **公共能力 + 财务 5 处**
   - `MODAL_SIZE.FULL`、`BusinessModal`、`DescriptionsDetailModal` 迁目录并基于外壳；删 `DescriptionsDetailDrawer`。
   - 核销详情、对冲详情（页面内 Drawer）、`CommissionDetailDrawer`、`CommissionRulesDrawer`、
     `CommissionApplicationDetailDrawer` 改为弹窗（组件文件随之更名 `*Modal`）。
   - 验证：`vitest run src/components/ui src/pages/finance`、tsc、浏览器打开五处。提交。
2. **工作台 5 处**：`MyTodosDrawer`、`MyReceivablesDrawer`、`MyCommissionDrawer`、
   `MyApplicationCandidatesDrawer`、`MyApplicationHistoryDrawer` → `*Modal`。
   验证：`vitest run src/pages/workbench`、tsc、浏览器。提交。
3. **订单 14 处 + 子实体模板**：`SubEntityModalTemplate`；`components/drawers/*`（附件、分单、
   集装箱、货物、共享箱、拆票改配历史）、解锁记录、订单锁定、POD、异常协同、单证版本历史、
   空运分单历史、HBL/AWB 预览。目录 `components/drawers` 更名 `components/dialogs`。
   验证：`vitest run src/pages/orders src/components/ui`、tsc、浏览器（海运出口与空运出口详情）。提交。
4. **客商档案 + 检查 + 规范**：`partner-secondary` 改弹窗；`check-architecture` 规则与用例；
   删 `DRAWER_SIZE`；更新组件规范与能力导航。验证：`check:architecture`、tsc。提交。
5. **提示收纳**：见 prd 追加需求，按区域分批改，定向测试 + 浏览器抽查。
6. **收尾**：浏览器抽查各批，归档任务（按用户要求不跑全量门禁）。

## 验证命令

```bash
pnpm --dir web exec vitest run <相关目录>
pnpm --dir web tsc
pnpm --dir web exec biome check <改动文件>
pnpm run check:architecture
git diff --check
```

## 回滚

每批独立提交，按批 `git revert`。
