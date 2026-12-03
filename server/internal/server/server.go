package server

import (
	"github.com/google/wire"
)

// ProviderSet is server providers.
var ProviderSet = wire.NewSet(NewSessionPolicy, NewGRPCServer, NewHTTPServer, NewMetricsServer, NewNotificationWorker, NewExchangeRateReminderWorker, NewDingTalkApprovalWorker, NewObjectDeletionWorker, NewDingTalkDirectoryWorker)
