package service

import (
	"archive/zip"
	"bytes"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	kratoshttp "github.com/go-kratos/kratos/v3/transport/http"
	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/xuri/excelize/v2"
	"google.golang.org/protobuf/encoding/protojson"
)

func openPartnerExcelForTest(t *testing.T, content []byte) *excelize.File {
	t.Helper()
	file, err := excelize.OpenReader(bytes.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = file.Close() })
	return file
}

func TestPartnerExcelImportTemplate(t *testing.T) {
	ctx := biz.WithPrincipal(t.Context(), partnerSettlementAccessPrincipal(uuid.New(), access.PartnerImport))
	service := &PartnerService{}
	template, err := service.DownloadPartnerImportTemplate(ctx, &v1.DownloadPartnerImportTemplateRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if !template.GetSuccess() || template.GetFileName() != "往来单位导入模板.xlsx" ||
		template.GetContentType() != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" {
		t.Fatalf("模板元信息不正确: %q %q", template.GetFileName(), template.GetContentType())
	}
	file := openPartnerExcelForTest(t, template.GetContent())
	sheet := file.GetSheetName(0)
	if sheet != "往来单位导入模板" {
		t.Fatalf("模板工作表 = %q", sheet)
	}
	rows, err := file.GetRows(sheet)
	want := [][]string{
		{"单位编码*", "企业名称*", "统一社会信用代码", "业务角色(如: 客户;供应商)", "注册地址", "主要联系人", "联系电话", "电子邮箱"},
		{"CUST001", "上海示例供应链管理有限公司", "91310000XXXXXXXXXX", "客户;供应商", "上海市黄浦区中山东一路1号", "张经理", "13800000000", "contact@example.com"},
		{"AGT001", "Pacific Logistics Global Ltd.", "", "国外代理", "100 Wall Street, New York, NY", "John Smith", "+1-212-555-0188", "john@pacificlogistics.com"},
	}
	if err != nil || !reflect.DeepEqual(rows, want) {
		t.Fatalf("模板行 = %v, 错误 = %v", rows, err)
	}
	panes, err := file.GetPanes(sheet)
	if err != nil || !panes.Freeze || panes.YSplit != 1 || panes.TopLeftCell != "A2" {
		t.Fatalf("模板首行冻结未生效: %+v, 错误 = %v", panes, err)
	}
	for i, wantWidth := range []float64{14, 30, 24, 28, 35, 14, 18, 26} {
		column, err := excelize.ColumnNumberToName(i + 1)
		if err != nil {
			t.Fatal(err)
		}
		width, err := file.GetColWidth(sheet, column)
		if err != nil || width != wantWidth {
			t.Fatalf("列 %s 宽度 = %v, 错误 = %v", column, width, err)
		}
		styleID, err := file.GetCellStyle(sheet, column+"1")
		if err != nil {
			t.Fatal(err)
		}
		style, err := file.GetStyle(styleID)
		if err != nil || style.Font == nil || !style.Font.Bold {
			t.Fatalf("列 %s 首行未加粗", column)
		}
	}
	parsed, err := service.ParsePartnerImportExcel(ctx, &v1.ParsePartnerImportExcelRequest{FileName: template.GetFileName(), FileContent: template.GetContent()})
	if err != nil || !parsed.GetSuccess() || len(parsed.GetItems()) != 2 || len(parsed.GetErrors()) != 0 {
		t.Fatalf("生成的模板应可直接预览: %+v, 错误 = %v", parsed, err)
	}
}

func TestPartnerExcelParseAliasesAndRowErrors(t *testing.T) {
	file := excelize.NewFile()
	defer file.Close()
	sheet := file.GetSheetName(0)
	if _, err := file.NewSheet("不解析"); err != nil {
		t.Fatal(err)
	}
	for cell, row := range map[string][]any{
		"A1": {"LEGAL_NAME", "code", "税号", "角色（可选）", "address", "contact", "手机", "email"},
		"A2": {" 示例企业 ", " 0001 ", " 信用代码 ", "客户,供应商；客户，国外代理;其他", "测试地址", "张经理", "0012345", "co@example.com"},
		"A4": {"缺编码"},
		"B5": {"0002"},
		"A6": {"未知角色企业", "0003", "", "未知角色"},
		"A7": {"当前视图默认角色企业", "0004"},
	} {
		if err := file.SetSheetRow(sheet, cell, &row); err != nil {
			t.Fatal(err)
		}
	}
	buffer, err := file.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	preview, err := parsePartnerImportWorkbook("同行资料.XLSX", buffer.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	items := preview.GetItems()
	if len(items) != 2 || !reflect.DeepEqual(preview.GetErrors(), []string{
		"第 4 行: 单位编码缺失", "第 5 行: 企业名称缺失", "第 6 行: 未识别到有效业务角色",
	}) {
		t.Fatalf("预览行和错误不正确: %+v", preview)
	}
	item := items[0]
	if item.GetCode() != "0001" || item.GetLegalName() != "示例企业" ||
		item.GetUnifiedSocialCreditCode() != "信用代码" || item.GetRegisteredAddress() != "测试地址" {
		t.Fatalf("容错表头和数据清理结果不正确: %+v", item)
	}
	wantRoles := []v1.PartnerRoleType{
		v1.PartnerRoleType_PARTNER_ROLE_TYPE_CUSTOMER,
		v1.PartnerRoleType_PARTNER_ROLE_TYPE_SUPPLIER,
		v1.PartnerRoleType_PARTNER_ROLE_TYPE_FOREIGN_AGENT,
	}
	if len(item.GetRoles()) != len(wantRoles) {
		t.Fatalf("角色没有按输入顺序去重: %+v", item.GetRoles())
	}
	for i, role := range item.GetRoles() {
		if role.GetType() != wantRoles[i] || !role.GetEnabled() {
			t.Fatalf("角色不正确: %+v", role)
		}
	}
	contacts := item.GetContacts()
	if len(contacts) != 1 || contacts[0].GetName() != "张经理" || contacts[0].GetPhone() != "0012345" ||
		contacts[0].GetEmail() != "co@example.com" || !contacts[0].GetIsPrimary() {
		t.Fatalf("主联系人不正确: %+v", contacts)
	}
	if items[1].GetCode() != "0004" || len(items[1].GetRoles()) != 0 || len(items[1].GetContacts()) != 0 {
		t.Fatalf("空选填字段应留给导入提交处理: %+v", items[1])
	}
}

func TestPartnerExcelRejectsInvalidAndOversizedFiles(t *testing.T) {
	file := excelize.NewFile()
	defer file.Close()
	workbook, err := file.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	reader, err := zip.NewReader(bytes.NewReader(workbook.Bytes()), int64(workbook.Len()))
	if err != nil {
		t.Fatal(err)
	}
	var expanded bytes.Buffer
	writer := zip.NewWriter(&expanded)
	for _, entry := range reader.File {
		if err := writer.Copy(entry); err != nil {
			t.Fatal(err)
		}
	}
	entry, err := writer.Create("xl/worksheets/extra.xml")
	if err != nil {
		t.Fatal(err)
	}
	block := make([]byte, 1<<20)
	for range 33 {
		if _, err := entry.Write(block); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if expanded.Len() >= partnerImportMaxBytes {
		t.Fatal("压缩样本须低于原文件大小上限，以便单独验证解压限制")
	}
	for _, test := range []struct {
		name     string
		fileName string
		content  []byte
	}{
		{"旧版扩展名", "partners.xls", workbook.Bytes()},
		{"空上传", "partners.xlsx", nil},
		{"非法文件", "partners.xlsx", []byte("不是 Excel 文件")},
		{"原文件超限", "partners.xlsx", make([]byte, partnerImportMaxBytes+1)},
		{"总解压大小超限", "partners.xlsx", expanded.Bytes()},
	} {
		t.Run(test.name, func(t *testing.T) {
			if result, err := parsePartnerImportWorkbook(test.fileName, test.content); err != errPartnerImportWorkbook || result != nil {
				t.Fatalf("应拒绝上传: 结果 = %v, 错误 = %v", result, err)
			}
		})
	}
}

func TestPartnerExcelExport(t *testing.T) {
	companyID := uuid.New()
	ctx := biz.WithPrincipal(t.Context(), partnerSettlementAccessPrincipal(companyID, access.PartnerExport))
	partner := &biz.Partner{
		OrganizationID: companyID, Code: "0001", LegalName: "导出测试公司",
		UnifiedSocialCreditCode: "91310000XXXXXXXXXX", RegisteredAddress: "上海测试地址", Enabled: true,
		Roles: []*biz.PartnerRole{
			{Type: biz.PartnerRoleCustomer, Blacklisted: true, SettlementRule: &biz.PartnerSettlementRule{PaymentTermsDays: new(30)}},
			{Type: biz.PartnerRoleSupplier, Enabled: true, Blacklisted: true},
			{Type: biz.PartnerRoleForeignAgent, Enabled: true},
		},
		Contacts:  []*biz.PartnerContact{{Name: "王联系", Phone: "13800000000"}, {Phone: "0002"}, {}, {Name: "张联系"}},
		UpdatedAt: time.Date(2026, 9, 20, 21, 2, 3, 0, time.UTC),
	}
	service := &PartnerService{usecase: biz.NewPartnerUsecase(&partnerSettlementAccessRepo{item: partner})}
	response, err := service.ExportPartners(ctx, &v1.ExportPartnersRequest{ViewTitle: new("正式客户")})
	if err != nil {
		t.Fatal(err)
	}
	if !response.GetSuccess() || response.GetFileName() != "正式客户档案列表.xlsx" ||
		response.GetContentType() != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" || response.GetExportedCount() != 1 {
		t.Fatalf("导出元信息不正确: %q %q %d", response.GetFileName(), response.GetContentType(), response.GetExportedCount())
	}
	file := openPartnerExcelForTest(t, response.GetContent())
	sheet := file.GetSheetName(0)
	if sheet != "正式客户档案" {
		t.Fatalf("导出工作表 = %q", sheet)
	}
	rows, err := file.GetRows(sheet)
	want := [][]string{
		{"单位编码", "企业名称", "统一社会信用代码", "注册地址", "启用状态", "业务角色", "主要联系人", "更新时间"},
		{"0001", "导出测试公司", "91310000XXXXXXXXXX", "上海测试地址", "启用", "客户(停用);供应商(黑名单);国外代理", "王联系(13800000000); (0002); 张联系", "2026-09-21 05:02:03"},
	}
	if err != nil || !reflect.DeepEqual(rows, want) {
		t.Fatalf("导出工作表的列和内容不正确: %+v, 错误 = %v", rows, err)
	}
}

func TestPartnerExcelExportSheetNames(t *testing.T) {
	for _, test := range []struct{ title, fileName, sheetName string }{
		{"", "往来单位档案列表.xlsx", "往来单位档案"},
		{" \\/:*?[]' ", "往来单位档案列表.xlsx", "往来单位档案"},
		{"名称" + strings.Repeat("测", 34), "名称" + strings.Repeat("测", 34) + "档案列表.xlsx", "名称" + strings.Repeat("测", 27) + "档案"},
	} {
		name, content, err := buildPartnerExportWorkbook(test.title, nil)
		if err != nil {
			t.Fatal(err)
		}
		file := openPartnerExcelForTest(t, content)
		if name != test.fileName || file.GetSheetName(0) != test.sheetName {
			t.Fatalf("文件名 = %q, 工作表 = %q", name, file.GetSheetName(0))
		}
	}
}

func TestPartnerExcelHTTPDownloadRoutes(t *testing.T) {
	company := uuid.New()
	ctx := biz.WithPrincipal(t.Context(), partnerSettlementAccessPrincipal(company, access.PartnerImport, access.PartnerExport))
	service := &PartnerService{usecase: biz.NewPartnerUsecase(&partnerSettlementAccessRepo{item: &biz.Partner{OrganizationID: company, Code: "0001"}})}
	server := kratoshttp.NewServer()
	v1.RegisterPartnerServiceHTTPServer(server, service)

	templateRecorder := httptest.NewRecorder()
	server.ServeHTTP(templateRecorder, httptest.NewRequestWithContext(ctx, http.MethodGet, "/api/v1/partners/import-template", nil))
	template := &v1.DownloadPartnerImportTemplateResponse{}
	if templateRecorder.Code != http.StatusOK {
		t.Fatalf("模板下载路由返回 %d: %s", templateRecorder.Code, templateRecorder.Body.String())
	}
	if err := protojson.Unmarshal(templateRecorder.Body.Bytes(), template); err != nil || !template.GetSuccess() || len(template.GetContent()) == 0 {
		t.Fatalf("模板下载未返回 Excel: %v", err)
	}

	exportRecorder := httptest.NewRecorder()
	server.ServeHTTP(exportRecorder, httptest.NewRequestWithContext(ctx, http.MethodGet, "/api/v1/partners/export?viewTitle=Customers", nil))
	export := &v1.ExportPartnersResponse{}
	if exportRecorder.Code != http.StatusOK {
		t.Fatalf("导出路由返回 %d: %s", exportRecorder.Code, exportRecorder.Body.String())
	}
	if err := protojson.Unmarshal(exportRecorder.Body.Bytes(), export); err != nil || !export.GetSuccess() || export.GetFileName() != "Customers档案列表.xlsx" || export.GetExportedCount() != 1 || len(export.GetContent()) == 0 {
		t.Fatalf("导出路由未返回所选视图与 Excel 文件: %q, %v", export.GetFileName(), err)
	}
}
