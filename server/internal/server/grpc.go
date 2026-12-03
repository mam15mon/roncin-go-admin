package server

import (
	"log/slog"

	"github.com/go-kratos/kratos/contrib/otel/v3/tracing"
	"github.com/go-kratos/kratos/v3/transport/grpc"
	adminv1 "github.com/roncin/roncin-go-admin/server/api/admin/v1"
	authv1 "github.com/roncin/roncin-go-admin/server/api/auth/v1"
	enterpriseresourcev1 "github.com/roncin/roncin-go-admin/server/api/enterprise_resource/v1"
	financev1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	masterdatav1 "github.com/roncin/roncin-go-admin/server/api/masterdata/v1"
	orderv1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	partnerv1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	taskv1 "github.com/roncin/roncin-go-admin/server/api/task/v1"
	workbenchv1 "github.com/roncin/roncin-go-admin/server/api/workbench/v1"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
	"github.com/roncin/roncin-go-admin/server/internal/platform/requestmeta"
)

// NewGRPCServer 创建业务 gRPC 服务。
func NewGRPCServer(c *conf.Server, services RegisteredServices, authDeps AuthDependencies, logger *slog.Logger) *grpc.Server {
	var opts = []grpc.ServerOption{
		grpc.Middleware(
			Recovery(logger),
			tracing.Server(),
			requestmeta.Middleware(),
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
	if c.Grpc.Network != "" {
		opts = append(opts, grpc.Network(c.Grpc.Network))
	}
	if c.Grpc.Addr != "" {
		opts = append(opts, grpc.Address(c.Grpc.Addr))
	}
	if c.Grpc.Timeout != nil {
		opts = append(opts, grpc.Timeout(c.Grpc.Timeout.AsDuration()))
	}
	srv := grpc.NewServer(opts...)
	enterpriseresourcev1.RegisterEnterpriseResourceServiceServer(srv, services.EnterpriseResource)
	authv1.RegisterAuthServiceServer(srv, services.Auth)
	authv1.RegisterPasskeyServiceServer(srv, services.Passkey)
	partnerv1.RegisterPartnerServiceServer(srv, services.Partner)
	adminv1.RegisterAdminServiceServer(srv, services.Admin)
	masterdatav1.RegisterMasterDataServiceServer(srv, services.MasterData)
	orderv1.RegisterOrderServiceServer(srv, services.Order)
	orderv1.RegisterAirExportServiceServer(srv, services.AirExport)
	orderv1.RegisterAirWeightServiceServer(srv, services.AirWeight)
	orderv1.RegisterOrderLockServiceServer(srv, services.OrderLock)
	orderv1.RegisterOrderAttachmentServiceServer(srv, services.OrderAttachment)
	orderv1.RegisterOrderPersonnelServiceServer(srv, services.OrderPersonnel)
	taskv1.RegisterBackgroundTaskServiceServer(srv, services.BackgroundTask)
	orderv1.RegisterOrderContainerServiceServer(srv, services.OrderContainer)
	orderv1.RegisterOrderCargoItemServiceServer(srv, services.OrderCargoItem)
	orderv1.RegisterOrderShippingDocumentServiceServer(srv, services.OrderShippingDocument)
	orderv1.RegisterSeaDocumentServiceServer(srv, services.SeaDocument)
	orderv1.RegisterSeaSharedContainerServiceServer(srv, services.SeaSharedContainer)
	orderv1.RegisterSeaOrderChangeServiceServer(srv, services.SeaOrderChange)
	orderv1.RegisterOrderAbnormalCaseServiceServer(srv, services.OrderAbnormalCase)
	orderv1.RegisterOrderReleasePodServiceServer(srv, services.OrderReleasePod)
	financev1.RegisterExchangeRateServiceServer(srv, services.ExchangeRate)
	financev1.RegisterFeeCatalogServiceServer(srv, services.FeeCatalog)
	orderv1.RegisterOrderFeeServiceServer(srv, services.OrderFee)
	financev1.RegisterSettlementServiceServer(srv, services.Settlement)
	financev1.RegisterFinanceReportServiceServer(srv, services.FinanceReport)
	workbenchv1.RegisterWorkbenchServiceServer(srv, services.Workbench)
	return srv
}
