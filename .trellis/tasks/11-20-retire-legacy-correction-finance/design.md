# 技术设计

## 1. 原则

财务层判断费用只用两条：`accounting_required = true` 且 `superseded_by_request_id IS NULL`
（即 `order_fee_correction_predicate.go:15` 的「当前需建账费用」）。费用是否来自改单
（`source_fee_id`、`correction_request_id`）只在改单模块和提成归属里使用，财务层不读。

## 2. 账单（R1）

- proto：`FinanceBill.purpose = 51`、费用台账/账单中仅服务账务链的
  `correction_request_id`（以 grep 为准，费用台账行的 `correction_request_id = 42` 按 D3 保留）→ reserved。
- biz：删除 `FinanceBillPurpose` 类型与常量、`FinanceBillPurposeForFee`、`FinanceBill.Purpose`、
  `FinanceBill.CorrectionRequestID`；
  - `finance_bill_batch.go:80-95,398`：分组键去掉 purpose 与 correction 维度；
  - `finance_bill.go:499-505`：去掉 correctionID 推导；
  - `finance_bill_fees.go:104-110`：只保留方向、往来单位、币种一致性校验；
  - `finance_invoice_registration.go:414`：去掉 `Purpose` 判断。
- data：`finance_bill_mapping.go:81-92` 推导删除；`finance_bill_fees.go:41-44` 候选不再按
  `SourceFeeID` 分流；`finance_bill_fees.go:221-226` 受保护分支删除；
  `finance_bill_batch.go` 写入 purpose 删除。
- Ent schema `finance_bill.go`：删除 `purpose` 字段与 `finance_bills_purpose_check`。
- 前端：`billColumns.tsx:54-60` 用途列、`BillDetailModal.tsx:154`、`bills/ledgerExport.ts:22` 删除。

## 3. 对冲（R2）

- biz `finance_netting.go`：删除 `SourceFeeID`、`CorrectionRequestID` 字段及
  `283-284,343,383-389,443,510-515,536,578-586` 处的配对与校验；对冲配对键只剩
  往来单位 + 币种 + 本位币。
- data：`finance_netting.go` 写入/读取去掉两列；删除 `finance_correction_netting.go`
  及其调用点。
- Ent schema：`finance_netting.go` 删 `correction_request_id` 与边；
  `finance_netting_allocation.go` 删 `source_fee_id` 与边；`order_fee.go` /
  `order_fee_correction_request.go` 对应反向边 `correction_netting_allocations`、`nettings` 删除。

## 4. 结算投影与提成（R3）

- `biz/finance_settlement_projection.go`：删除 `ErrFinanceCorrectionSettlementRequired`、
  `Line.SupersededAt`、`Event.SourceFeeID`、`Event/Contribution.CorrectionRequestID`、
  `IsCorrectionSettlement`；分配逻辑去掉 `92-97` 的定向与阻断分支。
- `data/finance_settlement_projection.go:46,79,104`：对应读取删除。
- `biz/finance_commission_economics.go:125`：删除跳过分支。
- 删除 `data/finance_correction_coverage.go`。

## 5. 开票（R4）

删除 `data/finance_invoice_economic.go:47-` 的 `checkCorrectionInvoiceAncestors` 及调用。
`FinanceInvoiceBill.source_fee_ids`（记录发票覆盖哪些费用）不是更正专用，保留。

## 6. 无用接口（R5）

| RPC | 删除范围 |
|---|---|
| `CreateBill` | service handler、`FinanceBillUsecase.Create` 若无其他调用方一并删除、DTO |
| `CreateNetting` / `PreviewNetting` / `GetNetting` | handler、`FinanceNettingUsecase.Create/Preview/Get`、`data/finance_netting.go` 单独创建路径（`:365` 附近）、DTO |
| `SearchFeeSettings` / `SearchBillingUnits` / `SearchTaxableServices` | handler、用例与仓储方法（确认 List* 已覆盖关键字检索） |
| `GetExchangeRateImport` | handler、用例与仓储方法 |

删除前对每个用例方法 grep 确认无服务端内部调用方；测试里只为这些方法存在的用例一并删除，
仍验证有效行为的集成测试改走批量建账/批量对冲入口。`access_rules_gen.go` 由生成器更新。

## 7. 迁移

```sql
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM finance_bills WHERE purpose <> 'NORMAL') THEN
    RAISE EXCEPTION '存在更正冲回账单，停止迁移'; END IF;
  IF EXISTS (SELECT 1 FROM finance_nettings WHERE correction_request_id IS NOT NULL) THEN
    RAISE EXCEPTION '存在更正对冲，停止迁移'; END IF;
  IF EXISTS (SELECT 1 FROM finance_netting_allocations WHERE source_fee_id IS NOT NULL) THEN
    RAISE EXCEPTION '存在定向来源对冲分配，停止迁移'; END IF;
END $$;
-- 删除 finance_bills.purpose 及 CHECK；finance_nettings.correction_request_id 及外键/索引；
-- finance_netting_allocations.source_fee_id 及外键/索引
```

约束、索引名以现有迁移与 Ent 期望 Schema 为准。

## 8. 风险

- D1 是行为变化：替代费用以后会与普通费用同单。已建的替代费用账单（开发库为 0）不受影响。
- 结算投影是核销、对冲、提成共用的核心函数，删除分支后需跑全部投影、核销、对冲、
  提成单测与集成测试。
