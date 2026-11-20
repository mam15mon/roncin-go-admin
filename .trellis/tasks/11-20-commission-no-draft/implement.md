# 实施计划：提成生成即生效与删除

## 前置

- 审阅/用户确认 D5（生成即生效、发放独立）、D6（DRAFT 改名 PENDING_APPROVAL）、D8 阻断口径。
- 迁移删除手工草稿与草稿调整前取得用户授权（当前开发库为 0）。
- 建议在对冲子任务之后实施（两者都改 `fee_correction_commission*.go`，避免并行冲突）。

## 步骤

1. **契约**：改 `settlement.proto`（枚举改名、删 Confirm/ConfirmAdjustment/CancelAdjustment、Cancel → Delete、
   新增 DeleteCommissionAdjustment、能力字段）与工作台 proto；`make -C server api`；`pnpm run generate:web-client`。
2. **Ent Schema**：改提成、调整枚举与默认值；`go -C server generate ./...`。
3. **迁移**：核对开发库数据与约束名；写链尾迁移；`pnpm run migrate:dev`。
4. **biz**：状态常量改名；Create 直接生效；删除确认/取消用例；Delete/DeleteAdjustment；能力判定；
   `PlanCommissionReversal`、发放计算去 DRAFT 分支。
5. **data**：Create 并入确认复核；申请提交/批准改名；删除实现；工作台分桶；各处 DRAFT 引用清理；能力投影
   （列表一次查询申请明细引用与调整，避免 N+1）。
6. **service**：映射与新 RPC。
7. **sync-dev**：注入数据状态。
8. **前端**：按 design 改提成页、弹窗、类型映射、工作台卡；测试更新。
9. **测试**：
   - 生成即生效：来源有未建账费用/人员归属失效时生成失败且不落库；同来源重复计提拒绝；
   - 申请路径：提交为待审批、批准为已生效、驳回重提复用待审批提成；
   - 删除：满足条件删除成功且来源可重新计提；被申请明细引用、存在未取消调整、已发放时阻断；版本冲突 409；
   - 手工调整：创建即计入有效提成与发放预览；删除未发放手工调整；系统调整不可删；
   - 来源反冲：待审批/已生效未发提成仍被系统作废为 CANCELLED；
   - 并发：生成与费用修改/核销反转的锁序回归（复用 `finance_commission_transaction_integration_test.go` 场景）；
   - 前端：按钮与文案、`canDelete` 省略按 false、状态映射。
10. **规范**：按 design 更新，含 ADR 0014 补充。
11. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:fast`；REA 实测：手工生成 → 直接发放；手工生成 → 删除；员工提交申请 → 财务批准。

## 提交节点

1. 契约 + Schema + 迁移 + 服务端与测试。
2. 前端与测试。
3. 规范。

## 回滚

迁移改名与可能的删除不可逆；代码按提交 `git revert`。
