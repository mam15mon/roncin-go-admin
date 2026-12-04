package biz

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
)

type draftDeleteRepoStub struct {
	OrderRepo
	delete func(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, uint64, string) error
}

func (s draftDeleteRepoStub) DeleteDraft(ctx context.Context, org, actor, id uuid.UUID, version uint64, reason string) error {
	return s.delete(ctx, org, actor, id, version, reason)
}

func TestDeleteDraftValidatesAndTrimsReason(t *testing.T) {
	org, actor, id := uuid.New(), uuid.New(), uuid.New()
	reason := strings.Repeat("误", 500)
	usecase := NewOrderUsecase(draftDeleteRepoStub{delete: func(ctx context.Context, gotOrg, gotActor, gotID uuid.UUID, version uint64, gotReason string) error {
		if gotOrg != org || gotActor != actor || gotID != id || version != 4 || gotReason != reason {
			t.Fatalf("仓储收到不正确的删除命令: %v %v %v %d %q", gotOrg, gotActor, gotID, version, gotReason)
		}
		return ErrOrderDeleteConflict
	}}, nil, nil, nil, nil)
	for _, tc := range []struct {
		name    string
		id      uuid.UUID
		version uint64
		reason  string
		want    error
	}{
		{"无订单", uuid.Nil, 4, reason, ErrOrderDeleteInvalidArgument},
		{"无版本", id, 0, reason, ErrOrderDeleteInvalidArgument},
		{"空原因", id, 4, "　\t ", ErrOrderDeleteInvalidArgument},
		{"原因超限", id, 4, reason + "建", ErrOrderDeleteInvalidArgument},
		{"边界字符数", id, 4, "　" + reason + "\t", ErrOrderDeleteConflict},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := usecase.DeleteDraft(t.Context(), org, actor, tc.id, tc.version, tc.reason); err != tc.want {
				t.Fatalf("删除命令错误 = %v，期望 %v", err, tc.want)
			}
		})
	}
}
