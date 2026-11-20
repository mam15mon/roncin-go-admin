package schema

import (
	"entgo.io/ent"
	"entgo.io/ent/dialect"
	"entgo.io/ent/dialect/entsql"
	"entgo.io/ent/schema"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
	"github.com/google/uuid"
)

// FinanceCommissionApplicationLine 固化订单累计差额或手工奖惩；不引用核销与对冲。
type FinanceCommissionApplicationLine struct{ ent.Schema }

func (FinanceCommissionApplicationLine) Mixin() []ent.Mixin {
	return []ent.Mixin{IDMixin{}, TimeMixin{}}
}
func (FinanceCommissionApplicationLine) Fields() []ent.Field {
	f := []ent.Field{
		field.UUID("organization_id", uuid.Nil).Immutable(), field.UUID("employee_id", uuid.Nil).Immutable(),
		field.UUID("application_id", uuid.Nil).Immutable(),
		field.Enum("line_type").Values("ORDER", "MANUAL"), field.UUID("order_id", uuid.Nil).Optional().Nillable(),
		field.String("order_no").Default(""), field.String("personnel_role").Default(""),
		field.UUID("manual_adjustment_id", uuid.Nil).Optional().Nillable(),
		field.String("base_currency").MaxLen(3), field.String("rules_snapshot").Default("[]"),
		field.String("manual_reason").Default(""),
	}
	for _, name := range []string{"commission_amount", "cny_commission_amount", "cny_exchange_rate", "cumulative_amount", "previously_applied_amount", "receivable_snapshot", "payable_snapshot", "realized_revenue_snapshot"} {
		f = append(f, field.String(name).Default("0").SchemaType(map[string]string{dialect.Postgres: "numeric(28,8)"}))
	}
	return f
}
func (FinanceCommissionApplicationLine) Edges() []ent.Edge {
	return []ent.Edge{
		edge.From("organization", Organization.Type).Ref("finance_commission_application_lines").Field("organization_id").Unique().Required().Immutable(),
		edge.From("employee", User.Type).Ref("finance_commission_application_lines").Field("employee_id").Unique().Required().Immutable(),
		edge.From("application", FinanceCommissionApplication.Type).Ref("lines").Field("application_id").Unique().Required().Immutable(),
		edge.From("order", Order.Type).Ref("finance_commission_application_lines").Field("order_id").Unique(),
		edge.From("manual_adjustment", FinanceCommissionManualAdjustment.Type).Ref("application_lines").Field("manual_adjustment_id").Unique(),
	}
}
func (FinanceCommissionApplicationLine) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("application_id"),
		index.Fields("order_id"),
		index.Fields("organization_id", "employee_id", "personnel_role", "order_id"),
		index.Fields("manual_adjustment_id").Unique(),
	}
}

func (FinanceCommissionApplicationLine) Annotations() []schema.Annotation {
	return []schema.Annotation{entsql.Checks(map[string]string{"commission_application_line_kind": "(line_type='ORDER' AND order_id IS NOT NULL AND manual_adjustment_id IS NULL) OR (line_type='MANUAL' AND order_id IS NULL AND manual_adjustment_id IS NOT NULL)"})}
}
