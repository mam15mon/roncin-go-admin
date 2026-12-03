package service

import (
	"testing"
	"time"

	v1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func TestParseContractDatesRequiresRFC3339(t *testing.T) {
	if _, _, err := parseContractDates("2026-08-20", "2027-08-20"); err != biz.ErrPartnerContractInvalidArgument {
		t.Fatalf("parse date error = %v, want ErrPartnerContractInvalidArgument", err)
	}
	start, end, err := parseContractDates("2026-08-20T00:00:00Z", "2027-08-20T00:00:00Z")
	if err != nil {
		t.Fatalf("parse RFC3339 dates error = %v", err)
	}
	if start.Format(time.RFC3339) != "2026-08-20T00:00:00Z" || end.Format(time.RFC3339) != "2027-08-20T00:00:00Z" {
		t.Fatalf("parsed dates = %s - %s", start, end)
	}
}

func TestPartnerAssignmentFinanceRoleRoundTrip(t *testing.T) {
	apiRole := partnerAssignmentRoleToAPI(biz.PartnerAssignmentFinance)
	if apiRole != v1.PartnerAssignmentRole_PARTNER_ASSIGNMENT_ROLE_FINANCE {
		t.Fatalf("财务人员转换到 API 角色为 %v", apiRole)
	}
	if role := partnerAssignmentRoleFromAPI(apiRole); role != biz.PartnerAssignmentFinance {
		t.Fatalf("财务人员从 API 转回领域角色为 %q", role)
	}
}

func TestPartnerAssignmentDocumentRoleRoundTrip(t *testing.T) {
	apiRole := partnerAssignmentRoleToAPI(biz.PartnerAssignmentDocument)
	if apiRole != v1.PartnerAssignmentRole_PARTNER_ASSIGNMENT_ROLE_DOCUMENT {
		t.Fatalf("单证人员转换到 API 角色为 %v", apiRole)
	}
	if role := partnerAssignmentRoleFromAPI(apiRole); role != biz.PartnerAssignmentDocument {
		t.Fatalf("单证人员从 API 转回领域角色为 %q", role)
	}
}

func TestPartnerRoleToAPIOutputsBlacklistedOperatorName(t *testing.T) {
	role := &biz.PartnerRole{Type: biz.PartnerRoleCustomer, Enabled: true, Blacklisted: true, BlacklistedByName: "张风控"}
	apiRole := partnerRoleToAPI(role, true)
	if apiRole.BlacklistedByName != "张风控" {
		t.Fatalf("拉黑操作人显示姓名转换结果为 %q", apiRole.BlacklistedByName)
	}
	if apiRole.Type != v1.PartnerRoleType_PARTNER_ROLE_TYPE_CUSTOMER || !apiRole.Blacklisted {
		t.Fatalf("角色类型与拉黑状态转换结果为 %+v", apiRole)
	}
}
