package data

import (
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	financebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	partnersettlementruleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnersettlementrule"
)

func TestFinanceBillCounterpartyCreditPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := t.Context()
	fixture := newCreditPartnerFixture(t, data)
	organizationIDs := []uuid.UUID{fixture.organizationID}

	const partyName = "信用查询客户"
	partnerID, roleID := fixture.newCreditPartner(partyName)
	creditLimitMinor, currency, terms := int64(10010), "CNY", 30
	fixture.newSettlementRule(roleID, &creditLimitMinor, &currency, &terms)
	if err := data.db.Partner.UpdateOneID(partnerID).SetIsCasual(true).Exec(ctx); err != nil {
		t.Fatal(err)
	}
	receivable := fixture.newConfirmedBill("credit-receivable", partnerID, partyName, financebillent.DirectionRECEIVABLE, "120.25")
	fixture.newConfirmedBill("credit-extra", partnerID, partyName, financebillent.DirectionRECEIVABLE, "40")
	fixture.settleBill("credit-partial", receivable, "10")
	payable := fixture.newConfirmedBill("credit-payable", partnerID, partyName, financebillent.DirectionPAYABLE, "900")
	wantUnsettled := decimal.RequireFromString("150.25")

	assertSummary := func(t *testing.T, isCasual bool) {
		t.Helper()
		summaries, err := fixture.repo.GetPartnerCreditSummaries(ctx, fixture.organizationID, []uuid.UUID{partnerID})
		if err != nil {
			t.Fatal(err)
		}
		summary := summaries[partnerID]
		wantExceeded := !isCasual
		if summary == nil || !summary.UnsettledReceivableBase.Equal(wantUnsettled) || biz.PartnerCreditExceeded(summary) != wantExceeded {
			t.Fatalf("信用摘要的余额或超额判定错误，散客=%t，摘要=%+v", isCasual, summary)
		}
		if isCasual {
			if summary.DefaultPaymentTermsDays != nil || summary.CreditLimitBase != nil || summary.CreditCurrency != nil {
				t.Fatalf("散客只应返回余额，摘要=%+v", summary)
			}
			return
		}
		if summary.DefaultPaymentTermsDays == nil || *summary.DefaultPaymentTermsDays != terms ||
			summary.CreditLimitBase == nil || !summary.CreditLimitBase.Equal(decimal.RequireFromString("100.10")) ||
			summary.CreditCurrency == nil || *summary.CreditCurrency != currency {
			t.Fatalf("转正后应应用已有的本币额度和账期，摘要=%+v", summary)
		}
	}

	assertCredit := func(t *testing.T, billID uuid.UUID, isCasual bool, unsettled decimal.Decimal, isExceeded bool) *biz.FinanceBillCounterpartyCredit {
		t.Helper()
		credit, err := fixture.repo.GetBillCounterpartyCredit(ctx, organizationIDs, billID)
		if err != nil {
			t.Fatal(err)
		}
		if credit == nil || credit.IsCasual != isCasual || !credit.CurrentUnsettledAmount.Equal(unsettled) || credit.IsCreditExceeded != isExceeded {
			t.Fatalf("账单信用信息不匹配，实际 %+v，期望散客=%t、余额=%s、超额=%t", credit, isCasual, unsettled, isExceeded)
		}
		return credit
	}

	t.Run("散客忽略本币与历史外币额度", func(t *testing.T) {
		for _, configuredCurrency := range []string{currency, "USD"} {
			t.Run(configuredCurrency, func(t *testing.T) {
				if err := data.db.PartnerSettlementRule.Update().Where(partnersettlementruleent.PartnerRoleIDEQ(roleID)).SetCreditCurrency(configuredCurrency).Exec(ctx); err != nil {
					t.Fatal(err)
				}
				assertSummary(t, true)
				for _, credit := range []*biz.FinanceBillCounterpartyCredit{
					assertCredit(t, receivable.ID, true, wantUnsettled, false),
					assertCredit(t, payable.ID, true, decimal.Zero, false),
				} {
					if credit.CreditLimitAmount != nil || credit.CreditCurrency != nil {
						t.Fatalf("散客账单应省略额度和币种，实际 %+v", credit)
					}
				}
			})
		}
	})

	t.Run("转正后既有本币额度自动生效", func(t *testing.T) {
		if err := data.db.PartnerSettlementRule.Update().Where(partnersettlementruleent.PartnerRoleIDEQ(roleID)).SetCreditCurrency(currency).Exec(ctx); err != nil {
			t.Fatal(err)
		}
		if err := data.db.Partner.UpdateOneID(partnerID).SetIsCasual(false).Exec(ctx); err != nil {
			t.Fatal(err)
		}
		assertSummary(t, false)
		credit := assertCredit(t, receivable.ID, false, wantUnsettled, true)
		if credit.CreditLimitAmount == nil || !credit.CreditLimitAmount.Equal(decimal.RequireFromString("100.10")) ||
			credit.CreditCurrency == nil || *credit.CreditCurrency != currency {
			t.Fatalf("正式客户应收账单应返回本币额度，实际 %+v", credit)
		}
		credit = assertCredit(t, payable.ID, false, decimal.Zero, false)
		if credit.CreditLimitAmount != nil || credit.CreditCurrency != nil {
			t.Fatalf("应付账单应省略额度和币种，实际 %+v", credit)
		}
	})

	t.Run("正式客户应收拒绝外币额度，应付仍返回零", func(t *testing.T) {
		if err := data.db.PartnerSettlementRule.Update().Where(partnersettlementruleent.PartnerRoleIDEQ(roleID)).SetCreditCurrency("USD").Exec(ctx); err != nil {
			t.Fatal(err)
		}
		credit, err := fixture.repo.GetBillCounterpartyCredit(ctx, organizationIDs, receivable.ID)
		if credit != nil || err != biz.ErrPartnerCreditCurrencyMismatch {
			t.Fatalf("应收账单应拒绝错误币种，实际结果为 %+v，错误为 %v", credit, err)
		}
		assertCredit(t, payable.ID, false, decimal.Zero, false)
	})

	t.Run("跨组织与不存在的账单均不可读取", func(t *testing.T) {
		otherOrganization := newCreditPartnerFixture(t, data).organizationID
		for _, tc := range []struct{ organizationID, billID uuid.UUID }{
			{otherOrganization, receivable.ID},
			{fixture.organizationID, uuid.New()},
		} {
			credit, err := fixture.repo.GetBillCounterpartyCredit(ctx, []uuid.UUID{tc.organizationID}, tc.billID)
			if credit != nil || err != biz.ErrFinanceBillNotFound {
				t.Fatalf("范围外或不存在的账单应返回不存在，实际结果为 %+v，错误为 %v", credit, err)
			}
		}
	})
}
