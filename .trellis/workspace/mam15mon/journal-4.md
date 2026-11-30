# Journal - mam15mon (Part 4)

> Continuation from `journal-3.md` (archived at ~2000 lines)
> Started: 2026-11-17

---



## Session 218: 退役订单集运跨境模式与自拼汇总
<!-- trellis-session: v=2 fp=a46451b943a68ef0 -->

**Date**: 2026-11-17
**Task**: 退役订单集运跨境模式与自拼汇总
**Branch**: `codex/retire-shipment-mode`

### Summary

删除四类订单模式字段/UI/API/存储及自拼汇总专用投影，费用标题统一；保留普通运输与主分单。标准门禁和定向PG通过，扩展真库20项基线失败已逐项复现留档。

### Main Changes

- 模式字段、默认值、读写映射、拆票复制和幂等指纹项全链路删除；Proto/Ent/OpenAPI/客户端同步生成并新增正式删列迁移
- 移除自拼汇总入口/RPC/专用类型，保留普通拼箱、共享主单和财务；费用统一显示费用明细
- 历史迁移快照按被测正式前缀验证后再升级完整链，保留原断言

### Git Commits

| Hash | Message |
|------|---------|
| `34216cbd` | refactor: 退役订单集运跨境模式与自拼汇总 |
| `f6f40f1c` | test: 按历史时点验证退役迁移并记录基线失败 |

### Testing

- [OK] check:web分支通过：3009 PASS、11既有SKIP；check:server标准配置通过（默认集成SKIP不计真库验收）
- [OK] 定向真实库：新迁移2 PASS、历史升级修正2 PASS、生命周期/幂等20项含子用例PASS，0 SKIP
- [OK] 扩展PG整包未通过：本次相关2项已修，另20顶层失败全部在实现前4c05c13a基线复现，详任务research/baseline-failures.md
- [OK] 临时验证数据库/角色/凭据均清理，开发库未改；未执行真实HTTP脚本或浏览器业务验收

### Status

[OK] **Completed**

### Next Steps

- 随正常迁移流程应用20261117100000_retire_order_shipment_mode.sql；基线既有测试问题留档待后续处理


## Session 219: 账单五态筛选与无票核销限制交付
<!-- trellis-session: v=2 fp=68cd8bf42f01eb70 -->

**Date**: 2026-11-18
**Task**: 账单五态筛选与无票核销限制交付
**Branch**: `codex/bill-business-status-alignment`

### Summary

完成账单五态服务端投影与多选筛选，列表、详情、汇总、CSV同源；候选及锁内禁止完全未开票核销，部分票和免票仍可，建账同次输入保护与原子回滚一致。相关PG专项、类型检查、独立审查、真实应收应付与USD/EUR API闭环、浏览器多选和完整海运财务E2E通过。check:fast服务端通过，前端20例失败已在修改前基线4文件复现；全data PG扫描有范围外旧夹具失败并15分钟超时，均未宣称全量通过。临时隔离运行区、服务和凭据缓存已清理。

### Git Commits

| Hash | Message |
|------|---------|
| `1c054567` | feat(finance): 对齐账单五态筛选并限制无票核销 |
| `89d37d68` | fix(finance): 同步账单详情五态并完成流程验收 |

### Status

[OK] **Completed**


## Session 220: 统一 TagsView 页签草稿生命周期
<!-- trellis-session: v=2 fp=dfdf053980d91a00 -->

**Date**: 2026-11-18
**Task**: 统一 TagsView 页签草稿生命周期
**Branch**: `codex/tagsview-draft-lifecycle`

### Summary

业务页签切换保留草稿，关闭经确认清理，Chrome 前后台草稿使用原生离开提示。真实 Chrome 验收及 188 项定向测试通过，全量提成台账 5 项在改动基线复现。

### Git Commits

| Hash | Message |
|------|---------|
| `f5bbb02d` | feat(web): 按 TagsView 页签统一管理表单草稿 |

### Status

[OK] **Completed**


## Session 221: 账期与到期日收口：规划、复核与归档
<!-- trellis-session: v=2 fp=d33b8315808db84f -->

**Date**: 2026-11-19
**Task**: 账期与到期日收口：规划、复核与归档
**Branch**: `codex/tagsview-draft-lifecycle`

### Summary

规划父任务与两个子任务：账单汇率与到期日在建账后固定，增减费用和编辑都不再改动；客户结算规则收口为每个客户角色一条收款约定（未约定/现结/N 天 + 本币信用额度），附额度币种守卫迁移与只读盘点脚本。按评审补齐编辑沿用汇率、散客按最终到期日预警、迁移币种守卫，并按往来单位只属于公司简化守卫。实现由另一会话完成；复核到期日实现的代码与测试覆盖，按实现报告记录验收；check:fast 的既有失败与本任务无关。三个任务以 --skip-branch-validation 归档（直接提交 main，无 PR）。

### Git Commits

| Hash | Message |
|------|---------|
| `2f5568ad` | docs: 规划账期与到期日收口任务 |
| `24fef7ea` | docs: 补充账期与到期日收口规划的三处遗漏 |
| `072260be` | docs: 按组织约束调整收款约定迁移测试场景 |
| `53cb70e0` | docs: 收款约定迁移守卫直接取往来单位所属公司本币 |
| `33dfdc75` | fix(finance): 账单汇率与到期日建账后固定，增减费用和编辑不再改动 |
| `1f0b52ea` | feat(web): 建账与编辑账单可确认并直接指定到期日 |
| `f2806a9f` | refactor(partner): 客户结算规则收口为单条收款约定 |
| `8bc3d29d` | refactor(web): 客户档案只维护收款期限与信用额度 |
| `92ce5a61` | test(partner): 记录收款约定验收并清理旧测试命名 |

### Status

[OK] **Completed**


## Session 222: 账单物理删除、财务台账统一与全站弹窗/提示收纳
<!-- trellis-session: v=2 fp=cf44fdfa039c5e9e -->

**Date**: 2026-11-20
**Task**: 账单物理删除、财务台账统一与全站弹窗/提示收纳
**Branch**: `main`

### Summary

账单取消改为物理删除（迁移删除存量已取消账单），列表删除置灰并悬停说明原因，开票/收付/核销/对冲/提成操作列统一；提成台账接入公共模板并补服务端筛选合计；合计栏省略与原币相同的折合；全站 26 处抽屉改为统一 BusinessModal 并由架构检查禁止新增；阻断原因与说明从提示条收进置灰按钮悬停或 ⓘ（HintTip/ReasonButton）。未跑全量门禁（用户要求），internal/data 有与本次无关的既有集成测试失败。

### Git Commits

| Hash | Message |
|------|---------|
| `b36287c9` | docs: 更新账单删除与抽屉改弹窗任务的验收记录 |
| `e27250f8` | feat(web): 工作台、订单、系统管理等界面的阻断原因与说明收进悬停提示 |
| `b68db0c2` | feat(web): 财务界面的阻断原因与说明收进悬停提示 |
| `f9bd3cba` | refactor(web): 订单与客商抽屉改为统一业务弹窗，禁止新增抽屉 |
| `78706c5f` | refactor(web): 工作台抽屉改为统一业务弹窗 |
| `79c09979` | refactor(web): 财务抽屉改为统一业务弹窗 |
| `fae7ad6b` | docs: 全站抽屉统一改为弹窗的任务规划 |
| `84f1357a` | fix(web): 财务合计栏折本币与原币相同时不重复显示折合 |
| `3087fe95` | feat: 提成台账接入公共台账模板，补齐指标卡与筛选合计 |
| `c9ff6c45` | feat(web): 统一收付、核销、对冲、提成页的操作列与详情样式 |
| `79d9414b` | feat: 开票记录操作置灰提示并整理列表、详情与修订界面 |
| `66d8b0d5` | docs: 同步账单物理删除的规范与任务记录 |
| `a40c70fa` | feat: 账单取消改为物理删除并提示不可删除原因 |
| `bc8864cc` | docs: 账单取消改为物理删除的任务规划 |
| `7b5877f9` | test(web): 提成台账替身表格渲染工具栏按钮 |
| `970570c0` | feat(web): 全站备注统一为折叠备注输入 |
| `f0a7767d` | fix(web): 带入费用直接建账时不显示批量建账步骤条 |
| `932b29d3` | fix(web): 批量建账步骤条并入标题行并预留滚动条槽位 |

### Status

[OK] **Completed**


## Session 223: 财务单据去草稿与月度累计提成
<!-- trellis-session: v=2 fp=97c7dee9ac23fff2 -->

**Date**: 2026-11-20
**Task**: 财务单据去草稿与月度累计提成
**Branch**: `main`

### Summary

收付款与对冲提交即生效，核销和对冲按每张账单的结算顺序倒序删除，收付款流水用核销引用判定删除。提成按累计应得减已申请，保留审批和发放。按用户授权重建本地开发库，载入四条迁移与演示数据。行政区划同步超时，恢复了 3,095 条同源参考字典。

### Git Commits

| Hash | Message |
|------|---------|
| `ec718917` | feat: 增加按方案累计计算订单提成 |
| `94076b62` | feat: 财务单据提交即生效并改用月度累计提成 |
| `7cacd601` | test: 开票抬头失败重试前等待提交结束 |

### Testing

- [OK] 全量门禁、隔离 PostgreSQL 财务用例、人民币应收与应付 HTTP 验收、海运浏览器闭环、外币连续链路和提成提交审批发放均通过。

### Status

[OK] **Completed**


## Session 224: 清理财务草稿状态与无效费用开关
<!-- trellis-session: v=2 fp=fa42ca347f63eac1 -->

**Date**: 2026-11-20
**Task**: 清理财务草稿状态与无效费用开关
**Branch**: `main`

### Summary

退役账单旧状态与确认字段、发票草稿和无效费用策略，保留账单五态与信用额度管控。按用户授权重建本地开发库，载入三条迁移和演示数据，恢复 3,095 条公共行政区划数据。

### Git Commits

| Hash | Message |
|------|---------|
| `7303b8b0` | refactor: 删除未生效的已建账费用修改策略 |
| `84876c2c` | refactor: 删除发票草稿状态 |
| `2b582dd3` | refactor: 删除账单草稿与确认状态 |

### Testing

- [OK] 全量门禁、隔离 PostgreSQL 迁移与财务回归、人民币及美元本位币端到端验收、真实浏览器与本地开发服务检查均通过。

### Status

[OK] **Completed**


## Session 225: 财务汇率方向与台账优化
<!-- trellis-session: v=2 fp=085f23f5a7b3f3f1 -->

**Date**: 2026-11-30
**Task**: 财务汇率方向与台账优化
**Branch**: `main`

### Summary

统一应收买价与应付卖价，补齐提成操作人姓名、日期展示及核销本位币默认值。账单与资金流水使用一致读快照和 SQL 汇总。完成独立审查、前后端全量门禁与 PostgreSQL 定向验证。

### Git Commits

| Hash | Message |
|------|---------|
| `8d39ac29ec418fb8d2313f8253e0489fbbfa7934` | fix(finance): 统一买卖汇率口径并完善财务台账与操作展示 |

### Status

[OK] **Completed**


## Session 226: 复核财务隔离验收并归档前置任务
<!-- trellis-session: v=2 fp=71e1b62cd4e24aaf -->

**Date**: 2026-11-30
**Task**: 复核财务隔离验收并归档前置任务
**Branch**: `main`

### Summary

复核财务隔离验收及四项前置任务。人民币、外币真实 HTTP 和海运 Chromium 验收记录通过，财务流程审核仍待专用 OSS 的完整无跳过门禁。归档已验收的账单汇率继承与费用台账筛选，记录财务操作路线和 ETD/ETA 汇率一致性的剩余缺口。

### Main Changes

- 账单继承费用快照、混合汇率汇总、增删费用及对冲与账龄口径已核对，归档 11-27-bill-inherit-fee-exchange-rate。
- 费用台账 10 项独立过滤、有效业务品类及 OpenTelemetry v1.47.0 漏洞门禁已核对，归档 11-27-fee-ledger-filters-and-otel-vuln。

### Git Commits

| Hash | Message |
|------|---------|
| `34e30ad5` | feat(finance): 补齐收付核销对冲只读查询过滤 |
| `abf5cb3b` | feat(web): 打通账单与收付直达核销开票闭环 |
| `16f8734a` | chore(server): 升级 OpenTelemetry 依赖修复漏洞门禁 |
| `9d365a25` | fix(finance): 修复费用台账独立筛选与业务类型选项 |
| `6e01e435` | feat(finance): 账单行直接继承费用汇率与本位币快照 |
| `c89cbf41` | feat(finance): 统一发票继承账单汇率、冻结已建账费用并放开流水手填汇率 |
| `89a1dc46` | fix(finance): 补齐差额核销手填汇率、末笔尾差吸收并统一前端展示口径 |
| `64f0a74f` | docs(trellis): 记录财务隔离验收与完整门禁缺口 |

### Testing

- [OK] Go service/biz、data 定向 SQL mock、前端 Vitest 14 套 81 例、前端架构、Go vet、漏洞门禁和 Trellis 上下文校验通过。
- [OK] 临时 Go overlay 复现同汇率跨日期合开时实际来源为 WEEKLY，日期为空，设置 ID 仍保留。复现用例未入库。

### Status

[OK] **Completed**

### Next Steps

- 财务操作路线需补齐账单结算轨迹分页，当前第 51 条起不可见。
- ETD/ETA 汇率一致性需按契约为同汇率跨日期合开返回 DERIVED，并清空日期和设置 ID。
- 具备专用 OSS 的隔离环境中重跑财务流程完整一次性编排。


## Session 227: 合流并归档账单分页与汇率快照修复
<!-- trellis-session: v=2 fp=69079ceeea2644e3 -->

**Date**: 2026-11-30
**Task**: 合流并归档账单分页与汇率快照修复
**Branch**: `main`

### Summary

在 main 合并财务前后端修复，核对两个父提交的代码完整保留。合并后通过前后端定向复核和联合门禁，关闭并归档此前因结算轨迹分页和跨日期合开缺口而保持活跃的两项任务。

### Main Changes

- 账单详情的核销与对冲独立使用服务端分页及总数，核销回退后刷新并校正末页。
- 账单和发票共用完整汇率快照判定。同汇率跨日期合开使用 DERIVED，并清空日期和设置 ID。

### Git Commits

| Hash | Message |
|------|---------|
| `8f31f16b` | fix(finance): 补齐账单详情结算记录分页 |
| `0075518a` | fix(finance): 统一账单与发票合开汇率快照判定 |
| `11d087c1` | Merge branch 'cao/692614a5' |

### Testing

- [OK] 合并后 pnpm run check:fast 退出码为 0，耗时 302.5 秒。前端 601 套 3,087 例通过，1 套 11 例跳过。后端 Go 测试、vet 和漏洞扫描通过。
- [OK] 账单详情与结算轨迹定向 Vitest 2 套 15 例通过。临时 PostgreSQL 18.6 定向复核通过 11 个顶层集成测试和 35 个子测试，0 跳过。另有 2 个领域单测和 11 个子测试通过。
- [OK] 联合门禁不注入数据库连接，实际数据库复核仅连接临时实例的私有 Unix socket。git diff --check 通过。

### Status

[OK] **Completed**

### Next Steps

- 财务流程审核仍保留在活跃任务中，待具备专用 OSS 的隔离环境完成整体验收。


## Session 228: 按用户要求关闭并归档剩余历史任务
<!-- trellis-session: v=2 fp=3f22c81a682c6ddd -->

**Date**: 2026-11-30
**Task**: 按用户要求关闭并归档剩余历史任务
**Branch**: `main`

### Summary

按用户要求关闭并归档 8 项历史任务。Trellis 归档统一写入 completed，各项元数据记录关闭原因及原状态。下列提交是此前财务验收与修复的证据。

### Main Changes

- 财务主链路已在隔离环境完成全链路验收，账单详情结算记录分页与同汇率跨日期合开快照两项缺口已修复。专用真实 OSS Bucket 用例 TestOrderAttachmentOSSLive 和未手测长尾路径按用户要求停止，完整无跳过门禁未通过。
- 关闭前端一致性审查及六项筛选和展示偏好规划。本次未执行这些任务的功能验收。
- 更新指向归档材料的上下文及规范链接，归档例程清理本批任务的会话指针，并清理四条早先已归档任务的本地悬空指针。

### Git Commits

| Hash | Message |
|------|---------|
| `64f0a74f` | docs(trellis): 记录财务隔离验收与完整门禁缺口 |
| `8f31f16b` | fix(finance): 补齐账单详情结算记录分页 |
| `0075518a` | fix(finance): 统一账单与发票合开汇率快照判定 |

### Testing

- [OK] 八项归档 task.py validate 均通过，归档列表可查，活跃任务为 0，当前任务为空且无悬空指针，30 个相对 Markdown 链接通过检查。

### Status

[OK] **Completed**


## Session 229: 费用与财务线全面审计及修复验收
<!-- trellis-session: v=2 fp=d158ff11b8df1584 -->

**Date**: 2026-11-30
**Task**: 费用与财务线全面审计及修复验收
**Branch**: `main`

### Summary

三路并行审计汇总的 10 项 P1、19 项 P2 和 1 项 E2E 问题均已完成修复。四条修复轨道在 main 汇合并完成全量门禁和隔离 PostgreSQL 实库验收。

### Main Changes

- 轨道 1 补齐费用审核的工作区隔离、补审改税权限、周汇率发布与展示、费用台账分单号和预览 settingId 投影。
- 轨道 2 修复核销、对冲、流水、逐费发票和红冲，补齐编号预锁、账单版本推进与读快照，并新增两份正式迁移。
- 轨道 3 统一提成锁序，驳回重提保留原申请 ID，并按公司子树判断员工资格。
- 轨道 4 修复财务弹窗、台账采纳快照、十进制金额和 CSV 舍入，并修正空运锁单及跨月利润报表的旧 E2E 脚本。
- 以 0abdbf0f、81d96f36 依次合入轨道 2 和 3，无合并冲突。汇率回归中的原价节点已渲染，Ant Design 弹窗打开时可能尚不可见。0ba2d284 使用 waitFor 等待原价及生效周可见，保留提交载荷断言。

### Git Commits

| Hash | Message |
|------|---------|
| `845096c4` | fix(finance): 修复费用审核与周汇率发布缺陷 |
| `655e1922` | fix(finance): 统一流水、核销和对冲的结算处理 |
| `e1f876e6` | fix(finance): 保持逐费发票本币守恒并校验红冲 |
| `f2543c5a` | fix(finance): 修复提成锁序、驳回重提与子树员工资格 |
| `90588c88` | fix(finance): 修复财务弹窗、台账快照与金额舍入 |
| `82c95fad` | test(finance): 修复空运锁单与跨月利润报表验收 |
| `0abdbf0f` | fix(finance): 合入核销、对冲和发票修复 |
| `81d96f36` | fix(finance): 合入提成并发与员工资格修复 |
| `0ba2d284` | test(finance): 等待周汇率预览报价可见 |

### Testing

- [OK] 汇率回归文件在默认 UTC 与 America/Los_Angeles 各 8 项通过、0 失败、0 跳过。修改文件通过 Biome。
- [OK] 清除两个数据库连接变量后，check:fast 用时 306.8 秒并通过。Web Vitest 3,113 项通过、0 失败、11 跳过（602 个文件通过、1 跳过），架构检查、Biome、TypeScript 通过。Go 23 个包执行测试，顶层 1,065 通过、0 失败、353 跳过，子测试 1,542 通过、0 失败、119 跳过。Go vet、分层、Proto lint 和漏洞扫描通过。
- [OK] 前端生产构建通过，生成 index.html。Vite 报告部分压缩后的分包超过 500 kB。
- [OK] PostgreSQL 18.6 经私有 Unix socket 执行正式冷启动迁移，221 项通过、0 失败、0 跳过。逐项比对 schema_migrations，确认包含 20261130100000_finance_cashflow_half_even.sql 和 20261130101000_finance_invoice_fee_base_allocation.sql。
- [OK] 同一隔离实例的专用回归库联合验证轨道 1 至 3。42 个顶层测试和 67 个子测试全部通过，0 失败、0 跳过，覆盖费用审核与补审改税、分单号、汇率单连接锁、流水 8 位银行家舍入、编号预锁、核销倒序与零尾差、发票本币守恒、红冲校验、快照、账单版本、提成锁序、重提 ID 和子树员工资格。
- [OK] 临时 PostgreSQL 实例已停止，数据和套接字目录已删除，全程未接入日常开发库。

### Status

[OK] **Completed**


## Session 230: 权限工作台升级与财务专权改造验收
<!-- trellis-session: v=2 fp=0b8c863be987f9cc -->

**Date**: 2026-11-30
**Task**: 权限工作台升级与财务专权改造验收
**Branch**: `main`

### Summary

合流 Wave 1、Wave 2 角色权限工作台与财务费用分权。在独立 PostgreSQL 18.6 和真实 Chromium 中，以公司管理员、业务员、财务调率专员和财务锁单审核员验证授予能力、浏览器业务流程和服务端拒绝路径。

### Main Changes

- 角色工作台提供权限矩阵、岗位模板、能力预览、风险标记和成员反查。预览调用应用同一 access 判定，权限字典根据 Manifest 展示双向依赖。
- 普通订单费用录改、财务汇率及税率调整、锁单与直接解锁按各自权限判断。调整汇率及税率通过独立 PATCH 写入，普通费用写权限和订单业务资料写权限分别校验。
- 定向修复合流后仍模拟旧权限函数的路由测试。按客商读取及订单新建权限裁剪订单列表和详情候选，按客商读取权限裁剪费用台账筛选。仅有单侧费用或应收应付币种不匹配时，财务详情提示手填汇率条件，保留独立改税及恢复系统周汇率。

### Git Commits

| Hash | Message |
|------|---------|
| `d654ae36` | feat: 拆分订单费用财务专权并补齐角色成员查询 |
| `351f7045` | feat: 重构角色权限工作台与成员反查 |
| `62170ee2` | feat: 支持订单费用分权录入与财务专权调整 |
| `d14c8d38` | Merge branch 'cao/58ae469f' |
| `cea81ca3` | test(orders): 用真实权限判定验证费用页异常路由 |
| `faa22b7d` | fix(orders): 对齐最小权限角色的客商和人员候选门禁 |
| `f0a583b8` | fix(finance): 提示手工调汇率的应收应付币种条件 |
| `780ffeca` | fix(finance): 按客商权限显示费用台账筛选 |

### Testing

- [OK] 清除 RONCIN_INTEGRATION_DATABASE_SOURCE 和 DATABASE_SOURCE 后，pnpm run check:fast 用时 310.0 秒并通过。Vitest 3,099 通过、0 失败、11 跳过，共 603 个文件通过、1 个文件跳过。前端架构、Biome 和 TypeScript 均通过。
- [OK] Go 23 个包执行测试，顶层 1,066 通过、0 失败、356 跳过，子测试 1,546 通过、0 失败、119 跳过。Go vet、分层检查、Proto lint 和漏洞扫描通过。Vite 生产构建通过，并报告部分分包在代码最小化后、gzip 前超过 500 kB。
- [OK] 临时 PostgreSQL 18.6 仅开启私有 Unix socket，最终验收在全新数据库执行 221 份正式迁移，版本和 SHA-256 与迁移文件逐项一致。浏览器使用真实 Chromium 151，通过独立前端及 Go HTTP/gRPC 服务完成验收。
- [OK] 管理员在 1440×960 下完成三个角色的勾选创建及实际账号绑定，六次写入均为 HTTP 200。页面无横向溢出，滚动前后的保存栏下缘均为 960 px。三个角色列表显示对应能力胶囊，高危数分别为 0、2、1。业务员有两条实际角色绑定，列表及成员面板均去重为 1 人。权限字典显示锁单的订单读取及单票费用读取前置项，单票费用读取也展示锁单与录改删费的反向依赖。
- [OK] 业务员以海出订单读、费用读及录改权限录入 USD 100 应收费用并改为 USD 106，两次 fees:save 均为 HTTP 200。汇率和税率列为只读，未提交金融字段。系统汇率 7，改后折本币 CNY 742.00。为手填汇率验收补录 USD 25 应付，保存亦为 HTTP 200。
- [OK] 财务调率专员仅有费用台账读、单票调汇率和调税率权限，另含工作台基础权限。单侧费用显示手填汇率条件提示，仍可编辑税率。同币种双侧费用下，从台账进入详情，finance-terms 两次 PATCH 均为 HTTP 200。汇率 8、税率 6% 刷新为折本币 CNY 848.00、税额 6.00。汇率 7.5、显式税率 0 刷新为折本币 CNY 795.00、税额 0.00。单价、数量、结算单位和行数保持，普通费用写入返回 403，重读单价仍为 106。
- [OK] 财务锁单审核员仅有海出订单读、费用读和锁单权限，另含工作台基础权限。锁定和解锁均为 HTTP 200，解锁路径 ROLE_DIRECT，状态 APPROVED。直接修改订单业务资料返回 403，重读资料保持原值。
- [OK] 最终四个浏览器账号均无 console.error、页面运行时异常或意外 API 错误。临时 PostgreSQL、Go HTTP/gRPC、Vite 和 Chromium 均已关闭，整个临时目录已删除，相关端口及套接字均已释放。日常开发数据库全程未接入。

### Status

[OK] **Completed**


## Session 231: 岗位模板、权限裁剪与我的提成升级验收
<!-- trellis-session: v=2 fp=6e173e73c6c39e7a -->

**Date**: 2026-11-30
**Task**: 岗位模板、权限裁剪与我的提成升级验收
**Branch**: `main`

### Summary

合并记录公司管理岗位模板、陆运和铁路退役权限裁剪，以及员工我的提成自助申请升级与隔离浏览器验收。

### Main Changes

- 公司管理岗位模板提供企业资源、客商、按所选业务线锁单与补审、台账和报表能力，并展示所选权限的实际预览。
- 陆运和铁路退役权限按服务端权限清单裁剪。角色、会话与可授予权限排除退役项，迁移同步清理旧授权关系。
- 员工在桌面和窄屏均可从订单列表顶栏直达我的提成。工作台复用同一申请面板，展示本次可申请金额、计提口径、基数和比例，并提供审批进度、驳回红点、重提与历史筛选。
- 重提保留申请 ID 和原计提截止日，校验本人、公司、驳回状态与版本。重提成功后刷新业务数据，避免重查仅对原驳回版本有效的预览。空运历史迁移测试改由独立 Schema 清理夹具。

### Git Commits

| Hash | Message |
|------|---------|
| `525354d3` | feat(admin): 新增公司管理岗位模板与权限预览 |
| `f33a6635` | fix(admin): 按权限清单裁剪退役授权 |
| `27aaa144` | feat(finance): 升级员工我的提成直达入口与明细展示 |

### Testing

- [OK] 隔离 PostgreSQL 18.6 完成从空库冷启动的 221 条迁移。Go biz、service、data 整组通过，data 通过 546 个顶层用例。25 分钟上限沿用仓库后端门禁，真实 OSS 专项按默认配置跳过。Go vet、分层门禁和 Proto lint 通过。
- [OK] Vitest 22 个测试文件、123 个用例通过。前端 lint（含 TypeScript）、架构门禁、生产构建和 Git 差异检查通过。Ant Design CLI 检查 18 个改动 TSX 文件无问题。七个 Go/OpenAPI/前端客户端生成文件重新生成后逐字节一致，权限键与 Proto 常量检查通过。
- [OK] 真实 Chromium 151 中，财务新建方案时人员身份为空，显式选中 OPERATOR，启用并分配李明，返回 HTTP 200。仅在隔离夹具内对齐该方案、分配及种子核销的历史时间，验证海出 SE26090002 使用同一方案 ID。已实现毛利基数 2,800.00 CNY、比例 3%，本次可申请 84.00 CNY。
- [OK] 操作员在 1440px 和 390px 视口均从订单列表顶栏一步打开提成面板，页面和弹窗无横向溢出。首次申请返回 HTTP 200，按钮自动切为查看申请进度。
- [OK] 财务驳回返回 HTTP 200，员工刷新出现红点并直接看到原因。追加 16.00 CNY 奖惩后，员工重算及重提均返回 HTTP 200，金额为 100.00 CNY，原 ID 保留，状态回到审批中，详情显示上次驳回原因。
- [OK] 财务批准和标记发放均返回 HTTP 200。员工通过已发放筛选查到原申请，详情显示发放上海时间 2026-11-30 16:59:46。全链路无 console.error、页面运行异常或意外 API 错误。
- [OK] 两轮临时 PostgreSQL、Go、Vite 和 Chromium 已清理，隔离目录已删除，临时端口已释放。日常 pnpm dev 与 PostgreSQL 未接入。

### Status

[OK] **Completed**
