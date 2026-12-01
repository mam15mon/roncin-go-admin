package server

import (
	"log/slog"

	"github.com/go-kratos/kratos/contrib/otel/v3/tracing"
	"github.com/go-kratos/kratos/v3/transport/http"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	adminv1 "github.com/roncin/roncin-go-admin/server/api/admin/v1"
	authv1 "github.com/roncin/roncin-go-admin/server/api/auth/v1"
	enterpriseresourcev1 "github.com/roncin/roncin-go-admin/server/api/enterprise_resource/v1"
	financev1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	masterdatav1 "github.com/roncin/roncin-go-admin/server/api/masterdata/v1"
	orderv1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	partnerv1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	taskv1 "github.com/roncin/roncin-go-admin/server/api/task/v1"
	workbenchv1 "github.com/roncin/roncin-go-admin/server/api/workbench/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
	"github.com/roncin/roncin-go-admin/server/internal/platform/requestmeta"
	"github.com/roncin/roncin-go-admin/server/internal/service"
	"github.com/roncin/roncin-go-admin/server/internal/webassets"
)

// NewHTTPServer new an HTTP server.
func NewHTTPServer(c *conf.Server, clientIPResolver requestmeta.ClientIPResolver, enterpriseResource *service.EnterpriseResourceService, auth *service.AuthService, passkey *service.PasskeyService, partner *service.PartnerService, admin *service.AdminService, masterData *service.MasterDataService, airExport *service.AirExportService, airWeight *service.AirWeightService, order *service.OrderService, orderLock *service.OrderLockService, orderAttachment *service.OrderAttachmentService, orderPersonnel *service.OrderPersonnelService, backgroundTask *service.BackgroundTaskService, orderContainer *service.OrderContainerService, orderCargoItem *service.OrderCargoItemService, shippingDocument *service.OrderShippingDocumentService, seaDocument *service.SeaDocumentService, seaSharedContainer *service.SeaSharedContainerService, seaOrderChange *service.SeaOrderChangeService, abnormalCase *service.OrderAbnormalCaseService, releasePod *service.OrderReleasePodService, exchangeRate *service.ExchangeRateService, feeCatalog *service.FeeCatalogService, orderFee *service.OrderFeeService, settlement *service.SettlementService, financeReport *service.FinanceReportService, workbench *service.WorkbenchService, authUsecase *biz.AuthUsecase, orderUsecase *biz.OrderUsecase, partnerUsecase *biz.PartnerUsecase, airUsecase *biz.AirExportUsecase, approvalUsecase *biz.DingTalkApprovalUsecase, policy *biz.SessionPolicy, readiness ReadinessChecker, logger *slog.Logger) *http.Server {
	var opts = []http.ServerOption{
		http.ResponseEncoder(encodeResponse),
		http.Middleware(
			Recovery(logger),
			tracing.Server(),
			clientIPResolver.Middleware(),
			requestmeta.Metrics(),
			requestmeta.Logging(logger),
			Authorization(authUsecase, policy, orderUsecase, partnerUsecase, airUsecase),
			RequiredFieldsValidator(),
		),
	}
	if c.Http.Network != "" {
		opts = append(opts, http.Network(c.Http.Network))
	}
	if c.Http.Addr != "" {
		opts = append(opts, http.Address(c.Http.Addr))
	}
	if c.Http.Timeout != nil {
		opts = append(opts, http.Timeout(c.Http.Timeout.AsDuration()))
	}
	opts = append(opts, http.ErrorEncoder(encodeError))
	srv := http.NewServer(opts...)
	enterpriseresourcev1.RegisterEnterpriseResourceServiceHTTPServer(srv, enterpriseResource)
	authv1.RegisterAuthServiceHTTPServer(srv, auth)
	authv1.RegisterPasskeyServiceHTTPServer(srv, passkey)
	partnerv1.RegisterPartnerServiceHTTPServer(srv, partner)
	adminv1.RegisterAdminServiceHTTPServer(srv, admin)
	masterdatav1.RegisterMasterDataServiceHTTPServer(srv, masterData)
	registerOrderAndSharedContainerHTTPServices(srv, order, seaSharedContainer)
	orderv1.RegisterAirExportServiceHTTPServer(srv, airExport)
	orderv1.RegisterAirWeightServiceHTTPServer(srv, airWeight)
	orderv1.RegisterOrderLockServiceHTTPServer(srv, orderLock)
	orderv1.RegisterOrderAttachmentServiceHTTPServer(srv, orderAttachment)
	orderv1.RegisterOrderPersonnelServiceHTTPServer(srv, orderPersonnel)
	taskv1.RegisterBackgroundTaskServiceHTTPServer(srv, backgroundTask)
	orderv1.RegisterOrderContainerServiceHTTPServer(srv, orderContainer)
	orderv1.RegisterOrderCargoItemServiceHTTPServer(srv, orderCargoItem)
	orderv1.RegisterOrderShippingDocumentServiceHTTPServer(srv, shippingDocument)
	orderv1.RegisterSeaDocumentServiceHTTPServer(srv, seaDocument)
	orderv1.RegisterSeaOrderChangeServiceHTTPServer(srv, seaOrderChange)
	orderv1.RegisterOrderAbnormalCaseServiceHTTPServer(srv, abnormalCase)
	orderv1.RegisterOrderReleasePodServiceHTTPServer(srv, releasePod)
	financev1.RegisterExchangeRateServiceHTTPServer(srv, exchangeRate)
	financev1.RegisterFeeCatalogServiceHTTPServer(srv, feeCatalog)
	orderv1.RegisterOrderFeeServiceHTTPServer(srv, orderFee)
	financev1.RegisterSettlementServiceHTTPServer(srv, settlement)
	financev1.RegisterFinanceReportServiceHTTPServer(srv, financeReport)
	workbenchv1.RegisterWorkbenchServiceHTTPServer(srv, workbench)
	registerDingTalkApprovalCallback(srv, approvalUsecase, logger)
	registerHealthHandlers(srv, readiness)
	srv.Handle("/metrics", promhttp.Handler())
	srv.HandlePrefix("/", webassets.Handler(auth.DingTalkLoginBootstrap))
	return srv
}

// 共享箱集合使用 /orders 下的静态路径，必须先于订单详情 /orders/{id} 注册。
// Kratos 按注册顺序匹配；否则静态片段会被当作订单 ID 并在鉴权时误报无权限。
func registerOrderAndSharedContainerHTTPServices(srv *http.Server, order orderv1.OrderServiceHTTPServer, shared orderv1.SeaSharedContainerServiceHTTPServer) {
	orderv1.RegisterSeaSharedContainerServiceHTTPServer(srv, shared)
	orderv1.RegisterOrderServiceHTTPServer(srv, order)
}
