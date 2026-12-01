GOHOSTOS:=$(shell go env GOHOSTOS)
GOPATH:=$(shell go env GOPATH)
VERSION ?= $(shell git describe --tags --always)

.PHONY: init
# init env
init:
	go install github.com/google/wire/cmd/wire@latest
	go install github.com/bufbuild/buf/cmd/buf@latest

.PHONY: config
# generate internal proto
config:
	buf generate --template buf.gen.config.yaml

.PHONY: api
# generate api proto
api:
	buf generate --template buf.gen.yaml
	go generate ./internal/server

.PHONY: build build-server build-migrate
# 构建静态服务和独立迁移工具
build: build-server build-migrate

# 构建服务，完整生产发布须先暂存前端静态资源
build-server: | bin
	CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags "-X main.Version=$(VERSION)" -o bin/roncin-server ./cmd/server

# 构建独立迁移工具
build-migrate: | bin
	CGO_ENABLED=0 go build -mod=readonly -trimpath -o bin/roncin-migrate ./cmd/migrate

bin:
	mkdir -p $@

.PHONY: generate
# generate
generate:
	go generate ./...
	go mod tidy

.PHONY: lint
# 检查 Protobuf 契约
lint:
	buf lint

.PHONY: vuln
# 扫描可达的 Go 漏洞
vuln:
	node --test ../scripts/check-server-vuln.test.mjs
	node ../scripts/check-server-vuln.mjs

.PHONY: check
# 检查服务端源码与依赖
check: lint
	go test ./...
	go vet ./...
	$(MAKE) vuln

.PHONY: all
# generate all
all:
	make api
	make config
	make generate

# show help
help:
	@echo ''
	@echo 'Usage:'
	@echo ' make [target]'
	@echo ''
	@echo 'Targets:'
	@awk '/^[a-zA-Z\-\_0-9]+:/ { \
	helpMessage = match(lastLine, /^# (.*)/); \
		if (helpMessage) { \
			helpCommand = substr($$1, 0, index($$1, ":")); \
			helpMessage = substr(lastLine, RSTART + 2, RLENGTH); \
			printf "\033[36m%-22s\033[0m %s\n", helpCommand,helpMessage; \
		} \
	} \
	{ lastLine = $$0 }' $(MAKEFILE_LIST)

.DEFAULT_GOAL := help
