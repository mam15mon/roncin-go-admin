package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	orderattachmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderattachment"
	ordercargoitement "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercargoitem"
	ordercontainerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainer"
	ordercontainerrequestent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainerrequest"
	orderfeeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seasharedcontainerallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seasharedcontainerallocation"
)

func (r *seaOrderChangeRepo) GetSplitContext(ctx context.Context, organizationID, orderID uuid.UUID) (*biz.SeaOrderSplitContext, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}

	order, err := client.Order.Query().
		Where(orderent.IDEQ(orderID), orderent.OrganizationIDEQ(organizationID)).
		Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrOrderNotFound, nil)
	}

	activeLink, err := client.SeaMasterBillOrderLink.Query().
		Where(
			seamasterbillorderlinkent.OrderIDEQ(orderID),
			seamasterbillorderlinkent.OrganizationIDEQ(organizationID),
			seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
		).
		WithTransportExecution().
		WithMasterBill().
		Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrSeaMasterBillNotFound, nil)
	}

	mbl := activeLink.Edges.MasterBill
	if mbl == nil {
		return nil, biz.ErrSeaMasterBillNotFound
	}
	mblSummary, err := mblToSummary(ctx, client, organizationID, mbl, activeLink.Edges.TransportExecution)
	if err != nil {
		return nil, err
	}

	// 查询 HBL
	hbls, err := client.SeaHouseBill.Query().
		Where(seahousebillent.OrderIDEQ(orderID)).
		Order(seahousebillent.ByHouseNo()).
		All(ctx)
	if err != nil {
		return nil, err
	}
	hblItems := make([]*biz.SeaOrderSplitHouseBillItem, 0, len(hbls))
	for _, h := range hbls {
		hblItems = append(hblItems, &biz.SeaOrderSplitHouseBillItem{
			ID:      h.ID,
			HouseNo: h.HouseNo,
			Status:  string(h.Status),
			Version: h.Version,
		})
	}

	// 查询货物项
	cargoItems, err := client.OrderCargoItem.Query().
		Where(ordercargoitement.OrderIDEQ(orderID)).
		Order(ordercargoitement.ByCreatedAt(), ordercargoitement.ByID()).
		All(ctx)
	if err != nil {
		return nil, err
	}
	cargoItemList := make([]*biz.SeaOrderSplitCargoItem, 0, len(cargoItems))
	for _, ci := range cargoItems {
		cargoItemList = append(cargoItemList, &biz.SeaOrderSplitCargoItem{
			ID:            ci.ID,
			CargoName:     ci.CargoName,
			PackageCount:  int32(ci.PackageCount),
			GrossWeightKg: decimal.NewFromFloat(ci.GrossWeightKg),
			VolumeCbm:     decimal.NewFromFloat(ci.VolumeCbm),
			Version:       ci.Version,
		})
	}

	// 查询独占箱
	containers, err := client.OrderContainer.Query().
		Where(ordercontainerent.OrderIDEQ(orderID)).
		Order(ordercontainerent.ByContainerNo()).
		All(ctx)
	if err != nil {
		return nil, err
	}
	containerList := make([]*biz.SeaOrderSplitContainerItem, 0, len(containers))
	for _, c := range containers {
		cItem := &biz.SeaOrderSplitContainerItem{
			ID:              c.ID,
			ContainerNo:     c.ContainerNo,
			ContainerSpecID: c.ContainerSpecID,
			PackageCount:    int32(c.PackageCount),
			GrossWeightKg:   decimal.NewFromFloat(c.GrossWeightKg),
			VolumeCbm:       decimal.NewFromFloat(c.VolumeCbm),
			Version:         c.Version,
		}
		spec, err := client.MasterDataItem.Get(ctx, c.ContainerSpecID)
		if err != nil {
			return nil, err
		}
		cItem.ContainerSpecName = spec.Name
		containerList = append(containerList, cItem)
	}

	var currentHbl *biz.SeaOrderSplitHouseBillItem
	for _, h := range hbls {
		if h.Status != seahousebillent.StatusVOIDED {
			currentHbl = &biz.SeaOrderSplitHouseBillItem{
				ID:      h.ID,
				HouseNo: h.HouseNo,
				Status:  string(h.Status),
				Version: h.Version,
			}
			break
		}
	}

	// 查询共享箱分配
	sharedAllocRows, err := client.SeaSharedContainerAllocation.Query().
		Where(seasharedcontainerallocationent.OrderIDEQ(orderID)).
		WithSharedContainer().
		All(ctx)
	if err != nil {
		return nil, err
	}
	sharedAllocList := make([]*biz.SeaOrderSplitSharedContainerAllocationItem, 0, len(sharedAllocRows))
	for _, sca := range sharedAllocRows {
		gwDec, _ := decimal.NewFromString(sca.GrossWeightKg)
		volDec, _ := decimal.NewFromString(sca.VolumeCbm)
		item := &biz.SeaOrderSplitSharedContainerAllocationItem{
			AllocationID:  sca.ID,
			CargoItemID:   sca.CargoItemID,
			PackageCount:  int32(sca.PackageCount),
			GrossWeightKg: gwDec,
			VolumeCbm:     volDec,
		}
		if sc := sca.Edges.SharedContainer; sc != nil {
			item.SharedContainerID = sc.ID
			item.ContainerNo = sc.ContainerNo
			item.ContainerSpecID = sc.ContainerSpecID
			item.SharedContainerVersion = sc.Version
			spec, sErr := client.MasterDataItem.Get(ctx, sc.ContainerSpecID)
			if sErr == nil && spec != nil {
				item.ContainerSpecName = spec.Name
			}
		}
		sharedAllocList = append(sharedAllocList, item)
	}

	// 查询未被有效账单关联占用（未建账）的费用
	fees, err := client.OrderFee.Query().
		Where(
			orderfeeent.OrderIDEQ(orderID),
			orderfeeent.Not(orderfeeent.HasFinanceBillLinesWith(effectiveBillLinePredicate())),
		).
		Order(orderfeeent.ByFeeCode(), orderfeeent.ByID()).
		All(ctx)
	if err != nil {
		return nil, err
	}
	feeList := make([]*biz.SeaOrderSplitDraftFeeItem, 0, len(fees))
	for _, f := range fees {
		tot, err := decimal.NewFromString(f.TotalAmount)
		if err != nil {
			return nil, err
		}
		baseTot, err := decimal.NewFromString(f.BaseCurrencyAmount)
		if err != nil {
			return nil, err
		}
		item := &biz.SeaOrderSplitDraftFeeItem{
			ID:                 f.ID,
			FeeCode:            f.FeeCode,
			FeeName:            f.FeeName,
			Direction:          string(f.Direction),
			SettlementPartyID:  f.SettlementPartyID,
			Currency:           f.Currency,
			TotalAmount:        tot,
			BaseCurrency:       f.BaseCurrency,
			BaseCurrencyAmount: baseTot,
			Version:            f.Version,
		}
		sp, err := client.Partner.Query().Where(
			partnerent.IDEQ(f.SettlementPartyID),
			partnerent.OrganizationIDEQ(organizationID),
		).Only(ctx)
		if err != nil {
			return nil, err
		}
		item.SettlementPartyName = sp.LegalName
		feeList = append(feeList, item)
	}

	// 查询附件及其资产记录
	attachments, err := client.OrderAttachment.Query().
		Where(orderattachmentent.OrderIDEQ(orderID)).
		WithAsset().
		Order(orderattachmentent.ByCreatedAt()).
		All(ctx)
	if err != nil {
		return nil, err
	}
	attachList := make([]*biz.SeaOrderSplitAttachmentItem, 0, len(attachments))
	for _, att := range attachments {
		item := &biz.SeaOrderSplitAttachmentItem{
			ID:      att.ID,
			AssetID: att.AssetID,
			DocType: att.DocType,
		}
		if asset := att.Edges.Asset; asset != nil {
			item.FileName = asset.FileName
			item.MIMEType = asset.MimeType
			item.FileSize = asset.FileSize
		}
		attachList = append(attachList, item)
	}

	// 查询箱计划
	plans, err := client.OrderContainerRequest.Query().
		Where(ordercontainerrequestent.OrderIDEQ(orderID)).
		All(ctx)
	if err != nil {
		return nil, err
	}
	planList := make([]*biz.SeaOrderSplitContainerPlanItem, 0, len(plans))
	for _, p := range plans {
		item := &biz.SeaOrderSplitContainerPlanItem{
			ContainerSpecID: p.ContainerSpecID,
			Quantity:        int32(p.Quantity),
		}
		spec, err := client.MasterDataItem.Get(ctx, p.ContainerSpecID)
		if err != nil {
			return nil, err
		}
		item.ContainerSpecName = spec.Name
		planList = append(planList, item)
	}

	shipmentType := ""
	if order.ShipmentType != nil {
		shipmentType = string(*order.ShipmentType)
	}

	splitCtx := &biz.SeaOrderSplitContext{
		OrderID:                        order.ID,
		OrderNo:                        order.OrderNo,
		BookingNo:                      order.BookingNo,
		BusinessType:                   string(order.BusinessType),
		ShipmentType:                   shipmentType,
		FlowStatus:                     string(order.FlowStatus),
		OrderVersion:                   order.Version,
		CustomerReferenceNo:            order.CustomerReferenceNo,
		InternalReferenceNo:            order.InternalReferenceNo,
		BookingNotes:                   order.BookingNotes,
		AllocationNotes:                order.AllocationNotes,
		OperationNotes:                 order.OperationNotes,
		CurrentMasterBill:              mblSummary,
		CurrentLinkID:                  activeLink.ID,
		CurrentLinkVersion:             activeLink.Version,
		DocumentStructure:              string(activeLink.DocumentStructure),
		HouseBills:                     hblItems,
		CurrentHouseBill:               currentHbl,
		CargoItems:                     cargoItemList,
		Containers:                     containerList,
		SharedContainerAllocations:     sharedAllocList,
		DraftFees:                      feeList,
		Attachments:                    attachList,
		ContainerPlans:                 planList,
		AttachmentReferenceFingerprint: biz.ComputeAttachmentFingerprint(attachList),
	}

	return splitCtx, nil
}
