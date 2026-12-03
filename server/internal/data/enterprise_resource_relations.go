package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	resourceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresource"
	addresstypeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceaddresstype"
	assigneeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceassignee"
	partnerlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourcepartner"
	membershipent "github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
)

func (r *enterpriseResourceRepo) BatchPartners(ctx context.Context, organizationID uuid.UUID, resourceIDs, partnerIDs []uuid.UUID, create bool, audit *biz.AuditEvent) (int, error) {
	affected := 0
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		resources, err := tx.EnterpriseResource.Query().Where(resourceent.OrganizationIDEQ(organizationID), resourceent.IDIn(resourceIDs...)).
			Order(resourceent.ByID()).ForUpdate().All(ctx)
		if err != nil || len(resources) != len(uniqueEnterpriseUUIDs(resourceIDs)) {
			if err != nil {
				return err
			}
			return biz.ErrEnterpriseResourceInvalidArgument
		}
		for _, item := range resources {
			if !biz.EnterpriseResourceType(item.ResourceType).BatchAssociable() {
				return biz.ErrEnterpriseResourceInvalidArgument
			}
		}
		count, err := tx.Partner.Query().Where(partnerent.OrganizationIDEQ(organizationID), partnerent.IDIn(partnerIDs...)).Count(ctx)
		if err != nil || count != len(uniqueEnterpriseUUIDs(partnerIDs)) {
			if err != nil {
				return err
			}
			return biz.ErrPartnerNotFound
		}
		if create {
			for _, item := range resources {
				for _, partnerID := range uniqueEnterpriseUUIDs(partnerIDs) {
					exists, err := tx.EnterpriseResourcePartner.Query().Where(partnerlinkent.ResourceIDEQ(item.ID), partnerlinkent.PartnerIDEQ(partnerID)).Exist(ctx)
					if err != nil {
						return err
					}
					if exists {
						continue
					}
					if _, err := tx.EnterpriseResourcePartner.Create().SetResourceID(item.ID).SetPartnerID(partnerID).SetResourceType(partnerlinkent.ResourceType(item.ResourceType)).Save(ctx); err != nil {
						return err
					}
					affected++
				}
			}
		} else {
			affected, err = tx.EnterpriseResourcePartner.Delete().Where(partnerlinkent.ResourceIDIn(resourceIDs...), partnerlinkent.PartnerIDIn(partnerIDs...)).Exec(ctx)
			if err != nil {
				return err
			}
		}
		key := "unlinked_count"
		if create {
			key = "linked_count"
		}
		audit.Details[key] = stringInt(affected)
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return 0, err
	}
	return affected, nil
}

func (r *enterpriseResourceRepo) BatchAddressTypes(ctx context.Context, organizationID uuid.UUID, resourceIDs []uuid.UUID, values []biz.EnterpriseAddressType, assign bool, audit *biz.AuditEvent) (int, error) {
	affected := 0
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		count, err := tx.EnterpriseResource.Query().Where(resourceent.OrganizationIDEQ(organizationID), resourceent.ResourceTypeEQ(resourceent.ResourceTypeADDRESS), resourceent.IDIn(resourceIDs...)).Count(ctx)
		if err != nil || count != len(uniqueEnterpriseUUIDs(resourceIDs)) {
			if err != nil {
				return err
			}
			return biz.ErrEnterpriseResourceInvalidArgument
		}
		converted := make([]addresstypeent.AddressType, len(values))
		for i, value := range values {
			converted[i] = addresstypeent.AddressType(value)
		}
		if assign {
			for _, resourceID := range uniqueEnterpriseUUIDs(resourceIDs) {
				for _, value := range converted {
					exists, err := tx.EnterpriseResourceAddressType.Query().Where(addresstypeent.ResourceIDEQ(resourceID), addresstypeent.AddressTypeEQ(value)).Exist(ctx)
					if err != nil {
						return err
					}
					if !exists {
						if _, err := tx.EnterpriseResourceAddressType.Create().SetResourceID(resourceID).SetAddressType(value).Save(ctx); err != nil {
							return err
						}
						affected++
					}
				}
			}
		} else {
			affected, err = tx.EnterpriseResourceAddressType.Delete().Where(addresstypeent.ResourceIDIn(resourceIDs...), addresstypeent.AddressTypeIn(converted...)).Exec(ctx)
			if err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return 0, err
	}
	return affected, nil
}

func (r *enterpriseResourceRepo) BatchAssignees(ctx context.Context, organizationID uuid.UUID, resourceIDs, userIDs []uuid.UUID, assign bool, audit *biz.AuditEvent) (int, error) {
	affected := 0
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		count, err := tx.EnterpriseResource.Query().Where(resourceent.OrganizationIDEQ(organizationID), resourceent.ResourceTypeEQ(resourceent.ResourceTypeADDRESS), resourceent.IDIn(resourceIDs...)).Count(ctx)
		if err != nil || count != len(uniqueEnterpriseUUIDs(resourceIDs)) {
			if err != nil {
				return err
			}
			return biz.ErrEnterpriseResourceInvalidArgument
		}
		members, err := tx.Membership.Query().Where(membershipent.OrganizationIDEQ(organizationID), membershipent.UserIDIn(userIDs...), membershipent.EnabledEQ(true)).Count(ctx)
		if err != nil || members != len(uniqueEnterpriseUUIDs(userIDs)) {
			if err != nil {
				return err
			}
			return biz.ErrEnterpriseResourceInvalidArgument
		}
		if assign {
			for _, resourceID := range uniqueEnterpriseUUIDs(resourceIDs) {
				for _, userID := range uniqueEnterpriseUUIDs(userIDs) {
					exists, err := tx.EnterpriseResourceAssignee.Query().Where(assigneeent.ResourceIDEQ(resourceID), assigneeent.UserIDEQ(userID)).Exist(ctx)
					if err != nil {
						return err
					}
					if !exists {
						if _, err := tx.EnterpriseResourceAssignee.Create().SetResourceID(resourceID).SetUserID(userID).Save(ctx); err != nil {
							return err
						}
						affected++
					}
				}
			}
		} else {
			affected, err = tx.EnterpriseResourceAssignee.Delete().Where(assigneeent.ResourceIDIn(resourceIDs...), assigneeent.UserIDIn(userIDs...)).Exec(ctx)
			if err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return 0, err
	}
	return affected, nil
}

func validateEnterpriseResourceRelations(ctx context.Context, tx *ent.Tx, organizationID uuid.UUID, input *biz.EnterpriseResource) error {
	if input.Address != nil {
		if err := validateEnterpriseAddressRegions(ctx, tx, input.Address); err != nil {
			return err
		}
	}
	if input.PartnerIDs != nil {
		count, err := tx.Partner.Query().Where(partnerent.OrganizationIDEQ(organizationID), partnerent.IDIn(input.PartnerIDs...)).Count(ctx)
		if err != nil {
			return err
		}
		if count != len(uniqueEnterpriseUUIDs(input.PartnerIDs)) {
			return biz.ErrPartnerNotFound
		}
	}
	if input.AssigneeIDs != nil {
		if input.ResourceType != biz.EnterpriseResourceAddressType {
			return biz.ErrEnterpriseResourceInvalidArgument
		}
		count, err := tx.Membership.Query().Where(membershipent.OrganizationIDEQ(organizationID), membershipent.UserIDIn(input.AssigneeIDs...), membershipent.EnabledEQ(true)).Count(ctx)
		if err != nil {
			return err
		}
		if count != len(uniqueEnterpriseUUIDs(input.AssigneeIDs)) {
			return biz.ErrEnterpriseResourceInvalidArgument
		}
	}
	if input.AddressTypes != nil && input.ResourceType != biz.EnterpriseResourceAddressType {
		return biz.ErrEnterpriseResourceInvalidArgument
	}
	return nil
}

func replaceEnterpriseResourceRelations(ctx context.Context, tx *ent.Tx, id uuid.UUID, resourceType biz.EnterpriseResourceType, partnerIDs, assigneeIDs []uuid.UUID, addressTypes []biz.EnterpriseAddressType) error {
	if partnerIDs != nil {
		existing, err := tx.EnterpriseResourcePartner.Query().Where(partnerlinkent.ResourceIDEQ(id)).All(ctx)
		if err != nil {
			return err
		}
		removedIDs, addedIDs := enterprisePartnerRelationChanges(existing, partnerIDs)
		if len(removedIDs) > 0 {
			if _, err := tx.EnterpriseResourcePartner.Delete().Where(partnerlinkent.IDIn(removedIDs...)).Exec(ctx); err != nil {
				return err
			}
		}
		for _, partnerID := range addedIDs {
			if _, err := tx.EnterpriseResourcePartner.Create().SetResourceID(id).SetPartnerID(partnerID).SetResourceType(partnerlinkent.ResourceType(resourceType)).Save(ctx); err != nil {
				return err
			}
		}
	}
	if assigneeIDs != nil {
		if _, err := tx.EnterpriseResourceAssignee.Delete().Where(assigneeent.ResourceIDEQ(id)).Exec(ctx); err != nil {
			return err
		}
		for _, userID := range uniqueEnterpriseUUIDs(assigneeIDs) {
			if _, err := tx.EnterpriseResourceAssignee.Create().SetResourceID(id).SetUserID(userID).Save(ctx); err != nil {
				return err
			}
		}
	}
	if addressTypes != nil {
		if _, err := tx.EnterpriseResourceAddressType.Delete().Where(addresstypeent.ResourceIDEQ(id)).Exec(ctx); err != nil {
			return err
		}
		for _, value := range uniqueAddressTypes(addressTypes) {
			if _, err := tx.EnterpriseResourceAddressType.Create().SetResourceID(id).SetAddressType(addresstypeent.AddressType(value)).Save(ctx); err != nil {
				return err
			}
		}
	}
	return nil
}

func enterprisePartnerRelationChanges(existing []*ent.EnterpriseResourcePartner, desired []uuid.UUID) ([]uuid.UUID, []uuid.UUID) {
	desiredSet := make(map[uuid.UUID]struct{}, len(desired))
	for _, partnerID := range uniqueEnterpriseUUIDs(desired) {
		desiredSet[partnerID] = struct{}{}
	}
	existingSet := make(map[uuid.UUID]struct{}, len(existing))
	removedIDs := make([]uuid.UUID, 0)
	for _, link := range existing {
		existingSet[link.PartnerID] = struct{}{}
		if _, keep := desiredSet[link.PartnerID]; !keep {
			removedIDs = append(removedIDs, link.ID)
		}
	}
	addedIDs := make([]uuid.UUID, 0)
	for _, partnerID := range uniqueEnterpriseUUIDs(desired) {
		if _, exists := existingSet[partnerID]; !exists {
			addedIDs = append(addedIDs, partnerID)
		}
	}
	return removedIDs, addedIDs
}

func uniqueEnterpriseUUIDs(values []uuid.UUID) []uuid.UUID {
	result := make([]uuid.UUID, 0, len(values))
	seen := make(map[uuid.UUID]struct{})
	for _, value := range values {
		if _, ok := seen[value]; !ok {
			seen[value] = struct{}{}
			result = append(result, value)
		}
	}
	return result
}

func uniqueAddressTypes(values []biz.EnterpriseAddressType) []biz.EnterpriseAddressType {
	result := make([]biz.EnterpriseAddressType, 0, len(values))
	seen := make(map[biz.EnterpriseAddressType]struct{})
	for _, value := range values {
		if _, ok := seen[value]; !ok {
			seen[value] = struct{}{}
			result = append(result, value)
		}
	}
	return result
}

func stringInt(value int) string {
	if value == 0 {
		return "0"
	}
	digits := make([]byte, 0, 12)
	for value > 0 {
		digits = append(digits, byte('0'+value%10))
		value /= 10
	}
	for i, j := 0, len(digits)-1; i < j; i, j = i+1, j-1 {
		digits[i], digits[j] = digits[j], digits[i]
	}
	return string(digits)
}
