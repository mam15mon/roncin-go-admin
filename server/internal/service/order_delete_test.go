package service

import (
	"context"
	"slices"
	"testing"

	"github.com/google/uuid"

	v1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

type orderDeleteServiceRepo struct {
	biz.OrderRepo
	order  *biz.Order
	delete func(uuid.UUID, uuid.UUID, uuid.UUID, uint64, string) error
}

func (s orderDeleteServiceRepo) Get(_ context.Context, org, id uuid.UUID) (*biz.Order, error) {
	if org != s.order.OrganizationID || id != s.order.ID {
		return nil, biz.ErrOrderNotFound
	}
	return s.order, nil
}

func (s orderDeleteServiceRepo) DeleteDraft(_ context.Context, org, actor, id uuid.UUID, version uint64, reason string) error {
	return s.delete(org, actor, id, version, reason)
}

func TestDeleteOrderServiceAndActionRequireSameBusinessPermission(t *testing.T) {
	org, id, actor := uuid.New(), uuid.New(), uuid.New()
	order := &biz.Order{ID: id, OrganizationID: org, BusinessType: biz.OrderBusinessAI, AllowedActions: []biz.OrderAllowedAction{biz.OrderActionDelete}}
	for _, tc := range []struct {
		name       string
		permission string
		want       error
	}{
		{"只读", access.OrderPermission(access.OrderBusinessAI, access.OrderRead), biz.ErrPermissionDenied},
		{"异品类", access.OrderPermission(access.OrderBusinessAE, access.OrderDelete), biz.ErrPermissionDenied},
		{"本品类", access.OrderPermission(access.OrderBusinessAI, access.OrderDelete), nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			principal := &biz.Principal{UserID: actor,
				Organization:      biz.Organization{ID: org, Kind: biz.OrganizationKindCompany},
				OrganizationNodes: []biz.OrganizationScopeNode{{ID: org, Kind: biz.OrganizationKindCompany}},
				RoleGrants:        []biz.RoleGrant{{DataScope: biz.DataScopeOrganization, Permissions: map[string]struct{}{tc.permission: {}}}},
			}
			writable := tc.want == nil
			actions := orderToAPIForPrincipal(principal, order).GetAllowedActions()
			if slices.Contains(actions, v1.OrderAllowedAction_ORDER_ALLOWED_ACTION_DELETE) != writable {
				t.Fatalf("无效的动作投影: %v", actions)
			}
			called := false
			repo := orderDeleteServiceRepo{order: order, delete: func(gotOrg, gotActor, gotID uuid.UUID, version uint64, reason string) error {
				called = true
				if gotOrg != org || gotActor != actor || gotID != id || version != 7 || reason != "录错了" {
					t.Fatal("删除没有传递授权目标、版本及原因")
				}
				return nil
			}}
			service := NewOrderService(biz.NewOrderUsecase(repo, nil, nil, nil, nil))
			res, err := service.DeleteOrder(biz.WithPrincipal(t.Context(), principal), &v1.DeleteOrderRequest{Id: id.String(), ExpectedVersion: 7, Reason: " 录错了 "})
			if err != tc.want || called != writable || res.GetSuccess() != writable {
				t.Fatalf("删除结果 = %+v, %v, called=%t", res, err, called)
			}
		})
	}
}
