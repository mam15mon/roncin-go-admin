package biz

import (
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type SeaOrderSplitContext struct {
	OrderID                        uuid.UUID
	OrderNo                        string
	BusinessType                   string
	ShipmentType                   string
	FlowStatus                     string
	OrderVersion                   uint64
	CustomerReferenceNo            string
	InternalReferenceNo            string
	BookingNotes                   string
	AllocationNotes                string
	OperationNotes                 string
	CurrentMasterBill              *SeaMasterBillSummary
	CurrentLinkID                  uuid.UUID
	CurrentLinkVersion             uint64
	DocumentStructure              string
	HouseBills                     []*SeaOrderSplitHouseBillItem
	CurrentHouseBill               *SeaOrderSplitHouseBillItem
	CargoItems                     []*SeaOrderSplitCargoItem
	Containers                     []*SeaOrderSplitContainerItem
	DraftFees                      []*SeaOrderSplitDraftFeeItem
	Attachments                    []*SeaOrderSplitAttachmentItem
	ContainerPlans                 []*SeaOrderSplitContainerPlanItem
	SharedContainerAllocations     []*SeaOrderSplitSharedContainerAllocationItem
	AttachmentReferenceFingerprint string
	BookingNo                      string
}

type SeaOrderSplitSharedContainerAllocationItem struct {
	AllocationID           uuid.UUID
	SharedContainerID      uuid.UUID
	ContainerNo            string
	ContainerSpecID        uuid.UUID
	ContainerSpecName      string
	CargoItemID            uuid.UUID
	PackageCount           int32
	GrossWeightKg          decimal.Decimal
	VolumeCbm              decimal.Decimal
	SharedContainerVersion uint64
}

type SeaOrderSplitHouseBillItem struct {
	ID      uuid.UUID
	HouseNo string
	Status  string
	Version uint64
}

type SeaOrderSplitCargoItem struct {
	ID            uuid.UUID
	CargoName     string
	PackageCount  int32
	GrossWeightKg decimal.Decimal
	VolumeCbm     decimal.Decimal
	Version       uint64
}

type SeaOrderSplitContainerItem struct {
	ID                uuid.UUID
	ContainerNo       string
	ContainerSpecID   uuid.UUID
	ContainerSpecName string
	PackageCount      int32
	GrossWeightKg     decimal.Decimal
	VolumeCbm         decimal.Decimal
	Version           uint64
}

type SeaOrderSplitHouseBillInput struct {
	HouseNo         string
	IssuerSource    string
	IssuerPartnerID *uuid.UUID
	Note            *string
}

type SeaOrderSplitCargoAllocationInput struct {
	CargoItemID   uuid.UUID
	PackageCount  int32
	GrossWeightKg decimal.Decimal
	VolumeCbm     decimal.Decimal
}

type SeaOrderSplitSharedContainerAllocationInput struct {
	AllocationID  uuid.UUID
	PackageCount  int32
	GrossWeightKg decimal.Decimal
	VolumeCbm     decimal.Decimal
}

type SeaOrderSplitDraftFeeItem struct {
	ID                  uuid.UUID
	FeeCode             string
	FeeName             string
	Direction           string
	SettlementPartyID   uuid.UUID
	SettlementPartyName string
	Currency            string
	TotalAmount         decimal.Decimal
	BaseCurrency        string
	BaseCurrencyAmount  decimal.Decimal
	Version             uint64
}

type SeaOrderSplitAttachmentItem struct {
	ID       uuid.UUID
	AssetID  uuid.UUID
	FileName string
	MIMEType string
	FileSize int64
	DocType  string
}

type SeaOrderSplitContainerPlanItem struct {
	ContainerSpecID   uuid.UUID
	ContainerSpecName string
	Quantity          int32
}

type SeaOrderSplitTargetInput struct {
	ClientTargetKey     string
	TargetType          string // CURRENT | CANDIDATE | NEW
	CandidateID         *uuid.UUID
	CandidateVersion    *uint64
	MasterNo            string
	ShippingLineID      *uuid.UUID
	VesselName          string
	VoyageNo            string
	ETD                 string
	ETA                 string
	OriginLocationID    *uuid.UUID
	DischargeLocationID *uuid.UUID
	TransitLocationID   *uuid.UUID
	CandidateTEID       *uuid.UUID
	CandidateTEVersion  *uint64
}

type SeaOrderSplitResultInput struct {
	ClientResultKey            string
	ResultRole                 string // ORIGINAL | CREATED
	ClientTargetKey            string
	DraftFeeIDs                []uuid.UUID
	AttachmentReferenceIDs     []uuid.UUID
	InternalReferenceNo        *string
	BookingNotes               *string
	AllocationNotes            *string
	OperationNotes             *string
	HouseBill                  *SeaOrderSplitHouseBillInput
	CargoAllocations           []*SeaOrderSplitCargoAllocationInput
	ContainerIDs               []uuid.UUID
	SharedContainerAllocations []*SeaOrderSplitSharedContainerAllocationInput
}

type SeaOrderSplitExpectedVersions struct {
	OrderVersion                   uint64
	LinkVersion                    uint64
	CurrentHBLVersion              *uint64
	CargoItemVersions              map[uuid.UUID]uint64
	ContainerVersions              map[uuid.UUID]uint64
	FeeVersions                    map[uuid.UUID]uint64
	CandidateMBLVersions           map[uuid.UUID]uint64
	CandidateTEVersions            map[uuid.UUID]uint64
	SharedContainerVersions        map[uuid.UUID]uint64
	AttachmentReferenceFingerprint string
}

type SeaOrderSplitInput struct {
	OrderID            uuid.UUID
	IdempotencyKey     string
	RequestFingerprint string
	Note               *string
	Confirmation       *SeaExternalConfirmation
	Targets            []*SeaOrderSplitTargetInput
	Results            []*SeaOrderSplitResultInput
	ExpectedVersions   *SeaOrderSplitExpectedVersions
}

type SeaOrderSplitPreview struct {
	IsValid            bool
	ConservationPassed bool
	ValidationErrors   []*SeaOrderSplitValidationError
	Baseline           SeaOrderSplitQuantitySummary
	Allocated          SeaOrderSplitQuantitySummary
	Remaining          SeaOrderSplitQuantitySummary
	Results            []*SeaOrderSplitPreviewResultItem
}

type SeaOrderSplitValidationError struct {
	Reason          string
	Message         string
	Field           string
	ClientResultKey string
	HouseBillID     string
	ContainerID     string
	CargoItemID     string
	FeeID           string
	BaselineValue   string
	AllocatedValue  string
	DiffValue       string
}

type SeaOrderSplitQuantitySummary struct {
	PackageCount   int32
	GrossWeightKg  decimal.Decimal
	VolumeCbm      decimal.Decimal
	ContainerCount int32
	HouseBillCount int32
	FeeCount       int32
}

type SeaOrderSplitPreviewResultItem struct {
	ClientResultKey     string
	ResultRole          string
	ClientTargetKey     string
	PackageCount        int32
	GrossWeightKg       decimal.Decimal
	VolumeCbm           decimal.Decimal
	ContainerCount      int32
	HouseBillCount      int32
	FeeCount            int32
	AttachmentCount     int32
	ContainerPlans      []*SeaOrderSplitContainerPlanItem
	InternalReferenceNo *string
	BookingNotes        string
	AllocationNotes     string
	OperationNotes      string
	HouseNo             *string
}

type SeaOrderSplitEvent struct {
	ID                   uuid.UUID
	CreatedAt            time.Time
	OrganizationID       uuid.UUID
	SourceOrderID        uuid.UUID
	SourceOrderNo        string
	IdempotencyKey       string
	RequestFingerprint   string
	Note                 *string
	SourceOrderVersion   uint64
	SourceLinkID         uuid.UUID
	SourceLinkVersion    uint64
	SourceAllocationVer  uint64
	BeforeSnapshot       []byte
	ConservationSnapshot []byte
	CreatedBy            *uuid.UUID
	Results              []*SeaOrderSplitResult
	ReassignmentEventIDs []uuid.UUID
}

type SeaOrderSplitResult struct {
	ID                  uuid.UUID
	CreatedAt           time.Time
	SplitEventID        uuid.UUID
	OrganizationID      uuid.UUID
	OrderID             uuid.UUID
	OrderNo             string
	ResultRole          string
	Sequence            int
	ClientResultKey     string
	InitialMasterBillID uuid.UUID
	FinalMasterBillID   uuid.UUID
	ResultSnapshot      []byte
}
