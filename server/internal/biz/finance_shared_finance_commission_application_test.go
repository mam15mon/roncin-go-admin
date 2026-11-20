package biz

import (
	"github.com/google/uuid"
	"time"
)

func newApplicationTestScope() WorkbenchScope {
	now := time.Now()
	return WorkbenchScope{CanOperateBusiness: true,
		OrganizationID: uuid.Must(uuid.NewV7()),
		UserID:         uuid.Must(uuid.NewV7()),
		Today:          FinanceBusinessDate(now),
		Now:            now,
	}
}
