package data

import (
	"context"
	"errors"
	"github.com/DATA-DOG/go-sqlmock"
	"strings"
	"testing"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	financebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	financecashflowent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	financeinvoiceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoice"
	financenettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenetting"
	financeverificationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	"github.com/shopspring/decimal"
)

func assertFinanceBaseCurrencyAmount(t *testing.T, items []biz.FinanceBaseCurrencyAmount, currency, receivable, payable, unverified string) {
	assertFinanceBillBaseCurrencyAmount(t, items, currency, receivable, payable, unverified, "0")
}

func assertFinanceBillBaseCurrencyAmount(t *testing.T, items []biz.FinanceBaseCurrencyAmount, currency, receivable, payable, unverified, overdueReceivable string) {
	t.Helper()
	for _, item := range items {
		if item.BaseCurrency != currency {
			continue
		}
		if !item.ReceivableBaseAmount.Equal(decimal.RequireFromString(receivable)) ||
			!item.PayableBaseAmount.Equal(decimal.RequireFromString(payable)) ||
			!item.UnverifiedBaseAmount.Equal(decimal.RequireFromString(unverified)) ||
			!item.OverdueReceivableBaseAmount.Equal(decimal.RequireFromString(overdueReceivable)) {
			t.Fatalf("本位币 %s 汇总不符合预期: %+v", currency, item)
		}
		return
	}
	t.Fatalf("未找到本位币 %s 的汇总，实际=%+v", currency, items)
}

func TestFinanceBillOrganizationScopePredicateUsesExplicitOrganizationIDs(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	table := entsql.Table(financebillent.Table)
	selector := entsql.Dialect(dialect.Postgres).Select(table.C(financebillent.FieldID)).From(table)

	financeBillOrganizationScopePredicate([]uuid.UUID{tianjinID, beijingID})(selector)

	query, args := selector.Query()
	if !strings.Contains(query, `"finance_bills"."organization_id" IN ($1, $2)`) {
		t.Fatalf("账单组织谓词应由数据库显式过滤，query=%s", query)
	}
	if len(args) != 2 || args[0] != tianjinID || args[1] != beijingID {
		t.Fatalf("账单组织谓词参数=%v，期望天津和北京组织", args)
	}
}

func setupFinanceSummaryData(t *testing.T) (*Data, sqlmock.Sqlmock) {
	t.Helper()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("创建 sqlmock 失败: %v", err)
	}
	driver := entsql.OpenDB(dialect.Postgres, db)
	client := ent.NewClient(ent.Driver(driver))
	t.Cleanup(func() {
		_ = client.Close()
		_ = db.Close()
	})
	return &Data{db: client, sqlDB: db}, mock
}

func TestFinanceCashflowListUsesFilteredDatabaseSummary(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &financeCashflowRepo{data: data}

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_cashflows"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 5, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_cashflows".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "200.5").
			AddRow("PAYABLE", "CNY", "70"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_cashflows" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT "finance_cashflows"\..*FROM "finance_cashflows".*ORDER BY.*LIMIT 20 OFFSET 20`).
		WillReturnRows(sqlmock.NewRows(financecashflowent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), uuid.New(), biz.FinanceCashflowFilter{Page: 2, PageSize: 20})
	if err != nil {
		t.Fatalf("查询资金流水列表失败: %v", err)
	}
	if result.Total != 5 || len(result.Items) != 0 {
		t.Fatalf("资金流水分页结果不符合预期: total=%d items=%d", result.Total, len(result.Items))
	}
	assertFinanceBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "CNY", "200.5", "70", "270.5")
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("资金流水列表未使用数据库分页或汇总: %v", err)
	}
}

func TestFinanceBillListUsesFilteredDatabaseSummary(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &financeBillRepo{data: data}

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_bills"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 3, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "150.25").
			AddRow("PAYABLE", "CNY", "40"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_netting_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*due_date.*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT "finance_bills"\..*FROM "finance_bills".*ORDER BY.*LIMIT 20 OFFSET 20`).
		WillReturnRows(sqlmock.NewRows(financebillent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), []uuid.UUID{uuid.New()}, biz.FinanceBillFilter{Page: 2, PageSize: 20})
	if err != nil {
		t.Fatalf("查询账单列表失败: %v", err)
	}
	if result.Total != 3 || len(result.Items) != 0 {
		t.Fatalf("账单分页结果不符合预期: total=%d items=%d", result.Total, len(result.Items))
	}
	assertFinanceBillBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "CNY", "150.25", "40", "190.25", "0")
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("账单列表未使用数据库分页或汇总: %v", err)
	}
}

func TestFinanceCashflowListDeductsActiveAllocationsByBaseCurrency(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &financeCashflowRepo{data: data}
	organizationID := uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_cashflows"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 4, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_cashflows".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "USD", "120").
			AddRow("PAYABLE", "USD", "10").
			AddRow("RECEIVABLE", "CNY", "200"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_cashflows" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("USD", "30").AddRow("CNY", "50"))
	mock.ExpectQuery(`SELECT "finance_cashflows"\..*FROM "finance_cashflows".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financecashflowent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), organizationID, biz.FinanceCashflowFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("查询资金流水多本位币汇总失败: %v", err)
	}
	assertFinanceBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "USD", "120", "10", "100")
	assertFinanceBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "CNY", "200", "0", "150")
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("资金流水未按本位币精确扣减有效核销: %v", err)
	}
}

func TestFinanceBillListDeductsActiveAllocationsByBaseCurrency(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &financeBillRepo{data: data}
	organizationID := uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_bills"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 4, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "USD", "120").
			AddRow("PAYABLE", "USD", "10").
			AddRow("RECEIVABLE", "CNY", "200"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("USD", "30").AddRow("CNY", "50"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_netting_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("USD", "20").AddRow("CNY", "10"))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*due_date.*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT "finance_bills"\..*FROM "finance_bills".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financebillent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), []uuid.UUID{organizationID}, biz.FinanceBillFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("查询账单多本位币汇总失败: %v", err)
	}
	assertFinanceBillBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "USD", "120", "10", "80", "0")
	assertFinanceBillBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "CNY", "200", "0", "140", "0")
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("账单未按本位币精确扣减有效核销: %v", err)
	}
}

func TestFinanceBillListOverdueSummary(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &financeBillRepo{data: data}
	organizationID := uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_bills"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 1, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "100"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("CNY", "20"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_netting_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("CNY", "10"))

	// 逾期应收聚合
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*due_date.*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).
			AddRow("CNY", "100"))
	// 逾期核销扣减
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("CNY", "20"))
	// 逾期对冲扣减
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_netting_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("CNY", "10"))

	mock.ExpectQuery(`SELECT "finance_bills"\..*FROM "finance_bills".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financebillent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), []uuid.UUID{organizationID}, biz.FinanceBillFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("查询账单列表失败: %v", err)
	}
	// 应收总额 100，核销 20，对冲 10，未核销 70，逾期未结清 70
	assertFinanceBillBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "CNY", "100", "0", "70", "70")
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("逾期应收汇总未按有效核销和对冲精确扣减: %v", err)
	}
}

func TestFinanceInvoiceListUsesFilteredDatabaseSummary(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &financeInvoiceRepo{data: data}

	// 汇总与分页明细在同一只读快照事务内读取。
	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_invoices"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 4, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_invoices".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "80").
			AddRow("PAYABLE", "CNY", "25.5"))
	mock.ExpectQuery(`SELECT COUNT.*FROM "finance_invoices".*status`).
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(2))
	mock.ExpectQuery(`SELECT "finance_invoices"\..*FROM "finance_invoices".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financeinvoiceent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), uuid.New(), biz.FinanceInvoiceFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("查询发票列表失败: %v", err)
	}
	if result.Total != 4 || result.Summary.IssuedCount != 2 {
		t.Fatalf("发票汇总不符合预期: total=%d summary=%+v", result.Total, result.Summary)
	}
	assertFinanceBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "CNY", "80", "25.5", "0")
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("发票列表未使用数据库分页或汇总: %v", err)
	}
}

func TestVerificationListUsesFilteredDatabaseSummary(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &verificationRepo{data: data}

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_verifications".*"organization_id".*"direction"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 2, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_verifications".*"organization_id".*"direction".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "60").
			AddRow("PAYABLE", "CNY", "10"))
	mock.ExpectQuery(`SELECT "finance_verifications"\..*FROM "finance_verifications".*"organization_id".*"direction".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financeverificationent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), uuid.New(), biz.VerificationFilter{Page: 1, PageSize: 20, Direction: biz.OrderFeeReceivable})
	if err != nil {
		t.Fatalf("查询核销列表失败: %v", err)
	}
	if result.Total != 2 {
		t.Fatalf("核销汇总不符合预期: total=%d summary=%+v", result.Total, result.Summary)
	}
	assertFinanceBaseCurrencyAmount(t, result.Summary.AmountsByBaseCurrency, "CNY", "60", "10", "0")
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("核销列表未使用数据库分页或汇总: %v", err)
	}
}

func TestFinanceNettingListUsesFilteredDatabaseSummary(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := NewFinanceNettingRepo(data)
	orgID := uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_nettings".*"organization_id".*("netting_no" ILIKE|"settlement_party_name" ILIKE)`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 1, "0", "0", 0))

	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_nettings".*"organization_id".*("netting_no" ILIKE|"settlement_party_name" ILIKE).*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}).AddRow("CNY", "150.00000000"))

	mock.ExpectQuery(`SELECT "finance_nettings"\..*FROM "finance_nettings".*"organization_id".*("netting_no" ILIKE|"settlement_party_name" ILIKE).*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financenettingent.Columns))

	mock.ExpectCommit()

	result, err := repo.List(context.Background(), []uuid.UUID{orgID}, biz.FinanceNettingFilter{Page: 1, PageSize: 20, Keyword: "NT-001"})
	if err != nil {
		t.Fatalf("查询对冲列表失败: %v", err)
	}
	if result.Total != 1 {
		t.Fatalf("对冲列表与汇总统计不符合预期: total=%d", result.Total)
	}
	if len(result.Summary.AmountsByBaseCurrency) != 1 || result.Summary.AmountsByBaseCurrency[0].BaseCurrency != "CNY" || !result.Summary.AmountsByBaseCurrency[0].NettingBaseAmount.Equal(decimal.RequireFromString("150")) {
		t.Fatalf("对冲本币汇总不符合预期: %+v", result.Summary.AmountsByBaseCurrency)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("对冲列表 summary 查询未完整传递 keyword 过滤: %v", err)
	}
}

func TestFinanceBillDueDateAndOverduePredicates(t *testing.T) {
	table := entsql.Table(financebillent.Table)
	selector := entsql.Dialect(dialect.Postgres).Select(table.C(financebillent.FieldID)).From(table)

	// 测试未结清谓词
	billUnsettledPredicate()(selector)
	query, _ := selector.Query()
	if !strings.Contains(query, "SELECT SUM(fva.amount) FROM finance_verification_allocations AS fva WHERE fva.bill_id = \"finance_bills\".\"id\"") ||
		!strings.Contains(query, "SELECT SUM(fna.amount) FROM finance_netting_allocations AS fna WHERE fna.bill_id = \"finance_bills\".\"id\"") {
		t.Fatalf("未结清谓词 SQL 不符合预期: %s", query)
	}

	// 测试逾期谓词
	overdueSelector := entsql.Dialect(dialect.Postgres).Select(table.C(financebillent.FieldID)).From(table)
	billOverduePredicate("2026-09-10")(overdueSelector)
	overdueQuery, overdueArgs := overdueSelector.Query()
	if !strings.Contains(overdueQuery, `"finance_bills"."direction" = $1`) ||
		!strings.Contains(overdueQuery, `"finance_bills"."due_date" IS NOT NULL`) ||
		!strings.Contains(overdueQuery, `"finance_bills"."due_date" < $3`) {
		t.Fatalf("逾期谓词 SQL 不符合预期: %s", overdueQuery)
	}
	if len(overdueArgs) < 3 || overdueArgs[0] != financebillent.DirectionRECEIVABLE || overdueArgs[2] != "2026-09-10" {
		t.Fatalf("逾期谓词参数不符合预期: %v", overdueArgs)
	}
}

func TestFinanceBillOnlyUnsettledUsesSettlementFacts(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	repo := &financeBillRepo{data: data}
	organizationID := uuid.New()

	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_bills".*WHERE.*"organization_id" IN \(\$1\).*fva.*fna`).
		WithArgs(organizationID).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 0, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_netting_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*due_date.*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT "finance_bills"\..*FROM "finance_bills".*WHERE.*"organization_id" IN \(\$1\).*ORDER BY.*LIMIT 20`).
		WithArgs(organizationID).
		WillReturnRows(sqlmock.NewRows(financebillent.Columns))

	mock.ExpectCommit()

	_, err := repo.List(context.Background(), []uuid.UUID{organizationID}, biz.FinanceBillFilter{Page: 1, PageSize: 20, OnlyUnsettled: true})
	if err != nil {
		t.Fatalf("查询未结清账单列表失败: %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("未结清账单列表未按真实结算事实过滤: %v", err)
	}
}

func TestFinanceSummaryExcludesInvalidStatuses(t *testing.T) {
	data, mock := setupFinanceSummaryData(t)
	orgID := uuid.New()

	// 1. 验证账单汇总使用当前账单与金额事实。
	billRepo := &financeBillRepo{data: data}
	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_bills"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 2, "0", "0", 0))
	// 汇总与列表读取相同账单范围。
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "100"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_netting_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*due_date.*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT "finance_bills"\..*FROM "finance_bills".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financebillent.Columns))

	mock.ExpectCommit()

	_, err := billRepo.List(context.Background(), []uuid.UUID{orgID}, biz.FinanceBillFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("账单列表查询失败: %v", err)
	}

	// 2. 验证发票汇总严格过滤已开具状态
	invoiceRepo := &financeInvoiceRepo{data: data}
	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_invoices"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 1, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_invoices".*"status".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "100"))
	mock.ExpectQuery(`SELECT COUNT.*FROM "finance_invoices".*"status"`).
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(1))
	mock.ExpectQuery(`SELECT "finance_invoices"\..*FROM "finance_invoices".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financeinvoiceent.Columns))

	mock.ExpectCommit()

	_, err = invoiceRepo.List(context.Background(), orgID, biz.FinanceInvoiceFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("发票列表查询失败: %v", err)
	}

	// 3. 资金流水汇总使用当前全部记录
	cashflowRepo := &financeCashflowRepo{data: data}
	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_cashflows"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 1, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_cashflows".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "100"))
	mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_cashflows" JOIN "finance_verification_allocations".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
	mock.ExpectQuery(`SELECT "finance_cashflows"\..*FROM "finance_cashflows".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financecashflowent.Columns))

	mock.ExpectCommit()

	_, err = cashflowRepo.List(context.Background(), orgID, biz.FinanceCashflowFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("资金流水列表查询失败: %v", err)
	}

	// 4. 核销汇总使用当前全部记录
	verRepo := &verificationRepo{data: data}
	mock.ExpectBegin()
	mock.ExpectQuery(`SELECT .*"record_count".*FROM "finance_verifications"`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}).AddRow("RECEIVABLE", "CNY", "CNY", 1, "0", "0", 0))
	mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_verifications".*GROUP BY`).
		WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}).
			AddRow("RECEIVABLE", "CNY", "100"))
	mock.ExpectQuery(`SELECT "finance_verifications"\..*FROM "finance_verifications".*ORDER BY.*LIMIT 20`).
		WillReturnRows(sqlmock.NewRows(financeverificationent.Columns))

	mock.ExpectCommit()

	_, err = verRepo.List(context.Background(), orgID, biz.VerificationFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("核销列表查询失败: %v", err)
	}

	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("财务汇总查询范围不符合各单据的当前有效口径: %v", err)
	}
}

func TestFinanceBillCashflowListCommitFailureDoesNotReturnResult(t *testing.T) {
	for _, kind := range []string{"账单", "流水"} {
		t.Run(kind, func(t *testing.T) {
			data, mock := setupFinanceSummaryData(t)
			mock.ExpectBegin()
			table := "finance_bills"
			columns := financebillent.Columns
			if kind == "流水" {
				table, columns = "finance_cashflows", financecashflowent.Columns
			}
			mock.ExpectQuery(`SELECT .*"record_count".*FROM "` + table + `"`).
				WillReturnRows(sqlmock.NewRows([]string{"direction", "currency", "base_currency", "record_count", "amount", "base_amount", "unconverted_count"}))
			mock.ExpectQuery(`SELECT .*"base_amount".*FROM "` + table + `".*GROUP BY`).
				WillReturnRows(sqlmock.NewRows([]string{"direction", "base_currency", "base_amount"}))
			mock.ExpectQuery(`SELECT .*SUM.*FROM "` + table + `" JOIN "finance_verification_allocations".*GROUP BY`).
				WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
			if kind == "账单" {
				mock.ExpectQuery(`SELECT .*SUM.*FROM "finance_bills" JOIN "finance_netting_allocations".*GROUP BY`).
					WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
				mock.ExpectQuery(`SELECT .*"base_amount".*FROM "finance_bills".*due_date.*GROUP BY`).
					WillReturnRows(sqlmock.NewRows([]string{"base_currency", "base_amount"}))
			}
			mock.ExpectQuery(`SELECT .*FROM "` + table + `".*ORDER BY.*LIMIT 1`).WillReturnRows(sqlmock.NewRows(columns))
			commitErr := errors.New("测试快照提交失败")
			mock.ExpectCommit().WillReturnError(commitErr)
			if kind == "账单" {
				got, err := NewFinanceBillRepo(data).List(context.Background(), []uuid.UUID{uuid.New()}, biz.FinanceBillFilter{Page: 1, PageSize: 1})
				if got != nil || !errors.Is(err, commitErr) {
					t.Fatalf("提交失败不能返回成功账单列表: %+v %v", got, err)
				}
			} else {
				got, err := NewFinanceCashflowRepo(data).List(context.Background(), uuid.New(), biz.FinanceCashflowFilter{Page: 1, PageSize: 1})
				if got != nil || !errors.Is(err, commitErr) {
					t.Fatalf("提交失败不能返回成功流水列表: %+v %v", got, err)
				}
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
