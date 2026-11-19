# 统一订单审核、费用写入与建账准入

## 1. 适用范围

适用于六类订单的人工审核锁、普通费用维护、费用台账、建账入口及锁后费用补审。
唯一运行态审核事实来自 `Order.locked_at/locked_by/lock_generation` 与 `OrderLockRecord`。
旧整票费用审核写 RPC、独立审核权限及提成财务锁已退役；历史审核事件仅供审计读取。
单证锁及解锁契约见 [订单审核锁](./order-lock-and-document-version.md)，补审见 [费用更正](./order-fee-correction.md)。

## 2. 接口与快照

- `OrderLockService.GetOrderLockState/LockOrder`：预读订单版本、费用内容版本、指纹与收入/成本/利润摘要；执行同时固化审核费用快照及单证版本。
- `LockOrderRequest` 必传 `expected_order_version`、`expected_fee_content_version`、`fee_content_fingerprint`、`idempotency_key`；`comment` 为可选字段，亏损也不要求填写审核意见，审核弹窗不提供意见输入。
- `biz.BuildFeeReviewSnapshot` 只纳入完整经济内容及确定性排序，不纳入账单关联、通用行版本、更新时间或往来单位展示名。金额计算复用录费的 `RoundBank(8)`。
- `GetOrderFeeReview` 保留当前费用摘要和审计历史的只读能力；状态只按订单是否锁定投影为 `APPROVED/UNSUBMITTED`，不可从旧持久化状态恢复独立审批。
- `GetOrderFeeReview.fees` 一次返回全部当前有效费用，和 `BuildFeeReviewSnapshot` 同用 `biz.IsCurrentFee`：排除 `DECREASE` 及已被替换的行，保留已建账行；无分页，不得在前端截取或循环翻页拼接。
- `OrderFee` 返回逐费 `can_edit/can_delete/can_bill/can_correct/has_pending_change/blocked_reasons`；前端消费能力，不能把整票摘要能力替代逐费检查。

## 3. 人工审核与普通费用

- 审核资格是同公司、目标品类的有效 `business.order.<type>.lock` grant；同一角色同时持有该品类 read/update/fee.read。用户、成员、角色及公司均须有效，不跨角色拼接资格；允许有资格者自审。
- 事务内按 User → Membership → Role → 排序后的完整 Order 集合 → 子资源取锁，并在权威锁内重验权限、版本、费用快照和状态。
- 订单完结后仍可审核并锁定；审核不要求费用尚未建账，也不改变完结或财务进度。按钮资格与锁内执行均不得以 `closure_status=CLOSED` 阻断审核，完结不冻结内容，完结且审核锁定才是最终状态；普通费用仍独立校验人工锁定和账单占用。
- 普通新增要求订单 ACTIVE、未审核锁定并具备 create（OPEN/CLOSED 均允许）；修改与删除再要求当前有效费用没有有效账单关联，并分别校验 update/delete。
- 有效账单关联为活动账单行，包含 DRAFT 账单；账单不再有取消状态，删除即物理消失。账单创建成功即禁止改费，不等待确认、开票或核销。
- 订单锁定后的新增、替换、调减、作废一律走费用更正申请；补审前正式费用及利润不变。解锁不释放账单占用。
- 已确认/已支付提成不再冻结整票费用；普通增改删必须在同事务执行经济重算及差额调整，保留已发事实。

## 4. 分批建账与七状态

- 建账不要求订单或整票费用先审核；可先建 A 供应商账单，再录 B 供应商费用。锁定订单的正式费用继续允许建账、收付、核销及对冲。
- 选中费用须为当前正式、需要账务处理的费用，无有效账单占用，且自身没有 PENDING 更正申请。某票的无关费用及 ADD 申请都不阻塞其他正式费建账。
- 单张、批量及费用台账三个入口复用相同服务端准入，并保留公司、方向、币种、结算单位、账户与整批原子性校验。
- 财务进度为账单关联的只读投影：账单未建立、未开票未付款、已开票未付款、未开票已付款、已开票部分付款、未开票部分付款、已开票已付款。纯对冲不算付款，有实际收付款核销后按对冲后的剩余余额判断是否付清；开票只取有效发票，完整口径见 [账单付款进度](./finance-bill-currency.md)。不新增手工费用状态机。
- 回退使用现有发票取消/红冲、反核销、取消/反对冲、账单删除，全部依实际依赖及权限办理；不能手改投影状态。

## 5. 错误与前端

| 场景 | 必须行为 |
| --- | --- |
| 审核明细加载中、失败或 `contentVersion` 与锁快照不一致 | 禁止提交，提供重试或重新加载审核快照入口 |
| 审核期间费用内容或订单版本变化 | 409，无部分写入；刷新审核快照及明细后再确认 |
| 亏损且未填写 `comment` | 正常审核；权限、状态、版本与指纹仍在锁内重验 |
| 订单锁定后普通改费 | 拒绝，提示申请补录补审 |
| 源费仍有有效账单 | 拒绝修改、删除、提交/批准更正，提示先回退 |
| 自身有待审更正 | 原费不可建账，无关费用继续办理 |
| 用户撤权、停用或不属于目标公司/品类 | 拒绝审核或补审，无部分写入 |

页面只展示未审核/已审核锁定；费用台账筛选使用 `order_locked`，订单列表复用 `is_locked`。
审核弹窗在汇总下逐笔展示全部应收和应付，至少包含费用名称、结算单位、计费单位、数量、单价、币种、金额、汇率、折本币金额、税务信息和备注；金额使用 `formatAmount`，数量、单价及比率使用 `trimDecimal`，长文本可完整阅读。
旧整票提交、撤回、批量审核、单独补录写入口不再出现。写入成功后刷新锁、费用、申请和财务缓存；失败保留本次审核快照及幂等键供重试。

## 6. 必须验证

真实 PostgreSQL 验证未锁/已锁 × 未建账/DRAFT/CONFIRMED、分供应商建账、锁后建账、逐源费待审占用、
审核/编辑与建账/编辑竞争、撤权及故障回滚；亏损空意见审核成功且固化费用快照，错误版本/指纹仍拒绝；SKIP 不算通过。
前端验证全部应收/应付行和完整业务字段、无意见输入、亏损无意见可提交、明细加载失败及版本变化阻断、失败重试的幂等键与快照一致；另保留逐费能力、delete-only 权限、公司切换迟到响应及七状态一致性。结清、建账、核销/对冲、删除最后未建账费用均不得自动审核锁单。

## 7. 正常、基准与错误示例

- 正常：订单亏损，审核人核对全部应收和应付后直接确认，锁记录保存当时的费用与利润快照。
- 基准：没有费用时展示空明细，成功读到的费用版本一致后才允许确认。
- 错误：只展示利润合计或仅前若干行费用；明细未加载完成便允许提交；亏损时重新要求填写意见。

```text
错误：只读 lock-state 的汇总，要求填写亏损意见后提交。
正确：完整读取 fee-review 的 fees，核对 contentVersion 与锁快照一致，
      使用该快照的订单/费用版本、指纹和幂等键确认；comment 可省略。
```

## 订单费用税率更改权限

- 权限码 `system.finance.order_fee.tax_rate.edit`（「订单费用税率更改权限」，依赖费用设置读取），与汇率覆盖权限分离；服务层以 `HasPermissionInScope` 的 bool 传入 `OrderFeeUsecase.Add/Update`。
- `AddFeeRequest.tax_rate` / `UpdateFeeRequest.tax_rate` 为显式税率（0-100）。只有「与目录税率（新增）或与费用当前税率（修改）不同」才算更改，无权返回 403 `ORDER_FEE_TAX_RATE_FORBIDDEN`；值相同不要求授权。
- 仅未建账费用可改；已建账（含草稿账单）仍返回 `ORDER_FEE_BILL_OCCUPIED`，走费用更正，补录路径行为不变。
- 税率取值：显式税率优先；未提交时若费用设置未变更则保持已存税率，仅费用设置变更才取目录税率，目录不得覆盖显式或已存税率。
- 税率变化后重算未税/税额/本币并经 `reconcileOrdinaryFeeEconomics` 重算提成；修改写审计 `fee.tax_rate_before/after`，新增写 `fee.tax_rate_changed`，操作者为审计 UserID。
- `OrderFee` 与 `FeeLedgerItem` 新增只读计算字段 `base_currency_net_amount`，由 `OrderFee.BaseCurrencyNetAmount()`（即 `CommissionNetBase`）统一计算，不持久化；`base_currency_amount` 恒有值，故不使用 optional。

## 整表保存（SaveOrderFees）

- `POST /api/v1/orders/{order_id}/fees:save`：按单侧（应收或应付）一次提交新增与修改，不含删除、不连带另一侧；调用方只提交有改动的行。接入规则为 `fee.update`，服务端再按订单品类分别校验新增行 `fee.create`、修改行 `fee.update`，并沿用汇率覆盖与税率更改权限。
- 单事务：订单锁（审核锁与业务门禁）→ 目标费用行按主键升序 `FOR UPDATE` → 逐行完整复核（版本、账单占用、受保护更正、方向、引用）→ 全部通过才写。任一行失败整体回滚。
- 手工汇率覆盖的币种集合在事务内按「本次提交后的整单费用集合」判定（已落库当前有效费用，提交行取代同 ID 行并并入新增行），不读事务外数据。
- 一次提交订单 `fee_content_version` 只 +1，提成经济重算只调用一次；每个变更费用各自 `version+1` 并写审计（`fee.save=true`）。响应返回本侧当前有效费用与保存后的订单费用内容版本。
- 幂等：新增行幂等键 = `sha256(request_key:client_row_id)` 十六进制，复用 `orderfee_order_id_idempotency_key`。全部新增行已存在且意图一致、全部修改行已处于目标内容（版本 expected+1 且字段一致）→ 返回当前状态且 `replayed=true`；部分满足 → 409（具体行意图/版本冲突优先，否则 `ORDER_FEE_SAVE_PARTIALLY_APPLIED`），不重复新增。
- 行级错误：metadata 带 `client_row_id`、`field`、`reason`；多行同时出错时 HTTP 语义取第一条，`row_errors` 以 JSON 数组列出全部。文案不拼费用 ID。

- 保存准备可能先于订单行锁：新增费用、改币种或显式覆盖汇率的行，拿到订单锁后必须用 `validatePreparedFeeRateDay` 复核准备时的 `exchange_rate_date` 与当前出口 ETD／进口 ETA 取值日一致；不一致返回冲突并整体回滚，防止并发改期后插入旧日期汇率。单行 Add/Update 与整表 Save 使用相同判定；未重取汇率的已有手工/历史快照不因此被拒绝。回归见 `order_fee_save_rate_date_integration_test.go`。
- 前端校验、提交与成功刷新期间仅冻结正在保存的一侧输入及新增/移除，另一侧仍可编辑；禁止保存成功刷新覆盖请求发出后的新输入。费用被外部审核锁定后，已有未保存输入仍保持离开保护，不因编辑能力消失清除 dirty。
