package biz

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type orderRepoStub struct {
	OrderRepo
	created                    *Order
	createdNumber              string
	createdAudit               *AuditEvent
	updatedAudit               *AuditEvent
	referenceCheck             *OrderReferenceCheck
	referenceMatch             *OrderReferenceMatch
	transitioned               *Order
	expectedVersion            uint64
	targetStatus               OrderFlowStatus
	statusEvent                *OrderStatusChangedEvent
	terminationExpectedVersion uint64
	terminationTarget          OrderTerminationStatus
	terminationType            *OrderTerminationType
	terminationReason          string
	terminationEvent           *OrderLifecycleChangedEvent
	closureReadiness           *OrderClosureReadiness
	closureExpectedVersion     uint64
	closureTarget              OrderClosureStatus
	closureReason              string
	closureEvent               *OrderLifecycleChangedEvent
	current                    *Order
	byIdempotencyKey           *Order
}

func (s *orderRepoStub) Get(context.Context, uuid.UUID, uuid.UUID) (*Order, error) {
	if s.current != nil {
		return s.current, nil
	}
	return nil, ErrOrderNotFound
}

func (s *orderRepoStub) FindAuthorized(context.Context, uuid.UUID, []OrderOrganizationScope) (*Order, error) {
	return nil, ErrOrderNotFound
}

func (s *orderRepoStub) List(_ context.Context, _ []OrderOrganizationScope, options OrderListOptions) (*OrderList, error) {
	return &OrderList{Page: options.Page, PageSize: options.PageSize}, nil
}

func (s *orderRepoStub) FindReferenceDuplicate(_ context.Context, _ uuid.UUID, check OrderReferenceCheck) (*OrderReferenceMatch, error) {
	s.referenceCheck = &check
	return s.referenceMatch, nil
}

func (s *orderRepoStub) ListPersonnelOptions(_ context.Context, _ uuid.UUID, options SelectorListOptions) (*PagedList[*OrderPersonnelOption], error) {
	return &PagedList[*OrderPersonnelOption]{Page: options.Page, PageSize: options.PageSize}, nil
}

func (s *orderRepoStub) ListSameBatchOrders(context.Context, uuid.UUID, uuid.UUID) ([]*SameBatchOrderSummary, error) {
	return nil, nil
}

func (s *orderRepoStub) GetByIdempotencyKey(context.Context, uuid.UUID, string) (*Order, error) {
	if s.byIdempotencyKey != nil {
		return s.byIdempotencyKey, nil
	}
	return nil, nil
}

func (s *orderRepoStub) Create(_ context.Context, organizationID, _ uuid.UUID, input *Order, audit *AuditEvent) (*Order, error) {
	number := "SE0007"
	s.created = input
	s.createdNumber = number
	s.createdAudit = audit
	input.ID = uuid.New()
	input.OrganizationID = organizationID
	input.OrderNo = number
	input.FlowStatus = OrderFlowDraft
	input.TerminationStatus = OrderTerminationActive
	input.ClosureStatus = OrderClosureOpen
	input.Version = 1
	return input, nil
}

func (s *orderRepoStub) UpdateDraft(_ context.Context, organizationID, id uuid.UUID, expectedVersion uint64, input *Order, audit *AuditEvent) (*Order, error) {
	s.updatedAudit = audit
	input.ID = id
	input.OrganizationID = organizationID
	input.Version = expectedVersion + 1
	return input, nil
}

func (s *orderRepoStub) TransitionStatus(_ context.Context, organizationID, id uuid.UUID, expectedVersion uint64, targetStatus OrderFlowStatus, _ string, _ uuid.UUID, event *OrderStatusChangedEvent) (*Order, error) {
	s.expectedVersion = expectedVersion
	s.targetStatus = targetStatus
	s.statusEvent = event
	s.transitioned = &Order{ID: id, OrganizationID: organizationID, FlowStatus: targetStatus, Version: expectedVersion + 1}
	return s.transitioned, nil
}

func (s *orderRepoStub) TransitionTermination(_ context.Context, organizationID, id uuid.UUID, expectedVersion uint64, target OrderTerminationStatus, terminationType *OrderTerminationType, reason string, _ uuid.UUID, event *OrderLifecycleChangedEvent) (*Order, error) {
	s.terminationExpectedVersion = expectedVersion
	s.terminationTarget = target
	s.terminationType = terminationType
	s.terminationReason = reason
	s.terminationEvent = event
	return &Order{ID: id, OrganizationID: organizationID, TerminationStatus: target, ClosureStatus: OrderClosureOpen, Version: expectedVersion + 1}, nil
}

func (s *orderRepoStub) ClosureReadiness(context.Context, uuid.UUID, uuid.UUID) (*OrderClosureReadiness, error) {
	if s.closureReadiness != nil {
		return s.closureReadiness, nil
	}
	return &OrderClosureReadiness{}, nil
}

func (s *orderRepoStub) TransitionClosure(_ context.Context, organizationID, id uuid.UUID, expectedVersion uint64, target OrderClosureStatus, reason string, _ uuid.UUID, event *OrderLifecycleChangedEvent) (*Order, error) {
	s.closureExpectedVersion = expectedVersion
	s.closureTarget = target
	s.closureReason = reason
	s.closureEvent = event
	return &Order{ID: id, OrganizationID: organizationID, ClosureStatus: target, Version: expectedVersion + 1}, nil
}

type seaMasterBillRepoStub struct {
	matchResult *SeaMasterBillMatchResult
	summaries   map[uuid.UUID]*SeaMasterBillSummary
}

func (s *seaMasterBillRepoStub) MatchCandidate(ctx context.Context, organizationID, issuerPartnerID uuid.UUID, normalizedMasterNo string, voyage *SeaTransportExecution, businessType OrderBusinessType) (*SeaMasterBillMatchResult, error) {
	if s.matchResult != nil {
		return s.matchResult, nil
	}
	return &SeaMasterBillMatchResult{Matched: false}, nil
}

func (s *seaMasterBillRepoStub) GetSummariesByOrderIDs(ctx context.Context, organizationID uuid.UUID, orderIDs []uuid.UUID) (map[uuid.UUID]*SeaMasterBillSummary, error) {
	if s.summaries != nil {
		return s.summaries, nil
	}
	return make(map[uuid.UUID]*SeaMasterBillSummary), nil
}

func TestOrderCreateBlocksExceededCustomerInInterventionMode(t *testing.T) {
	organizationID := uuid.Must(uuid.NewV7())
	exceededCustomerID := uuid.Must(uuid.NewV7())
	creditLimit := decimal.NewFromInt(100)
	creditControl := NewPartnerCreditUsecase(&partnerCreditRepoStub{summaries: map[uuid.UUID]*PartnerCreditSummary{
		exceededCustomerID: {PartnerID: exceededCustomerID, CreditLimitBase: &creditLimit, UnsettledReceivableBase: decimal.NewFromInt(200)},
	}}, NewFinanceCustomSettingUsecase(&interventionModeSettingRepo{allowSelection: false}))
	usecase := NewOrderUsecase(&orderRepoStub{}, &seaMasterBillRepoStub{}, nil, creditControl, nil)
	directMode := SeaDocumentStructureDirect
	commissionUserID := uuid.New()
	input := &Order{
		CustomerID: exceededCustomerID, BusinessType: OrderBusinessSE,
		ShippingLineID: &exceededCustomerID,
		TradeDirection: OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
		ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		PersonnelAssignments: []*OrderPersonnel{
			{UserID: commissionUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleSales},
			{UserID: commissionUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleOperator},
			{UserID: commissionUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleCustomerService},
		},
		SeaMasterBillInput: &SeaMasterBillInput{MasterNo: "COSCO123456"},
		SeaDocumentInput:   &SeaOrderDocumentInput{DocumentStructure: &directMode},
	}
	updateInput := *input
	updateInput.SeaDocumentInput = nil
	updateInput.ShipmentType = nil

	if _, err := usecase.Create(context.Background(), organizationID, uuid.New(), input); err != ErrPartnerCreditLimitExceeded {
		t.Fatalf("直接干预模式下超额委托客户应拒绝创建订单, got %v", err)
	}
	if _, err := usecase.UpdateDraft(context.Background(), organizationID, uuid.New(), uuid.New(), 1, &updateInput); err != ErrPartnerCreditLimitExceeded {
		t.Fatalf("直接干预模式下超额委托客户应拒绝更新草稿, got %v", err)
	}

	// 仅提醒模式（默认）下同一客户放行，行为与额度上线前一致。
	reminderUsecase := NewOrderUsecase(&orderRepoStub{}, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	if _, err := reminderUsecase.Create(context.Background(), organizationID, uuid.New(), input); err != nil {
		t.Fatalf("仅提醒模式下超额客户应放行: %v", err)
	}
}

func TestOrderCreateAudits(t *testing.T) {
	repo := &orderRepoStub{}
	usecase := NewOrderUsecase(repo, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	organizationID := uuid.New()
	actorID := uuid.New()
	customerID := uuid.New()
	shippingLineID := uuid.New()
	personnelUserID := uuid.New()
	directMode := SeaDocumentStructureDirect
	created, err := usecase.Create(context.Background(), organizationID, actorID, &Order{
		CustomerID: customerID, BusinessType: OrderBusinessSE,
		ShippingLineID: &shippingLineID,
		TradeDirection: OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
		ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		CargoCategoryIDs: []uuid.UUID{uuid.New()},
		PersonnelAssignments: []*OrderPersonnel{
			{UserID: personnelUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleSales},
			{UserID: personnelUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleOperator},
			{UserID: personnelUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleCustomerService},
		},
		SeaMasterBillInput: &SeaMasterBillInput{MasterNo: "COSCO123456"},
		SeaDocumentInput:   &SeaOrderDocumentInput{DocumentStructure: &directMode},
	})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if created.OrderNo != "SE0007" || repo.createdNumber != "SE0007" {
		t.Fatalf("created order = %#v", created)
	}
	if repo.createdAudit == nil || repo.createdAudit.Action != "order.create" {
		t.Fatalf("create audit = %#v", repo.createdAudit)
	}
	if len(repo.created.PersonnelAssignments) != 3 {
		t.Fatalf("personnel assignments = %#v", repo.created.PersonnelAssignments)
	}
	for _, assignment := range repo.created.PersonnelAssignments {
		if assignment.Notification == nil || assignment.Notification.RecipientUserID != personnelUserID {
			t.Fatalf("personnel notification = %#v", repo.created.PersonnelAssignments)
		}
	}
}

func TestOrderCreateAndUpdateAcceptFourBusinessDirections(t *testing.T) {
	for _, tc := range []struct {
		businessType OrderBusinessType
		direction    OrderTradeDirection
	}{
		{OrderBusinessSE, OrderTradeExport},
		{OrderBusinessSI, OrderTradeImport},
		{OrderBusinessAE, OrderTradeExport},
		{OrderBusinessAI, OrderTradeImport},
	} {
		t.Run(string(tc.businessType), func(t *testing.T) {
			organizationID, actorID := uuid.New(), uuid.New()
			input := &Order{
				CustomerID: uuid.New(), BusinessType: tc.businessType, TradeDirection: tc.direction,
				PaymentTerm: OrderPaymentPrepaid, ETD: "2026-12-01T00:00:00Z", ETA: "2026-12-02T00:00:00Z",
				PersonnelAssignments: []*OrderPersonnel{
					{UserID: actorID, OrganizationID: organizationID, Role: OrderPersonnelRoleSales},
					{UserID: actorID, OrganizationID: organizationID, Role: OrderPersonnelRoleOperator},
					{UserID: actorID, OrganizationID: organizationID, Role: OrderPersonnelRoleCustomerService},
				},
			}
			if tc.businessType.IsSea() {
				shippingLineID, mode := uuid.New(), SeaDocumentStructureDirect
				input.ShippingLineID = &shippingLineID
				input.SeaMasterBillInput = &SeaMasterBillInput{MasterNo: "COSCO123456"}
				input.SeaDocumentInput = &SeaOrderDocumentInput{DocumentStructure: &mode}
			} else {
				masterID := uuid.New()
				input.AirExportInput = &AirOrderInput{DocumentMode: "DIRECT", MasterWaybillID: &masterID, ExpectedMasterVersion: 1}
			}
			repo := &orderRepoStub{}
			uc := NewOrderUsecase(repo, nil, nil, newReminderModeCreditControl(), nil)
			created, err := uc.Create(t.Context(), organizationID, actorID, input)
			if err != nil || created.BusinessType != tc.businessType || created.TradeDirection != tc.direction {
				t.Fatalf("创建订单品类或方向错误: %#v, %v", created, err)
			}
			updateInput := *input
			updateInput.SeaDocumentInput = nil
			updated, err := uc.UpdateDraft(t.Context(), organizationID, actorID, created.ID, created.Version, &updateInput)
			if err != nil || updated.BusinessType != tc.businessType || updated.TradeDirection != tc.direction || repo.updatedAudit == nil {
				t.Fatalf("保存订单品类或方向错误: %#v, %v", updated, err)
			}
		})
	}
}

func TestOrderCreateAndUpdateRejectInvalidBusinessDirections(t *testing.T) {
	const invalidArgument = "ORDER_INVALID_ARGUMENT"
	const unsupported = "ORDER_BUSINESS_UNSUPPORTED"
	const invalidType = "订单业务类型无效，请选择海运出口、海运进口、空运出口或空运进口"
	const invalidDirection = "订单贸易方向无效，请选择出口或进口"
	const mismatchedDirection = "订单业务类型与贸易方向不匹配，请为出口订单选择出口，为进口订单选择进口"
	for _, tc := range []struct {
		name         string
		businessType OrderBusinessType
		direction    OrderTradeDirection
		reason       string
		message      string
	}{
		{"陆运", OrderBusinessLand, OrderTradeExport, unsupported, "陆运（LAND）订单尚未开放"},
		{"铁路", OrderBusinessRail, OrderTradeImport, unsupported, "铁路（RAIL）订单尚未开放"},
		{"未知品类", "OTHER", OrderTradeExport, invalidArgument, invalidType},
		{"未指定品类", "", OrderTradeExport, invalidArgument, invalidType},
		{"未知方向", OrderBusinessSE, "DOMESTIC", invalidArgument, invalidDirection},
		{"未指定方向", OrderBusinessSI, "", invalidArgument, invalidDirection},
		{"海运出口填进口", OrderBusinessSE, OrderTradeImport, unsupported, mismatchedDirection},
		{"海运进口填出口", OrderBusinessSI, OrderTradeExport, unsupported, mismatchedDirection},
		{"空运出口填进口", OrderBusinessAE, OrderTradeImport, unsupported, mismatchedDirection},
		{"空运进口填出口", OrderBusinessAI, OrderTradeExport, unsupported, mismatchedDirection},
	} {
		t.Run(tc.name, func(t *testing.T) {
			organizationID, actorID := uuid.New(), uuid.New()
			input := &Order{CustomerID: uuid.New(), BusinessType: tc.businessType, TradeDirection: tc.direction, PaymentTerm: OrderPaymentPrepaid}
			uc := NewOrderUsecase(nil, nil, nil, nil, nil)
			_, createErr := uc.Create(t.Context(), organizationID, actorID, input)
			_, updateErr := uc.UpdateDraft(t.Context(), organizationID, actorID, uuid.New(), 1, input)
			for operation, err := range map[string]error{"创建": createErr, "保存": updateErr} {
				got := errors.FromError(err)
				if got == nil || got.Code != 400 || got.Reason != tc.reason || got.Message != tc.message {
					t.Errorf("%s应返回 400 %s %q，实际为 %v", operation, tc.reason, tc.message, err)
				}
			}
		})
	}
}

func TestOrderRejectsInvalidAggregateAndDraftRollback(t *testing.T) {
	usecase := NewOrderUsecase(&orderRepoStub{current: &Order{BusinessType: OrderBusinessSE, FlowStatus: OrderFlowBooked, TerminationStatus: OrderTerminationActive, ClosureStatus: OrderClosureOpen, Version: 1}}, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	organizationID := uuid.New()
	actorID := uuid.New()
	duplicateID := uuid.New()

	_, err := usecase.Create(context.Background(), organizationID, actorID, &Order{
		CustomerID: uuid.New(), BusinessType: OrderBusinessSE,
		TradeDirection: OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
		ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		PersonnelAssignments: []*OrderPersonnel{
			{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleSales},
			{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleOperator},
			{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleCustomerService},
		},
		CargoCategoryIDs:   []uuid.UUID{duplicateID, duplicateID},
		SeaMasterBillInput: &SeaMasterBillInput{MasterNo: "COSCO123456"},
	})
	if err != ErrOrderInvalidArgument {
		t.Fatalf("duplicate cargo categories error = %v, want ErrOrderInvalidArgument", err)
	}
	_, err = usecase.TransitionStatus(context.Background(), organizationID, actorID, uuid.New(), 1, OrderFlowDraft, "rollback")
	if err != ErrOrderStatusInvalid {
		t.Fatalf("draft rollback error = %v, want ErrOrderStatusInvalid", err)
	}
}

func TestOrderRejectsNegativeEntrustedCargoMeasurement(t *testing.T) {
	negative := -0.001
	input := &Order{
		CustomerID: uuid.New(), BusinessType: OrderBusinessSE,
		TradeDirection: OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
		ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		TotalGrossWeightKg: &negative,
	}
	if _, err := normalizeOrder(input, false); err != ErrOrderInvalidArgument {
		t.Fatalf("负数委托毛重 error = %v, want ErrOrderInvalidArgument", err)
	}
	input.TotalGrossWeightKg = nil
	input.TotalVolumeCbm = &negative
	if _, err := normalizeOrder(input, false); err != ErrOrderInvalidArgument {
		t.Fatalf("负数委托体积 error = %v, want ErrOrderInvalidArgument", err)
	}
}

func TestOrderNormalizesBusinessFieldsAndRequiresCompleteCargoValue(t *testing.T) {
	shippingLineID := uuid.New()
	input := &Order{
		CustomerID: uuid.New(), BusinessType: OrderBusinessSE,
		ShippingLineID:     &shippingLineID,
		SeaMasterBillInput: &SeaMasterBillInput{MasterNo: "COSCO123456"},
		TradeDirection:     OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
		ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		CustomerReferenceNo: "  CUST-001  ", InternalReferenceNo: "  INTERNAL-001  ", ContractNo: "  CONTRACT-001  ",
		CargoValue: "100000.25", CargoCurrency: " usd ", InsurancePremium: "100.50", InsuranceCurrency: " cny ",
		UNNumber: "1234", HazardClass: "3", FactoryName: "  测试工厂  ", CargoReadyAt: "2026-08-23T12:00:00+08:00", ReceivedAt: "2026-08-23T10:00:00+08:00",
	}
	normalized, err := normalizeOrder(input, false)
	if err != nil {
		t.Fatalf("normalizeOrder() error = %v", err)
	}
	if normalized.CustomerReferenceNo != "CUST-001" || normalized.InternalReferenceNo != "INTERNAL-001" || normalized.ContractNo != "CONTRACT-001" || normalized.CargoValue != "100000.25" || normalized.CargoCurrency != "USD" || normalized.InsurancePremium != "100.50" || normalized.InsuranceCurrency != "CNY" || normalized.UNNumber != "1234" || normalized.HazardClass != "3" || normalized.FactoryName != "测试工厂" || normalized.ReceivedAt != "2026-08-23T10:00:00+08:00" {
		t.Fatalf("normalized business fields = %#v", normalized)
	}

	invalidValues := []struct {
		value    string
		currency string
	}{
		{value: "100"},
		{currency: "USD"},
		{value: "-1", currency: "USD"},
		{value: "1.12345", currency: "USD"},
		{value: "100", currency: "US"},
	}
	for _, testCase := range invalidValues {
		invalid := *input
		invalid.CargoValue = testCase.value
		invalid.CargoCurrency = testCase.currency
		if _, err := normalizeOrder(&invalid, false); err != ErrOrderInvalidArgument {
			t.Fatalf("normalizeOrder(%q, %q) error = %v, want ErrOrderInvalidArgument", testCase.value, testCase.currency, err)
		}
	}

	invalidInsurance := *input
	invalidInsurance.InsuranceCurrency = ""
	if _, err := normalizeOrder(&invalidInsurance, false); err != ErrOrderInvalidArgument {
		t.Fatalf("incomplete insurance premium error = %v, want ErrOrderInvalidArgument", err)
	}
	invalidUNNumber := *input
	invalidUNNumber.UNNumber = "123"
	if _, err := normalizeOrder(&invalidUNNumber, false); err != ErrOrderInvalidArgument {
		t.Fatalf("invalid UN number error = %v, want ErrOrderInvalidArgument", err)
	}
}

func TestOrderNormalizesOneMasterWithMultipleHousesAndContainerRequests(t *testing.T) {
	shippingLineID := uuid.New()
	container20GP := uuid.New()
	container40HQ := uuid.New()
	releaseType := "ORIGINAL"
	input := &Order{
		CustomerID: uuid.New(), BusinessType: OrderBusinessSE,
		ShippingLineID:     &shippingLineID,
		SeaMasterBillInput: &SeaMasterBillInput{MasterNo: "COSCO123456"},
		TradeDirection:     OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
		ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		ShippingDocuments: []*OrderShippingDocument{
			{HouseNo: " HBL-001 ", ReleaseType: &releaseType},
			{HouseNo: " HBL-002 "},
		},
		ContainerRequests: []*OrderContainerRequest{
			{ContainerSpecID: container20GP, Quantity: 2},
			{ContainerSpecID: container40HQ, Quantity: 3},
		},
	}

	normalized, err := normalizeOrder(input, false)
	if err != nil {
		t.Fatalf("normalizeOrder() error = %v", err)
	}
	if normalized.ShippingDocuments[0].HouseNo != "HBL-001" || normalized.ShippingDocuments[1].HouseNo != "HBL-002" {
		t.Fatalf("normalized shipping documents = %#v", normalized.ShippingDocuments)
	}
	if stringPointerValue(normalized.ShippingDocuments[0].ReleaseType) != releaseType {
		t.Fatalf("normalized release type = %#v", normalized.ShippingDocuments)
	}

	duplicateHouse := *input
	duplicateHouse.ShippingDocuments = []*OrderShippingDocument{
		{HouseNo: "HBL-001"},
		{HouseNo: " hbl-001 "},
	}
	if _, err := normalizeOrder(&duplicateHouse, false); err != ErrOrderShippingDocumentExists {
		t.Fatalf("duplicate house error = %v, want ErrOrderShippingDocumentExists", err)
	}

	duplicateContainer := *input
	duplicateContainer.ContainerRequests = []*OrderContainerRequest{
		{ContainerSpecID: container20GP, Quantity: 1},
		{ContainerSpecID: container20GP, Quantity: 2},
	}
	if _, err := normalizeOrder(&duplicateContainer, false); err != ErrOrderInvalidArgument {
		t.Fatalf("duplicate container request error = %v, want ErrOrderInvalidArgument", err)
	}
}

func stringPointerValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func TestOrderBreakBulkRejectsContainerPlanAndVGM(t *testing.T) {
	breakBulk := OrderShipmentBreakBulk
	shippingLineID := uuid.New()
	base := Order{
		CustomerID: uuid.New(), BusinessType: OrderBusinessSE,
		ShippingLineID:     &shippingLineID,
		SeaMasterBillInput: &SeaMasterBillInput{MasterNo: "COSCO123456"},
		TradeDirection:     OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
		ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		ShipmentType: &breakBulk,
	}

	withContainerPlan := base
	withContainerPlan.ContainerRequests = []*OrderContainerRequest{{ContainerSpecID: uuid.New(), Quantity: 1}}
	if _, err := normalizeOrder(&withContainerPlan, false); err != ErrOrderInvalidArgument {
		t.Fatalf("散杂订单携带箱量计划 error = %v, want ErrOrderInvalidArgument", err)
	}

	withVGM := base
	withVGM.VGMCutoff = "2026-08-26T12:00:00+08:00"
	if _, err := normalizeOrder(&withVGM, false); err != ErrOrderInvalidArgument {
		t.Fatalf("散杂订单携带 VGM 截止时间 error = %v, want ErrOrderInvalidArgument", err)
	}

	if _, err := normalizeOrder(&base, false); err != nil {
		t.Fatalf("不含集装箱数据的散杂订单 error = %v", err)
	}
}

func TestOrderCheckReferenceNormalizesScopeAndReturnsMatch(t *testing.T) {
	organizationID := uuid.New()
	customerID := uuid.New()
	match := &OrderReferenceMatch{OrderID: uuid.New(), OrderNo: "SE0001"}
	repo := &orderRepoStub{referenceMatch: match}
	usecase := NewOrderUsecase(repo, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)

	result, err := usecase.CheckReference(context.Background(), organizationID, OrderReferenceCheck{
		ReferenceType: OrderReferenceCustomer,
		ReferenceNo:   "  Customer-001  ",
		CustomerID:    &customerID,
	})
	if err != nil {
		t.Fatalf("CheckReference() error = %v", err)
	}
	if result != match || repo.referenceCheck == nil || repo.referenceCheck.ReferenceNo != "Customer-001" || repo.referenceCheck.CustomerID == nil || *repo.referenceCheck.CustomerID != customerID {
		t.Fatalf("reference result = %#v, check = %#v", result, repo.referenceCheck)
	}

	_, err = usecase.CheckReference(context.Background(), organizationID, OrderReferenceCheck{
		ReferenceType: OrderReferenceCustomer,
		ReferenceNo:   "Customer-001",
	})
	if err != ErrOrderInvalidArgument {
		t.Fatalf("customer reference without customer error = %v, want ErrOrderInvalidArgument", err)
	}
}

func TestOrderTransitionValidatesEdgeAndAudits(t *testing.T) {
	repo := &orderRepoStub{current: &Order{BusinessType: OrderBusinessSE, FlowStatus: OrderFlowDraft, TerminationStatus: OrderTerminationActive, ClosureStatus: OrderClosureOpen, Version: 1}}
	usecase := NewOrderUsecase(repo, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	organizationID := uuid.New()
	actorID := uuid.New()
	id := uuid.New()

	updated, err := usecase.TransitionStatus(context.Background(), organizationID, actorID, id, 1, OrderFlowBooked, "  已订舱  ")
	if err != nil {
		t.Fatalf("TransitionStatus() error = %v", err)
	}
	if updated.FlowStatus != OrderFlowBooked || repo.expectedVersion != 1 || repo.targetStatus != OrderFlowBooked {
		t.Fatalf("transition result = %#v, version = %d, to = %s", updated, repo.expectedVersion, repo.targetStatus)
	}
	if repo.statusEvent == nil || repo.statusEvent.AuditEvent().Action != "order.flow.transition" || repo.statusEvent.ToStatus != OrderFlowBooked {
		t.Fatalf("status event = %#v", repo.statusEvent)
	}
}

func TestOrderAllowedTargetFlowStatusesFollowDomainState(t *testing.T) {
	order := &Order{
		BusinessType:      OrderBusinessSE,
		FlowStatus:        OrderFlowSpaceAllocated,
		TerminationStatus: OrderTerminationActive,
		ClosureStatus:     OrderClosureOpen,
	}
	targets := order.AllowedTargetFlowStatuses()
	want := []OrderFlowStatus{OrderFlowTruckingArranged, OrderFlowDocumentCutoff, OrderFlowCustomsDeclarationArranged, OrderFlowDocumentReleased}
	if len(targets) != len(want) {
		t.Fatalf("配舱后允许状态 = %v", targets)
	}
	for index, status := range want {
		if targets[index] != status {
			t.Fatalf("配舱后允许状态 = %v", targets)
		}
	}

	order.TerminationStatus = OrderTerminationTerminating
	if targets := order.AllowedTargetFlowStatuses(); len(targets) != 0 {
		t.Fatalf("终止中的订单不应允许主流程流转: %v", targets)
	}
}

func TestOrderTerminationTransitionRequiresReasonAndValidEdge(t *testing.T) {
	terminationType := OrderTerminationCustomsReturn
	repo := &orderRepoStub{current: &Order{BusinessType: OrderBusinessSE, FlowStatus: OrderFlowSpaceAllocated, TerminationStatus: OrderTerminationActive, ClosureStatus: OrderClosureOpen, Version: 4}}
	usecase := NewOrderUsecase(repo, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	organizationID := uuid.New()
	actorID := uuid.New()
	id := uuid.New()

	updated, err := usecase.TransitionTermination(context.Background(), organizationID, actorID, id, 4, OrderTerminationTerminating, &terminationType, "  海关要求退关  ")
	if err != nil {
		t.Fatalf("TransitionTermination() error = %v", err)
	}
	if updated.TerminationStatus != OrderTerminationTerminating || repo.terminationExpectedVersion != 4 || repo.terminationTarget != OrderTerminationTerminating || repo.terminationReason != "海关要求退关" || repo.terminationType == nil || *repo.terminationType != terminationType {
		t.Fatalf("termination result = %#v, repo = %#v", updated, repo)
	}
	if repo.terminationEvent == nil || repo.terminationEvent.AuditEvent().Action != "order.termination.transition" || repo.terminationEvent.FromStatus != string(OrderTerminationActive) {
		t.Fatalf("termination event = %#v", repo.terminationEvent)
	}

	_, err = usecase.TransitionTermination(context.Background(), organizationID, actorID, id, 4, OrderTerminationTerminated, &terminationType, "跳过处理中")
	if err != ErrOrderTerminationInvalid {
		t.Fatalf("direct termination error = %v, want ErrOrderTerminationInvalid", err)
	}
	_, err = usecase.TransitionTermination(context.Background(), organizationID, actorID, id, 4, OrderTerminationTerminating, &terminationType, " ")
	if err != ErrOrderTerminationInvalid {
		t.Fatalf("empty reason error = %v, want ErrOrderTerminationInvalid", err)
	}
}

func TestOrderClosureRequiresTerminalBusinessAndNoBlockers(t *testing.T) {
	organizationID := uuid.New()
	actorID := uuid.New()
	id := uuid.New()

	blockedCases := []struct {
		name      string
		readiness *OrderClosureReadiness
		message   string
	}{
		{name: "存在活动异常", readiness: &OrderClosureReadiness{FlowStatus: OrderFlowDocumentReleased, TerminationStatus: OrderTerminationActive, ClosureStatus: OrderClosureOpen, HasActiveException: true}, message: "存在未处理的订单异常，请先处理异常后再完结"},
		{name: "草稿存在活动异常", readiness: &OrderClosureReadiness{FlowStatus: OrderFlowDraft, TerminationStatus: OrderTerminationActive, ClosureStatus: OrderClosureOpen, HasActiveException: true}, message: "存在未处理的订单异常，请先处理异常后再完结"},
	}
	for _, testCase := range blockedCases {
		t.Run(testCase.name, func(t *testing.T) {
			repo := &orderRepoStub{closureReadiness: testCase.readiness}
			usecase := NewOrderUsecase(repo, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
			_, err := usecase.TransitionClosure(context.Background(), organizationID, actorID, id, 8, OrderClosureClosed, "确认完结")
			detail := errors.FromError(err)
			if detail.Code != 409 || detail.Reason != ErrOrderClosureBlocked.Reason || detail.Message != testCase.message || repo.closureEvent != nil {
				t.Fatalf("完结应返回具体原因且不写入: err=%v event=%v", err, repo.closureEvent)
			}
		})
	}

	repo := &orderRepoStub{closureReadiness: &OrderClosureReadiness{FlowStatus: OrderFlowSpaceAllocated, TerminationStatus: OrderTerminationTerminated, ClosureStatus: OrderClosureOpen}}
	usecase := NewOrderUsecase(repo, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	updated, err := usecase.TransitionClosure(context.Background(), organizationID, actorID, id, 8, OrderClosureClosed, "  退关费用已处理  ")
	if err != nil {
		t.Fatalf("terminated order closure error = %v", err)
	}
	if updated.ClosureStatus != OrderClosureClosed || repo.closureExpectedVersion != 8 || repo.closureTarget != OrderClosureClosed || repo.closureReason != "退关费用已处理" {
		t.Fatalf("closure result = %#v, repo = %#v", updated, repo)
	}
	if repo.closureEvent == nil || repo.closureEvent.AuditEvent().Action != "order.closure.transition" || repo.closureEvent.FromStatus != string(OrderClosureOpen) {
		t.Fatalf("closure event = %#v", repo.closureEvent)
	}
}

func TestOrderClosureReasonOptional(t *testing.T) {
	for _, tc := range []struct {
		name    string
		target  OrderClosureStatus
		reason  string
		wantErr bool
	}{
		{"完结可不填原因", OrderClosureClosed, "", false},
		{"完结纯空格视为未填", OrderClosureClosed, "  ", false},
		{"重开可不填原因", OrderClosureOpen, "", false},
		{"重开纯空格视为未填", OrderClosureOpen, "  ", false},
		{"完结原因不得超过五百字", OrderClosureClosed, strings.Repeat("原", 501), true},
		{"重开原因不得超过五百字", OrderClosureOpen, strings.Repeat("原", 501), true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			current := OrderClosureOpen
			if tc.target == OrderClosureOpen {
				current = OrderClosureClosed
			}
			repo := &orderRepoStub{closureReadiness: &OrderClosureReadiness{FlowStatus: OrderFlowDocumentReleased, TerminationStatus: OrderTerminationActive, ClosureStatus: current}}
			uc := NewOrderUsecase(repo, nil, nil, nil, nil)
			_, err := uc.TransitionClosure(context.Background(), uuid.New(), uuid.New(), uuid.New(), 1, tc.target, tc.reason)
			if tc.wantErr {
				if err != ErrOrderClosureInvalid || repo.closureEvent != nil {
					t.Fatalf("原因不合法必须拒绝写入: err=%v event=%v", err, repo.closureEvent)
				}
			} else if err != nil || repo.closureEvent == nil || repo.closureReason != "" {
				t.Fatalf("空原因完结或重开应成功并记录事件: err=%v repo=%#v", err, repo)
			}
		})
	}
}

func TestOrderClosurePendingSupplement(t *testing.T) {
	readiness := &OrderClosureReadiness{FlowStatus: OrderFlowDocumentReleased, TerminationStatus: OrderTerminationActive, ClosureStatus: OrderClosureOpen, HasPendingFeeSupplement: true}
	repo := &orderRepoStub{closureReadiness: readiness}
	usecase := NewOrderUsecase(repo, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	organizationID, actorID, id := uuid.New(), uuid.New(), uuid.New()
	_, err := usecase.TransitionClosure(context.Background(), organizationID, actorID, id, 8, OrderClosureClosed, "确认完结")
	detail := errors.FromError(err)
	if detail.Code != 409 || detail.Reason != "ORDER_CLOSURE_BLOCKED" || detail.Message != "存在待审费用变更，请先处理后再完结" || repo.closureEvent != nil {
		t.Fatalf("待审补录必须拒绝完结且不调用写入: err=%v event=%v", err, repo.closureEvent)
	}
	if ErrOrderClosureBlocked.Message != "订单尚未满足完结条件" {
		t.Fatal("具体原因不得修改共享错误")
	}
	readiness.HasPendingFeeSupplement = false
	if _, err := usecase.TransitionClosure(context.Background(), organizationID, actorID, id, 8, OrderClosureClosed, "补录已处理"); err != nil {
		t.Fatalf("清理待审后应可完结: %v", err)
	}
	readiness.ClosureStatus = OrderClosureClosed
	readiness.HasPendingFeeSupplement = true
	if _, err := usecase.TransitionClosure(context.Background(), organizationID, actorID, id, 9, OrderClosureOpen, "重新办理业务"); err != nil {
		t.Fatalf("重开不检查待审: %v", err)
	}
}

func TestOrderStatusChangedEventFields(t *testing.T) {
	organizationID := uuid.New()
	actorID := uuid.New()
	id := uuid.New()

	event := &OrderStatusChangedEvent{
		OrganizationID: organizationID,
		OrderID:        id,
		ActorID:        actorID,
		FromStatus:     OrderFlowBooked,
		ToStatus:       OrderFlowSpaceAllocated,
		OccurredAt:     time.Now().UTC(),
	}
	auditEvent := event.AuditEvent()
	if auditEvent.Action != "order.flow.transition" ||
		auditEvent.OrganizationID == nil || *auditEvent.OrganizationID != organizationID ||
		auditEvent.UserID == nil || *auditEvent.UserID != actorID ||
		auditEvent.Details["order.id"] != id.String() ||
		auditEvent.Details["from_status"] != "BOOKED" ||
		auditEvent.Details["to_status"] != "SPACE_ALLOCATED" {
		t.Fatalf("audit event = %#v", auditEvent)
	}
}

func TestValidateAndNormalizeSeaMasterNo(t *testing.T) {
	res, err := ValidateAndNormalizeSeaMasterNo("cosco123456")
	if err != nil || res != "COSCO123456" {
		t.Fatalf("expected COSCO123456, got %s, err = %v", res, err)
	}

	res, err = ValidateAndNormalizeSeaMasterNo("MAEU123456789")
	if err != nil || res != "MAEU123456789" {
		t.Fatalf("expected MAEU123456789, got %s, err = %v", res, err)
	}

	invalidCases := []string{
		" COSCO123456",
		"COSCO123456 ",
		"COSCO 123456",
		"COSCO-123456",
		"COSCO/123456",
		"",
	}
	for _, c := range invalidCases {
		if _, err := ValidateAndNormalizeSeaMasterNo(c); err == nil {
			t.Fatalf("expected error for invalid masterNo %q, got nil", c)
		}
	}
}

func TestCheckSeaVoyageConflicts(t *testing.T) {
	carrier1 := uuid.New()
	carrier2 := uuid.New()
	pol1 := uuid.New()
	pol2 := uuid.New()
	pod1 := uuid.New()
	pod2 := uuid.New()
	t1 := time.Date(2026, 9, 1, 0, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 9, 2, 0, 0, 0, 0, time.UTC)

	candidate := &SeaTransportExecution{
		ShippingLineID:      carrier1,
		OriginLocationID:    pol1,
		DischargeLocationID: pod1,
		VesselName:          "EVER GIVEN",
		VoyageNo:            "001W",
		ETD:                 &t1,
		ETA:                 &t1,
	}

	order := &SeaTransportExecution{
		ShippingLineID:      carrier1,
		OriginLocationID:    pol1,
		DischargeLocationID: pod1,
		VesselName:          "ever given",
		VoyageNo:            "001W",
		ETD:                 &t1,
		ETA:                 &t1,
	}
	conflicts := CheckSeaVoyageConflicts(candidate, order)
	if len(conflicts) != 0 {
		t.Fatalf("expected 0 conflicts, got %d", len(conflicts))
	}

	orderEmpty := &SeaTransportExecution{}
	conflicts = CheckSeaVoyageConflicts(candidate, orderEmpty)
	if len(conflicts) != 0 {
		t.Fatalf("expected 0 conflicts for empty order voyage, got %d", len(conflicts))
	}

	orderConflicting := &SeaTransportExecution{
		ShippingLineID:      carrier2,
		OriginLocationID:    pol2,
		DischargeLocationID: pod2,
		VesselName:          "CMA CGM MARCO POLO",
		VoyageNo:            "002E",
		ETD:                 &t2,
		ETA:                 &t2,
	}
	conflicts = CheckSeaVoyageConflicts(candidate, orderConflicting)
	if len(conflicts) != 7 {
		t.Fatalf("expected 7 conflicts, got %d: %#v", len(conflicts), conflicts)
	}

	// 同一瞬间以不同时区偏移表达（北京时间次日凌晨 vs UTC 前一日晚间）不得被
	// 判成不同自然日而产生假航程冲突——修复前该场景在 UTC 16:00–24:00 触发。
	sameInstantUTC := time.Date(2026, 9, 11, 16, 37, 34, 0, time.UTC)
	sameInstantShanghai := sameInstantUTC.In(time.FixedZone("CST", 8*3600))
	orderSameInstant := &SeaTransportExecution{
		ShippingLineID:      carrier1,
		OriginLocationID:    pol1,
		DischargeLocationID: pod1,
		VesselName:          "EVER GIVEN",
		VoyageNo:            "001W",
		ETD:                 &sameInstantUTC,
		ETA:                 &sameInstantUTC,
	}
	candidateShanghai := &SeaTransportExecution{
		ShippingLineID:      carrier1,
		OriginLocationID:    pol1,
		DischargeLocationID: pod1,
		VesselName:          "ever given",
		VoyageNo:            "001W",
		ETD:                 &sameInstantShanghai,
		ETA:                 &sameInstantShanghai,
	}
	conflicts = CheckSeaVoyageConflicts(candidateShanghai, orderSameInstant)
	if len(conflicts) != 0 {
		t.Fatalf("同一瞬间不同时区偏移不得产生假冲突，got %d: %#v", len(conflicts), conflicts)
	}
}

func TestNormalizeOrderRequiresSEMasterBill(t *testing.T) {
	shippingLineID := uuid.New()
	organizationID := uuid.New()
	commissionUserID := uuid.New()
	input := &Order{
		CustomerID:     uuid.New(),
		BusinessType:   OrderBusinessSE,
		TradeDirection: OrderTradeExport,
		ETD:            "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		TradeTerm:   OrderTradeFOB,
		PaymentTerm: OrderPaymentPrepaid,
		PersonnelAssignments: []*OrderPersonnel{
			{UserID: commissionUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleSales},
			{UserID: commissionUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleOperator},
			{UserID: commissionUserID, OrganizationID: organizationID, Role: OrderPersonnelRoleCustomerService},
		},
	}
	if _, err := normalizeOrder(input, true); errors.Reason(err) != "SEA_MASTER_BILL_INVALID_ARGUMENT" {
		t.Fatalf("缺少船公司 error = %v, want SEA_MASTER_BILL_INVALID_ARGUMENT", err)
	}
	input.ShippingLineID = &shippingLineID
	if _, err := normalizeOrder(input, true); err == nil {
		t.Fatalf("expected error for missing SeaMasterBillInput on create, got nil")
	}

	input.SeaMasterBillInput = &SeaMasterBillInput{
		MasterNo: "COSCO123456",
	}
	directMode := SeaDocumentStructureDirect
	input.SeaDocumentInput = &SeaOrderDocumentInput{
		DocumentStructure: &directMode,
	}
	normalized, err := normalizeOrder(input, true)
	if err != nil {
		t.Fatalf("签发方省略时 normalizeOrder error = %v", err)
	}
	input.SeaMasterBillInput = &SeaMasterBillInput{
		MasterNo: "cosco123456",
	}
	normalized, err = normalizeOrder(input, true)
	if err != nil {
		t.Fatalf("normalizeOrder error = %v", err)
	}
	if normalized.SeaMasterBillInput.MasterNo != "COSCO123456" {
		t.Fatalf("expected normalized uppercase masterNo COSCO123456, got %s", normalized.SeaMasterBillInput.MasterNo)
	}

	contentOnly := *input
	contentOnly.SeaMasterBillInput = nil
	shipper := "测试发货人"
	expectedMBLVersion := uint64(1)
	contentOnly.SeaDocumentInput = &SeaOrderDocumentInput{
		ExpectedMblVersion: &expectedMBLVersion,
		MasterBillContent:  &SeaBillContent{ShipperText: &shipper},
	}
	normalized, err = normalizeOrder(&contentOnly, false)
	if err != nil {
		t.Fatalf("只更新 MBL 内容时不应强制重复提交主单身份: %v", err)
	}
	if normalized.SeaMasterBillInput != nil {
		t.Fatalf("只更新 MBL 内容时不应合成主单身份: %#v", normalized.SeaMasterBillInput)
	}

	missingMaster := contentOnly
	missingMaster.SeaDocumentInput = nil
	if _, err := normalizeOrder(&missingMaster, false); errors.Reason(err) != "SEA_MASTER_BILL_INVALID_ARGUMENT" {
		t.Fatalf("普通 SE 更新缺少主单信息 error = %v, want SEA_MASTER_BILL_INVALID_ARGUMENT", err)
	}
}

var _ OrderRepo = (*orderRepoStub)(nil)
var _ SeaMasterBillRepo = (*seaMasterBillRepoStub)(nil)

func TestNewOrderCommissionPersonnelMissingListsOnlyMissingRoles(t *testing.T) {
	err := NewOrderCommissionPersonnelMissing([]OrderPersonnelRole{
		OrderPersonnelRoleCustomerService,
		OrderPersonnelRoleSales,
		OrderPersonnelRoleSales,
	})
	if err == nil || errors.Reason(err) != "ORDER_COMMISSION_PERSONNEL_MISSING" {
		t.Fatalf("缺岗错误码应为 ORDER_COMMISSION_PERSONNEL_MISSING，实际: %v", err)
	}
	if err == nil || !strings.Contains(err.Error(), "订单缺少销售、客服人员，请在内部信息区补全后再开单") || strings.Contains(err.Error(), "销售、销售") {
		t.Fatalf("缺岗提示应去重且按固定顺序展示，实际: %v", err)
	}
}

func TestNormalizeOrderRequiresCommissionPersonnelOnCreate(t *testing.T) {
	organizationID := uuid.New()
	commissionPersonnel := []*OrderPersonnel{
		{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleSales},
		{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleOperator},
		{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleCustomerService},
	}
	buildInput := func(personnel []*OrderPersonnel) *Order {
		shippingLineID := uuid.New()
		directMode := SeaDocumentStructureDirect
		return &Order{
			CustomerID: uuid.New(), BusinessType: OrderBusinessSE,
			ShippingLineID: &shippingLineID,
			TradeDirection: OrderTradeExport, TradeTerm: OrderTradeFOB, PaymentTerm: OrderPaymentPrepaid,
			ETD: "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
			PersonnelAssignments: personnel,
			SeaMasterBillInput:   &SeaMasterBillInput{MasterNo: "COSCO123456"},
			SeaDocumentInput:     &SeaOrderDocumentInput{DocumentStructure: &directMode},
		}
	}

	t.Run("创建缺全三岗按固定顺序列出", func(t *testing.T) {
		_, err := normalizeOrder(buildInput(nil), true)
		if errors.Reason(err) != "ORDER_COMMISSION_PERSONNEL_MISSING" || !strings.Contains(err.Error(), "订单缺少销售、操作、客服人员，请在内部信息区补全后再开单") {
			t.Fatalf("创建缺三岗错误 = %v", err)
		}
	})
	t.Run("创建缺单岗仅列出缺失岗位", func(t *testing.T) {
		_, err := normalizeOrder(buildInput([]*OrderPersonnel{
			{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleSales},
			{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleOperator},
		}), true)
		if errors.Reason(err) != "ORDER_COMMISSION_PERSONNEL_MISSING" || !strings.Contains(err.Error(), "订单缺少客服人员") || strings.Contains(err.Error(), "销售") {
			t.Fatalf("创建缺客服错误 = %v", err)
		}
	})
	t.Run("三岗齐全创建通过", func(t *testing.T) {
		if _, err := normalizeOrder(buildInput(commissionPersonnel), true); err != nil {
			t.Fatalf("三岗齐全创建不应被拦截: %v", err)
		}
	})
	t.Run("创建者岗位不计入三岗", func(t *testing.T) {
		withCreator := append(append([]*OrderPersonnel{}, commissionPersonnel...),
			&OrderPersonnel{UserID: uuid.New(), OrganizationID: organizationID, Role: OrderPersonnelRoleCreator})
		// 创建人由服务端注入，请求携带 CREATOR 属于非法输入，应被既有参数校验拒绝
		// 而不是计入三岗覆盖。
		if _, err := normalizeOrder(buildInput(withCreator), true); err != ErrOrderInvalidArgument {
			t.Fatalf("请求携带 CREATOR 应返回 ErrOrderInvalidArgument，实际: %v", err)
		}
	})
	t.Run("草稿更新不施加三岗校验", func(t *testing.T) {
		input := buildInput(nil)
		input.SeaDocumentInput = nil
		if _, err := normalizeOrder(input, false); err != nil {
			t.Fatalf("草稿更新不携带人员不应被三岗校验拦截: %v", err)
		}
	})
}

func TestOrderListRejectsUnsupportedSort(t *testing.T) {
	usecase := NewOrderUsecase(&orderRepoStub{}, &seaMasterBillRepoStub{}, nil, newReminderModeCreditControl(), nil)
	scopes := []OrderOrganizationScope{{BusinessType: OrderBusinessSE, OrganizationIDs: []uuid.UUID{uuid.New()}}}
	for _, tc := range []struct {
		field, direction string
		valid            bool
	}{
		{"", "", true}, {"orderNo", "ascend", true}, {"createdAt", "descend", true}, {"etd", "ascend", true}, {"eta", "descend", true},
		{"customerName", "ascend", false}, {"createdAt", "asc", false}, {"created_at; DROP TABLE orders", "descend", false},
	} {
		_, err := usecase.List(context.Background(), scopes, OrderListOptions{Page: 1, PageSize: 20, BusinessType: OrderBusinessSE, SortBy: tc.field, SortOrder: tc.direction})
		if (err == nil) != tc.valid {
			t.Fatalf("排序 %q/%q: %v", tc.field, tc.direction, err)
		}
	}
}
