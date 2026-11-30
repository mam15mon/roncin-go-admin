package data

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	auditlogent "github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	membershipent "github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	numberruleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/numberrule"
	numbersequenceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/numbersequence"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	ordercommissionattributionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	handlingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderimporthandling"
	handlingeventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderimporthandlingevent"
	orderlifecycleeventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlifecycleevent"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	ordershippingdocumentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordershippingdocument"
	organizationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	partnerassignmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnerassignment"
	partnerroleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnerrole"
	portent "github.com/roncin/roncin-go-admin/server/internal/data/ent/port"
	seahousebill "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seahousebillversion "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebillversion"
	seamasterbill "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	seamasterbillorderlink "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seatransportexecution "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecution"
	shippinglineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/shippingline"
	userent "github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
)

type orderPostgresFixture struct {
	// 复杂跨层验收由getIntegrationData清理整个专属Schema。
	deferCleanupToSchema bool
	t                    *testing.T
	data                 *Data
	headquartersID       uuid.UUID
	organizationID       uuid.UUID
	partnerID            uuid.UUID
	shippingLineID       uuid.UUID
	actorID              uuid.UUID
	suffix               string
	portIDs              []uuid.UUID
}

type orderWriteResult struct {
	order *biz.Order
	err   error
}

func TestOrderCreateTransactionPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()

	t.Run("创建订单审计包含初始单证结构与HBL数量", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		input := fixture.validInput()
		structure := biz.SeaDocumentStructureHouse
		input.SeaDocumentInput = &biz.SeaOrderDocumentInput{
			DocumentStructure: &structure,
			HouseBill: &biz.SeaHouseBillInput{
				HouseNo: "HBL-AUDIT-001", IssuerSource: biz.SeaHouseBillIssuerSourceSelfOrganization,
			},
		}
		created, err := fixture.newUsecase().Create(context.Background(), fixture.organizationID, fixture.actorID, input)
		if err != nil {
			t.Fatalf("创建带初始 HBL 的订单失败: %v", err)
		}
		if created.SeaDocumentSummary == nil || created.SeaDocumentSummary.DocumentStructure != biz.SeaDocumentStructureHouse || created.SeaDocumentSummary.HouseNo != "HBL-AUDIT-001" {
			t.Fatalf("创建后的单证摘要异常: %#v", created.SeaDocumentSummary)
		}
		if created.ShippingLineID == nil || *created.ShippingLineID != fixture.shippingLineID ||
			created.SeaMasterBill == nil || created.SeaMasterBill.ShippingLineID != fixture.shippingLineID {
			t.Fatalf("订单、运输执行与 MBL 船公司未保持一致: %#v", created)
		}
		audit, err := data.db.AuditLog.Query().Where(
			auditlogent.OrganizationIDEQ(fixture.organizationID),
			auditlogent.ActionEQ("order.create"),
		).Only(context.Background())
		if err != nil {
			t.Fatalf("读取订单创建审计失败: %v", err)
		}
		var details map[string]string
		if err := json.Unmarshal(audit.Details, &details); err != nil {
			t.Fatalf("解析订单创建审计详情失败: %v", err)
		}
		if details["sea_document.initial_structure"] != "HOUSE" || details["sea_house_bills.initial_count"] != "1" {
			t.Fatalf("订单创建审计缺少初始单证摘要: %#v", details)
		}
	})

	t.Run("并发创建订单时发号不重号不丢号", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		operations := make([]func(context.Context) (*biz.Order, error), 0, 4)
		for i := range 4 {
			input := fixture.validInput()
			input.SeaMasterBillInput.MasterNo = strings.ToUpper(fixture.suffix) + string(rune('A'+i))
			operations = append(operations, func(ctx context.Context) (*biz.Order, error) {
				return usecase.Create(ctx, fixture.organizationID, fixture.actorID, input)
			})
		}
		results := runOrderWritesConcurrently(operations...)
		numbers := make(map[string]struct{}, len(results))
		for index, result := range results {
			if result.err != nil {
				t.Fatalf("第 %d 个并发请求创建订单: %v", index+1, result.err)
			}
			if result.order == nil || result.order.OrderNo == "" {
				t.Fatalf("第 %d 个并发请求未返回订单号: %#v", index+1, result.order)
			}
			if result.order.Version != 1 || result.order.FlowStatus != biz.OrderFlowDraft {
				t.Fatalf("第 %d 个并发订单初始状态异常: version=%d flowStatus=%s", index+1, result.order.Version, result.order.FlowStatus)
			}
			numbers[result.order.OrderNo] = struct{}{}
		}
		if len(numbers) != len(results) {
			t.Fatalf("并发创建出现重复订单号: %v", numbers)
		}
		fixture.requireCommittedOrders(4, 4)
	})

	t.Run("引用校验失败回滚订单与单号序列", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		input := fixture.validInput()
		input.CustomerID = uuid.New()

		_, err := usecase.Create(context.Background(), fixture.organizationID, fixture.actorID, input)
		if !errors.Is(err, biz.ErrOrderCustomerInvalid) {
			t.Fatalf("无效客户创建订单的错误 = %v，期望 ErrOrderCustomerInvalid", err)
		}
		fixture.requireRolledBackState()
	})

	for _, test := range []struct {
		name         string
		missingRoles []partnerassignmentent.Role
	}{
		{name: "客户缺业务岗", missingRoles: []partnerassignmentent.Role{partnerassignmentent.RoleSALES}},
		{name: "客户缺客服岗", missingRoles: []partnerassignmentent.Role{partnerassignmentent.RoleCUSTOMER_SERVICE}},
		{name: "客户缺两岗", missingRoles: []partnerassignmentent.Role{partnerassignmentent.RoleSALES, partnerassignmentent.RoleCUSTOMER_SERVICE}},
	} {
		t.Run(test.name+"时请求三岗齐全仍拒绝创建并回滚", func(t *testing.T) {
			fixture := newOrderPostgresFixture(t, data)
			ctx := context.Background()
			if _, err := data.db.PartnerAssignment.Delete().Where(
				partnerassignmentent.PartnerIDEQ(fixture.partnerID),
				partnerassignmentent.RoleIn(test.missingRoles...),
			).Exec(ctx); err != nil {
				t.Fatalf("移除客户岗位失败: %v", err)
			}

			// 请求刻意携带三岗，验证必填门禁检查的是客户档案的最终人员来源。
			_, err := fixture.newUsecase().Create(ctx, fixture.organizationID, fixture.actorID, fixture.validInput())
			if !errors.Is(err, biz.ErrOrderCustomerStaffMissing) {
				t.Fatalf("客户缺岗创建订单的错误 = %v，期望 ErrOrderCustomerStaffMissing", err)
			}
			fixture.requireRolledBackState()
			personnelCount, err := data.db.OrderPersonnel.Query().Where(
				orderpersonnelent.OrganizationIDEQ(fixture.organizationID),
			).Count(ctx)
			if err != nil || personnelCount != 0 {
				t.Fatalf("回滚后订单人员数 = %d，期望 0，error=%v", personnelCount, err)
			}
			attributionCount, err := data.db.OrderCommissionAttribution.Query().Where(
				ordercommissionattributionent.OrganizationIDEQ(fixture.organizationID),
			).Count(ctx)
			if err != nil || attributionCount != 0 {
				t.Fatalf("回滚后提成归属数 = %d，期望 0，error=%v", attributionCount, err)
			}
		})
	}

	t.Run("并发修改草稿时版本冲突只有一个成功", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		created, err := usecase.Create(context.Background(), fixture.organizationID, fixture.actorID, fixture.validInput())
		if err != nil {
			t.Fatalf("创建草稿订单: %v", err)
		}
		first, second := fixture.validUpdateInput(), fixture.validUpdateInput()
		first.GoodsDescription = "并发修改一"
		second.GoodsDescription = "并发修改二"
		results := runOrderWritesConcurrently(
			func(ctx context.Context) (*biz.Order, error) {
				return usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, created.ID, created.Version, first)
			},
			func(ctx context.Context) (*biz.Order, error) {
				return usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, created.ID, created.Version, second)
			},
		)
		successes, conflicts := 0, 0
		for _, result := range results {
			switch {
			case result.err == nil && result.order != nil:
				successes++
				if result.order.Version != 2 {
					t.Fatalf("并发更新成功方版本 = %d，期望 2", result.order.Version)
				}
			case errors.Is(result.err, biz.ErrOrderStatusConflict):
				conflicts++
			default:
				t.Fatalf("并发更新返回非预期结果: order=%#v error=%v", result.order, result.err)
			}
		}
		if successes != 1 || conflicts != 1 {
			t.Fatalf("并发更新结果 success=%d conflict=%d，期望各 1", successes, conflicts)
		}
		fixture.requireDraftUpdateResult()
	})

	t.Run("草稿换客户仅同步归属行客户列", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		ctx := context.Background()
		created, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, fixture.validInput())
		if err != nil {
			t.Fatalf("创建草稿订单: %v", err)
		}
		replacement, err := data.db.Partner.Create().
			SetOrganizationID(fixture.organizationID).
			SetCode("CUSTOMER-REPLACED-" + fixture.suffix).
			SetLegalName("换客户后客户-" + fixture.suffix).
			SetNormalizedName("换客户后客户-" + fixture.suffix).
			Save(ctx)
		if err != nil {
			t.Fatalf("创建换入客户失败: %v", err)
		}
		if _, err = data.db.PartnerRole.Create().
			SetPartnerID(replacement.ID).
			SetRoleType(partnerroleent.RoleTypeCustomer).
			SetEnabled(true).
			Save(ctx); err != nil {
			t.Fatalf("创建换入客户角色失败: %v", err)
		}
		// 换入客户配置与原三岗相同的责任岗位：业务/客服由客户档案带入后
		// 人员不变，归属行仅同步客户冗余列。
		for _, assignmentRole := range []partnerassignmentent.Role{partnerassignmentent.RoleSALES, partnerassignmentent.RoleCUSTOMER_SERVICE} {
			if _, err = data.db.PartnerAssignment.Create().
				SetPartnerID(replacement.ID).
				SetUserID(fixture.actorID).
				SetOrganizationID(fixture.organizationID).
				SetRole(assignmentRole).
				Save(ctx); err != nil {
				t.Fatalf("创建换入客户岗位失败: %v", err)
			}
		}
		beforeAttributions, err := data.db.OrderCommissionAttribution.Query().
			Where(ordercommissionattributionent.OrderIDEQ(created.ID)).All(ctx)
		if err != nil || len(beforeAttributions) != 3 {
			t.Fatalf("换客户前归属行数 = %d，期望 3，error=%v", len(beforeAttributions), err)
		}

		update := fixture.validUpdateInput()
		update.CustomerID = replacement.ID
		if _, err := usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, created.ID, created.Version, update); err != nil {
			t.Fatalf("草稿换客户失败: %v", err)
		}

		afterAttributions, err := data.db.OrderCommissionAttribution.Query().
			Where(ordercommissionattributionent.OrderIDEQ(created.ID)).All(ctx)
		if err != nil || len(afterAttributions) != 3 {
			t.Fatalf("换客户后归属行数 = %d，期望仍为 3，error=%v", len(afterAttributions), err)
		}
		beforeByRole := make(map[string]*ent.OrderCommissionAttribution, len(beforeAttributions))
		for _, item := range beforeAttributions {
			beforeByRole[string(item.PersonnelRole)] = item
		}
		for _, item := range afterAttributions {
			before := beforeByRole[string(item.PersonnelRole)]
			if before == nil {
				t.Fatalf("换客户后出现新增归属岗位: %s", item.PersonnelRole)
			}
			// 人员未变：归属行仅 customer_id 冗余列同步为新客户。
			if item.CustomerID != replacement.ID {
				t.Fatalf("归属行客户列未更新: %#v", item)
			}
			if item.EmployeeID != before.EmployeeID || item.EmployeeName != before.EmployeeName ||
				item.SourceAssignmentID != before.SourceAssignmentID || item.AttributedAt != before.AttributedAt {
				t.Fatalf("归属行人员内容不应随换客户变化: before=%#v after=%#v", before, item)
			}
		}
		afterPersonnel, err := data.db.OrderPersonnel.Query().
			Where(orderpersonnelent.OrderIDEQ(created.ID)).All(ctx)
		if err != nil {
			t.Fatalf("查询换客户后订单人员失败: %v", err)
		}
		// 换入客户两岗与原岗位同源（创建人兼任）：人员集合保持不变。
		if len(afterPersonnel) != 4 {
			t.Fatalf("换客户后订单人员数 = %d，期望 4（创建人 + 三岗），error=%v", len(afterPersonnel), err)
		}
	})

	t.Run("草稿换客户缺岗位被拒绝", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		ctx := context.Background()
		created, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, fixture.validInput())
		if err != nil {
			t.Fatalf("创建草稿订单: %v", err)
		}
		bare, err := data.db.Partner.Create().
			SetOrganizationID(fixture.organizationID).
			SetCode("CUSTOMER-BARE-" + fixture.suffix).
			SetLegalName("缺岗换入客户-" + fixture.suffix).
			SetNormalizedName("缺岗换入客户-" + fixture.suffix).
			Save(ctx)
		if err != nil {
			t.Fatalf("创建缺岗换入客户失败: %v", err)
		}
		if _, err = data.db.PartnerRole.Create().
			SetPartnerID(bare.ID).
			SetRoleType(partnerroleent.RoleTypeCustomer).
			SetEnabled(true).
			Save(ctx); err != nil {
			t.Fatalf("创建缺岗换入客户角色失败: %v", err)
		}

		update := fixture.validUpdateInput()
		update.CustomerID = bare.ID
		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, created.ID, created.Version, update)
		if !errors.Is(err, biz.ErrOrderCustomerStaffMissing) {
			t.Fatalf("换入客户缺两岗应被拒绝，实际 %v", err)
		}
		reloaded, getErr := usecase.Get(ctx, fixture.organizationID, created.ID)
		if getErr != nil || reloaded.CustomerID != fixture.partnerID {
			t.Fatalf("拒绝换客户后订单客户不得变更: customer=%v error=%v", reloaded.CustomerID, getErr)
		}
	})

	t.Run("草稿换客户按新客户档案重挂业务客服", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		ctx := context.Background()
		created, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, fixture.validInput())
		if err != nil {
			t.Fatalf("创建草稿订单: %v", err)
		}
		replacement, err := data.db.Partner.Create().
			SetOrganizationID(fixture.organizationID).
			SetCode("CUSTOMER-RESTAFF-" + fixture.suffix).
			SetLegalName("换客户重挂客户-" + fixture.suffix).
			SetNormalizedName("换客户重挂客户-" + fixture.suffix).
			Save(ctx)
		if err != nil {
			t.Fatalf("创建换入客户失败: %v", err)
		}
		if _, err = data.db.PartnerRole.Create().
			SetPartnerID(replacement.ID).
			SetRoleType(partnerroleent.RoleTypeCustomer).
			SetEnabled(true).
			Save(ctx); err != nil {
			t.Fatalf("创建换入客户角色失败: %v", err)
		}
		newSales, err := data.db.User.Create().SetDisplayName("重挂销售-" + fixture.suffix).SetEnabled(true).SetIsBootstrapAdmin(false).Save(ctx)
		if err != nil {
			t.Fatalf("创建重挂销售失败: %v", err)
		}
		newService, err := data.db.User.Create().SetDisplayName("重挂客服-" + fixture.suffix).SetEnabled(true).SetIsBootstrapAdmin(false).Save(ctx)
		if err != nil {
			t.Fatalf("创建重挂客服失败: %v", err)
		}
		for _, assignment := range []struct {
			userID uuid.UUID
			role   partnerassignmentent.Role
		}{
			{newSales.ID, partnerassignmentent.RoleSALES},
			{newService.ID, partnerassignmentent.RoleCUSTOMER_SERVICE},
		} {
			if _, err = data.db.PartnerAssignment.Create().
				SetPartnerID(replacement.ID).
				SetUserID(assignment.userID).
				SetOrganizationID(fixture.organizationID).
				SetRole(assignment.role).
				Save(ctx); err != nil {
				t.Fatalf("创建换入客户岗位失败: %v", err)
			}
		}

		update := fixture.validUpdateInput()
		update.CustomerID = replacement.ID
		if _, err := usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, created.ID, created.Version, update); err != nil {
			t.Fatalf("草稿换客户失败: %v", err)
		}

		personnel, err := data.db.OrderPersonnel.Query().
			Where(orderpersonnelent.OrderIDEQ(created.ID)).All(ctx)
		if err != nil {
			t.Fatalf("查询换客户后订单人员失败: %v", err)
		}
		roleUser := make(map[string]uuid.UUID, len(personnel))
		for _, item := range personnel {
			roleUser[string(item.Role)] = item.UserID
		}
		if roleUser["SALES"] != newSales.ID || roleUser["CUSTOMER_SERVICE"] != newService.ID {
			t.Fatalf("换客户后业务/客服应重挂为新客户档案人员: %#v", roleUser)
		}
		// 归属快照固化创建时归属，不随换客户重拍。
		attributions, err := data.db.OrderCommissionAttribution.Query().
			Where(ordercommissionattributionent.OrderIDEQ(created.ID)).All(ctx)
		if err != nil || len(attributions) != 3 {
			t.Fatalf("换客户后归属行数 = %d，期望仍为 3，error=%v", len(attributions), err)
		}
		for _, item := range attributions {
			if item.CustomerID != replacement.ID {
				t.Fatalf("归属行客户列未同步: %#v", item)
			}
			if item.PersonnelRole == "SALES" && item.EmployeeID == newSales.ID {
				t.Fatalf("归属快照不应随换客户重拍销售归属: %#v", item)
			}
		}
	})

	t.Run("海运主单匹配、确认关联与修改门禁全生命周期", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		ctx := context.Background()

		// 1. 创建第 1 票订单，创建全新 MBL
		order1Input := fixture.validInput()
		order1Input.SeaMasterBillInput.MasterNo = "COSCO999901"
		order1, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, order1Input)
		if err != nil {
			t.Fatalf("创建订单1失败: %v", err)
		}
		if order1.SeaMasterBill == nil || order1.SeaMasterBill.MasterNo != "COSCO999901" || order1.SeaMasterBill.MemberCount != 1 {
			t.Fatalf("订单1主单概要异常: %#v", order1.SeaMasterBill)
		}

		// 2. 尝试创建第 2 票订单，使用相同 MBL No + 签发方，未指定 candidateID -> 必须拦截并要求确认
		order2DuplicateInput := fixture.validInput()
		order2DuplicateInput.SeaMasterBillInput.MasterNo = "cosco999901" // 小写测试
		_, err = usecase.Create(ctx, fixture.organizationID, fixture.actorID, order2DuplicateInput)
		if !errors.Is(err, biz.ErrSeaMasterBillConfirmationRequired) {
			t.Fatalf("未确认关联创建同主单应返回 ErrSeaMasterBillConfirmationRequired, 实际: %v", err)
		}

		// 3. 调用候选匹配查询
		matchResult, err := usecase.MatchSeaMasterBillCandidate(ctx, fixture.organizationID, fixture.shippingLineID, "cosco999901", nil, biz.OrderBusinessSE)
		if err != nil {
			t.Fatalf("匹配主单候选失败: %v", err)
		}
		if !matchResult.Matched || matchResult.Candidate == nil || matchResult.Candidate.MemberCount != 1 {
			t.Fatalf("候选匹配结果异常: %#v", matchResult)
		}

		// 4. 显式确认关联候选创建第 2 票订单
		order2Input := fixture.validInput()
		order2Input.SeaMasterBillInput.MasterNo = "COSCO999901"
		order2Input.SeaMasterBillInput.CandidateID = &matchResult.Candidate.ID
		order2Input.SeaMasterBillInput.ExpectedCandidateVersion = &matchResult.Candidate.Version
		order1Link, err := data.db.SeaMasterBillOrderLink.Query().Where(
			seamasterbillorderlink.OrganizationIDEQ(fixture.organizationID),
			seamasterbillorderlink.OrderIDEQ(order1.ID),
			seamasterbillorderlink.StatusEQ(seamasterbillorderlink.StatusACTIVE),
		).Only(ctx)
		if err != nil {
			t.Fatalf("读取订单1活动关联失败: %v", err)
		}
		order1TE, err := data.db.SeaTransportExecution.Get(ctx, order1Link.TransportExecutionID)
		if err != nil {
			t.Fatalf("读取订单1运输执行失败: %v", err)
		}
		order2Input.SeaMasterBillInput.CandidateTEID = &order1TE.ID
		order2Input.SeaMasterBillInput.ExpectedCandidateTEVersion = &order1TE.Version
		order2, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, order2Input)
		if err != nil {
			t.Fatalf("确认关联创建订单2失败: %v", err)
		}
		if order2.SeaMasterBill == nil || order2.SeaMasterBill.MasterBillID != matchResult.Candidate.ID || order2.SeaMasterBill.MemberCount != 2 {
			t.Fatalf("订单2主单关联异常: %#v", order2.SeaMasterBill)
		}

		// 5. 此时主单有 2 个成员，尝试单票修改主单号 -> 必须被拦截 (ErrSeaMasterBillCorrectionBlocked)
		order1UpdateAttempt := fixture.validUpdateInput()
		order1UpdateAttempt.SeaMasterBillInput.MasterNo = "COSCO999902"
		order1UpdateAttempt.SeaMasterBillInput.CorrectionReason = "尝试修改共享主单号"
		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order1.ID, order1.Version, order1UpdateAttempt)
		if !errors.Is(err, biz.ErrSeaMasterBillCorrectionBlocked) {
			t.Fatalf("多成员主单修改主单号应被拒绝, 实际: %v", err)
		}

		otherCarrier := fixture.createCarrier(ctx, "SHARED-OTHER-CARRIER-"+fixture.suffix)
		order1CarrierUpdateAttempt := fixture.validUpdateInput()
		order1CarrierUpdateAttempt.ShippingLineID = &otherCarrier.ID
		order1CarrierUpdateAttempt.SeaMasterBillInput.MasterNo = "COSCO999901"
		order1CarrierUpdateAttempt.SeaMasterBillInput.CorrectionReason = "尝试修改共享主单船公司"
		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order1.ID, order1.Version, order1CarrierUpdateAttempt)
		if !errors.Is(err, biz.ErrSeaMasterBillCorrectionBlocked) {
			t.Fatalf("多成员主单修改船公司应被拒绝, 实际: %v", err)
		}
		storedSharedOrder, err := data.db.Order.Get(ctx, order1.ID)
		if err != nil {
			t.Fatalf("读取共享主单成员订单: %v", err)
		}
		storedSharedMBL, err := data.db.SeaMasterBill.Get(ctx, order1.SeaMasterBill.MasterBillID)
		if err != nil {
			t.Fatalf("读取共享主单: %v", err)
		}
		if storedSharedOrder.ShippingLineID == nil || *storedSharedOrder.ShippingLineID != fixture.shippingLineID || storedSharedMBL.ShippingLineID != fixture.shippingLineID {
			t.Fatalf("共享主单换船公司被阻断后存在部分写入: order=%#v mbl=%#v", storedSharedOrder, storedSharedMBL)
		}

		// 6. 创建单票 MBL 的独立订单 3
		order3Input := fixture.validInput()
		order3Input.SeaMasterBillInput.MasterNo = "MSCU888801"
		order3, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, order3Input)
		if err != nil {
			t.Fatalf("创建订单3失败: %v", err)
		}

		// 7. 单票 MBL 修改主单号，未填写更正原因 -> 失败
		order3NoReason := fixture.validUpdateInput()
		order3NoReason.SeaMasterBillInput.MasterNo = "MSCU888802"
		order3NoReason.SeaMasterBillInput.ExpectedCandidateVersion = &order3.SeaMasterBill.Version
		order3NoReason.SeaMasterBillInput.CorrectionReason = ""
		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order3.ID, order3.Version, order3NoReason)
		if err == nil {
			t.Fatalf("单票修改主单号无原因应失败，实际成功")
		}

		// 8. 单票 MBL 修改主单号，填写更正原因 -> 成功
		order3WithReason := fixture.validUpdateInput()
		order3WithReason.SeaMasterBillInput.MasterNo = "MSCU888802"
		order3WithReason.SeaMasterBillInput.ExpectedCandidateVersion = &order3.SeaMasterBill.Version
		order3WithReason.SeaMasterBillInput.CorrectionReason = "输入录入错误更正"
		updatedOrder3, err := usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order3.ID, order3.Version, order3WithReason)
		if err != nil {
			t.Fatalf("单票修改主单号带原因更新失败: %v", err)
		}
		if updatedOrder3.SeaMasterBill == nil || updatedOrder3.SeaMasterBill.MasterNo != "MSCU888802" {
			t.Fatalf("更新后订单3主单号未变更: %#v", updatedOrder3.SeaMasterBill)
		}

		// 9. 单成员 MBL 更换船公司时，Order、TE、MBL 必须在同一事务内同步。
		newCarrier := fixture.createCarrier(ctx, "SINGLE-NEW-CARRIER-"+fixture.suffix)
		order3CarrierUpdate := fixture.validUpdateInput()
		order3CarrierUpdate.ShippingLineID = &newCarrier.ID
		order3CarrierUpdate.SeaMasterBillInput.MasterNo = "MSCU888802"
		order3CarrierUpdate.SeaMasterBillInput.ExpectedCandidateVersion = &updatedOrder3.SeaMasterBill.Version
		order3CarrierUpdate.SeaMasterBillInput.CorrectionReason = "更换船公司"
		updatedOrder3, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order3.ID, updatedOrder3.Version, order3CarrierUpdate)
		if err != nil {
			t.Fatalf("单成员主单更换船公司失败: %v", err)
		}
		if updatedOrder3.ShippingLineID == nil || *updatedOrder3.ShippingLineID != newCarrier.ID ||
			updatedOrder3.SeaMasterBill == nil || updatedOrder3.SeaMasterBill.ShippingLineID != newCarrier.ID {
			t.Fatalf("单成员更换船公司后三方不一致: %#v", updatedOrder3)
		}
	})

	t.Run("同组织同签发方同主单号并发创建只能成功一票", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		usecase := fixture.newUsecase()
		first := fixture.validInput()
		second := fixture.validInput()
		first.SeaMasterBillInput.MasterNo = "ONE" + strings.ToUpper(fixture.suffix)
		second.SeaMasterBillInput.MasterNo = first.SeaMasterBillInput.MasterNo

		results := runOrderWritesConcurrently(
			func(ctx context.Context) (*biz.Order, error) {
				return usecase.Create(ctx, fixture.organizationID, fixture.actorID, first)
			},
			func(ctx context.Context) (*biz.Order, error) {
				return usecase.Create(ctx, fixture.organizationID, fixture.actorID, second)
			},
		)
		successes, confirmations := 0, 0
		for _, result := range results {
			switch {
			case result.err == nil:
				successes++
			case errors.Is(result.err, biz.ErrSeaMasterBillConfirmationRequired):
				confirmations++
			default:
				t.Fatalf("并发同主单创建返回非预期结果: order=%#v error=%v", result.order, result.err)
			}
		}
		if successes != 1 || confirmations != 1 {
			t.Fatalf("并发同主单创建结果 success=%d confirmation=%d，期望各 1", successes, confirmations)
		}
		ctx := context.Background()
		for label, count := range map[string]int{
			"订单":   fixture.mustCountOrders(ctx),
			"运输执行": fixture.mustCountTransportExecutions(ctx),
			"共享主单": fixture.mustCountMasterBills(ctx),
			"活动关系": fixture.mustCountActiveMasterBillLinks(ctx),
		} {
			if count != 1 {
				t.Fatalf("并发同主单创建后%s数 = %d，期望 1", label, count)
			}
		}
	})

	t.Run("不同船公司允许使用相同主单号且一票只能有一个活动关系", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		ctx := context.Background()
		carrier := fixture.createCarrier(ctx, "OTHER-CARRIER-"+fixture.suffix)
		usecase := fixture.newUsecase()
		masterNo := "SAME" + strings.ToUpper(fixture.suffix)

		first := fixture.validInput()
		first.SeaMasterBillInput.MasterNo = masterNo
		created, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, first)
		if err != nil {
			t.Fatalf("创建第一签发方主单: %v", err)
		}
		second := fixture.validInput()
		second.SeaMasterBillInput.MasterNo = masterNo
		second.ShippingLineID = &carrier.ID
		if _, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, second); err != nil {
			t.Fatalf("不同船公司使用相同主单号: %v", err)
		}
		if count := fixture.mustCountMasterBills(ctx); count != 2 {
			t.Fatalf("不同船公司同号主单数 = %d，期望 2", count)
		}

		masterBill, err := data.db.SeaMasterBill.Query().Where(
			seamasterbill.OrganizationIDEQ(fixture.organizationID),
			seamasterbill.ShippingLineIDEQ(carrier.ID),
		).Only(ctx)
		if err != nil {
			t.Fatalf("读取第二船公司主单: %v", err)
		}
		createdLink, err := data.db.SeaMasterBillOrderLink.Query().Where(
			seamasterbillorderlink.OrganizationIDEQ(fixture.organizationID),
			seamasterbillorderlink.OrderIDEQ(created.ID),
			seamasterbillorderlink.StatusEQ(seamasterbillorderlink.StatusACTIVE),
		).Only(ctx)
		if err != nil {
			t.Fatalf("读取已创建订单活动关联失败: %v", err)
		}
		_, err = data.db.SeaMasterBillOrderLink.Create().
			SetOrganizationID(fixture.organizationID).
			SetMasterBillID(masterBill.ID).
			SetTransportExecutionID(createdLink.TransportExecutionID).
			SetDocumentStructure(seamasterbillorderlink.DocumentStructureHOUSE).
			SetOrderID(created.ID).
			SetStatus(seamasterbillorderlink.StatusACTIVE).
			SetStartedAt(time.Now().UTC()).
			Save(ctx)
		if !ent.IsConstraintError(err) {
			t.Fatalf("同一订单创建第二个活动主单关系应命中数据库唯一约束，实际: %v", err)
		}
	})

	t.Run("多成员共享MBL修改航程冲突阻断且目的地不参与共享校验", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		ctx := context.Background()
		usecase := fixture.newUsecase()

		destPort1 := fixture.createPort(ctx, "CN"+strings.ToUpper(fixture.suffix[:2])+"1", "目的港1")
		destPort2 := fixture.createPort(ctx, "CN"+strings.ToUpper(fixture.suffix[:2])+"2", "目的港2")

		masterNo := "VOY" + strings.ToUpper(fixture.suffix)
		first := fixture.validInput()
		first.SeaMasterBillInput.MasterNo = masterNo
		first.VesselVoyage = "EVER GIVEN / 001W"
		first.ETD = "2026-09-10T00:00:00Z"
		first.ETA = "2026-09-25T00:00:00Z"
		first.DestinationLocationID = &destPort1.ID

		order1, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, first)
		if err != nil {
			t.Fatalf("创建订单1: %v", err)
		}

		// 创建共享订单2
		second := fixture.validInput()
		second.SeaMasterBillInput.MasterNo = masterNo
		second.SeaMasterBillInput.CandidateID = &order1.SeaMasterBill.MasterBillID
		second.SeaMasterBillInput.ExpectedCandidateVersion = &order1.SeaMasterBill.Version
		order1ActiveLink, err := data.db.SeaMasterBillOrderLink.Query().Where(
			seamasterbillorderlink.OrganizationIDEQ(fixture.organizationID),
			seamasterbillorderlink.OrderIDEQ(order1.ID),
			seamasterbillorderlink.StatusEQ(seamasterbillorderlink.StatusACTIVE),
		).Only(ctx)
		if err != nil {
			t.Fatalf("读取共享订单1活动关联失败: %v", err)
		}
		order1ActiveTE, err := data.db.SeaTransportExecution.Get(ctx, order1ActiveLink.TransportExecutionID)
		if err != nil {
			t.Fatalf("读取共享订单1运输执行失败: %v", err)
		}
		second.SeaMasterBillInput.CandidateTEID = &order1ActiveTE.ID
		second.SeaMasterBillInput.ExpectedCandidateTEVersion = &order1ActiveTE.Version
		second.VesselVoyage = "EVER GIVEN / 001W"
		second.ETD = "2026-09-10T00:00:00Z"
		second.ETA = "2026-09-25T00:00:00Z"

		_, err = usecase.Create(ctx, fixture.organizationID, fixture.actorID, second)
		if err != nil {
			t.Fatalf("创建共享订单2: %v", err)
		}

		// 尝试修改订单1的船名航次与共享运输执行冲突 -> 必须阻断
		conflictUpdate := fixture.validUpdateInput()
		conflictUpdate.SeaMasterBillInput.MasterNo = masterNo
		conflictUpdate.VesselVoyage = "EVER GIVEN / 002E"
		conflictUpdate.ETD = "2026-09-10T00:00:00Z"
		conflictUpdate.ETA = "2026-09-25T00:00:00Z"

		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order1.ID, order1.Version, conflictUpdate)
		if !errors.Is(err, biz.ErrSeaMasterBillVoyageConflict) {
			t.Fatalf("修改多成员共享航程冲突应返回 ErrSeaMasterBillVoyageConflict, 实际: %v", err)
		}

		// 修改目的地不参与共享航程冲突校验 -> 必须成功
		destUpdate := fixture.validUpdateInput()
		destUpdate.SeaMasterBillInput.MasterNo = masterNo
		destUpdate.VesselVoyage = "EVER GIVEN / 001W"
		destUpdate.ETD = "2026-09-10T00:00:00Z"
		destUpdate.ETA = "2026-09-25T00:00:00Z"
		destUpdate.DestinationLocationID = &destPort2.ID

		updatedOrder1, err := usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order1.ID, order1.Version, destUpdate)
		if err != nil {
			t.Fatalf("修改目的地应成功: %v", err)
		}
		if updatedOrder1.DestinationLocationID == nil || *updatedOrder1.DestinationLocationID != destPort2.ID {
			t.Fatalf("目的地未正确更新: %v", updatedOrder1.DestinationLocationID)
		}
	})

	t.Run("单成员DRAFT状态MBL修改航程更新共享运输执行", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		ctx := context.Background()
		usecase := fixture.newUsecase()

		masterNo := "SINGLE" + strings.ToUpper(fixture.suffix)
		input := fixture.validInput()
		input.SeaMasterBillInput.MasterNo = masterNo
		input.VesselVoyage = "VESSEL A / 001"
		input.ETD = "2026-09-10T00:00:00Z"

		order, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, input)
		if err != nil {
			t.Fatalf("创建单票订单: %v", err)
		}

		// 单成员修改航程
		updateInput := fixture.validUpdateInput()
		updateInput.SeaMasterBillInput.MasterNo = masterNo
		updateInput.VesselVoyage = "VESSEL B / 002"
		updateInput.ETD = "2026-09-12T00:00:00Z"

		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order.ID, order.Version, updateInput)
		if !errors.Is(err, biz.ErrSeaMasterBillStatusConflict) {
			t.Fatalf("单成员修改航程缺少主单预期版本应冲突, 实际: %v", err)
		}
		storedBeforeRetry, err := fixture.data.db.Order.Query().Where(orderent.IDEQ(order.ID)).Only(ctx)
		if err != nil || storedBeforeRetry.Version != order.Version || storedBeforeRetry.VesselVoyage != "VESSEL A / 001" {
			t.Fatalf("版本冲突后订单写入未完整回滚: order=%#v error=%v", storedBeforeRetry, err)
		}

		updateInput.SeaMasterBillInput.ExpectedCandidateVersion = &order.SeaMasterBill.Version
		updated, err := usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order.ID, order.Version, updateInput)
		if err != nil {
			t.Fatalf("单成员更新草稿航程: %v", err)
		}
		if updated.VesselVoyage != "VESSEL B / 002" {
			t.Fatalf("订单船名航次未更新: %q", updated.VesselVoyage)
		}

		// 检查运输执行已同步更新
		te, err := fixture.data.db.SeaTransportExecution.Query().Where(
			seatransportexecution.OrganizationIDEQ(fixture.organizationID),
		).Only(ctx)
		if err != nil {
			t.Fatalf("读取运输执行: %v", err)
		}
		if te.VesselName != "VESSEL B" || te.VoyageNo != "002" {
			t.Fatalf("运输执行船名航次未更新: vessel=%q voyage=%q", te.VesselName, te.VoyageNo)
		}
		if updated.SeaMasterBill == nil || updated.SeaMasterBill.Version != order.SeaMasterBill.Version+1 {
			t.Fatalf("航程更新后主单候选版本未递增: before=%#v after=%#v", order.SeaMasterBill, updated.SeaMasterBill)
		}
	})

	t.Run("单成员草稿主单存在已确认分单时禁止更正身份或航程", func(t *testing.T) {
		fixture := newOrderPostgresFixture(t, data)
		ctx := context.Background()
		usecase := fixture.newUsecase()
		input := fixture.validInput()
		input.SeaMasterBillInput.MasterNo = "DOWN" + strings.ToUpper(fixture.suffix)
		input.VesselVoyage = "VESSEL A / 001"
		order, err := usecase.Create(ctx, fixture.organizationID, fixture.actorID, input)
		if err != nil {
			t.Fatalf("创建下游门禁测试订单: %v", err)
		}
		if _, err := fixture.data.db.OrderShippingDocument.Create().
			SetOrderID(order.ID).
			SetHouseNo("HBL-" + fixture.suffix).
			SetStatus(ordershippingdocumentent.StatusCONFIRMED).
			Save(ctx); err != nil {
			t.Fatalf("创建已确认分单事实: %v", err)
		}

		identityUpdate := fixture.validUpdateInput()
		identityUpdate.SeaMasterBillInput.MasterNo = "NEWDOWN" + strings.ToUpper(fixture.suffix)
		identityUpdate.SeaMasterBillInput.ExpectedCandidateVersion = &order.SeaMasterBill.Version
		identityUpdate.SeaMasterBillInput.CorrectionReason = "录入错误"
		identityUpdate.VesselVoyage = input.VesselVoyage
		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order.ID, order.Version, identityUpdate)
		if !errors.Is(err, biz.ErrSeaMasterBillCorrectionBlocked) {
			t.Fatalf("存在已确认分单时更正主单身份应被阻断, 实际: %v", err)
		}

		voyageUpdate := fixture.validUpdateInput()
		voyageUpdate.SeaMasterBillInput.MasterNo = input.SeaMasterBillInput.MasterNo
		voyageUpdate.SeaMasterBillInput.ExpectedCandidateVersion = &order.SeaMasterBill.Version
		voyageUpdate.VesselVoyage = "VESSEL B / 002"
		_, err = usecase.UpdateDraft(ctx, fixture.organizationID, fixture.actorID, order.ID, order.Version, voyageUpdate)
		if !errors.Is(err, biz.ErrSeaMasterBillCorrectionBlocked) {
			t.Fatalf("存在已确认分单时修改共享航程应被阻断, 实际: %v", err)
		}
		stored, err := fixture.data.db.Order.Query().Where(orderent.IDEQ(order.ID)).Only(ctx)
		if err != nil || stored.Version != order.Version || stored.VesselVoyage != input.VesselVoyage {
			t.Fatalf("下游门禁失败后订单写入未完整回滚: order=%#v error=%v", stored, err)
		}
	})
}

func (f *orderPostgresFixture) createPort(ctx context.Context, unlocode, name string) *ent.Port {
	port, err := f.data.db.Port.Create().
		SetUnLocode(unlocode).
		SetNameZh(name).
		SetNameEn(name).
		SetCountryCode("CN").
		SetTransportModes([]string{"SEA"}).
		SetSource("system").
		SetSortOrder(1).
		SetEnabled(true).
		Save(ctx)
	if err != nil {
		f.t.Fatalf("创建测试港口: %v", err)
	}
	f.portIDs = append(f.portIDs, port.ID)
	return port
}

func (f *orderPostgresFixture) mustCountOrders(ctx context.Context) int {
	count, err := f.data.db.Order.Query().Where(orderent.OrganizationIDEQ(f.organizationID)).Count(ctx)
	if err != nil {
		f.t.Fatalf("统计订单: %v", err)
	}
	return count
}

func (f *orderPostgresFixture) mustCountTransportExecutions(ctx context.Context) int {
	count, err := f.data.db.SeaTransportExecution.Query().Where(seatransportexecution.OrganizationIDEQ(f.organizationID)).Count(ctx)
	if err != nil {
		f.t.Fatalf("统计运输执行: %v", err)
	}
	return count
}

func (f *orderPostgresFixture) mustCountMasterBills(ctx context.Context) int {
	count, err := f.data.db.SeaMasterBill.Query().Where(seamasterbill.OrganizationIDEQ(f.organizationID)).Count(ctx)
	if err != nil {
		f.t.Fatalf("统计共享主单: %v", err)
	}
	return count
}

func (f *orderPostgresFixture) mustCountActiveMasterBillLinks(ctx context.Context) int {
	count, err := f.data.db.SeaMasterBillOrderLink.Query().Where(
		seamasterbillorderlink.OrganizationIDEQ(f.organizationID),
		seamasterbillorderlink.StatusEQ(seamasterbillorderlink.StatusACTIVE),
	).Count(ctx)
	if err != nil {
		f.t.Fatalf("统计活动主单关系: %v", err)
	}
	return count
}

func (f *orderPostgresFixture) createCarrier(ctx context.Context, code string) *ent.ShippingLine {
	line, err := f.data.db.ShippingLine.Create().
		SetScacCode(newTestSCAC()).
		SetNameZh("订单事务测试船公司-" + code).
		SetNameEn("Order transaction shipping line-" + code).
		SetCountryCode("CN").
		SetEnabled(true).
		Save(ctx)
	if err != nil {
		f.t.Fatalf("创建测试船公司: %v", err)
	}
	return line
}

func newOrderPostgresFixture(t *testing.T, data *Data) *orderPostgresFixture {
	t.Helper()
	fixture := createOrderPostgresFixture(t, data)
	t.Cleanup(fixture.cleanup)
	return fixture
}

func createOrderPostgresFixture(t *testing.T, data *Data) *orderPostgresFixture {
	t.Helper()
	ctx := context.Background()
	suffix := strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
	headquarters, err := data.db.Organization.Create().
		SetCode("ORDER-TX-" + suffix).
		SetName("订单事务集成测试总部-" + suffix).
		SetKind("system").
		SetBaseCurrency("CNY").
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试总部: %v", err)
	}
	organization, err := data.db.Organization.Create().
		SetCode("ORDER-COMPANY-" + suffix).
		SetName("订单事务集成测试公司-" + suffix).
		SetKind("company").
		SetBaseCurrency("CNY").
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试公司: %v", err)
	}
	fixture := &orderPostgresFixture{
		t: t, data: data, headquartersID: headquarters.ID, organizationID: organization.ID, suffix: suffix,
	}
	partner, err := data.db.Partner.Create().
		SetOrganizationID(organization.ID).
		SetCode("CUSTOMER-" + suffix).
		SetLegalName("订单事务测试客户-" + suffix).
		SetNormalizedName("订单事务测试客户-" + suffix).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试往来单位: %v", err)
	}
	fixture.partnerID = partner.ID
	if _, err = data.db.PartnerRole.Create().
		SetPartnerID(partner.ID).
		SetRoleType(partnerroleent.RoleTypeCustomer).
		SetEnabled(true).
		Save(ctx); err != nil {
		t.Fatalf("创建测试客户角色: %v", err)
	}
	if _, err = data.db.PartnerRole.Create().
		SetPartnerID(partner.ID).
		SetRoleType(partnerroleent.RoleTypeSupplier).
		SetEnabled(true).
		Save(ctx); err != nil {
		t.Fatalf("创建测试供应商角色: %v", err)
	}
	carrier, err := data.db.ShippingLine.Create().
		SetScacCode(newTestSCAC()).
		SetNameZh("订单事务测试船公司-" + suffix).
		SetNameEn("Order transaction shipping line-" + suffix).
		SetCountryCode("CN").
		SetEnabled(true).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试船公司: %v", err)
	}
	fixture.shippingLineID = carrier.ID

	actor, err := data.db.User.Create().
		SetDisplayName("订单事务测试用户-" + suffix).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试用户: %v", err)
	}
	fixture.actorID = actor.ID
	if _, err = data.db.Membership.Create().
		SetUserID(actor.ID).
		SetOrganizationID(organization.ID).
		SetEnabled(true).
		Save(ctx); err != nil {
		t.Fatalf("创建测试成员关系: %v", err)
	}
	// 业务/客服由客户档案带入：测试客户配置两岗在册人员（创建人兼任），
	// 与 validInput 的三岗输入同源，人员计数与归属快照口径保持不变。
	for _, assignmentRole := range []partnerassignmentent.Role{partnerassignmentent.RoleSALES, partnerassignmentent.RoleCUSTOMER_SERVICE} {
		if _, err = data.db.PartnerAssignment.Create().
			SetPartnerID(partner.ID).
			SetUserID(actor.ID).
			SetOrganizationID(organization.ID).
			SetRole(assignmentRole).
			Save(ctx); err != nil {
			t.Fatalf("创建测试客户岗位失败: %v", err)
		}
	}
	// 提成归属快照取自订单人员而非客户档案责任人，夹具不再预置客户责任人。

	if _, err = data.db.NumberRule.Create().
		SetOrganizationID(organization.ID).
		SetDocumentType(numberruleent.DocumentTypeOrder).
		SetPrefix("SE-").
		SetDateFormat(numberruleent.DateFormatYyyyMMdd).
		SetSequenceLength(5).
		SetResetPolicy(numberruleent.ResetPolicyDaily).
		SetEnabled(true).
		Save(ctx); err != nil {
		t.Fatalf("创建测试订单编号规则: %v", err)
	}
	return fixture
}

func newTestSCAC() string {
	id := uuid.New()
	return string([]byte{
		'A' + id[0]%26,
		'A' + id[1]%26,
		'A' + id[2]%26,
		'A' + id[3]%26,
	})
}

func (f *orderPostgresFixture) newUsecase() *biz.OrderUsecase {
	return biz.NewOrderUsecase(NewOrderRepo(f.data), NewSeaMasterBillRepo(f.data), NewSeaDocumentRepo(f.data), biz.NewPartnerCreditUsecase(NewFinanceBillRepo(f.data), biz.NewFinanceCustomSettingUsecase(NewFinanceCustomSettingRepo(f.data))), f.data)
}

func (f *orderPostgresFixture) validInput() *biz.Order {
	structure := biz.SeaDocumentStructureHouse
	return &biz.Order{
		CustomerID:     f.partnerID,
		ShippingLineID: &f.shippingLineID,
		BusinessType:   biz.OrderBusinessSE,
		TradeDirection: biz.OrderTradeExport,
		ETD:            "2026-09-10T00:00:00Z", ETA: "2026-09-25T00:00:00Z",
		TradeTerm:   biz.OrderTradeFOB,
		PaymentTerm: biz.OrderPaymentPrepaid,
		// 提成归属以订单人员为唯一真相：创建输入必须携带销售/操作/客服三岗
		// （同一成员可兼任多岗），否则被 biz 层缺岗门禁拒绝。
		PersonnelAssignments: []*biz.OrderPersonnel{
			{Role: biz.OrderPersonnelRoleSales, UserID: f.actorID, OrganizationID: f.organizationID},
			{Role: biz.OrderPersonnelRoleOperator, UserID: f.actorID, OrganizationID: f.organizationID},
			{Role: biz.OrderPersonnelRoleCustomerService, UserID: f.actorID, OrganizationID: f.organizationID},
		},
		SeaDocumentInput: &biz.SeaOrderDocumentInput{
			DocumentStructure: &structure,
			HouseBill: &biz.SeaHouseBillInput{
				HouseNo:      "HBL-" + strings.ToUpper(f.suffix[:8]) + strings.ToUpper(uuid.NewString()[:6]),
				IssuerSource: biz.SeaHouseBillIssuerSourceSelfOrganization,
			},
		},
		SeaMasterBillInput: &biz.SeaMasterBillInput{
			MasterNo: "COSCO0001",
		},
	}
}

// validUpdateInput 供不修改单证的 UpdateDraft 用例使用。
func (f *orderPostgresFixture) validUpdateInput() *biz.Order {
	// HOUSE 结构调整必须走专用模式切换命令；普通更新不携带单证输入
	input := f.validInput()
	input.SeaDocumentInput = nil
	return input
}

func runOrderWritesConcurrently(operations ...func(context.Context) (*biz.Order, error)) []orderWriteResult {
	start := make(chan struct{})
	results := make(chan orderWriteResult, len(operations))
	for _, operation := range operations {
		operation := operation
		go func() {
			<-start
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			order, err := operation(ctx)
			results <- orderWriteResult{order: order, err: err}
		}()
	}
	close(start)
	collected := make([]orderWriteResult, 0, len(operations))
	for range operations {
		collected = append(collected, <-results)
	}
	return collected
}

func (f *orderPostgresFixture) requireCommittedOrders(wantOrders int, wantSequence int64) {
	f.t.Helper()
	ctx := context.Background()
	orders, err := f.data.db.Order.Query().Where(orderent.OrganizationIDEQ(f.organizationID)).All(ctx)
	if err != nil || len(orders) != wantOrders {
		f.t.Fatalf("已提交订单数 = %d，期望 %d，error=%v", len(orders), wantOrders, err)
	}
	lifecycleCount, err := f.data.db.OrderLifecycleEvent.Query().Where(orderlifecycleeventent.HasOrderWith(orderent.OrganizationIDEQ(f.organizationID))).Count(ctx)
	if err != nil || lifecycleCount != wantOrders {
		f.t.Fatalf("已提交生命周期事件数 = %d，期望 %d，error=%v", lifecycleCount, wantOrders, err)
	}
	auditCount, err := f.data.db.AuditLog.Query().Where(auditlogent.OrganizationIDEQ(f.organizationID), auditlogent.ActionEQ("order.create")).Count(ctx)
	if err != nil || auditCount != wantOrders {
		f.t.Fatalf("已提交订单审计数 = %d，期望 %d，error=%v", auditCount, wantOrders, err)
	}
	personnelCount, err := f.data.db.OrderPersonnel.Query().Where(orderpersonnelent.OrganizationIDEQ(f.organizationID)).Count(ctx)
	if err != nil || personnelCount != wantOrders*4 {
		f.t.Fatalf("已提交订单人员数 = %d，期望 %d（每单创建人 + 三岗提成人员），error=%v", personnelCount, wantOrders*4, err)
	}
	sequences, err := f.data.db.NumberSequence.Query().Where(numbersequenceent.HasRuleWith(numberruleent.OrganizationIDEQ(f.organizationID))).All(ctx)
	if err != nil || len(sequences) != 1 || sequences[0].CurrentValue != wantSequence {
		f.t.Fatalf("已提交订单序列 = %#v，期望当前值 %d，error=%v", sequences, wantSequence, err)
	}
}

func (f *orderPostgresFixture) requireRolledBackState() {
	f.t.Helper()
	ctx := context.Background()
	orderCount, err := f.data.db.Order.Query().Where(orderent.OrganizationIDEQ(f.organizationID)).Count(ctx)
	if err != nil || orderCount != 0 {
		f.t.Fatalf("回滚后订单数 = %d，期望 0，error=%v", orderCount, err)
	}
	lifecycleCount, err := f.data.db.OrderLifecycleEvent.Query().Where(orderlifecycleeventent.HasOrderWith(orderent.OrganizationIDEQ(f.organizationID))).Count(ctx)
	if err != nil || lifecycleCount != 0 {
		f.t.Fatalf("回滚后生命周期事件数 = %d，期望 0，error=%v", lifecycleCount, err)
	}
	auditCount, err := f.data.db.AuditLog.Query().Where(auditlogent.OrganizationIDEQ(f.organizationID)).Count(ctx)
	if err != nil || auditCount != 0 {
		f.t.Fatalf("回滚后审计数 = %d，期望 0，error=%v", auditCount, err)
	}
	sequenceCount, err := f.data.db.NumberSequence.Query().Where(numbersequenceent.HasRuleWith(numberruleent.OrganizationIDEQ(f.organizationID))).Count(ctx)
	if err != nil || sequenceCount != 0 {
		f.t.Fatalf("回滚后订单序列数 = %d，期望 0，error=%v", sequenceCount, err)
	}
}

func (f *orderPostgresFixture) requireDraftUpdateResult() {
	f.t.Helper()
	ctx := context.Background()
	stored, err := f.data.db.Order.Query().Where(orderent.OrganizationIDEQ(f.organizationID)).Only(ctx)
	if err != nil {
		f.t.Fatalf("查询并发更新后的订单: %v", err)
	}
	if stored.Version != 2 {
		f.t.Fatalf("并发更新后订单版本 = %d，期望 2", stored.Version)
	}
	if stored.GoodsDescription != "并发修改一" && stored.GoodsDescription != "并发修改二" {
		f.t.Fatalf("并发更新后货物描述 = %q，期望为其中一个并发值", stored.GoodsDescription)
	}
	auditCount, err := f.data.db.AuditLog.Query().Where(auditlogent.OrganizationIDEQ(f.organizationID), auditlogent.ActionEQ("order.update")).Count(ctx)
	if err != nil || auditCount != 1 {
		f.t.Fatalf("并发更新后 order.update 审计数 = %d，期望 1，error=%v", auditCount, err)
	}
}

func (f *orderPostgresFixture) cleanup() {
	if f.deferCleanupToSchema {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	steps := []struct {
		name string
		run  func() error
	}{
		{name: "进口服务事件", run: func() error {
			_, err := f.data.db.OrderImportHandlingEvent.Delete().Where(handlingeventent.HasOrderWith(orderent.OrganizationIDEQ(f.organizationID))).Exec(ctx)
			return err
		}},
		{name: "进口服务", run: func() error {
			_, err := f.data.db.OrderImportHandling.Delete().Where(handlingent.HasOrderWith(orderent.OrganizationIDEQ(f.organizationID))).Exec(ctx)
			return err
		}},
		{name: "订单人员", run: func() error {
			_, err := f.data.db.OrderPersonnel.Delete().Where(orderpersonnelent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "订单生命周期事件", run: func() error {
			_, err := f.data.db.OrderLifecycleEvent.Delete().Where(orderlifecycleeventent.HasOrderWith(orderent.OrganizationIDEQ(f.organizationID))).Exec(ctx)
			return err
		}},
		{name: "订单分单", run: func() error {
			_, err := f.data.db.OrderShippingDocument.Delete().Where(ordershippingdocumentent.HasOrderWith(orderent.OrganizationIDEQ(f.organizationID))).Exec(ctx)
			return err
		}},
		{name: "订单提成归属快照", run: func() error {
			_, err := f.data.db.OrderCommissionAttribution.Delete().Where(ordercommissionattributionent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "海运分单", run: func() error {
			if _, err := f.data.db.SeaHouseBill.Update().Where(seahousebill.OrganizationIDEQ(f.organizationID)).ClearCurrentVersionID().Save(ctx); err != nil {
				return err
			}
			if _, err := f.data.db.SeaHouseBillVersion.Delete().Where(seahousebillversion.OrganizationIDEQ(f.organizationID)).Exec(ctx); err != nil {
				return err
			}
			_, err := f.data.db.SeaHouseBill.Delete().Where(seahousebill.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "海运主单关联", run: func() error {
			_, err := f.data.db.SeaMasterBillOrderLink.Delete().Where(seamasterbillorderlink.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "订单", run: func() error {
			_, err := f.data.db.Order.Delete().Where(orderent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "海运主单", run: func() error {
			_, err := f.data.db.SeaMasterBill.Delete().Where(seamasterbill.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "海运运输执行", run: func() error {
			_, err := f.data.db.SeaTransportExecution.Delete().Where(seatransportexecution.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "船公司", run: func() error {
			_, err := f.data.db.ShippingLine.Delete().Where(shippinglineent.ScacCodeHasPrefix("TEST-")).Exec(ctx)
			return err
		}},
		{name: "订单审计", run: func() error {
			_, err := f.data.db.AuditLog.Delete().Where(auditlogent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "订单序列", run: func() error {
			_, err := f.data.db.NumberSequence.Delete().Where(numbersequenceent.HasRuleWith(numberruleent.OrganizationIDEQ(f.organizationID))).Exec(ctx)
			return err
		}},
		{name: "订单编号规则", run: func() error {
			_, err := f.data.db.NumberRule.Delete().Where(numberruleent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "成员关系", run: func() error {
			_, err := f.data.db.Membership.Delete().Where(membershipent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "客户责任人", run: func() error {
			// 用例内经由客商用例创建的往来单位仍会写入责任人行，删除先于用户以
			// 满足外键顺序（夹具不再预置责任人，仅承担清理职责）。
			_, err := f.data.db.PartnerAssignment.Delete().Where(partnerassignmentent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "用户", run: func() error {
			_, err := f.data.db.User.Delete().Where(userent.IDEQ(f.actorID)).Exec(ctx)
			return err
		}},
		{name: "往来单位角色", run: func() error {
			_, err := f.data.db.PartnerRole.Delete().Where(partnerroleent.HasPartnerWith(partnerent.OrganizationIDEQ(f.organizationID))).Exec(ctx)
			return err
		}},
		{name: "往来单位", run: func() error {
			_, err := f.data.db.Partner.Delete().Where(partnerent.OrganizationIDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "港口", run: func() error {
			_, err := f.data.db.Port.Delete().Where(portent.IDIn(f.portIDs...)).Exec(ctx)
			return err
		}},
		{name: "组织", run: func() error {
			_, err := f.data.db.Organization.Delete().Where(organizationent.IDEQ(f.organizationID)).Exec(ctx)
			return err
		}},
		{name: "总部", run: func() error {
			_, err := f.data.db.Organization.Delete().Where(organizationent.IDEQ(f.headquartersID)).Exec(ctx)
			return err
		}},
	}
	for _, step := range steps {
		if err := step.run(); err != nil {
			f.t.Errorf("清理%s失败: %v", step.name, err)
			return
		}
	}
}
