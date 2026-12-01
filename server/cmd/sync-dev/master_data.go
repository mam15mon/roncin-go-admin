package main

import (
	"context"
	"fmt"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	exchangeratesettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/exchangeratesetting"
	feesettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/feesetting"
	masterdataitem "github.com/roncin/roncin-go-admin/server/internal/data/ent/masterdataitem"
	portent "github.com/roncin/roncin-go-admin/server/internal/data/ent/port"
	shippinglineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/shippingline"
	taxableserviceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/taxableservice"
	"time"
)

func seedReferenceData(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	ports := []struct {
		code, nameZh, nameEn, country string
	}{
		{"CNSHA", "上海港", "Port of Shanghai", "CN"},
		{"CNNBO", "宁波舟山港", "Port of Ningbo-Zhoushan", "CN"},
		{"CNSZX", "深圳盐田港", "Port of Shenzhen", "CN"},
		{"CNQDG", "青岛港", "Port of Qingdao", "CN"},
		{"USLAX", "洛杉矶港", "Port of Los Angeles", "US"},
		{"USLGB", "长滩港", "Port of Long Beach", "US"},
		{"DEHAM", "汉堡港", "Port of Hamburg", "DE"},
		{"SGSIN", "新加坡港", "Port of Singapore", "SG"},
		{"NLRTM", "鹿特丹港", "Port of Rotterdam", "NL"},
	}

	for idx, p := range ports {
		found, _ := tx.Port.Query().Where(portent.UnLocodeEQ(p.code)).First(ctx)
		if found == nil {
			created, err := tx.Port.Create().
				SetUnLocode(p.code).
				SetNameZh(p.nameZh).
				SetNameEn(p.nameEn).
				SetCountryCode(p.country).
				SetTransportModes([]string{"SEA"}).
				SetSortOrder((idx + 1) * 10).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建港口 %s: %w", p.code, err)
			}
			found = created
		}
		sc.ports[p.code] = found
	}

	shippingLines := []struct {
		scac, nameZh, nameEn, country string
	}{
		{"COSU", "中远海运集运", "COSCO SHIPPING Lines", "CN"},
		{"MSCU", "地中海航运", "MSC Mediterranean Shipping", "CH"},
		{"MAEU", "马士基航运", "Maersk Line", "DK"},
		{"ONEY", "海洋网联船务", "Ocean Network Express", "SG"},
		{"EGLV", "长荣海运", "Evergreen Line", "TW"},
	}

	for idx, s := range shippingLines {
		found, _ := tx.ShippingLine.Query().Where(shippinglineent.ScacCodeEQ(s.scac)).First(ctx)
		if found == nil {
			created, err := tx.ShippingLine.Create().
				SetScacCode(s.scac).
				SetNameZh(s.nameZh).
				SetNameEn(s.nameEn).
				SetCountryCode(s.country).
				SetSortOrder((idx + 1) * 10).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建船公司 %s: %w", s.scac, err)
			}
			found = created
		}
		sc.shippingLines[s.scac] = found
	}
	return nil
}

// 3. 财务主数据（计费单位、应税服务、费用目录、汇率）
func seedFinanceMasterData(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company

	// 公共目录与正式迁移一致，仅补缺失，不覆盖管理员配置。
	units, err := data.CreateDefaultBillingUnits(ctx, tx)
	if err != nil {
		return err
	}
	sc.billingUnits = units

	// 应税服务
	services := []struct {
		name, taxRate string
	}{
		{"国际海运运费", "0.00"},
		{"海运代理订舱服务", "6.00"},
		{"港口操作及港杂服务", "6.00"},
		{"报关报检代理服务", "6.00"},
		{"集装箱陆路运输服务", "9.00"},
	}
	for _, s := range services {
		found, _ := tx.TaxableService.Query().Where(taxableserviceent.OrganizationIDEQ(co.ID), taxableserviceent.NameEQ(s.name)).First(ctx)
		if found == nil {
			created, err := tx.TaxableService.Create().
				SetOrganizationID(co.ID).
				SetName(s.name).
				SetDefaultTaxRate(s.taxRate).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建应税服务 %s: %w", s.name, err)
			}
			found = created
		}
		sc.taxableSvcs[s.name] = found
	}

	// 箱型
	containerSpecCodes := []string{"20GP", "40HQ", "40GP"}
	for _, c := range containerSpecCodes {
		found, _ := tx.MasterDataItem.Query().Where(masterdataitem.KindEQ(masterdataitem.KindContainerSpec), masterdataitem.CodeEQ(c)).First(ctx)
		if found == nil {
			created, err := tx.MasterDataItem.Create().
				SetKind(masterdataitem.KindContainerSpec).
				SetCode(c).
				SetName(c).
				SetSource("system").
				SetSortOrder(10).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建箱型 %s: %w", c, err)
			}
			found = created
		}
		sc.containerSpecs[c] = found
	}

	// 费用科目
	feeList := []struct {
		code, nameZh, nameEn, currency, unit, cat, svc, taxRate string
	}{
		{"OF", "海运费", "Ocean Freight", "USD", "CONT", "BOOKING", "国际海运运费", "0.00"},
		{"THC", "码头操作费", "Terminal Handling Charge", "CNY", "CONT", "BOOKING", "港口操作及港杂服务", "6.00"},
		{"DOC", "文件费", "Documentation Fee", "CNY", "BL", "BOOKING", "海运代理订舱服务", "6.00"},
		{"SEAL", "封条费", "Seal Fee", "CNY", "CONT", "BOOKING", "海运代理订舱服务", "6.00"},
		{"EIR", "打单费", "Equipment Interchange Receipt", "CNY", "CONT", "BOOKING", "海运代理订舱服务", "6.00"},
		{"TLX", "电放费", "Telex Release Fee", "CNY", "BL", "BOOKING", "海运代理订舱服务", "6.00"},
		{"TRUCK", "集装箱拖车费", "Trucking Fee", "CNY", "CONT", "TRUCKING", "集装箱陆路运输服务", "9.00"},
		{"CUSTOMS", "代理报关费", "Customs Clearance Fee", "CNY", "BL", "CUSTOMS_EXPORT", "报关报检代理服务", "6.00"},
		{"STORAGE", "码头堆存费", "Storage Fee", "CNY", "CONT", "BOOKING", "港口操作及港杂服务", "6.00"},
		{"VGM", "重量验证费", "VGM Fee", "CNY", "CONT", "BOOKING", "港口操作及港杂服务", "6.00"},
	}

	for idx, f := range feeList {
		found, _ := tx.FeeSetting.Query().Where(feesettingent.OrganizationIDEQ(co.ID), feesettingent.FeeCodeEQ(f.code)).First(ctx)
		if found == nil {
			created, err := tx.FeeSetting.Create().
				SetOrganizationID(co.ID).
				SetFeeCode(f.code).
				SetNameZh(f.nameZh).
				SetNameEn(f.nameEn).
				SetDefaultCurrency(f.currency).
				SetBillingUnitID(sc.billingUnits[f.unit].ID).
				SetTaxableServiceID(sc.taxableSvcs[f.svc].ID).
				SetTaxRate(f.taxRate).
				SetSortOrder((idx + 1) * 10).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建费用科目 %s: %w", f.code, err)
			}
			found = created
		}
		sc.feeSettings[f.code] = found
	}

	// 开发样例为交易周和当前周分别维护公司汇率，不依赖历史开口行继承。
	transactionWeek := time.Date(2026, 9, 14, 0, 0, 0, 0, biz.ExchangeRateBusinessLocation())
	currentWeek, _ := biz.ExchangeRateWeekWindow(time.Now())
	rates := []struct {
		from, to, rate, ar, ap string
	}{
		{"USD", "CNY", "7.25000000", "7.26500000", "7.23500000"},
		{"EUR", "CNY", "7.85000000", "7.87000000", "7.83000000"},
		{"HKD", "CNY", "0.92500000", "0.92800000", "0.92200000"},
	}
	for _, week := range []time.Time{transactionWeek, currentWeek} {
		weekEnd := week.AddDate(0, 0, 6).Add(23*time.Hour + 59*time.Minute + 59*time.Second)
		for _, r := range rates {
			rFound, _ := tx.ExchangeRateSetting.Query().Where(
				exchangeratesettingent.OrganizationIDEQ(co.ID),
				exchangeratesettingent.FromCurrencyEQ(r.from),
				exchangeratesettingent.ToCurrencyEQ(r.to),
				exchangeratesettingent.EffectiveFromEQ(week),
			).First(ctx)
			if rFound != nil {
				continue
			}
			_, err := tx.ExchangeRateSetting.Create().
				SetOrganizationID(co.ID).
				SetFromCurrency(r.from).
				SetToCurrency(r.to).
				SetRate(r.rate).
				SetArRate(r.ar).
				SetApRate(r.ap).
				SetEffectiveFrom(week).
				SetEffectiveTo(weekEnd).
				SetIsActive(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建公司周汇率 %s/%s: %w", r.from, r.to, err)
			}
		}
	}
	return nil
}

// 4. 往来单位（客户、供应商）
