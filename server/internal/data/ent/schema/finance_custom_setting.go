package schema

import (
	"entgo.io/ent"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
	"github.com/google/uuid"
)

// FinanceCustomSetting 保存各公司的财务自定义策略。
type FinanceCustomSetting struct{ ent.Schema }

func (FinanceCustomSetting) Mixin() []ent.Mixin { return []ent.Mixin{IDMixin{}, TimeMixin{}} }

func (FinanceCustomSetting) Fields() []ent.Field {
	return []ent.Field{
		field.UUID("organization_id", uuid.Nil).Immutable(),
		// 超信用额度后是否仍允许选择往来单位：true 仅提醒（默认），false 直接干预拦截。
		field.Bool("credit_limit_selection_allowed").Default(true).Comment("超信用额度后是否仍允许选择往来单位"),
		field.Uint64("version").Default(1),
		field.UUID("updated_by", uuid.Nil),
	}
}

func (FinanceCustomSetting) Edges() []ent.Edge {
	return []ent.Edge{
		edge.From("organization", Organization.Type).Ref("finance_custom_setting").Field("organization_id").Unique().Required().Immutable(),
		edge.From("updated_by_user", User.Type).Ref("updated_finance_custom_settings").Field("updated_by").Unique().Required(),
	}
}

func (FinanceCustomSetting) Indexes() []ent.Index {
	return []ent.Index{index.Fields("organization_id").Unique().StorageKey("finance_custom_setting_organization_unique")}
}
