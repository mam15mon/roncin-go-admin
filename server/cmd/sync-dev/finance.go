package main

import (
	"context"
	"fmt"
	"github.com/google/uuid"
	financebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	financebillbatchent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillbatch"
	financebilllineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	financecashflowent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	financenettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenetting"
	financenettingallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	financeverificationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	financeverificationallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	partneraccountent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partneraccount"
	"strings"
	"time"
)

func seedFinanceBillsAndCashflows(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company

	// 账单 1：已核销的应收账单 (SE26090002 人民币费用)
	bill1No := "AR26090001"
	party1 := sc.partners["CUST-ML-003"]
	ord2 := sc.orders["SE26090002"]

	b1, _ := tx.FinanceBill.Query().Where(financebillent.OrganizationIDEQ(co.ID), financebillent.BillNoEQ(bill1No)).First(ctx)
	if b1 == nil && ord2 != nil {
		account, _ := tx.PartnerAccount.Query().Where(partneraccountent.PartnerIDEQ(party1.ID), partneraccountent.CurrencyEQ("CNY")).First(ctx)
		accName, accHolder, bankName, accNo := "对公结算户", party1.LegalName, "工商银行", "5719000122334455"
		var accID uuid.UUID
		if account != nil {
			accID = account.ID
			accName = account.Name
			accHolder = account.AccountHolder
			bankName = account.BankName
			accNo = account.AccountNo
		}

		created, err := tx.FinanceBill.Create().
			SetOrganizationID(co.ID).
			SetBillNo(bill1No).
			SetIdempotencyKey("DEV-BILL-" + bill1No).
			SetDirection(financebillent.DirectionRECEIVABLE).
			SetCreatedBy(sc.adminUser.ID).
			SetSettlementPartyID(party1.ID).
			SetSettlementPartyName(party1.LegalName).
			SetSettlementAccountID(accID).
			SetSettlementAccountName(accName).
			SetSettlementAccountHolder(accHolder).
			SetSettlementBankName(bankName).
			SetSettlementBankAccount(accNo).
			SetSettlementAccountCurrency("CNY").
			SetCurrency("CNY").
			SetBaseCurrency("CNY").
			SetExchangeRate("1.00000000").
			SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).
			SetExchangeRateDate("2026-09-20").
			SetTotalAmount("2800.00000000").
			SetNetAmount("2800.00000000").
			SetTaxAmount("0.00000000").
			SetBaseCurrencyAmount("2800.00000000").
			SetFeeCount(3).
			SetBillDate("2026-09-20").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建账单 %s: %w", bill1No, err)
		}
		b1 = created

		// 挂载明细行
		keys := []string{
			"DEV-FEE-SE26090002-RECEIVABLE-THC",
			"DEV-FEE-SE26090002-RECEIVABLE-DOC",
			"DEV-FEE-SE26090002-RECEIVABLE-TRUCK",
		}
		for _, k := range keys {
			f := sc.orderFees[k]
			if f != nil {
				// 费用是否已建账由下面的有效账单行关联表达（活动行且账单未取消），不再回写费用状态。
				lineExists, _ := tx.FinanceBillLine.Query().Where(financebilllineent.BillIDEQ(b1.ID), financebilllineent.OrderFeeIDEQ(f.ID)).Exist(ctx)
				if !lineExists {
					_, _ = tx.FinanceBillLine.Create().
						SetBillID(b1.ID).
						SetOrderFeeID(f.ID).
						SetOrderID(ord2.ID).
						SetOrderNo(ord2.OrderNo).
						SetFeeCode(f.FeeCode).
						SetFeeName(f.FeeName).
						SetQuantity(f.Quantity).
						SetUnitPrice(f.UnitPrice).
						SetTotalAmount(f.TotalAmount).
						SetNetAmount(f.NetAmount).
						SetTaxAmount(f.TaxAmount).
						SetCurrency(f.Currency).
						SetExchangeRate(f.ExchangeRate).
						SetBaseCurrency(f.BaseCurrency).
						SetBaseCurrencyAmount(f.BaseCurrencyAmount).
						SetActive(true).
						Save(ctx)
				}
			}
		}
	}

	// 流水与核销 (对应 AR26090001)
	if b1 != nil {
		flowNo := "CF-AR-26090001"
		cf, _ := tx.FinanceCashflow.Query().Where(financecashflowent.OrganizationIDEQ(co.ID), financecashflowent.FlowNoEQ(flowNo)).First(ctx)
		if cf == nil {
			created, err := tx.FinanceCashflow.Create().
				SetOrganizationID(co.ID).
				SetFlowNo(flowNo).
				SetIdempotencyKey("DEV-CF-" + flowNo).
				SetDirection(financecashflowent.DirectionRECEIVABLE).
				SetSettlementPartyID(party1.ID).
				SetSettlementPartyName(party1.LegalName).
				SetCurrency("CNY").
				SetAmount("2800.00000000").
				SetExchangeRate("1.00000000").
				SetExchangeRateSource(financecashflowent.ExchangeRateSourceSYSTEM).
				SetExchangeRateDate("2026-09-21").
				SetBaseCurrency("CNY").
				SetBaseAmount("2800.00000000").
				SetTransactionDate("2026-09-21").
				SetOurAccount("招商银行上海自贸区分行 121908888888888").
				SetPaymentMethod("银行电汇").
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建收款流水 %s: %w", flowNo, err)
			}
			cf = created
		}

		vfNo := "VF-AR-26090001"
		vf, _ := tx.FinanceVerification.Query().Where(financeverificationent.OrganizationIDEQ(co.ID), financeverificationent.VerificationNoEQ(vfNo)).First(ctx)
		if vf == nil {
			created, err := tx.FinanceVerification.Create().
				SetOrganizationID(co.ID).
				SetVerificationNo(vfNo).
				SetIdempotencyKey("DEV-VF-" + vfNo).
				SetDirection(financeverificationent.DirectionRECEIVABLE).
				SetSettlementPartyID(party1.ID).
				SetSettlementPartyName(party1.LegalName).
				SetCurrency("CNY").
				SetAmount("2800.00000000").
				SetBaseCurrency("CNY").
				SetBaseAmount("2800.00000000").
				SetBillBaseAmount("2800.00000000").
				SetCashflowBaseAmount("2800.00000000").
				SetExchangeGainLoss("0.00000000").
				SetVerificationDate("2026-09-21").
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建核销记录 %s: %w", vfNo, err)
			}
			vf = created

			// 核销分配行
			allocExists, _ := tx.FinanceVerificationAllocation.Query().Where(
				financeverificationallocationent.VerificationIDEQ(vf.ID),
				financeverificationallocationent.BillIDEQ(b1.ID),
			).Exist(ctx)
			if !allocExists {
				_, _ = tx.FinanceVerificationAllocation.Create().
					SetVerificationID(vf.ID).
					SetCashflowID(cf.ID).
					SetBillID(b1.ID).
					SetCashflowNo(cf.FlowNo).
					SetBillNo(b1.BillNo).
					SetAmount("2800.00000000").
					SetBillBaseAmount("2800.00000000").
					SetCashflowBaseAmount("2800.00000000").
					SetExchangeGainLoss("0.00000000").
					Save(ctx)
			}
		}
	}

	// 账单创建批次：AR26090002 通过批量建账产生
	batchNo := "BT26090001"
	batch, _ := tx.FinanceBillBatch.Query().Where(financebillbatchent.OrganizationIDEQ(co.ID), financebillbatchent.BatchNoEQ(batchNo)).First(ctx)
	if batch == nil {
		createdBatch, err := tx.FinanceBillBatch.Create().
			SetOrganizationID(co.ID).
			SetBatchNo(batchNo).
			SetIdempotencyKey("DEV-BATCH-" + batchNo).
			SetRequestHash("DEVSEEDBT26090001" + strings.Repeat("0", 47)).
			SetSplitByOrder(true).
			SetGroupingMode(financebillbatchent.GroupingModeNORMAL).
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建账单批次 %s: %w", batchNo, err)
		}
		batch = createdBatch
	}

	// 账单 2：待付款的应收美金账单 (SE26090006)
	bill2No := "AR26090002"
	party2 := sc.partners["CUST-JS-002"]
	b2, _ := tx.FinanceBill.Query().Where(financebillent.OrganizationIDEQ(co.ID), financebillent.BillNoEQ(bill2No)).First(ctx)
	if b2 == nil {
		account, _ := tx.PartnerAccount.Query().Where(partneraccountent.PartnerIDEQ(party2.ID), partneraccountent.CurrencyEQ("USD")).First(ctx)
		accName, accHolder, bankName, accNo := "外汇账户", party2.LegalName, "交通银行", "888800029999"
		var accID uuid.UUID
		if account != nil {
			accID = account.ID
			accName = account.Name
			accHolder = account.AccountHolder
			bankName = account.BankName
			accNo = account.AccountNo
		}
		created2, err := tx.FinanceBill.Create().
			SetOrganizationID(co.ID).
			SetBillNo(bill2No).
			SetIdempotencyKey("DEV-BILL-" + bill2No).
			SetBatchID(batch.ID).
			SetDirection(financebillent.DirectionRECEIVABLE).
			SetCreatedBy(sc.adminUser.ID).
			SetSettlementPartyID(party2.ID).
			SetSettlementPartyName(party2.LegalName).
			SetSettlementAccountID(accID).
			SetSettlementAccountName(accName).
			SetSettlementAccountHolder(accHolder).
			SetSettlementBankName(bankName).
			SetSettlementBankAccount(accNo).
			SetSettlementAccountCurrency("USD").
			SetCurrency("USD").
			SetBaseCurrency("CNY").
			SetExchangeRate("7.25000000").
			SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).
			SetExchangeRateDate("2026-09-20").
			SetTotalAmount("2100.00000000").
			SetNetAmount("2100.00000000").
			SetTaxAmount("0.00000000").
			SetBaseCurrencyAmount("15225.00000000").
			SetFeeCount(1).
			SetBillDate("2026-09-20").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建账单 %s: %w", bill2No, err)
		}
		b2 = created2
	}

	// 部分核销与汇兑损益：AR26090002 首期收款 1000 美元，收汇汇率与账单汇率
	// 不同产生 50 元汇兑损益，账单剩余 1100 美元未核销。
	if b2 != nil {
		flowNo2 := "CF-AR-26090002"
		cf2, _ := tx.FinanceCashflow.Query().Where(financecashflowent.OrganizationIDEQ(co.ID), financecashflowent.FlowNoEQ(flowNo2)).First(ctx)
		if cf2 == nil {
			createdCf2, err := tx.FinanceCashflow.Create().
				SetOrganizationID(co.ID).
				SetFlowNo(flowNo2).
				SetIdempotencyKey("DEV-CF-" + flowNo2).
				SetDirection(financecashflowent.DirectionRECEIVABLE).
				SetSettlementPartyID(party2.ID).
				SetSettlementPartyName(party2.LegalName).
				SetCurrency("USD").
				SetAmount("1000.00000000").
				SetExchangeRate("7.20000000").
				SetExchangeRateSource(financecashflowent.ExchangeRateSourceMANUAL).
				SetExchangeRateDate("2026-09-21").
				SetBaseCurrency("CNY").
				SetBaseAmount("7200.00000000").
				SetTransactionDate("2026-09-21").
				SetOurAccount("招商银行上海自贸区分行 121908888888888").
				SetPaymentMethod("银行电汇").
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建收款流水 %s: %w", flowNo2, err)
			}
			cf2 = createdCf2
		}

		vfNo2 := "VF-AR-26090002"
		vf2, _ := tx.FinanceVerification.Query().Where(financeverificationent.OrganizationIDEQ(co.ID), financeverificationent.VerificationNoEQ(vfNo2)).First(ctx)
		if vf2 == nil {
			createdVf2, err := tx.FinanceVerification.Create().
				SetOrganizationID(co.ID).
				SetVerificationNo(vfNo2).
				SetIdempotencyKey("DEV-VF-" + vfNo2).
				SetDirection(financeverificationent.DirectionRECEIVABLE).
				SetSettlementPartyID(party2.ID).
				SetSettlementPartyName(party2.LegalName).
				SetCurrency("USD").
				SetAmount("1000.00000000").
				SetBaseCurrency("CNY").
				SetBaseAmount("7200.00000000").
				SetBillBaseAmount("7250.00000000").
				SetCashflowBaseAmount("7200.00000000").
				SetExchangeGainLoss("50.00000000").
				SetVerificationDate("2026-09-21").
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建核销记录 %s: %w", vfNo2, err)
			}

			alloc2Exists, _ := tx.FinanceVerificationAllocation.Query().Where(
				financeverificationallocationent.VerificationIDEQ(createdVf2.ID),
				financeverificationallocationent.BillIDEQ(b2.ID),
			).Exist(ctx)
			if !alloc2Exists {
				_, _ = tx.FinanceVerificationAllocation.Create().
					SetVerificationID(createdVf2.ID).
					SetCashflowID(cf2.ID).
					SetBillID(b2.ID).
					SetCashflowNo(cf2.FlowNo).
					SetBillNo(b2.BillNo).
					SetAmount("1000.00000000").
					SetBillBaseAmount("7250.00000000").
					SetCashflowBaseAmount("7200.00000000").
					SetExchangeGainLoss("50.00000000").
					Save(ctx)
			}
		}
	}

	// 账单 3：未核销账单
	bill3No := "AR26090003"
	b3, _ := tx.FinanceBill.Query().Where(financebillent.OrganizationIDEQ(co.ID), financebillent.BillNoEQ(bill3No)).First(ctx)
	if b3 == nil {
		account3, _ := tx.PartnerAccount.Query().Where(partneraccountent.PartnerIDEQ(party1.ID), partneraccountent.CurrencyEQ("CNY")).First(ctx)
		acc3Name, acc3Holder, bank3Name, acc3No := "对公结算户", party1.LegalName, "工商银行", "5719000122334455"
		var acc3ID uuid.UUID
		if account3 != nil {
			acc3ID = account3.ID
			acc3Name = account3.Name
			acc3Holder = account3.AccountHolder
			bank3Name = account3.BankName
			acc3No = account3.AccountNo
		}
		_, err := tx.FinanceBill.Create().
			SetOrganizationID(co.ID).
			SetBillNo(bill3No).
			SetIdempotencyKey("DEV-BILL-" + bill3No).
			SetDirection(financebillent.DirectionRECEIVABLE).
			SetCreatedBy(sc.adminUser.ID).
			SetSettlementPartyID(party1.ID).
			SetSettlementPartyName(party1.LegalName).
			SetSettlementAccountID(acc3ID).
			SetSettlementAccountName(acc3Name).
			SetSettlementAccountHolder(acc3Holder).
			SetSettlementBankName(bank3Name).
			SetSettlementBankAccount(acc3No).
			SetSettlementAccountCurrency("CNY").
			SetCurrency("CNY").
			SetBaseCurrency("CNY").
			SetExchangeRate("1.00000000").
			SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).
			SetExchangeRateDate("2026-09-21").
			SetTotalAmount("1500.00000000").
			SetNetAmount("1500.00000000").
			SetTaxAmount("0.00000000").
			SetBaseCurrencyAmount("1500.00000000").
			SetFeeCount(1).
			SetBillDate("2026-09-21").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建账单 %s: %w", bill3No, err)
		}
	}

	// 账单 4：应付船公司账单
	apBillNo := "AP26090001"
	suppCosco := sc.partners["SUPP-COSCO-01"]
	apB, _ := tx.FinanceBill.Query().Where(financebillent.OrganizationIDEQ(co.ID), financebillent.BillNoEQ(apBillNo)).First(ctx)
	if apB == nil && suppCosco != nil {
		account4, _ := tx.PartnerAccount.Query().Where(partneraccountent.PartnerIDEQ(suppCosco.ID), partneraccountent.CurrencyEQ("USD")).First(ctx)
		acc4Name, acc4Holder, bank4Name, acc4No := "中远海运对公户", suppCosco.LegalName, "中国银行上海分行", "1001234509008899"
		var acc4ID uuid.UUID
		if account4 != nil {
			acc4ID = account4.ID
			acc4Name = account4.Name
			acc4Holder = account4.AccountHolder
			bank4Name = account4.BankName
			acc4No = account4.AccountNo
		}
		_, err := tx.FinanceBill.Create().
			SetOrganizationID(co.ID).
			SetBillNo(apBillNo).
			SetIdempotencyKey("DEV-BILL-" + apBillNo).
			SetDirection(financebillent.DirectionPAYABLE).
			SetCreatedBy(sc.adminUser.ID).
			SetSettlementPartyID(suppCosco.ID).
			SetSettlementPartyName(suppCosco.LegalName).
			SetSettlementAccountID(acc4ID).
			SetSettlementAccountName(acc4Name).
			SetSettlementAccountHolder(acc4Holder).
			SetSettlementBankName(bank4Name).
			SetSettlementBankAccount(acc4No).
			SetSettlementAccountCurrency("USD").
			SetCurrency("USD").
			SetBaseCurrency("CNY").
			SetExchangeRate("7.25000000").
			SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).
			SetExchangeRateDate("2026-09-20").
			SetTotalAmount("1950.00000000").
			SetNetAmount("1950.00000000").
			SetTaxAmount("0.00000000").
			SetBaseCurrencyAmount("14137.50000000").
			SetFeeCount(1).
			SetBillDate("2026-09-20").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建账单 %s: %w", apBillNo, err)
		}
	}

	// 应付客户账单：客户兼作协载同行，与应收形成同客商双向余额，构成对冲场景
	apBill2No := "AP26090002"
	apB2, _ := tx.FinanceBill.Query().Where(financebillent.OrganizationIDEQ(co.ID), financebillent.BillNoEQ(apBill2No)).First(ctx)
	if apB2 == nil && party1 != nil {
		account5, _ := tx.PartnerAccount.Query().Where(partneraccountent.PartnerIDEQ(party1.ID), partneraccountent.CurrencyEQ("CNY")).First(ctx)
		acc5Name, acc5Holder, bank5Name, acc5No := "对公结算户", party1.LegalName, "工商银行", "5719000122334455"
		var acc5ID uuid.UUID
		if account5 != nil {
			acc5ID = account5.ID
			acc5Name = account5.Name
			acc5Holder = account5.AccountHolder
			bank5Name = account5.BankName
			acc5No = account5.AccountNo
		}
		_, err := tx.FinanceBill.Create().
			SetOrganizationID(co.ID).
			SetBillNo(apBill2No).
			SetIdempotencyKey("DEV-BILL-" + apBill2No).
			SetDirection(financebillent.DirectionPAYABLE).
			SetCreatedBy(sc.adminUser.ID).
			SetSettlementPartyID(party1.ID).
			SetSettlementPartyName(party1.LegalName).
			SetSettlementAccountID(acc5ID).
			SetSettlementAccountName(acc5Name).
			SetSettlementAccountHolder(acc5Holder).
			SetSettlementBankName(bank5Name).
			SetSettlementBankAccount(acc5No).
			SetSettlementAccountCurrency("CNY").
			SetCurrency("CNY").
			SetBaseCurrency("CNY").
			SetExchangeRate("1.00000000").
			SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).
			SetExchangeRateDate("2026-09-21").
			SetTotalAmount("1500.00000000").
			SetNetAmount("1500.00000000").
			SetTaxAmount("0.00000000").
			SetBaseCurrencyAmount("1500.00000000").
			SetFeeCount(1).
			SetBillDate("2026-09-21").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建账单 %s: %w", apBill2No, err)
		}
	}

	// 已生效演示对冲：勾选 CUST-ML-003 名下 1500 应收（AR26090003）与 1500 应付，
	// 创建即抵扣双方账单。
	nettingNo := "NT26090002"
	nt, _ := tx.FinanceNetting.Query().Where(financenettingent.OrganizationIDEQ(co.ID), financenettingent.NettingNoEQ(nettingNo)).First(ctx)
	arDraft, _ := tx.FinanceBill.Query().Where(financebillent.OrganizationIDEQ(co.ID), financebillent.BillNoEQ("AR26090003")).First(ctx)
	apCustomer, _ := tx.FinanceBill.Query().Where(financebillent.OrganizationIDEQ(co.ID), financebillent.BillNoEQ(apBill2No)).First(ctx)
	if nt == nil && arDraft != nil && apCustomer != nil {
		createdNt, err := tx.FinanceNetting.Create().
			SetOrganizationID(co.ID).
			SetNettingNo(nettingNo).
			SetIdempotencyKey("DEV-NT-" + nettingNo).
			SetRequestHash("DEVSEEDNT26090002").
			SetEffectiveAt(time.Now().UTC()).
			SetSettlementPartyID(party1.ID).
			SetSettlementPartyName(party1.LegalName).
			SetCurrency("CNY").
			SetAmount("1500.00000000").
			SetBaseCurrency("CNY").
			SetBaseCurrencyAmount("1500.00000000").
			SetPayableBaseAmount("1500.00000000").
			SetExchangeGainLoss("0.00000000").
			SetNote("客户协载应付与应收运费对冲，已生效").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建对冲 %s: %w", nettingNo, err)
		}

		ntAllocExists, _ := tx.FinanceNettingAllocation.Query().Where(financenettingallocationent.NettingIDEQ(createdNt.ID)).Exist(ctx)
		if !ntAllocExists {
			_, _ = tx.FinanceNettingAllocation.Create().
				SetNettingID(createdNt.ID).
				SetBillID(arDraft.ID).
				SetBillNo(arDraft.BillNo).
				SetDirection(financenettingallocationent.DirectionRECEIVABLE).
				SetAmount("1500.00000000").
				SetBaseCurrencyAmount("1500.00000000").
				Save(ctx)
			_, _ = tx.FinanceNettingAllocation.Create().
				SetNettingID(createdNt.ID).
				SetBillID(apCustomer.ID).
				SetBillNo(apCustomer.BillNo).
				SetDirection(financenettingallocationent.DirectionPAYABLE).
				SetAmount("1500.00000000").
				SetBaseCurrencyAmount("1500.00000000").
				Save(ctx)
		}
	}

	return nil
}
