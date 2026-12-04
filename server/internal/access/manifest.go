package access

import (
	"fmt"
	"strings"
)

type Permission struct {
	Key         string
	Name        string
	Group       string
	Description string
	// Requires 声明勾选该权限时必须同时具备的基础权限（如“编辑客户”依赖“查看客户”），
	// 由角色保存与前端权限树联动共同消费。
	Requires []string
}

const (
	PlatformAccess       = "system.platform.access"
	NotificationPreview  = "system.notification.preview"
	NotificationTestSend = "system.notification.test_send"

	OrganizationRead           = "system.organization.read"
	OrganizationCreate         = "system.organization.create"
	OrganizationUpdate         = "system.organization.update"
	UserRead                   = "system.user.read"
	UserCreate                 = "system.user.create"
	UserUpdate                 = "system.user.update"
	UserTerminate              = "system.user.delete"
	UserDingTalkDirectorySync  = "system.user.dingtalk_directory.sync"
	UserResetPassword          = "system.user.reset_password"
	RoleRead                   = "system.role.read"
	RoleCreate                 = "system.role.create"
	RoleUpdate                 = "system.role.update"
	RoleDelete                 = "system.role.delete"
	PermissionRead             = "system.permission.read"
	AuditRead                  = "system.audit.read"
	FinanceExchangeRateRead    = "system.finance.exchange_rate.read"
	FinanceExchangeRateCreate  = "system.finance.exchange_rate.create"
	FinanceExchangeRateUpdate  = "system.finance.exchange_rate.update"
	FinanceExchangeRateDisable = "system.finance.exchange_rate.disable"
	// 财务在业务单据中手工调整订单费用汇率的独立权限（限应收应付同币种订单）。
	FinanceOrderFeeExchangeRateOverride = "system.finance.order_fee.exchange_rate.override"
	// 在未建账的订单费用上新增或修改税率的独立权限；已建账费用仍只能走费用更正。
	FinanceOrderFeeTaxRateEdit = "system.finance.order_fee.tax_rate.edit"
	FinanceFeeSettingRead      = "system.finance.fee_setting.read"
	FinanceFeeSettingCreate    = "system.finance.fee_setting.create"
	FinanceFeeSettingUpdate    = "system.finance.fee_setting.update"
	FinanceFeeRead             = "system.finance.fee.read"
	FinanceReportRead          = "system.finance.report.read"
	FinanceBillConfigure       = "system.finance.bill.configure"
	FinanceBillRead            = "system.finance.bill.read"
	FinanceBillCreate          = "system.finance.bill.create"
	FinanceBillUpdate          = "system.finance.bill.update"
	FinanceInvoiceRead         = "system.finance.invoice.read"
	FinanceInvoiceCreate       = "system.finance.invoice.create"
	FinanceInvoiceUpdate       = "system.finance.invoice.update"
	FinanceInvoiceExempt       = "system.finance.invoice.exempt"
	FinanceCashflowRead        = "system.finance.cashflow.read"
	FinanceCashflowCreate      = "system.finance.cashflow.create"
	FinanceCashflowUpdate      = "system.finance.cashflow.update"
	FinanceVerificationRead    = "system.finance.verification.read"
	FinanceVerificationCreate  = "system.finance.verification.create"
	FinanceVerificationDelete  = "system.finance.verification.delete"
	FinanceNettingRead         = "system.finance.netting.read"
	FinanceNettingCreate       = "system.finance.netting.create"
	FinanceNettingDelete       = "system.finance.netting.delete"
	FinanceCommissionRead      = "system.finance.commission.read"
	FinanceCommissionConfigure = "system.finance.commission.configure"
	FinanceCommissionManage    = "system.finance.commission.manage"
	FinanceCommissionExport    = "system.finance.commission.export"

	PartnerRead                 = "business.partner.read"
	PartnerCreate               = "business.partner.create"
	PartnerUpdate               = "business.partner.update"
	PartnerBlacklist            = "business.partner.blacklist"
	PartnerImport               = "business.partner.import"
	PartnerExport               = "business.partner.export"
	PartnerAccountRead          = "business.partner.account.read"
	PartnerAccountCreate        = "business.partner.account.create"
	PartnerAccountUpdate        = "business.partner.account.update"
	PartnerContractRead         = "business.partner.contract.read"
	PartnerContractCreate       = "business.partner.contract.create"
	PartnerContractUpdate       = "business.partner.contract.update"
	PartnerSettlementRuleRead   = "business.partner.settlement_rule.read"
	PartnerSettlementRuleCreate = "business.partner.settlement_rule.create"
	PartnerSettlementRuleUpdate = "business.partner.settlement_rule.update"
	PartnerAttachmentRead       = "business.partner.attachment.read"
	PartnerAttachmentRegister   = "business.partner.attachment.register"
	PartnerShippingPresetRead   = "business.partner.shipping_preset.read"
	PartnerShippingPresetCreate = "business.partner.shipping_preset.create"
	PartnerShippingPresetUpdate = "business.partner.shipping_preset.update"
	PartnerAuditRead            = "business.partner.audit.read"
	PartnerAssignmentOptionRead = "business.partner.assignment_option.read"
	EnterpriseResourceRead      = "business.enterprise_resource.read"
	EnterpriseResourceCreate    = "business.enterprise_resource.create"
	EnterpriseResourceUpdate    = "business.enterprise_resource.update"
	EnterpriseResourceDelete    = "business.enterprise_resource.delete"

	MasterDataCurrencyRead             = "system.master_data.currency.read"
	MasterDataCurrencyUpdate           = "system.master_data.currency.update"
	MasterDataAdministrativeRegionRead = "system.master_data.administrative_region.read"
	MasterDataOptionRead               = "system.master_data.option.read"
	MasterDataItemRead                 = "system.master_data.item.read"
	MasterDataItemCreate               = "system.master_data.item.create"
	MasterDataItemUpdate               = "system.master_data.item.update"
	MasterDataItemImport               = "system.master_data.item.import"
	MasterDataPortRead                 = "system.master_data.port.read"
	MasterDataPortCreate               = "system.master_data.port.create"
	MasterDataPortUpdate               = "system.master_data.port.update"
	MasterDataAirportRead              = "system.master_data.airport.read"
	MasterDataAirportCreate            = "system.master_data.airport.create"
	MasterDataAirportUpdate            = "system.master_data.airport.update"
	MasterDataAirlineRead              = "system.master_data.airline.read"
	MasterDataAirlineCreate            = "system.master_data.airline.create"
	MasterDataAirlineUpdate            = "system.master_data.airline.update"
	MasterDataShippingLineRead         = "system.master_data.shipping_line.read"
	MasterDataShippingLineCreate       = "system.master_data.shipping_line.create"
	MasterDataShippingLineUpdate       = "system.master_data.shipping_line.update"
	MasterDataNumberRuleRead           = "system.master_data.number_rule.read"
	MasterDataNumberRuleCreate         = "system.master_data.number_rule.create"
	MasterDataNumberRuleUpdate         = "system.master_data.number_rule.update"
	TaskRead                           = "system.task.read"
	TaskRequeue                        = "system.task.requeue"
)

const UserAuthorizeDingTalk = "system.user.authorize_dingtalk"

type OrderBusinessType string

const (
	OrderBusinessSE   OrderBusinessType = "SE"
	OrderBusinessSI   OrderBusinessType = "SI"
	OrderBusinessAE   OrderBusinessType = "AE"
	OrderBusinessAI   OrderBusinessType = "AI"
	OrderBusinessLand OrderBusinessType = "LAND"
	OrderBusinessRail OrderBusinessType = "RAIL"
)

var orderBusinessTypes = []OrderBusinessType{
	OrderBusinessSE,
	OrderBusinessSI,
	OrderBusinessAE,
	OrderBusinessAI,
}

type OrderOperation string

const (
	OrderRead                 OrderOperation = "read"
	OrderCreate               OrderOperation = "create"
	OrderUpdate               OrderOperation = "update"
	OrderDelete               OrderOperation = "delete"
	OrderTransition           OrderOperation = "transition"
	OrderAttachmentRead       OrderOperation = "attachment.read"
	OrderAttachmentRegister   OrderOperation = "attachment.register"
	OrderPersonnelRead        OrderOperation = "personnel.read"
	OrderContainerRead        OrderOperation = "container.read"
	OrderContainerCreate      OrderOperation = "container.create"
	OrderContainerUpdate      OrderOperation = "container.update"
	OrderContainerDelete      OrderOperation = "container.delete"
	OrderCargoItemRead        OrderOperation = "cargo_item.read"
	OrderCargoItemCreate      OrderOperation = "cargo_item.create"
	OrderCargoItemUpdate      OrderOperation = "cargo_item.update"
	OrderCargoItemDelete      OrderOperation = "cargo_item.delete"
	OrderAbnormalCaseRead     OrderOperation = "abnormal_case.read"
	OrderAbnormalCaseCreate   OrderOperation = "abnormal_case.create"
	OrderAbnormalCaseResolve  OrderOperation = "abnormal_case.resolve"
	OrderAbnormalCaseDelete   OrderOperation = "abnormal_case.delete"
	OrderReleasePodRead       OrderOperation = "release_pod.read"
	OrderReleasePodCreate     OrderOperation = "release_pod.create"
	OrderReleasePodUpdate     OrderOperation = "release_pod.update"
	OrderReleasePodTransition OrderOperation = "release_pod.transition"
	OrderReleasePodDelete     OrderOperation = "release_pod.delete"
	OrderFeeRead              OrderOperation = "fee.read"
	OrderFeeCreate            OrderOperation = "fee.create"
	OrderFeeUpdate            OrderOperation = "fee.update"
	OrderFeeDelete            OrderOperation = "fee.delete"
	OrderSplit                OrderOperation = "split"
	OrderReassign             OrderOperation = "reassign"
	// 共享航程路由动作按真实品类复用既有权限，不单独登记权限码。
	OrderTransportUpdate OrderOperation = "transport.update"
	OrderLock            OrderOperation = "lock"
	OrderAmend           OrderOperation = "amend"
	OrderVoid            OrderOperation = "void"
	OrderSwitch          OrderOperation = "switch"
)

var manifest = append([]Permission{
	{Key: PlatformAccess, Name: "访问工作台", Group: "系统管理 · 工作台", Description: "登录并进入工作台，是使用系统的基础权限"},
	{Key: NotificationPreview, Name: "预览通知测试", Group: "系统管理 · 通知测试", Description: "查看示例通知内容和本人接收状态", Requires: []string{PlatformAccess}},
	{Key: NotificationTestSend, Name: "发送本人测试通知", Group: "系统管理 · 通知测试", Description: "向当前登录人的钉钉账号发送示例通知", Requires: []string{NotificationPreview}},
	{Key: OrganizationRead, Name: "查看组织", Group: "系统管理 · 组织", Description: "查看公司、部门和组的组织架构"},
	{Key: OrganizationCreate, Name: "新建组织", Group: "系统管理 · 组织", Description: "新建公司、部门或组", Requires: []string{OrganizationRead}},
	{Key: OrganizationUpdate, Name: "编辑组织", Group: "系统管理 · 组织", Description: "修改组织名称和启停状态", Requires: []string{OrganizationRead}},
	{Key: UserRead, Name: "查看用户", Group: "系统管理 · 用户", Description: "查看用户及其组织成员关系"},
	{Key: UserCreate, Name: "新建用户", Group: "系统管理 · 用户", Description: "新建用户并配置初始成员关系", Requires: []string{UserRead}},
	{Key: UserUpdate, Name: "编辑用户", Group: "系统管理 · 用户", Description: "修改用户资料、状态和成员关系", Requires: []string{UserRead}},
	{Key: UserTerminate, Name: "办理离职", Group: "系统管理 · 用户", Description: "停用员工账号和全部组织权限，保留身份绑定与历史业务记录", Requires: []string{UserRead}},
	{Key: UserAuthorizeDingTalk, Name: "授权钉钉成员", Group: "系统管理 · 用户", Description: "为钉钉人员分配组织与角色并开通账号", Requires: []string{UserRead, RoleRead}},
	{Key: UserDingTalkDirectorySync, Name: "同步钉钉通讯录", Group: "系统管理 · 用户", Description: "在系统管理工作台同步钉钉人员并查看同步结果", Requires: []string{UserRead}},
	{Key: UserResetPassword, Name: "重置用户密码", Group: "系统管理 · 用户", Description: "为系统用户重置登录密码", Requires: []string{UserRead}},
	{Key: RoleRead, Name: "查看角色与授权", Group: "系统管理 · 角色与权限", Description: "查看当前工作区的角色、已授权限与已分配成员数量", Requires: []string{PermissionRead, OrganizationRead}},
	{Key: RoleCreate, Name: "新建角色并配置权限", Group: "系统管理 · 角色与权限", Description: "在当前工作区新建角色并选择可授予的功能权限", Requires: []string{RoleRead}},
	{Key: RoleUpdate, Name: "维护角色与授权", Group: "系统管理 · 角色与权限", Description: "修改角色名称、启停状态与功能权限", Requires: []string{RoleRead}},
	{Key: RoleDelete, Name: "删除未分配的角色", Group: "系统管理 · 角色与权限", Description: "删除尚未分配到任何成员关系的角色", Requires: []string{RoleRead}},
	{Key: PermissionRead, Name: "查看功能权限目录", Group: "系统管理 · 角色与权限", Description: "查看可配置的功能权限、用途与依赖"},
	{Key: AuditRead, Name: "查看审计日志", Group: "系统管理 · 审计", Description: "查看安全与业务操作审计"},
	{Key: TaskRead, Name: "查看后台任务", Group: "系统管理 · 后台任务", Description: "查看后台任务执行状态"},
	{Key: TaskRequeue, Name: "重新入队后台任务", Group: "系统管理 · 后台任务", Description: "重新入队失败或死信后台任务", Requires: []string{TaskRead}},
	{Key: EnterpriseResourceRead, Name: "查看资源备忘", Group: "业务资料 · 企业资源 · 资源备忘", Description: "查看地址、备注、图片和单证主体资源"},
	{Key: EnterpriseResourceCreate, Name: "新建资源备忘", Group: "业务资料 · 企业资源 · 资源备忘", Description: "新建资源", Requires: []string{EnterpriseResourceRead}},
	{Key: EnterpriseResourceUpdate, Name: "编辑资源备忘", Group: "业务资料 · 企业资源 · 资源备忘", Description: "编辑资源和企业关联", Requires: []string{EnterpriseResourceRead}},
	{Key: EnterpriseResourceDelete, Name: "删除资源备忘", Group: "业务资料 · 企业资源 · 资源备忘", Description: "删除资源", Requires: []string{EnterpriseResourceRead}},
	{Key: FinanceExchangeRateRead, Name: "查看公司周汇率", Group: "费用管理 · 汇率", Description: "查看当前公司的应收、应付周汇率配置"},
	{Key: FinanceExchangeRateCreate, Name: "新增公司周汇率", Group: "费用管理 · 汇率", Description: "为当前公司新建、导入或同步周汇率", Requires: []string{FinanceExchangeRateRead}},
	{Key: FinanceExchangeRateUpdate, Name: "编辑公司周汇率", Group: "费用管理 · 汇率", Description: "维护当前公司的应收、应付周汇率配置", Requires: []string{FinanceExchangeRateRead}},
	{Key: FinanceOrderFeeExchangeRateOverride, Name: "调整单票订单费用汇率", Group: "费用管理 · 汇率", Description: "可读取本票费用时，仅调整既有费用汇率，支持手填或恢复周汇率"},
	{Key: FinanceOrderFeeTaxRateEdit, Name: "调整单票订单费用税率", Group: "费用管理 · 税率", Description: "可读取本票费用时，仅调整既有费用税率"},
	{Key: FinanceExchangeRateDisable, Name: "停用公司周汇率", Group: "费用管理 · 汇率", Description: "停用当前公司的周汇率配置", Requires: []string{FinanceExchangeRateRead}},
	{Key: FinanceFeeSettingRead, Name: "查看费用设置", Group: "费用管理 · 费用设置", Description: "查看费用目录、计费单位、应税服务及默认税率"},
	{Key: FinanceFeeSettingCreate, Name: "新增费用设置", Group: "费用管理 · 费用设置", Description: "新增费用目录项目及其计费配置", Requires: []string{FinanceFeeSettingRead}},
	{Key: FinanceFeeSettingUpdate, Name: "维护费用设置", Group: "费用管理 · 费用设置", Description: "编辑或停用费用目录及其计费配置", Requires: []string{FinanceFeeSettingRead}},
	{Key: FinanceReportRead, Name: "查看和导出公司财务报表", Group: "费用管理 · 财务报表", Description: "查看和导出当前公司的经营利润、实际收付及未清偿账龄"},
	{Key: FinanceFeeRead, Name: "查看公司财务费用总台账", Group: "费用管理 · 费用总台账", Description: "查看当前公司全部业务品类的应收应付费用和单票费用详情"},
	{Key: FinanceBillConfigure, Name: "配置公司信用额度策略", Group: "费用管理 · 账单", Description: "设置本公司应收建账时的信用额度管控策略", Requires: []string{FinanceBillRead}},
	{Key: FinanceBillRead, Name: "查看公司应收应付账单", Group: "费用管理 · 账单", Description: "查看公司账单台账、账单明细及结算进度"},
	{Key: FinanceBillCreate, Name: "汇总费用建立账单", Group: "费用管理 · 账单", Description: "按结算单位将符合条件的未建账费用汇总成应收或应付账单", Requires: []string{FinanceBillRead}},
	{Key: FinanceBillUpdate, Name: "维护应收应付账单", Group: "费用管理 · 账单", Description: "编辑、撤回或作废符合条件的未结清账单", Requires: []string{FinanceBillRead}},
	{Key: FinanceInvoiceRead, Name: "查看公司发票台账", Group: "费用管理 · 开票", Description: "查看当前公司的销项、进项发票和账单开票明细"},
	{Key: FinanceInvoiceCreate, Name: "登记发票并分配金额", Group: "费用管理 · 开票", Description: "登记已开具发票，按账单和费用分配开票金额", Requires: []string{FinanceInvoiceRead}},
	{Key: FinanceInvoiceUpdate, Name: "修订、作废或红冲发票", Group: "费用管理 · 开票", Description: "办理发票修订、作废与红冲，保留处理记录", Requires: []string{FinanceInvoiceRead}},
	{Key: FinanceInvoiceExempt, Name: "办理账单免票", Group: "费用管理 · 开票", Description: "填写原因，将符合条件的账单标记为无需发票或撤销免票", Requires: []string{FinanceBillRead}},
	{Key: FinanceCashflowRead, Name: "查看公司收付款流水", Group: "费用管理 · 收付", Description: "查看公司银行流水、收付款单及分配情况"},
	{Key: FinanceCashflowCreate, Name: "登记收付款流水", Group: "费用管理 · 收付", Description: "登记实际收到或支付的款项", Requires: []string{FinanceCashflowRead}},
	{Key: FinanceCashflowUpdate, Name: "删除未核销收付款流水", Group: "费用管理 · 收付", Description: "删除尚未被核销引用的收付款流水", Requires: []string{FinanceCashflowRead}},
	{Key: FinanceVerificationRead, Name: "查看公司核销记录", Group: "费用管理 · 核销", Description: "查看账单与收付款之间的核销记录及金额分配"},
	{Key: FinanceVerificationCreate, Name: "核销应收应付账单", Group: "费用管理 · 核销", Description: "将实际收付款金额分配到符合条件的应收或应付账单", Requires: []string{FinanceVerificationRead}},
	{Key: FinanceVerificationDelete, Name: "撤销账单核销", Group: "费用管理 · 核销", Description: "删除无后续结算的核销并释放已分配金额", Requires: []string{FinanceVerificationRead}},
	{Key: FinanceNettingRead, Name: "查看公司账单对冲", Group: "费用管理 · 对冲", Description: "查看同币种应收应付账单的对冲结算单"},
	{Key: FinanceNettingCreate, Name: "办理应收应付对冲", Group: "费用管理 · 对冲", Description: "对冲同一结算单位下同币种的应收与应付账单", Requires: []string{FinanceNettingRead}},
	{Key: FinanceNettingDelete, Name: "撤销账单对冲", Group: "费用管理 · 对冲", Description: "删除没有后续结算依赖的对冲并恢复账单余额", Requires: []string{FinanceNettingRead}},
	{Key: FinanceCommissionRead, Name: "查看公司提成台账", Group: "费用管理 · 提成", Description: "查看全公司的提成台账、单票毛利与人员提成。个人提成对本人自动开放，无需勾选"},
	{Key: FinanceCommissionConfigure, Name: "配置公司提成方案", Group: "费用管理 · 提成", Description: "维护公司提成规则，按员工和岗位分配生效方案", Requires: []string{FinanceCommissionRead}},
	{Key: FinanceCommissionManage, Name: "审批与发放公司提成", Group: "费用管理 · 提成", Description: "审批月度提成申请、登记提成奖惩并记录实际发放", Requires: []string{FinanceCommissionRead}},
	{Key: FinanceCommissionExport, Name: "导出公司提成台账", Group: "费用管理 · 提成", Description: "按筛选条件导出公司提成台账及对应计算口径", Requires: []string{FinanceCommissionRead}},
	{Key: PartnerRead, Name: "查看往来单位", Group: "业务资料 · 往来单位 · 单位档案", Description: "查看客户、供应商和国外代理档案"},
	{Key: PartnerCreate, Name: "新建往来单位", Group: "业务资料 · 往来单位 · 单位档案", Description: "新建客户、供应商或国外代理档案", Requires: []string{PartnerRead}},
	{Key: PartnerUpdate, Name: "编辑往来单位", Group: "业务资料 · 往来单位 · 单位档案", Description: "修改档案与业务身份、启停主档，或配合导入权限按编码更新档案", Requires: []string{PartnerRead}},
	{Key: PartnerBlacklist, Name: "管理供应商黑名单", Group: "业务资料 · 往来单位 · 单位档案", Description: "调整供应商黑名单状态", Requires: []string{PartnerRead}},
	{Key: PartnerImport, Name: "导入往来单位", Group: "业务资料 · 往来单位 · 单位档案", Description: "批量新建往来单位档案，按编码更新另需编辑往来单位权限", Requires: []string{PartnerRead}},
	{Key: PartnerExport, Name: "导出往来单位", Group: "业务资料 · 往来单位 · 单位档案", Description: "批量导出往来单位档案", Requires: []string{PartnerRead}},
	{Key: PartnerAccountRead, Name: "查看收付款账户", Group: "业务资料 · 往来单位 · 收付款账户", Description: "查看往来单位收付款账户"},
	{Key: PartnerAccountCreate, Name: "新建收付款账户", Group: "业务资料 · 往来单位 · 收付款账户", Description: "新建往来单位收付款账户", Requires: []string{PartnerAccountRead}},
	{Key: PartnerAccountUpdate, Name: "编辑收付款账户", Group: "业务资料 · 往来单位 · 收付款账户", Description: "修改往来单位收付款账户", Requires: []string{PartnerAccountRead}},
	{Key: PartnerContractRead, Name: "查看合同", Group: "业务资料 · 往来单位 · 合同", Description: "查看往来单位合同"},
	{Key: PartnerContractCreate, Name: "新建合同", Group: "业务资料 · 往来单位 · 合同", Description: "新建往来单位合同", Requires: []string{PartnerContractRead}},
	{Key: PartnerContractUpdate, Name: "编辑合同", Group: "业务资料 · 往来单位 · 合同", Description: "修改往来单位合同", Requires: []string{PartnerContractRead}},
	{Key: PartnerSettlementRuleRead, Name: "查看收款约定", Group: "业务资料 · 往来单位 · 收款约定", Description: "查看客户收款约定"},
	{Key: PartnerSettlementRuleCreate, Name: "新建收款约定", Group: "业务资料 · 往来单位 · 收款约定", Description: "新建客户收款约定", Requires: []string{PartnerSettlementRuleRead}},
	{Key: PartnerSettlementRuleUpdate, Name: "编辑收款约定", Group: "业务资料 · 往来单位 · 收款约定", Description: "修改客户收款约定", Requires: []string{PartnerSettlementRuleRead}},
	{Key: PartnerAttachmentRead, Name: "查看单位附件", Group: "业务资料 · 往来单位 · 附件", Description: "查看往来单位附件"},
	{Key: PartnerAttachmentRegister, Name: "登记单位附件", Group: "业务资料 · 往来单位 · 附件", Description: "登记往来单位附件元数据", Requires: []string{PartnerAttachmentRead}},
	{Key: PartnerShippingPresetRead, Name: "查看单证预设", Group: "业务资料 · 往来单位 · 单证预设", Description: "查看往来单位常用单证预设"},
	{Key: PartnerShippingPresetCreate, Name: "新建单证预设", Group: "业务资料 · 往来单位 · 单证预设", Description: "新建往来单位常用单证预设", Requires: []string{PartnerShippingPresetRead}},
	{Key: PartnerShippingPresetUpdate, Name: "编辑单证预设", Group: "业务资料 · 往来单位 · 单证预设", Description: "维护本往来单位的单证预设与关联，共享资源的内容和启停另需编辑资源备忘权限", Requires: []string{PartnerShippingPresetRead}},
	{Key: PartnerAuditRead, Name: "查看单位操作记录", Group: "业务资料 · 往来单位 · 审计", Description: "查看往来单位操作记录"},
	{Key: PartnerAssignmentOptionRead, Name: "查看责任人选项", Group: "业务资料 · 往来单位 · 责任人", Description: "查看往来单位责任人候选项"},
	{Key: MasterDataCurrencyRead, Name: "查看币种", Group: "主数据 · 公共字典", Description: "查看币种字典"},
	{Key: MasterDataCurrencyUpdate, Name: "管理币种启用状态", Group: "主数据 · 公共字典", Description: "管理全球币种主库或当前公司的结算币种启用状态", Requires: []string{MasterDataCurrencyRead}},
	{Key: MasterDataAdministrativeRegionRead, Name: "查看行政区划", Group: "主数据 · 公共字典", Description: "查看行政区划字典"},
	{Key: MasterDataOptionRead, Name: "查看订单选项", Group: "主数据 · 公共字典", Description: "查看订单表单的聚合选项"},
	{Key: MasterDataItemRead, Name: "查看目录项", Group: "主数据 · 基础目录", Description: "查看主数据基础目录项"},
	{Key: MasterDataItemCreate, Name: "新建目录项", Group: "主数据 · 基础目录", Description: "新建主数据基础目录项", Requires: []string{MasterDataItemRead}},
	{Key: MasterDataItemUpdate, Name: "编辑目录项", Group: "主数据 · 基础目录", Description: "修改主数据基础目录项", Requires: []string{MasterDataItemRead}},
	{Key: MasterDataItemImport, Name: "导入目录项", Group: "主数据 · 基础目录", Description: "批量导入主数据基础目录项", Requires: []string{MasterDataItemRead}},
	{Key: MasterDataPortRead, Name: "查看港口", Group: "主数据 · 港口", Description: "查看港口资料"},
	{Key: MasterDataPortCreate, Name: "新建港口", Group: "主数据 · 港口", Description: "新建港口资料", Requires: []string{MasterDataPortRead}},
	{Key: MasterDataPortUpdate, Name: "编辑港口", Group: "主数据 · 港口", Description: "修改港口资料", Requires: []string{MasterDataPortRead}},
	{Key: MasterDataAirportRead, Name: "查看机场", Group: "主数据 · 机场", Description: "查看机场资料"},
	{Key: MasterDataAirportCreate, Name: "新建机场", Group: "主数据 · 机场", Description: "新建机场资料", Requires: []string{MasterDataAirportRead}},
	{Key: MasterDataAirportUpdate, Name: "编辑机场", Group: "主数据 · 机场", Description: "修改机场资料", Requires: []string{MasterDataAirportRead}},
	{Key: MasterDataAirlineRead, Name: "查看航空公司", Group: "主数据 · 航空公司", Description: "查看航空公司资料"},
	{Key: MasterDataAirlineCreate, Name: "新建航空公司", Group: "主数据 · 航空公司", Description: "新建航空公司资料", Requires: []string{MasterDataAirlineRead}},
	{Key: MasterDataAirlineUpdate, Name: "编辑航空公司", Group: "主数据 · 航空公司", Description: "修改航空公司资料", Requires: []string{MasterDataAirlineRead}},
	{Key: MasterDataShippingLineRead, Name: "查看船公司", Group: "主数据 · 船公司", Description: "查看船公司资料"},
	{Key: MasterDataShippingLineCreate, Name: "新建船公司", Group: "主数据 · 船公司", Description: "新建船公司资料", Requires: []string{MasterDataShippingLineRead}},
	{Key: MasterDataShippingLineUpdate, Name: "编辑船公司", Group: "主数据 · 船公司", Description: "修改船公司资料", Requires: []string{MasterDataShippingLineRead}},
	{Key: MasterDataNumberRuleRead, Name: "查看编号规则", Group: "主数据 · 编号规则", Description: "查看业务编号规则"},
	{Key: MasterDataNumberRuleCreate, Name: "新建编号规则", Group: "主数据 · 编号规则", Description: "新建业务编号规则", Requires: []string{MasterDataNumberRuleRead}},
	{Key: MasterDataNumberRuleUpdate, Name: "编辑编号规则", Group: "主数据 · 编号规则", Description: "修改业务编号规则", Requires: []string{MasterDataNumberRuleRead}},
}, orderManifest()...)

type orderPermissionDefinition struct {
	operation     OrderOperation
	name          string
	resource      string
	description   string
	businessTypes []OrderBusinessType
}

var orderPermissionDefinitions = []orderPermissionDefinition{
	{operation: OrderRead, name: "查看订单", resource: "订单", description: "查看当前数据范围内的订单"},
	{operation: OrderCreate, name: "新建订单", resource: "订单", description: "新建订单并检查业务编号"},
	{operation: OrderUpdate, name: "编辑订单", resource: "订单", description: "修改订单基础与业务资料"},
	{operation: OrderDelete, name: "删除草稿订单", resource: "订单", description: "删除尚未发生下游业务记录的草稿订单"},
	{operation: OrderTransition, name: "流转订单状态", resource: "订单", description: "执行订单状态流转"},
	{operation: OrderAttachmentRead, name: "查看附件", resource: "附件", description: "查看订单附件"}, {operation: OrderAttachmentRegister, name: "管理附件", resource: "附件", description: "登记订单附件元数据与解除引用"},
	{operation: OrderPersonnelRead, name: "查看协作人员", resource: "协作人员", description: "查看订单协作人员"},
	{operation: OrderContainerRead, name: "查看集装箱", resource: "集装箱", description: "查看订单集装箱"}, {operation: OrderContainerCreate, name: "新增集装箱", resource: "集装箱", description: "新增订单集装箱"}, {operation: OrderContainerUpdate, name: "编辑集装箱", resource: "集装箱", description: "修改订单集装箱"}, {operation: OrderContainerDelete, name: "删除集装箱", resource: "集装箱", description: "删除订单集装箱"},
	{operation: OrderCargoItemRead, name: "查看货物明细", resource: "货物", description: "查看订单货物明细"}, {operation: OrderCargoItemCreate, name: "新增货物明细", resource: "货物", description: "新增订单货物明细"}, {operation: OrderCargoItemUpdate, name: "编辑货物明细", resource: "货物", description: "修改订单货物明细"}, {operation: OrderCargoItemDelete, name: "删除货物明细", resource: "货物", description: "删除订单货物明细"},
	{operation: OrderAbnormalCaseRead, name: "查看异常事件", resource: "异常", description: "查看订单异常事件"}, {operation: OrderAbnormalCaseCreate, name: "登记异常事件", resource: "异常", description: "登记订单异常事件"}, {operation: OrderAbnormalCaseResolve, name: "处理异常事件", resource: "异常", description: "解决或重新打开订单异常事件"}, {operation: OrderAbnormalCaseDelete, name: "删除异常事件", resource: "异常", description: "删除订单异常事件"},
	{operation: OrderReleasePodRead, name: "查看放货凭证", resource: "放货", description: "查看订单放货凭证"}, {operation: OrderReleasePodCreate, name: "新增放货凭证", resource: "放货", description: "新增订单放货凭证"}, {operation: OrderReleasePodUpdate, name: "编辑放货凭证", resource: "放货", description: "修改订单放货凭证"}, {operation: OrderReleasePodTransition, name: "流转放货状态", resource: "放货", description: "执行放货状态流转"}, {operation: OrderReleasePodDelete, name: "删除放货凭证", resource: "放货", description: "删除订单放货凭证"},
	{operation: OrderFeeRead, name: "查看单票订单费用", resource: "费用", description: "查看本品类每票订单的应收应付费用"},
	{operation: OrderFeeCreate, name: "新增单票订单费用", resource: "费用", description: "在本品类订单新增应收应付费用，支持整表提交新增行"},
	{operation: OrderFeeUpdate, name: "编辑单票订单费用", resource: "费用", description: "维护本品类订单既有费用的费目、结算单位、币种、数量、单价和备注，手调汇率或税率另需对应专权"},
	{operation: OrderFeeDelete, name: "删除单票订单费用", resource: "费用", description: "删除本品类订单未锁定且未被活动账单占用的可删除费用"},
	{operation: OrderSplit, name: "拆票", resource: "订单", description: "执行海运出口拆票", businessTypes: []OrderBusinessType{OrderBusinessSE}},
	{operation: OrderReassign, name: "整体改配", resource: "订单", description: "执行海运出口整体改配", businessTypes: []OrderBusinessType{OrderBusinessSE}},
	{operation: OrderLock, name: "审核锁单、直解与费用补审", resource: "订单", description: "审核并锁定本品类订单及费用，直接解锁，审批锁单后的费用新增、更改与作废"},
	{operation: OrderAmend, name: "改单", resource: "订单", description: "执行海运出口单证改单", businessTypes: []OrderBusinessType{OrderBusinessSE}},
	{operation: OrderVoid, name: "作废提单", resource: "订单", description: "执行海运出口单证作废", businessTypes: []OrderBusinessType{OrderBusinessSE}},
	{operation: OrderSwitch, name: "Switch B/L", resource: "订单", description: "执行海运出口换单（Switch B/L）", businessTypes: []OrderBusinessType{OrderBusinessSE}},
}

func OrderPermission(businessType OrderBusinessType, operation OrderOperation) string {
	if operation == OrderTransportUpdate {
		switch businessType {
		case OrderBusinessSE:
			operation = OrderReassign
		case OrderBusinessSI:
			operation = OrderUpdate
		default:
			return ""
		}
	}
	if !businessType.Valid() || !operation.Valid() {
		return ""
	}
	for _, def := range orderPermissionDefinitions {
		if def.operation == operation && len(def.businessTypes) > 0 {
			supported := false
			for _, bt := range def.businessTypes {
				if bt == businessType {
					supported = true
					break
				}
			}
			if !supported {
				return ""
			}
		}
	}
	return fmt.Sprintf("business.order.%s.%s", businessType.code(), operation)
}

func (v OrderBusinessType) Valid() bool {
	// 保留未上线的业务枚举，供订单数据与单证契约使用。
	if v == OrderBusinessLand || v == OrderBusinessRail {
		return true
	}
	for _, businessType := range orderBusinessTypes {
		if v == businessType {
			return true
		}
	}
	return false
}

func (v OrderBusinessType) code() string {
	return map[OrderBusinessType]string{
		OrderBusinessSE:   "se",
		OrderBusinessSI:   "si",
		OrderBusinessAE:   "ae",
		OrderBusinessAI:   "ai",
		OrderBusinessLand: "land",
		OrderBusinessRail: "rail",
	}[v]
}

func (v OrderBusinessType) name() string {
	return map[OrderBusinessType]string{
		OrderBusinessSE:   "海运出口（SE）",
		OrderBusinessSI:   "海运进口（SI）",
		OrderBusinessAE:   "空运出口（AE）",
		OrderBusinessAI:   "空运进口（AI）",
		OrderBusinessLand: "陆运（LAND）",
		OrderBusinessRail: "铁路（RAIL）",
	}[v]
}

// OrderBusinessTypes 返回权限目录支持的全部订单业务类型副本。
func OrderBusinessTypes() []OrderBusinessType {
	return append([]OrderBusinessType(nil), orderBusinessTypes...)
}

func (v OrderOperation) Valid() bool {
	if v == OrderTransportUpdate {
		return true
	}
	for _, definition := range orderPermissionDefinitions {
		if definition.operation == v {
			return true
		}
	}
	return false
}

func orderManifest() []Permission {
	items := make([]Permission, 0, len(orderBusinessTypes)*len(orderPermissionDefinitions))
	for _, businessType := range orderBusinessTypes {
		for _, definition := range orderPermissionDefinitions {
			if len(definition.businessTypes) > 0 {
				supported := false
				for _, bt := range definition.businessTypes {
					if bt == businessType {
						supported = true
						break
					}
				}
				if !supported {
					continue
				}
			}
			items = append(items, Permission{Key: OrderPermission(businessType, definition.operation), Name: fmt.Sprintf("%s %s", businessType.name(), definition.name), Group: fmt.Sprintf("订单管理 · %s · %s", businessType.name(), definition.resource), Description: definition.description, Requires: orderPermissionRequires(businessType, definition.operation)})
		}
	}
	return items
}

// orderPermissionRequires 推导订单权限依赖：操作权限依赖同资源读权限，子资源
// 权限（集装箱、费用等）还依赖该业务线的订单读权限。
func orderPermissionRequires(businessType OrderBusinessType, operation OrderOperation) []string {
	orderRead := OrderPermission(businessType, OrderRead)
	if operation == OrderLock {
		return []string{orderRead, OrderPermission(businessType, OrderFeeRead)}
	}
	if operation == OrderSplit || operation == OrderReassign || operation == OrderAmend || operation == OrderVoid || operation == OrderSwitch {
		return []string{orderRead, OrderPermission(businessType, OrderUpdate)}
	}
	resource := ""
	action := string(operation)
	if prefix, suffix, found := strings.Cut(string(operation), "."); found {
		resource, action = prefix, suffix
	}
	switch {
	case resource == "" && action == "read":
		return nil
	case resource == "", action == "read":
		return []string{orderRead}
	default:
		return []string{OrderPermission(businessType, OrderOperation(resource+".read")), orderRead}
	}
}

func Manifest() []Permission { return append([]Permission(nil), manifest...) }

var manifestByKey = func() map[string]Permission {
	definitions := make(map[string]Permission, len(manifest))
	for _, definition := range manifest {
		definitions[definition.Key] = definition
	}
	return definitions
}()

// IsManifestPermission 报告权限码是否仍由当前清单定义。
func IsManifestPermission(key string) bool {
	_, ok := manifestByKey[key]
	return ok
}

// ResolveDependencies 返回 granted 连同其全部传递依赖的闭包：新增依赖按深度
// 优先追加在原键之后并去重，不在 Manifest 中的键原样保留，维持调用方语义。
func ResolveDependencies(granted []string) []string {
	seen := make(map[string]struct{}, len(granted))
	result := make([]string, 0, len(granted))
	var visit func(key string)
	visit = func(key string) {
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		result = append(result, key)
		for _, required := range manifestByKey[key].Requires {
			visit(required)
		}
	}
	for _, key := range granted {
		visit(key)
	}
	return result
}

// IsCompanyBusinessPermission 包含经营读取、办理和公司财务配置，系统工作台不授予。
// 汇率完全下沉分公司：汇率读写全部属于公司业务权限；费用设置保持系统模板与
// 公司配置的双工作台授权不变。
func IsCompanyBusinessPermission(key string) bool {
	if strings.HasPrefix(key, "business.") {
		return true
	}
	if strings.HasPrefix(key, "system.finance.") {
		return !strings.HasPrefix(key, "system.finance.fee_setting.")
	}
	return strings.HasPrefix(key, "system.master_data.number_rule.")
}

// IsSystemManagementPermission 系统专属治理权限与公共字典写权限仅由系统管理工作台持有。
// 用户、角色及组织管理可用于公司内部管理，不因 system 前缀被归为系统专属。
func IsSystemManagementPermission(key string) bool {
	if key == MasterDataCurrencyUpdate {
		return false
	}
	if key == UserResetPassword || key == UserTerminate || key == UserAuthorizeDingTalk || key == UserDingTalkDirectorySync || key == NotificationPreview || key == NotificationTestSend {
		return true
	}
	return strings.HasPrefix(key, "system.master_data.") && !strings.HasPrefix(key, "system.master_data.number_rule.") && !strings.HasSuffix(key, ".read")
}

// PermissionAllowedInWorkspace 是运行时投影、角色写入和权限同步共用的边界。
func PermissionAllowedInWorkspace(key string, system bool) bool {
	if system {
		return !IsCompanyBusinessPermission(key)
	}
	return !IsSystemManagementPermission(key)
}
