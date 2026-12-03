package data

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
)

func (s *seaOrderSplitExecContext) validateNewHouseBills() error {
	// 此处校验新票分单号和签发来源。落库前按目标主单查重，包含作废行。
	for _, res := range s.input.Results {
		if res.ResultRole == biz.ResultRoleCreated {
			if s.locked.activeLink.DocumentStructure == seamasterbillorderlinkent.DocumentStructureHOUSE {
				if res.HouseBill == nil || strings.TrimSpace(res.HouseBill.HouseNo) == "" {
					return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
						"reason":            "HOUSE_BILL_REQUIRED",
						"client_result_key": res.ClientResultKey,
					})
				}
				if _, err := biz.NormalizeSeaHouseNo(res.HouseBill.HouseNo); err != nil {
					return err
				}
				if res.HouseBill.IssuerSource == "" {
					return biz.ErrSeaOrderSplitInvalidArgument
				}
			}
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) syncHouseBills(ctx context.Context) error {
	// 此时每张结果票的最终主单已确定。数据库唯一索引兜底同一主单内的号码冲突。
	s.results.houseBills = make(map[string]*ent.SeaHouseBill)
	resultBatchHouseNos := make(map[string]string)
	for _, res := range s.input.Results {
		finalMblID := s.results.finalMasterBillIDs[res.ClientResultKey]
		if res.ResultRole == biz.ResultRoleOriginal {
			if err := s.syncOriginalHouseBill(ctx, res.ClientResultKey, finalMblID); err != nil {
				return err
			}
		} else if s.locked.activeLink.DocumentStructure == seamasterbillorderlinkent.DocumentStructureHOUSE {
			if err := s.createChildHouseBill(ctx, res, finalMblID, resultBatchHouseNos); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) syncOriginalHouseBill(ctx context.Context, resultKey string, finalMblID uuid.UUID) error {
	if s.locked.currentHouseBill != nil {
		if s.locked.currentHouseBill.MasterBillID != finalMblID {
			// 原票改挂新批次前按（目标主单, 现有分单号）查重，
			// 排除自身、不过滤状态：新批次已有同号行（含作废）
			// 即阻断改挂。
			duplicateExists, err := s.client.SeaHouseBill.Query().
				Where(
					seahousebillent.OrganizationIDEQ(s.organizationID),
					seahousebillent.MasterBillIDEQ(finalMblID),
					seahousebillent.NormalizedHouseNoEQ(s.locked.currentHouseBill.NormalizedHouseNo),
					seahousebillent.IDNEQ(s.locked.currentHouseBill.ID),
				).
				Exist(ctx)
			if err != nil {
				return err
			}
			if duplicateExists {
				return biz.MetadataError(biz.ErrSeaHouseBillExists, map[string]string{
					"reason":         "HOUSE_BILL_DUPLICATE",
					"house_no":       s.locked.currentHouseBill.HouseNo,
					"master_bill_id": finalMblID.String(),
				})
			}
			updatedHBL, err := s.client.SeaHouseBill.UpdateOneID(s.locked.currentHouseBill.ID).
				SetMasterBillID(finalMblID).
				SetVersion(s.locked.currentHouseBill.Version + 1).
				Save(ctx)
			if err != nil {
				return err
			}
			updatedHBL, err = SaveSeaHouseBillDraftVersion(ctx, s.tx, updatedHBL, s.actorID)
			if err != nil {
				return err
			}
			s.results.houseBills[resultKey] = updatedHBL
		} else {
			s.results.houseBills[resultKey] = s.locked.currentHouseBill
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) createChildHouseBill(ctx context.Context, res *biz.SeaOrderSplitResultInput, finalMblID uuid.UUID, resultBatchHouseNos map[string]string) error {
	targetOrderID := s.results.orderIDs[res.ClientResultKey]
	if res.HouseBill == nil {
		return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
			"reason":            "HOUSE_BILL_REQUIRED",
			"client_result_key": res.ClientResultKey,
		})
	}
	normNo, err := biz.NormalizeSeaHouseNo(res.HouseBill.HouseNo)
	if err != nil {
		return err
	}
	// 请求内批次排重：同请求两个结果票同号且目标同一批次拒绝；
	// 目标批次不同放行（跨批次重号合法）。
	batchHouseKey := finalMblID.String() + "|" + normNo
	if prevKey, seen := resultBatchHouseNos[batchHouseKey]; seen {
		return biz.MetadataError(biz.ErrSeaHouseBillExists, map[string]string{
			"reason":            "HOUSE_BILL_DUPLICATE",
			"house_no":          res.HouseBill.HouseNo,
			"master_bill_id":    finalMblID.String(),
			"conflict_result":   prevKey,
			"client_result_key": res.ClientResultKey,
		})
	}
	// 目标批次既有行查重（含作废，一号一案）。
	duplicateExists, err := s.client.SeaHouseBill.Query().
		Where(
			seahousebillent.OrganizationIDEQ(s.organizationID),
			seahousebillent.MasterBillIDEQ(finalMblID),
			seahousebillent.NormalizedHouseNoEQ(normNo),
		).
		Exist(ctx)
	if err != nil {
		return err
	}
	if duplicateExists {
		return biz.MetadataError(biz.ErrSeaHouseBillExists, map[string]string{
			"reason":            "HOUSE_BILL_DUPLICATE",
			"house_no":          res.HouseBill.HouseNo,
			"master_bill_id":    finalMblID.String(),
			"client_result_key": res.ClientResultKey,
		})
	}
	resultBatchHouseNos[batchHouseKey] = res.ClientResultKey
	hbInput := &biz.SeaHouseBillInput{
		HouseNo:         res.HouseBill.HouseNo,
		IssuerSource:    biz.SeaHouseBillIssuerSource(res.HouseBill.IssuerSource),
		IssuerPartnerID: res.HouseBill.IssuerPartnerID,
		Note:            res.HouseBill.Note,
	}
	issuerOrgID, issuerPartnerID, err := validateSeaHouseBillIssuer(ctx, s.client, s.organizationID, s.sourceOrder.OrganizationID, s.sourceOrder.CustomerID, hbInput)
	if err != nil {
		return err
	}
	b := s.client.SeaHouseBill.Create().
		SetID(uuid.Must(uuid.NewV7())).
		SetOrganizationID(s.organizationID).
		SetOrderID(targetOrderID).
		SetMasterBillID(finalMblID).
		SetHouseNo(res.HouseBill.HouseNo).
		SetNormalizedHouseNo(normNo).
		SetIssuerSource(seahousebillent.IssuerSource(res.HouseBill.IssuerSource)).
		SetStatus(seahousebillent.StatusDRAFT).
		SetVersion(1)
	if issuerOrgID != nil {
		b.SetIssuerOrganizationID(*issuerOrgID)
	}
	if issuerPartnerID != nil {
		b.SetIssuerPartnerID(*issuerPartnerID)
	}
	if res.HouseBill.Note != nil {
		b.SetNote(*res.HouseBill.Note)
	}
	createdHBL, err := b.Save(ctx)
	if err != nil {
		if ent.IsConstraintError(err) {
			return biz.ErrSeaHouseBillExists
		}
		return err
	}
	createdHBL, err = SaveSeaHouseBillDraftVersion(ctx, s.tx, createdHBL, s.actorID)
	if err != nil {
		return err
	}
	s.results.houseBills[res.ClientResultKey] = createdHBL
	return nil
}

func (s *seaOrderSplitExecContext) copyAttachmentReferences(ctx context.Context) error {
	// A.9: 处理附件引用 OrderAttachment (显式引用，不复制对象)
	for _, res := range s.input.Results {
		if res.ResultRole == biz.ResultRoleCreated {
			targetOrderID := s.results.orderIDs[res.ClientResultKey]
			for _, attID := range res.AttachmentReferenceIDs {
				var origAtt *ent.OrderAttachment
				for _, oa := range s.locked.attachments {
					if oa.ID == attID {
						origAtt = oa
						break
					}
				}
				if origAtt == nil {
					return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
						"reason":                  "ATTACHMENT_REFERENCE_NOT_FOUND",
						"attachment_reference_id": attID.String(),
					})
				}
				newKey := fmt.Sprintf("split:%s:%s", targetOrderID.String(), origAtt.AssetID.String())
				if _, err := s.client.OrderAttachment.Create().
					SetOrderID(targetOrderID).
					SetAssetID(origAtt.AssetID).
					SetDocType(origAtt.DocType).
					SetIdempotencyKey(newKey).
					SetCreatedBy(s.actorID).
					Save(ctx); err != nil {
					return err
				}
			}
		}
	}
	return nil
}
