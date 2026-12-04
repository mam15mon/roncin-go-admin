package biz

import (
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/access"
)

type OrderBusinessType string

const (
	OrderBusinessSE   OrderBusinessType = "SE"
	OrderBusinessSI   OrderBusinessType = "SI"
	OrderBusinessAE   OrderBusinessType = "AE"
	OrderBusinessAI   OrderBusinessType = "AI"
	OrderBusinessLand OrderBusinessType = "LAND"
	OrderBusinessRail OrderBusinessType = "RAIL"
)

func (v OrderBusinessType) Valid() bool {
	return v == OrderBusinessSE || v == OrderBusinessSI || v == OrderBusinessAE || v == OrderBusinessAI || v == OrderBusinessLand || v == OrderBusinessRail
}

// OrderBusinessTypeFromAccess 将权限业务类型转换为订单领域类型。
func OrderBusinessTypeFromAccess(value access.OrderBusinessType) (OrderBusinessType, bool) {
	switch value {
	case access.OrderBusinessSE:
		return OrderBusinessSE, true
	case access.OrderBusinessSI:
		return OrderBusinessSI, true
	case access.OrderBusinessAE:
		return OrderBusinessAE, true
	case access.OrderBusinessAI:
		return OrderBusinessAI, true
	case access.OrderBusinessLand:
		return OrderBusinessLand, true
	case access.OrderBusinessRail:
		return OrderBusinessRail, true
	default:
		return "", false
	}
}

// OrderBusinessTypeToAccess 将订单领域类型转换为权限业务类型。
func OrderBusinessTypeToAccess(value OrderBusinessType) (access.OrderBusinessType, bool) {
	switch value {
	case OrderBusinessSE:
		return access.OrderBusinessSE, true
	case OrderBusinessSI:
		return access.OrderBusinessSI, true
	case OrderBusinessAE:
		return access.OrderBusinessAE, true
	case OrderBusinessAI:
		return access.OrderBusinessAI, true
	case OrderBusinessLand:
		return access.OrderBusinessLand, true
	case OrderBusinessRail:
		return access.OrderBusinessRail, true
	default:
		return "", false
	}
}

// DisplayName 返回审批表单和审计中使用的稳定业务类型名称。
func (v OrderBusinessType) DisplayName() string {
	switch v {
	case OrderBusinessSE:
		return "海运出口（SE）"
	case OrderBusinessSI:
		return "海运进口（SI）"
	case OrderBusinessAE:
		return "空运出口（AE）"
	case OrderBusinessAI:
		return "空运进口（AI）"
	case OrderBusinessLand:
		return "陆运（LAND）"
	case OrderBusinessRail:
		return "铁路（RAIL）"
	default:
		return ""
	}
}

func (v OrderBusinessType) IsAir() bool { return v == OrderBusinessAE || v == OrderBusinessAI }

func (v OrderBusinessType) IsSea() bool    { return v == OrderBusinessSE || v == OrderBusinessSI }
func (v OrderBusinessType) IsImport() bool { return v == OrderBusinessSI || v == OrderBusinessAI }

type OrderFlowStatus string

const (
	OrderFlowImportNotApplicable        OrderFlowStatus = "IMPORT_NOT_APPLICABLE"
	OrderFlowImportNotStarted           OrderFlowStatus = "IMPORT_NOT_STARTED"
	OrderFlowImportInProgress           OrderFlowStatus = "IMPORT_IN_PROGRESS"
	OrderFlowImportCompleted            OrderFlowStatus = "IMPORT_COMPLETED"
	OrderFlowDraft                      OrderFlowStatus = "DRAFT"
	OrderFlowBooked                     OrderFlowStatus = "BOOKED"
	OrderFlowSpaceAllocated             OrderFlowStatus = "SPACE_ALLOCATED"
	OrderFlowTruckingArranged           OrderFlowStatus = "TRUCKING_ARRANGED"
	OrderFlowDocumentCutoff             OrderFlowStatus = "DOCUMENT_CUTOFF"
	OrderFlowCustomsDeclarationArranged OrderFlowStatus = "CUSTOMS_DECLARATION_ARRANGED"
	OrderFlowDocumentReleased           OrderFlowStatus = "DOCUMENT_RELEASED"
)

func (v OrderFlowStatus) Valid() bool {
	switch v {
	case OrderFlowImportNotApplicable, OrderFlowImportNotStarted, OrderFlowImportInProgress, OrderFlowImportCompleted, OrderFlowDraft, OrderFlowBooked, OrderFlowSpaceAllocated, OrderFlowTruckingArranged, OrderFlowDocumentCutoff, OrderFlowCustomsDeclarationArranged, OrderFlowDocumentReleased:
		return true
	default:
		return false
	}
}

type OrderTerminationStatus string

const (
	OrderTerminationActive      OrderTerminationStatus = "ACTIVE"
	OrderTerminationTerminating OrderTerminationStatus = "TERMINATING"
	OrderTerminationTerminated  OrderTerminationStatus = "TERMINATED"
)

func (v OrderTerminationStatus) Valid() bool {
	return v == OrderTerminationActive || v == OrderTerminationTerminating || v == OrderTerminationTerminated
}

type OrderTerminationType string

const (
	OrderTerminationCustomerCancel  OrderTerminationType = "CUSTOMER_CANCEL"
	OrderTerminationCarrierCancel   OrderTerminationType = "CARRIER_CANCEL"
	OrderTerminationCustomsReturn   OrderTerminationType = "CUSTOMS_RETURN"
	OrderTerminationOperationCancel OrderTerminationType = "OPERATION_CANCEL"
	OrderTerminationOther           OrderTerminationType = "OTHER"
)

func (v OrderTerminationType) Valid() bool {
	return v == OrderTerminationCustomerCancel || v == OrderTerminationCarrierCancel || v == OrderTerminationCustomsReturn || v == OrderTerminationOperationCancel || v == OrderTerminationOther
}

type OrderClosureStatus string

const (
	OrderClosureOpen   OrderClosureStatus = "OPEN"
	OrderClosureClosed OrderClosureStatus = "CLOSED"
)

func (v OrderClosureStatus) Valid() bool { return v == OrderClosureOpen || v == OrderClosureClosed }

type OrderAllowedAction string

const (
	OrderActionEdit                OrderAllowedAction = "EDIT"
	OrderActionDelete              OrderAllowedAction = "DELETE"
	OrderActionTransitionFlow      OrderAllowedAction = "TRANSITION_FLOW"
	OrderActionStartTermination    OrderAllowedAction = "START_TERMINATION"
	OrderActionCompleteTermination OrderAllowedAction = "COMPLETE_TERMINATION"
	OrderActionCancelTermination   OrderAllowedAction = "CANCEL_TERMINATION"
	OrderActionClose               OrderAllowedAction = "CLOSE"
	OrderActionReopen              OrderAllowedAction = "REOPEN"
)

type OrderTradeDirection string

const (
	OrderTradeExport OrderTradeDirection = "export"
	OrderTradeImport OrderTradeDirection = "import"
)

func (v OrderTradeDirection) Valid() bool { return v == OrderTradeExport || v == OrderTradeImport }

type OrderTradeTerm string

const (
	OrderTradeEXW OrderTradeTerm = "EXW"
	OrderTradeFCA OrderTradeTerm = "FCA"
	OrderTradeFOB OrderTradeTerm = "FOB"
	OrderTradeCFR OrderTradeTerm = "CFR"
	OrderTradeCIF OrderTradeTerm = "CIF"
	OrderTradeCPT OrderTradeTerm = "CPT"
	OrderTradeCIP OrderTradeTerm = "CIP"
	OrderTradeDAP OrderTradeTerm = "DAP"
	OrderTradeDPU OrderTradeTerm = "DPU"
	OrderTradeDDU OrderTradeTerm = "DDU"
	OrderTradeDDP OrderTradeTerm = "DDP"
	OrderTradeLDP OrderTradeTerm = "LDP"
)

func (v OrderTradeTerm) Valid() bool {
	switch v {
	case OrderTradeEXW, OrderTradeFCA, OrderTradeFOB, OrderTradeCFR, OrderTradeCIF, OrderTradeCPT, OrderTradeCIP, OrderTradeDAP, OrderTradeDPU, OrderTradeDDU, OrderTradeDDP, OrderTradeLDP:
		return true
	default:
		return false
	}
}

type OrderPaymentTerm string

const (
	OrderPaymentPrepaid OrderPaymentTerm = "PREPAID"
	OrderPaymentCollect OrderPaymentTerm = "COLLECT"
)

func (v OrderPaymentTerm) Valid() bool { return v == OrderPaymentPrepaid || v == OrderPaymentCollect }

type OrderShipmentType string

const (
	OrderShipmentFCL       OrderShipmentType = "FCL"
	OrderShipmentLCL       OrderShipmentType = "LCL"
	OrderShipmentBreakBulk OrderShipmentType = "BREAK_BULK"
)

func (v OrderShipmentType) Valid() bool {
	return v == OrderShipmentFCL || v == OrderShipmentLCL || v == OrderShipmentBreakBulk
}

type OrderContainerOwnership string

const (
	OrderContainerCOC OrderContainerOwnership = "COC"
	OrderContainerSOC OrderContainerOwnership = "SOC"
)

func (v OrderContainerOwnership) Valid() bool {
	return v == OrderContainerCOC || v == OrderContainerSOC
}

// OrderDangerousPackingGroup 危险品包装类别（IATA DGR）。空值兼「未填」与
// 「不适用」双语义：Class 1/2/7 没有包装类别，禁止做空值即必填的校验。
type OrderDangerousPackingGroup string

const (
	OrderDangerousPackingI   OrderDangerousPackingGroup = "PG_I"
	OrderDangerousPackingII  OrderDangerousPackingGroup = "PG_II"
	OrderDangerousPackingIII OrderDangerousPackingGroup = "PG_III"
)

func (v OrderDangerousPackingGroup) Valid() bool {
	return v == OrderDangerousPackingI || v == OrderDangerousPackingII || v == OrderDangerousPackingIII
}

type OrderReferenceType string

const (
	OrderReferenceCustomer OrderReferenceType = "customer"
	OrderReferenceInternal OrderReferenceType = "internal"
	OrderReferenceBooking  OrderReferenceType = "booking"
)

func (v OrderReferenceType) Valid() bool {
	return v == OrderReferenceCustomer || v == OrderReferenceInternal || v == OrderReferenceBooking
}

type OrderNumberFilterType string

const (
	OrderNumberFilterOrder              OrderNumberFilterType = "order"
	OrderNumberFilterMaster             OrderNumberFilterType = "master"
	OrderNumberFilterConsolidatedMaster OrderNumberFilterType = "consolidated_master"
	OrderNumberFilterCustomerReference  OrderNumberFilterType = "customer_reference"
	OrderNumberFilterBooking            OrderNumberFilterType = "booking"
)

func (v OrderNumberFilterType) Valid() bool {
	return v == OrderNumberFilterOrder || v == OrderNumberFilterMaster || v == OrderNumberFilterConsolidatedMaster ||
		v == OrderNumberFilterCustomerReference || v == OrderNumberFilterBooking
}

type OrderDateRange struct {
	From        *time.Time
	ToExclusive *time.Time
}

type OrderPersonnelFilter struct {
	UserID *uuid.UUID
}

// OrderStatusRecord 表达某个状态节点最近一次实际进入时的操作信息。
type OrderStatusRecord struct {
	Dimension    string
	Status       string
	OperatorName string
	ChangedAt    time.Time
	Reason       string
}

type Order struct {
	StatusRecords    []*OrderStatusRecord
	FeeReview        *OrderFeeReview
	ID               uuid.UUID
	OrganizationID   uuid.UUID
	OrganizationName string
	OrderNo          string
	CustomerID       uuid.UUID
	// 以下 *Name / *Branch 为用户可见展示投影，由仓储批量解析；缺失时为空字符串，
	// 前端不得把原始 ID 展示给用户（ID 仅在数据层隐式传递用于排障）。
	CustomerName            string
	OriginLocationName      string
	DestinationLocationName string
	DischargeLocationName   string
	TransitLocationName     string
	BookingAgentName        string
	ForeignAgentName        string
	ShippingAgentName       string
	OperatorName            string
	OperatorBranch          string
	SalesName               string
	SalesBranch             string
	CustomerServiceName     string
	ContainerNos            []string
	AttachmentCount         *int
	CreatorName             string
	ShippingLineName        string
	CustomerReferenceNo     string
	InternalReferenceNo     string
	ShipperShortName        string
	ConsigneeShortName      string
	ShippingLineID          *uuid.UUID
	BookingAgentID          *uuid.UUID
	ForeignAgentID          *uuid.UUID
	ShippingAgentID         *uuid.UUID
	ContractNo              string
	CargoValue              string
	CargoCurrency           string
	InsurancePremium        string
	InsuranceCurrency       string
	UNNumber                string
	HazardClass             string

	// 单证英文地点投影只取主数据英文名称。
	OriginLocationNameEn      string
	DestinationLocationNameEn string
	DischargeLocationNameEn   string

	// DangerousPackingGroup 为可选危险品包装类别；nil 表示未填或不适用
	// （Class 1/2/7 无包装类别），更新时 nil 走清空语义。
	DangerousPackingGroup *OrderDangerousPackingGroup
	FactoryName           string
	CargoReadyAt          string
	DeclarationCutoffAt   string
	ReceivedAt            string
	BusinessType          OrderBusinessType
	TradeDirection        OrderTradeDirection
	TradeTerm             OrderTradeTerm
	PaymentTerm           OrderPaymentTerm
	ShipmentType          *OrderShipmentType
	ContainerOwnership    *OrderContainerOwnership
	FlowStatus            OrderFlowStatus
	TerminationStatus     OrderTerminationStatus
	TerminationType       *OrderTerminationType
	TerminationReason     string
	TerminatedAt          *time.Time
	TerminatedBy          *uuid.UUID
	ClosureStatus         OrderClosureStatus
	ClosureReason         string
	ClosedAt              *time.Time
	ClosedBy              *uuid.UUID
	LockedAt              *time.Time
	IsShared              bool
	Version               uint64
	HasActiveException    bool
	ActiveExceptionCount  int
	AllowedActions        []OrderAllowedAction
	CargoCategoryIDs      []uuid.UUID
	OriginLocationID      *uuid.UUID
	DestinationLocationID *uuid.UUID
	DischargeLocationID   *uuid.UUID
	TransitLocationID     *uuid.UUID
	VesselVoyage          string
	ETD                   string
	ETA                   string
	SICutoff              string
	DocCutoff             string
	CustomsCutoff         string
	VGMCutoff             string
	GoodsDescription      string
	TotalPackages         *int
	TotalGrossWeightKg    *float64
	TotalVolumeCbm        *float64
	TotalPackageUnit      string
	SpecialRequirements   string
	OrderDate             string
	BookingNo             string
	Notes                 string
	BookingNotes          string
	AllocationNotes       string
	OperationNotes        string
	PersonnelAssignments  []*OrderPersonnel
	ShippingDocuments     []*OrderShippingDocument
	ContainerRequests     []*OrderContainerRequest
	// IdempotencyKey 为请求幂等键（创建/订单更新可选输入，传入即启用幂等）；
	// 读取路径同时承载落库的最新键，供重放意图比对使用。
	IdempotencyKey         string
	AirExport              *AirOrderInfo
	AirExportInput         *AirOrderInput
	SeaMasterBill          *SeaMasterBillSummary
	SeaMasterBillInput     *SeaMasterBillInput
	SeaDocumentStructure   *SeaDocumentStructure
	SeaDocumentLinkVersion *uint64
	SeaDocumentSummary     *SeaOrderDocumentSummary
	SeaDocumentInput       *SeaOrderDocumentInput
	CreatedAt              time.Time
	UpdatedAt              time.Time
}

// OrderContainerRequest 表示订舱阶段的箱型箱量计划，不包含实际箱号。
type OrderContainerRequest struct {
	ContainerSpecCode string
	ContainerSpecName string
	ID                uuid.UUID
	OrderID           uuid.UUID
	ContainerSpecID   uuid.UUID
	Quantity          int
	CreatedAt         time.Time
	UpdatedAt         time.Time
}

type OrderListOptions struct {
	SortBy                string
	SortOrder             string
	Page                  int
	PageSize              int
	Keyword               string
	FlowStatus            OrderFlowStatus
	TerminationStatus     OrderTerminationStatus
	ClosureStatus         OrderClosureStatus
	HasActiveException    *bool
	BusinessType          OrderBusinessType
	BusinessTypes         []OrderBusinessType
	CustomerID            *uuid.UUID
	NumberType            OrderNumberFilterType
	NumberKeyword         string
	CreatedAtRange        OrderDateRange
	ETDRange              OrderDateRange
	ETARange              OrderDateRange
	StatusTimeRange       OrderDateRange
	LockedAtRange         OrderDateRange
	OriginLocationID      *uuid.UUID
	DestinationLocationID *uuid.UUID
	ShippingLineID        *uuid.UUID
	ConsigneeShortName    string
	ShipperShortName      string
	Operator              OrderPersonnelFilter
	Sales                 OrderPersonnelFilter
	CustomerService       OrderPersonnelFilter
	Creator               OrderPersonnelFilter
	IsLocked              *bool
	IsShared              *bool
}

type OrderList = PagedList[*Order]

// OrderExport 为完整筛选的一次只读快照，不携带分页或复用分页上限。
type OrderExport struct {
	Items       []*Order
	GeneratedAt time.Time
}

type OrderReferenceCheck struct {
	ReferenceType  OrderReferenceType
	ReferenceNo    string
	CustomerID     *uuid.UUID
	ExcludeOrderID *uuid.UUID
}

type OrderReferenceMatch struct {
	OrderID uuid.UUID
	OrderNo string
}

type OrderPersonnelOption struct {
	UserID          uuid.UUID
	DisplayName     string
	DepartmentNames []string
}

type SameBatchOrderSummary struct {
	OrderID             uuid.UUID
	OrderNo             string
	CustomerID          *uuid.UUID
	CustomerReferenceNo string
	BookingNo           string
	MasterNo            string
	HouseNo             string
	FlowStatus          OrderFlowStatus
	MatchSources        []string
	TotalPackages       *int
	TotalGrossWeightKg  *float64
	TotalVolumeCbm      *float64
	CreatedAt           time.Time
}
