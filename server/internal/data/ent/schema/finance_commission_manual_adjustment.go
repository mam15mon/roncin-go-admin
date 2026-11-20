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

type FinanceCommissionManualAdjustment struct{ ent.Schema }

func (FinanceCommissionManualAdjustment) Mixin() []ent.Mixin {
	return []ent.Mixin{IDMixin{}, TimeMixin{}}
}
func (FinanceCommissionManualAdjustment) Fields() []ent.Field {
	return []ent.Field{
		field.UUID("organization_id", uuid.Nil), field.String("idempotency_key").NotEmpty().MaxLen(128), field.UUID("employee_id", uuid.Nil), field.UUID("created_by", uuid.Nil),
		field.Enum("direction").Values("INCREASE", "DECREASE"), field.String("amount").SchemaType(map[string]string{dialect.Postgres: "numeric(28,8)"}),
		field.String("base_currency").MaxLen(3), field.String("reason").NotEmpty().MaxLen(500),
	}
}
func (FinanceCommissionManualAdjustment) Edges() []ent.Edge {
	return []ent.Edge{edge.To("application_lines", FinanceCommissionApplicationLine.Type).Annotations(entsql.OnDelete(entsql.NoAction))}
}

func (FinanceCommissionManualAdjustment) Indexes() []ent.Index {
	return []ent.Index{index.Fields("organization_id", "idempotency_key").Unique()}
}

func (FinanceCommissionManualAdjustment) Annotations() []schema.Annotation {
	return []schema.Annotation{entsql.Checks(map[string]string{"commission_manual_amount_positive": "amount > 0"})}
}
