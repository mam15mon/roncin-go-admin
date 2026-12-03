package service

import "github.com/google/wire"

// ProviderSet 汇集各业务域传输服务的装配入口。
var ProviderSet = wire.NewSet(
	// 认证与组织治理。
	wire.NewSet(
		NewAuthService,
		NewPasskeyService,
		NewAdminService,
	),
	// 主数据与往来单位。
	wire.NewSet(
		NewMasterDataService,
		NewPartnerService,
		NewEnterpriseResourceService,
	),
	// 订单与海空业务。
	wire.NewSet(
		NewOrderService,
		NewOrderLockService,
		NewOrderAttachmentService,
		NewOrderPersonnelService,
		NewOrderContainerService,
		NewOrderCargoItemService,
		NewOrderShippingDocumentService,
		NewOrderAbnormalCaseService,
		NewOrderReleasePodService,
		NewAirExportService,
		NewAirWeightService,
		NewSeaDocumentService,
		NewSeaSharedContainerService,
		NewSeaOrderChangeService,
	),
	// 费用与财务。
	wire.NewSet(
		NewExchangeRateService,
		NewFeeCatalogService,
		NewOrderFeeService,
		NewSettlementService,
		NewFinanceReportService,
	),
	// 后台任务与工作台。
	wire.NewSet(
		NewBackgroundTaskService,
		NewWorkbenchService,
	),
)
