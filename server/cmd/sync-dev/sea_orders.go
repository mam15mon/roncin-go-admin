package main

import (
	"context"
	"fmt"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	ordercargoitement "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercargoitem"
	ordercontainerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainer"
	orderfeeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seamasterbillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seatransportexecutionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecution"
	"time"
)

func seedOrdersAndFees(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company
	// 与日期选择器提交口径一致：北京时间 9 月 25 日、10 月 10 日零点，转换为 UTC 存储。
	// 订单与运输执行共用同一时刻，避免按 UTC 日期匹配主单船期时产生跨日冲突。
	etd := time.Date(2026, time.September, 24, 16, 0, 0, 0, time.UTC)
	eta := time.Date(2026, time.October, 9, 16, 0, 0, 0, time.UTC)

	type orderSeedDef struct {
		orderNo       string
		custCode      string
		refNo         string
		lineScac      string
		vessel        string
		voyage        string
		mblNo         string
		pol, pod      string
		flowStatus    orderent.FlowStatus
		term          orderent.TradeTerm
		payTerm       orderent.PaymentTerm
		shipType      orderent.ShipmentType
		desc          string
		pkgs          int
		weight        float64
		volume        float64
		isLocked      bool
		salesRep      string
		opRep         string
		docRep        string
		container     string
		sealNo        string
		containerSpec string
		// 终止与结案事实；terminationType 非空表示注入一票已终止订单，
		// closureReason 非空表示注入一票已人工结案订单。
		terminationType   orderent.TerminationType
		terminationReason string
		closureReason     string
		docStructure      seamasterbillorderlinkent.DocumentStructure
		hblNo             string
		hblShipper        string
		hblConsignee      string
		hblNotify         string
		fees              []feeItemDef
	}

	orders := []orderSeedDef{
		{
			orderNo: "SE26090001", custCode: "CUST-HY-001", refNo: "PO-HY-260901",
			lineScac: "COSU", vessel: "COSCO PRIDE", voyage: "042W", mblNo: "COSU89123450",
			pol: "CNSHA", pod: "USLAX", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "智能小家电与电炸锅 (40HQ整箱)", pkgs: 500, weight: 6800.0, volume: 58.5, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "COSU8912345", sealNo: "COS887612",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费", party: "CUST-HY-001", unit: "CONT", qty: "1.0000", price: "2200.0000", total: "2200.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "15950.00000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "THC", name: "码头操作费", party: "CUST-HY-001", unit: "CONT", qty: "1.0000", price: "1150.0000", total: "1150.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "1150.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "文件费", party: "CUST-HY-001", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "CUSTOMS", name: "代理报关费", party: "CUST-HY-001", unit: "BL", qty: "1.0000", price: "350.0000", total: "350.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "350.00000000", taxRate: "6.00"},
				{dir: "PAYABLE", code: "OF", name: "海运费(付中远)", party: "SUPP-COSCO-01", unit: "CONT", qty: "1.0000", price: "1950.0000", total: "1950.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "14137.50000000", taxRate: "0.00"},
				{dir: "PAYABLE", code: "THC", name: "码头操作费(付中远)", party: "SUPP-COSCO-01", unit: "CONT", qty: "1.0000", price: "950.0000", total: "950.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "950.00000000", taxRate: "6.00"},
				{dir: "PAYABLE", code: "CUSTOMS", name: "代理报关费(付海通)", party: "SUPP-HTBG-03", unit: "BL", qty: "1.0000", price: "200.0000", total: "200.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "200.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090002", custCode: "CUST-ML-003", refNo: "PO-ML-260902",
			lineScac: "MSCU", vessel: "MSC ISABELLA", voyage: "2635W", mblNo: "MSCU67812300",
			pol: "CNNBO", pod: "DEHAM", flowStatus: orderent.FlowStatusDOCUMENT_RELEASED,
			term: orderent.TradeTermFOB, payTerm: orderent.PaymentTermCOLLECT, shipType: orderent.ShipmentTypeFCL,
			desc: "户外竹木花园家具 (2*40HQ整箱)", pkgs: 920, weight: 15200.0, volume: 130.0, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "MSCU6781230", sealNo: "MSC998811",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "THC", name: "码头操作费", party: "CUST-ML-003", unit: "CONT", qty: "1.0000", price: "1150.0000", total: "1150.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "1150.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "文件费", party: "CUST-ML-003", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "TRUCK", name: "集装箱拖车费", party: "CUST-ML-003", unit: "CONT", qty: "1.0000", price: "1150.0000", total: "1150.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "1150.00000000", taxRate: "9.00"},
			},
		},
		{
			orderNo: "SE26090003", custCode: "CUST-JS-002", refNo: "PO-JS-260903",
			lineScac: "MSCU", vessel: "MSC MARINA", voyage: "018E", mblNo: "MSCU11223344",
			pol: "CNSZX", pod: "USLGB", flowStatus: orderent.FlowStatusDRAFT,
			term: orderent.TradeTermFOB, payTerm: orderent.PaymentTermCOLLECT, shipType: orderent.ShipmentTypeFCL,
			desc: "跨境电商 3C 数码电子及配件", pkgs: 300, weight: 3200.0, volume: 25.0, isLocked: false,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			container: "MSCU3344556", sealNo: "MSC778899",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees:         []feeItemDef{},
		},
		{
			orderNo: "SE26090004", custCode: "CUST-HT-004", refNo: "PO-HT-260904",
			lineScac: "MAEU", vessel: "MAERSK MC-KINNEY", voyage: "2609W", mblNo: "MAEU99887766",
			pol: "CNNBO", pod: "NLRTM", flowStatus: orderent.FlowStatusDOCUMENT_RELEASED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "汽车高压精密铝铸件 (重箱)", pkgs: 600, weight: 18500.0, volume: 45.0, isLocked: true,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			container: "MAEU5566778", sealNo: "MAE112233",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费", party: "CUST-HT-004", unit: "CONT", qty: "1.0000", price: "2400.0000", total: "2400.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "17400.00000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "THC", name: "码头操作费", party: "CUST-HT-004", unit: "CONT", qty: "1.0000", price: "1150.0000", total: "1150.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "1150.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090005", custCode: "CUST-HY-001", refNo: "PO-HY-260905",
			lineScac: "ONEY", vessel: "ONE INTEGRITY", voyage: "005S", mblNo: "ONEY12345678",
			pol: "CNSHA", pod: "SGSIN", flowStatus: orderent.FlowStatusSPACE_ALLOCATED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeLCL,
			desc: "展会样品展示架及印刷宣传物料 (拼箱分单)", pkgs: 50, weight: 650.0, volume: 5.8, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "", sealNo: "",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090005",
			hblShipper:   "上海宏远国际贸易进出口有限公司\nSHANGHAI HONGYUAN TRADING CO., LTD.",
			hblConsignee: "SINGAPORE EXHIBITION LOGISTICS PTE LTD\n10 ANSON ROAD #26-04, SINGAPORE",
			hblNotify:    "SAME AS CONSIGNEE",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运拼箱运费", party: "CUST-HY-001", unit: "CBM", qty: "5.8000", price: "45.0000", total: "261.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "1892.25000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "分单文件费", party: "CUST-HY-001", unit: "BL", qty: "1.0000", price: "300.0000", total: "300.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "300.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090006", custCode: "CUST-JS-002", refNo: "PO-JS-260906",
			lineScac: "COSU", vessel: "COSCO FAITH", voyage: "099W", mblNo: "COSU66554433",
			pol: "CNSZX", pod: "USLAX", flowStatus: orderent.FlowStatusDOCUMENT_RELEASED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "高保真无线耳机及音响设备 (40HQ整箱)", pkgs: 800, weight: 5600.0, volume: 62.0, isLocked: false,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			container: "COSU1199887", sealNo: "COS665544",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费", party: "CUST-JS-002", unit: "CONT", qty: "1.0000", price: "2100.0000", total: "2100.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "15225.00000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "THC", name: "码头操作费", party: "CUST-JS-002", unit: "CONT", qty: "1.0000", price: "1150.0000", total: "1150.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "1150.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090007", custCode: "CUST-TG-005", refNo: "PO-TG-260907",
			lineScac: "COSU", vessel: "COSCO ASIA", voyage: "088E", mblNo: "COSU77889901",
			pol: "CNNBO", pod: "USLGB", flowStatus: orderent.FlowStatusDOCUMENT_RELEASED,
			term: orderent.TradeTermFOB, payTerm: orderent.PaymentTermCOLLECT, shipType: orderent.ShipmentTypeFCL,
			desc: "精装智能办公桌椅配件 (FOB指定货主分单)", pkgs: 450, weight: 8500.0, volume: 65.0, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "COSU5566778", sealNo: "COS443322",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090007",
			hblShipper:   "浙江美林工艺家具有限公司\nZHEJIANG MEILIN CRAFT FURNITURE CO., LTD.",
			hblConsignee: "TO ORDER OF SHIPPER",
			hblNotify:    "TRANSGLOBAL SUPPLY CHAIN (USA) INC.\n2200 PACIFIC AVE, LONG BEACH, CA 90806",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "DOC", name: "分单文件费", party: "CUST-TG-005", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "THC", name: "码头操作费", party: "CUST-TG-005", unit: "CONT", qty: "1.0000", price: "1150.0000", total: "1150.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "1150.00000000", taxRate: "6.00"},
				{dir: "PAYABLE", code: "THC", name: "码头操作费(付中远)", party: "SUPP-COSCO-01", unit: "CONT", qty: "1.0000", price: "950.0000", total: "950.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "950.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090008", custCode: "CUST-HY-001", refNo: "PO-HY-260908",
			lineScac: "MSCU", vessel: "MSC OSCAR", voyage: "2640E", mblNo: "MSCU55667788",
			pol: "CNSHA", pod: "USLAX", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "智能扫地机器人及配件 (共主单合拼A票)", pkgs: 200, weight: 2400.0, volume: 22.5, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "MSCU9900112", sealNo: "MSC881122",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090008",
			hblShipper:   "上海宏远国际贸易进出口有限公司\nSHANGHAI HONGYUAN TRADING CO., LTD.",
			hblConsignee: "AMERICAN SMART ROBOTICS CORP.\n1230 HARBOR BLVD, LOS ANGELES, CA",
			hblNotify:    "SAME AS CONSIGNEE",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费(A票分摊)", party: "CUST-HY-001", unit: "CONT", qty: "1.0000", price: "1200.0000", total: "1200.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "8700.00000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "分提单制单费", party: "CUST-HY-001", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090009", custCode: "CUST-JS-002", refNo: "PO-JS-260909",
			lineScac: "MSCU", vessel: "MSC OSCAR", voyage: "2640E", mblNo: "MSCU55667788",
			pol: "CNSHA", pod: "USLAX", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "智能穿戴手表及蓝牙音箱 (共主单合拼B票)", pkgs: 350, weight: 3100.0, volume: 28.0, isLocked: false,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			container: "MSCU9900112", sealNo: "MSC881122",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090009",
			hblShipper:   "深圳市极速跨境智能实业有限公司\nSHENZHEN SPEED CROSS-BORDER INDUSTRIAL CO.",
			hblConsignee: "CALIFORNIA DIGITAL ACCESSORIES LLC\n900 WILSHIRE BLVD, LOS ANGELES, CA",
			hblNotify:    "SAME AS CONSIGNEE",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费(B票分摊)", party: "CUST-JS-002", unit: "CONT", qty: "1.0000", price: "1400.0000", total: "1400.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "10150.00000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "分提单制单费", party: "CUST-JS-002", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090010", custCode: "CUST-HT-004", refNo: "PO-HT-260910",
			lineScac: "EGLV", vessel: "EVER GENIUS", voyage: "0712W", mblNo: "EGLV33445566",
			pol: "CNQDG", pod: "USLAX", flowStatus: orderent.FlowStatusTRUCKING_ARRANGED,
			term: orderent.TradeTermCFR, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "轮胎硫化机及成型配件 (20GP整箱)", pkgs: 120, weight: 9800.0, volume: 28.0, isLocked: false,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			container: "EGLV2468013", sealNo: "EGL531122", containerSpec: "20GP",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "TRUCK", name: "集装箱拖车费", party: "CUST-HT-004", unit: "CONT", qty: "1.0000", price: "980.0000", total: "980.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "980.00000000", taxRate: "9.00"},
				{dir: "PAYABLE", code: "TRUCK", name: "集装箱拖车费(付远集车队)", party: "SUPP-YJTC-04", unit: "CONT", qty: "1.0000", price: "820.0000", total: "820.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "820.00000000", taxRate: "9.00"},
			},
		},
		{
			orderNo: "SE26090011", custCode: "CUST-TG-005", refNo: "PO-TG-260911",
			lineScac: "ONEY", vessel: "ONE HARBOUR", voyage: "012E", mblNo: "ONEY88776655",
			pol: "CNNBO", pod: "DEHAM", flowStatus: orderent.FlowStatusDOCUMENT_CUTOFF,
			term: orderent.TradeTermFOB, payTerm: orderent.PaymentTermCOLLECT, shipType: orderent.ShipmentTypeFCL,
			desc: "户外露营帐篷及庭院配件", pkgs: 640, weight: 8800.0, volume: 68.0, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "ONEY4433221", sealNo: "ONE998877",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "DOC", name: "文件费", party: "CUST-TG-005", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "TLX", name: "电放费", party: "CUST-TG-005", unit: "BL", qty: "1.0000", price: "350.0000", total: "350.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "350.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090012", custCode: "CUST-ML-003", refNo: "PO-ML-260912",
			lineScac: "MSCU", vessel: "MSC AMBER", voyage: "2638E", mblNo: "MSCU99886644",
			pol: "CNSZX", pod: "SGSIN", flowStatus: orderent.FlowStatusCUSTOMS_DECLARATION_ARRANGED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "庭院遮阳伞及五金配件", pkgs: 700, weight: 11200.0, volume: 88.0, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "MSCU6677889", sealNo: "MSC334455",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "CUSTOMS", name: "代理报关费", party: "CUST-ML-003", unit: "BL", qty: "1.0000", price: "350.0000", total: "350.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "350.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "VGM", name: "重量验证费", party: "CUST-ML-003", unit: "CONT", qty: "1.0000", price: "60.0000", total: "60.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "60.00000000", taxRate: "6.00"},
				{dir: "PAYABLE", code: "CUSTOMS", name: "代理报关费(付海通)", party: "SUPP-HTBG-03", unit: "BL", qty: "1.0000", price: "200.0000", total: "200.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "200.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090013", custCode: "CUST-JS-002", refNo: "PO-JS-260913",
			lineScac: "COSU", vessel: "COSCO HARMONY", voyage: "051W", mblNo: "",
			pol: "CNSHA", pod: "USLGB", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermFOB, payTerm: orderent.PaymentTermCOLLECT, shipType: orderent.ShipmentTypeFCL,
			desc: "智能家居网关及传感器 (客户临时取消出运)", pkgs: 260, weight: 1900.0, volume: 15.0, isLocked: false,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			container: "COSU7788123", sealNo: "COS901177",
			terminationType:   orderent.TerminationTypeCUSTOMER_CANCEL,
			terminationReason: "客户因目的港收货人变更临时取消出运，已安排退关退载",
			docStructure:      seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees:              []feeItemDef{},
		},
		{
			orderNo: "SE26090014", custCode: "CUST-HY-001", refNo: "PO-HY-260914",
			lineScac: "MSCU", vessel: "MSC MIRJA", voyage: "2642E", mblNo: "MSCU10102020",
			pol: "CNNBO", pod: "NLRTM", flowStatus: orderent.FlowStatusDOCUMENT_RELEASED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "医用防护服及无纺布制品 (已放单结案)", pkgs: 400, weight: 4200.0, volume: 38.0, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "MSCU2233445", sealNo: "MSC667788",
			closureReason: "已放单且费用收付结清，人工结案归档",
			docStructure:  seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费", party: "CUST-HY-001", unit: "CONT", qty: "1.0000", price: "2050.0000", total: "2050.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "14862.50000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "文件费", party: "CUST-HY-001", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
				{dir: "PAYABLE", code: "OF", name: "海运费(付地中海代理)", party: "SUPP-MSC-02", unit: "CONT", qty: "1.0000", price: "1800.0000", total: "1800.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "13050.00000000", taxRate: "0.00"},
			},
		},
		{
			orderNo: "SE26090015", custCode: "CUST-ML-003", refNo: "PO-ML-260915",
			lineScac: "MSCU", vessel: "MSC VELA", voyage: "2650E", mblNo: "MSCU77889900",
			pol: "CNSHA", pod: "SGSIN", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeLCL,
			desc: "松木园艺工具把手 (拆票后剩余部分)", pkgs: 30, weight: 390.0, volume: 3.48, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090015",
			hblShipper:   "浙江美林工艺家具有限公司\nZHEJIANG MEILIN CRAFT FURNITURE CO., LTD.",
			hblConsignee: "GREEN GARDEN TOOLS PTE LTD\n12 JURONG EAST STREET, SINGAPORE",
			hblNotify:    "SAME AS CONSIGNEE",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运拼箱运费", party: "CUST-ML-003", unit: "CBM", qty: "3.4800", price: "45.0000", total: "156.60000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "1135.35000000", taxRate: "0.00"},
			},
		},
		{
			orderNo: "SE26090016", custCode: "CUST-JS-002", refNo: "PO-JS-260916",
			lineScac: "MAEU", vessel: "MAERSK KOTKA", voyage: "2610W", mblNo: "MAEU31112233",
			pol: "CNSHA", pod: "SGSIN", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeLCL,
			desc: "折叠野餐桌及铝合金支架 (拆票拆出部分)", pkgs: 20, weight: 260.0, volume: 2.32, isLocked: false,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090016",
			hblShipper:   "深圳市极速跨境智能实业有限公司\nSHENZHEN SPEED CROSS-BORDER INDUSTRIAL CO.",
			hblConsignee: "SINGAPORE OUTDOOR LIVING PTE LTD\n8 MARINA VIEW, SINGAPORE",
			hblNotify:    "SAME AS CONSIGNEE",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "DOC", name: "分单文件费", party: "CUST-JS-002", unit: "BL", qty: "1.0000", price: "350.0000", total: "350.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "350.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090017", custCode: "CUST-TG-005", refNo: "PO-TG-260917",
			lineScac: "ONEY", vessel: "ONE AKASAKA", voyage: "021E", mblNo: "ONEY55667788",
			pol: "CNNBO", pod: "USLGB", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermFOB, payTerm: orderent.PaymentTermCOLLECT, shipType: orderent.ShipmentTypeFCL,
			desc: "玻璃相框及镜面装饰品 (HBL 作废重出)", pkgs: 380, weight: 4100.0, volume: 54.0, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "ONEY6655441", sealNo: "ONE334455",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090017R",
			hblShipper:   "TransGlobal Trading (HK) Co., Limited\nUNIT 8, 12/F, KWAI CHUNG, HONG KONG",
			hblConsignee: "PACIFIC FRAME & MIRROR INC.\n4500 E PICO BLVD, LOS ANGELES, CA",
			hblNotify:    "SAME AS CONSIGNEE",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "DOC", name: "分单文件费", party: "CUST-TG-005", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090018", custCode: "CUST-HY-001", refNo: "PO-HY-260918",
			lineScac: "EGLV", vessel: "EVER FORTHRIGHT", voyage: "0715E", mblNo: "EGLV90807060",
			pol: "CNQDG", pod: "NLRTM", flowStatus: orderent.FlowStatusBOOKED,
			term: orderent.TradeTermCIF, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "出口办公家具 (直单转主分单结构)", pkgs: 320, weight: 4600.0, volume: 52.0, isLocked: false,
			salesRep: "zhangqiang", opRep: "liming", docRep: "chenhua",
			container: "EGLV1357246", sealNo: "EGL990011",
			docStructure: seamasterbillorderlinkent.DocumentStructureHOUSE,
			hblNo:        "RC-HBL26090018",
			hblShipper:   "上海宏远国际贸易进出口有限公司\nSHANGHAI HONGYUAN TRADING CO., LTD.",
			hblConsignee: "EUROPE OFFICE FURNISHING B.V.\nHAVENWEG 12, ROTTERDAM, NETHERLANDS",
			hblNotify:    "SAME AS CONSIGNEE",
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费", party: "CUST-HY-001", unit: "CONT", qty: "1.0000", price: "2350.0000", total: "2350.00000000", cur: "USD", rate: "7.25000000", baseCur: "CNY", baseAmt: "17037.50000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "分单文件费", party: "CUST-HY-001", unit: "BL", qty: "1.0000", price: "500.0000", total: "500.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "500.00000000", taxRate: "6.00"},
			},
		},
		{
			orderNo: "SE26090019", custCode: "CUST-HT-004", refNo: "PO-HT-260919",
			lineScac: "MSCU", vessel: "MSC AMBITION", voyage: "2655E", mblNo: "MSCU40506070",
			pol: "CNNBO", pod: "DEHAM", flowStatus: orderent.FlowStatusDOCUMENT_RELEASED,
			term: orderent.TradeTermDAP, payTerm: orderent.PaymentTermPREPAID, shipType: orderent.ShipmentTypeFCL,
			desc: "精密医用影像设备备件 (多币种结算)", pkgs: 85, weight: 2900.0, volume: 24.0, isLocked: false,
			salesRep: "wangli", opRep: "liming", docRep: "chenhua",
			container: "MSCU8090506", sealNo: "MSC102030", containerSpec: "40GP",
			docStructure: seamasterbillorderlinkent.DocumentStructureDIRECT,
			fees: []feeItemDef{
				{dir: "RECEIVABLE", code: "OF", name: "海运费(欧元)", party: "CUST-HT-004", unit: "CONT", qty: "1.0000", price: "1650.0000", total: "1650.00000000", cur: "EUR", rate: "7.85000000", baseCur: "CNY", baseAmt: "12952.50000000", taxRate: "0.00"},
				{dir: "RECEIVABLE", code: "DOC", name: "文件费(港币)", party: "CUST-HT-004", unit: "BL", qty: "1.0000", price: "480.0000", total: "480.00000000", cur: "HKD", rate: "0.92500000", baseCur: "CNY", baseAmt: "444.00000000", taxRate: "6.00"},
				{dir: "RECEIVABLE", code: "THC", name: "码头操作费", party: "CUST-HT-004", unit: "CONT", qty: "1.0000", price: "1150.0000", total: "1150.00000000", cur: "CNY", rate: "1.00000000", baseCur: "CNY", baseAmt: "1150.00000000", taxRate: "6.00"},
			},
		},
	}

	for _, o := range orders {
		cust := sc.partners[o.custCode]
		line := sc.shippingLines[o.lineScac]
		pol := sc.ports[o.pol]
		pod := sc.ports[o.pod]

		ord, _ := tx.Order.Query().Where(orderent.OrganizationIDEQ(co.ID), orderent.OrderNoEQ(o.orderNo)).First(ctx)
		if ord == nil {
			idempotencyKey := "DEV-IDEM-" + o.orderNo
			vesselVoyage := o.vessel + " / " + o.voyage
			builder := tx.Order.Create().
				SetOrganizationID(co.ID).
				SetOrderNo(o.orderNo).
				SetIdempotencyKey(idempotencyKey).
				SetCustomerID(cust.ID).
				SetCustomerReferenceNo(o.refNo).
				SetShippingLineID(line.ID).
				SetBusinessType(orderent.BusinessTypeSE).
				SetTradeDirection(orderent.TradeDirectionExport).
				SetTradeTerm(o.term).
				SetPaymentTerm(o.payTerm).
				SetShipmentType(o.shipType).
				SetFlowStatus(o.flowStatus).
				SetGoodsDescription(o.desc).
				SetTotalPackages(o.pkgs).
				SetTotalGrossWeightKg(o.weight).
				SetTotalVolumeCbm(o.volume).
				SetOriginLocationID(pol.ID).
				SetDestinationLocationID(pod.ID).
				SetDischargeLocationID(pod.ID).
				SetVesselVoyage(vesselVoyage).
				SetEtd(etd.Format(time.RFC3339)).
				SetEta(eta.Format(time.RFC3339)).
				SetOrderDate("2026-09-20").
				SetBookingNo("BKG-" + o.orderNo)

			if o.terminationType != "" && sc.adminUser != nil {
				builder.SetTerminationStatus(orderent.TerminationStatusTERMINATED).
					SetTerminationType(o.terminationType).
					SetTerminationReason(o.terminationReason).
					SetTerminatedAt(time.Now().UTC()).
					SetTerminatedBy(sc.adminUser.ID)
			}
			if o.closureReason != "" && sc.adminUser != nil {
				builder.SetClosureStatus(orderent.ClosureStatusCLOSED).
					SetClosureReason(o.closureReason).
					SetClosedAt(time.Now().UTC()).
					SetClosedBy(sc.adminUser.ID)
			}

			created, err := builder.Save(ctx)
			if err != nil {
				return fmt.Errorf("创建订单 %s: %w", o.orderNo, err)
			}
			ord = created
			sc.newOrderIDs[ord.ID] = true
		}
		sc.orders[o.orderNo] = ord

		// 订单协作人员
		assigns := []struct {
			username string
			role     orderpersonnelent.Role
		}{
			{o.salesRep, orderpersonnelent.RoleSALES},
			{o.opRep, orderpersonnelent.RoleOPERATOR},
			{o.docRep, orderpersonnelent.RoleDOCUMENT},
		}
		for _, a := range assigns {
			u := sc.users[a.username]
			if u == nil {
				continue
			}
			pExists, _ := tx.OrderPersonnel.Query().Where(orderpersonnelent.OrderIDEQ(ord.ID), orderpersonnelent.RoleEQ(a.role)).Exist(ctx)
			if !pExists {
				_, _ = tx.OrderPersonnel.Create().
					SetOrderID(ord.ID).
					SetUserID(u.ID).
					SetOrganizationID(co.ID).
					SetRole(a.role).
					Save(ctx)
			}
		}

		// 货物明细
		cargoExists, _ := tx.OrderCargoItem.Query().Where(ordercargoitement.OrderIDEQ(ord.ID)).Exist(ctx)
		if !cargoExists {
			_, _ = tx.OrderCargoItem.Create().
				SetOrganizationID(co.ID).
				SetOrderID(ord.ID).
				SetCargoName(o.desc).
				SetPackageCount(o.pkgs).
				SetGrossWeightKg(o.weight).
				SetVolumeCbm(o.volume).
				Save(ctx)
		}

		// 集装箱
		if o.container != "" {
			cExists, _ := tx.OrderContainer.Query().Where(ordercontainerent.OrderIDEQ(ord.ID), ordercontainerent.ContainerNoEQ(o.container)).Exist(ctx)
			if !cExists {
				spec := sc.containerSpecs["40HQ"]
				if o.containerSpec != "" {
					spec = sc.containerSpecs[o.containerSpec]
				}
				if spec == nil {
					spec = sc.containerSpecs["20GP"]
				}
				_, _ = tx.OrderContainer.Create().
					SetOrganizationID(co.ID).
					SetOrderID(ord.ID).
					SetContainerNo(o.container).
					SetContainerSpecID(spec.ID).
					SetPackageCount(o.pkgs).
					SetSealNo(o.sealNo).
					SetGrossWeightKg(o.weight).
					SetVolumeCbm(o.volume).
					Save(ctx)
			}
		}

		// 海运主单与航程
		if o.mblNo != "" {
			mbl, _ := tx.SeaMasterBill.Query().Where(seamasterbillent.OrganizationIDEQ(co.ID), seamasterbillent.MasterNoEQ(o.mblNo)).First(ctx)
			if mbl == nil {
				createdMbl, err := tx.SeaMasterBill.Create().SetBusinessType("SE").
					SetOrganizationID(co.ID).
					SetShippingLineID(line.ID).
					SetMasterNo(o.mblNo).
					SetNormalizedMasterNo(o.mblNo).
					SetStatus(seamasterbillent.StatusCONFIRMED).
					Save(ctx)
				if err == nil {
					mbl = createdMbl
				}
			}
			if mbl != nil {
				exec, _ := tx.SeaTransportExecution.Query().Where(
					seatransportexecutionent.OrganizationIDEQ(co.ID),
					seatransportexecutionent.ShippingLineIDEQ(line.ID),
					seatransportexecutionent.VesselNameEQ(o.vessel),
					seatransportexecutionent.VoyageNoEQ(o.voyage),
				).First(ctx)
				if exec == nil {
					createdExec, err := tx.SeaTransportExecution.Create().
						SetOrganizationID(co.ID).
						SetShippingLineID(line.ID).
						SetOriginLocationID(pol.ID).
						SetDischargeLocationID(pod.ID).
						SetVesselName(o.vessel).
						SetVoyageNo(o.voyage).
						SetEtd(etd).
						SetEta(eta).
						Save(ctx)
					if err == nil {
						exec = createdExec
					}
				}
				if exec != nil {
					link, _ := tx.SeaMasterBillOrderLink.Query().Where(
						seamasterbillorderlinkent.OrganizationIDEQ(co.ID),
						seamasterbillorderlinkent.OrderIDEQ(ord.ID),
					).First(ctx)
					docStruct := seamasterbillorderlinkent.DocumentStructureDIRECT
					if o.docStructure == seamasterbillorderlinkent.DocumentStructureHOUSE {
						docStruct = seamasterbillorderlinkent.DocumentStructureHOUSE
					}
					if link == nil {
						_, _ = tx.SeaMasterBillOrderLink.Create().
							SetOrganizationID(co.ID).
							SetMasterBillID(mbl.ID).
							SetTransportExecutionID(exec.ID).
							SetOrderID(ord.ID).
							SetStatus(seamasterbillorderlinkent.StatusACTIVE).
							SetDocumentStructure(docStruct).
							Save(ctx)
					} else if link.DocumentStructure != docStruct {
						_ = link.Update().SetDocumentStructure(docStruct).Exec(ctx)
					}

					// 如果是 HOUSE 主分单结构且配置了分提单号，创建 SeaHouseBill
					if docStruct == seamasterbillorderlinkent.DocumentStructureHOUSE && o.hblNo != "" {
						hb, _ := tx.SeaHouseBill.Query().Where(
							seahousebillent.OrganizationIDEQ(co.ID),
							seahousebillent.OrderIDEQ(ord.ID),
						).First(ctx)
						if hb == nil {
							freightTerms := "FREIGHT PREPAID"
							if o.payTerm == orderent.PaymentTermCOLLECT {
								freightTerms = "FREIGHT COLLECT"
							}
							_, _ = tx.SeaHouseBill.Create().
								SetOrganizationID(co.ID).
								SetOrderID(ord.ID).
								SetMasterBillID(mbl.ID).
								SetHouseNo(o.hblNo).
								SetNormalizedHouseNo(o.hblNo).
								SetIssuerSource(seahousebillent.IssuerSourceSELF_ORGANIZATION).
								SetIssuerOrganizationID(co.ID).
								SetStatus(seahousebillent.StatusCONFIRMED).
								SetShipperText(o.hblShipper).
								SetConsigneeText(o.hblConsignee).
								SetNotifyPartyText(o.hblNotify).
								SetPackageCount(o.pkgs).
								SetGrossWeightKg(o.weight).
								SetVolumeCbm(o.volume).
								SetGoodsDescriptionText(o.desc).
								SetFreightTerms(freightTerms).
								Save(ctx)
						}
					}
				}
			}
		}

		// 费用明细
		for _, f := range o.fees {
			feeKey := fmt.Sprintf("DEV-FEE-%s-%s-%s", o.orderNo, f.dir, f.code)
			orderFee, _ := tx.OrderFee.Query().Where(orderfeeent.OrderIDEQ(ord.ID), orderfeeent.IdempotencyKeyEQ(feeKey)).First(ctx)
			if orderFee == nil {
				// 已进入审核流程的既有订单由真实操作维护，重复同步不能补写费用
				// 改变批准快照；新流程演示事实仅为本次新建的种子订单生成。
				if !sc.newOrderIDs[ord.ID] && ord.LockedAt != nil {
					continue
				}
				party := sc.partners[f.party]
				fSetting := sc.feeSettings[f.code]
				bUnit := sc.billingUnits[f.unit]
				dir := orderfeeent.Direction(f.dir)

				created, err := tx.OrderFee.Create().
					SetOrderID(ord.ID).
					SetIdempotencyKey(feeKey).
					SetDirection(dir).
					SetFeeSettingID(fSetting.ID).
					SetFeeCode(f.code).
					SetFeeName(f.name).
					SetSettlementPartyID(party.ID).
					SetBillingUnitID(bUnit.ID).
					SetBillingUnit(bUnit.Name).
					SetTaxRate(f.taxRate).
					SetQuantity(f.qty).
					SetUnitPrice(f.price).
					SetTotalAmount(f.total).
					SetNetAmount(f.total).
					SetTaxAmount("0.00000000").
					SetCurrency(f.cur).
					SetExchangeRate(f.rate).
					SetExchangeRateSource(orderfeeent.ExchangeRateSourceSYSTEM).
					SetExchangeRateDate("2026-09-20").
					SetBaseCurrency(f.baseCur).
					SetBaseCurrencyAmount(f.baseAmt).
					Save(ctx)
				if err != nil {
					return fmt.Errorf("创建费用 %s: %w", feeKey, err)
				}
				orderFee = created
			}
			sc.orderFees[feeKey] = orderFee
		}
		// 人工锁定票：按真实锁定链路创建单证版本快照、订单锁字段与锁定记录
		if o.isLocked && sc.adminUser != nil {
			if _, err := ensureOrderLockedWithRecord(ctx, sc, ord, lockSeedSpec{
				manualLockedBy: sc.adminUser.ID,
			}); err != nil {
				return fmt.Errorf("锁定订单 %s: %w", o.orderNo, err)
			}
		}

	}
	return nil
}

type feeItemDef struct {
	dir, code, name, party, unit, qty, price, total, cur, rate, baseCur, baseAmt, taxRate string
}

// 6. 财务账单、收付款流水与核销
