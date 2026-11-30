package data

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	adminv1 "github.com/roncin/roncin-go-admin/server/api/admin/v1"
	orderv1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func TestWaveOneOrderOperationPermissionsPostgres(t *testing.T) {
	f := newFeeSupplementFixture(t)
	srv := waveOneHTTP(t, f)
	se := func(op access.OrderOperation) string { return access.OrderPermission(access.OrderBusinessSE, op) }
	lockToken, _, _ := waveOneActor(t, f, f.organizationID, "finance-locker", se(access.OrderRead), se(access.OrderFeeRead), se(access.OrderLock))
	addToken, _, _ := waveOneActor(t, f, f.organizationID, "fee-operator", se(access.OrderRead), se(access.OrderFeeRead), se(access.OrderFeeCreate))
	bootstrapToken, _, _ := waveOneActorWithBootstrap(t, f, f.organizationID, "bootstrap-without-order-permissions", true, se(access.OrderRead))
	order := f.createOrder("WAVE1-LOCK-"+f.suffix, "SE")
	original := addSideFee(t, f, order, biz.OrderFeePayable, 100)
	addSideFee(t, f, order, biz.OrderFeeReceivable, 500)
	path := "/api/v1/orders/" + order.ID.String()

	row := &orderv1.SaveOrderFeeRow{ClientRowId: "new", FeeSettingId: f.feeSettingID.String(), BillingUnitId: f.billingUnitID.String(), SettlementPartyId: f.customerID.String(),
		Currency: "CNY", Quantity: "1", UnitPrice: "50"}
	save := &orderv1.SaveOrderFeesRequest{Direction: orderv1.OrderFeeDirection_ORDER_FEE_DIRECTION_PAYABLE, RequestKey: uuid.NewString(), Rows: []*orderv1.SaveOrderFeeRow{row}}
	saved := &orderv1.SaveOrderFeesResponse{}
	waveOneRequest(t, srv, addToken, http.MethodPost, path+"/fees:save", save, 200, saved)
	if len(saved.Data) != 2 {
		t.Fatalf("新增整表应保留原费用并返回两行: %v", saved)
	}
	before := saveSnapshot(t, f, order.ID)
	existingID := original.ID.String()
	row.ClientRowId, row.FeeId, row.ExpectedVersion = "existing", &existingID, &original.Version
	save.RequestKey = uuid.NewString()
	waveOneRequest(t, srv, addToken, http.MethodPost, path+"/fees:save", save, 403, nil)
	waveOneRequest(t, srv, addToken, http.MethodDelete, path+"/fees/"+existingID+"?expectedVersion=1", nil, 403, nil)
	if got := saveSnapshot(t, f, order.ID); got != before {
		t.Fatalf("只可新增的操作员改动了旧费用: %s", got)
	}

	state := &orderv1.GetOrderLockStateResponse{}
	waveOneRequest(t, srv, lockToken, http.MethodGet, path+"/lock-state", nil, 200, state)
	if !state.Data.GetCanLock() {
		t.Fatalf("财务未取得独立锁单能力: %v", state.Data)
	}
	locked := &orderv1.LockOrderResponse{}
	waveOneRequest(t, srv, lockToken, http.MethodPost, path+"/lock", &orderv1.LockOrderRequest{
		ExpectedOrderVersion: state.Data.OrderVersion, ExpectedFeeContentVersion: state.Data.FeeContentVersion,
		FeeContentFingerprint: state.Data.FeeContentFingerprint, IdempotencyKey: uuid.NewString(),
	}, 200, locked)
	if !locked.Data.State.GetIsLocked() || !locked.Data.State.GetCanRoleDirectUnlock() {
		t.Fatalf("财务不能锁单或直解: %v", locked.Data.State)
	}
	unlock := &orderv1.RequestOrderUnlockRequest{ExpectedOrderVersion: locked.Data.State.OrderVersion, IdempotencyKey: uuid.NewString()}
	waveOneRequest(t, srv, addToken, http.MethodPost, path+"/unlock", unlock, 403, nil)
	waveOneRequest(t, srv, bootstrapToken, http.MethodPost, path+"/unlock", unlock, 403, nil)

	request := &orderv1.CreateOrderFeeCorrectionResponse{}
	correctionsPath := path + "/fee-correction-requests"
	waveOneRequest(t, srv, addToken, http.MethodPost, correctionsPath, &orderv1.CreateOrderFeeCorrectionRequest{
		Operation: orderv1.OrderFeeCorrectionOperation_ORDER_FEE_CORRECTION_OPERATION_ADD, Reason: "补录核对后的费用", IdempotencyKey: uuid.NewString(),
		TargetFee: &orderv1.OrderFeeCorrectionTarget{Direction: orderv1.OrderFeeDirection_ORDER_FEE_DIRECTION_PAYABLE,
			FeeSettingId: f.feeSettingID.String(), BillingUnitId: f.billingUnitID.String(), SettlementPartyId: f.customerID.String(),
			Currency: "CNY", Quantity: "1", UnitPrice: "20"},
	}, 200, request)
	preview := &orderv1.PreviewOrderFeeCorrectionApprovalResponse{}
	correctionPath := correctionsPath + "/" + request.Data.Id
	previewRequest := &orderv1.PreviewOrderFeeCorrectionApprovalRequest{ExpectedVersion: request.Data.Version}
	waveOneRequest(t, srv, addToken, http.MethodPost, correctionPath+"/approval-preview", previewRequest, 403, nil)
	waveOneRequest(t, srv, lockToken, http.MethodPost, correctionPath+"/approval-preview", previewRequest, 200, preview)
	approved := &orderv1.ApproveOrderFeeCorrectionResponse{}
	waveOneRequest(t, srv, lockToken, http.MethodPost, correctionPath+"/approve", &orderv1.ApproveOrderFeeCorrectionRequest{
		ExpectedVersion: request.Data.Version, PreviewToken: preview.Data.PreviewToken, Comment: "财务完成补审",
	}, 200, approved)
	if approved.Data.GetStatus() != "APPROVED" || approved.Data.GetReplacementFeeId() == "" {
		t.Fatalf("财务补审批次未落费: %v", approved)
	}
	unlocked := &orderv1.RequestOrderUnlockResponse{}
	waveOneRequest(t, srv, lockToken, http.MethodPost, path+"/unlock", unlock, 200, unlocked)
	if unlocked.Data.State.GetIsLocked() || unlocked.Data.Request.GetRoute() != biz.UnlockRouteRoleDirect {
		t.Fatalf("财务未通过直接解锁: %v", unlocked)
	}
	waveOneRequest(t, srv, lockToken, http.MethodPut, path, &orderv1.UpdateOrderRequest{ExpectedVersion: unlocked.Data.State.OrderVersion}, 403, nil)
}

func TestWaveOneAdminRoleMembersPostgres(t *testing.T) {
	f := newFeeSupplementFixture(t)
	srv := waveOneHTTP(t, f)
	editor, _, _ := waveOneActor(t, f, f.organizationID, "member-editor", access.UserRead, access.UserUpdate)
	roleReader, _, _ := waveOneActor(t, f, f.organizationID, "role-reader", access.RoleRead)
	otherUser, _, _ := waveOneActor(t, f, f.organizationID, "member-reader", access.UserRead)
	_, member, target := waveOneActor(t, f, f.organizationID, "assigned-member", access.PlatformAccess)
	dept := f.data.db.Organization.Create().SetKind("department").SetCode("wave-dept").SetName("测试部门").
		SetParentID(f.organizationID).SaveX(f.ctx)
	secondMembership := f.data.db.Membership.Create().SetUserID(member.ID).SetOrganizationID(dept.ID).SetEnabled(true).SaveX(f.ctx)
	f.data.db.RoleAssignment.Create().SetMembershipID(secondMembership.ID).SetRoleID(target.ID).SaveX(f.ctx)
	otherCompany := f.data.db.Organization.Create().SetKind("company").SetCode("wave-company").SetName("其他公司").SetBaseCurrency("CNY").SaveX(f.ctx)
	_, _, foreignRole := waveOneActor(t, f, otherCompany.ID, "foreign-member", access.PlatformAccess)
	f.data.db.Role.Create().SetOrganizationID(f.organizationID).SetCode("disabled-role").SetName("停用角色").SetEnabled(false).SaveX(f.ctx)

	roles := &adminv1.ListRolesResponse{}
	waveOneRequest(t, srv, roleReader, http.MethodGet, "/api/v1/admin/roles", nil, 200, roles)
	matched := false
	for _, role := range roles.Data {
		if role.Id == target.ID.String() {
			matched = role.AssignmentsCount == 2 && role.AssignedUsersCount == 1
		}
	}
	if !matched {
		t.Fatalf("成员关系两条、去重人数一人: %v", roles.Data)
	}
	users := &adminv1.ListUsersResponse{}
	usersURL := "/api/v1/admin/users?page=1&pageSize=1&roleId="
	waveOneRequest(t, srv, editor, http.MethodGet, usersURL+target.ID.String(), nil, 200, users)
	if users.Total != 1 || len(users.Data) != 1 || users.Data[0].GetId() != member.ID.String() {
		t.Fatalf("按角色筛选未准确去重: %v", users)
	}
	waveOneRequest(t, srv, editor, http.MethodGet, usersURL+foreignRole.ID.String(), nil, 200, users)
	if users.Total != 0 || len(users.Data) != 0 {
		t.Fatalf("其他公司角色不能命中当前工作区: %v", users)
	}
	waveOneRequest(t, srv, editor, http.MethodGet, usersURL+"invalid", nil, 400, nil)

	candidates := &adminv1.ListOrganizationRolesResponse{}
	candidatesURL := "/api/v1/admin/organizations/" + dept.ID.String() + "/roles"
	waveOneRequest(t, srv, otherUser, http.MethodGet, candidatesURL, nil, 403, nil)
	waveOneRequest(t, srv, editor, http.MethodGet, "/api/v1/admin/roles", nil, 403, nil)
	waveOneRequest(t, srv, editor, http.MethodGet, candidatesURL, nil, 200, candidates)
	matched = false
	for _, role := range candidates.Data {
		if !role.Enabled || role.OrganizationId != f.organizationID.String() || len(role.PermissionKeys) != 0 {
			t.Fatalf("成员编辑返回了不可分配的角色或权限详情: %v", role)
		}
		matched = matched || role.Id == target.ID.String()
	}
	if !matched {
		t.Fatalf("部门应能选择所属公司的启用角色: %v", candidates)
	}
	waveOneRequest(t, srv, editor, http.MethodGet, "/api/v1/admin/organizations/"+otherCompany.ID.String()+"/roles", nil, 404, nil)
}
