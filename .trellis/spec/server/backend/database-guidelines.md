# 数据库规范（Ent / PostgreSQL / 事务 / 并发）

## Schema 与迁移

- PostgreSQL Schema 以 Ent Schema（`server/internal/data/ent/schema/`）为真相源。
- 生产变更必须生成迁移并随代码提交。`roncin-ctl init`、`release` 和 `migrate` 默认严格执行内嵌的正式迁移，并在迁移后幂等同步权限目录。 [运维手册](../../../../docs/roncin-ctl-guide.md)
- 禁止在业务代码散落手写 SQL；确有必要时集中封装在 `internal/data` 并说明原因。
- 唯一性靠数据库唯一索引兜底，不用先查后插。

### 地点引用的集合校验

- 订单起运、目的、卸货和中转字段可引用同一港口或机场。引用有效性校验须按唯一 ID
  集合查询和计数，不能拿 SQL `IN` 返回的唯一记录数与包含重复值的字段引用数量比较。
  集合校验不替代业务规则：空运主单仍要求起运机场与目的机场不同，其他字段重复不应
  因引用计数而误拒绝；不能为验证去重而删除已有空运规则。
- 去重只作用于验证所需的集合，保留原订单各字段的值与位置；不能为绕过校验改写地点，
  也不能把此规则套到货物分类、人员角色等业务明确不允许重复的输入列表。
- 缺失或停用地点仍按现有写入规则拒绝，错误应说明是港口/机场引用无效，不以通用
  「订单字段不合法」要求业务人员猜测。去重不能掩盖混入的无效 ID。
- 回归覆盖两个字段同 ID、四字段同 ID、多个不同有效地点、重复有效地点夹带缺失或停用
  地点，以及无修改保存；使用正式迁移的独立 PostgreSQL 集成验证真实 `IN` 计数行为。

### 默认编号规则的数据修正

1. **适用场景**：变更默认启用状态并补齐已有组织时，区分系统默认与管理员配置。
2. **入口**：`20261020140000_repair_default_invoice_number_rules.sql`；人工修改依据为
   `audit_logs.action = 'number_rule.update'`、`result = 'success'`、相同
   `organization_id` 及 `details ->> 'number_rule.id' = number_rules.id::text`。
3. **契约**：只启用匹配旧默认参数且没有成功修改审计的关闭规则；保留自定义配置、
   已启用规则及人工关闭。`created_at = updated_at` 不能证明是否人工修改：正式
   历史迁移会更新 `updated_at`，Ent 的两列默认值也分别调用 `time.Now()`。
4. **校验矩阵**：历史迁移更新过时间 / 创建相差微秒 → 启用；同组织成功修改审计
   → 保留关闭；失败审计 / 其他组织审计 → 不阻止启用；自定义参数 → 保留原样。
5. **示例**：旧默认规则被正式迁移改过时间属于正常修正目标；管理员主动关闭属于
   保留目标；仅凭两个时间戳不相等跳过默认规则属于错误实现。
6. **必需验证**：在正式 SQL 前态构造上述数据并运行完整后续迁移，断言启用状态、
   编号参数、非目标行时间戳及重复执行不再写入；范本为
   `invoice_number_rule_migration_integration_test.go`。
7. **错误与正确**：错误是 `AND created_at = updated_at`；正确是默认参数过滤配合
   组织和规则 ID 精确匹配的成功修改审计 `NOT EXISTS`。

### 同列索引改为部分唯一索引的迁移验收

- 对已确认存在 Ent 生成索引与正式迁移索引并存的开发库，修改索引谓词时须显式
  移除这两种旧索引，再按当前 Ent Schema 建立唯一的新索引；仅改名创建会留下
  无条件唯一约束，仍然拒绝应由谓词排除的记录。
- 正式迁移链必然存在的索引使用严格 `DROP INDEX`；本机实际确认的额外生成索引
  可在该次结构归一迁移中按明确名称 `DROP INDEX IF EXISTS`，不得据此添加通用回退。
- 同时验证空 Schema 的完整迁移链，以及旧迁移前态加已确认额外索引的升级路径；
  后者直接构造索引，不调用 `Schema.Create`。迁移重复执行后须只有一个目标部分
  唯一索引且只记录一次 revision。范本：`fee_correction_integration_test.go`。

## Scenario：正式 CHECK 与 Ent Schema 同源

### 1. Scope / Trigger

- 正式 PostgreSQL 迁移新增、删除或修改 `CHECK` 约束时适用。
- `field.Enum(...)`、`field.Int64(...).Positive()` 等 Go 侧声明不能替代数据库
  `CHECK` 的真相源声明；凡迁移中要求数据库强制执行的条件，都必须在 Ent Schema
  同步声明。

### 2. Signatures

- Ent 表级约束：
  `Annotations() []schema.Annotation { return []schema.Annotation{entsql.Checks(...)}}`。
- 正式迁移：`ALTER TABLE ... ADD CONSTRAINT <stable_name> CHECK (...)` 或建表内同名
  `CONSTRAINT`。
- 生成验证对象：`server/internal/data/ent/migrate.<Table>.Annotation.Checks`。

### 3. Contracts

- Ent 注解、生成的 `ent/migrate/schema.go` 与正式 SQL 迁移必须使用相同的稳定约束名
  和等价表达式。
- Ent 可空外键默认可能生成为 `ON DELETE SET NULL`；正式迁移要求保留历史引用为
  `NO ACTION` 时，必须在实际拥有关系定义的 `edge.To(...).Annotations(entsql.OnDelete(entsql.NoAction))`
  一侧声明，并断言生成元数据中的 `ForeignKey.OnDelete`。只在对应 `edge.From(...).Ref(...)`
  一侧添加注解不能证明生成结果生效。
- 生产迁移由 `roncin-ctl` 执行。Ent 注解用于保持 Schema 真相源完整，
  防止开发期 `Schema.Create` 或后续差异生成把正式约束识别为漂移。
- 生成文件只能通过 `go -C server generate ./...` 更新，不得手改。

### 4. Validation & Error Matrix

| 条件 | 行为 |
|------|------|
| SQL 有 CHECK，Ent Schema 没有 | 阻断提交；补 Ent 注解和生成元数据测试 |
| Ent 与 SQL 约束名不同 | 阻断提交；统一稳定名称，避免被识别成删除再重建 |
| Ent 与 SQL 表达式语义不同 | 阻断提交；以已批准的业务约束修正两处 |
| 生成后 `Annotation.Checks` 缺项 | 生成/测试失败，不得手改 `ent/migrate/schema.go` |
| 开发库迁移后 `pg_constraint` 缺项 | 数据库验收失败，不得只凭 Go 测试宣告完成 |

### 5. Good / Base / Bad Cases

- Good：迁移与 `entsql.Checks` 都声明 `file_size > 0`，测试断言生成表注解中存在同名
  约束，并在空库迁移后查询 `pg_constraint`。
- Base：纯应用层格式校验无需数据库强制时，不额外添加推测性的 CHECK。
- Bad：只在 SQL 迁移写 CHECK，认为 `field.Enum` 会自动让后续 Schema 同步保留它。

### 6. Tests Required

- 生成元数据测试：断言表名、约束名和完整表达式。
- 空 PostgreSQL Schema 迁移测试：断言 `pg_constraint` 中约束存在且迁移 revision/checksum
  正确。
- 生成幂等：重跑 `go -C server generate ./...` 后 tracked/untracked 内容指纹不变。

### 7. Wrong vs Correct

#### Wrong

```go
// 正式迁移有 CHECK，但 Ent 真相源没有对应声明。
field.Enum("result_role").Values("ORIGINAL", "CREATED")
```

#### Correct

```go
func (SeaOrderSplitResult) Annotations() []schema.Annotation {
	return []schema.Annotation{entsql.Checks(map[string]string{
		"sea_order_split_results_result_role_check":
			"result_role IN ('ORIGINAL', 'CREATED')",
	})}
}
```

#### Wrong（可空外键删除策略声明在非拥有侧）

```go
edge.From("master_bill", SeaMasterBill.Type).
	Ref("lock_records").
	Field("master_bill_id").
	Annotations(entsql.OnDelete(entsql.NoAction))
```

#### Correct（在拥有关系定义的反向边声明并验证生成结果）

```go
edge.To("lock_records", OrderLockRecord.Type).
	Annotations(entsql.OnDelete(entsql.NoAction))

// 生成后必须断言对应 ForeignKey.OnDelete == schema.NoAction。
```

### Common Mistake：`field.Enum` 扩展新值但不同步既有 CHECK 值集

**Symptom**：本地/开发库一切正常；冷启动库（集成、生产按迁移链初始化）写入新
枚举值时报 `CHECK constraint violation`，且写入发生在业务事务内时整体回滚。

**Cause**：`field.Enum` 只是 Go 侧类型声明，varchar 列没有 DDL 变化。若该列在
历史迁移中已有同名 `CHECK (... IN (...))` 约束（如
`notification_deliveries_template_check`），扩展枚举值后旧 CHECK 值集不变，
新值必然被拒。开发库若因建库漂移缺少该 CHECK，问题会被完全掩盖，只有
冷启动库暴露。本仓库已连续两次踩中：`EXCHANGE_RATE_WEEKLY_REMINDER`
（只加枚举未动 CHECK）、`FEE_SUPPLEMENT_APPROVAL_PENDING` /
`COMMISSION_DECREASE_SUGGESTED`；修复范本
`server/migrations/20260918093000_notification_delivery_template_check.sql`。

**Prevention**：改动任何 `field.Enum` 前先查迁移链中该列是否已有 CHECK：

```bash
grep -rn "ADD CONSTRAINT" server/migrations | grep <列名>
```

命中则四件事缺一不可：①新增迁移 `DROP CONSTRAINT` + `ADD CONSTRAINT`
扩展值集（新迁移禁用 `IF EXISTS`）；②Ent Schema 同名 `entsql.Checks`
同步完整值集；③元数据测试断言完整表达式；④冷启动集成库实测新值可写入。

## 事务统一封装（`internal/data/transaction.go`）

所有事务必须走统一封装，禁止手写 `db.Tx` + `Rollback`/`Commit` 模板，禁止
混用 `sqlDB.BeginTx` 原生事务：

```go
// 单仓储事务：封装内部负责 Begin / 出错自动 Rollback / panic 安全回滚 / 成功 Commit
err := r.data.WithTx(ctx, func(tx *ent.Tx) error { ... })

// 跨仓储共享事务：biz.Transactor 建立，回调内取得 txCtx，多仓储同事务读写
err := r.transactor.WithinTransaction(ctx, func(txCtx context.Context) error { ... })
```

- 嵌套 `WithinTransaction` / `WithTx` 自动合并到外层事务。
- 事务结束后再用 `txCtx` 会返回业务错误，不会静默开新事务。
- **仓储取得 Ent 客户端必须经由 `Data.client(ctx)`**，直连 `d.db` 会静默落到
  共享事务之外。事务内参与的读取按并发要求加 `ForShare`。
- `withSQLTx` 原生 SQL 事务不加入共享事务：`txCtx` 回调内禁止调用走原生事务
  的仓储方法。共享事务回调只做校验与写入，完整业务响应在提交后用普通上下文
  重读（范本：`internal/biz/finance_bill.go` 的 `Create`）；回调错误必须原样
  外传，不得吞掉后继续提交。

- 费用台账列表和整单详情要组合多条 SELECT 的账单、核销与对冲事实，入口统一
  通过 `Data.withReadSnapshot(ctx, fn)` 使用只读 `REPEATABLE READ` 快照；回调内
  仍经 `Data.client(snapshotCtx)` 查询。普通 `WithTx` 的默认隔离级别不能保证
  多次读取一致，禁止只给最后的金额投影包事务。快照内嵌套读取复用外层，普通
  写事务内调用及已结束快照上下文显式拒绝；写操作提交后再读完整响应。
  并发回归须在首次加载关联后提交删除账单、删除核销或对冲等动作，验证当前响应
  保持同一快照且后续请求读到最新状态，不能靠固定等待或自动重试掩盖不一致。

## 并发修改防护：「悲观锁 + 乐观锁」双层模式

范本：`internal/data/order_write_draft.go` 的 `UpdateDraft`
（`server/internal/data/order_write_draft.go`）：

```go
err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
    existing, queryErr := tx.Order.Query().
        Where(orderent.IDEQ(id), orderent.OrganizationIDEQ(organizationID)).
        ForUpdate().Only(ctx)                       // 1. 悲观锁锁定目标行
    if queryErr != nil {
        return mapEntError(queryErr, biz.ErrOrderNotFound, nil)
    }
    if err := ensureOrderBusinessEditable(ctx, tx, existing); err != nil {
        return err                                  // 2. 统一内容门禁：未退关、未审核锁定；完结本身不冻结内容
    }
    if existing.Version != expectedVersion {        // 3. 乐观锁版本比对
        return biz.ErrOrderStatusConflict           //    → HTTP 409「已被更新，请刷新后重试」
    }
    // ...校验引用...
    update := existing.Update().
        SetVersion(existing.Version + 1).           // 4. 版本号 +1；主流程状态不限制内容编辑
        ...
})
```

订单内容编辑资格不按 `flow_status` 裁剪：`DRAFT`、`BOOKED` 及后续合法主流程状态
在 `termination_status = ACTIVE` 且未业务锁定时均可更新，`closure_status=OPEN/CLOSED` 均不阻断；完结后仍可修改，审核锁定后才冻结。
主单身份/航程仍需通过真实下游事实、共享成员与版本校验，但不得把主流程状态本身当作
下游事实或恢复一套“仅草稿可编辑”的重复门禁。

按实体分层取舍：

| 场景 | 防护 |
|------|------|
| 多人协作编辑（订单、账单、结算等） | `version` 字段 + `expectedVersion` 校验 + `ForUpdate` |
| 状态流转、号码分配等原子操作 | `ForUpdate` + 状态检查 |
| 低频单人维护的主数据 | 可不加版本检测 |

新增实体判定不清时，先向用户确认。

- 多行加锁必须先按主键排序再 `ForUpdate()`，固定加锁顺序防死锁。
- 同一事务内后续需要对某行 `FOR UPDATE` 时，首次读取禁止先 `FOR SHARE` 再升级：
  两个并发事务可同持共享锁互等升级形成死锁；应从入口即 `FOR UPDATE` 串行化
  （范本：`GetGenerationContext` 在事务上下文对核销单直接 `ForUpdate`）。
- 驱动错误用 `ent.IsConstraintError` 统一判断并映射为业务错误。

## 写入口校验读与读-改-写的锁内执行

写入口对关联实体的校验读放在事务内、防护锁**之后**执行，不采用
「锁外预检、锁内直写」结构：

- 普通独占实际箱与订单运输类型须双向守约：`orderContainerRepo.Add/Update` 使用
  Order `ForUpdate` 返回的权威行检查 FCL；`orderRepo.UpdateDraft` 在订单锁与版本
  检查通过后、业务写入前检查非 FCL 目标是否已有普通箱，存在则返回
  `ErrOrderContainerShipmentType`。旧锁外 `HasContainers` 不作为独立权威入口。
  共享箱不属于该谓词，删除普通箱不增加 FCL 门禁；不靠新增箱递增父版本代替锁后复核。
  并发验证须控制“加箱先完成”和“切拼箱先完成”两个顺序，通过真实锁等待探针确定时序，
  不能用固定 sleep 或单边预检证明安全。

- 范本：`internal/data/order_fee.go` 的 `Add`/`Update`/`Transition`/`Remove`。
  订单存在性由 `lockOrderForFeeMutation` 在 `FOR UPDATE` 后确认；结算方、币种
  等引用校验用 `tx.*` 在锁后读取。锁外预检读存在两个问题：看不到同一共享事务
  前序步骤写入的未提交数据；「校验通过 → 拿锁写入」之间引用行可被并发改动。
- 删除锁外预检不改变用户可见错误：未命中映射统一由事务内
  `mapEntError(..., biz.ErrOrderFeeNotFound, nil)` 承接（订单未找到由
  `lockOrderForFeeMutation` 报出，与原锁外预检同码）。
- 配置型读-改-写（读列表 → 内存计算 → 整体写回）必须 `WithTx` + 目标行
  `ForUpdate`，且**先锁后读**权威数据。范本：`reference_data.go` 的
  `SetCurrencyEnabled` 分公司路径——先锁组织行，再从锁定的行读
  `enabled_currencies` 计算新列表；系统工作台路径为单行原子更新，无需额外加锁。
  先读后锁等于没锁：读到的仍是旧快照。
- 锁互斥行为无法用 sqlmock 单测覆盖；此类改动的并发回归依赖
  `RONCIN_INTEGRATION_DATABASE_SOURCE` 集成环境，至少在审查时人工核对
  「加锁语句先于权威读取语句」的先后顺序。

> **Warning**：`WithTx` 回调收到的 `ctx` 不携带事务标识。回调内经
> `client(ctx)` 取客户端的辅助方法会落到连接池，仅当外层存在
> `WithinTransaction` 时才并入事务。回调内需要事务内读时直接用 `tx` 查询，
> 或给辅助函数增加 client 参数由调用方显式传入（范本：
> `lockOrderForFeeMutation`、`ensureOrderBusinessEditable`）。

#### Wrong

```go
// 锁外预检引用实体，锁内只做写入：预检读不到共享事务未提交数据，且存在校验空窗
party, err := r.settlementParty(ctx, organizationID, input.SettlementPartyID)
if err != nil {
    return nil, err
}
err = r.data.WithTx(ctx, func(tx *ent.Tx) error {
    if lockErr := lockOrderForFeeMutation(ctx, tx, organizationID, orderID); lockErr != nil {
        return lockErr
    }
    _, createErr := tx.OrderFee.Create()...Save(ctx)
    return createErr
})
```

#### Correct

```go
err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
    if lockErr := lockOrderForFeeMutation(ctx, tx, organizationID, orderID); lockErr != nil {
        return lockErr
    }
    party, queryErr := tx.Partner.Query().
        Where(partnerent.IDEQ(input.SettlementPartyID), partnerent.OrganizationIDEQ(organizationID), partnerent.EnabledEQ(true)).
        Only(ctx) // 锁后用 tx 校验，未命中映射业务错误
    if queryErr != nil {
        return mapEntError(queryErr, biz.ErrOrderFeePartyInvalid, nil)
    }
    _, createErr := tx.OrderFee.Create()...Save(ctx)
    return createErr
})
```

#### Wrong（读-改-写先读后锁）

```go
org, _ := client.Organization.Query().Where(organizationent.IDEQ(orgID)).Only(ctx) // 未加锁先读
locked, _ := tx.Organization.Query().Where(organizationent.IDEQ(orgID)).ForUpdate().Only(ctx)
// 用 org（旧快照）计算 → 并发切换互相覆盖，锁形同虚设
```

#### Correct

```go
locked, orgErr := tx.Organization.Query().Where(organizationent.IDEQ(orgID)).ForUpdate().Only(ctx)
current := locked.EnabledCurrencies // 从锁定行读取权威列表后再计算
```

## 列表分页约定

- 常规列表 `pageSize` 上限统一 **200**，默认值按接口交互需要设置；禁止出现
  `100`、`500` 等不一致上限。
- 复用 `internal/biz` 的公共常量与校验函数：`page >= 1` 且
  `1 <= pageSize <= 200`，并补边界测试。
- 选择器类查询支持服务端 `keyword` 过滤；keyword 必须覆盖业务代码、中英文
  名称、别名（若有）、无声调全拼及拼音首字母；新增可搜索中文实体时同步维护
  拼音检索键、索引与历史回填。

## Ent 可空字段的互斥更新

- 适用场景：目标记录可空字段需要随权威来源同步，特别是改配的地点与日期投影。
- 调用契约：`SetOriginLocationID(id)` 与 `ClearOriginLocationID()` 二选一；日期的 `SetEtd(value)` / `ClearEtd()` 同理。
- 本仓库生成的 Mutation 同时记录 Set 与 Clear；`ClearX().SetNillableX(value)` 不保证后者覆盖前者。非空值会使 PostgreSQL 收到重复列赋值并报 `SQLSTATE 42601`，整体事务回滚。
- 正确：目标非空时只 Set，目标为空时只 Clear。基础场景为无地点/日期的目标；不得通过保留旧值隐藏目标空值。
- 验证：真实 PostgreSQL 必须分别覆盖空值清除与非空赋值，并断言持久化字段和事务原子性；只验证空值不能发现 Clear+Set 的生成 SQL 缺陷。
- 回归入口：`TestSeaOrderSplitAndReassignment_PostgresIntegration/DIRECT拆票阻断与整票改配成功`。
- 同类主数据更新同样适用：客商常用单证预设的 Party 联系资料及 Text 内容/编码/备注更新复用 `setOptionalString`，每列只能 Set 或 Clear。回归 `TestPartnerShippingPresetOptionalUpdatePostgres` 覆盖发货人、唛头和 HS 编码非空更新及清空；不能只验证默认切换时的空字段。

```go
// 错误：非空来源同时产生清空与赋值。
update.ClearOriginLocationID().SetNillableOriginLocationID(target.OriginLocationID)
// 正确：每次更新只声明一种意图。
if target.OriginLocationID != nil {
    update.SetOriginLocationID(*target.OriginLocationID)
} else {
    update.ClearOriginLocationID()
}
```
