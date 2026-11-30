package data

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	khttp "github.com/go-kratos/kratos/v3/transport/http"
	"github.com/google/uuid"
	adminv1 "github.com/roncin/roncin-go-admin/server/api/admin/v1"
	authv1 "github.com/roncin/roncin-go-admin/server/api/auth/v1"
	orderv1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	auditent "github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	permissionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/permission"
	"github.com/roncin/roncin-go-admin/server/internal/server"
	"github.com/roncin/roncin-go-admin/server/internal/service"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
)

func waveOneHTTP(t *testing.T, f *feeSupplementPostgresFixture) http.Handler {
	t.Helper()
	if _, err := SyncPermissionManifest(f.ctx, f.data.sqlDB); err != nil {
		t.Fatal(err)
	}
	policy := &biz.SessionPolicy{CookieName: "wave-one-session", TTL: time.Hour}
	auth := biz.NewAuthUsecase(NewAuthRepo(f.data), policy, nil, nil)
	orders := biz.NewOrderUsecase(NewOrderRepo(f.data), nil, nil, nil, f.data)
	fees := normalFeeUsecaseForRollback(f)
	srv := khttp.NewServer(khttp.Middleware(server.Authorization(auth, policy, orders, nil, nil), server.RequiredFieldsValidator()))
	authv1.RegisterAuthServiceHTTPServer(srv, service.NewAuthService(auth, policy, nil))
	orderv1.RegisterOrderFeeServiceHTTPServer(srv, service.NewOrderFeeService(fees, nil,
		biz.NewOrderFeeReviewUsecase(NewOrderFeeReviewRepo(f.data)),
		biz.NewOrderFeeCorrectionUsecase(NewOrderFeeCorrectionRepo(f.data), fees, f.data)))
	orderv1.RegisterOrderLockServiceHTTPServer(srv, service.NewOrderLockService(biz.NewOrderLockUsecase(NewOrderLockRepo(f.data, nil))))
	orderv1.RegisterOrderServiceHTTPServer(srv, service.NewOrderService(orders))
	adminv1.RegisterAdminServiceHTTPServer(srv, service.NewAdminService(biz.NewAdminUsecase(NewAdminRepo(f.data), f.data), nil, nil))
	return srv
}

func waveOneActor(t *testing.T, f *feeSupplementPostgresFixture, org uuid.UUID, name string, keys ...string) (string, *ent.User, *ent.Role) {
	t.Helper()
	return waveOneActorWithBootstrap(t, f, org, name, false, keys...)
}

func waveOneActorWithBootstrap(t *testing.T, f *feeSupplementPostgresFixture, org uuid.UUID, name string, bootstrap bool, keys ...string) (string, *ent.User, *ent.Role) {
	t.Helper()
	permissions, err := f.data.db.Permission.Query().Where(permissionent.KeyIn(keys...)).All(f.ctx)
	if err != nil || len(permissions) != len(keys) {
		t.Fatalf("准备测试权限 %v: %v", keys, err)
	}
	user := f.data.db.User.Create().SetUsername(name).SetDisplayName(name).SetEnabled(true).SetIsBootstrapAdmin(bootstrap).SaveX(f.ctx)
	member := f.data.db.Membership.Create().SetUserID(user.ID).SetOrganizationID(org).SetEnabled(true).SaveX(f.ctx)
	role := f.data.db.Role.Create().SetOrganizationID(org).SetCode(name).SetName(name).AddPermissions(permissions...).SaveX(f.ctx)
	f.data.db.RoleAssignment.Create().SetMembershipID(member.ID).SetRoleID(role.ID).SaveX(f.ctx)
	token := uuid.NewString()
	hash := sha256.Sum256([]byte(token))
	f.data.db.Session.Create().SetUserID(user.ID).SetOrganizationID(org).SetTokenHash(hex.EncodeToString(hash[:])).
		SetExpiresAt(time.Now().Add(time.Hour)).SaveX(f.ctx)
	return token, user, role
}

func waveOneRequest(t *testing.T, srv http.Handler, token, method, path string, body proto.Message, want int, response proto.Message) string {
	t.Helper()
	var payload []byte
	if body != nil {
		var err error
		payload, err = protojson.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
	}
	return waveOneRequestJSON(t, srv, token, method, path, payload, want, response)
}

func waveOneRequestJSON(t *testing.T, srv http.Handler, token, method, path string, body []byte, want int, response proto.Message) string {
	t.Helper()
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: "wave-one-session", Value: token})
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != want {
		t.Fatalf("%s %s HTTP = %d, 期望 %d: %s", method, path, rec.Code, want, rec.Body)
	}
	if response != nil {
		if err := protojson.Unmarshal(rec.Body.Bytes(), response); err != nil {
			t.Fatalf("解析 %s %s 响应: %v (%s)", method, path, err, rec.Body)
		}
	}
	return rec.Body.String()
}

func TestWaveOneFinanceFeePermissionsPostgres(t *testing.T) {
	f := newFeeSupplementFixture(t)
	srv := waveOneHTTP(t, f)
	rateToken, rateUser, _ := waveOneActor(t, f, f.organizationID, "rate-finance", access.FinanceFeeRead, access.FinanceOrderFeeExchangeRateOverride)
	taxToken, taxUser, _ := waveOneActor(t, f, f.organizationID, "tax-finance", access.FinanceFeeRead, access.FinanceOrderFeeTaxRateEdit)
	orderReaderToken, _, _ := waveOneActor(t, f, f.organizationID, "order-fee-tax", access.OrderPermission(access.OrderBusinessSE, access.OrderFeeRead), access.FinanceOrderFeeTaxRateEdit)
	noReadToken, _, _ := waveOneActor(t, f, f.organizationID, "no-fee-read", access.FinanceOrderFeeTaxRateEdit)
	order := f.createOrder("WAVE1-RATE-"+f.suffix, "SE")
	path := "/api/v1/orders/" + order.ID.String()
	week := time.Date(2026, 9, 14, 0, 0, 0, 0, biz.ExchangeRateBusinessLocation())
	setting := createWeeklyRate(t, f.data, &f.organizationID, biz.ExchangeRateSettingSourceManual, "USD", week, "7.1", "7")
	addUSD := func(direction biz.OrderFeeDirection) *biz.OrderFee {
		t.Helper()
		row := saveRow(f, direction, "seed", nil, 100).Fee
		row.IdempotencyKey = uuid.NewString()
		row.Currency = "USD"
		row.TaxInclusive = false
		row.TaxRateOverride = nil
		note := "保留业务备注"
		row.Note = &note
		fee, err := normalFeeUsecaseForRollback(f).Add(f.ctx, f.organizationID, f.approverID, order.ID, row, false, false)
		if err != nil {
			t.Fatal(err)
		}
		return fee
	}
	first, second := addUSD(biz.OrderFeeReceivable), addUSD(biz.OrderFeeReceivable)
	payable := addUSD(biz.OrderFeePayable)
	adjust := func(token string, status int, rows ...*orderv1.OrderFeeFinanceTermsAdjustment) *orderv1.AdjustOrderFeeFinanceTermsResponse {
		t.Helper()
		response := &orderv1.AdjustOrderFeeFinanceTermsResponse{}
		var decode proto.Message
		if status == http.StatusOK {
			decode = response
		}
		waveOneRequest(t, srv, token, http.MethodPatch, path+"/fees/finance-terms",
			&orderv1.AdjustOrderFeeFinanceTermsRequest{Rows: rows}, status, decode)
		return response
	}
	manual := func(fee *biz.OrderFee, rate string) *orderv1.OrderFeeFinanceTermsAdjustment {
		return &orderv1.OrderFeeFinanceTermsAdjustment{FeeId: fee.ID.String(), ExpectedVersion: fee.Version, ExchangeRateOverride: &rate}
	}
	otherCompany := f.data.db.Organization.Create().SetKind("company").SetCode("wave-rate-other").SetName("其他财务公司").SetBaseCurrency("CNY").SaveX(f.ctx)
	otherToken, _, _ := waveOneActor(t, f, otherCompany.ID, "outside-finance", access.FinanceFeeRead, access.FinanceOrderFeeExchangeRateOverride)
	adjust(otherToken, 404, manual(first, "7.2345"))

	initial := feeContentVersion(t, f, order.ID)
	adjust(rateToken, 409, manual(first, "7.2345"))
	adjust(rateToken, 409, manual(first, "7.2345"), manual(second, "7.2346"))
	adjust(rateToken, 400, manual(first, "7.23456"))
	adjust(rateToken, 400, manual(first, "0"))
	adjust(taxToken, 403, manual(first, "7.2345"))
	tax := "13.25"
	taxFirst := &orderv1.OrderFeeFinanceTermsAdjustment{FeeId: first.ID.String(), ExpectedVersion: first.Version, TaxRate: &tax}
	adjust(rateToken, 403, taxFirst)
	combined := manual(first, "7.2345")
	combined.TaxRate = &tax
	adjust(rateToken, 403, combined, manual(second, "7.2345"))
	adjust(noReadToken, 403, taxFirst)
	badTax := "13.251"
	adjust(taxToken, 400, &orderv1.OrderFeeFinanceTermsAdjustment{FeeId: first.ID.String(), ExpectedVersion: first.Version, TaxRate: &badTax})
	waveOneRequestJSON(t, srv, rateToken, http.MethodPatch, path+"/fees/finance-terms",
		[]byte(fmt.Sprintf(`{"rows":[{"feeId":%q,"expectedVersion":%q,"exchangeRateOverride":"7.2345","unitPrice":"999"}]}`, first.ID, fmt.Sprint(first.Version))), 400, nil)
	if got := feeContentVersion(t, f, order.ID); got != initial {
		t.Fatalf("拒绝请求更改了费用版本: %d, 初始 %d", got, initial)
	}

	result := adjust(rateToken, 200, manual(first, "7.2345"), manual(second, "7.2345"))
	if result.FeeContentVersion != initial+1 || len(result.Data) != 2 {
		t.Fatalf("调汇率结果: %v", result)
	}
	for _, fee := range result.Data {
		if fee.GetExchangeRate() != "7.23450000" || fee.GetExchangeRateSource() != biz.ExchangeRateSourceManual ||
			fee.ExchangeRateSettingId != nil || fee.GetExchangeRateDate() != "2026-09-16" ||
			fee.GetBaseCurrencyAmount() != "766.85700000" || fee.GetNote() != "保留业务备注" || fee.GetTaxRate() != "6.00" {
			t.Fatalf("手填汇率快照与业务字段: %v", fee)
		}
	}
	adjust(rateToken, 409, manual(first, "7.2345"), manual(second, "7.2345"))
	restored := adjust(rateToken, 200,
		&orderv1.OrderFeeFinanceTermsAdjustment{FeeId: first.ID.String(), ExpectedVersion: first.Version + 1, UseSystemExchangeRate: true},
		&orderv1.OrderFeeFinanceTermsAdjustment{FeeId: second.ID.String(), ExpectedVersion: second.Version + 1, UseSystemExchangeRate: true})
	if got := restored.Data[0]; got.GetExchangeRateSettingId() != setting.ID.String() || got.GetExchangeRateSource() != biz.ExchangeRateSourceWeekly || got.GetExchangeRate() != "7.10000000" {
		t.Fatalf("恢复公司周汇率: %v", got)
	}
	taxFirst.ExpectedVersion = first.Version + 2
	taxed := adjust(taxToken, 200, taxFirst).Data[0]
	if taxed.GetTaxRate() != tax || taxed.GetTaxAmount() != "13.25000000" || taxed.GetNetAmount() != "100.00000000" ||
		taxed.GetBaseCurrencyAmount() != "804.07500000" || taxed.GetExchangeRateSettingId() != setting.ID.String() ||
		taxed.GetUnitPrice() != "100.0000" || taxed.GetSettlementPartyId() != first.SettlementPartyID.String() {
		t.Fatalf("调税后的费用经济与业务字段: %v", taxed)
	}
	zero := "0"
	adjust(orderReaderToken, 200, &orderv1.OrderFeeFinanceTermsAdjustment{FeeId: second.ID.String(), ExpectedVersion: second.Version + 2, TaxRate: &zero})
	adjust(taxToken, 403, &orderv1.OrderFeeFinanceTermsAdjustment{FeeId: payable.ID.String(), ExpectedVersion: payable.Version, UseSystemExchangeRate: true})

	createOccupiedTestFeeBill(t, f, order, payable)
	adjust(rateToken, 409, manual(payable, "7.25"))
	adjust(taxToken, 409, &orderv1.OrderFeeFinanceTermsAdjustment{FeeId: payable.ID.String(), ExpectedVersion: payable.Version, TaxRate: &zero})
	review := &orderv1.GetOrderFeeReviewResponse{}
	waveOneRequest(t, srv, rateToken, http.MethodGet, path+"/fee-review", nil, 200, review)
	if review.Data.GetOrderLocked() || len(review.Data.Fees) != 3 {
		t.Fatalf("未锁详情: %v", review.Data)
	}
	for _, fee := range review.Data.Fees {
		if fee.GetHasActiveBill() != (fee.GetId() == payable.ID.String()) ||
			fee.GetExchangeRateSettingId() != setting.ID.String() || fee.GetExchangeRateDate() != "2026-09-16" {
			t.Fatalf("详情占用和汇率快照: %v", fee)
		}
	}
	f.lockOrder(order)
	adjust(rateToken, 409, &orderv1.OrderFeeFinanceTermsAdjustment{FeeId: first.ID.String(), ExpectedVersion: taxed.Version, UseSystemExchangeRate: true})
	waveOneRequest(t, srv, taxToken, http.MethodGet, path+"/fee-review", nil, 200, review)
	if !review.Data.GetOrderLocked() {
		t.Fatal("锁单状态未投影")
	}

	baseOrder := f.createOrder("WAVE1-BASE-"+f.suffix, "SE")
	baseFee := addSideFee(t, f, baseOrder, biz.OrderFeeReceivable, 100)
	addSideFee(t, f, baseOrder, biz.OrderFeePayable, 100)
	waveOneRequest(t, srv, rateToken, http.MethodPatch, "/api/v1/orders/"+baseOrder.ID.String()+"/fees/finance-terms",
		&orderv1.AdjustOrderFeeFinanceTermsRequest{Rows: []*orderv1.OrderFeeFinanceTermsAdjustment{manual(baseFee, "1.0001")}}, 400, nil)

	rateAudits := f.data.db.AuditLog.Query().Where(auditent.ActionEQ("order.fee.adjust_finance_terms"), auditent.UserIDEQ(rateUser.ID)).AllX(f.ctx)
	taxAudit := f.data.db.AuditLog.Query().Where(auditent.ActionEQ("order.fee.adjust_finance_terms"), auditent.UserIDEQ(taxUser.ID)).OnlyX(f.ctx)
	var taxDetails map[string]string
	if err := json.Unmarshal(taxAudit.Details, &taxDetails); err != nil {
		t.Fatal(err)
	}
	if len(rateAudits) != 4 || taxDetails["fee.tax_rate_before"] != "6.00" || taxDetails["fee.tax_rate_after"] != tax {
		t.Fatalf("财务调整审计未按授权字段落库: 汇率 %d, 税率 %v", len(rateAudits), taxDetails)
	}
	manualAudits := 0
	for _, audit := range rateAudits {
		var details map[string]string
		if err := json.Unmarshal(audit.Details, &details); err != nil {
			t.Fatal(err)
		}
		if details["fee.exchange_rate_source_after"] == biz.ExchangeRateSourceManual &&
			details["fee.exchange_rate_before"] == "7.10000000" && details["fee.exchange_rate_after"] == "7.23450000" {
			manualAudits++
		}
	}
	if manualAudits != 2 {
		t.Fatalf("手工汇率审计缺少调整前后值: %d", manualAudits)
	}
}
