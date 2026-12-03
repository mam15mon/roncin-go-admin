package biz

import (
	"context"
	"time"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

const (
	ResultRoleOriginal = "ORIGINAL"
	ResultRoleCreated  = "CREATED"

	SplitTargetTypeCurrent   = "CURRENT"
	SplitTargetTypeCandidate = "CANDIDATE"
	SplitTargetTypeNew       = "NEW"

	ResponsibilityTypeCarrier      = "CARRIER"
	ResponsibilityTypeCustomer     = "CUSTOMER"
	ResponsibilityTypeCustoms      = "CUSTOMS"
	ResponsibilityTypeOwnCompany   = "OWN_COMPANY"
	ResponsibilityTypeForceMajeure = "FORCE_MAJEURE"
	ResponsibilityTypeOther        = "OTHER"

	EventTypeSplit        = "SPLIT"
	EventTypeReassignment = "REASSIGNMENT"
)

var (
	ErrSeaOrderSplitInvalidArgument            = errors.BadRequest("SEA_ORDER_SPLIT_INVALID_ARGUMENT", "拆票参数不合法")
	ErrSeaOrderSplitBlocked                    = errors.BadRequest("SEA_ORDER_SPLIT_BLOCKED", "当前操作票状态或财务事实不允许拆票")
	ErrSeaOrderSplitConservationFailed         = errors.BadRequest("SEA_ORDER_SPLIT_CONSERVATION_FAILED", "拆票数量守恒校验失败")
	ErrSeaOrderSplitEntityCrossesResults       = errors.BadRequest("SEA_ORDER_SPLIT_ENTITY_CROSSES_RESULTS", "分单或集装箱不可跨结果票分配")
	ErrSeaOrderSplitVersionConflict            = errors.Conflict("SEA_ORDER_SPLIT_VERSION_CONFLICT", "数据已被更新，请刷新后重试")
	ErrSeaOrderSplitIdempotencyConflict        = errors.Conflict("SEA_ORDER_SPLIT_IDEMPOTENCY_CONFLICT", "相同幂等键请求指纹冲突")
	ErrSeaOrderReassignmentInvalidArgument     = errors.BadRequest("SEA_ORDER_REASSIGNMENT_INVALID_ARGUMENT", "改配参数不合法")
	ErrSeaOrderReassignmentSharedAllocation    = errors.Conflict("SEA_ORDER_REASSIGNMENT_BLOCKED", "订单仍有共享箱分配，请先撤销共享箱确认并移除本票分配后再改配")
	ErrSeaOrderReassignmentBlocked             = errors.BadRequest("SEA_ORDER_REASSIGNMENT_BLOCKED", "当前操作票状态或财务事实不允许改配")
	ErrSeaOrderReassignmentTargetConflict      = errors.Conflict("SEA_ORDER_REASSIGNMENT_TARGET_CONFLICT", "目标 MBL 冲突或不可用")
	ErrSeaOrderReassignmentVersionConflict     = errors.Conflict("SEA_ORDER_REASSIGNMENT_VERSION_CONFLICT", "数据已被更新，请刷新后重试")
	ErrSeaOrderReassignmentIdempotencyConflict = errors.Conflict("SEA_ORDER_REASSIGNMENT_IDEMPOTENCY_CONFLICT", "相同幂等键请求指纹冲突")
	ErrSeaTransportExecutionNotFound           = errors.NotFound("SEA_TRANSPORT_EXECUTION_NOT_FOUND", "海运运输执行记录不存在")
	ErrSeaCargoAllocationNotFound              = errors.NotFound("SEA_CARGO_ALLOCATION_NOT_FOUND", "海运货物分配记录不存在")
)

type SeaOrderChangeActions struct {
	CanSplit               bool
	CanReassign            bool
	SplitBlockedReasons    []string
	ReassignBlockedReasons []string
}

type SeaOrderChangeEventSummary struct {
	ID                  uuid.UUID
	EventType           string // SPLIT | REASSIGNMENT
	CreatedAt           time.Time
	OperatorID          *uuid.UUID
	OperatorName        string
	NoteOrReason        string
	SplitSummary        *SeaOrderSplitEventSummary
	ReassignmentSummary *SeaOrderReassignmentEventSummary
}

type SeaOrderSplitEventSummary struct {
	SourceOrderID uuid.UUID
	SourceOrderNo string
	ResultCount   int32
	Results       []*SeaOrderSplitResultSummaryItem
}

type SeaOrderSplitResultSummaryItem struct {
	ResultRole    string
	OrderID       uuid.UUID
	OrderNo       string
	FinalMasterNo string
	PackageCount  int32
	GrossWeightKg decimal.Decimal
	VolumeCbm     decimal.Decimal
}

type SeaOrderReassignmentEventSummary struct {
	OrderID                uuid.UUID
	OrderNo                string
	PreviousMasterNo       string
	TargetMasterNo         string
	ResponsibilityType     string
	ResponsiblePartnerName string
	Reason                 string
	Confirmation           *SeaExternalConfirmation
}

type SeaOrderChangeEventDetail struct {
	ID                       uuid.UUID
	EventType                string
	CreatedAt                time.Time
	OperatorID               *uuid.UUID
	OperatorName             string
	NoteOrReason             string
	BeforeSnapshotJSON       string
	AfterSnapshotJSON        string
	ConservationSnapshotJSON string
	SplitSummary             *SeaOrderSplitEventSummary
	ReassignmentSummary      *SeaOrderReassignmentEventSummary
}

type SeaOrderChangeRepo interface {
	GetChangeActions(ctx context.Context, organizationID, orderID uuid.UUID) (*SeaOrderChangeActions, error)
	GetSplitContext(ctx context.Context, organizationID, orderID uuid.UUID) (*SeaOrderSplitContext, error)
	PreviewSplit(ctx context.Context, organizationID uuid.UUID, input *SeaOrderSplitInput) (*SeaOrderSplitPreview, error)
	ExecuteSplit(ctx context.Context, organizationID, actorID uuid.UUID, input *SeaOrderSplitInput, audit *AuditEvent) (*SeaOrderSplitEvent, error)
	GetSplitEventByIdempotencyKey(ctx context.Context, organizationID uuid.UUID, idempotencyKey string) (*SeaOrderSplitEvent, error)
	GetSplitEvent(ctx context.Context, organizationID, orderID, eventID uuid.UUID) (*SeaOrderSplitEvent, error)
	PreviewReassignment(ctx context.Context, organizationID uuid.UUID, input *SeaOrderReassignmentInput) (*SeaOrderReassignmentPreview, error)
	ExecuteReassignment(ctx context.Context, organizationID, actorID uuid.UUID, input *SeaOrderReassignmentInput, audit *AuditEvent) (*SeaOrderReassignmentEvent, error)
	GetReassignmentEventByIdempotencyKey(ctx context.Context, organizationID uuid.UUID, idempotencyKey string) (*SeaOrderReassignmentEvent, error)
	GetReassignmentEvent(ctx context.Context, organizationID, orderID, eventID uuid.UUID) (*SeaOrderReassignmentEvent, error)
	ListChangeEvents(ctx context.Context, organizationID, orderID uuid.UUID, page, pageSize int32) ([]*SeaOrderChangeEventSummary, int32, error)
	GetChangeEvent(ctx context.Context, organizationID, orderID, eventID uuid.UUID, eventType string) (*SeaOrderChangeEventDetail, error)
	PreviewTransportExecutionUpdate(ctx context.Context, organizationID uuid.UUID, input *SeaTransportExecutionUpdateCommand) (*SeaTransportExecutionUpdatePreview, error)
	ExecuteTransportExecutionUpdate(ctx context.Context, organizationID, actorID uuid.UUID, input *SeaTransportExecutionUpdateCommand, audit *AuditEvent) (*SeaTransportExecutionUpdateResult, error)
}

type SeaOrderChangeUsecase struct {
	repo       SeaOrderChangeRepo
	transactor Transactor
}

func NewSeaOrderChangeUsecase(repo SeaOrderChangeRepo, transactor Transactor) *SeaOrderChangeUsecase {
	return &SeaOrderChangeUsecase{
		repo:       repo,
		transactor: transactor,
	}
}

func (uc *SeaOrderChangeUsecase) GetChangeActions(ctx context.Context, organizationID, orderID uuid.UUID) (*SeaOrderChangeActions, error) {
	if organizationID == uuid.Nil || orderID == uuid.Nil {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	return uc.repo.GetChangeActions(ctx, organizationID, orderID)
}

func (uc *SeaOrderChangeUsecase) ListChangeEvents(ctx context.Context, organizationID, orderID uuid.UUID, page, pageSize int32) ([]*SeaOrderChangeEventSummary, int32, error) {
	if organizationID == uuid.Nil || orderID == uuid.Nil || !ValidListPagination(int(page), int(pageSize)) {
		return nil, 0, ErrSeaOrderSplitInvalidArgument
	}
	return uc.repo.ListChangeEvents(ctx, organizationID, orderID, page, pageSize)
}

func (uc *SeaOrderChangeUsecase) GetChangeEvent(ctx context.Context, organizationID, orderID, eventID uuid.UUID, eventType string) (*SeaOrderChangeEventDetail, error) {
	if organizationID == uuid.Nil || orderID == uuid.Nil || eventID == uuid.Nil {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	return uc.repo.GetChangeEvent(ctx, organizationID, orderID, eventID, eventType)
}

// FormatDecimal3 格式化 3 位小数
func FormatDecimal3(d decimal.Decimal) string {
	return d.StringFixed(3)
}

// FormatDecimal6 格式化 6 位小数
func FormatDecimal6(d decimal.Decimal) string {
	return d.StringFixed(6)
}

// FormatDecimal8 格式化 8 位小数
func FormatDecimal8(d decimal.Decimal) string {
	return d.StringFixed(8)
}

// MetadataError 返回携带结构化元数据的业务错误
func MetadataError(base *errors.Error, metadata map[string]string) *errors.Error {
	return base.WithMetadata(metadata)
}

type injectAuditFailureKey struct{}

// WithInjectedAuditFailure 用于集成测试中注入审计日志保存失败
func WithInjectedAuditFailure(ctx context.Context) context.Context {
	return context.WithValue(ctx, injectAuditFailureKey{}, true)
}

func isInjectedAuditFailure(ctx context.Context) bool {
	v, _ := ctx.Value(injectAuditFailureKey{}).(bool)
	return v
}
