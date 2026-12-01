package main

import (
	"context"
	"fmt"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	partneraccountent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partneraccount"
	partnerassignmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnerassignment"
	partnercontactent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnercontact"
	partnerroleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnerrole"
	partnersettlementruleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnersettlementrule"
)

func seedPartners(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company

	type partnerSeedDef struct {
		code, name, uscc, role, contactName, phone string
		isCust                                     bool
		accCNY, accUSD                             string
		// 销售/操作/客服责任人：客户档案选填的带入默认值，三岗齐备便于演示开单带入。
		salesRep, opRep, csRep string
	}

	seeds := []partnerSeedDef{
		{
			code: "CUST-HY-001", name: "上海宏远国际贸易进出口有限公司", uscc: "91310115MA1H789012",
			role: "customer", contactName: "陈志高", phone: "13812345678", isCust: true,
			accCNY: "3100661234567890", accUSD: "987654321001", salesRep: "zhangqiang", opRep: "liming", csRep: "chenhua",
		},
		{
			code: "CUST-JS-002", name: "深圳市极速跨境智能实业有限公司", uscc: "91440300MA5F888999",
			role: "customer", contactName: "林思捷", phone: "13988776655", isCust: true,
			accCNY: "7559123488880001", accUSD: "888800029999", salesRep: "wangli", opRep: "liming", csRep: "chenhua",
		},
		{
			code: "CUST-ML-003", name: "浙江美林工艺家具有限公司", uscc: "91330100MA2B334455",
			role: "customer", contactName: "汪建国", phone: "13766554433", isCust: true,
			accCNY: "5719000122334455", accUSD: "665544332211", salesRep: "zhangqiang", opRep: "liming", csRep: "chenhua",
		},
		{
			code: "CUST-HT-004", name: "宁波恒泰汽车零部件制造有限公司", uscc: "91330200MA28667788",
			role: "customer", contactName: "周晓波", phone: "13611223344", isCust: true,
			accCNY: "5749888811223344", accUSD: "112233445566", salesRep: "wangli", opRep: "liming", csRep: "chenhua",
		},
		{
			code: "CUST-TG-005", name: "TransGlobal Trading (HK) Co., Limited", uscc: "CR-78901234",
			role: "customer", contactName: "Michael Wong", phone: "+852-98765432", isCust: true,
			accCNY: "", accUSD: "012-888-12345678", salesRep: "zhangqiang", opRep: "liming", csRep: "chenhua",
		},
		{
			code: "SUPP-COSCO-01", name: "中远海运集装箱运输有限公司", uscc: "913100001322000111",
			role: "supplier", contactName: "王经理 (订舱处)", phone: "021-65966666", isCust: false,
			accCNY: "1001234509006677", accUSD: "1001234509008899",
		},
		{
			code: "SUPP-MSC-02", name: "地中海航运代理（上海）有限公司", uscc: "913100007178000222",
			role: "supplier", contactName: "张专员 (客服部)", phone: "021-38558888", isCust: false,
			accCNY: "3100158888880001", accUSD: "3100158888880002",
		},
		{
			code: "SUPP-HTBG-03", name: "上海海通报关服务有限公司", uscc: "913101157456000333",
			role: "supplier", contactName: "朱师傅 (洋山驻点)", phone: "13500112233", isCust: false,
			accCNY: "1219088899990001", accUSD: "",
		},
		{
			code: "SUPP-YJTC-04", name: "上海远集集装箱汽车运输有限公司", uscc: "913101136622000444",
			role: "supplier", contactName: "赵调度 (车队)", phone: "13912348899", isCust: false,
			accCNY: "3100778899001122", accUSD: "",
		},
		{
			code: "SUPP-SHCC-05", name: "上海申海集装箱仓储服务有限公司", uscc: "913101151234000555",
			role: "supplier", contactName: "钱主管 (仓库)", phone: "13800223344", isCust: false,
			accCNY: "3100990011223344", accUSD: "",
		},
	}

	for _, s := range seeds {
		p, _ := tx.Partner.Query().Where(partnerent.OrganizationIDEQ(co.ID), partnerent.CodeEQ(s.code)).First(ctx)
		if p == nil {
			created, err := tx.Partner.Create().
				SetOrganizationID(co.ID).
				SetCode(s.code).
				SetLegalName(s.name).
				SetNormalizedName(s.name).
				SetUnifiedSocialCreditCode(s.uscc).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建往来单位 %s: %w", s.code, err)
			}
			p = created
		}
		sc.partners[s.code] = p

		// 角色
		roleType := partnerroleent.RoleType(s.role)
		pr, _ := tx.PartnerRole.Query().Where(partnerroleent.PartnerIDEQ(p.ID), partnerroleent.RoleTypeEQ(roleType)).First(ctx)
		if pr == nil {
			created, err := tx.PartnerRole.Create().
				SetPartnerID(p.ID).
				SetRoleType(roleType).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建往来单位角色 %s/%s: %w", s.code, s.role, err)
			}
			pr = created
		}

		// 只为客户角色补齐收款约定，已有管理员设置保持原样。
		if s.isCust {
			srExists, err := tx.PartnerSettlementRule.Query().Where(partnersettlementruleent.PartnerRoleIDEQ(pr.ID)).Exist(ctx)
			if err != nil {
				return fmt.Errorf("查询客户收款约定 %s: %w", s.code, err)
			}
			if !srExists {
				if _, err := tx.PartnerSettlementRule.Create().
					SetPartnerRoleID(pr.ID).
					SetCreditLimitMinor(50000000).
					SetNillableCreditCurrency(co.BaseCurrency).
					SetPaymentTermsDays(30).
					Save(ctx); err != nil {
					return fmt.Errorf("创建客户收款约定 %s: %w", s.code, err)
				}
			}
		}

		// 银行结算账户
		usage := partneraccountent.UsageRECEIVABLE
		if !s.isCust {
			usage = partneraccountent.UsagePAYABLE
		}
		if s.accCNY != "" {
			accExists, _ := tx.PartnerAccount.Query().Where(partneraccountent.PartnerIDEQ(p.ID), partneraccountent.AccountNoEQ(s.accCNY)).Exist(ctx)
			if !accExists {
				_, _ = tx.PartnerAccount.Create().
					SetPartnerID(p.ID).
					SetName(s.name + " (CNY基本户)").
					SetAccountHolder(s.name).
					SetCurrency("CNY").
					SetBankName("中国工商银行上海自贸试验区分行").
					SetAccountNo(s.accCNY).
					SetUsage(usage).
					SetIsDefaultReceivable(s.isCust).
					SetIsDefaultPayable(!s.isCust).
					SetEnabled(true).
					Save(ctx)
			}
		}
		if s.accUSD != "" {
			accExists, _ := tx.PartnerAccount.Query().Where(partneraccountent.PartnerIDEQ(p.ID), partneraccountent.AccountNoEQ(s.accUSD)).Exist(ctx)
			if !accExists {
				_, _ = tx.PartnerAccount.Create().
					SetPartnerID(p.ID).
					SetName(s.name + " (USD外汇户)").
					SetAccountHolder(s.name).
					SetCurrency("USD").
					SetBankName("交通银行上海分行外汇业务部").
					SetAccountNo(s.accUSD).
					SetUsage(usage).
					SetIsDefaultReceivable(s.isCust).
					SetIsDefaultPayable(!s.isCust).
					SetEnabled(true).
					Save(ctx)
			}
		}

		// 联系人
		cExists, _ := tx.PartnerContact.Query().Where(partnercontactent.PartnerIDEQ(p.ID), partnercontactent.NameEQ(s.contactName)).Exist(ctx)
		if !cExists {
			_, _ = tx.PartnerContact.Create().
				SetPartnerID(p.ID).
				SetName(s.contactName).
				SetPhone(s.phone).
				SetIsPrimary(true).
				Save(ctx)
		}

		// 提成相关责任人指派（销售/操作/客服），按岗位幂等补挂
		for _, assignment := range []struct {
			rep  string
			role partnerassignmentent.Role
		}{
			{s.salesRep, partnerassignmentent.RoleSALES},
			{s.opRep, partnerassignmentent.RoleOPERATOR},
			{s.csRep, partnerassignmentent.RoleCUSTOMER_SERVICE},
		} {
			if assignment.rep == "" || sc.users[assignment.rep] == nil {
				continue
			}
			u := sc.users[assignment.rep]
			aExists, _ := tx.PartnerAssignment.Query().Where(partnerassignmentent.PartnerIDEQ(p.ID), partnerassignmentent.RoleEQ(assignment.role)).Exist(ctx)
			if !aExists {
				_, _ = tx.PartnerAssignment.Create().
					SetPartnerID(p.ID).
					SetUserID(u.ID).
					SetOrganizationID(co.ID).
					SetRole(assignment.role).
					Save(ctx)
			}
		}
	}
	return nil
}

// 5. 业务订单与费用明细
