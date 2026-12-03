package service

import (
	"bytes"
	"context"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/go-kratos/kratos/v3/errors"
	v1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/xuri/excelize/v2"
)

const (
	partnerExcelContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	partnerImportSheetName  = "往来单位导入模板"
	partnerImportMaxBytes   = 10 << 20
)

var errPartnerImportWorkbook = errors.BadRequest(
	"PARTNER_IMPORT_WORKBOOK_INVALID", "请上传有效的 .xlsx 文件，文件大小不得超过 10 MB",
)

var partnerImportColumns = [...][]string{
	{"单位编码", "编码", "code"},
	{"企业名称", "名称", "legalName", "legal_name"},
	{"统一社会信用代码", "信用代码", "税号", "uscc"},
	{"业务角色", "角色", "roles"},
	{"注册地址", "地址", "address"},
	{"联系人", "主要联系人", "contact"},
	{"联系电话", "电话", "手机", "phone"},
	{"电子邮箱", "邮箱", "email"},
}

var partnerExcelRoleLabels = map[biz.PartnerRoleType]string{
	biz.PartnerRoleCustomer:     "客户",
	biz.PartnerRoleSupplier:     "供应商",
	biz.PartnerRoleForeignAgent: "国外代理",
}

func (s *PartnerService) DownloadPartnerImportTemplate(ctx context.Context, _ *v1.DownloadPartnerImportTemplateRequest) (*v1.DownloadPartnerImportTemplateResponse, error) {
	if err := biz.RequireOperatingCompany(ctx); err != nil {
		return nil, err
	}
	content, err := buildPartnerWorkbook(partnerImportSheetName, [][]any{
		{"单位编码*", "企业名称*", "统一社会信用代码", "业务角色(如: 客户;供应商)", "注册地址", "主要联系人", "联系电话", "电子邮箱"},
		{"CUST001", "上海示例供应链管理有限公司", "91310000XXXXXXXXXX", "客户;供应商", "上海市黄浦区中山东一路1号", "张经理", "13800000000", "contact@example.com"},
		{"AGT001", "Pacific Logistics Global Ltd.", "", "国外代理", "100 Wall Street, New York, NY", "John Smith", "+1-212-555-0188", "john@pacificlogistics.com"},
	}, []float64{14, 30, 24, 28, 35, 14, 18, 26}, true)
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.DownloadPartnerImportTemplateResponse{
		FileName: partnerImportSheetName + ".xlsx", ContentType: partnerExcelContentType, Content: content,
	}), nil
}

func (s *PartnerService) ParsePartnerImportExcel(ctx context.Context, request *v1.ParsePartnerImportExcelRequest) (*v1.ParsePartnerImportExcelResponse, error) {
	if err := biz.RequireOperatingCompany(ctx); err != nil {
		return nil, err
	}
	result, err := parsePartnerImportWorkbook(request.GetFileName(), request.GetFileContent())
	if err != nil {
		return nil, err
	}
	return ok(ctx, result), nil
}

func parsePartnerImportWorkbook(fileName string, content []byte) (*v1.ParsePartnerImportExcelResponse, error) {
	if !strings.EqualFold(filepath.Ext(strings.TrimSpace(fileName)), ".xlsx") || len(content) == 0 || len(content) > partnerImportMaxBytes {
		return nil, errPartnerImportWorkbook
	}
	workbook, err := excelize.OpenReader(bytes.NewReader(content), excelize.Options{
		UnzipSizeLimit: 32 << 20, UnzipXMLSizeLimit: 8 << 20,
	})
	if workbook != nil {
		defer workbook.Close()
	}
	if err != nil {
		return nil, errPartnerImportWorkbook
	}

	sheet := workbook.GetSheetName(0)
	if sheet == "" {
		return &v1.ParsePartnerImportExcelResponse{Errors: []string{"Excel 工作表为空"}}, nil
	}
	rows, err := workbook.Rows(sheet)
	if err != nil {
		return nil, errPartnerImportWorkbook
	}
	defer rows.Close()

	result := &v1.ParsePartnerImportExcelResponse{}
	var columns [len(partnerImportColumns)]int
	for rowNumber := 1; rows.Next(); rowNumber++ {
		cells, err := rows.Columns()
		if err != nil {
			return nil, errPartnerImportWorkbook
		}
		if rowNumber == 1 {
			columns = partnerImportColumnIndexes(cells)
			continue
		}
		if !slices.ContainsFunc(cells, func(value string) bool { return strings.TrimSpace(value) != "" }) {
			continue
		}
		var values [len(partnerImportColumns)]string
		for index, column := range columns {
			if column >= 0 && column < len(cells) {
				values[index] = strings.TrimSpace(cells[column])
			}
		}
		item, issue := partnerImportRow(values)
		if issue != "" {
			result.Errors = append(result.Errors, fmt.Sprintf("第 %d 行: %s", rowNumber, issue))
			continue
		}
		result.Items = append(result.Items, item)
	}
	if rows.Error() != nil {
		return nil, errPartnerImportWorkbook
	}
	if len(result.Items) == 0 && len(result.Errors) == 0 {
		result.Errors = []string{"未在 Excel 中解析到任何有效数据行"}
	}
	return result, nil
}

func partnerImportColumnIndexes(headers []string) [len(partnerImportColumns)]int {
	var columns [len(partnerImportColumns)]int
	punctuation := strings.NewReplacer("*", "", "（", "", "）", "", "(", "", ")", "")
	for index, aliases := range partnerImportColumns {
		columns[index] = slices.IndexFunc(headers, func(header string) bool {
			clean := strings.TrimSpace(punctuation.Replace(header))
			return slices.ContainsFunc(aliases, func(alias string) bool {
				return strings.Contains(clean, alias) || strings.EqualFold(clean, alias)
			})
		})
	}
	return columns
}

func partnerImportRow(values [len(partnerImportColumns)]string) (*v1.PartnerImportItemInput, string) {
	code, name, uscc, roleText := values[0], values[1], values[2], values[3]
	address, contact, phone, email := values[4], values[5], values[6], values[7]
	if code == "" {
		return nil, "单位编码缺失"
	}
	if name == "" {
		return nil, "企业名称缺失"
	}

	item := &v1.PartnerImportItemInput{Code: code, LegalName: name, UnifiedSocialCreditCode: uscc, RegisteredAddress: address}
	seenRoles := make(map[biz.PartnerRoleType]bool, len(partnerExcelRoleLabels))
	for _, part := range strings.FieldsFunc(roleText, func(r rune) bool { return strings.ContainsRune(",;，；", r) }) {
		for roleType, label := range partnerExcelRoleLabels {
			if label == strings.TrimSpace(part) && !seenRoles[roleType] {
				item.Roles = append(item.Roles, &v1.PartnerRoleInput{Type: partnerRoleTypeToAPI(roleType), Enabled: true})
				seenRoles[roleType] = true
			}
		}
	}
	if roleText != "" && len(item.Roles) == 0 {
		return nil, "未识别到有效业务角色"
	}
	if contact != "" || phone != "" || email != "" {
		item.Contacts = []*v1.PartnerContactInput{{Name: contact, Phone: phone, Email: email, IsPrimary: true}}
	}
	return item, ""
}

func buildPartnerExportWorkbook(viewTitle string, items []*biz.Partner) (string, []byte, error) {
	viewTitle = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune(`\/:*?[]"<>|`, r) {
			return -1
		}
		return r
	}, viewTitle))
	viewTitle = strings.TrimFunc(viewTitle, func(r rune) bool { return unicode.IsSpace(r) || r == '\'' || r == '.' })
	if viewTitle == "" {
		viewTitle = "往来单位"
	}
	sheetTitle := []rune(viewTitle)
	if limit := 31 - len([]rune("档案")); len(sheetTitle) > limit {
		sheetTitle = sheetTitle[:limit]
	}
	location, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		return "", nil, err
	}
	rows := make([][]any, 0, len(items)+1)
	rows = append(rows, []any{"单位编码", "企业名称", "统一社会信用代码", "注册地址", "启用状态", "业务角色", "主要联系人", "更新时间"})
	for _, item := range items {
		status := "停用"
		if item.Enabled {
			status = "启用"
		}
		roles := make([]string, 0, len(item.Roles))
		for _, role := range item.Roles {
			label := partnerExcelRoleLabels[role.Type]
			if label == "" {
				label = "未知"
			}
			if !role.Enabled {
				label += "(停用)"
			} else if role.Blacklisted {
				label += "(黑名单)"
			}
			roles = append(roles, label)
		}
		contacts := make([]string, 0, len(item.Contacts))
		for _, contact := range item.Contacts {
			label := contact.Name
			if contact.Phone != "" {
				label += "(" + contact.Phone + ")"
			}
			if label != "" {
				contacts = append(contacts, label)
			}
		}
		updatedAt := ""
		if !item.UpdatedAt.IsZero() {
			updatedAt = item.UpdatedAt.In(location).Format(time.DateTime)
		}
		rows = append(rows, []any{
			item.Code, item.LegalName, item.UnifiedSocialCreditCode, item.RegisteredAddress,
			status, strings.Join(roles, ";"), strings.Join(contacts, "; "), updatedAt,
		})
	}
	content, err := buildPartnerWorkbook(string(sheetTitle)+"档案", rows, []float64{14, 28, 22, 32, 10, 20, 24, 20}, false)
	return viewTitle + "档案列表.xlsx", content, err
}

func buildPartnerWorkbook(sheet string, rows [][]any, widths []float64, freezeHeader bool) ([]byte, error) {
	workbook := excelize.NewFile()
	defer workbook.Close()
	if err := workbook.SetSheetName(workbook.GetSheetName(0), sheet); err != nil {
		return nil, err
	}
	for i, row := range rows {
		if err := workbook.SetSheetRow(sheet, fmt.Sprintf("A%d", i+1), &row); err != nil {
			return nil, err
		}
	}
	for i, width := range widths {
		column, err := excelize.ColumnNumberToName(i + 1)
		if err != nil {
			return nil, err
		}
		if err := workbook.SetColWidth(sheet, column, column, width); err != nil {
			return nil, err
		}
	}
	if freezeHeader {
		style, err := workbook.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}})
		if err != nil {
			return nil, err
		}
		if err := workbook.SetCellStyle(sheet, "A1", "H1", style); err != nil {
			return nil, err
		}
		if err := workbook.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"}); err != nil {
			return nil, err
		}
	}
	buffer, err := workbook.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}
