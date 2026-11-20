package data

import (
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	fee "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	"github.com/shopspring/decimal"
)

// invoiceableFinanceBill 保留账单历史总额，仅投影仍有效的普通经济行及可开票金额。
func invoiceableFinanceBill(item *ent.FinanceBill) (*biz.FinanceBill, error) {
	converted, err := financeBillToBiz(item)
	if err != nil {
		return nil, err
	}
	converted.Lines = nil
	total, net, tax := decimal.Zero, decimal.Zero, decimal.Zero
	for _, line := range item.Edges.Lines {
		if !line.Active {
			continue
		}
		original, err := line.Edges.OrderFeeOrErr()
		if err != nil {
			return nil, err
		}
		if !line.Active || original.EconomicEffect == fee.EconomicEffectDECREASE || original.SupersededByRequestID != nil {
			continue
		}
		l, err := financeBillLineToBiz(line)
		if err != nil {
			return nil, err
		}
		converted.Lines = append(converted.Lines, l)
		total = total.Add(l.TotalAmount)
		net = net.Add(l.NetAmount)
		tax = tax.Add(l.TaxAmount)
	}
	converted.InvoiceableAmount, converted.InvoiceableNetAmount, converted.InvoiceableTaxAmount = &total, &net, &tax
	return converted, nil
}
