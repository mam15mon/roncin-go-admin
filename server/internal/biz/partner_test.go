package biz

import (
	"context"
	stderrors "errors"
	"strings"
	"testing"
	"time"

	kerrors "github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
)

func testCustomerAssignments(userID uuid.UUID) []*PartnerAssignment {
	return []*PartnerAssignment{
		{Role: PartnerAssignmentOperator, UserID: userID},
		{Role: PartnerAssignmentSales, UserID: userID},
		{Role: PartnerAssignmentCustomerService, UserID: userID},
	}
}

type partnerRepoStub struct {
	PartnerRepo
	created         *Partner
	updated         *Partner
	updatedRoles    []*PartnerRole
	updateResult    *PartnerUpdateResult
	blacklistInput  PartnerBlacklistUpdate
	blacklistResult *PartnerBlacklistResult
	auditEvent      *AuditEvent
	listOptions     PartnerListOptions
	importedItems   []*Partner
	importedMode    PartnerImportMode
}

func (s *partnerRepoStub) Get(context.Context, uuid.UUID, uuid.UUID) (*Partner, error) {
	return nil, ErrPartnerNotFound
}

func (s *partnerRepoStub) FindAuthorized(context.Context, uuid.UUID, []uuid.UUID) (*Partner, error) {
	return nil, ErrPartnerNotFound
}

func (s *partnerRepoStub) List(_ context.Context, _ []uuid.UUID, options PartnerListOptions) (*PartnerList, error) {
	s.listOptions = options
	return &PartnerList{Page: options.Page, PageSize: options.PageSize}, nil
}

func (s *partnerRepoStub) ListAssignmentOptions(_ context.Context, _ uuid.UUID, options SelectorListOptions) (*PagedList[*PartnerAssignmentOption], error) {
	return &PagedList[*PartnerAssignmentOption]{Page: options.Page, PageSize: options.PageSize}, nil
}

func (s *partnerRepoStub) ListAuditLogs(context.Context, uuid.UUID, uuid.UUID, int, int) (*PartnerAuditLogList, error) {
	return &PartnerAuditLogList{}, nil
}

func (s *partnerRepoStub) Create(_ context.Context, organizationID uuid.UUID, input *Partner, ruleAccess PartnerSettlementRuleWriteAccess, audit *AuditEvent) (*Partner, error) {
	s.created = input
	input.ID = uuid.New()
	input.OrganizationID = organizationID
	audit.ResourceID = input.ID.String()
	audit.Details["partner.id"] = input.ID.String()
	s.auditEvent = audit
	return input, nil
}

func (s *partnerRepoStub) Update(_ context.Context, organizationID, id uuid.UUID, input PartnerUpdateInput, ruleAccess PartnerSettlementRuleWriteAccess, audit *AuditEvent) (*PartnerUpdateResult, error) {
	s.updated = input.Partner
	s.auditEvent = audit
	if s.updateResult != nil {
		return s.updateResult, nil
	}
	input.ID = id
	input.OrganizationID = organizationID
	return &PartnerUpdateResult{Partner: input.Partner}, nil
}

func (s *partnerRepoStub) UpdateRoles(_ context.Context, organizationID, id uuid.UUID, roles []*PartnerRole, audit *AuditEvent) (*PartnerUpdateResult, error) {
	s.updatedRoles = roles
	s.auditEvent = audit
	if s.updateResult != nil {
		return s.updateResult, nil
	}
	return &PartnerUpdateResult{Partner: &Partner{ID: id, OrganizationID: organizationID, Roles: roles}}, nil
}

func (s *partnerRepoStub) SetPartnerRoleBlacklist(_ context.Context, organizationID, id uuid.UUID, input PartnerBlacklistUpdate, audit *AuditEvent) (*PartnerBlacklistResult, error) {
	s.blacklistInput = input
	s.auditEvent = audit
	if s.blacklistResult != nil {
		return s.blacklistResult, nil
	}
	return &PartnerBlacklistResult{Partner: &Partner{ID: id, OrganizationID: organizationID}}, nil
}

func (s *partnerRepoStub) Import(_ context.Context, _ uuid.UUID, batch PartnerImportInput, ruleAccess PartnerSettlementRuleWriteAccess, audit *AuditEvent) (*PartnerImportResult, error) {
	s.importedMode = batch.Mode
	s.importedItems = batch.Items
	s.auditEvent = audit
	return &PartnerImportResult{CreatedCount: len(batch.Items)}, nil
}

func TestPartnerCreateNormalizesAggregateAndAudits(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationID := uuid.New()
	actorID := uuid.New()

	created, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code:                    " acme ",
		LegalName:               "  上海   安可 物流有限公司 ",
		UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		RegisteredAddress:       " 上海市 ",
		Roles: []*PartnerRole{
			{Type: PartnerRoleCustomer, Enabled: true},
			{Type: PartnerRoleSupplier, Enabled: true},
		},
		Contacts:    []*PartnerContact{{Name: " 张三 ", Phone: " 13800000000 ", Email: "contact@example.com", IsPrimary: true}},
		Aliases:     []*PartnerAlias{{AliasName: " ACME  Logistics ", SortOrder: 1}},
		Assignments: testCustomerAssignments(actorID),
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if created.Code != "ACME" || created.LegalName != "上海   安可 物流有限公司" || created.NormalizedName != "上海 安可 物流有限公司" {
		t.Fatalf("normalized partner = %#v", created)
	}
	if created.RegisteredAddress != "上海市" || created.Contacts[0].Name != "张三" || created.Aliases[0].NormalizedAliasName != "ACME LOGISTICS" {
		t.Fatalf("normalized children = contacts %#v aliases %#v", created.Contacts, created.Aliases)
	}
	if repo.auditEvent == nil || repo.auditEvent.Action != "partner.create" || repo.auditEvent.ResourceType != "partner" || repo.auditEvent.ResourceID != created.ID.String() || repo.auditEvent.Details["roles"] != "customer:true,supplier:true" {
		t.Fatalf("audit event = %#v", repo.auditEvent)
	}
}

func TestPartnerListAuditLogsValidatesPagination(t *testing.T) {
	usecase := NewPartnerUsecase(&partnerRepoStub{})
	if _, err := usecase.ListAuditLogs(context.Background(), uuid.New(), uuid.New(), 0, 20); err != ErrPartnerInvalidArgument {
		t.Fatalf("invalid page error = %v, want ErrPartnerInvalidArgument", err)
	}
	if _, err := usecase.ListAuditLogs(context.Background(), uuid.New(), uuid.New(), 1, MaxListPageSize); err != nil {
		t.Fatalf("maximum page size error = %v, want nil", err)
	}
	if _, err := usecase.ListAuditLogs(context.Background(), uuid.New(), uuid.New(), 1, MaxListPageSize+1); err != ErrPartnerInvalidArgument {
		t.Fatalf("invalid page size error = %v, want ErrPartnerInvalidArgument", err)
	}
}

func TestPartnerCreateKeepsEmptyCode(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)

	created, err := usecase.Create(context.Background(), uuid.New(), uuid.New(), &Partner{
		LegalName:               "快捷新建往来单位",
		UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		Roles:                   []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Assignments:             testCustomerAssignments(uuid.New()),
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if created.Code != "" {
		t.Fatalf("code = %q, want empty（留空不自动生成）", created.Code)
	}
	if repo.auditEvent == nil || repo.auditEvent.Details["partner.code"] != "" {
		t.Fatalf("audit event = %#v", repo.auditEvent)
	}
}

type conflictPartnerRepoStub struct {
	partnerRepoStub
	createCalls int
	conflicts   int
	err         error
	codes       []string
}

func (s *conflictPartnerRepoStub) Create(ctx context.Context, organizationID uuid.UUID, input *Partner, ruleAccess PartnerSettlementRuleWriteAccess, audit *AuditEvent) (*Partner, error) {
	s.createCalls++
	s.codes = append(s.codes, input.Code)
	if s.err != nil {
		return nil, s.err
	}
	if s.createCalls <= s.conflicts {
		return nil, ErrPartnerCodeExists
	}
	return s.partnerRepoStub.Create(ctx, organizationID, input, ruleAccess, audit)
}

func TestPartnerCreateDoesNotRetryExplicitCodeConflict(t *testing.T) {
	repo := &conflictPartnerRepoStub{conflicts: 3}
	usecase := NewPartnerUsecase(repo)

	_, err := usecase.Create(context.Background(), uuid.New(), uuid.New(), &Partner{
		Code:                    "EXPLICIT",
		LegalName:               "显式编码冲突往来单位",
		UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		Roles:                   []*PartnerRole{{Type: PartnerRoleSupplier, Enabled: true}},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if !stderrors.Is(err, ErrPartnerCodeExists) {
		t.Fatalf("Create() error = %v, want ErrPartnerCodeExists", err)
	}
	if repo.createCalls != 1 {
		t.Fatalf("create calls = %d, want 1", repo.createCalls)
	}
}

func TestPartnerCreateDoesNotRetryOtherErrors(t *testing.T) {
	repoErr := stderrors.New("create failed")
	repo := &conflictPartnerRepoStub{err: repoErr}
	usecase := NewPartnerUsecase(repo)

	_, err := usecase.Create(context.Background(), uuid.New(), uuid.New(), &Partner{
		LegalName:               "仓储失败往来单位",
		UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		Roles:                   []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Assignments:             testCustomerAssignments(uuid.New()),
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if !stderrors.Is(err, repoErr) {
		t.Fatalf("Create() error = %v, want %v", err, repoErr)
	}
	if repo.createCalls != 1 {
		t.Fatalf("create calls = %d, want 1", repo.createCalls)
	}
}

func TestPartnerRejectsRoleAndPrimaryContactConflicts(t *testing.T) {
	usecase := NewPartnerUsecase(&partnerRepoStub{})
	organizationID := uuid.New()
	actorID := uuid.New()

	if _, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "P001", LegalName: "无角色公司",
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerRoleRequired {
		t.Fatalf("empty roles error = %v, want ErrPartnerRoleRequired", err)
	}
	if _, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "P002", LegalName: "重复角色公司",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}, {Type: PartnerRoleCustomer, Enabled: true}},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerInvalidRole {
		t.Fatalf("duplicate roles error = %v, want ErrPartnerInvalidRole", err)
	}
	if _, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "P003", LegalName: "多主联系人公司",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Contacts: []*PartnerContact{
			{Name: "张三", IsPrimary: true},
			{Name: "李四", IsPrimary: true},
		},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerPrimaryContactConflict {
		t.Fatalf("primary contacts error = %v, want ErrPartnerPrimaryContactConflict", err)
	}
}

func TestPartnerRejectsInvalidUSCCAndDuplicateAlias(t *testing.T) {
	usecase := NewPartnerUsecase(&partnerRepoStub{})
	organizationID := uuid.New()
	actorID := uuid.New()

	if _, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "P001", LegalName: "信用代码错误公司", UnifiedSocialCreditCode: "123",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerInvalidArgument {
		t.Fatalf("invalid USCC error = %v, want ErrPartnerInvalidArgument", err)
	}
	if _, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "P002", LegalName: "重复别名公司",
		Roles:   []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Aliases: []*PartnerAlias{{AliasName: "Acme Logistics"}, {AliasName: " acme   logistics "}},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerAliasExists {
		t.Fatalf("duplicate aliases error = %v, want ErrPartnerAliasExists", err)
	}
}

func TestPartnerCreateWithoutTaxIdentifier(t *testing.T) {
	usecase := NewPartnerUsecase(&partnerRepoStub{})
	organizationID := uuid.New()
	actorID := uuid.New()

	// 个人客户与境外主体没有统一社会信用代码，不填税号时也必须能建档。
	for _, roleType := range []PartnerRoleType{PartnerRoleCustomer, PartnerRoleSupplier, PartnerRoleForeignAgent} {
		var assignments []*PartnerAssignment
		if roleType == PartnerRoleCustomer {
			assignments = testCustomerAssignments(actorID)
		}
		if _, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
			Code: "NOTAX", LegalName: "无税号往来单位",
			Roles:       []*PartnerRole{{Type: roleType, Enabled: true}},
			Assignments: assignments,
		}, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != nil {
			t.Fatalf("role %s create without tax identifier error = %v", roleType, err)
		}
	}
}

func TestPartnerNormalizesProfileAndAssignments(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	userID := uuid.New()
	organizationID := uuid.New()

	created, err := usecase.Create(context.Background(), organizationID, userID, &Partner{
		Code: "CUSTOMER", LegalName: "境内客户", UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Profile: &PartnerProfile{
			NameEN: " ACME Logistics ", CountryCode: " cn ", ProvinceCode: "120000000000",
			DistrictCode: "120101000000", CustomerTypes: []PartnerCustomerType{PartnerCustomerDirect},
			BusinessTypes: []PartnerBusinessType{PartnerBusinessSE, PartnerBusinessAI},
		},
		Assignments: testCustomerAssignments(userID),
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if created.Profile == nil || created.Profile.NameEN != "ACME Logistics" || created.Profile.CountryCode != "CN" {
		t.Fatalf("normalized profile = %#v", created.Profile)
	}
	if created.Profile.ProvinceCode != "120000000000" || created.Profile.CityCode != "" || created.Profile.DistrictCode != "120101000000" {
		t.Fatalf("直辖市地址归一化错误: %#v", created.Profile)
	}
	if len(created.Assignments) != 4 || created.Assignments[1].Role != PartnerAssignmentSales || created.Assignments[3].Role != PartnerAssignmentCreator {
		t.Fatalf("normalized assignments = %#v", created.Assignments)
	}
}

func TestPartnerRejectsInvalidProfileAndAssignments(t *testing.T) {
	usecase := NewPartnerUsecase(&partnerRepoStub{})
	organizationID := uuid.New()
	actorID := uuid.New()
	base := Partner{
		Code: "CUSTOMER", LegalName: "境内客户", UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
	}

	invalidProfiles := []*PartnerProfile{
		{CountryCode: "US", ProvinceCode: "310000000000"},
		{CountryCode: "CN", CityCode: "310100000000"},
		{CountryCode: "CN", DistrictCode: "120101000000"},
		{CountryCode: "CN", ProvinceCode: "310000"},
		{CountryCode: "CN", CustomerTypes: []PartnerCustomerType{PartnerCustomerDirect, PartnerCustomerDirect}},
		{CountryCode: "CN", BusinessTypes: []PartnerBusinessType{"OCEAN"}},
	}
	for index, profile := range invalidProfiles {
		input := base
		input.Profile = profile
		if _, err := usecase.Create(context.Background(), organizationID, actorID, &input, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerInvalidArgument {
			t.Fatalf("invalid profile %d error = %v, want ErrPartnerInvalidArgument", index, err)
		}
	}

	input := base
	input.Assignments = []*PartnerAssignment{
		{Role: PartnerAssignmentSales, UserID: uuid.New(), OrganizationID: organizationID},
		{Role: PartnerAssignmentSales, UserID: uuid.New(), OrganizationID: organizationID},
	}
	if _, err := usecase.Create(context.Background(), organizationID, actorID, &input, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerInvalidArgument {
		t.Fatalf("duplicate assignment role error = %v, want ErrPartnerInvalidArgument", err)
	}

	input.Assignments = []*PartnerAssignment{{Role: PartnerAssignmentCreator, UserID: actorID, OrganizationID: organizationID}}
	if _, err := usecase.Create(context.Background(), organizationID, actorID, &input, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerInvalidArgument {
		t.Fatalf("client creator assignment error = %v, want ErrPartnerInvalidArgument", err)
	}
}

func TestPartnerAllowsTwoInternalContacts(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationID := uuid.New()
	actorID := uuid.New()
	input := &Partner{
		Code: "CUSTOMER", LegalName: "境内客户", UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Assignments: append([]*PartnerAssignment{
			{Role: PartnerAssignmentInternalContact, UserID: uuid.New(), OrganizationID: organizationID},
			{Role: PartnerAssignmentInternalContact, UserID: uuid.New(), OrganizationID: organizationID},
		}, testCustomerAssignments(actorID)...),
	}
	created, err := usecase.Create(context.Background(), organizationID, actorID, input, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if created.Assignments[0].SortOrder != 1 || created.Assignments[1].SortOrder != 2 {
		t.Fatalf("internal contact sort orders = %d, %d", created.Assignments[0].SortOrder, created.Assignments[1].SortOrder)
	}

	input.Assignments = append(input.Assignments, &PartnerAssignment{
		Role: PartnerAssignmentInternalContact, UserID: uuid.New(), OrganizationID: organizationID,
	})
	if _, err := usecase.Create(context.Background(), organizationID, actorID, input, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerInvalidArgument {
		t.Fatalf("third internal contact error = %v, want ErrPartnerInvalidArgument", err)
	}
}

func TestPartnerCreateRejectsMissingCustomerAssignments(t *testing.T) {
	staff := testCustomerAssignments(uuid.New())
	for _, tc := range []struct {
		name        string
		assignments []*PartnerAssignment
		message     string
	}{
		{name: "缺一岗", assignments: staff[:2], message: "客户档案缺少客服人员，请补全后再保存"},
		{name: "缺两岗", assignments: staff[1:2], message: "客户档案缺少操作、客服人员，请补全后再保存"},
		{name: "缺三岗", message: "客户档案缺少操作、业务、客服人员，请补全后再保存"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &partnerRepoStub{}
			_, err := NewPartnerUsecase(repo).Create(t.Context(), uuid.New(), uuid.New(), &Partner{
				LegalName:   "缺岗客户",
				Roles:       []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
				Assignments: tc.assignments,
			}, PartnerSettlementRuleWriteAccess{})
			if !stderrors.Is(err, ErrPartnerCustomerStaffRequired) {
				t.Fatalf("应返回客户缺岗错误，实际: %v", err)
			}
			if got := kerrors.FromError(err); got.Code != 400 || got.Reason != PartnerCustomerStaffRequiredReason || got.Message != tc.message {
				t.Fatalf("客户缺岗错误 = %v，期望消息 %q", got, tc.message)
			}
			if repo.created != nil {
				t.Fatal("缺岗客户不应进入仓储")
			}
		})
	}
}

func TestPartnerAllowsSameUserAcrossBusinessRoles(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationID := uuid.New()
	actorID := uuid.New()
	userID := uuid.New()
	created, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "CUSTOMER", LegalName: "多岗位客户",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Assignments: []*PartnerAssignment{
			{Role: PartnerAssignmentSales, UserID: userID},
			{Role: PartnerAssignmentOperator, UserID: userID},
			{Role: PartnerAssignmentCustomerService, UserID: userID},
		},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("同一人员兼任销售、操作、客服应允许: %v", err)
	}
	if len(created.Assignments) != 4 { // 三个业务岗位 + 系统创建人
		t.Fatalf("责任人员数量 = %d, want 4", len(created.Assignments))
	}

	_, err = usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "CUSTOMER", LegalName: "同岗重复客户",
		Roles: []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Assignments: []*PartnerAssignment{
			{Role: PartnerAssignmentSales, UserID: userID},
			{Role: PartnerAssignmentSales, UserID: userID},
		},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != ErrPartnerInvalidArgument {
		t.Fatalf("同一人员重复担任销售应拒绝，实际: %v", err)
	}
	_, err = normalizePartnerAssignments([]*PartnerAssignment{
		{Role: PartnerAssignmentInternalContact, UserID: userID},
		{Role: PartnerAssignmentInternalContact, UserID: userID},
	})
	if err != ErrPartnerInvalidArgument {
		t.Fatalf("关联人员两个位置不能重复选择同一人，实际: %v", err)
	}
}

func TestPartnerNormalizesRoleSettlementRule(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationID := uuid.New()
	actorID := uuid.New()
	creditCurrency := " cny "
	creditLimit := int64(50000000)

	created, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code: "CUSTOMER", LegalName: "境内客户", UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		Assignments: testCustomerAssignments(actorID),
		Roles: []*PartnerRole{{
			Type: PartnerRoleCustomer, Enabled: true,
			SettlementRule: &PartnerSettlementRule{
				CreditLimitMinor: &creditLimit, CreditCurrency: &creditCurrency,
			},
		}},
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	rule := created.Roles[0].SettlementRule
	if rule == nil || rule.CreditCurrency == nil || *rule.CreditCurrency != "CNY" {
		t.Fatalf("normalized settlement rule = %#v", rule)
	}

	created.Roles[0].Type = PartnerRoleSupplier
	created.Assignments = nil
	if _, err := usecase.Create(context.Background(), organizationID, actorID, created, PartnerSettlementRuleWriteAccess{Create: true, Update: true}); err != ErrPartnerSettlementRuleInvalidArgument {
		t.Fatalf("非客户内嵌规则必须拒绝 = %v, want ErrPartnerSettlementRuleInvalidArgument", err)
	}
}

func TestPartnerSetPartnerRoleBlacklistValidatesRoleAndAudits(t *testing.T) {
	partnerID := uuid.New()
	organizationID := uuid.New()
	actorID := uuid.New()
	changedAt := time.Date(2026, time.August, 20, 8, 0, 0, 0, time.UTC)
	repo := &partnerRepoStub{blacklistResult: &PartnerBlacklistResult{
		Partner:               &Partner{ID: partnerID, OrganizationID: organizationID},
		PreviouslyBlacklisted: false,
	}}
	usecase := NewPartnerUsecase(repo)
	usecase.now = func() time.Time { return changedAt }

	if _, err := usecase.SetPartnerRoleBlacklist(context.Background(), organizationID, actorID, partnerID, "invalid", true, "严重违约"); err != ErrPartnerInvalidRole {
		t.Fatalf("invalid role error = %v, want ErrPartnerInvalidRole", err)
	}
	if _, err := usecase.SetPartnerRoleBlacklist(context.Background(), organizationID, actorID, partnerID, PartnerRoleCustomer, true, strings.Repeat("字", 501)); err != ErrPartnerBlacklistReasonTooLong {
		t.Fatalf("超长说明应被拒绝，实际为 %v", err)
	}
	updated, err := usecase.SetPartnerRoleBlacklist(context.Background(), organizationID, actorID, partnerID, PartnerRoleCustomer, true, "  严重违约  ")
	if err != nil {
		t.Fatalf("SetPartnerRoleBlacklist() error = %v", err)
	}
	if updated.ID != partnerID || repo.blacklistInput.RoleType != PartnerRoleCustomer || !repo.blacklistInput.Blacklisted || repo.blacklistInput.Reason != "严重违约" || repo.blacklistInput.ChangedAt != changedAt || repo.blacklistInput.ChangedBy != actorID {
		t.Fatalf("blacklist input = %#v, updated = %#v", repo.blacklistInput, updated)
	}
	if repo.auditEvent == nil || repo.auditEvent.Action != "partner.role_blacklist.set" || repo.auditEvent.Details["role_type"] != "customer" || repo.auditEvent.Details["reason"] != "严重违约" || repo.auditEvent.Details["blacklisted"] != "true" {
		t.Fatalf("audit event = %#v", repo.auditEvent)
	}
	for _, blacklisted := range []bool{true, false} {
		if _, err := usecase.SetPartnerRoleBlacklist(context.Background(), organizationID, actorID, partnerID, PartnerRoleCustomer, blacklisted, "   "); err != nil {
			t.Fatalf("无说明时仍应允许变更黑名单状态 %t: %v", blacklisted, err)
		}
		if repo.blacklistInput.Blacklisted != blacklisted || repo.blacklistInput.Reason != "" || repo.blacklistInput.ChangedBy != actorID || repo.blacklistInput.ChangedAt != changedAt {
			t.Fatalf("无说明操作仍需记录状态、操作人与时间: %+v", repo.blacklistInput)
		}
		if repo.auditEvent == nil || repo.auditEvent.Action != "partner.role_blacklist.set" || repo.auditEvent.Details["reason"] != "" {
			t.Fatalf("无说明操作仍需记录审计: %+v", repo.auditEvent)
		}
	}
}

func TestPartnerAssignmentFinanceAndDocumentRolesAreIndependent(t *testing.T) {
	if !PartnerAssignmentFinance.Valid() {
		t.Fatal("客户财务人员角色应当有效")
	}
	if !PartnerAssignmentDocument.Valid() {
		t.Fatal("客户单证人员角色应当有效")
	}
	if PartnerAssignmentFinance == PartnerAssignmentDocument {
		t.Fatal("客户财务人员与单证人员必须是独立角色")
	}
}

func TestFormatPartnerRolesAuditValueIsStable(t *testing.T) {
	roles := []*PartnerRole{
		{Type: PartnerRoleSupplier, Enabled: false},
		nil,
		{Type: PartnerRoleCustomer, Enabled: true},
	}

	if got, want := FormatPartnerRolesAuditValue(roles), "customer:true,supplier:false"; got != want {
		t.Fatalf("FormatPartnerRolesAuditValue() = %q, want %q", got, want)
	}
}

func TestPartnerCreateAndUpdatePreservesIsCasual(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationID := uuid.New()
	actorID := uuid.New()

	// 1. 创建散客
	created, err := usecase.Create(context.Background(), organizationID, actorID, &Partner{
		Code:                    "CASUAL01",
		LegalName:               "散客测试公司",
		UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		IsCasual:                true,
		Roles:                   []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Assignments:             testCustomerAssignments(actorID),
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Create() casual partner error = %v", err)
	}
	if !created.IsCasual || repo.created == nil || !repo.created.IsCasual {
		t.Fatalf("预期创建散客伙伴 IsCasual = true，实际 created=%v, repo.created=%v", created.IsCasual, repo.created.IsCasual)
	}

	// 2. 更新为正式伙伴（转正）
	updated, err := usecase.Update(context.Background(), organizationID, actorID, created.ID, PartnerUpdateInput{WriteIsCasual: true, Partner: &Partner{
		ID:                      created.ID,
		Code:                    "CASUAL01",
		LegalName:               "散客测试公司（已转正）",
		UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		IsCasual:                false,
		Roles:                   []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		Assignments:             testCustomerAssignments(actorID),
	}}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Update() partner error = %v", err)
	}
	if updated.IsCasual || repo.updated == nil || repo.updated.IsCasual {
		t.Fatalf("预期更新伙伴转正 IsCasual = false，实际 updated=%v, repo.updated=%v", updated.IsCasual, repo.updated.IsCasual)
	}
}

func TestPartnerImportForcesIsCasualFalse(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationID := uuid.New()
	actorID := uuid.New()

	items := []*Partner{
		{
			Code:                    "IMP01",
			LegalName:               "导入客户一",
			UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
			IsCasual:                true, // 试图导入为散客
			Roles:                   []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		},
		{
			Code:                    "IMP02",
			LegalName:               "导入客户二",
			UnifiedSocialCreditCode: "91310000MA1FL7A22Q",
			IsCasual:                false,
			Roles:                   []*PartnerRole{{Type: PartnerRoleCustomer, Enabled: true}},
		},
	}

	result, err := usecase.Import(context.Background(), organizationID, actorID, PartnerImportInput{
		Source: "test.xlsx",
		Mode:   PartnerImportCreateOnly,
		Items:  items,
	}, PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("Import() error = %v", err)
	}
	if result.CreatedCount != 2 {
		t.Fatalf("预期导入 2 条，实际=%d", result.CreatedCount)
	}
	if len(repo.importedItems) != 2 {
		t.Fatalf("预期传给 repo 的 items 数量为 2，实际=%d", len(repo.importedItems))
	}
	for i, item := range repo.importedItems {
		if item.IsCasual {
			t.Fatalf("第 %d 条导入项目 IsCasual 应被强制设为 false，实际为 true", i)
		}
	}
}

func TestPartnerListFiltersByIsCasual(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationIDs := []uuid.UUID{uuid.New()}

	// 1. 过滤散客
	isCasualTrue := true
	_, err := usecase.List(context.Background(), organizationIDs, PartnerListOptions{
		Page:     1,
		PageSize: 20,
		IsCasual: &isCasualTrue,
	})
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if repo.listOptions.IsCasual == nil || *repo.listOptions.IsCasual != true {
		t.Fatalf("预期传递给 repo 的 IsCasual 为 true，实际=%v", repo.listOptions.IsCasual)
	}

	// 2. 过滤正式伙伴
	isCasualFalse := false
	_, err = usecase.List(context.Background(), organizationIDs, PartnerListOptions{
		Page:     1,
		PageSize: 20,
		IsCasual: &isCasualFalse,
	})
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if repo.listOptions.IsCasual == nil || *repo.listOptions.IsCasual != false {
		t.Fatalf("预期传递给 repo 的 IsCasual 为 false，实际=%v", repo.listOptions.IsCasual)
	}

	// 3. 不带过滤
	_, err = usecase.List(context.Background(), organizationIDs, PartnerListOptions{
		Page:     1,
		PageSize: 20,
		IsCasual: nil,
	})
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if repo.listOptions.IsCasual != nil {
		t.Fatalf("预期传递给 repo 的 IsCasual 为 nil，实际=%v", repo.listOptions.IsCasual)
	}
}

func TestPartnerListFiltersByBlacklisted(t *testing.T) {
	repo := &partnerRepoStub{}
	usecase := NewPartnerUsecase(repo)
	organizationIDs := []uuid.UUID{uuid.New()}

	// 1. 过滤黑名单档案
	blacklistedTrue := true
	_, err := usecase.List(context.Background(), organizationIDs, PartnerListOptions{
		Page:        1,
		PageSize:    20,
		Role:        PartnerRoleCustomer,
		Blacklisted: &blacklistedTrue,
	})
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if repo.listOptions.Blacklisted == nil || *repo.listOptions.Blacklisted != true {
		t.Fatalf("预期传递给 repo 的 Blacklisted 为 true，实际=%v", repo.listOptions.Blacklisted)
	}

	// 2. 过滤未拉黑档案
	blacklistedFalse := false
	_, err = usecase.List(context.Background(), organizationIDs, PartnerListOptions{
		Page:        1,
		PageSize:    20,
		Role:        PartnerRoleCustomer,
		Blacklisted: &blacklistedFalse,
	})
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if repo.listOptions.Blacklisted == nil || *repo.listOptions.Blacklisted != false {
		t.Fatalf("预期传递给 repo 的 Blacklisted 为 false，实际=%v", repo.listOptions.Blacklisted)
	}

	// 3. 不带过滤
	_, err = usecase.List(context.Background(), organizationIDs, PartnerListOptions{
		Page:        1,
		PageSize:    20,
		Role:        PartnerRoleCustomer,
		Blacklisted: nil,
	})
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if repo.listOptions.Blacklisted != nil {
		t.Fatalf("预期传递给 repo 的 Blacklisted 为 nil，实际=%v", repo.listOptions.Blacklisted)
	}
}

var _ PartnerRepo = (*partnerRepoStub)(nil)

func TestPartnerUpdateRolesValidatesFinalSetAndAudits(t *testing.T) {
	organizationID, actorID, partnerID := uuid.New(), uuid.New(), uuid.New()
	for _, tc := range []struct {
		name  string
		roles []PartnerRoleType
		want  error
	}{
		{name: "空集合", want: ErrPartnerRoleRequired},
		{name: "非法身份", roles: []PartnerRoleType{"invalid"}, want: ErrPartnerInvalidRole},
		{name: "重复身份", roles: []PartnerRoleType{PartnerRoleCustomer, PartnerRoleCustomer}, want: ErrPartnerInvalidRole},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &partnerRepoStub{}
			_, err := NewPartnerUsecase(repo).UpdateRoles(t.Context(), organizationID, actorID, partnerID, tc.roles)
			if !stderrors.Is(err, tc.want) || repo.updatedRoles != nil {
				t.Fatalf("非法角色不能入仓: err=%v roles=%+v", err, repo.updatedRoles)
			}
		})
	}
	repo := &partnerRepoStub{}
	updated, err := NewPartnerUsecase(repo).UpdateRoles(t.Context(), organizationID, actorID, partnerID, []PartnerRoleType{PartnerRoleCustomer, PartnerRoleSupplier})
	if err != nil || updated.ID != partnerID || repo.updated != nil || len(repo.updatedRoles) != 2 {
		t.Fatalf("身份更新不能调用全量写入: updated=%+v err=%v", updated, err)
	}
	for _, role := range repo.updatedRoles {
		if !role.Enabled || role.SettlementRule != nil {
			t.Fatalf("角色专用输入只写启用身份: %+v", role)
		}
	}
	if repo.auditEvent.Action != "partner.roles.update" || repo.auditEvent.ResourceID != partnerID.String() || *repo.auditEvent.UserID != actorID || repo.auditEvent.Details["to_roles"] != "customer:true,supplier:true" {
		t.Fatalf("身份审计不完整: %+v", repo.auditEvent)
	}
}
