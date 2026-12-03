package biz

import "github.com/google/wire"

// ProviderSet 汇集各业务域用例的装配入口。
var ProviderSet = wire.NewSet(
	// 认证与组织治理。
	wire.NewSet(
		NewAuthUsecase,
		NewPasskeyUsecase,
		NewPasswordResetUsecase,
		NewAdminUsecase,
	),
	// 主数据与订单配置。
	wire.NewSet(
		NewMasterDataUsecase,
		NewIndustryReferenceUsecase,
		NewReferenceDataUsecase,
		NewOrderConfigUsecase,
	),
	// 往来单位与企业资源。
	wire.NewSet(
		NewPartnerUsecase,
		NewPartnerAccountUsecase,
		NewPartnerContractUsecase,
		NewPartnerSettlementRuleUsecase,
		NewPartnerAttachmentUsecase,
		NewPartnerShippingPresetUsecase,
		NewPartnerInvoiceProfileUsecase,
		NewPartnerCreditUsecase,
		NewEnterpriseResourceUsecase,
	),
	// 订单与海空业务。
	wire.NewSet(
		NewOrderUsecase,
		NewOrderLockUsecase,
		NewOrderAttachmentUsecase,
		NewOrderPersonnelUsecase,
		NewOrderContainerUsecase,
		NewOrderCargoItemUsecase,
		NewOrderShippingDocumentUsecase,
		NewOrderReleasePodUsecase,
		NewOrderAbnormalCaseUsecase,
		NewAirExportUsecase,
		NewAirWeightUsecase,
		NewSeaDocumentUsecase,
		NewSeaDocumentChangeUsecase,
		NewSeaSharedContainerUsecase,
		NewSeaOrderChangeUsecase,
	),
	// 费用与财务。
	wire.NewSet(
		NewExchangeRateUsecase,
		NewExchangeRateReminderUsecase,
		NewFeeCatalogUsecase,
		NewOrderFeeUsecase,
		NewOrderFeeReviewUsecase,
		NewOrderFeeSupplementUsecase,
		NewOrderFeeCorrectionUsecase,
		NewSettlementUsecase,
		NewFinanceReportUsecase,
		NewFinanceCustomSettingUsecase,
		NewFinanceBillUsecase,
		NewFinanceInvoiceUsecase,
		NewFinanceCashflowUsecase,
		NewVerificationUsecase,
		NewFinanceNettingUsecase,
		NewCommissionUsecase,
		NewFinanceCommissionApplicationUsecase,
	),
	// 后台任务、钉钉与工作台。
	wire.NewSet(
		NewBackgroundTaskUsecase,
		NewNotificationUsecase,
		NewNotificationTestUsecase,
		NewDingTalkApprovalUsecase,
		NewDingTalkDirectoryUsecase,
		NewObjectDeletionUsecase,
		NewWorkbenchUsecase,
	),
)
