package data

import (
	"context"
	"errors"
	"sort"
	"strings"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	resourceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresource"
	partyent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceparty"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	"github.com/roncin/roncin-go-admin/server/internal/platform/searchtext"
)

func (r *enterpriseResourceRepo) FindImportConflicts(ctx context.Context, organizationID uuid.UUID, inputs []*biz.EnterpriseResource) ([]*biz.EnterpriseResourceImportConflict, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	return findEnterpriseResourceImportConflicts(ctx, client.EnterpriseResourceParty, organizationID, inputs)
}

func (r *enterpriseResourceRepo) Import(ctx context.Context, organizationID, actorID uuid.UUID, inputs []*biz.EnterpriseResource, overwriteConflicts bool, audit *biz.AuditEvent) ([]*biz.EnterpriseResource, int, int, []*biz.EnterpriseResourceImportConflict, error) {
	var (
		conflicts              []*biz.EnterpriseResourceImportConflict
		createdCount           int
		updatedCount           int
		returnConflictsOnError bool
	)
	conflictsFound := errors.New("发现企业资源导入冲突")
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		var err error
		conflicts, err = findEnterpriseResourceImportConflicts(ctx, tx.EnterpriseResourceParty, organizationID, inputs)
		if err != nil {
			return err
		}
		if len(conflicts) > 0 && !overwriteConflicts {
			return conflictsFound
		}
		conflictsByRow := make(map[int][]*biz.EnterpriseResourceImportConflict)
		for _, conflict := range conflicts {
			conflictsByRow[conflict.RowNumber] = append(conflictsByRow[conflict.RowNumber], conflict)
		}
		for _, rowConflicts := range conflictsByRow {
			if len(rowConflicts) > 1 {
				returnConflictsOnError = true
				return biz.ErrEnterpriseResourceImportAmbiguous
			}
		}
		resourceIDsToLock := make([]uuid.UUID, 0, len(conflictsByRow))
		resourceRows := make(map[uuid.UUID]int, len(conflictsByRow))
		for rowNumber, rowConflicts := range conflictsByRow {
			resourceID := rowConflicts[0].ExistingResourceID
			if existingRow, exists := resourceRows[resourceID]; exists && existingRow != rowNumber {
				returnConflictsOnError = true
				return biz.ErrEnterpriseResourceImportAmbiguous
			}
			resourceRows[resourceID] = rowNumber
			resourceIDsToLock = append(resourceIDsToLock, resourceID)
		}
		sort.Slice(resourceIDsToLock, func(i, j int) bool { return resourceIDsToLock[i].String() < resourceIDsToLock[j].String() })
		if len(resourceIDsToLock) > 0 {
			locked, err := tx.EnterpriseResource.Query().Where(resourceent.IDIn(resourceIDsToLock...), resourceent.OrganizationIDEQ(organizationID)).Order(resourceent.ByID()).ForUpdate().All(ctx)
			if err != nil {
				return err
			}
			if len(locked) != len(resourceIDsToLock) {
				return biz.ErrEnterpriseResourceInvalidArgument
			}
		}
		for index, input := range inputs {
			rowConflicts := conflictsByRow[index+1]
			if len(rowConflicts) == 0 {
				if _, err := createEnterpriseResource(ctx, tx, organizationID, actorID, input); err != nil {
					return err
				}
				createdCount++
				continue
			}
			id := rowConflicts[0].ExistingResourceID
			if err := validateEnterpriseResourceRelations(ctx, tx, organizationID, input); err != nil {
				return err
			}
			if _, err := tx.EnterpriseResource.UpdateOneID(id).Where(resourceent.OrganizationIDEQ(organizationID), resourceent.ResourceTypeEQ(resourceent.ResourceType(input.ResourceType))).SetShortName(input.ShortName).SetUpdatedBy(actorID).Save(ctx); err != nil {
				return err
			}
			if err := updateImportedEnterpriseResourceParty(ctx, tx, id, input.Party); err != nil {
				return err
			}
			updatedCount++
		}
		audit.Details["created_count"] = stringInt(createdCount)
		audit.Details["updated_count"] = stringInt(updatedCount)
		return writeAudit(ctx, tx.AuditLog, audit)
	})
	if errors.Is(err, conflictsFound) {
		return inputs, 0, 0, conflicts, nil
	}
	if err != nil {
		if returnConflictsOnError {
			return nil, 0, 0, conflicts, err
		}
		return nil, 0, 0, nil, err
	}
	return inputs, createdCount, updatedCount, conflicts, nil
}

func findEnterpriseResourceImportConflicts(ctx context.Context, client *ent.EnterpriseResourcePartyClient, organizationID uuid.UUID, inputs []*biz.EnterpriseResource) ([]*biz.EnterpriseResourceImportConflict, error) {
	if len(inputs) == 0 {
		return nil, nil
	}
	conditions := make([]predicate.EnterpriseResourceParty, 0, len(inputs)*2)
	codes := make([]string, 0, len(inputs))
	for _, input := range inputs {
		conditions = append(conditions, partyent.CompanyNameEqualFold(input.Party.CompanyName))
		if input.Party.BusinessCode != "" {
			codes = append(codes, strings.ToUpper(input.Party.BusinessCode))
		}
	}
	if len(codes) > 0 {
		conditions = append(conditions, partyent.NormalizedBusinessCodeIn(codes...))
	}
	items, err := client.Query().Where(
		partyent.OrganizationIDEQ(organizationID),
		partyent.ResourceTypeEQ(partyent.ResourceType(inputs[0].ResourceType)),
		partyent.Or(conditions...),
	).WithResource().All(ctx)
	if err != nil {
		return nil, err
	}
	byCode := make(map[string][]*ent.EnterpriseResourceParty)
	byName := make(map[string][]*ent.EnterpriseResourceParty)
	for _, item := range items {
		if item.NormalizedBusinessCode != nil {
			byCode[*item.NormalizedBusinessCode] = append(byCode[*item.NormalizedBusinessCode], item)
		}
		nameKey := strings.ToUpper(strings.TrimSpace(item.CompanyName))
		byName[nameKey] = append(byName[nameKey], item)
	}
	conflicts := make([]*biz.EnterpriseResourceImportConflict, 0)
	for index, input := range inputs {
		matches := make(map[uuid.UUID]*biz.EnterpriseResourceImportConflict)
		addMatches := func(items []*ent.EnterpriseResourceParty, field string) {
			for _, item := range items {
				resource := item.Edges.Resource
				if resource == nil {
					continue
				}
				conflict, exists := matches[resource.ID]
				if !exists {
					conflict = &biz.EnterpriseResourceImportConflict{RowNumber: index + 1, ExistingResourceID: resource.ID, ExistingShortName: resource.ShortName}
					matches[resource.ID] = conflict
				}
				conflict.MatchedFields = append(conflict.MatchedFields, field)
			}
		}
		if input.Party.BusinessCode != "" {
			addMatches(byCode[strings.ToUpper(input.Party.BusinessCode)], "business_code")
		}
		addMatches(byName[strings.ToUpper(strings.TrimSpace(input.Party.CompanyName))], "company_name")
		for _, conflict := range matches {
			sort.Strings(conflict.MatchedFields)
			conflicts = append(conflicts, conflict)
		}
	}
	sort.Slice(conflicts, func(i, j int) bool {
		if conflicts[i].RowNumber != conflicts[j].RowNumber {
			return conflicts[i].RowNumber < conflicts[j].RowNumber
		}
		return conflicts[i].ExistingResourceID.String() < conflicts[j].ExistingResourceID.String()
	})
	return conflicts, nil
}

func updateImportedEnterpriseResourceParty(ctx context.Context, tx *ent.Tx, id uuid.UUID, input *biz.EnterpriseResourceParty) error {
	builder := tx.EnterpriseResourceParty.Update().Where(partyent.ResourceIDEQ(id)).SetCompanyName(input.CompanyName).SetCountryCode(input.CountryCode).SetSearchKeywords(searchtext.Build(input.CompanyName, input.Address, input.ContactName))
	setOptionalString(builder.SetBusinessCode, builder.ClearBusinessCode, optionalString(input.BusinessCode))
	setOptionalString(builder.SetNormalizedBusinessCode, builder.ClearNormalizedBusinessCode, optionalString(strings.ToUpper(input.BusinessCode)))
	setOptionalString(builder.SetAddress, builder.ClearAddress, optionalString(input.Address))
	setOptionalString(builder.SetContactName, builder.ClearContactName, optionalString(input.ContactName))
	setOptionalString(builder.SetContactPhone, builder.ClearContactPhone, optionalString(input.ContactPhone))
	setOptionalString(builder.SetEmail, builder.ClearEmail, optionalString(input.Email))
	setOptionalString(builder.SetTaxIdentifier, builder.ClearTaxIdentifier, optionalString(input.TaxIdentifier))
	setOptionalString(builder.SetAeoCode, builder.ClearAeoCode, optionalString(input.AEOCode))
	_, err := builder.Save(ctx)
	return err
}
