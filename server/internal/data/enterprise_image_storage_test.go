package data

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss/credentials"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
)

func TestEnterpriseImageExtensionUsesValidatedMIME(t *testing.T) {
	tests := map[string]string{
		"image/jpeg": ".jpg",
		"image/png":  ".png",
		"image/bmp":  ".bmp",
		"image/gif":  ".gif",
	}
	for mimeType, expected := range tests {
		if actual := enterpriseImageExtension(mimeType); actual != expected {
			t.Fatalf("MIME %s 的扩展名为 %s，期望 %s", mimeType, actual, expected)
		}
	}
	if actual := enterpriseImageExtension("application/pdf"); actual != "" {
		t.Fatalf("非图片 MIME 不应生成扩展名，实际为 %s", actual)
	}
}

func TestEnterpriseImageStorageRejectsOtherOrganizationObjectKey(t *testing.T) {
	organizationID := uuid.New()
	storage := &enterpriseImageStorage{enabled: true}
	key := "enterprise-resources/" + uuid.New().String() + "/image.png"
	err := storage.VerifyUpload(t.Context(), organizationID, &biz.EnterpriseResourceImage{
		ObjectKey: key,
	})
	if err != biz.ErrEnterpriseResourceInvalidArgument {
		t.Fatalf("其他组织的对象键应被拒绝，实际为 %v", err)
	}
	if _, _, err := storage.PresignGet(t.Context(), organizationID, key); err != biz.ErrEnterpriseResourceInvalidArgument {
		t.Fatalf("读取其他组织的对象应被拒绝，实际为 %v", err)
	}
	if err := storage.Delete(t.Context(), organizationID, key); err != biz.ErrEnterpriseResourceInvalidArgument {
		t.Fatalf("删除其他组织的对象应被拒绝，实际为 %v", err)
	}
}

func TestEnterpriseImageOSSPresign(t *testing.T) {
	storage, err := NewEnterpriseImageStorage(&conf.Data{Oss: &conf.Data_OSS{
		Enabled: true, Endpoint: "https://oss-cn-beijing.aliyuncs.com", Region: "cn-beijing", Bucket: "test-bucket",
		AccessKey: "test-id", SecretKey: "test-secret",
	}})
	if err != nil {
		t.Fatal(err)
	}
	organizationID := uuid.New()
	upload, err := storage.PrepareUpload(t.Context(), organizationID, "image.png", "image/png", 5, "")
	if err != nil {
		t.Fatal("签发企业资源图片上传地址失败")
	}
	prefix := "enterprise-resources/" + organizationID.String() + "/"
	filename, hasPrefix := strings.CutPrefix(upload.ObjectKey, prefix)
	if id, err := uuid.Parse(strings.TrimSuffix(filename, ".png")); !hasPrefix || !strings.HasSuffix(filename, ".png") || err != nil || id.Version() != 7 {
		t.Fatalf("上传对象键不符合组织前缀、UUID 和扩展名要求，实际为 %s", upload.ObjectKey)
	}
	headers := make(http.Header)
	for key, value := range upload.Headers {
		headers.Set(key, value)
	}
	if headers.Get("Content-Type") != "image/png" || headers.Get("X-Oss-Meta-Organization-Id") != organizationID.String() {
		t.Fatal("上传签名头缺少 MIME 或组织元数据")
	}
	if _, ok := headers["Host"]; ok {
		t.Fatal("返回的签名头包含浏览器自动生成的 Host")
	}
	if _, ok := headers["Content-Length"]; ok {
		t.Fatal("返回的签名头包含浏览器自动生成的 Content-Length")
	}
	assertSignedURL := func(rawURL string, expiresAt time.Time, wantTTLSeconds int) {
		t.Helper()
		parsed, err := url.Parse(rawURL)
		if err != nil || parsed.Scheme != "https" || parsed.Host != "test-bucket.oss-cn-beijing.aliyuncs.com" || parsed.Path != "/"+upload.ObjectKey {
			t.Fatal("签名地址未指向配置的 OSS 对象")
		}
		query := parsed.Query()
		signedAt, dateErr := time.Parse("20060102T150405Z", query.Get("x-oss-date"))
		ttlSeconds, ttlErr := strconv.Atoi(query.Get("x-oss-expires"))
		// SDK 用两次时钟读取分别设置到期时间和签名时间，跨秒时有效期可能少一秒。
		if dateErr != nil || ttlErr != nil || query.Get("x-oss-signature") == "" || ttlSeconds < wantTTLSeconds-1 || ttlSeconds > wantTTLSeconds {
			t.Fatal("签名参数或有效期错误")
		}
		if !expiresAt.Truncate(time.Second).Equal(signedAt.Add(time.Duration(ttlSeconds) * time.Second)) {
			t.Fatal("返回的到期时间与签名不一致")
		}
	}
	assertSignedURL(upload.UploadURL, upload.ExpiresAt, 600)
	accessURL, expiresAt, err := storage.PresignGet(t.Context(), organizationID, upload.ObjectKey)
	if err != nil {
		t.Fatal("签发企业资源图片访问地址失败")
	}
	assertSignedURL(accessURL, expiresAt, 900)
}

func TestEnterpriseImageOSSVerifyAndDelete(t *testing.T) {
	organizationID := uuid.New()
	prefix := "enterprise-resources/" + organizationID.String() + "/"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name, ok := strings.CutPrefix(r.URL.Path, "/test-bucket/"+prefix)
		if !ok {
			t.Error("请求未发到配置的桶和组织前缀")
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		switch r.Method {
		case http.MethodHead:
			if name == "missing.png" {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			if name != "wrong-organization.png" {
				w.Header().Set("X-Oss-Meta-Organization-Id", organizationID.String())
			} else {
				w.Header().Set("X-Oss-Meta-Organization-Id", uuid.NewString())
			}
			w.Header().Set("Content-Length", "5")
		case http.MethodDelete:
			switch name {
			case "missing.png":
				w.WriteHeader(http.StatusNotFound)
			case "no-such-key.png":
				w.Header().Set("Content-Type", "application/xml")
				w.WriteHeader(http.StatusBadRequest)
				io.WriteString(w, "<Error><Code>NoSuchKey</Code></Error>")
			case "forbidden.png":
				w.WriteHeader(http.StatusForbidden)
			default:
				w.WriteHeader(http.StatusNoContent)
			}
		default:
			t.Errorf("意外的 OSS 请求方法 %s", r.Method)
			w.WriteHeader(http.StatusMethodNotAllowed)
		}
	}))
	t.Cleanup(server.Close)
	client := oss.NewClient(oss.LoadDefaultConfig().WithRegion("cn-beijing").WithEndpoint(server.URL).WithUsePathStyle(true).WithRetryMaxAttempts(1).
		WithCredentialsProvider(credentials.NewStaticCredentialsProvider("test-id", "test-secret")))
	storage := &enterpriseImageStorage{enabled: true, bucket: "test-bucket", client: client}
	for _, tc := range []struct {
		name string
		size int64
		want error
	}{
		{"image.png", 5, nil},
		{"image.png", 6, biz.ErrEnterpriseResourceInvalidArgument},
		{"wrong-organization.png", 5, biz.ErrEnterpriseResourceInvalidArgument},
		{"missing.png", 5, biz.ErrEnterpriseResourceInvalidArgument},
	} {
		err := storage.VerifyUpload(t.Context(), organizationID, &biz.EnterpriseResourceImage{ObjectKey: prefix + tc.name, FileSize: tc.size})
		if err != tc.want {
			t.Errorf("核验 %s（声明大小 %d）结果为 %v，期望 %v", tc.name, tc.size, err, tc.want)
		}
	}
	for _, name := range []string{"image.png", "missing.png", "no-such-key.png"} {
		if err := storage.Delete(t.Context(), organizationID, prefix+name); err != nil {
			t.Errorf("删除 %s 应成功，实际为 %v", name, err)
		}
	}
	var serviceErr *oss.ServiceError
	err := storage.Delete(t.Context(), organizationID, prefix+"forbidden.png")
	if !errors.As(err, &serviceErr) || serviceErr.StatusCode != http.StatusForbidden {
		t.Errorf("删除失败应保留非 404 错误，实际为 %v", err)
	}
}
