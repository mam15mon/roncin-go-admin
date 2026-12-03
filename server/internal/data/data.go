package data

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	_ "github.com/roncin/roncin-go-admin/server/internal/data/ent/runtime"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/go-kratos/kratos/v3/log"
	"github.com/google/wire"
	_ "github.com/jackc/pgx/v5/stdlib"
)

var dingTalkProviderSet = wire.NewSet(
	NewDingTalkIdentityProvider,
	NewDingTalkApprovalGateway,
	NewDingTalkApprovalCallbackCodec,
	NewDingTalkDirectoryRepo,
	wire.Bind(new(biz.DingTalkIdentityProvider), new(*dingTalkIdentityProvider)),
	wire.Bind(new(biz.DingTalkNotificationSender), new(*dingTalkIdentityProvider)),
	wire.Bind(new(biz.DingTalkMessagePreparer), new(*dingTalkIdentityProvider)),
	wire.Bind(new(biz.DingTalkDirectoryGateway), new(*dingTalkIdentityProvider)),
)

// ProviderSet 汇集数据仓储与基础设施的装配入口。
var ProviderSet = wire.NewSet(
	// 数据库与对象存储。
	wire.NewSet(
		NewData,
		wire.Bind(new(biz.Transactor), new(*Data)),
		NewEnterpriseImageStorage,
		NewOrderAttachmentStorage,
		NewObjectStorageDeleter,
	),
	// 认证与组织治理。
	wire.NewSet(
		NewAuthRepo,
		NewPasskeyRepo,
		NewPasswordResetRepo,
		NewAdminRepo,
	),
	// 主数据与订单配置。
	wire.NewSet(
		NewMasterDataRepo,
		NewIndustryReferenceRepo,
		NewReferenceDataRepo,
		NewOrderConfigRepo,
	),
	// 往来单位与企业资源。
	wire.NewSet(
		NewPartnerRepo,
		NewPartnerAccountRepo,
		NewPartnerContractRepo,
		NewPartnerSettlementRuleRepo,
		NewPartnerAttachmentRepo,
		NewPartnerShippingPresetRepo,
		NewPartnerInvoiceProfileRepo,
		NewEnterpriseResourceRepo,
	),
	// 订单与海空业务。
	wire.NewSet(
		NewOrderRepo,
		NewOrderLockRepo,
		NewOrderAttachmentRepo,
		NewOrderPersonnelRepo,
		NewOrderContainerRepo,
		NewOrderCargoItemRepo,
		NewOrderShippingDocumentRepo,
		NewOrderReleasePodRepo,
		NewOrderAbnormalCaseRepo,
		NewAirExportRepo,
		NewAirWeightRepo,
		NewSeaMasterBillRepo,
		NewSeaDocumentRepo,
		NewSeaDocumentChangeRepo,
		NewSeaSharedContainerRepo,
		NewSeaOrderChangeRepo,
	),
	// 费用与财务。
	wire.NewSet(
		NewExchangeRateRepo,
		NewExchangeRateQuoteProvider,
		NewExchangeRateReminderRepo,
		NewFeeCatalogRepo,
		NewOrderFeeRepo,
		NewOrderFeeReviewRepo,
		NewOrderFeeSupplementRepo,
		NewOrderFeeCorrectionRepo,
		NewSettlementRepo,
		NewFinanceReportRepo,
		NewFinanceCustomSettingRepo,
		NewFinanceBillRepo,
		NewFinanceInvoiceRepo,
		NewFinanceCashflowRepo,
		NewVerificationRepo,
		NewFinanceNettingRepo,
		NewCommissionRepo,
		NewFinanceCommissionApplicationRepo,
		wire.Bind(new(biz.PartnerCreditRepo), new(biz.FinanceBillRepo)),
	),
	// 后台任务、钉钉与工作台。
	wire.NewSet(
		dingTalkProviderSet,
		NewBackgroundTaskRepo,
		NewBackgroundTaskScheduler,
		NewNotificationRepo,
		NewDingTalkApprovalRepo,
		NewObjectDeletionRepo,
		NewWorkbenchRepo,
	),
)

// Data holds the long-lived storage clients shared by repos.
type Data struct {
	db    *ent.Client
	sqlDB *sql.DB
}

// Ping verifies that the primary database is reachable.
func (d *Data) Ping(ctx context.Context) error {
	return d.sqlDB.PingContext(ctx)
}

// NewData opens the database client and returns it with a cleanup function.
func NewData(c *conf.Data, logger *slog.Logger) (*Data, func(), error) {
	dc := c.GetDatabase()
	if dc.GetDriver() != dialect.Postgres {
		return nil, nil, fmt.Errorf("unsupported database driver %q: expected postgres", dc.GetDriver())
	}
	if dc.GetSource() == "" {
		return nil, nil, fmt.Errorf("database source is required")
	}
	sqlDB, err := sql.Open("pgx", dc.GetSource())
	if err != nil {
		return nil, nil, err
	}
	if dc.GetMaxOpenConnections() > 0 {
		sqlDB.SetMaxOpenConns(int(dc.GetMaxOpenConnections()))
	}
	if dc.GetMaxIdleConnections() > 0 {
		sqlDB.SetMaxIdleConns(int(dc.GetMaxIdleConnections()))
	}
	if dc.GetConnectionMaxLifetime() != nil {
		sqlDB.SetConnMaxLifetime(dc.GetConnectionMaxLifetime().AsDuration())
	}
	pingCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := sqlDB.PingContext(pingCtx); err != nil {
		sqlDB.Close()
		return nil, nil, fmt.Errorf("connect database: %w", err)
	}
	db := ent.NewClient(
		ent.Driver(entsql.OpenDB(dialect.Postgres, sqlDB)),
		ent.Log(func(values ...any) {
			logger.Debug("ent query", slog.String("statement", redactEntDebugMessage(fmt.Sprint(values...))))
		}),
	)
	if dc.GetDebug() {
		db = db.Debug()
	}
	// Auto migration is a convenience for local development. In production,
	// apply schema changes as a separate reviewed step instead.
	if dc.GetAutoMigrate() {
		if err := db.Schema.Create(context.Background()); err != nil {
			db.Close()
			return nil, nil, err
		}
	}
	cleanup := func() {
		log.Info("closing the data resources")
		if err := db.Close(); err != nil {
			log.Error("failed closing the database", "err", err)
		}
	}
	return &Data{db: db, sqlDB: sqlDB}, cleanup, nil
}

func redactEntDebugMessage(message string) string {
	if index := strings.Index(message, " args="); index >= 0 {
		return message[:index] + " args=[REDACTED]"
	}
	return message
}
