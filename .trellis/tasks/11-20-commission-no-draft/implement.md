# 实施计划：提成生成即生效与删除

## 前置

- 迁移删除手工草稿与草稿调整前取得用户授权（当前开发库为 0）。
- 在对冲子任务之后实施（两者都改 `fee_correction_commission*.go`）；复用其 D11 墓碑表。

## 步骤

1. **契约**：改 `settlement.proto`（枚举改名、删 Confirm/ConfirmAdjustment/CancelAdjustment、Cancel → Delete、
   新增 DeleteCommissionAdjustment、能力字段）与工作台 proto；`make -C server api`；`pnpm run generate:web-client`。
2. **Ent Schema**：改提成、调整枚举与默认值；`go -C server generate ./...`。
3. **迁移**：核对开发库数据与约束名；写链尾迁移；`pnpm run migrate:dev`。
4. **biz**：状态改名；手工 Create 直接生效；删除确认/取消用例；Delete/DeleteAdjustment；能力判定；
   `PlanCommissionReversal` 去 DRAFT 分支；幂等预查及同一写事务提交前的墓碑复查。
5. **data**：拆写入内核（手工 CONFIRMED / 申请 PENDING_APPROVAL）；手工 Create 并入确认复核；申请提交去掉
   「复用未占用 DRAFT」分支；部分重提同事务作废被剔除的未生效提成，候选按系统原因释放其计提资格；审批改名；删除实现；调整创建冲减与删除增提的双层净额校验；工作台按申请头统计；
   各处 DRAFT 引用清理；能力投影（列表一次查询申请明细引用与调整，避免 N+1）。
6. **service**：映射与新 RPC。
7. **sync-dev**：注入数据状态。
8. **前端**：按 design 改提成页、弹窗、类型映射、工作台卡；测试更新。
9. **测试**：
   - 生成即生效：来源有未建账费用/人员归属失效时失败且不落库；同来源重复计提拒绝；
   - 申请路径：提交为待审批并绑定明细；批准为已生效；驳回后仍被占用，手工生成同来源被拒，原单重提复用；
   - 部分重提剔除失效提成、资格恢复可重新申请；全失效整体回滚；
   - 工作台：待审批只计 PENDING_REVIEW 申请，驳回不计；
   - 调整：冲减超额创建失败；100 + 50 − 130 后删除增提失败、删除冲减成功；100 + 50 − 80 删除增提后净额为 20；系统调整不可删；
     已执行调整不可删；
   - 删除提成：成功后来源可重新计提；有系统作废调整、被申请明细引用、已发放时阻断；版本冲突 409；
     删除后原幂等键重试返回已删除（含并发交错）；
   - 发放：生成后直接发放，合并调整与实际净额复核行为不变；
   - 来源反冲：待审批/已生效未发提成仍被系统作废；
   - 并发：生成与费用修改/核销反转的锁序回归（复用 `finance_commission_transaction_integration_test.go` 场景）；
   - 前端：按钮与文案、`canDelete` 省略按 false、状态映射、连续新建两笔调整及超时保留原键、收到已删除后换键。
10. **规范**：按 design 更新，含 ADR 0014 补充。
11. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:fast`；REA 实测：手工生成 → 直接发放；手工生成 → 删除；员工提交申请 → 财务批准；驳回 → 原单重提。

## 提交节点

1. 契约 + Schema + 迁移 + 服务端与测试。
2. 前端与测试。
3. 规范。

## 回滚

迁移前可撤回代码变更。迁移提交后采用前向修复；需恢复旧版时，先恢复迁移前的数据库快照，再切回对应版本。
