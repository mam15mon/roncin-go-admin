package data

import (
	"strings"
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	organizationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
)

func TestChengduCompanyNameColdStartPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	system := data.db.Organization.Create().SetCode("HQ").SetName("系统管理").SetKind(organizationent.KindSystem).SetBaseCurrency("CNY").SaveX(ctx)
	data.db.User.Create().SetDisplayName("初始管理员").SetIsBootstrapAdmin(true).SaveX(ctx)

	seedBranches := func() {
		t.Helper()
		if err := data.WithTx(ctx, func(tx *ent.Tx) error {
			_, err := CreateDefaultBranchCompanies(ctx, tx, system.ID)
			return err
		}); err != nil {
			t.Fatal(err)
		}
	}
	seedBranches()
	chengdu := data.db.Organization.Query().Where(organizationent.CodeEQ("CD")).OnlyX(ctx)
	const expected = "RONCIN (CHENGDU) SUPPLY CHAIN MANAGEMENT CO., LTD"
	if chengdu.NameEn == nil || *chengdu.NameEn != expected || !strings.Contains(chengdu.SearchKeywords, expected) {
		t.Fatalf("成都公司未初始化正式英文名和检索键: %+v", chengdu)
	}

	const manual = "MANUAL CHENGDU CO., LTD"
	chengdu.Update().SetNameEn(manual).ExecX(ctx)
	customized := data.db.Organization.GetX(ctx, chengdu.ID)
	seedBranches()
	if err := BackfillSelectorSearchKeywords(ctx, data.sqlDB); err != nil {
		t.Fatal(err)
	}
	after := data.db.Organization.GetX(ctx, chengdu.ID)
	if after.NameEn == nil || *after.NameEn != manual || after.SearchKeywords != customized.SearchKeywords ||
		!strings.Contains(after.SearchKeywords, manual) || !after.UpdatedAt.Equal(customized.UpdatedAt) {
		t.Fatalf("重复初始化或检索键回填改写了成都公司的人工配置: %+v", after)
	}
}
