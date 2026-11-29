# 技术设计（Design）

## 1. 后端只读契约增强

1. **Proto 契约（`server/api/finance/v1/settlement.proto`）**：
   - `ListCashflowsRequest` 新增 `optional bool only_unverified = 9;`
   - `ListVerificationsRequest` 新增 `optional string direction = 6;`、`optional string settlement_party_id = 7;`、`optional string bill_id = 8;`
   - `ListNettingsRequest` 新增 `optional string bill_id = 8;`
   - 按规范执行 `make -C server api` 与 `pnpm run generate:web-client` 同步生成物。
2. **领域与仓储过滤**：
   - `biz.FinanceCashflowFilter.OnlyUnverified` 已在 `data/finance_cashflow.go` 实现，在 `service/settlement_cashflow.go` 透传 `r.GetOnlyUnverified()`。
   - `biz.VerificationFilter` 新增 `SettlementPartyID *uuid.UUID`、`BillID *uuid.UUID`；`data/finance_verification.go` 在 `ListScoped` 的公共谓词切片 `p` 上追加 `ver.SettlementPartyIDEQ` 与 `ver.HasAllocationsWith(alloc.BillIDEQ(...))`，确保 `matchedSummary`、`summaryPredicates` 和分页列表完全同口径。
   - `biz.FinanceNettingFilter` 新增 `BillID *uuid.UUID`；`data/finance_netting.go` 在 `List` 的 `predicates` 上追加 `financenettingent.HasAllocationsWith(financenettingallocationent.BillIDEQ(...))`，与 `matchedSummary`、`summaryRows` 共用同一组谓词。
3. **服务层参数校验**：
   - `ListVerifications`：`Direction` 非空时去空白转大写，仅允许 `RECEIVABLE` / `PAYABLE`，否则返回 `biz.ErrVerificationInvalid`；`SettlementPartyId` 与 `BillId` 非空时 `uuid.Parse`，失败返回 `biz.ErrVerificationInvalid`。
   - `ListNettings`：`BillId` 非空时 `uuid.Parse`，失败返回 `biz.ErrFinanceNettingInvalid`。

## 2. 共享核销工作台 `features/finance/verification-workbench`

1. **目录与导出边界**：
   - 迁移 `VerificationWorkbench.tsx`、`verification-allocation.ts`、`verification-candidates.ts` 及对应单测至 `web/src/features/finance/verification-workbench/`。
   - 经 `index.ts` 导出 `VerificationWorkbench`（同时导出 default 以兼容测试及调用方习惯）、`VerificationWorkbenchProps`、`VerificationWorkbenchInitialContext`，并登记 `.trellis/spec/web/frontend/capability-navigation.md`。
2. **会话隔离与上下文预填**：
   - `VerificationWorkbench` 外层在 `!open` 时直接返回 `null`（不挂载内部 hooks、不发请求）。
   - 内层 `VerificationSession` 使用包含 `userId`、`organizationId` 与 `initialContext`（方向、单位、币种、初始单据 IDs）的 `key`，确保每次打开从干净基线初始化。
   - 初始化时仅保留 `organizationId === currentOrganizationId` 的 `initialBills` 与 `initialCashflows`；若存在外公司单据则过滤并提示警告，绝不覆盖当前公司或跨公司预选。
   - 当用户主动切换核销方向、结算单位或币种时，显式清空已选资金、已选账单、分配草稿与差额开关（替代原有的挂载即清空 `useEffect`，避免冲掉初始预选）。

## 3. 页面联动与风控校验

1. **账单管理动作中心（`pages/finance/bills/`）**：
   - 提取 `components/billActionGuards.ts` 纯函数：
     - `canRegisterInvoiceForBills`：校验非空、全属当前公司、同方向、同结算单位、同币种、可开票状态（非 `FULL` / 非 `NOT_REQUIRED`）且可登记余额 > 0。
     - `canVerifyBills` / `canVerifySingleBill`：校验非空、全属当前公司、同方向、同结算单位、同币种、未核销余额 > 0，且 `invoiceProgress` 为 `PARTIAL` / `FULL` / `NOT_REQUIRED`（未开票且未免票拦截并提示原因）。
   - `bills/index.tsx` 接入 `batchActions`（「登记发票」「去核销」）及 `InvoiceRegistrationModal` / `VerificationWorkbench`；操作成功后刷新账单列表并使 `['finance']` 查询失效。
   - `BillDetailModal.tsx` 头部在满足 `canVerify && onVerify` 时渲染「去核销」按钮；主体新增 `BillSettlementHistorySection.tsx`，在 `active && bill.id && canOperateOrganization` 且具备读权限时分别查询该账单关联核销与对冲记录，并在具备对应删除权限时支持 `AsyncPopconfirm + RowAction` 直接删除回退（按 `canDelete` 与 `deleteBlockedReason` 提示）。
2. **收付、核销、对冲串联与筛选**：
   - `cashflows/index.tsx`：补齐 `onlyUnverified`、`settlementPartyId`、`currency` 筛选（保留原 `keyword` placeholder）；待分配行增加「去核销」行操作；登记流水弹窗通过 `submitter.render` 增加「保存并去核销」按钮，借助 ref 意图标记复用同一套 `onFinish` 与幂等键逻辑，成功后直接以新创建流水预填打开 `VerificationWorkbench`。
   - `verifications/index.tsx`：改由 `@/features/finance/verification-workbench` 引入工作台；补齐 `direction`、`settlementPartyId` 筛选（保留原 `keyword` placeholder）。
   - `nettings/index.tsx`：补齐 `settlementPartyId` 筛选（保留原 `keyword` placeholder）。
