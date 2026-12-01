package main

import (
	"context"
	"database/sql"
	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"flag"
	"fmt"
	"github.com/google/uuid"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"log/slog"
	"os"
	"sort"
	"strings"
	"time"
)

type seedContext struct {
	administratorProvisioning *data.AdministratorProvisioningSummary
	tx                        *ent.Tx
	systemWorkspace           *ent.Organization
	company                   *ent.Organization
	adminUser                 *ent.User
	users                     map[string]*ent.User
	ports                     map[string]*ent.Port
	shippingLines             map[string]*ent.ShippingLine
	billingUnits              map[string]*ent.BillingUnit
	taxableSvcs               map[string]*ent.TaxableService
	containerSpecs            map[string]*ent.MasterDataItem
	feeSettings               map[string]*ent.FeeSetting
	partners                  map[string]*ent.Partner
	orders                    map[string]*ent.Order
	newOrderIDs               map[uuid.UUID]bool
	orderFees                 map[string]*ent.OrderFee
	airOrders                 []*ent.Order
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	apply := flag.Bool("apply", false, "将开发测试数据写入数据库")
	flag.Parse()

	dbSource := strings.TrimSpace(os.Getenv("DATABASE_SOURCE"))
	if dbSource == "" {
		logger.Error("缺少 DATABASE_SOURCE 环境变量")
		os.Exit(1)
	}

	sqlDB, err := sql.Open("pgx", dbSource)
	if err != nil {
		logger.Error("连接数据库驱动失败", "error", err)
		os.Exit(1)
	}
	defer sqlDB.Close()

	client := ent.NewClient(ent.Driver(entsql.OpenDB(dialect.Postgres, sqlDB)))
	defer client.Close()

	ctx := context.Background()
	if !*apply {
		fmt.Println("【开发测试种子同步 - 预览模式】")
		fmt.Println("当前为只读检测模式。追加 -apply 参数即可执行完整的数据写入：")
		fmt.Println("  pnpm run sync:dev")
		return
	}

	fmt.Println("【开始同步开发测试数据...】")

	sc, err := runSeed(ctx, client)
	if err != nil {
		logger.Error("开发测试数据同步失败", "error", err)
		os.Exit(1)
	}
	printSeedSummary(sc)
}

func runSeed(ctx context.Context, client *ent.Client) (*seedContext, error) {
	var sc *seedContext
	err := data.WithClientTx(ctx, client, func(tx *ent.Tx) error {
		sc = &seedContext{
			tx:             tx,
			users:          make(map[string]*ent.User),
			ports:          make(map[string]*ent.Port),
			shippingLines:  make(map[string]*ent.ShippingLine),
			billingUnits:   make(map[string]*ent.BillingUnit),
			taxableSvcs:    make(map[string]*ent.TaxableService),
			containerSpecs: make(map[string]*ent.MasterDataItem),
			feeSettings:    make(map[string]*ent.FeeSetting),
			partners:       make(map[string]*ent.Partner),
			orders:         make(map[string]*ent.Order),
			newOrderIDs:    make(map[uuid.UUID]bool),
			orderFees:      make(map[string]*ent.OrderFee),
		}

		if err := seedOrganizationAndStaff(ctx, sc); err != nil {
			return fmt.Errorf("组织与员工同步失败: %w", err)
		}
		if err := seedReferenceData(ctx, sc); err != nil {
			return fmt.Errorf("基础参考数据（港口/船司）同步失败: %w", err)
		}
		if err := seedFinanceMasterData(ctx, sc); err != nil {
			return fmt.Errorf("财务主数据（计费单位/税目/费用/汇率）同步失败: %w", err)
		}
		if err := seedPartners(ctx, sc); err != nil {
			return fmt.Errorf("往来单位同步失败: %w", err)
		}
		if err := seedOrdersAndFees(ctx, sc); err != nil {
			return fmt.Errorf("业务订单与费用明细同步失败: %w", err)
		}
		if err := seedFinanceBillsAndCashflows(ctx, sc); err != nil {
			return fmt.Errorf("财务账单、流水与核销同步失败: %w", err)
		}
		if err := seedOrderLockGovernance(ctx, sc); err != nil {
			return fmt.Errorf("订单锁治理测试数据同步失败: %w", err)
		}
		if err := seedCommissionRules(ctx, sc); err != nil {
			return fmt.Errorf("提成方案与规则同步失败: %w", err)
		}
		if err := seedCommissionLedger(ctx, sc); err != nil {
			return fmt.Errorf("提成台账与月度申请同步失败: %w", err)
		}
		if err := seedSeaDocumentOperations(ctx, sc); err != nil {
			return fmt.Errorf("海运单证操作（拆票/改配/共享箱/改单作废）同步失败: %w", err)
		}
		if err := seedNewSeaHouseBillVersions(ctx, sc); err != nil {
			return fmt.Errorf("新建分单当前快照同步失败: %w", err)
		}
		if err := seedOrderOperations(ctx, sc); err != nil {
			return fmt.Errorf("订单运营数据（POD/附件/异常）同步失败: %w", err)
		}
		if err := seedAirExportOrders(ctx, sc); err != nil {
			return fmt.Errorf("空运共享主单与双票样例同步失败: %w", err)
		}

		return nil
	})
	return sc, err
}

// seedNewSeaHouseBillVersions 在演示操作完成后归档本次新建分单的最终工作状态。
// 已有订单不参与，重复同步不会回填用户记录或追加历史；演示历史保持只追加。
func printSeedSummary(sc *seedContext) {
	summary := sc.administratorProvisioning
	fmt.Printf("初始管理员授权：新增成员 %d，新增绑定 %d，已满足 %d，跳过 %d\n", summary.MembershipsCreated, summary.BindingsCreated, summary.Satisfied, len(summary.Skipped))
	for _, item := range summary.Skipped {
		fmt.Printf("公司 %s 授权已跳过：%s\n", item.OrganizationCode, item.Reason)
	}
	fmt.Println("==================================================")
	fmt.Println("🎉 开发测试数据同步完成 (sync:dev successful)！")
	fmt.Printf("✔ 组织体系: 系统管理 [%s] + 独立公司已完备；经营数据归属 [%s]，员工具备公司身份\n", sc.systemWorkspace.Name, sc.company.Name)
	fmt.Printf("✔ 测试人员: %d 名业务员工 (张强/王丽/李明/陈华/赵芳/刘敏)\n", len(sc.users))
	fmt.Printf("✔ 基础参考: %d 个核心海港 (CNSHA/CNNBO/USLAX...) + %d 家主流船公司\n", len(sc.ports), len(sc.shippingLines))
	fmt.Printf("✔ 财务字典: %d 个计费单位 + %d 个费用科目 + 开发基准汇率已生效\n", len(sc.billingUnits), len(sc.feeSettings))
	fmt.Printf("✔ 往来单位: %d 家客商档案 (包含进出口商、电商、船代、车队、报关行及对公账户/联系人)\n", len(sc.partners))
	fmt.Printf("✔ 海运订单: %d 票全生命周期订单 (草稿/订舱/配舱/拖车/截单/报关安排/放单/终止/结案，含锁定票、拼舱与主分单)\n", len(sc.orders))
	fmt.Printf("✔ 空运订单: %d 票共享 MAWB 的独立 HAWB 样例，货量分别为 100kg/1.2m³ 与 300kg/0.6m³\n", len(sc.airOrders))
	fmt.Printf("✔ 订单锁定与账单: 新建演示票录齐应收/应付后锁定订单，含已核销、部分核销+汇兑损益、美元确认、草稿、应付与批量建账批次\n")
	fmt.Printf("✔ 订单锁治理: 钉钉解锁审批(审批中)、人工锁定含单证版本快照、已批准费用的受控成本补录(待审+已批准)\n")
	fmt.Printf("✔ 提成链路: 按订单累计(销售10%%/操作3%%)+月度申请(待审批/已批准/已发放)+手工奖惩\n")
	fmt.Printf("✔ 单证操作: 拆票+整体改配(含ENDED关系)、共享箱守恒、HBL改单/作废重出、直单转主分单\n")
	fmt.Printf("✔ 运营数据: 异常标记(未解决/已解决)、放单POD(待签/已签)、附件登记\n")
	fmt.Println("==================================================")
}

// 1. 组织架构与人员
func sortedOrderNos(orders map[string]*ent.Order) []string {
	keys := make([]string, 0, len(orders))
	for k := range orders {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// 10. 海运单证操作：拆票、整体改配、共享箱、HBL 改单与作废、单证模式切换
func ptrTime(t time.Time) *time.Time { return &t }

func strOr(s *string, fallback string) string {
	if s != nil {
		return *s
	}
	return fallback
}

func intOr(i *int, fallback int) int {
	if i != nil {
		return *i
	}
	return fallback
}

func floatOr(f *float64, fallback float64) float64 {
	if f != nil {
		return *f
	}
	return fallback
}

func uuidOr(u *uuid.UUID, fallback uuid.UUID) uuid.UUID {
	if u != nil {
		return *u
	}
	return fallback
}
