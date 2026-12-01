package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	ordercargoitement "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercargoitem"
	seadocumentmodechangeeventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seadocumentmodechangeevent"
	seadocumentvoideventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seadocumentvoidevent"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seahousebillversionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebillversion"
	seamasterbillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seaorderreassignmenteventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaorderreassignmentevent"
	seaorderspliteventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitevent"
	seaordersplitresultent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitresult"
	seasharedcontainerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seasharedcontainer"
	seatransportexecutionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecution"
	"time"
)

func seedNewSeaHouseBillVersions(ctx context.Context, sc *seedContext) error {
	ids := make([]uuid.UUID, 0, len(sc.newOrderIDs))
	for id := range sc.newOrderIDs {
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return nil
	}
	houses, err := sc.tx.SeaHouseBill.Query().Where(
		seahousebillent.OrderIDIn(ids...),
		seahousebillent.StatusNEQ(seahousebillent.StatusVOIDED),
	).Order(seahousebillent.ByID()).All(ctx)
	if err != nil {
		return err
	}
	for _, house := range houses {
		if _, err := data.SaveSeaHouseBillDraftVersion(ctx, sc.tx, house, sc.adminUser.ID); err != nil {
			return err
		}
	}
	return nil
}

func seedSeaDocumentOperations(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company
	if sc.adminUser == nil {
		return fmt.Errorf("缺少管理员用户，无法注入单证操作数据")
	}

	// —— 拆票：SE26090015(原票剩余) → SE26090016(拆出结果票) ——
	ord15 := sc.orders["SE26090015"]
	ord16 := sc.orders["SE26090016"]
	if ord15 == nil || ord16 == nil {
		return fmt.Errorf("缺少拆票订单 SE26090015/SE26090016")
	}
	link15, err := tx.SeaMasterBillOrderLink.Query().Where(
		seamasterbillorderlinkent.OrderIDEQ(ord15.ID),
		seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
	).First(ctx)
	if err != nil {
		return fmt.Errorf("查询 SE26090015 ACTIVE 主单关系: %w", err)
	}
	link16, err := tx.SeaMasterBillOrderLink.Query().Where(
		seamasterbillorderlinkent.OrderIDEQ(ord16.ID),
		seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
	).First(ctx)
	if err != nil {
		return fmt.Errorf("查询 SE26090016 ACTIVE 主单关系: %w", err)
	}

	splitIdem := "DEV-SPLIT-SE26090015"
	splitEvent, _ := tx.SeaOrderSplitEvent.Query().Where(
		seaorderspliteventent.OrganizationIDEQ(co.ID),
		seaorderspliteventent.IdempotencyKeyEQ(splitIdem),
	).First(ctx)
	if splitEvent == nil {
		splitEvent, err = tx.SeaOrderSplitEvent.Create().
			SetOrganizationID(co.ID).
			SetSourceOrderID(ord15.ID).
			SetSourceOrderNo(ord15.OrderNo).
			SetIdempotencyKey(splitIdem).
			SetRequestFingerprint("DEV-SPLIT-FP-SE26090015").
			SetNote("花园家具拼箱货分批出运，拆出 20 件至新操作票").
			SetSourceOrderVersion(ord15.Version).
			SetSourceLinkID(link15.ID).
			SetSourceLinkVersion(link15.Version).
			SetSourceAllocationVersion(1).
			SetBeforeSnapshot(json.RawMessage(`{"packages":50,"gross_weight_kg":650.0,"volume_cbm":5.8}`)).
			SetConservationSnapshot(json.RawMessage(`{"SE26090015":{"packages":30,"gross_weight_kg":390.0,"volume_cbm":3.48},"SE26090016":{"packages":20,"gross_weight_kg":260.0,"volume_cbm":2.32},"balanced":true}`)).
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建拆票事件: %w", err)
		}

		results := []struct {
			ord       *ent.Order
			role      seaordersplitresultent.ResultRole
			seq       int
			clientKey string
			initial   uuid.UUID
			final     uuid.UUID
			snapshot  string
		}{
			{ord15, seaordersplitresultent.ResultRoleORIGINAL, 0, "original", link15.MasterBillID, link15.MasterBillID, `{"order_no":"SE26090015","result_role":"ORIGINAL","packages":30,"gross_weight_kg":390.0,"volume_cbm":3.48}`},
			{ord16, seaordersplitresultent.ResultRoleCREATED, 1, "created-1", link15.MasterBillID, link16.MasterBillID, `{"order_no":"SE26090016","result_role":"CREATED","packages":20,"gross_weight_kg":260.0,"volume_cbm":2.32,"master_bill_changed":true}`},
		}
		for _, r := range results {
			if _, err := tx.SeaOrderSplitResult.Create().
				SetSplitEventID(splitEvent.ID).
				SetOrganizationID(co.ID).
				SetOrderID(r.ord.ID).
				SetOrderNo(r.ord.OrderNo).
				SetResultRole(r.role).
				SetSequence(r.seq).
				SetClientResultKey(r.clientKey).
				SetInitialMasterBillID(r.initial).
				SetFinalMasterBillID(r.final).
				SetResultSnapshot(json.RawMessage(r.snapshot)).
				Save(ctx); err != nil {
				return fmt.Errorf("创建拆票结果 %s: %w", r.ord.OrderNo, err)
			}
		}
	}

	// —— 整体改配：SE26090016 由 MSC VELA 航次改配至 MAERSK KOTKA 航次 ——
	reassignIdem := "DEV-REASSIGN-SE26090016"
	reassignExists, _ := tx.SeaOrderReassignmentEvent.Query().Where(
		seaorderreassignmenteventent.OrganizationIDEQ(co.ID),
		seaorderreassignmenteventent.IdempotencyKeyEQ(reassignIdem),
	).Exist(ctx)
	if !reassignExists {
		endedLink, err := tx.SeaMasterBillOrderLink.Create().
			SetOrganizationID(co.ID).
			SetMasterBillID(link15.MasterBillID).
			SetTransportExecutionID(link15.TransportExecutionID).
			SetOrderID(ord16.ID).
			SetStatus(seamasterbillorderlinkent.StatusENDED).
			SetDocumentStructure(seamasterbillorderlinkent.DocumentStructureHOUSE).
			SetStartedAt(time.Now().Add(-48 * time.Hour)).
			SetEndedAt(time.Now()).
			SetEndedReason("整票改配：原航次舱位甩柜").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建改配前 ENDED 主单关系: %w", err)
		}

		responsible := sc.partners["SUPP-MSC-02"]
		if _, err := tx.SeaOrderReassignmentEvent.Create().
			SetOrganizationID(co.ID).
			SetOrderID(ord16.ID).
			SetOrderNo(ord16.OrderNo).
			SetSplitEventID(splitEvent.ID).
			SetIdempotencyKey(reassignIdem).
			SetRequestFingerprint("DEV-REASSIGN-FP-SE26090016").
			SetPreviousMasterBillID(link15.MasterBillID).
			SetTargetMasterBillID(link16.MasterBillID).
			SetPreviousTransportExecutionID(link15.TransportExecutionID).
			SetTargetTransportExecutionID(link16.TransportExecutionID).
			SetPreviousLinkID(endedLink.ID).
			SetTargetLinkID(link16.ID).
			SetPreviousLinkVersion(1).
			SetTargetLinkVersion(link16.Version).
			SetReason("原航次舱位不足被承运人甩柜，整票改配至马士基航次").
			SetResponsibilityType(seaorderreassignmenteventent.ResponsibilityTypeCARRIER).
			SetResponsiblePartnerID(responsible.ID).
			SetResponsiblePartnerName(responsible.LegalName).
			SetBeforeSnapshot(json.RawMessage(`{"master_bill_no":"MSCU77889900","vessel":"MSC VELA","voyage":"2650E"}`)).
			SetAfterSnapshot(json.RawMessage(`{"master_bill_no":"MAEU31112233","vessel":"MAERSK KOTKA","voyage":"2610W"}`)).
			SetCreatedBy(sc.adminUser.ID).
			SetConfirmedByParty("地中海航运代理（上海）有限公司").
			SetConfirmedAt(time.Now()).
			SetConfirmationNote("船司订舱处邮件确认甩柜并同意改配至 MAERSK KOTKA 2610W").
			Save(ctx); err != nil {
			return fmt.Errorf("创建改配事件: %w", err)
		}
	}

	// —— 共享箱：MSC OSCAR 航次上 MSCU9900112 由 SE26090008/09 两票拼用 ——
	execOscar, err := tx.SeaTransportExecution.Query().Where(
		seatransportexecutionent.OrganizationIDEQ(co.ID),
		seatransportexecutionent.VesselNameEQ("MSC OSCAR"),
		seatransportexecutionent.VoyageNoEQ("2640E"),
	).First(ctx)
	if err != nil {
		return fmt.Errorf("查询 MSC OSCAR 航次: %w", err)
	}
	sharedExists, _ := tx.SeaSharedContainer.Query().Where(
		seasharedcontainerent.OrganizationIDEQ(co.ID),
		seasharedcontainerent.ContainerNoEQ("MSCU9900112"),
	).Exist(ctx)
	if !sharedExists {
		createdShared, err := tx.SeaSharedContainer.Create().
			SetOrganizationID(co.ID).
			SetTransportExecutionID(execOscar.ID).
			SetContainerNo("MSCU9900112").
			SetContainerSpecID(sc.containerSpecs["40HQ"].ID).
			SetSealNo("MSC881122").
			SetPackageCount(550).
			SetGrossWeightKg("5500.000").
			SetVolumeCbm("50.500000").
			SetStatus(seasharedcontainerent.StatusCONFIRMED).
			SetConfirmedAt(time.Now()).
			SetConfirmedBy(sc.adminUser.ID).
			SetNote("一主多分单拼舱共享箱，由两票分单按件重体分配").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建共享箱: %w", err)
		}
		sharedOrders := []struct {
			orderNo string
			pkgs    int
			weight  string
			volume  string
		}{
			{"SE26090008", 200, "2400.000", "22.500000"},
			{"SE26090009", 350, "3100.000", "28.000000"},
		}
		for _, so := range sharedOrders {
			ord := sc.orders[so.orderNo]
			hbl, _ := tx.SeaHouseBill.Query().Where(
				seahousebillent.OrderIDEQ(ord.ID),
				seahousebillent.StatusEQ(seahousebillent.StatusCONFIRMED),
			).First(ctx)
			cargo, _ := tx.OrderCargoItem.Query().Where(ordercargoitement.OrderIDEQ(ord.ID)).First(ctx)
			if _, err := tx.SeaSharedContainerAllocation.Create().
				SetOrganizationID(co.ID).
				SetSharedContainerID(createdShared.ID).
				SetOrderID(ord.ID).
				SetHouseBillID(hbl.ID).
				SetCargoItemID(cargo.ID).
				SetPackageCount(so.pkgs).
				SetGrossWeightKg(so.weight).
				SetVolumeCbm(so.volume).
				Save(ctx); err != nil {
				return fmt.Errorf("创建共享箱分配 %s: %w", so.orderNo, err)
			}
		}
	}

	// —— HBL 改单与作废：SE26090017 旧分单改收货人后作废，重出 RC-HBL26090017R ——
	ord17 := sc.orders["SE26090017"]
	if ord17 == nil {
		return fmt.Errorf("缺少订单 SE26090017")
	}
	mbl17, err := tx.SeaMasterBill.Query().Where(
		seamasterbillent.OrganizationIDEQ(co.ID),
		seamasterbillent.MasterNoEQ("ONEY55667788"),
	).First(ctx)
	if err != nil {
		return fmt.Errorf("查询主单 ONEY55667788: %w", err)
	}
	voidIdem := "DEV-VOID-SE26090017-HBL"
	voidExists, _ := tx.SeaDocumentVoidEvent.Query().Where(
		seadocumentvoideventent.OrganizationIDEQ(co.ID),
		seadocumentvoideventent.IdempotencyKeyEQ(voidIdem),
	).Exist(ctx)
	if !voidExists {
		oldHbl, err := tx.SeaHouseBill.Create().
			SetOrganizationID(co.ID).
			SetOrderID(ord17.ID).
			SetMasterBillID(mbl17.ID).
			SetHouseNo("RC-HBL26090017").
			SetNormalizedHouseNo("RC-HBL26090017").
			SetIssuerSource(seahousebillent.IssuerSourceSELF_ORGANIZATION).
			SetIssuerOrganizationID(co.ID).
			SetStatus(seahousebillent.StatusVOIDED).
			SetShipperText("TransGlobal Trading (HK) Co., Limited\nUNIT 8, 12/F, KWAI CHUNG, HONG KONG").
			SetConsigneeText("TO ORDER OF SHIPPER").
			SetNotifyPartyText("PACIFIC FRAME & MIRROR INC.\n4500 E PICO BLVD, LOS ANGELES, CA").
			SetPackageCount(intOr(ord17.TotalPackages, 0)).
			SetGrossWeightKg(floatOr(ord17.TotalGrossWeightKg, 0)).
			SetVolumeCbm(floatOr(ord17.TotalVolumeCbm, 0)).
			SetGoodsDescriptionText(ord17.GoodsDescription).
			SetFreightTerms("FREIGHT COLLECT").
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建作废演示分单: %w", err)
		}

		// v1 制单确认 → v2 修改收货人 → v3 作废（当前版本）
		v1, err := tx.SeaHouseBillVersion.Create().
			SetOrganizationID(co.ID).
			SetHouseBillID(oldHbl.ID).
			SetOrderID(ord17.ID).
			SetMasterBillID(mbl17.ID).
			SetVersionNo(1).
			SetSourceEntityVersion(oldHbl.Version).
			SetHouseNo(oldHbl.HouseNo).
			SetNormalizedHouseNo(oldHbl.NormalizedHouseNo).
			SetIssuerSource(seahousebillversionent.IssuerSourceSELF_ORGANIZATION).
			SetIssuerOrganizationID(co.ID).
			SetStatus(seahousebillversionent.StatusCONFIRMED).
			SetContentHash("devseed-hbl-RC-HBL26090017-v1").
			SetSource(seahousebillversionent.SourceAMENDMENT).
			SetReason("首次制单确认").
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建分单版本 v1: %w", err)
		}
		v2, err := tx.SeaHouseBillVersion.Create().
			SetOrganizationID(co.ID).
			SetHouseBillID(oldHbl.ID).
			SetOrderID(ord17.ID).
			SetMasterBillID(mbl17.ID).
			SetVersionNo(2).
			SetSourceEntityVersion(oldHbl.Version).
			SetHouseNo(oldHbl.HouseNo).
			SetNormalizedHouseNo(oldHbl.NormalizedHouseNo).
			SetIssuerSource(seahousebillversionent.IssuerSourceSELF_ORGANIZATION).
			SetIssuerOrganizationID(co.ID).
			SetStatus(seahousebillversionent.StatusCONFIRMED).
			SetContentHash("devseed-hbl-RC-HBL26090017-v2").
			SetSource(seahousebillversionent.SourceAMENDMENT).
			SetReason("按客户指示修改收货人抬头").
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建分单版本 v2: %w", err)
		}
		v3, err := tx.SeaHouseBillVersion.Create().
			SetOrganizationID(co.ID).
			SetHouseBillID(oldHbl.ID).
			SetOrderID(ord17.ID).
			SetMasterBillID(mbl17.ID).
			SetVersionNo(3).
			SetSourceEntityVersion(oldHbl.Version).
			SetHouseNo(oldHbl.HouseNo).
			SetNormalizedHouseNo(oldHbl.NormalizedHouseNo).
			SetIssuerSource(seahousebillversionent.IssuerSourceSELF_ORGANIZATION).
			SetIssuerOrganizationID(co.ID).
			SetStatus(seahousebillversionent.StatusVOIDED).
			SetContentHash("devseed-hbl-RC-HBL26090017-v3").
			SetSource(seahousebillversionent.SourceVOID).
			SetReason("客户改由记名直放，作废旧分单重出").
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建分单版本 v3: %w", err)
		}
		if _, err := oldHbl.Update().SetCurrentVersionID(v3.ID).Save(ctx); err != nil {
			return fmt.Errorf("推进作废演示分单当前版本: %w", err)
		}

		if _, err := tx.SeaDocumentVoidEvent.Create().
			SetOrganizationID(co.ID).
			SetOrderID(ord17.ID).
			SetDocumentType(seadocumentvoideventent.DocumentTypeHOUSE).
			SetHouseBillID(oldHbl.ID).
			SetHouseBillVersionID(v3.ID).
			SetPreviousHouseBillVersionID(v2.ID).
			SetPreviousStatus("CONFIRMED").
			SetVoidedStatus("VOIDED").
			SetReason("客户改由记名直放，旧分单作废并重出 RC-HBL26090017R").
			SetImpactSummary("作废分单不影响主单与已录费用，重出分单沿用原箱货数据").
			SetCreatedBy(sc.adminUser.ID).
			SetIdempotencyKey(voidIdem).
			SetRequestFingerprint("DEV-VOID-FP-SE26090017-HBL").
			SetConfirmedByParty("TransGlobal Trading (HK) Co., Limited").
			SetConfirmedAt(time.Now()).
			SetConfirmationNote("客户邮件确认作废并授权按新抬头重出").
			Save(ctx); err != nil {
			return fmt.Errorf("创建分单作废事件: %w", err)
		}
		_ = v1
	}

	// —— 单证模式切换：SE26090018 直单转主分单（DIRECT → HOUSE） ——
	ord18 := sc.orders["SE26090018"]
	if ord18 == nil {
		return fmt.Errorf("缺少订单 SE26090018")
	}
	modeIdem := "DEV-MODE-SE26090018"
	modeExists, _ := tx.SeaDocumentModeChangeEvent.Query().Where(
		seadocumentmodechangeeventent.OrganizationIDEQ(co.ID),
		seadocumentmodechangeeventent.IdempotencyKeyEQ(modeIdem),
	).Exist(ctx)
	if !modeExists {
		hbl18, err := tx.SeaHouseBill.Query().Where(
			seahousebillent.OrderIDEQ(ord18.ID),
			seahousebillent.HouseNoEQ("RC-HBL26090018"),
		).First(ctx)
		if err != nil {
			return fmt.Errorf("查询分单 RC-HBL26090018: %w", err)
		}
		v18, err := tx.SeaHouseBillVersion.Create().
			SetOrganizationID(co.ID).
			SetHouseBillID(hbl18.ID).
			SetOrderID(ord18.ID).
			SetMasterBillID(hbl18.MasterBillID).
			SetVersionNo(1).
			SetSourceEntityVersion(hbl18.Version).
			SetHouseNo(hbl18.HouseNo).
			SetNormalizedHouseNo(hbl18.NormalizedHouseNo).
			SetIssuerSource(seahousebillversionent.IssuerSourceSELF_ORGANIZATION).
			SetIssuerOrganizationID(co.ID).
			SetStatus(seahousebillversionent.StatusCONFIRMED).
			SetContentHash("devseed-hbl-RC-HBL26090018-v1").
			SetSource(seahousebillversionent.SourceMODE_CHANGE).
			SetReason("直单转主分单，客户要求签发自有分单").
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建模式切换分单版本: %w", err)
		}
		if _, err := hbl18.Update().SetCurrentVersionID(v18.ID).Save(ctx); err != nil {
			return fmt.Errorf("推进模式切换分单当前版本: %w", err)
		}

		if _, err := tx.SeaDocumentModeChangeEvent.Create().
			SetOrganizationID(co.ID).
			SetOrderID(ord18.ID).
			SetPreviousMode(seadocumentmodechangeeventent.PreviousModeDIRECT).
			SetTargetMode(seadocumentmodechangeeventent.TargetModeHOUSE).
			SetTargetHouseBillID(hbl18.ID).
			SetTargetHouseBillVersionID(v18.ID).
			SetReason("客户要求以我司分单抬头清关，直单转主分单结构").
			SetImpactSummary("主单收货人改为我司目的港代理，箱货数据不变").
			SetConfirmedByParty("上海宏远国际贸易进出口有限公司").
			SetConfirmedAt(time.Now()).
			SetConfirmationNote("客户书面委托确认切换单证结构").
			SetCreatedBy(sc.adminUser.ID).
			SetIdempotencyKey(modeIdem).
			SetRequestFingerprint("DEV-MODE-FP-SE26090018").
			Save(ctx); err != nil {
			return fmt.Errorf("创建单证模式切换事件: %w", err)
		}
	}

	// —— HBL 改单版本历史：SE26090008 分单修改通知人 ——
	ord08 := sc.orders["SE26090008"]
	if ord08 == nil {
		return fmt.Errorf("缺少订单 SE26090008")
	}
	hbl08, err := tx.SeaHouseBill.Query().Where(
		seahousebillent.OrderIDEQ(ord08.ID),
		seahousebillent.HouseNoEQ("RC-HBL26090008"),
	).First(ctx)
	if err != nil {
		return fmt.Errorf("查询分单 RC-HBL26090008: %w", err)
	}
	if hbl08.CurrentVersionID == nil {
		v08, err := tx.SeaHouseBillVersion.Create().
			SetOrganizationID(co.ID).
			SetHouseBillID(hbl08.ID).
			SetOrderID(ord08.ID).
			SetMasterBillID(hbl08.MasterBillID).
			SetVersionNo(1).
			SetSourceEntityVersion(hbl08.Version).
			SetHouseNo(hbl08.HouseNo).
			SetNormalizedHouseNo(hbl08.NormalizedHouseNo).
			SetIssuerSource(seahousebillversionent.IssuerSourceSELF_ORGANIZATION).
			SetIssuerOrganizationID(co.ID).
			SetStatus(seahousebillversionent.StatusCONFIRMED).
			SetContentHash("devseed-hbl-RC-HBL26090008-v1").
			SetSource(seahousebillversionent.SourceAMENDMENT).
			SetReason("按目的港代理要求补充通知人税号").
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建分单改单版本: %w", err)
		}
		if _, err := hbl08.Update().SetCurrentVersionID(v08.ID).Save(ctx); err != nil {
			return fmt.Errorf("推进分单当前版本: %w", err)
		}
	}
	return nil
}

// 11. 订单运营数据：异常标记、放单 POD 与附件登记
