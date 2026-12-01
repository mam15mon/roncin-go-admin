package main

import (
	"context"
	"fmt"
	masterdataitem "github.com/roncin/roncin-go-admin/server/internal/data/ent/masterdataitem"
	orderabnormalcaseent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderabnormalcase"
	orderattachmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderattachment"
	orderreleasepodent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderreleasepod"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	"time"
)

func seedOrderOperations(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company
	if sc.adminUser == nil {
		return fmt.Errorf("缺少管理员用户，无法注入订单运营数据")
	}
	liming := sc.users["liming"]
	zhaofang := sc.users["zhaofang"]
	chenhua := sc.users["chenhua"]

	// 异常目录（全局主数据）
	abnormalDefs := []struct{ code, name string }{
		{"ABN-CUSTOMER-CANCEL", "客户取消出运"},
		{"ABN-ROLL-REASSIGN", "甩柜改配"},
	}
	for _, d := range abnormalDefs {
		found, _ := tx.MasterDataItem.Query().Where(
			masterdataitem.KindEQ(masterdataitem.KindAbnormalCase),
			masterdataitem.CodeEQ(d.code),
		).First(ctx)
		if found == nil {
			created, err := tx.MasterDataItem.Create().
				SetKind(masterdataitem.KindAbnormalCase).
				SetCode(d.code).
				SetName(d.name).
				SetSource("system").
				SetSortOrder(10).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建异常目录 %s: %w", d.code, err)
			}
			found = created
		}
		if d.code == "ABN-CUSTOMER-CANCEL" {
			// SE26090013 终止票上保留一条未解决异常
			ord13 := sc.orders["SE26090013"]
			mExists, _ := tx.OrderAbnormalCase.Query().Where(
				orderabnormalcaseent.OrderIDEQ(ord13.ID),
				orderabnormalcaseent.AbnormalCaseIDEQ(found.ID),
			).Exist(ctx)
			if !mExists {
				if _, err := tx.OrderAbnormalCase.Create().
					SetOrderID(ord13.ID).
					SetAbnormalCaseID(found.ID).
					SetStatus(orderabnormalcaseent.StatusACTIVE).
					SetMarkedBy(liming.ID).
					Save(ctx); err != nil {
					return fmt.Errorf("标记订单异常 SE26090013: %w", err)
				}
			}
		}
		if d.code == "ABN-ROLL-REASSIGN" {
			// SE26090004 上一条已解决异常（甩柜后改配恢复）
			ord04 := sc.orders["SE26090004"]
			mExists, _ := tx.OrderAbnormalCase.Query().Where(
				orderabnormalcaseent.OrderIDEQ(ord04.ID),
				orderabnormalcaseent.AbnormalCaseIDEQ(found.ID),
			).Exist(ctx)
			if !mExists {
				if _, err := tx.OrderAbnormalCase.Create().
					SetOrderID(ord04.ID).
					SetAbnormalCaseID(found.ID).
					SetStatus(orderabnormalcaseent.StatusRESOLVED).
					SetMarkedBy(liming.ID).
					SetResolvedAt(time.Now()).
					SetResolvedBy(zhaofang.ID).
					Save(ctx); err != nil {
					return fmt.Errorf("标记订单异常 SE26090004: %w", err)
				}
			}
		}
	}

	// 放单 POD：SE26090002 待签收；SE26090014 已签收
	podDefs := []struct {
		orderNo, releaseNo, podNo string
		signed                    bool
	}{
		{"SE26090002", "REL-MSCU67812300", "", false},
		{"SE26090014", "REL-MSCU10102020", "POD-26090014", true},
	}
	for _, p := range podDefs {
		ord := sc.orders[p.orderNo]
		pExists, _ := tx.OrderReleasePod.Query().Where(
			orderreleasepodent.OrderIDEQ(ord.ID),
			orderreleasepodent.ReleaseNoEQ(p.releaseNo),
		).Exist(ctx)
		if pExists {
			continue
		}
		link, _ := tx.SeaMasterBillOrderLink.Query().Where(
			seamasterbillorderlinkent.OrderIDEQ(ord.ID),
			seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
		).First(ctx)
		create := tx.OrderReleasePod.Create().
			SetOrderID(ord.ID).
			SetSeaMasterBillID(link.MasterBillID).
			SetReleaseNo(p.releaseNo).
			SetStatus(orderreleasepodent.StatusPENDING)
		if p.signed {
			create = create.
				SetPodNo(p.podNo).
				SetStatus(orderreleasepodent.StatusSIGNED).
				SetSignedAt(time.Now()).
				SetSignedBy(chenhua.ID)
		}
		if _, err := create.Save(ctx); err != nil {
			return fmt.Errorf("创建放单 POD %s: %w", p.releaseNo, err)
		}
	}

	// 附件登记：SE26090001 订舱确认书（对象存储占位 key，用于列表与登记形态测试）
	ord01Again := sc.orders["SE26090001"]
	attIdem := "DEV-ATT-SE26090001-BOOKING"
	attExists, _ := tx.OrderAttachment.Query().Where(
		orderattachmentent.OrderIDEQ(ord01Again.ID),
		orderattachmentent.IdempotencyKeyEQ(attIdem),
	).Exist(ctx)
	if !attExists {
		asset, err := tx.OrderAttachmentAsset.Create().
			SetOrganizationID(co.ID).
			SetObjectKey("dev-seed/se26090001/booking-confirmation.pdf").
			SetFileName("订舱确认书-COSCO PRIDE 042W.pdf").
			SetMimeType("application/pdf").
			SetFileSize(132688).
			SetUploadedBy(sc.adminUser.ID).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建附件资产: %w", err)
		}
		if _, err := tx.OrderAttachment.Create().
			SetOrderID(ord01Again.ID).
			SetAssetID(asset.ID).
			SetDocType("BOOKING_CONFIRMATION").
			SetIdempotencyKey(attIdem).
			SetCreatedBy(sc.adminUser.ID).
			Save(ctx); err != nil {
			return fmt.Errorf("创建订单附件登记: %w", err)
		}
	}
	return nil
}
