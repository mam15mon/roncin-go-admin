package data

import (
	"context"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
)

// 提成写入先按主键锁 User，再按主键锁 Membership，最后锁方案或申请。
// NO KEY UPDATE 串行化员工资格变更，同时允许分配和申请写入的用户外键取得 KEY SHARE。
func lockCommissionUsers(ctx context.Context, client *ent.Client, employeeIDs []uuid.UUID) ([]*ent.User, error) {
	if len(employeeIDs) == 0 {
		return nil, nil
	}
	return client.User.Query().Where(user.IDIn(employeeIDs...)).Order(user.ByID()).
		Select(user.FieldID, user.FieldEnabled, user.FieldDisplayName).
		ForUpdate(func(options *entsql.LockOptions) { options.Strength = entsql.LockNoKeyUpdate }).All(ctx)
}

// lockCommissionEmployees 返回公司子树内仍有启用成员关系的启用员工。
// 同一员工的所有相关成员行均已锁定，允许存在多条成员关系或历史停用关系。
func lockCommissionEmployees(ctx context.Context, client *ent.Client, companyID uuid.UUID, employeeIDs []uuid.UUID) (map[uuid.UUID]*ent.User, error) {
	eligible := make(map[uuid.UUID]*ent.User)
	if len(employeeIDs) == 0 {
		return eligible, nil
	}
	employees, err := lockCommissionUsers(ctx, client, employeeIDs)
	if err != nil {
		return nil, err
	}
	organizationIDs, err := companyPersonnelOrganizationIDs(ctx, client, companyID)
	if err != nil {
		return nil, err
	}
	rows, err := client.Membership.Query().
		Where(membership.UserIDIn(employeeIDs...), membership.OrganizationIDIn(organizationIDs...)).
		Order(membership.ByID()).Select(membership.FieldUserID, membership.FieldEnabled).
		ForUpdate().All(ctx)
	if err != nil {
		return nil, err
	}
	enabledMembers := make(map[uuid.UUID]struct{}, len(rows))
	for _, row := range rows {
		if row.Enabled {
			enabledMembers[row.UserID] = struct{}{}
		}
	}
	for _, employee := range employees {
		if _, ok := enabledMembers[employee.ID]; employee.Enabled && ok {
			eligible[employee.ID] = employee
		}
	}
	return eligible, nil
}

func lockApplicationMembership(ctx context.Context, client *ent.Client, companyID, employeeID uuid.UUID) (*ent.User, error) {
	eligible, err := lockCommissionEmployees(ctx, client, companyID, []uuid.UUID{employeeID})
	if err != nil {
		return nil, err
	}
	employee := eligible[employeeID]
	if employee == nil {
		return nil, biz.ErrCommissionApplicationEmployeeInvalid
	}
	return employee, nil
}
