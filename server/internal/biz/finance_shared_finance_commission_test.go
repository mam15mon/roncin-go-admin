package biz

import (
	"context"
	"github.com/google/uuid"
	"time"
)

type orderConfigNumberStub struct{ OrderConfigRepo }

func (orderConfigNumberStub) AllocateNumber(context.Context, uuid.UUID, DocumentType, time.Time) (*NumberRule, int64, error) {
	return &NumberRule{Prefix: "TC", DateFormat: DateFormatYYYYMMDD, SequenceLength: 6}, 1, nil
}
