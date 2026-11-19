# 设计：账单物理删除

## 契约（`server/api/finance/v1/settlement.proto`）

- `rpc CancelBill` → `rpc DeleteBill`，`POST /api/v1/finance/bills/{id}/cancel` →
  `DELETE /api/v1/finance/bills/{id}?expectedVersion=`；请求只保留 `id`、`expected_version`，
  去掉 `reason`；响应 `DeleteBillResponse` 返回 `released_fee_count`（释放费用笔数），不再返回账单。
- 权限仍为 `system.finance.bill.update`（组织范围），不新增权限码。
- `FinanceBillStatus` 删除 `FINANCE_BILL_STATUS_CANCELLED = 3`，并 `reserved 3`。
- `FinanceBill` 删除 `cancelled_at(20) / cancelled_by(21) / cancellation_reason(22)`，
  并 reserved；`can_cancel(62)` 改名 `can_delete`（同编号，语义不变）。
- 错误文案中的「取消账单」改为「删除账单」（如 `FINANCE_BILL_LAST_FEE`）。

## 领域层（`internal/biz`）

- `FinanceBillUsecase.Cancel` → `Delete(ctx, orgIDs, actorID, id, expectedVersion)`，
  去掉原因校验；`FinanceBillCancelled` 常量与列表筛选分支删除。
- 仓储接口 `Cancel` → `Delete`，返回释放的费用笔数；审计事件类型
  `finance.bill.delete`，载荷只含账单号、组织、操作人。
- `CanCancel` 投影改名 `CanDelete`，判定条件不变。

## 数据层（`internal/data`）

删除在单个 `WithTx` 内完成，沿用现有取消的锁序与校验：

1. `ForUpdate` 锁账单，比对版本（409）；复用 `billCancellationDependencies`
   （改名 `billDeletionDependencies`）检查有效发票/核销/对冲/免票，不满足返回原有回退指引。
2. 按主键排序锁定有效账单行与来源费用，校验更正替代；费用 `version + 1`（释放占用，
   与现有取消一致，触发前端外部变动提示）。
3. 依外键顺序删除：
   `finance_invoice_fee_allocations`(bill_line_id ∈ 本账单全部行) →
   `finance_invoice_bills`(bill_id) → `finance_invoice_exemptions`(bill_id，仅剩已撤销) →
   `finance_verification_allocations`(bill_id，仅剩 inactive) →
   `finance_netting_allocations`(bill_id，仅剩 inactive) →
   `finance_bill_lines`(bill_id，含 inactive) → `finance_bills`。
   第 1 步已保证上述关联均为已失效记录；删除时再以 `active=false / revoked_at IS NOT NULL`
   条件限定并核对删除行数，防止并发写入的有效关联被误删。
4. 写审计事件；提交后订单/费用建账状态由有效关联自然推导，无需额外回写。

`StatusNEQ(CANCELLED)` 过滤（`order_fee.go`、`fee_bill_association.go`、
`fee_protected_fact.go`、`settlement.go` 共 9 处）直接去掉：账单存在即有效。
`settlement.go` 中原生 SQL 的 `fb.status <> 'CANCELLED'` 同步删除。

批量建账记录（`finance_bill_batches`）保留：它是幂等重放记录，删除其中账单后重放只返回
仍存在的账单，前端结果页按实际返回展示。

## Ent Schema 与迁移

- `finance_bill.go`：`status` 枚举去掉 `CANCELLED`，删除 `cancelled_at / cancelled_by /
  cancellation_reason` 字段与 `cancelled_by_user` 边；`user.go` 去掉 `cancelled_finance_bills` 边。
- 新迁移 `server/migrations/<链尾时间>_finance_bill_hard_delete.sql`（单事务）：
  1. 按上述外键顺序物理删除 `status = 'CANCELLED'` 账单及其全部关联行；
  2. 校验不再存在 `CANCELLED` 账单后，删除取消相关 CHECK、`cancelled_by` 外键、
     三个列，状态 CHECK 收紧为 `DRAFT / CONFIRMED`；
  3. 结构不符直接失败，不用 `IF EXISTS`。
- 以 `20260926100000_order_fee_status_hard_delete.sql` 为范本，实施时先对开发库核对
  实际约束名。

## 前端

- `pages/finance/bills/index.tsx`、`BillDetailModal.tsx`：「取消」→「删除」，`Modal.confirm`
  危险样式，去掉原因输入，成功提示「账单已删除，N 笔费用已释放，可重新建单」，删除后
  关闭详情并 `actionRef.reload()`。
- `features/finance/bill-status`、`billColumns.tsx`、`nettings`、`InvoiceDetailModal.tsx`
  去掉已取消账单的展示分支；`canCancel` → `canDelete`。
- 生成客户端与 `enums.generated.ts` 只经生成流程更新。

## 风险与取舍

- 撤回记录删除后，被红冲/作废发票、已反核销单、已取消对冲在各自详情中不再列出该账单；
  核销分摊自身带 `bill_no` 快照，但随分摊删除一并消失。这是用户确认的取舍。
- 迁移删除开发库数据，用户已授权；正式环境首次上线为空库，不受影响。

## 实施记录（2026-11-19）

- 迁移 `20261119100000_finance_bill_hard_delete.sql`：删列时 `cancellation_consistency` CHECK 与
  `cancelled_by` 外键随列自动删除；开发库（Ent 自动迁移期）缺少 `finance_bills_status_check`，
  仅该约束使用 `DROP CONSTRAINT IF EXISTS` 后重建为 `DRAFT / CONFIRMED`。开发库已应用，删除 1 张已取消账单。
- 仓储签名 `Delete(ctx, orgIDs, id, actorID, expectedVersion, audit) (int, error)`；提成经济重算触发类型
  `BILL_CANCEL` 改为 `BILL_DELETE`。
- 错误原因 `FINANCE_BILL_CANCELLATION_BLOCKED` 改为 `FINANCE_BILL_DELETION_BLOCKED`；审计动作
  `finance.bill.cancel` 改为 `finance.bill.delete`，审计明细带 `finance_bill.bill_no`。
- 前端删除确认使用 `modal.confirm` 危险按钮，失败（含 409）抛错保持确认框，归属页面卸载时销毁。
