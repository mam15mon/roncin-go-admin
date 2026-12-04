package biz

import (
	"context"
	"fmt"
	"strings"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
)

// NewOrderPartnerRoleBlacklisted 返回包含目标角色含义的开单门禁错误。
func NewOrderPartnerRoleBlacklisted(role PartnerRoleType) error {
	labels := map[PartnerRoleType]string{
		PartnerRoleCustomer:     "客户",
		PartnerRoleSupplier:     "供应商",
		PartnerRoleForeignAgent: "国外代理",
	}
	label := labels[role]
	if label == "" {
		label = "往来单位角色"
	}
	return errors.BadRequest("ORDER_PARTNER_ROLE_BLACKLISTED", fmt.Sprintf("所选%s已列入黑名单，不能新增业务关联", label))
}

// orderCommissionPersonnelRoleLabels 提成相关订单岗位的中文标签，用于开单缺岗
// 错误提示。
var orderCommissionPersonnelRoleLabels = map[OrderPersonnelRole]string{
	OrderPersonnelRoleSales:           "销售",
	OrderPersonnelRoleOperator:        "操作",
	OrderPersonnelRoleCustomerService: "客服",
}

// orderCommissionPersonnelRoleOrder 缺岗错误提示中岗位的固定展示顺序。
var orderCommissionPersonnelRoleOrder = []OrderPersonnelRole{
	OrderPersonnelRoleSales,
	OrderPersonnelRoleOperator,
	OrderPersonnelRoleCustomerService,
}

// NewOrderCommissionPersonnelMissing 构造开单缺岗错误：订单人员为提成归属的
// 唯一真相源，创建请求缺少销售/操作/客服任一岗位时拒绝创建订单，消息按固定
// 顺序列出实际缺失的岗位（去重）。
func NewOrderCommissionPersonnelMissing(missing []OrderPersonnelRole) error {
	missingSet := make(map[OrderPersonnelRole]struct{}, len(missing))
	for _, role := range missing {
		missingSet[role] = struct{}{}
	}
	labels := make([]string, 0, len(missingSet))
	for _, role := range orderCommissionPersonnelRoleOrder {
		if _, ok := missingSet[role]; ok {
			labels = append(labels, orderCommissionPersonnelRoleLabels[role])
		}
	}
	return errors.BadRequest("ORDER_COMMISSION_PERSONNEL_MISSING",
		"订单缺少"+strings.Join(labels, "、")+"人员，请在内部信息区补全后再开单")
}

// ErrOrderCustomerStaffMissing 客户档案未配齐业务/客服岗位：两岗以客户档案为
// 唯一真相且订单上必填，客户缺岗时创建与换客户均被拒绝。
var ErrOrderCustomerStaffMissing = errors.BadRequest("ORDER_CUSTOMER_STAFF_MISSING", "客户档案未配置业务/客服人员，请先维护客户档案后再开单")

var (
	ErrOrderNotFound            = errors.NotFound("ORDER_NOT_FOUND", "订单不存在")
	ErrOrderInvalidArgument     = errors.BadRequest("ORDER_INVALID_ARGUMENT", "订单字段不合法")
	ErrOrderPortInvalid         = errors.BadRequest("ORDER_INVALID_ARGUMENT", "港口不存在或已停用，请刷新后重新选择")
	ErrOrderAirportInvalid      = errors.BadRequest("ORDER_INVALID_ARGUMENT", "机场不存在或已停用，请刷新后重新选择")
	ErrOrderNumberExists        = errors.Conflict("ORDER_NUMBER_EXISTS", "订单编号已存在")
	ErrOrderCustomerInvalid     = errors.BadRequest("ORDER_CUSTOMER_INVALID", "订单客户必须是启用的客户角色")
	ErrOrderStatusInvalid       = errors.BadRequest("ORDER_STATUS_INVALID", "订单状态不合法")
	ErrOrderStatusConflict      = errors.Conflict("ORDER_STATUS_CONFLICT", "订单状态已被其他操作修改")
	ErrOrderBusinessUnsupported = errors.BadRequest("ORDER_BUSINESS_UNSUPPORTED", "当前订单类型不支持此操作")
	ErrOrderTerminationInvalid  = errors.BadRequest("ORDER_TERMINATION_INVALID", "订单终止状态流转不合法")
	ErrOrderClosureInvalid      = errors.BadRequest("ORDER_CLOSURE_INVALID", "订单完结状态流转不合法")
	ErrOrderClosureBlocked      = errors.Conflict("ORDER_CLOSURE_BLOCKED", "订单尚未满足完结条件")
	// 文案口径对齐建账幂等冲突（ErrFinanceBillIdempotencyConflict）。
	ErrOrderIdempotencyConflict = errors.Conflict("ORDER_IDEMPOTENCY_CONFLICT", "订单请求幂等键已被其他请求使用")
	// 内容写门禁专用：订单业务资料可编辑要求 termination_status=ACTIVE
	// 且未业务锁定；完结本身不冻结内容，生命周期命令不得复用这些错误。
	ErrOrderTerminationInProgress = errors.Conflict("ORDER_TERMINATION_IN_PROGRESS", "订单已进入终止流程，不允许修改业务数据")
	ErrOrderTerminated            = errors.Conflict("ORDER_TERMINATED", "订单已终止，不允许修改业务数据")

	ErrOrderBusinessTypeInvalid       = errors.BadRequest("ORDER_INVALID_ARGUMENT", "订单业务类型无效，请选择海运出口、海运进口、空运出口或空运进口")
	ErrOrderTradeDirectionInvalid     = errors.BadRequest("ORDER_INVALID_ARGUMENT", "订单贸易方向无效，请选择出口或进口")
	ErrOrderBusinessDirectionMismatch = errors.BadRequest("ORDER_BUSINESS_UNSUPPORTED", "订单业务类型与贸易方向不匹配，请为出口订单选择出口，为进口订单选择进口")
	ErrOrderBusinessTypeImmutable     = errors.BadRequest("ORDER_BUSINESS_UNSUPPORTED", "订单创建后不能修改业务类型")
)

// ValidateOrderWriteBusinessType 校验可开单和保存的品类，保留枚举的有效性由 Valid 判定。
func ValidateOrderWriteBusinessType(businessType OrderBusinessType) error {
	switch {
	case businessType.IsSea() || businessType.IsAir():
		return nil
	case businessType == OrderBusinessLand || businessType == OrderBusinessRail:
		return errors.BadRequest(ErrOrderBusinessUnsupported.Reason, businessType.DisplayName()+"订单尚未开放")
	default:
		return ErrOrderBusinessTypeInvalid
	}
}

// OrderUsecase 的领域错误与仓储接口集中在本文件；枚举与领域对象见
// order_types.go，查询、创建、订单更新用例见 order_usecase.go，状态流转
// 用例见 order_transition.go。
type OrderRepo interface {
	GetImportHandling(context.Context, uuid.UUID, uuid.UUID) (*OrderImportHandling, error)
	SaveImportHandling(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, uint64, *OrderImportHandling, string) (*OrderImportHandling, error)
	ListImportHandlingEvents(context.Context, uuid.UUID, uuid.UUID, int, int) ([]*ImportHandlingEvent, int, error)
	Get(context.Context, uuid.UUID, uuid.UUID) (*Order, error)
	FindAuthorized(context.Context, uuid.UUID, []OrderOrganizationScope) (*Order, error)
	List(context.Context, []OrderOrganizationScope, OrderListOptions) (*OrderList, error)
	Export(context.Context, []OrderOrganizationScope, OrderListOptions) (*OrderExport, error)
	FindReferenceDuplicate(context.Context, uuid.UUID, OrderReferenceCheck) (*OrderReferenceMatch, error)
	ListPersonnelOptions(context.Context, uuid.UUID, SelectorListOptions) (*PagedList[*OrderPersonnelOption], error)
	ListSameBatchOrders(context.Context, uuid.UUID, uuid.UUID) ([]*SameBatchOrderSummary, error)
	GetByIdempotencyKey(context.Context, uuid.UUID, string) (*Order, error)
	Create(context.Context, uuid.UUID, uuid.UUID, *Order, *AuditEvent) (*Order, error)
	UpdateDraft(context.Context, uuid.UUID, uuid.UUID, uint64, *Order, *AuditEvent) (*Order, error)
	DeleteDraft(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, uint64, string) error
	TransitionStatus(context.Context, uuid.UUID, uuid.UUID, uint64, OrderFlowStatus, string, uuid.UUID, *OrderStatusChangedEvent) (*Order, error)
	TransitionTermination(context.Context, uuid.UUID, uuid.UUID, uint64, OrderTerminationStatus, *OrderTerminationType, string, uuid.UUID, *OrderLifecycleChangedEvent) (*Order, error)
	ClosureReadiness(context.Context, uuid.UUID, uuid.UUID) (*OrderClosureReadiness, error)
	TransitionClosure(context.Context, uuid.UUID, uuid.UUID, uint64, OrderClosureStatus, string, uuid.UUID, *OrderLifecycleChangedEvent) (*Order, error)
}

// OrderOrganizationScope 把订单业务类型与该类型可访问的组织范围绑定，避免将
// 多个业务类型和组织集合分别合并后产生未授权的笛卡尔积。
type OrderOrganizationScope struct {
	BusinessType    OrderBusinessType
	OrganizationIDs []uuid.UUID
}

type OrderUsecase struct {
	repo              OrderRepo
	seaMasterBillRepo SeaMasterBillRepo
	seaDocumentRepo   SeaDocumentRepo
	creditControl     *PartnerCreditUsecase
	transactor        Transactor
}

func NewOrderUsecase(repo OrderRepo, seaMasterBillRepo SeaMasterBillRepo, seaDocumentRepo SeaDocumentRepo, creditControl *PartnerCreditUsecase, transactor Transactor) *OrderUsecase {
	return &OrderUsecase{repo: repo, seaMasterBillRepo: seaMasterBillRepo, seaDocumentRepo: seaDocumentRepo, creditControl: creditControl, transactor: transactor}
}
