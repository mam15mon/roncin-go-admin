package server

import (
	"log/slog"
	nethttp "net/http"

	"github.com/go-kratos/kratos/contrib/otel/v3/tracing"
	"github.com/go-kratos/kratos/v3/transport/http"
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
	"github.com/roncin/roncin-go-admin/server/internal/webassets"
)

// NewHTTPServer 创建业务 HTTP 服务。
func NewHTTPServer(
	c *conf.Server,
	clientIPResolver requestmeta.ClientIPResolver,
	services RegisteredServices,
	authDeps AuthDependencies,
	approvalUsecase *biz.DingTalkApprovalUsecase,
	readiness ReadinessChecker,
	logger *slog.Logger,
) *http.Server {
	var opts = []http.ServerOption{
		http.ResponseEncoder(encodeResponse),
		http.Filter(securityHeaders),
		http.Middleware(
			Recovery(logger),
			tracing.Server(),
			clientIPResolver.Middleware(),
			requestmeta.Metrics(),
			requestmeta.Logging(logger),
			Authorization(
				authDeps.AuthUsecase,
				authDeps.SessionPolicy,
				authDeps.OrderUsecase,
				authDeps.PartnerUsecase,
				authDeps.AirExportUsecase,
			),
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
	enterpriseresourcev1.RegisterEnterpriseResourceServiceHTTPServer(srv, services.EnterpriseResource)
	authv1.RegisterAuthServiceHTTPServer(srv, services.Auth)
	authv1.RegisterPasskeyServiceHTTPServer(srv, services.Passkey)
	partnerv1.RegisterPartnerServiceHTTPServer(srv, services.Partner)
	adminv1.RegisterAdminServiceHTTPServer(srv, services.Admin)
	masterdatav1.RegisterMasterDataServiceHTTPServer(srv, services.MasterData)
	registerOrderAndSharedContainerHTTPServices(srv, services.Order, services.SeaSharedContainer)
	orderv1.RegisterAirExportServiceHTTPServer(srv, services.AirExport)
	orderv1.RegisterAirWeightServiceHTTPServer(srv, services.AirWeight)
	orderv1.RegisterOrderLockServiceHTTPServer(srv, services.OrderLock)
	orderv1.RegisterOrderAttachmentServiceHTTPServer(srv, services.OrderAttachment)
	orderv1.RegisterOrderPersonnelServiceHTTPServer(srv, services.OrderPersonnel)
	taskv1.RegisterBackgroundTaskServiceHTTPServer(srv, services.BackgroundTask)
	orderv1.RegisterOrderContainerServiceHTTPServer(srv, services.OrderContainer)
	orderv1.RegisterOrderCargoItemServiceHTTPServer(srv, services.OrderCargoItem)
	orderv1.RegisterOrderShippingDocumentServiceHTTPServer(srv, services.OrderShippingDocument)
	orderv1.RegisterSeaDocumentServiceHTTPServer(srv, services.SeaDocument)
	orderv1.RegisterSeaOrderChangeServiceHTTPServer(srv, services.SeaOrderChange)
	orderv1.RegisterOrderAbnormalCaseServiceHTTPServer(srv, services.OrderAbnormalCase)
	orderv1.RegisterOrderReleasePodServiceHTTPServer(srv, services.OrderReleasePod)
	financev1.RegisterExchangeRateServiceHTTPServer(srv, services.ExchangeRate)
	financev1.RegisterFeeCatalogServiceHTTPServer(srv, services.FeeCatalog)
	orderv1.RegisterOrderFeeServiceHTTPServer(srv, services.OrderFee)
	financev1.RegisterSettlementServiceHTTPServer(srv, services.Settlement)
	financev1.RegisterFinanceReportServiceHTTPServer(srv, services.FinanceReport)
	workbenchv1.RegisterWorkbenchServiceHTTPServer(srv, services.Workbench)
	registerDingTalkApprovalCallback(srv, approvalUsecase, logger)
	registerHealthHandlers(srv, readiness)
	srv.HandlePrefix("/", webassets.Handler(services.Auth.DingTalkLoginBootstrap))
	return srv
}

func securityHeaders(next nethttp.Handler) nethttp.Handler {
	return nethttp.HandlerFunc(func(response nethttp.ResponseWriter, request *nethttp.Request) {
		response.Header().Set("X-Content-Type-Options", "nosniff")
		response.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(response, request)
	})
}

// 共享箱集合使用 /orders 下的静态路径，必须先于订单详情 /orders/{id} 注册。
// Kratos 按注册顺序匹配；否则静态片段会被当作订单 ID 并在鉴权时误报无权限。
func registerOrderAndSharedContainerHTTPServices(srv *http.Server, order orderv1.OrderServiceHTTPServer, shared orderv1.SeaSharedContainerServiceHTTPServer) {
	orderv1.RegisterSeaSharedContainerServiceHTTPServer(srv, shared)
	orderv1.RegisterOrderServiceHTTPServer(srv, order)
}
