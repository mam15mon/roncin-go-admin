package migration

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
)

func TestRunnerReadsDirectoryMigrations(t *testing.T) {
	dir := t.TempDir()
	for name, content := range map[string]string{
		"20260821150000_second.sql": "SELECT 2;",
		"20260821140000_first.sql":  "SELECT 1;",
		"README.md":                 "迁移说明",
		"embed.go":                  "package migrations",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	files, err := readFiles(os.DirFS(dir))
	if err != nil {
		t.Fatalf("readFiles() error = %v", err)
	}
	if len(files) != 2 || files[0].version != "20260821140000_first" || files[1].version != "20260821150000_second" {
		t.Fatalf("files = %#v", files)
	}
	hash := sha256.Sum256([]byte("SELECT 1;"))
	if files[0].checksum != hex.EncodeToString(hash[:]) {
		t.Fatalf("checksum = %s", files[0].checksum)
	}
	if err := os.WriteFile(filepath.Join(dir, "invalid.sql"), []byte("SELECT 3;"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := readFiles(os.DirFS(dir)); err == nil || !strings.Contains(err.Error(), "迁移文件名不合法: invalid.sql") {
		t.Fatalf("readFiles() error = %v，预期报告非法迁移文件名", err)
	}
}

func TestApplyReportsMissingDirectory(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "missing-migrations")
	err := Apply(context.Background(), nil, dir)
	if !errors.Is(err, fs.ErrNotExist) || !strings.Contains(err.Error(), dir) {
		t.Fatalf("Apply() error = %v，预期包含缺失目录 %s", err, dir)
	}
}

func TestApplyFSExecutesNewMigrationInTransaction(t *testing.T) {
	statement := "CREATE TABLE test_table (id uuid PRIMARY KEY);"
	name := "20260821140000_create_test.sql"
	fsys := fstest.MapFS{name: {Data: []byte(statement)}}
	hash := sha256.Sum256([]byte(statement))
	checksum := hex.EncodeToString(hash[:])
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}))
	mock.ExpectBegin()
	mock.ExpectExec(regexp.QuoteMeta(statement)).WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec(`INSERT INTO "schema_migrations"`).WithArgs("20260821140000_create_test", checksum).WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectCommit()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	if err := ApplyFS(context.Background(), db, fsys, Options{}); err != nil {
		t.Fatalf("ApplyFS() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestStatusFS(t *testing.T) {
	const first = "20260821140000_first"
	const second = "20260821150000_second"
	const third = "20260821160000_third"
	const missingEarlier = "20260821000000_removed"
	const missingLater = "20260822000000_removed"
	statement := []byte("SELECT 1;")
	fsys := fstest.MapFS{
		first + ".sql":  {Data: statement},
		second + ".sql": {Data: statement},
		third + ".sql":  {Data: statement},
	}
	hash := sha256.Sum256(statement)
	checksum := hex.EncodeToString(hash[:])
	tests := []struct {
		name string
		rows [][]string
		want Status
	}{
		{
			name: "未初始化",
			want: Status{Total: 3, Pending: 3, LatestLocal: third},
		},
		{
			name: "已初始化但没有记录",
			want: Status{Initialized: true, Total: 3, Pending: 3, LatestLocal: third},
		},
		{
			name: "部分执行",
			rows: [][]string{{first, checksum}},
			want: Status{Initialized: true, Total: 3, Applied: 1, Pending: 2, LatestApplied: first, LatestLocal: third},
		},
		{
			name: "全部最新",
			rows: [][]string{{first, checksum}, {second, checksum}, {third, checksum}},
			want: Status{Initialized: true, Total: 3, Applied: 3, LatestApplied: third, LatestLocal: third},
		},
		{
			name: "校验和不一致且本地缺失版本",
			rows: [][]string{{missingLater, checksum}, {third, "changed"}, {missingEarlier, checksum}, {first, "changed"}},
			want: Status{
				Initialized:        true,
				Total:              3,
				Applied:            4,
				Pending:            1,
				LatestApplied:      missingLater,
				LatestLocal:        third,
				ChecksumMismatches: []string{first + ".sql", third + ".sql"},
				MissingLocal:       []string{missingEarlier, missingLater},
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			db, mock, err := sqlmock.New()
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).
				WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(tt.want.Initialized))
			if tt.want.Initialized {
				rows := sqlmock.NewRows([]string{"version", "checksum"})
				for _, row := range tt.rows {
					rows.AddRow(row[0], row[1])
				}
				mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(rows)
			}

			got, err := StatusFS(context.Background(), db, fsys)
			if err != nil || !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("StatusFS() = %+v, %v，预期 %+v", got, err, tt.want)
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestPostgresStatusFSUsesCurrentSchema(t *testing.T) {
	source := os.Getenv("RONCIN_INTEGRATION_DATABASE_SOURCE")
	if os.Getenv("RONCIN_POSTGRES_MIGRATION_TEST") != "1" || source == "" {
		t.Skip("设置 RONCIN_POSTGRES_MIGRATION_TEST 和 RONCIN_INTEGRATION_DATABASE_SOURCE 后运行真实 PostgreSQL 迁移测试")
	}
	db, err := sql.Open("pgx", source)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	schema := `"RoncinStatus_` + strings.ReplaceAll(uuid.NewString(), "-", "") + `"`
	if _, err := db.ExecContext(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatalf("创建临时 Schema: %v", err)
	}
	defer func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cleanupCancel()
		if _, err := db.ExecContext(cleanupCtx, "SET default_transaction_read_only = off"); err != nil {
			t.Errorf("恢复可写会话: %v", err)
		}
		if _, err := db.ExecContext(cleanupCtx, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Errorf("删除临时 Schema: %v", err)
		}
	}()
	if _, err := db.ExecContext(ctx, "SET search_path TO "+schema+", public"); err != nil {
		t.Fatalf("切换临时 Schema: %v", err)
	}
	const version = "20260821140000_create_test"
	fsys := fstest.MapFS{
		version + ".sql": {Data: []byte("CREATE TABLE test_table (id integer PRIMARY KEY);")},
	}
	assertReadOnlyStatus := func(want Status) {
		t.Helper()
		if _, err := db.ExecContext(ctx, "SET default_transaction_read_only = on"); err != nil {
			t.Fatalf("切换只读会话: %v", err)
		}
		got, err := StatusFS(ctx, db, fsys)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("StatusFS() = %+v, %v，预期 %+v", got, err, want)
		}
		if _, err := db.ExecContext(ctx, "SET default_transaction_read_only = off"); err != nil {
			t.Fatalf("恢复可写会话: %v", err)
		}
	}

	assertReadOnlyStatus(Status{Total: 1, Pending: 1, LatestLocal: version})
	if err := ApplyFS(ctx, db, fsys, Options{}); err != nil {
		t.Fatalf("ApplyFS() error = %v", err)
	}
	assertReadOnlyStatus(Status{Initialized: true, Total: 1, Applied: 1, LatestApplied: version, LatestLocal: version})
}

func TestApplyWithOptionsRunsPostStepBeforeUnlock(t *testing.T) {
	dir := t.TempDir()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}))
	mock.ExpectExec("SELECT post_step").WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	called := false
	err = ApplyWithOptions(context.Background(), db, dir, Options{
		PostStep: func(conn *sql.Conn) error {
			called = true
			_, execErr := conn.ExecContext(context.Background(), "SELECT post_step")
			return execErr
		},
	})
	if err != nil {
		t.Fatalf("ApplyWithOptions() error = %v", err)
	}
	if !called {
		t.Fatal("迁移后步骤未执行")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyCreatesRevisionTableIfNotExists(t *testing.T) {
	dir := t.TempDir()
	statement := "CREATE TABLE test_table (id uuid PRIMARY KEY);"
	name := "20260821140000_create_test.sql"
	if err := os.WriteFile(filepath.Join(dir, name), []byte(statement), 0o600); err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256([]byte(statement))
	checksum := hex.EncodeToString(hash[:])
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(false))
	mock.ExpectExec(`CREATE TABLE "schema_migrations"`).WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}))
	mock.ExpectBegin()
	mock.ExpectExec(regexp.QuoteMeta(statement)).WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec(`INSERT INTO "schema_migrations"`).WithArgs("20260821140000_create_test", checksum).WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectCommit()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	if err := Apply(context.Background(), db, dir); err != nil {
		t.Fatalf("Apply() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyRejectsChangedMigration(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "20260821140000_create_test.sql"), []byte("SELECT 1;"), 0o600); err != nil {
		t.Fatal(err)
	}
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}).AddRow("20260821140000_create_test", "different"))
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	if err := Apply(context.Background(), db, dir); err == nil {
		t.Fatal("Apply() error = nil, want checksum mismatch")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyWithChecksumRepairReRecordsRevision(t *testing.T) {
	dir := t.TempDir()
	statement := "SELECT 1;"
	if err := os.WriteFile(filepath.Join(dir, "20260821140000_create_test.sql"), []byte(statement), 0o600); err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256([]byte(statement))
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}).AddRow("20260821140000_create_test", "old"))
	mock.ExpectExec(regexp.QuoteMeta(`UPDATE "schema_migrations" SET "checksum" = $1 WHERE "version" = $2 AND "checksum" = $3`)).
		WithArgs(hex.EncodeToString(hash[:]), "20260821140000_create_test", "old").
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	var repaired []string
	err = ApplyWithOptions(context.Background(), db, dir, Options{
		AllowChecksumRepair: true,
		ChecksumRepaired: func(version, oldChecksum, newChecksum string) {
			repaired = append(repaired, version+"|"+oldChecksum+"|"+newChecksum)
		},
	})
	if err != nil {
		t.Fatalf("ApplyWithOptions() error = %v", err)
	}
	if len(repaired) != 1 || repaired[0] != "20260821140000_create_test|old|"+hex.EncodeToString(hash[:]) {
		t.Fatalf("repaired = %#v", repaired)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyWithChecksumRepairStillRejectsMissingVersion(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "20260821150000_new.sql"), []byte("SELECT 2;"), 0o600); err != nil {
		t.Fatal(err)
	}
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}).AddRow("20260821140000_missing", "checksum"))
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	err = ApplyWithOptions(context.Background(), db, dir, Options{AllowChecksumRepair: true})
	if err == nil {
		t.Fatal("ApplyWithOptions() error = nil, want missing history error")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyRollsBackFailedMigration(t *testing.T) {
	dir := t.TempDir()
	statement := "CREATE TABLE broken;"
	if err := os.WriteFile(filepath.Join(dir, "20260821140000_broken.sql"), []byte(statement), 0o600); err != nil {
		t.Fatal(err)
	}
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}))
	mock.ExpectBegin()
	mock.ExpectExec(regexp.QuoteMeta(statement)).WillReturnError(errors.New("invalid SQL"))
	mock.ExpectRollback()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	if err := Apply(context.Background(), db, dir); err == nil {
		t.Fatal("Apply() error = nil, want SQL error")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyValidatesCompleteHistoryBeforeWriting(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "20260821150000_new.sql"), []byte("SELECT 2;"), 0o600); err != nil {
		t.Fatal(err)
	}
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}).AddRow("20260821140000_missing", "checksum"))
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	if err := Apply(context.Background(), db, dir); err == nil {
		t.Fatal("Apply() error = nil, want missing history error")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyRejectsNonLinearMigration(t *testing.T) {
	dir := t.TempDir()
	oldStatement := []byte("SELECT 1;")
	newStatement := []byte("SELECT 2;")
	if err := os.WriteFile(filepath.Join(dir, "20260821140000_inserted.sql"), oldStatement, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "20260821150000_applied.sql"), newStatement, 0o600); err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256(newStatement)
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_lock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectQuery(regexp.QuoteMeta(revisionTableExistsQuery)).WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	mock.ExpectQuery(`SELECT "version", "checksum"`).WillReturnRows(sqlmock.NewRows([]string{"version", "checksum"}).AddRow("20260821150000_applied", hex.EncodeToString(hash[:])))
	mock.ExpectExec(regexp.QuoteMeta("SELECT pg_advisory_unlock($1)")).WithArgs(advisoryLockKey).WillReturnResult(sqlmock.NewResult(0, 1))

	if err := Apply(context.Background(), db, dir); err == nil {
		t.Fatal("Apply() error = nil, want non-linear migration error")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
