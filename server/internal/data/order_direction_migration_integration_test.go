package data

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
)

type orderDirectionFixture struct {
	t                                  *testing.T
	data                               *Data
	organizationID, shippingLineID     uuid.UUID
	airlineID, originID, destinationID uuid.UUID
}

func newOrderDirectionFixture(t *testing.T) *orderDirectionFixture {
	t.Helper()
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	org := d.db.Organization.Create().SetCode("DIRECTION-COMPANY").SetName("方向测试公司").SetKind("company").SetBaseCurrency("CNY").SaveX(ctx)
	line := d.db.ShippingLine.Create().SetScacCode("DRCT").SetNameZh("方向测试船公司").SetNameEn("Direction Carrier").SetCountryCode("CN").SaveX(ctx)
	airline := d.db.Airline.Create().SetIataCode("DZ").SetNameEn("Direction Airline").SetCountryCode("CN").SaveX(ctx)
	origin := d.db.Airport.Create().SetIataCode("DZO").SetNameEn("Direction Origin").SetCountryCode("CN").SaveX(ctx)
	destination := d.db.Airport.Create().SetIataCode("DZD").SetNameEn("Direction Destination").SetCountryCode("US").SaveX(ctx)
	return &orderDirectionFixture{t: t, data: d, organizationID: org.ID, shippingLineID: line.ID, airlineID: airline.ID, originID: origin.ID, destinationID: destination.ID}
}

func (f *orderDirectionFixture) exec(query string, args ...any) {
	f.t.Helper()
	if _, err := f.data.sqlDB.ExecContext(context.Background(), query, args...); err != nil {
		f.t.Fatal(err)
	}
}

func (f *orderDirectionFixture) seaMaster(no string) uuid.UUID {
	f.t.Helper()
	id := uuid.New()
	f.exec(`INSERT INTO sea_master_bills(id,created_at,updated_at,organization_id,shipping_line_id,master_no,normalized_master_no,status,version,business_type)
		VALUES($1,'2026-10-01T01:02:03Z','2026-10-02T01:02:03Z',$2,$3,$4,$4,'DRAFT',7,'SE')`, id, f.organizationID, f.shippingLineID, no)
	return id
}

func (f *orderDirectionFixture) airMaster(no string) uuid.UUID {
	f.t.Helper()
	id := uuid.New()
	f.exec(`INSERT INTO air_master_waybills(id,created_at,updated_at,organization_id,airline_id,origin_airport_id,destination_airport_id,master_no,version,business_type,waybill_content)
		VALUES($1,'2026-10-01T01:02:03Z','2026-10-02T01:02:03Z',$2,$3,$4,$5,$6,8,'AE','{}')`, id, f.organizationID, f.airlineID, f.originID, f.destinationID, no)
	return id
}

func (f *orderDirectionFixture) seaVersion(masterID uuid.UUID) uuid.UUID {
	f.t.Helper()
	id := uuid.New()
	f.exec(`INSERT INTO sea_master_bill_versions(id,created_at,organization_id,master_bill_id,shipping_line_id,version_no,source_entity_version,master_no,normalized_master_no,status,content_hash,source,business_type)
		SELECT $1,'2026-10-01T01:02:03Z',organization_id,id,shipping_line_id,1,version,master_no,normalized_master_no,status,'历史内容指纹','ORDER_LOCK',business_type FROM sea_master_bills WHERE id=$2`, id, masterID)
	return id
}

func TestOrderMasterDirectionDatabaseConstraintsPostgres(t *testing.T) {
	f := newOrderDirectionFixture(t)
	seaID, airID := f.seaMaster("SAME-NUMBER"), f.airMaster("78112345678")
	versionID := f.seaVersion(seaID)
	other := f.data.db.Organization.Create().SetCode("SECOND-COMPANY").SetName("第二公司").SetKind("company").SetBaseCurrency("CNY").SaveX(context.Background())
	for _, item := range []struct {
		table, importType, invalidType string
		id                             uuid.UUID
	}{
		{"sea_master_bills", "SI", "AE", seaID}, {"air_master_waybills", "AI", "SE", airID},
	} {
		t.Run(item.table, func(t *testing.T) {
			clone := func(patch map[string]any, wantSQLState string) {
				t.Helper()
				patch["id"] = uuid.NewString()
				body, err := json.Marshal(patch)
				if err != nil {
					t.Fatal(err)
				}
				query := fmt.Sprintf(`INSERT INTO %s SELECT (jsonb_populate_record(NULL::%s,to_jsonb(r)||$2::jsonb)).* FROM %s r WHERE id=$1`, item.table, item.table, item.table)
				_, err = f.data.sqlDB.ExecContext(context.Background(), query, item.id, body)
				if wantSQLState == "" {
					if err != nil {
						t.Fatalf("相同号码应按方向或公司独立: %v", err)
					}
					return
				}
				var pgErr *pgconn.PgError
				if !errors.As(err, &pgErr) || pgErr.Code != wantSQLState {
					t.Fatalf("数据库约束未拒绝，want SQLSTATE=%s got=%v", wantSQLState, err)
				}
			}
			clone(map[string]any{"business_type": item.importType}, "")
			clone(map[string]any{"organization_id": other.ID}, "")
			clone(map[string]any{}, "23505")
			clone(map[string]any{"business_type": item.invalidType}, "23514")
			clone(map[string]any{"business_type": nil}, "23502")
		})
	}
	for _, table := range []string{"sea_master_bills", "air_master_waybills", "sea_master_bill_versions"} {
		var nullable string
		var defaultValue *string
		if err := f.data.sqlDB.QueryRowContext(context.Background(), `SELECT is_nullable,column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1 AND column_name='business_type'`, table).Scan(&nullable, &defaultValue); err != nil || nullable != "NO" || defaultValue != nil {
			t.Fatalf("身份列须必填且无出口默认值: table=%s nullable=%s default=%v err=%v", table, nullable, defaultValue, err)
		}
	}
	for _, invalidType := range []any{nil, "AE"} {
		_, err := f.data.sqlDB.ExecContext(context.Background(), `UPDATE sea_master_bill_versions SET business_type=$1 WHERE id=$2`, invalidType, versionID)
		wantSQLState := "23514"
		if invalidType == nil {
			wantSQLState = "23502"
		}
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != wantSQLState {
			t.Fatalf("历史版本身份约束未拒绝: want=%s err=%v", wantSQLState, err)
		}
	}
}
