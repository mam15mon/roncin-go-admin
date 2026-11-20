package biz

import (
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"testing"
	"time"
)

func TestFinanceSettlementProjectionDeleteLatestRestoresPriorBalances(t *testing.T) {
	bill := uuid.New()
	a, b := uuid.New(), uuid.New()
	at := time.Date(2026, 10, 13, 0, 0, 0, 0, time.UTC)
	lines := []FinanceSettlementLine{{BillID: bill, ID: a, FeeID: a, TotalAmount: decimal.NewFromInt(100)}, {BillID: bill, ID: b, FeeID: b, TotalAmount: decimal.NewFromInt(200)}}
	first := FinanceSettlementEvent{SourceType: "VERIFICATION", SourceID: uuid.New(), AllocationID: uuid.New(), BillID: bill, Amount: decimal.NewFromInt(100), EffectiveAt: at}
	later := FinanceSettlementEvent{SourceType: "VERIFICATION", SourceID: uuid.New(), AllocationID: uuid.New(), BillID: bill, Amount: decimal.NewFromInt(100), EffectiveAt: at.Add(time.Minute)}
	full, err := ProjectFinanceBillLineSettlements(lines, []FinanceSettlementEvent{later, first})
	if err != nil {
		t.Fatal(err)
	}
	prior, err := ProjectFinanceBillLineSettlements(lines, []FinanceSettlementEvent{first})
	if err != nil {
		t.Fatal(err)
	}
	for i, line := range prior {
		if len(line.Contributions) != 1 || line.Contributions[0].SourceID != first.SourceID || !line.SettledAmount.Equal(full[i].Contributions[0].Amount) || !line.RemainingAmount.Equal(line.TotalAmount.Sub(line.SettledAmount)) {
			t.Fatalf("删除最后结算后应恢复先前余额: %+v", line)
		}
	}
}

func TestFinanceSettlementProjectionTinyRoundingConservesAmount(t *testing.T) {
	bill := uuid.New()
	lines := make([]FinanceSettlementLine, 10)
	for i := range lines {
		lines[i] = FinanceSettlementLine{BillID: bill, ID: uuid.New(), FeeID: uuid.New(), TotalAmount: decimal.RequireFromString("0.00000001")}
	}
	events := []FinanceSettlementEvent{{SourceType: "VERIFICATION", SourceID: uuid.New(), AllocationID: uuid.New(), BillID: bill, Amount: decimal.RequireFromString("0.00000006"), EffectiveAt: time.Now()}}
	results, err := ProjectFinanceBillLineSettlements(lines, events)
	if err != nil {
		t.Fatal(err)
	}
	settled := decimal.Zero
	for _, line := range results {
		if line.RemainingAmount.IsNegative() {
			t.Fatal("负余额")
		}
		settled = settled.Add(line.SettledAmount)
	}
	if !settled.Equal(events[0].Amount) {
		t.Fatalf("合法tiny结算不守恒: %s", settled)
	}
}
