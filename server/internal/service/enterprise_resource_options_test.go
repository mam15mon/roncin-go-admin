package service

import (
	"context"
	"testing"

	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/enterprise_resource/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"google.golang.org/protobuf/proto"
)

type enterpriseResourceOptionsRepoStub struct {
	biz.EnterpriseResourceRepo
	searchCalls    int
	keyword        string
	page, pageSize int
	organizationID uuid.UUID
	partnerID      uuid.UUID
	prefill        *biz.EnterpriseResourcePartnerPrefill
}

func (stub *enterpriseResourceOptionsRepoStub) SearchCountryOptions(_ context.Context, keyword string, page, pageSize int) ([]*biz.EnterpriseResourceCountryOption, int64, error) {
	stub.searchCalls++
	stub.keyword, stub.page, stub.pageSize = keyword, page, pageSize
	return []*biz.EnterpriseResourceCountryOption{{Code: "CN", Name: "中国", NameEN: "China"}}, 123, nil
}

func (stub *enterpriseResourceOptionsRepoStub) GetPartnerPrefill(_ context.Context, organizationID, partnerID uuid.UUID) (*biz.EnterpriseResourcePartnerPrefill, error) {
	stub.organizationID, stub.partnerID = organizationID, partnerID
	return stub.prefill, nil
}

func TestEnterpriseResourceCountryOptionsPagination(t *testing.T) {
	repo := &enterpriseResourceOptionsRepoStub{}
	svc := NewEnterpriseResourceService(biz.NewEnterpriseResourceUsecase(repo, nil))
	ctx := enterpriseImportContext(uuid.New(), access.EnterpriseResourceRead)
	for _, request := range []*v1.SearchEnterpriseResourceCountryOptionsRequest{
		{Page: -1}, {PageSize: -1}, {PageSize: biz.MaxListPageSize + 1},
	} {
		if _, err := svc.SearchEnterpriseResourceCountryOptions(ctx, request); err != biz.ErrEnterpriseResourceInvalidArgument || repo.searchCalls != 0 {
			t.Fatalf("非法分页不得进入仓储，request=%v calls=%d err=%v", request, repo.searchCalls, err)
		}
	}
	for _, tc := range []struct{ page, size, wantPage, wantSize int32 }{
		{0, 0, 1, defaultListPageSize},
		{2, biz.MaxListPageSize, 2, biz.MaxListPageSize},
	} {
		response, err := svc.SearchEnterpriseResourceCountryOptions(ctx, &v1.SearchEnterpriseResourceCountryOptionsRequest{
			Keyword: "  中国  ", Page: tc.page, PageSize: tc.size,
		})
		if err != nil || repo.keyword != "中国" || repo.page != int(tc.wantPage) || repo.pageSize != int(tc.wantSize) {
			t.Fatalf("用例应接收规范化关键字及分页，repo=%+v err=%v", repo, err)
		}
		want := &v1.EnterpriseResourceCountryOption{Code: "CN", Name: "中国", NameEn: "China"}
		if !response.GetSuccess() || response.GetPage() != tc.wantPage || response.GetPageSize() != tc.wantSize || response.GetTotal() != 123 ||
			len(response.GetData()) != 1 || !proto.Equal(response.GetData()[0], want) {
			t.Fatalf("国家候选响应错误，response=%v", response)
		}
	}
}

func TestEnterpriseResourcePartnerPrefillResponse(t *testing.T) {
	organizationID, partnerID := uuid.New(), uuid.New()
	repo := &enterpriseResourceOptionsRepoStub{prefill: &biz.EnterpriseResourcePartnerPrefill{
		PartnerID: partnerID, Code: "ER-A", LegalName: "预填企业", NameEN: "Example Partner", UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		CountryCode: "CN", ProvinceCode: "310000000000", CityCode: "310100000000", DistrictCode: "310101000000",
		AddressDetail: "详细地址", RegisteredAddress: "注册地址", AddressEN: "English address",
		ContactName: "主联系人", ContactPhone: "123", Email: "contact@example.com",
	}}
	svc := NewEnterpriseResourceService(biz.NewEnterpriseResourceUsecase(repo, nil))
	ctx := enterpriseImportContext(organizationID, access.EnterpriseResourceRead)
	if _, err := svc.GetEnterpriseResourcePartnerPrefill(ctx, &v1.GetEnterpriseResourcePartnerPrefillRequest{PartnerId: "invalid"}); err != biz.ErrEnterpriseResourceInvalidArgument || repo.partnerID != uuid.Nil {
		t.Fatalf("非法客商 ID 不得进入仓储，err=%v", err)
	}
	response, err := svc.GetEnterpriseResourcePartnerPrefill(ctx, &v1.GetEnterpriseResourcePartnerPrefillRequest{PartnerId: partnerID.String()})
	if err != nil || repo.organizationID != organizationID || repo.partnerID != partnerID {
		t.Fatalf("应按当前公司及客商 ID 读取，repo=%+v err=%v", repo, err)
	}
	want := &v1.EnterpriseResourcePartnerPrefill{
		PartnerId: partnerID.String(), Code: "ER-A", LegalName: "预填企业", NameEn: "Example Partner", UnifiedSocialCreditCode: "91310000MA1FL7A21Q",
		CountryCode: "CN", ProvinceCode: "310000000000", CityCode: "310100000000", DistrictCode: "310101000000",
		AddressDetail: "详细地址", RegisteredAddress: "注册地址", AddressEn: "English address",
		ContactName: "主联系人", ContactPhone: "123", Email: "contact@example.com",
	}
	if !response.GetSuccess() || !proto.Equal(response.GetData(), want) {
		t.Fatalf("客商预填响应错误，response=%v", response)
	}
}

func TestEnterpriseResourceReadProjectionResponse(t *testing.T) {
	partnerID := uuid.New()
	response := enterpriseResourceToAPI(&biz.EnterpriseResource{
		ResourceType: biz.EnterpriseResourceAddressType,
		PartnerIDs:   []uuid.UUID{partnerID},
		Partners:     []*biz.EnterpriseResourcePartnerOption{{ID: partnerID, Code: "ER-A", Name: "关联企业"}},
		Address: &biz.EnterpriseResourceAddress{
			ProvinceCode: "310000000000", ProvinceName: "上海市", CityCode: "310100000000", CityName: "市辖区",
			DistrictCode: "310101000000", DistrictName: "黄浦区",
		},
	})
	wantPartner := &v1.EnterpriseResourcePartnerOption{Id: partnerID.String(), Code: "ER-A", Name: "关联企业"}
	if len(response.GetPartnerIds()) != 1 || response.GetPartnerIds()[0] != partnerID.String() ||
		len(response.GetPartners()) != 1 || !proto.Equal(response.GetPartners()[0], wantPartner) {
		t.Fatalf("关联 ID 与摘要响应错误，response=%v", response)
	}
	wantAddress := &v1.EnterpriseResourceAddress{
		ProvinceCode: "310000000000", ProvinceName: "上海市", CityCode: "310100000000", CityName: "市辖区",
		DistrictCode: "310101000000", DistrictName: "黄浦区",
	}
	if !proto.Equal(response.GetAddress(), wantAddress) {
		t.Fatalf("地区名响应错误，address=%v", response.GetAddress())
	}
}
