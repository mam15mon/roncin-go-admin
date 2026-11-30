package biz

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/roncin/roncin-go-admin/server/internal/security/password"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
)

var (
	ErrAdminUserNotFound              = errors.NotFound("ADMIN_USER_NOT_FOUND", "用户不存在或不在当前工作台范围")
	ErrAdminUsernameExists            = errors.Conflict("ADMIN_USERNAME_EXISTS", "用户名已存在")
	ErrAdminUserSelfDelete            = errors.BadRequest("ADMIN_USER_SELF_DELETE", "不能移除当前登录账号或为其办理离职")
	ErrAdminUserLastMembership        = errors.BadRequest("ADMIN_USER_LAST_MEMBERSHIP", "在职用户必须保留至少一个有效组织；请先加入新组织或办理离职")
	ErrAdminUserTerminationRequired   = errors.BadRequest("ADMIN_USER_TERMINATION_REQUIRED", "停用员工请使用办理离职")
	ErrAdminUserAuthorizationRequired = errors.BadRequest("ADMIN_USER_AUTHORIZATION_REQUIRED", "外部身份账号必须通过身份授权流程启用")
)

// AdminUserOrganizationSummary 描述用户在某个启用组织的归属摘要。
type AdminUserOrganizationSummary struct {
	OrganizationID uuid.UUID
	Name           string
}

type AdminUser struct {
	ID                       uuid.UUID
	Username                 string
	DisplayName              string
	Email                    *string
	AvatarURL                *string
	DingTalkUnionID          *string
	DingTalkUserID           *string
	DingTalkName             *string
	PendingAssignment        bool
	DingTalkJobNumber        *string
	DingTalkMobile           *string
	DingTalkDepartments      []DingTalkDepartment
	DingTalkLastSyncedAt     *time.Time
	Enabled                  bool
	Status                   AdminUserStatus
	CurrentMembershipEnabled bool
	// CurrentOrganizationID 是锚定成员关系所在组织（用户管理工作台范围口径）。
	// 与权限解析的系统管理角色生效口径不同：系统管理工作台的用户管理覆盖全树，锚定成员
	// 关系可能落在任意组织，编辑时的角色提权校验与写入都按该组织执行。
	CurrentOrganizationID uuid.UUID
	HasPassword           bool
	RoleIDs               []uuid.UUID
	RoleCodes             []string
	RoleNames             []string
	Organizations         []*AdminUserOrganizationSummary
	CreatedAt             time.Time
	UpdatedAt             time.Time
}

type AdminUserStatus string

const (
	AdminUserStatusPendingAssignment       AdminUserStatus = "PENDING_ASSIGNMENT"
	AdminUserStatusActive                  AdminUserStatus = "ACTIVE"
	AdminUserStatusPendingAuthorization    AdminUserStatus = "PENDING_AUTHORIZATION"
	AdminUserStatusTerminated              AdminUserStatus = "TERMINATED"
	AdminUserStatusRemovedFromOrganization AdminUserStatus = "REMOVED_FROM_ORGANIZATION"
	AdminUserStatusDisabled                AdminUserStatus = "DISABLED"
)

type AdminUserListOptions struct {
	Page     int
	PageSize int
	Keyword  string
	Status   AdminUserStatus
	RoleID   *uuid.UUID
	// Enabled 过滤账号启用状态：nil=不过滤；true=在职；false=离职/停用。
	Enabled *bool
}

type AdminUserList = PagedList[*AdminUser]

func (uc *AdminUsecase) ListUsers(ctx context.Context, organizationID uuid.UUID, options AdminUserListOptions) (*AdminUserList, error) {
	if organizationID == uuid.Nil || !ValidListPagination(options.Page, options.PageSize) {
		return nil, ErrAdminInvalidArgument
	}
	if options.RoleID != nil && *options.RoleID == uuid.Nil {
		return nil, ErrAdminInvalidArgument
	}
	switch options.Status {
	case "", AdminUserStatusPendingAssignment, AdminUserStatusActive, AdminUserStatusDisabled, AdminUserStatusTerminated, AdminUserStatusPendingAuthorization, AdminUserStatusRemovedFromOrganization:
	default:
		return nil, ErrAdminInvalidArgument
	}
	options.Keyword = strings.TrimSpace(options.Keyword)
	return uc.repo.ListUsers(ctx, organizationID, options)
}
func (uc *AdminUsecase) CreateUser(ctx context.Context, organizationID, actorID uuid.UUID, input *AdminUser, plainPassword string, roleIDs []uuid.UUID) (*AdminUser, error) {
	if organizationID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrAdminInvalidArgument
	}
	if err := uc.validateRolesPrivilege(ctx, organizationID, actorID, organizationID, roleIDs); err != nil {
		return nil, err
	}
	normalized, err := normalizeUser(input)
	if err != nil || len(strings.TrimSpace(plainPassword)) < 12 {
		return nil, ErrAdminInvalidArgument
	}
	hash, err := password.Hash(plainPassword)
	if err != nil {
		return nil, fmt.Errorf("hash admin password: %w", err)
	}
	return uc.repo.CreateUser(ctx, organizationID, normalized, hash, roleIDs, adminAuditEvent(ctx, actorID, nil, "admin.user.create", normalized.Username))
}

func (uc *AdminUsecase) UpdateUser(ctx context.Context, organizationID, actorID, id uuid.UUID, input *AdminUser) (*AdminUser, error) {
	if principal, ok := PrincipalFromContext(ctx); ok && !principalIsSystemWorkspace(principal) {
		return nil, ErrPermissionDenied
	}
	if organizationID == uuid.Nil || actorID == uuid.Nil || id == uuid.Nil || input == nil {
		return nil, ErrAdminInvalidArgument
	}
	// 基础资料保存只校验当前工作台可见用户，角色通过明确的成员关系独立维护。
	current, err := uc.repo.GetUser(ctx, organizationID, id)
	if err != nil {
		return nil, err
	}
	normalized := input
	if current.DingTalkUnionID == nil {
		normalized, err = normalizeUser(input)
		if err != nil {
			return nil, err
		}
	}
	return uc.repo.UpdateUser(ctx, organizationID, id, normalized, adminAuditEvent(ctx, actorID, &id, "admin.user.update", ""))
}
func (uc *AdminUsecase) TerminateUser(ctx context.Context, organizationID, actorID, id uuid.UUID) error {
	if principal, ok := PrincipalFromContext(ctx); ok && !principalIsSystemWorkspace(principal) {
		return ErrPermissionDenied
	}
	if organizationID == uuid.Nil || actorID == uuid.Nil || id == uuid.Nil {
		return ErrAdminInvalidArgument
	}
	if actorID == id {
		return ErrAdminUserSelfDelete
	}
	return uc.repo.TerminateUser(ctx, organizationID, id, adminAuditEvent(ctx, actorID, &id, "admin.user.terminate", ""))
}
func (uc *AdminUsecase) AuthorizeDingTalkUser(ctx context.Context, sourceOrganizationID, actorID uuid.UUID, input *AdminUser, items []AdminUserMembershipCreation) (*AdminUser, error) {
	if !IsSystemWorkspace(ctx) {
		return nil, ErrPermissionDenied
	}
	if sourceOrganizationID == uuid.Nil || actorID == uuid.Nil || input == nil || input.ID == uuid.Nil {
		return nil, ErrAdminInvalidArgument
	}
	if err := validateDingTalkAssignmentItems(items); err != nil {
		return nil, err
	}
	notification := NewDingTalkUserAuthorizedNotification(input.ID)
	return uc.repo.AuthorizeDingTalkUser(ctx, sourceOrganizationID, &AdminUser{ID: input.ID}, items, notification, adminAuditEvent(ctx, actorID, &input.ID, "admin.user.dingtalk.authorize", ""))
}

// validateDingTalkAssignmentItems 允许组织角色选填，但首次开通整体必须具备角色。
func validateDingTalkAssignmentItems(items []AdminUserMembershipCreation) error {
	if len(items) == 0 || len(items) > MaxListPageSize {
		return ErrAdminInvalidArgument
	}
	seen := make(map[uuid.UUID]struct{}, len(items))
	hasRole := false
	for _, item := range items {
		if item.OrganizationID == uuid.Nil {
			return ErrAdminInvalidArgument
		}
		if _, exists := seen[item.OrganizationID]; exists {
			return ErrAdminInvalidArgument
		}
		seen[item.OrganizationID] = struct{}{}
		for _, id := range item.RoleIDs {
			if id == uuid.Nil {
				return ErrAdminInvalidArgument
			}
			hasRole = true
		}
	}
	if !hasRole {
		return ErrAdminInvalidArgument
	}
	return nil
}
func (uc *AdminUsecase) ResetUserPassword(ctx context.Context, organizationID, actorID, id uuid.UUID, plainPassword string, username *string) error {
	if principal, ok := PrincipalFromContext(ctx); ok && !principalIsSystemWorkspace(principal) {
		return ErrPermissionDenied
	}
	if organizationID == uuid.Nil || actorID == uuid.Nil || id == uuid.Nil || len(strings.TrimSpace(plainPassword)) < 12 {
		return ErrAdminInvalidArgument
	}
	var normalizedUsername *string
	if username != nil {
		trimmed := strings.ToLower(strings.TrimSpace(*username))
		if !validUsername(trimmed) {
			return ErrAdminInvalidArgument
		}
		normalizedUsername = &trimmed
	}
	hash, err := password.Hash(plainPassword)
	if err != nil {
		return fmt.Errorf("hash reset password: %w", err)
	}
	return uc.repo.ResetUserPassword(ctx, organizationID, id, hash, normalizedUsername, adminAuditEvent(ctx, actorID, &id, "admin.user.password.reset", ""))
}

var usernamePattern = regexp.MustCompile(`^[a-z0-9_.-]+$`)

func validUsername(value string) bool {
	return len(value) >= 3 && len(value) <= 64 && usernamePattern.MatchString(value)
}
func normalizeUser(input *AdminUser) (*AdminUser, error) {
	if input == nil || (input.ID == uuid.Nil && strings.TrimSpace(input.Username) == "") {
		return nil, ErrAdminInvalidArgument
	}
	output := *input
	output.Username = strings.ToLower(strings.TrimSpace(output.Username))
	output.DisplayName = strings.TrimSpace(output.DisplayName)
	if output.DisplayName == "" || (output.ID == uuid.Nil && !validUsername(output.Username)) {
		return nil, ErrAdminInvalidArgument
	}
	if output.Email != nil {
		value := strings.TrimSpace(*output.Email)
		output.Email = &value
	}
	return &output, nil
}

// ValidateDingTalkAssignmentPrivilege 在共享事务中复用用户角色提权画像校验。
func (uc *AdminUsecase) ValidateDingTalkAssignmentPrivilege(ctx context.Context, source, actor, target uuid.UUID, roles []uuid.UUID) error {
	return uc.validateRolesPrivilege(ctx, source, actor, target, roles)
}
