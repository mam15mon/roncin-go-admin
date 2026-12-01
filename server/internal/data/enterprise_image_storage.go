package data

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
)

type enterpriseImageStorage struct {
	enabled bool
	bucket  string
	client  *oss.Client
}

func NewEnterpriseImageStorage(config *conf.Data) (biz.EnterpriseImageStorage, error) {
	settings := config.GetOss()
	client, err := newOSSClient(settings)
	if err != nil {
		return nil, err
	}
	return &enterpriseImageStorage{enabled: settings.GetEnabled(), bucket: settings.GetBucket(), client: client}, nil
}

func (s *enterpriseImageStorage) Enabled() bool {
	return s.enabled
}

func (s *enterpriseImageStorage) PrepareUpload(ctx context.Context, organizationID uuid.UUID, _ string, mimeType string, _ int64, _ string) (*biz.EnterpriseImageUpload, error) {
	if !s.enabled {
		return nil, biz.ErrEnterpriseImageStorageUnavailable
	}
	extension := enterpriseImageExtension(mimeType)
	key := fmt.Sprintf("enterprise-resources/%s/%s%s", organizationID.String(), uuid.Must(uuid.NewV7()).String(), extension)
	signed, err := s.client.Presign(ctx, &oss.PutObjectRequest{
		Bucket: oss.Ptr(s.bucket), Key: oss.Ptr(key), ContentType: oss.Ptr(mimeType),
		Metadata: map[string]string{"organization-id": organizationID.String()},
	}, oss.PresignExpires(10*time.Minute))
	if err != nil {
		return nil, err
	}
	return &biz.EnterpriseImageUpload{UploadURL: signed.URL, ObjectKey: key, Headers: ossUploadHeaders(signed.SignedHeaders), ExpiresAt: signed.Expiration}, nil
}

func (s *enterpriseImageStorage) VerifyUpload(ctx context.Context, organizationID uuid.UUID, image *biz.EnterpriseResourceImage) error {
	if !s.enabled {
		return biz.ErrEnterpriseImageStorageUnavailable
	}
	if image == nil || !strings.HasPrefix(image.ObjectKey, "enterprise-resources/"+organizationID.String()+"/") {
		return biz.ErrEnterpriseResourceInvalidArgument
	}
	result, err := s.client.HeadObject(ctx, &oss.HeadObjectRequest{Bucket: oss.Ptr(s.bucket), Key: oss.Ptr(image.ObjectKey)})
	if err != nil || result.ContentLength != image.FileSize || result.Metadata["organization-id"] != organizationID.String() {
		return biz.ErrEnterpriseResourceInvalidArgument
	}
	return nil
}

func enterpriseImageExtension(mimeType string) string {
	switch mimeType {
	case "image/jpeg":
		return ".jpg"
	case "image/png":
		return ".png"
	case "image/bmp":
		return ".bmp"
	case "image/gif":
		return ".gif"
	default:
		return ""
	}
}

func (s *enterpriseImageStorage) PresignGet(ctx context.Context, organizationID uuid.UUID, objectKey string) (string, time.Time, error) {
	if !s.enabled {
		return "", time.Time{}, biz.ErrEnterpriseImageStorageUnavailable
	}
	if !strings.HasPrefix(objectKey, "enterprise-resources/"+organizationID.String()+"/") {
		return "", time.Time{}, biz.ErrEnterpriseResourceInvalidArgument
	}
	signed, err := s.client.Presign(ctx, &oss.GetObjectRequest{Bucket: oss.Ptr(s.bucket), Key: oss.Ptr(objectKey)}, oss.PresignExpires(15*time.Minute))
	if err != nil {
		return "", time.Time{}, err
	}
	return signed.URL, signed.Expiration, nil
}

func (s *enterpriseImageStorage) Delete(ctx context.Context, organizationID uuid.UUID, objectKey string) error {
	if !s.enabled {
		return biz.ErrEnterpriseImageStorageUnavailable
	}
	if !strings.HasPrefix(objectKey, "enterprise-resources/"+organizationID.String()+"/") {
		return biz.ErrEnterpriseResourceInvalidArgument
	}
	_, err := s.client.DeleteObject(ctx, &oss.DeleteObjectRequest{Bucket: oss.Ptr(s.bucket), Key: oss.Ptr(objectKey)})
	var serviceErr *oss.ServiceError
	if errors.As(err, &serviceErr) && (serviceErr.Code == "NoSuchKey" || serviceErr.StatusCode == http.StatusNotFound) {
		return nil
	}
	return err
}
