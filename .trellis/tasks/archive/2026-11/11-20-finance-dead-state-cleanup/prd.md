# 财务残留草稿状态与无效开关清理

## 背景

财务去草稿（`11-20-finance-draft-removal`，已归档）完成后，财务线还残留三处
「看得见、用不上」的东西，会误导业务人员和后续开发：

1. **账单状态 `DRAFT/CONFIRMED`**：所有建账入口都直接写 `CONFIRMED`
   （`finance_bill_batch.go:155`、`finance_bill_write.go:80`、`biz/finance_bill.go:514`），
   已不存在草稿账单，但状态字段、列表状态筛选、`confirmed_at/confirmed_by`
   和大量 `status == CONFIRMED` 判断仍在。
2. **发票状态 `DRAFT`**：登记发票直接写 `ISSUED`
   （`finance_invoice_registration.go:421`），但前端仍有「草稿」标签、
   「取消草稿并释放关联账单」弹窗分支，服务端多处按 `DRAFT/ISSUED` 判断有效发票。
3. **「已建账费用修改」开关**：费用设置页可开关、勾选字段，但服务端校验函数
   `ValidateBilledFeeUpdate` 和 `BilledBillContext` 从未被业务路径调用，页面说明
   也写着「目前仅保存配置」。用户打开后以为能改已建账费用，实际不能。

## 目标

账单建好即生效，发票登记即已开具。直接编辑费用前须按现有规则解除账单关联。

## 需求

- R1 账单：删除 `status` 字段、`FinanceBillStatus` 枚举、列表的旧 `status` 参数与所有
  「是否已确认」判断。保留「账单状态」五态筛选（`business_statuses`）。删除 `confirmed_at`，
  `confirmed_by` 改名为 `created_by`（保留建账人，内部使用，不新增界面展示）。
- R2 发票：从 `FinanceInvoiceStatus` 删除 `DRAFT`；有效发票判断统一为
  `ISSUED`；前端删除「草稿」标签、「取消草稿」文案与弹窗分支，作废只针对已开具发票。
- R3 已建账费用修改开关：删除 Get/Update 接口、策略类型与枚举、校验函数、
  未调用的 `BilledBillContext`、未使用的策略错误码、7 个数据库列和
  费用设置页对应面板；信用额度管控策略保持不变，`finance_custom_settings`
  表与 `system.finance.bill.configure` 权限保留，权限说明改为只描述信用额度策略。
- R4 前端残留「草稿」文案：删除账单页「草稿对冲」过滤、「含草稿对冲」「含草稿
  账单占用」等注释与说明，及建账工作台里指代已不存在单据状态的「草稿」措辞
  （表单未提交内容仍叫草稿的不动）。
- R5 迁移：三组分开提交正式 SQL，遇到旧草稿或缺少创建人的账单时失败退出。用户授权丢弃本地开发数据，
  查得已有 5 张演示账单缺少确认人，因此先在新库执行完整迁移和演示数据初始化，通过验收后切换本地开发库。
- R6 规范与术语：同步更新 `.trellis/spec` 中提到账单草稿、发票草稿、已建账费用
  修改策略的条目。

## 不在范围

- 发票作废 / 红冲 / 改登记的合并（需业务确认，单独讨论）。
- 账单的结算进度、开票进度、业务待办三个推导字段（它们是读取时推导，不是状态机）。
- 提成申请状态、核销与对冲删除权限。
- 新增「建账人」界面展示。

## 验收标准

- [x] 服务端源码、`.proto`、前端源码中不再出现 `FinanceBillStatus`、
      `FINANCE_BILL_STATUS_*`、`FINANCE_INVOICE_STATUS_DRAFT`（Proto 保留号和名称除外）、`FinanceInvoiceDraft`、
      `BilledFeeEditPolicy`、`BilledFeeEditableField`、`ValidateBilledFeeUpdate`、
      `BilledBillContext`（生成物经生成器同步）。
- [x] 账单列表、详情、建账、改账、删除账单、开票登记、无需发票标记、账龄表、
      工作台待办、信用额度占用在去掉状态判断后结果与改动前一致（定向测试覆盖）。
- [x] 发票列表提供已开具、已作废、已红冲筛选，支持作废、红冲、改登记。
- [x] 费用设置自定义规则页展示信用额度管控策略，已建账费用修改面板已移除；
      信用额度策略读写正常。
- [x] 迁移在重建后的开发库执行成功。隔离库验证 DRAFT 账单、DRAFT 发票及缺少建账人时均拒绝升级。
- [x] `pnpm run check:fast` 通过。
