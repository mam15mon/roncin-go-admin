package schema

import (
	"entgo.io/ent"
	"entgo.io/ent/dialect"
	"entgo.io/ent/dialect/entsql"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
	"github.com/google/uuid"
)

// FinanceBillLine 保存费用进入账单时的快照；策略允许时可随草稿账单内费用同步修订，取消账单只停用关联，不删除历史。
// 来源费用删除后历史行保留快照展示，order_fee_id 由外键置空（active 行因删除前
// 的占用复核而始终存在来源费用）。
type FinanceBillLine struct{ ent.Schema }

func (FinanceBillLine) Mixin() []ent.Mixin { return []ent.Mixin{IDMixin{}, TimeMixin{}} }

func (FinanceBillLine) Fields() []ent.Field {
	return []ent.Field{
		field.UUID("bill_id", uuid.Nil).Immutable(),
		field.UUID("order_fee_id", uuid.Nil).Optional().Immutable(),
		field.UUID("order_id", uuid.Nil).Immutable(),
		field.String("order_no").NotEmpty().MaxLen(64).Immutable(),
		field.String("fee_code").NotEmpty().MaxLen(30),
		field.String("fee_name").NotEmpty().MaxLen(80),
		field.String("quantity").SchemaType(map[string]string{dialect.Postgres: "numeric(18,4)"}),
		field.String("unit_price").SchemaType(map[string]string{dialect.Postgres: "numeric(18,4)"}),
		field.String("total_amount").SchemaType(map[string]string{dialect.Postgres: "numeric(28,8)"}),
		field.String("net_amount").SchemaType(map[string]string{dialect.Postgres: "numeric(28,8)"}),
		field.String("tax_amount").SchemaType(map[string]string{dialect.Postgres: "numeric(28,8)"}),
		field.String("tax_rate").Optional().Nillable().SchemaType(map[string]string{dialect.Postgres: "numeric(7,4)"}),
		field.String("currency").NotEmpty().MinLen(3).MaxLen(3),
		field.String("exchange_rate").SchemaType(map[string]string{dialect.Postgres: "numeric(18,8)"}),
		field.Enum("exchange_rate_source").Values("SYSTEM", "MANUAL", "DERIVED", "WEEKLY", "INHERITED_LAST_WEEK", "BOC_SYNC").Optional().Nillable(),
		field.String("exchange_rate_date").Optional().Nillable().MinLen(10).MaxLen(10),
		field.UUID("exchange_rate_setting_id", uuid.Nil).Optional().Nillable(),
		field.String("base_currency").NotEmpty().MinLen(3).MaxLen(3).Immutable(),
		field.String("base_currency_amount").SchemaType(map[string]string{dialect.Postgres: "numeric(28,8)"}),
		field.Bool("active").Default(true),
	}
}

func (FinanceBillLine) Edges() []ent.Edge {
	return []ent.Edge{
		edge.To("invoice_allocations", FinanceInvoiceFeeAllocation.Type),
		edge.From("bill", FinanceBill.Type).Ref("lines").Field("bill_id").Unique().Required().Immutable(),
		edge.From("order_fee", OrderFee.Type).Ref("finance_bill_lines").Field("order_fee_id").Unique().Immutable().Annotations(entsql.OnDelete(entsql.SetNull)),
		edge.From("order", Order.Type).Ref("finance_bill_lines").Field("order_id").Unique().Required().Immutable(),
	}
}

func (FinanceBillLine) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("bill_id", "active"),
		index.Fields("order_fee_id", "active"),
		index.Fields("order_fee_id").Unique().StorageKey("finance_bill_lines_active_fee_unique").Annotations(entsql.IndexWhere("active = true")),
		index.Fields("order_id"),
		index.Fields("exchange_rate_setting_id"),
	}
}
