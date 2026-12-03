package server

import (
	"github.com/google/wire"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/service"
)

// RegisteredServices 持有 HTTP 和 gRPC 共用的服务实例。
type RegisteredServices struct {
	EnterpriseResource    *service.EnterpriseResourceService
	Auth                  *service.AuthService
	Passkey               *service.PasskeyService
	Partner               *service.PartnerService
	Admin                 *service.AdminService
	MasterData            *service.MasterDataService
	AirExport             *service.AirExportService
	AirWeight             *service.AirWeightService
	Order                 *service.OrderService
	OrderLock             *service.OrderLockService
	OrderAttachment       *service.OrderAttachmentService
	OrderPersonnel        *service.OrderPersonnelService
	BackgroundTask        *service.BackgroundTaskService
	OrderContainer        *service.OrderContainerService
	OrderCargoItem        *service.OrderCargoItemService
	OrderShippingDocument *service.OrderShippingDocumentService
	SeaDocument           *service.SeaDocumentService
	SeaSharedContainer    *service.SeaSharedContainerService
	SeaOrderChange        *service.SeaOrderChangeService
	OrderAbnormalCase     *service.OrderAbnormalCaseService
	OrderReleasePod       *service.OrderReleasePodService
	ExchangeRate          *service.ExchangeRateService
	FeeCatalog            *service.FeeCatalogService
	OrderFee              *service.OrderFeeService
	Settlement            *service.SettlementService
	FinanceReport         *service.FinanceReportService
	Workbench             *service.WorkbenchService
}

// AuthDependencies 持有两个传输层共用的鉴权依赖。
type AuthDependencies struct {
	AuthUsecase      *biz.AuthUsecase
	OrderUsecase     *biz.OrderUsecase
	PartnerUsecase   *biz.PartnerUsecase
	AirExportUsecase *biz.AirExportUsecase
	SessionPolicy    *biz.SessionPolicy
}

// ProviderSet 汇集传输服务与后台工作进程的装配入口。
var ProviderSet = wire.NewSet(
	wire.Struct(new(RegisteredServices), "*"),
	wire.Struct(new(AuthDependencies), "*"),
	NewSessionPolicy,
	NewGRPCServer,
	NewHTTPServer,
	NewMetricsServer,
	NewNotificationWorker,
	NewExchangeRateReminderWorker,
	NewDingTalkApprovalWorker,
	NewObjectDeletionWorker,
	NewDingTalkDirectoryWorker,
)
