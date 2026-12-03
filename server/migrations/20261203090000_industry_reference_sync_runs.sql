CREATE TABLE IF NOT EXISTS industry_reference_sync_runs (
    dataset_key VARCHAR(64) PRIMARY KEY,
    source VARCHAR(100) NOT NULL,
    source_version VARCHAR(100) NOT NULL DEFAULT '',
    source_hash VARCHAR(64) NOT NULL,
    record_count INT NOT NULL DEFAULT 0,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
