package data

import (
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
)

func TestCommissionEmployeeRowsLockOrder(t *testing.T) {
	data, mock := setupTransactionData(t)
	company, team := uuid.New(), uuid.New()
	employee, inactive := uuid.New(), uuid.New()
	mock.ExpectBegin()
	mock.ExpectQuery(`FROM "users" .+ ORDER BY "users"\."id" FOR NO KEY UPDATE`).
		WillReturnRows(sqlmock.NewRows([]string{"id", "enabled", "display_name"}).
			AddRow(employee, true, "团队员工").AddRow(inactive, false, "停用账号"))
	mock.ExpectQuery(`FROM "organizations"`).
		WillReturnRows(sqlmock.NewRows([]string{"id", "parent_id", "kind", "enabled"}).
			AddRow(company, nil, "company", true).AddRow(team, company, "team", true))
	mock.ExpectQuery(`FROM "memberships" .+ ORDER BY "memberships"\."id" FOR UPDATE`).
		WithArgs(employee, inactive, company, team).
		WillReturnRows(sqlmock.NewRows([]string{"user_id", "enabled"}).
			AddRow(employee, false).AddRow(employee, true).AddRow(inactive, true))
	mock.ExpectCommit()

	ctx := t.Context()
	if err := data.WithTx(ctx, func(tx *ent.Tx) error {
		eligible, err := lockCommissionEmployees(ctx, tx.Client(), company, []uuid.UUID{employee, inactive})
		if err != nil {
			return err
		}
		if len(eligible) != 1 || eligible[employee] == nil {
			t.Errorf("启用团队成员应可用，停用账号不可用: %+v", eligible)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
