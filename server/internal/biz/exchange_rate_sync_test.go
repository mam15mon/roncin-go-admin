package biz

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	kratoserrors "github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// quoteProviderStub 按 CNY/直盘两个入口返回预置结果，可注入失败模拟主源故障。
type quoteProviderStub struct {
	cnySet    *ExchangeRateQuoteSet
	cnyErr    error
	directSet *ExchangeRateQuoteSet
	directErr error
}

func (s *quoteProviderStub) FetchCNYBankQuotes(context.Context, []string, ...string) (*ExchangeRateQuoteSet, error) {
	return s.cnySet, s.cnyErr
}

func (s *quoteProviderStub) FetchDirectQuotes(context.Context, string, []string) (*ExchangeRateQuoteSet, error) {
	return s.directSet, s.directErr
}

func newSyncUsecaseForTest(provider ExchangeRateQuoteProvider, now time.Time) (*ExchangeRateUsecase, *exchangeRateRepoStub) {
	repo := &exchangeRateRepoStub{rateContext: &ExchangeRateContext{OwnerOrganizationID: uuid.Must(uuid.NewV7()), BaseCurrency: "CNY"}}
	uc := NewExchangeRateUsecase(repo, provider)
	uc.now = func() time.Time { return now }
	return uc, repo
}

func TestFetchExchangeRatesRoutesCNYBaseToBankQuotes(t *testing.T) {
	now := time.Date(2026, 9, 16, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	provider := &quoteProviderStub{cnySet: &ExchangeRateQuoteSet{Source: "新浪财经中行专线", Quotes: map[string]ExchangeRateQuote{
		"USD": {ARRate: decimal.RequireFromString("6.70"), APRate: decimal.RequireFromString("6.75"), Rate: decimal.RequireFromString("6.725")},
	}}}
	uc, repo := newSyncUsecaseForTest(provider, now)
	repo.rateContext.BaseCurrency = "CNY"
	preview, err := uc.FetchExchangeRates(principalContext(companyPrincipal("system.finance.exchange_rate.create")), uuid.Must(uuid.NewV7()), ExchangeRateSyncTargetCurrentWeek)
	if err != nil {
		t.Fatalf("CNY 本币抓取失败: %v", err)
	}
	if preview.Source != "新浪财经中行专线" || preview.FallbackUsed || len(preview.Rows) != 1 {
		t.Fatalf("CNY 本币应走中行专线主源: %#v", preview)
	}
	if preview.EffectiveFrom != "2026-09-14T00:00:00+08:00" || preview.EffectiveTo != "2026-09-20T23:59:59+08:00" {
		t.Fatalf("预览周窗口不正确: %s ~ %s", preview.EffectiveFrom, preview.EffectiveTo)
	}
}

func TestFetchExchangeRatesPrefersDirectQuotesForNonCNYBase(t *testing.T) {
	now := time.Date(2026, 9, 16, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	provider := &quoteProviderStub{directSet: &ExchangeRateQuoteSet{Source: "国际直盘行情", Quotes: map[string]ExchangeRateQuote{
		"USD": {ARRate: decimal.RequireFromString("7.8222"), APRate: decimal.RequireFromString("7.8226"), Rate: decimal.RequireFromString("7.8224")},
	}}}
	uc, repo := newSyncUsecaseForTest(provider, now)
	repo.rateContext.BaseCurrency = "HKD"
	preview, err := uc.FetchExchangeRates(principalContext(companyPrincipal("system.finance.exchange_rate.create")), uuid.Must(uuid.NewV7()), ExchangeRateSyncTargetCurrentWeek)
	if err != nil {
		t.Fatalf("非 CNY 本币抓取失败: %v", err)
	}
	if preview.Source != "国际直盘行情" || preview.FallbackUsed {
		t.Fatalf("非 CNY 本币应首选国际直盘: %#v", preview)
	}
}

func TestFetchExchangeRatesFallsBackToBOCCrossQuotes(t *testing.T) {
	now := time.Date(2026, 9, 16, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	provider := &quoteProviderStub{
		directErr: errors.New("network unreachable"),
		cnySet: &ExchangeRateQuoteSet{Source: "中国银行官方牌价", FallbackUsed: true, Quotes: map[string]ExchangeRateQuote{
			"USD": {ARRate: decimal.RequireFromString("6.70"), APRate: decimal.RequireFromString("6.75"), Rate: decimal.RequireFromString("6.725")},
			"HKD": {ARRate: decimal.RequireFromString("0.85"), APRate: decimal.RequireFromString("0.87"), Rate: decimal.RequireFromString("0.86")},
		}},
	}
	uc, repo := newSyncUsecaseForTest(provider, now)
	repo.rateContext.BaseCurrency = "HKD"
	preview, err := uc.FetchExchangeRates(principalContext(companyPrincipal("system.finance.exchange_rate.create")), uuid.Must(uuid.NewV7()), ExchangeRateSyncTargetNextWeek)
	if err != nil {
		t.Fatalf("交叉盘兜底失败: %v", err)
	}
	// 备选源必须在预览中明示（来源 + FallbackUsed），换算路径写明交叉算法。
	if !preview.FallbackUsed || preview.Source != "中国银行交叉盘换算" {
		t.Fatalf("备选来源应明示: %#v", preview)
	}
	// 预设下周窗口应为下周一至下周日。
	if preview.EffectiveFrom != "2026-09-21T00:00:00+08:00" || preview.EffectiveTo != "2026-09-27T23:59:59+08:00" {
		t.Fatalf("预设下周窗口不正确: %s ~ %s", preview.EffectiveFrom, preview.EffectiveTo)
	}
	row := preview.Rows[0]
	if row.ConversionPath != "中行交叉盘 USD→CNY ÷ HKD→CNY" {
		t.Fatalf("换算路径应明示交叉算法: %s", row.ConversionPath)
	}
	// 银行交叉商法：ar = 买入价腿 ÷ 卖出价腿 = 6.70 ÷ 0.87，按业务口径固化为 4 位。
	expectedAR := decimal.RequireFromString("6.70").Div(decimal.RequireFromString("0.87")).RoundBank(4)
	expectedAP := decimal.RequireFromString("6.75").Div(decimal.RequireFromString("0.85")).RoundBank(4)
	if !row.ARRate.Equal(expectedAR) || !row.APRate.Equal(expectedAP) {
		t.Fatalf("交叉报价应为 ar=(6.70÷0.87)=%s ap=(6.75÷0.85)=%s，实际 %s/%s", expectedAR, expectedAP, row.ARRate, row.APRate)
	}
}

func TestFetchExchangeRatesIncludesCNYInCrossQuotes(t *testing.T) {
	for _, tc := range []struct {
		base, bid, ask, rate             string
		reverseBid, reverseAsk, reversed string
	}{
		{"USD", "6.70", "6.75", "6.725", "0.1481", "0.1493", "0.1487"},
		{"HKD", "0.85", "0.87", "0.86", "1.1494", "1.1765", "1.1628"},
	} {
		t.Run(tc.base, func(t *testing.T) {
			provider := &quoteProviderStub{
				directErr: errors.New("直盘不可用"),
				cnySet: &ExchangeRateQuoteSet{Quotes: map[string]ExchangeRateQuote{
					tc.base: {
						ARRate: decimal.RequireFromString(tc.bid), APRate: decimal.RequireFromString(tc.ask),
						Rate: decimal.RequireFromString(tc.rate),
					},
				}},
			}
			uc, repo := newSyncUsecaseForTest(provider, time.Now())
			repo.rateContext.BaseCurrency = tc.base
			ctx := principalContext(companyPrincipal("system.finance.exchange_rate.create"))
			preview, err := uc.FetchExchangeRates(ctx, repo.rateContext.OwnerOrganizationID, ExchangeRateSyncTargetCurrentWeek)
			if err != nil {
				t.Fatal(err)
			}
			if len(preview.Rows) != 1 || preview.Rows[0].FromCurrency != "CNY" {
				t.Fatalf("人民币应通过恒等腿获得报价，实际 %+v", preview)
			}
			row := preview.Rows[0]
			if row.ARRate.String() != tc.reverseBid || row.APRate.String() != tc.reverseAsk || row.Rate.String() != tc.reversed {
				t.Fatalf("人民币反向报价应按 1/Ask、1/Bid、1/Rate，实际 %+v", row)
			}
			missing := []string{"USD", "EUR", "HKD", "CAD"}
			missing = slices.DeleteFunc(missing, func(code string) bool { return code == tc.base })
			if !slices.Equal(preview.MissingCurrencies, missing) {
				t.Fatalf("必须明确展示外源未覆盖币种，实际 %v，预期 %v", preview.MissingCurrencies, missing)
			}
		})
	}
}

func TestFetchExchangeRatesFailsClosedWhenAllSourcesUnavailable(t *testing.T) {
	now := time.Date(2026, 9, 16, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	provider := &quoteProviderStub{directErr: errors.New("down"), cnyErr: errors.New("down")}
	uc, repo := newSyncUsecaseForTest(provider, now)
	repo.rateContext.BaseCurrency = "HKD"
	if _, err := uc.FetchExchangeRates(principalContext(companyPrincipal("system.finance.exchange_rate.create")), uuid.Must(uuid.NewV7()), ExchangeRateSyncTargetCurrentWeek); !errors.Is(err, ErrExchangeRateQuoteUnavailable) {
		t.Fatalf("全部数据源失败应返回业务错误，实际 %v", err)
	}
}

func TestSyncExchangeRatesValidatesAndUpserts(t *testing.T) {
	now := time.Date(2026, 9, 18, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	uc, repo := newSyncUsecaseForTest(&quoteProviderStub{}, now)
	orgID, actorID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	rows := []*ExchangeRateSyncRow{
		{FromCurrency: "USD", ARRate: decimal.RequireFromString("6.7000"), APRate: decimal.RequireFromString("6.7500")},
		{FromCurrency: "eur", ARRate: decimal.RequireFromString("7.8000"), APRate: decimal.RequireFromString("7.9000"), Rate: decimalPtr(decimal.RequireFromString("7.85"))},
	}
	ctx := principalContext(companyPrincipal("system.finance.exchange_rate.create"))
	count, from, to, err := uc.SyncExchangeRates(ctx, orgID, actorID, ExchangeRateSyncTargetCurrentWeek, "2026-09-14", rows)
	if err != nil {
		t.Fatalf("同步发布失败: %v", err)
	}
	if count != 2 || from != "2026-09-14T00:00:00+08:00" || to != "2026-09-20T23:59:59+08:00" {
		t.Fatalf("同步结果不符: count=%d from=%s to=%s", count, from, to)
	}
	if repo.savedSource != ExchangeRateSettingSourceBOCSync {
		t.Fatalf("同步行来源应标记 BOC_SYNC，实际 %s", repo.savedSource)
	}
	if len(repo.savedSettings) != 2 {
		t.Fatalf("应批量写入 2 行，实际 %d", len(repo.savedSettings))
	}
	if repo.savedSettings[0].Rate.String() != "6.725" || repo.savedSettings[1].Rate.String() != "7.85" {
		t.Fatalf("空基准价取中间价，显式基准价保留，实际 %+v", repo.savedSettings)
	}
	for _, input := range repo.savedSettings {
		if input.ToCurrency != "CNY" || input.EffectiveFrom != "2026-09-14T00:00:00+08:00" {
			t.Fatalf("同步行 to_currency 必须是组织本币且锚定当周周一: %#v", input)
		}
	}
	if repo.savedSettings[0].OrganizationID == nil || *repo.savedSettings[0].OrganizationID != repo.rateContext.OwnerOrganizationID {
		t.Fatalf("同步必须写所属公司行，实际 %v", repo.savedSettings[0].OrganizationID)
	}
}

// TestSyncExchangeRatesWritesOrganizationRowForBranch 防越权回归：分公司一键同步
// 必须落本组织 org 行，严禁覆盖全网 NULL 基线行；无权限主体直接 403。
func TestSyncExchangeRatesWritesOrganizationRowForBranch(t *testing.T) {
	now := time.Date(2026, 9, 18, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	uc, repo := newSyncUsecaseForTest(&quoteProviderStub{}, now)
	branchOrg, actorID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	repo.rateContext = &ExchangeRateContext{OwnerOrganizationID: branchOrg, BaseCurrency: "HKD"}
	rows := []*ExchangeRateSyncRow{
		{FromCurrency: "USD", ARRate: decimal.RequireFromString("7.8222"), APRate: decimal.RequireFromString("7.8226")},
	}
	ctx := principalContext(companyPrincipal("system.finance.exchange_rate.create"))
	count, _, _, err := uc.SyncExchangeRates(ctx, branchOrg, actorID, ExchangeRateSyncTargetCurrentWeek, "2026-09-14", rows)
	if err != nil || count != 1 {
		t.Fatalf("分公司同步发布失败: count=%d err=%v", count, err)
	}
	if repo.savedSettings[0].OrganizationID == nil || *repo.savedSettings[0].OrganizationID != branchOrg {
		t.Fatalf("分公司同步应写本组织 org 行，实际 %v", repo.savedSettings[0].OrganizationID)
	}
	// 无权限主体（未持汇率维护权限码）应被拒绝，不产生任何写入。
	repo.savedSettings = nil
	denied, _, _, err := uc.SyncExchangeRates(principalContext(companyPrincipal()), branchOrg, actorID, ExchangeRateSyncTargetCurrentWeek, "2026-09-14", rows)
	if denied != 0 || err != ErrExchangeRatePermissionDenied || len(repo.savedSettings) != 0 {
		t.Fatalf("无权限同步应 403 且不写入: count=%d err=%v saved=%d", denied, err, len(repo.savedSettings))
	}
}

func TestSyncExchangeRatesRejectsInvalidRows(t *testing.T) {
	now := time.Date(2026, 9, 18, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	orgID, actorID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	cases := map[string][]*ExchangeRateSyncRow{
		"空数据":   {},
		"本币自身":  {{FromCurrency: "CNY", ARRate: decimal.NewFromInt(1), APRate: decimal.NewFromInt(1)}},
		"未启用币种": {{FromCurrency: "XYZ", ARRate: decimal.NewFromInt(7), APRate: decimal.NewFromInt(7)}},
		"应收非正数": {{FromCurrency: "USD", ARRate: decimal.Zero, APRate: decimal.NewFromInt(7)}},
		"非法目标周": nil,
	}
	uc, _ := newSyncUsecaseForTest(&quoteProviderStub{}, now)
	if _, _, _, err := uc.SyncExchangeRates(context.Background(), orgID, actorID, "BOGUS", "2026-09-14", nil); !errors.Is(err, ErrExchangeRateSyncTargetInvalid) {
		t.Fatalf("非法目标周应被拒绝，实际 %v", err)
	}
	for _, invalid := range []string{"", "2026-09-15", "2026-09-14T00:00:00+08:00"} {
		if _, _, _, err := uc.SyncExchangeRates(context.Background(), orgID, actorID, ExchangeRateSyncTargetCurrentWeek, invalid, nil); !errors.Is(err, ErrExchangeRateSyncTargetInvalid) {
			t.Fatalf("生效周必须显式提供业务周一日期，输入 %q，实际 %v", invalid, err)
		}
	}
	if _, _, _, err := uc.SyncExchangeRates(context.Background(), orgID, actorID, ExchangeRateSyncTargetCurrentWeek, "2026-09-14", nil); !errors.Is(err, ErrExchangeRateSyncRowsEmpty) {
		t.Fatalf("空数据应被拒绝，实际 %v", err)
	}
	for name, rows := range cases {
		if name == "非法目标周" {
			continue
		}
		if _, _, _, err := uc.SyncExchangeRates(principalContext(companyPrincipal("system.finance.exchange_rate.create")), orgID, actorID, ExchangeRateSyncTargetCurrentWeek, "2026-09-14", rows); err == nil {
			t.Fatalf("%s 应被拒绝", name)
		}
	}
}

func TestSyncExchangeRatesRejectsPreviewAfterShanghaiWeekChanges(t *testing.T) {
	for _, target := range []ExchangeRateSyncTarget{ExchangeRateSyncTargetCurrentWeek, ExchangeRateSyncTargetNextWeek} {
		t.Run(string(target), func(t *testing.T) {
			// UTC 周日 16:00 对应上海周一 00:00。
			beforeMidnight := time.Date(2026, 9, 20, 15, 59, 59, 0, time.UTC)
			provider := &quoteProviderStub{cnySet: &ExchangeRateQuoteSet{Quotes: map[string]ExchangeRateQuote{
				"USD": {ARRate: decimal.RequireFromString("6.70"), APRate: decimal.RequireFromString("6.75"), Rate: decimal.RequireFromString("6.725")},
			}}}
			uc, repo := newSyncUsecaseForTest(provider, beforeMidnight)
			ctx := principalContext(companyPrincipal("system.finance.exchange_rate.create"))
			org, actor := repo.rateContext.OwnerOrganizationID, uuid.New()
			preview, err := uc.FetchExchangeRates(ctx, org, target)
			if err != nil {
				t.Fatal(err)
			}
			from, err := time.Parse(time.RFC3339, preview.EffectiveFrom)
			if err != nil {
				t.Fatal(err)
			}
			rows := []*ExchangeRateSyncRow{{FromCurrency: "USD", ARRate: preview.Rows[0].ARRate, APRate: preview.Rows[0].APRate}}
			uc.now = func() time.Time { return beforeMidnight.Add(time.Second) }
			if _, _, _, err := uc.SyncExchangeRates(ctx, org, actor, target, from.Format(time.DateOnly), rows); !errors.Is(err, ErrExchangeRateSyncWeekChanged) {
				t.Fatalf("跨过上海自然周应要求重新抓取，实际 %v", err)
			}
			if len(repo.savedSettings) != 0 {
				t.Fatal("过期预览不得写入")
			}
			if _, gotFrom, _, err := uc.SyncExchangeRates(ctx, org, actor, target, from.AddDate(0, 0, 7).Format(time.DateOnly), rows); err != nil || gotFrom != from.AddDate(0, 0, 7).Format(time.RFC3339) {
				t.Fatalf("刷新后的合法周应成功写入，实际 %q %v", gotFrom, err)
			}
		})
	}
}

func TestSyncExchangeRatesRejectsExplicitInvalidBaseline(t *testing.T) {
	now := time.Date(2026, 9, 18, 9, 0, 0, 0, ExchangeRateBusinessLocation())
	uc, repo := newSyncUsecaseForTest(&quoteProviderStub{}, now)
	ctx := principalContext(companyPrincipal("system.finance.exchange_rate.create"))
	rows := []*ExchangeRateSyncRow{
		{FromCurrency: "USD", ARRate: decimal.NewFromInt(6), APRate: decimal.NewFromInt(7)},
		{FromCurrency: "EUR", ARRate: decimal.NewFromInt(7), APRate: decimal.NewFromInt(8)},
	}
	for _, value := range []string{"0", "-1", "7.12345", "7.12340"} {
		t.Run(value, func(t *testing.T) {
			rows[1].Rate = decimalPtr(decimal.RequireFromString(value))
			_, _, _, err := uc.SyncExchangeRates(ctx, repo.rateContext.OwnerOrganizationID, uuid.New(), ExchangeRateSyncTargetCurrentWeek, "2026-09-14", rows)
			value := kratoserrors.FromError(err)
			if value == nil || value.Reason != ErrExchangeRateSyncRowsInvalid.Reason || value.Metadata["row"] != "2" || value.Metadata["field"] != "rate" {
				t.Fatalf("显式非法基准汇率应指出行和字段，实际 %v", err)
			}
		})
	}
	if len(repo.savedSettings) != 0 {
		t.Fatal("任何一行非法时整批不得写入")
	}
}

func TestDeriveCrossQuotesPreservesSpreadDirection(t *testing.T) {
	cnyQuotes := map[string]ExchangeRateQuote{
		"USD": {ARRate: decimal.RequireFromString("6.70"), APRate: decimal.RequireFromString("6.75"), Rate: decimal.RequireFromString("6.725")},
		"SGD": {ARRate: decimal.RequireFromString("5.00"), APRate: decimal.RequireFromString("5.10"), Rate: decimal.RequireFromString("5.05")},
	}
	quotes := DeriveCrossQuotes("SGD", []string{"USD"}, cnyQuotes)
	quote, ok := quotes["USD"]
	if !ok {
		t.Fatalf("USD 交叉报价缺失: %#v", quotes)
	}
	// 买入价腿 ÷ 卖出价腿保留点差方向：ar < ap。
	if !quote.ARRate.LessThan(quote.APRate) {
		t.Fatalf("交叉报价应保留买卖点差方向: ar=%s ap=%s", quote.ARRate, quote.APRate)
	}
	expectedAR := decimal.RequireFromString("6.70").Div(decimal.RequireFromString("5.10")).RoundBank(4)
	expectedAP := decimal.RequireFromString("6.75").Div(decimal.RequireFromString("5.00")).RoundBank(4)
	if !quote.ARRate.Equal(expectedAR) || !quote.APRate.Equal(expectedAP) {
		t.Fatalf("交叉报价应为 ar=(6.70÷5.10)=%s ap=(6.75÷5.00)=%s，实际 %s/%s", expectedAR, expectedAP, quote.ARRate, quote.APRate)
	}
	expectedRate := decimal.RequireFromString("6.725").Div(decimal.RequireFromString("5.05")).RoundBank(4)
	if !quote.Rate.Equal(expectedRate) {
		t.Fatalf("基准汇率应按折算价腿直除: %s", quote.Rate)
	}
	// 正常微小点差在四位舍入后允许归零。
	cnyQuotes["USD"] = ExchangeRateQuote{
		ARRate: decimal.RequireFromString("6.70000001"),
		APRate: decimal.RequireFromString("6.70000002"),
		Rate:   decimal.RequireFromString("6.7"),
	}
	cnyQuotes["SGD"] = ExchangeRateQuote{
		ARRate: decimal.NewFromInt(5), APRate: decimal.NewFromInt(5), Rate: decimal.NewFromInt(5),
	}
	rounded := DeriveCrossQuotes("SGD", []string{"USD"}, cnyQuotes)["USD"]
	if !rounded.ARRate.Equal(decimal.RequireFromString("1.34")) || !rounded.ARRate.Equal(rounded.APRate) {
		t.Fatalf("微小点差舍入后应为平价 1.34: %#v", rounded)
	}
	// 缺少本币 CNY 腿时整体跳过。
	if DeriveCrossQuotes("JPY", []string{"USD"}, cnyQuotes) != nil {
		t.Fatal("本币缺 CNY 腿时应返回空")
	}
}

func TestFetchExchangeRatesRejectsInvalidTarget(t *testing.T) {
	uc, _ := newSyncUsecaseForTest(&quoteProviderStub{}, time.Now())
	if _, err := uc.FetchExchangeRates(context.Background(), uuid.Must(uuid.NewV7()), "BOGUS"); !errors.Is(err, ErrExchangeRateSyncTargetInvalid) {
		t.Fatalf("非法目标周应被拒绝，实际 %v", err)
	}
}
