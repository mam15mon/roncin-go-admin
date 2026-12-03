-- 上线数据库结构基线。业务对象创建在当前 Schema。
-- pg_trgm 由数据库提供，已安装时沿用现有扩展。
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 业务函数，先于引用它们的检查约束及触发器定义。
CREATE FUNCTION check_sea_house_bill_current_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.current_version_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "sea_house_bill_versions"
      WHERE "id" = NEW.current_version_id AND "house_bill_id" = NEW.id
    ) THEN
      RAISE EXCEPTION 'sea_house_bills.current_version_id % does not belong to house_bill %', NEW.current_version_id, NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION check_sea_master_bill_current_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.current_version_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "sea_master_bill_versions"
      WHERE "id" = NEW.current_version_id AND "master_bill_id" = NEW.id
    ) THEN
      RAISE EXCEPTION 'sea_master_bills.current_version_id % does not belong to master_bill %', NEW.current_version_id, NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION finance_round_half_even_8(value numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    RETURN CASE WHEN ((abs((value - trunc(value, 8))) = 0.000000005) AND (mod(trunc((value * (100000000)::numeric)), (2)::numeric) = (0)::numeric)) THEN trunc(value, 8) ELSE round(value, 8) END;

CREATE FUNCTION notify_background_task_schedule() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    consumer text;
BEGIN
    IF TG_TABLE_NAME = 'background_tasks' THEN
        IF TG_OP = 'UPDATE' THEN
            IF ROW(NEW.kind, NEW.status, NEW.next_run_at, NEW.lease_expires_at)
                IS NOT DISTINCT FROM ROW(OLD.kind, OLD.status, OLD.next_run_at, OLD.lease_expires_at) THEN
                RETURN NEW;
            END IF;
        END IF;
        consumer := CASE NEW.kind
            WHEN 'DINGTALK_NOTIFICATION' THEN 'notification'
            WHEN 'OBJECT_STORAGE_DELETION' THEN 'object_deletion'
            WHEN 'DINGTALK_APPROVAL_CREATE' THEN 'dingtalk_approval'
            WHEN 'DINGTALK_DIRECTORY_SYNC' THEN 'dingtalk_directory'
            ELSE NULL
        END;
    ELSE
        IF TG_OP = 'UPDATE' THEN
            IF ROW(NEW.status, NEW.next_run_at, NEW.processing_expires_at)
                IS NOT DISTINCT FROM ROW(OLD.status, OLD.next_run_at, OLD.processing_expires_at) THEN
                RETURN NEW;
            END IF;
        END IF;
        consumer := 'dingtalk_approval';
    END IF;
    IF consumer IS NOT NULL THEN
        PERFORM pg_notify('roncin_task_schedule_changed',
            json_build_object('schema', TG_TABLE_SCHEMA, 'consumer', consumer)::text);
    END IF;
    RETURN NEW;
END;
$$;

-- 表按外键依赖顺序创建，自引用外键随表创建。
CREATE TABLE administrative_regions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    code character varying NOT NULL,
    name character varying NOT NULL,
    level bigint NOT NULL,
    parent_code character varying,
    region_type character varying,
    source character varying DEFAULT 'MCA_DMFW'::character varying NOT NULL,
    source_version character varying,
    enabled boolean DEFAULT true NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT administrative_regions_pkey PRIMARY KEY (id)
);

CREATE TABLE air_weight_confirmations (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    scope character varying NOT NULL,
    target_id uuid NOT NULL,
    source character varying DEFAULT 'ACTUAL'::character varying NOT NULL,
    version bigint NOT NULL,
    input_fingerprint character varying(64) NOT NULL,
    snapshot jsonb NOT NULL,
    confirmed_weight_kg numeric(18,4) NOT NULL,
    reason character varying(500) DEFAULT ''::character varying NOT NULL,
    confirmed_by uuid NOT NULL,
    CONSTRAINT air_weight_confirmation_positive_check CHECK (((confirmed_weight_kg > (0)::numeric) AND (version > 0))),
    CONSTRAINT air_weight_confirmation_scope_check CHECK (((scope)::text = ANY (ARRAY['ORDER'::character varying, 'MASTER'::character varying]))),
    CONSTRAINT air_weight_confirmation_source_check CHECK (((source)::text = ANY (ARRAY['PLANNED'::character varying, 'ACTUAL'::character varying]))),
    CONSTRAINT air_weight_confirmations_pkey PRIMARY KEY (id)
);

CREATE TABLE airlines (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    iata_code character varying(2) NOT NULL,
    icao_code character varying(3),
    awb_prefix character varying(3),
    name_zh character varying(200),
    name_en character varying(200) NOT NULL,
    country_code character varying(2) NOT NULL,
    cargo_only boolean DEFAULT false NOT NULL,
    source character varying(100) DEFAULT 'manual'::character varying NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    source_version character varying(100),
    source_hash character varying(64),
    CONSTRAINT airlines_awb_prefix_check CHECK (((awb_prefix)::text ~ '^[0-9]{3}$'::text)),
    CONSTRAINT airlines_country_code_check CHECK (((country_code)::text ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT airlines_iata_code_check CHECK (((iata_code)::text ~ '^[A-Z0-9]{2}$'::text)),
    CONSTRAINT airlines_icao_code_check CHECK (((icao_code IS NULL) OR ((icao_code)::text ~ '^[A-Z0-9]{3}$'::text))),
    CONSTRAINT airlines_pkey PRIMARY KEY (id)
);

CREATE TABLE airports (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    iata_code character varying(3) NOT NULL,
    icao_code character varying(4),
    name_zh character varying(200),
    name_en character varying(200) NOT NULL,
    city_name_zh character varying(100),
    city_name_en character varying(100),
    country_code character varying(2) NOT NULL,
    source character varying(100) DEFAULT 'manual'::character varying NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    source_version character varying(100),
    source_hash character varying(64),
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT airports_country_code_check CHECK (((country_code)::text ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT airports_iata_code_check CHECK (((iata_code)::text ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT airports_icao_code_check CHECK (((icao_code IS NULL) OR ((icao_code)::text ~ '^[A-Z0-9]{4}$'::text))),
    CONSTRAINT airports_pkey PRIMARY KEY (id)
);

CREATE TABLE audit_logs (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid,
    user_id uuid,
    action character varying NOT NULL,
    resource_type character varying,
    resource_id character varying,
    result character varying NOT NULL,
    request_id character varying,
    trace_id character varying,
    ip_address character varying,
    details jsonb,
    CONSTRAINT audit_logs_pkey PRIMARY KEY (id)
);

CREATE TABLE billing_units (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    code character varying(32) NOT NULL,
    name character varying(64) NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    is_container_unit boolean DEFAULT false NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    quantity_must_be_integer boolean DEFAULT false NOT NULL,
    CONSTRAINT billing_units_pkey PRIMARY KEY (id)
);

CREATE TABLE currencies (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    code character varying NOT NULL,
    name character varying NOT NULL,
    symbol character varying,
    minor_unit bigint DEFAULT 2 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT currencies_pkey PRIMARY KEY (id)
);
-- 组织本币外键引用币种代码。
CREATE UNIQUE INDEX currency_code ON currencies USING btree (code);

CREATE TABLE ding_talk_approval_inbox_events (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    organization_id uuid,
    event_id character varying(128) NOT NULL,
    corp_id character varying(64) NOT NULL,
    event_type character varying(64) NOT NULL,
    process_instance_id character varying(128) NOT NULL,
    received_at timestamp with time zone NOT NULL,
    encrypted_payload_hash character varying(64) NOT NULL,
    parsed_summary character varying(1000),
    status character varying(32) NOT NULL,
    result_code character varying(64),
    error_message character varying(500),
    attempts bigint DEFAULT 0 NOT NULL,
    next_run_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    processing_token character varying(64),
    processing_expires_at timestamp with time zone,
    CONSTRAINT ding_talk_approval_inbox_events_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT ding_talk_approval_inbox_events_status_check CHECK (((status)::text = ANY (ARRAY['RECEIVED'::character varying, 'PROCESSING'::character varying, 'PROCESSED'::character varying, 'IGNORED'::character varying, 'FAILED'::character varying]))),
    CONSTRAINT ding_talk_approval_inbox_events_pkey PRIMARY KEY (id)
);

CREATE TABLE fee_setting_templates (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    fee_code character varying(32) NOT NULL,
    name_zh character varying(64) NOT NULL,
    name_en character varying(128),
    alias_name character varying(64),
    default_currency character varying(3) NOT NULL,
    billing_unit_id uuid NOT NULL,
    abnormal_case_id uuid,
    tax_rate numeric(5,2) NOT NULL,
    taxable_service_name character varying(128) NOT NULL,
    taxable_service_short_name character varying(64),
    taxable_service_goods_code character varying(64),
    taxable_service_default_tax_rate numeric(5,2) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT fee_setting_templates_pkey PRIMARY KEY (id)
);

CREATE TABLE finance_commission_manual_adjustments (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    created_by uuid NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    direction character varying NOT NULL,
    amount numeric(28,8) NOT NULL,
    base_currency character varying(3) NOT NULL,
    reason character varying(500) NOT NULL,
    CONSTRAINT finance_commission_manual_adjustments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT finance_commission_manual_adjustments_direction_check CHECK (((direction)::text = ANY (ARRAY['INCREASE'::character varying, 'DECREASE'::character varying]))),
    CONSTRAINT finance_commission_manual_adjustments_pkey PRIMARY KEY (id)
);

CREATE TABLE industry_reference_sync_runs (
    dataset_key character varying(64) NOT NULL,
    source character varying(100) NOT NULL,
    source_version character varying(100) DEFAULT ''::character varying NOT NULL,
    source_hash character varying(64) NOT NULL,
    record_count integer DEFAULT 0 NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT industry_reference_sync_runs_pkey PRIMARY KEY (dataset_key)
);

CREATE TABLE login_rate_limit_buckets (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    key_hash character varying(64) NOT NULL,
    window_started_at timestamp with time zone NOT NULL,
    attempts bigint NOT NULL,
    CONSTRAINT login_rate_limit_buckets_pkey PRIMARY KEY (id)
);

CREATE TABLE master_data_items (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    kind character varying NOT NULL,
    code character varying NOT NULL,
    name character varying NOT NULL,
    name_en character varying,
    parent_code character varying,
    teu_factor character varying,
    source character varying DEFAULT 'manual'::character varying NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    attributes jsonb DEFAULT '{}'::jsonb NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT master_data_items_kind_check CHECK (((kind)::text = ANY (ARRAY['currency'::character varying, 'country'::character varying, 'region'::character varying, 'container_spec'::character varying, 'cargo_category'::character varying, 'abnormal_case'::character varying, 'shipping_agent'::character varying]))),
    CONSTRAINT master_data_items_pkey PRIMARY KEY (id)
);

CREATE TABLE password_reset_challenges (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    mobile_key_hash character varying(64) NOT NULL,
    token_hash character varying(64) NOT NULL,
    code_hash character varying(64) DEFAULT ''::character varying NOT NULL,
    user_id uuid,
    dingtalk_userid character varying(64) DEFAULT ''::character varying NOT NULL,
    dingtalk_unionid character varying(128) DEFAULT ''::character varying NOT NULL,
    status character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    resend_available_at timestamp with time zone NOT NULL,
    failed_attempts bigint DEFAULT 0 NOT NULL,
    CONSTRAINT password_reset_challenges_failed_attempts_check CHECK (((failed_attempts >= 0) AND (failed_attempts <= 5))),
    CONSTRAINT password_reset_challenges_status_check CHECK (((status)::text = ANY (ARRAY['PENDING'::character varying, 'READY'::character varying, 'FAILED'::character varying, 'CONSUMED'::character varying]))),
    CONSTRAINT password_reset_challenges_pkey PRIMARY KEY (id)
);

CREATE TABLE permissions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    key character varying NOT NULL,
    name character varying NOT NULL,
    "group" character varying NOT NULL,
    description character varying,
    CONSTRAINT permissions_pkey PRIMARY KEY (id)
);

CREATE TABLE ports (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    un_locode character varying(5) NOT NULL,
    name_zh character varying(200),
    name_en character varying(200) NOT NULL,
    country_code character varying(2) NOT NULL,
    transport_modes jsonb NOT NULL,
    source character varying(100) DEFAULT 'manual'::character varying NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    source_version character varying(100),
    source_hash character varying(64),
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT ports_country_code_check CHECK ((((country_code)::text ~ '^[A-Z]{2}$'::text) AND ("left"((un_locode)::text, 2) = (country_code)::text))),
    CONSTRAINT ports_un_locode_check CHECK (((un_locode)::text ~ '^[A-Z]{2}[A-Z0-9]{3}$'::text)),
    CONSTRAINT ports_pkey PRIMARY KEY (id)
);

CREATE TABLE shipping_lines (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    scac_code character varying(4) NOT NULL,
    name_zh character varying(200) NOT NULL,
    name_en character varying(200) NOT NULL,
    country_code character varying(2) NOT NULL,
    tracking_url character varying(500),
    alliance character varying(100),
    source character varying(100) DEFAULT 'manual'::character varying NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT shipping_lines_country_code_check CHECK (((country_code)::text ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT shipping_lines_scac_code_check CHECK (((scac_code)::text ~ '^([A-Z]{2,4}|[A-Z0-9]{3})$'::text)),
    CONSTRAINT shipping_lines_pkey PRIMARY KEY (id)
);

CREATE TABLE organizations (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    code character varying NOT NULL,
    name character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    parent_id uuid,
    kind character varying NOT NULL,
    base_currency character varying(3),
    search_keywords text DEFAULT ''::text NOT NULL,
    enabled_currencies jsonb,
    name_en character varying,
    CONSTRAINT organizations_base_currency_by_kind CHECK (((((kind)::text = ANY (ARRAY['system'::character varying, 'company'::character varying])) AND (base_currency IS NOT NULL)) OR (((kind)::text = ANY (ARRAY['department'::character varying, 'team'::character varying])) AND (base_currency IS NULL)))),
    CONSTRAINT organizations_kind_check CHECK (((kind)::text = ANY (ARRAY['system'::character varying, 'company'::character varying, 'department'::character varying, 'team'::character varying]))),
    CONSTRAINT organizations_workspace_parent_check CHECK (((((kind)::text = ANY (ARRAY['system'::character varying, 'company'::character varying])) AND (parent_id IS NULL)) OR (((kind)::text = ANY (ARRAY['department'::character varying, 'team'::character varying])) AND (parent_id IS NOT NULL)))),
    CONSTRAINT organizations_pkey PRIMARY KEY (id),
    CONSTRAINT organizations_currencies_base_currency FOREIGN KEY (base_currency) REFERENCES currencies(code),
    CONSTRAINT organizations_organizations_children FOREIGN KEY (parent_id) REFERENCES organizations(id) ON DELETE SET NULL
);

CREATE TABLE shipping_line_container_prefixes (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    prefix character varying(4) NOT NULL,
    shipping_line_id uuid NOT NULL,
    CONSTRAINT shipping_line_container_prefixes_prefix_check CHECK (((prefix)::text ~ '^[A-Z]{3}[UJZ]$'::text)),
    CONSTRAINT shipping_line_container_prefixes_pkey PRIMARY KEY (id),
    CONSTRAINT shipping_line_container_prefixes_shipping_lines_container_prefi FOREIGN KEY (shipping_line_id) REFERENCES shipping_lines(id)
);

CREATE TABLE air_master_waybills (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    master_no character varying NOT NULL,
    flight_no character varying DEFAULT ''::character varying NOT NULL,
    etd character varying DEFAULT ''::character varying NOT NULL,
    eta character varying DEFAULT ''::character varying NOT NULL,
    actual_departure_at character varying DEFAULT ''::character varying NOT NULL,
    actual_arrival_at character varying DEFAULT ''::character varying NOT NULL,
    document_cutoff_at character varying DEFAULT ''::character varying NOT NULL,
    customs_cutoff_at character varying DEFAULT ''::character varying NOT NULL,
    status character varying DEFAULT 'DRAFT'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    declared_packages bigint,
    declared_gross_weight_kg double precision,
    declared_volume_cbm double precision,
    notes character varying DEFAULT ''::character varying NOT NULL,
    organization_id uuid NOT NULL,
    airline_id uuid NOT NULL,
    origin_airport_id uuid NOT NULL,
    destination_airport_id uuid NOT NULL,
    business_type character varying(2) NOT NULL,
    waybill_content jsonb NOT NULL,
    content_hash character varying(64) DEFAULT '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'::character varying NOT NULL,
    CONSTRAINT air_master_waybill_business_type_check CHECK (((business_type)::text = ANY (ARRAY['AE'::character varying, 'AI'::character varying]))),
    CONSTRAINT air_master_waybills_pkey PRIMARY KEY (id),
    CONSTRAINT air_master_waybills_airlines_airline FOREIGN KEY (airline_id) REFERENCES airlines(id),
    CONSTRAINT air_master_waybills_airports_destination_airport FOREIGN KEY (destination_airport_id) REFERENCES airports(id),
    CONSTRAINT air_master_waybills_airports_origin_airport FOREIGN KEY (origin_airport_id) REFERENCES airports(id),
    CONSTRAINT air_master_waybills_organizations_organization FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE background_tasks (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    kind character varying NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    status character varying DEFAULT 'PENDING'::character varying NOT NULL,
    attempts bigint DEFAULT 0 NOT NULL,
    max_attempts bigint DEFAULT 3 NOT NULL,
    next_run_at timestamp with time zone NOT NULL,
    lease_token character varying(128),
    lease_expires_at timestamp with time zone,
    last_error character varying(2000),
    organization_id uuid NOT NULL,
    CONSTRAINT background_tasks_kind_check CHECK (((kind)::text = ANY (ARRAY['MASTER_DATA_IMPORT'::character varying, 'UNLOCODE_IMPORT'::character varying, 'ORDER_REMINDER'::character varying, 'INTEGRATION'::character varying, 'DINGTALK_NOTIFICATION'::character varying, 'OBJECT_STORAGE_DELETION'::character varying, 'DINGTALK_APPROVAL_CREATE'::character varying, 'DINGTALK_DIRECTORY_SYNC'::character varying]))),
    CONSTRAINT background_tasks_status_check CHECK (((status)::text = ANY (ARRAY['PENDING'::character varying, 'RUNNING'::character varying, 'SUCCEEDED'::character varying, 'FAILED'::character varying, 'DEAD_LETTER'::character varying]))),
    CONSTRAINT background_tasks_pkey PRIMARY KEY (id),
    CONSTRAINT background_tasks_organizations_background_tasks FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE exchange_rate_settings (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid,
    from_currency character varying(3) NOT NULL,
    to_currency character varying(3) NOT NULL,
    effective_from timestamp(0) with time zone NOT NULL,
    effective_to timestamp(0) with time zone,
    is_active boolean DEFAULT true NOT NULL,
    rate numeric(18,8) NOT NULL,
    ar_rate numeric(18,8),
    ap_rate numeric(18,8),
    source character varying DEFAULT 'MANUAL'::character varying NOT NULL,
    CONSTRAINT exchange_rate_settings_currency_different CHECK (((from_currency)::text <> (to_currency)::text)),
    CONSTRAINT exchange_rate_settings_effective_interval CHECK (((effective_to IS NULL) OR (effective_to > effective_from))),
    CONSTRAINT exchange_rate_settings_pkey PRIMARY KEY (id),
    CONSTRAINT exchange_rate_settings_organizations_exchange_rates FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE finance_commission_rules (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    personnel_role character varying NOT NULL,
    calculation_basis character varying NOT NULL,
    rate_percent numeric(7,4) NOT NULL,
    effective_from character varying(10),
    effective_to character varying(10),
    enabled boolean DEFAULT true NOT NULL,
    note character varying(500),
    version bigint DEFAULT 1 NOT NULL,
    legacy_readonly boolean DEFAULT false NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT commission_rule_basis_check CHECK (((calculation_basis)::text = ANY (ARRAY['REALIZED_PROFIT'::character varying, 'REALIZED_REVENUE'::character varying]))),
    CONSTRAINT commission_rule_dates_check CHECK (((effective_from IS NULL) OR (effective_to IS NULL) OR ((effective_from)::text <= (effective_to)::text))),
    CONSTRAINT commission_rule_rate_check CHECK (((rate_percent > (0)::numeric) AND (rate_percent <= (100)::numeric))),
    CONSTRAINT commission_rule_role_check CHECK (((personnel_role)::text = ANY (ARRAY['SALES'::character varying, 'OPERATOR'::character varying, 'CUSTOMER_SERVICE'::character varying]))),
    CONSTRAINT finance_commission_rules_pkey PRIMARY KEY (id),
    CONSTRAINT finance_commission_rules_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE finance_invoice_commands (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    actor_id uuid NOT NULL,
    kind character varying NOT NULL,
    idempotency_key character varying NOT NULL,
    request_fingerprint character varying NOT NULL,
    invoice_ids jsonb NOT NULL,
    completed boolean DEFAULT false NOT NULL,
    organization_id uuid NOT NULL,
    CONSTRAINT finance_invoice_commands_pkey PRIMARY KEY (id),
    CONSTRAINT finance_invoice_commands_organizations_finance_invoice_commands FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE number_rules (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    document_type character varying NOT NULL,
    prefix character varying NOT NULL,
    date_format character varying DEFAULT 'yyyyMMdd'::character varying NOT NULL,
    sequence_length bigint DEFAULT 4 NOT NULL,
    reset_policy character varying DEFAULT 'daily'::character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    organization_id uuid NOT NULL,
    CONSTRAINT number_rules_pkey PRIMARY KEY (id),
    CONSTRAINT number_rules_organizations_number_rules FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE partners (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    code character varying,
    legal_name character varying NOT NULL,
    normalized_name character varying NOT NULL,
    unified_social_credit_code character varying,
    registered_address character varying,
    enabled boolean DEFAULT true NOT NULL,
    organization_id uuid NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    is_casual boolean DEFAULT false NOT NULL,
    CONSTRAINT partners_pkey PRIMARY KEY (id),
    CONSTRAINT partners_organizations_partners FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE roles (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    code character varying NOT NULL,
    name character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    organization_id uuid NOT NULL,
    CONSTRAINT roles_pkey PRIMARY KEY (id),
    CONSTRAINT roles_organizations_roles FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE sea_master_bills (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    shipping_line_id uuid CONSTRAINT sea_master_bills_issuer_partner_id_not_null NOT NULL,
    master_no character varying(64) NOT NULL,
    normalized_master_no character varying(64) NOT NULL,
    status character varying DEFAULT 'DRAFT'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    shipper_text text,
    consignee_text text,
    notify_party_text text,
    second_notify_party_text text,
    marks_text text,
    goods_description_text text,
    package_count integer,
    package_unit character varying(64),
    gross_weight_kg double precision,
    volume_cbm double precision,
    freight_terms character varying(64),
    transport_terms character varying(64),
    bill_form character varying(64),
    release_type character varying(64),
    clauses text,
    current_version_id uuid,
    foreign_agent_text text,
    business_type character varying(2) NOT NULL,
    CONSTRAINT sea_master_bill_business_type_check CHECK (((business_type)::text = ANY (ARRAY['SE'::character varying, 'SI'::character varying]))),
    CONSTRAINT sea_master_bills_gross_weight_kg_check CHECK (((gross_weight_kg IS NULL) OR (gross_weight_kg >= (0)::double precision))),
    CONSTRAINT sea_master_bills_package_count_check CHECK (((package_count IS NULL) OR (package_count >= 0))),
    CONSTRAINT sea_master_bills_status_check CHECK (((status)::text = ANY (ARRAY['DRAFT'::character varying, 'CONFIRMED'::character varying, 'RELEASED'::character varying, 'VOIDED'::character varying]))),
    CONSTRAINT sea_master_bills_volume_cbm_check CHECK (((volume_cbm IS NULL) OR (volume_cbm >= (0)::double precision))),
    CONSTRAINT sea_master_bills_pkey PRIMARY KEY (id),
    CONSTRAINT sea_master_bills_organizations_sea_master_bills FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_master_bills_shipping_lines_sea_master_bills FOREIGN KEY (shipping_line_id) REFERENCES shipping_lines(id)
);

CREATE TABLE sea_transport_executions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    shipping_line_id uuid NOT NULL,
    origin_location_id uuid,
    discharge_location_id uuid,
    transit_location_id uuid,
    vessel_name character varying(128) DEFAULT ''::character varying NOT NULL,
    voyage_no character varying(64) DEFAULT ''::character varying NOT NULL,
    etd timestamp with time zone,
    eta timestamp with time zone,
    version bigint DEFAULT 1 NOT NULL,
    current_version_id uuid,
    CONSTRAINT sea_transport_executions_pkey PRIMARY KEY (id),
    CONSTRAINT sea_transport_executions_organizations_sea_transport_executions FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_transport_executions_shipping_lines_sea_transport_execution FOREIGN KEY (shipping_line_id) REFERENCES shipping_lines(id)
);

CREATE TABLE taxable_services (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    name character varying(128) NOT NULL,
    short_name character varying(64),
    goods_code character varying(64),
    default_tax_rate numeric(5,2) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT taxable_services_tax_rate_range CHECK (((default_tax_rate >= (0)::numeric) AND (default_tax_rate <= (100)::numeric))),
    CONSTRAINT taxable_services_pkey PRIMARY KEY (id),
    CONSTRAINT taxable_services_organizations_taxable_services FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE users (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    username character varying,
    display_name character varying NOT NULL,
    email character varying,
    password_hash character varying,
    enabled boolean DEFAULT true NOT NULL,
    dingtalk_unionid character varying(128),
    dingtalk_name character varying(100),
    avatar_url character varying(2048),
    search_keywords text DEFAULT ''::text NOT NULL,
    dingtalk_userid character varying(64),
    is_bootstrap_admin boolean DEFAULT false NOT NULL,
    dingtalk_requested_organization_id uuid,
    pending_assignment boolean DEFAULT false NOT NULL,
    dingtalk_job_number character varying(100),
    dingtalk_mobile character varying(64),
    dingtalk_departments jsonb,
    dingtalk_last_synced_at timestamp with time zone,
    dingtalk_mobile_normalized character varying(11),
    CONSTRAINT users_pending_assignment_check CHECK (((NOT pending_assignment) OR (NOT enabled))),
    CONSTRAINT users_pkey PRIMARY KEY (id),
    CONSTRAINT users_organizations_dingtalk_registration_requests FOREIGN KEY (dingtalk_requested_organization_id) REFERENCES organizations(id) ON DELETE SET NULL
);

CREATE TABLE air_master_waybill_histories (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    version bigint NOT NULL,
    action character varying NOT NULL,
    reason character varying NOT NULL,
    actor_id uuid NOT NULL,
    content bytea NOT NULL,
    master_waybill_id uuid NOT NULL,
    content_hash character varying(64) NOT NULL,
    CONSTRAINT air_master_waybill_histories_pkey PRIMARY KEY (id),
    CONSTRAINT air_master_waybill_histories_air_master_waybills_master_waybill FOREIGN KEY (master_waybill_id) REFERENCES air_master_waybills(id)
);

CREATE TABLE ding_talk_directory_syncs (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    background_task_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    corp_id character varying(128) NOT NULL,
    active boolean DEFAULT true NOT NULL,
    scope_summary character varying(500) DEFAULT ''::character varying NOT NULL,
    full_scope boolean DEFAULT false NOT NULL,
    available_fields jsonb,
    total_count bigint DEFAULT 0 NOT NULL,
    created_count bigint DEFAULT 0 NOT NULL,
    updated_count bigint DEFAULT 0 NOT NULL,
    unchanged_count bigint DEFAULT 0 NOT NULL,
    failed_count bigint DEFAULT 0 NOT NULL,
    failures jsonb,
    completed_at timestamp with time zone,
    CONSTRAINT ding_talk_directory_syncs_pkey PRIMARY KEY (id),
    CONSTRAINT ding_talk_directory_syncs_background_task_id_fkey FOREIGN KEY (background_task_id) REFERENCES background_tasks(id)
);

CREATE TABLE ding_talk_invitations (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    mobile character varying(32),
    display_name character varying(100) DEFAULT ''::character varying,
    status character varying DEFAULT 'PENDING'::character varying NOT NULL,
    consumed_at timestamp with time zone,
    expires_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    role_id uuid,
    invited_by uuid NOT NULL,
    consumed_by uuid,
    token character varying(64) NOT NULL,
    kind character varying DEFAULT 'TARGETED'::character varying NOT NULL,
    CONSTRAINT ding_talk_invitations_kind_check CHECK (((kind)::text = ANY (ARRAY['TARGETED'::character varying, 'GENERIC'::character varying]))),
    CONSTRAINT ding_talk_invitations_status_check CHECK (((status)::text = ANY (ARRAY['PENDING'::character varying, 'CONSUMED'::character varying, 'EXPIRED'::character varying, 'REVOKED'::character varying]))),
    CONSTRAINT ding_talk_invitations_pkey PRIMARY KEY (id),
    CONSTRAINT ding_talk_invitations_organizations_dingtalk_invitations FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT ding_talk_invitations_roles_dingtalk_invitations FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE SET NULL,
    CONSTRAINT ding_talk_invitations_users_consumed_dingtalk_invitations FOREIGN KEY (consumed_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT ding_talk_invitations_users_created_dingtalk_invitations FOREIGN KEY (invited_by) REFERENCES users(id)
);

CREATE TABLE enterprise_resources (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    resource_type character varying NOT NULL,
    short_name character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    sort_order bigint DEFAULT 0 NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    organization_id uuid NOT NULL,
    created_by uuid,
    updated_by uuid,
    CONSTRAINT enterprise_resources_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resources_organizations_enterprise_resources FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT enterprise_resources_users_created_enterprise_resources FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT enterprise_resources_users_updated_enterprise_resources FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE exchange_rate_import_batches (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    owner_organization_id uuid NOT NULL,
    created_by uuid NOT NULL,
    file_name character varying(255) NOT NULL,
    file_checksum character varying(64) NOT NULL,
    template_version bigint NOT NULL,
    status character varying NOT NULL,
    preview_token_hash character varying(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    idempotency_key character varying(128),
    total_count bigint NOT NULL,
    valid_count bigint NOT NULL,
    invalid_count bigint NOT NULL,
    imported_count bigint DEFAULT 0 NOT NULL,
    rows jsonb NOT NULL,
    imported_at timestamp with time zone,
    imported_by uuid,
    CONSTRAINT exchange_rate_import_batches_counts_check CHECK (((template_version > 0) AND (total_count >= 0) AND (valid_count >= 0) AND (invalid_count >= 0) AND (imported_count >= 0) AND (total_count = (valid_count + invalid_count)) AND (imported_count <= valid_count))),
    CONSTRAINT exchange_rate_import_batches_result_check CHECK (((((status)::text <> 'IMPORTED'::text) AND (idempotency_key IS NULL) AND (imported_at IS NULL) AND (imported_by IS NULL) AND (imported_count = 0)) OR (((status)::text = 'IMPORTED'::text) AND (idempotency_key IS NOT NULL) AND (imported_at IS NOT NULL) AND (imported_by IS NOT NULL) AND (imported_count = valid_count) AND (invalid_count = 0)))),
    CONSTRAINT exchange_rate_import_batches_status_check CHECK (((status)::text = ANY (ARRAY['PREVIEW_READY'::character varying, 'PREVIEW_INVALID'::character varying, 'IMPORTED'::character varying]))),
    CONSTRAINT exchange_rate_import_batches_pkey PRIMARY KEY (id),
    CONSTRAINT exchange_rate_import_batches_created_by_fk FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT exchange_rate_import_batches_imported_by_fk FOREIGN KEY (imported_by) REFERENCES users(id),
    CONSTRAINT exchange_rate_import_batches_organization_fk FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT exchange_rate_import_batches_owner_organization_fk FOREIGN KEY (owner_organization_id) REFERENCES organizations(id)
);

CREATE TABLE fee_settings (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    fee_code character varying(32) NOT NULL,
    name_zh character varying(64) NOT NULL,
    name_en character varying(128),
    alias_name character varying(64),
    default_currency character varying(3) NOT NULL,
    billing_unit_id uuid NOT NULL,
    abnormal_case_id uuid,
    tax_rate numeric(5,2) NOT NULL,
    taxable_service_id uuid NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    sort_order bigint DEFAULT 100 NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT fee_settings_tax_rate_range CHECK (((tax_rate >= (0)::numeric) AND (tax_rate <= (100)::numeric))),
    CONSTRAINT fee_settings_pkey PRIMARY KEY (id),
    CONSTRAINT fee_settings_billing_units_fee_settings FOREIGN KEY (billing_unit_id) REFERENCES billing_units(id),
    CONSTRAINT fee_settings_master_data_abnormal_case FOREIGN KEY (abnormal_case_id) REFERENCES master_data_items(id),
    CONSTRAINT fee_settings_organizations_fee_settings FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT fee_settings_taxable_services_fee_settings FOREIGN KEY (taxable_service_id) REFERENCES taxable_services(id)
);

CREATE TABLE finance_bill_batches (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    batch_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    request_hash character varying(64) NOT NULL,
    split_by_order boolean DEFAULT false NOT NULL,
    split_by_tax_rate boolean DEFAULT false NOT NULL,
    created_by uuid NOT NULL,
    grouping_mode character varying DEFAULT 'NORMAL'::character varying NOT NULL,
    CONSTRAINT finance_bill_batch_request_hash_check CHECK ((length((request_hash)::text) = 64)),
    CONSTRAINT finance_bill_batches_grouping_mode_check CHECK (((grouping_mode)::text = ANY (ARRAY['NORMAL'::character varying, 'NETTING'::character varying]))),
    CONSTRAINT finance_bill_batches_pkey PRIMARY KEY (id),
    CONSTRAINT finance_bill_batches_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT finance_bill_batches_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE finance_cashflows (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    flow_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    direction character varying NOT NULL,
    settlement_party_id uuid NOT NULL,
    settlement_party_name character varying(200) NOT NULL,
    currency character varying(3) NOT NULL,
    amount numeric(28,8) NOT NULL,
    exchange_rate numeric(18,8) NOT NULL,
    base_currency character varying(3) NOT NULL,
    base_amount numeric(28,8) NOT NULL,
    transaction_date character varying(10) NOT NULL,
    our_account character varying(200) NOT NULL,
    counterparty_account character varying(200),
    payment_method character varying(50) NOT NULL,
    bank_reference_no character varying(100),
    note character varying(500),
    version bigint DEFAULT 1 NOT NULL,
    exchange_rate_source character varying NOT NULL,
    exchange_rate_date character varying(10) NOT NULL,
    exchange_rate_setting_id uuid,
    search_keywords text DEFAULT ''::text NOT NULL,
    legacy_half_away_base_amount boolean DEFAULT false NOT NULL,
    CONSTRAINT finance_cashflows_amount_positive CHECK (((amount > (0)::numeric) AND (exchange_rate > (0)::numeric) AND (base_amount > (0)::numeric))),
    CONSTRAINT finance_cashflows_base_amount_composition CHECK (
CASE
    WHEN legacy_half_away_base_amount THEN ((base_amount = round((amount * exchange_rate), 8)) AND (base_amount <> finance_round_half_even_8((amount * exchange_rate))))
    ELSE (base_amount = finance_round_half_even_8((amount * exchange_rate)))
END),
    CONSTRAINT finance_cashflows_direction_check CHECK (((direction)::text = ANY (ARRAY['RECEIVABLE'::character varying, 'PAYABLE'::character varying]))),
    CONSTRAINT finance_cashflows_exchange_rate_source_check CHECK (((exchange_rate_source)::text = ANY (ARRAY['SYSTEM'::character varying, 'MANUAL'::character varying, 'DERIVED'::character varying, 'WEEKLY'::character varying, 'INHERITED_LAST_WEEK'::character varying, 'BOC_SYNC'::character varying]))),
    CONSTRAINT finance_cashflows_version_positive CHECK ((version > 0)),
    CONSTRAINT finance_cashflows_pkey PRIMARY KEY (id),
    CONSTRAINT finance_cashflows_exchange_rate_setting_fk FOREIGN KEY (exchange_rate_setting_id) REFERENCES exchange_rate_settings(id),
    CONSTRAINT finance_cashflows_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_cashflows_party_fk FOREIGN KEY (settlement_party_id) REFERENCES partners(id)
);

CREATE TABLE finance_commission_applications (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    application_month character varying(7) NOT NULL,
    coverage_to character varying(10) NOT NULL,
    status character varying DEFAULT 'PENDING_REVIEW'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    line_count bigint CONSTRAINT finance_commission_applications_commission_count_not_null NOT NULL,
    base_currency character varying(3) NOT NULL,
    total_commission_amount numeric(28,8) CONSTRAINT finance_commission_application_total_commission_amount_not_null NOT NULL,
    total_cny_commission_amount numeric(28,8) CONSTRAINT finance_commission_applicat_total_cny_commission_amoun_not_null NOT NULL,
    submitted_at timestamp with time zone NOT NULL,
    decided_at timestamp with time zone,
    decision_reason character varying(500),
    organization_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    submitted_by uuid NOT NULL,
    decided_by uuid,
    paid_at timestamp with time zone,
    paid_by uuid,
    CONSTRAINT finance_commission_applications_commission_count_non_negative CHECK ((line_count >= 0)),
    CONSTRAINT finance_commission_applications_status_check CHECK (((status)::text = ANY (ARRAY['PENDING_REVIEW'::character varying, 'REJECTED'::character varying, 'APPROVED'::character varying, 'PAID'::character varying]))),
    CONSTRAINT finance_commission_applications_total_cny_commission_amount_non CHECK ((total_cny_commission_amount >= (0)::numeric)),
    CONSTRAINT finance_commission_applications_total_commission_amount_non_neg CHECK ((total_commission_amount >= (0)::numeric)),
    CONSTRAINT finance_commission_applications_pkey PRIMARY KEY (id),
    CONSTRAINT finance_commission_applications_organizations_finance_commissio FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_commission_applications_users_decided_finance_commissio FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT finance_commission_applications_users_finance_commission_applic FOREIGN KEY (employee_id) REFERENCES users(id),
    CONSTRAINT finance_commission_applications_users_submitted_finance_commiss FOREIGN KEY (submitted_by) REFERENCES users(id)
);

CREATE TABLE finance_commission_rule_assignments (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    effective_from character varying(10) NOT NULL,
    effective_to character varying(10),
    cancelled_at timestamp with time zone,
    cancelled_by uuid,
    terminated_at timestamp with time zone,
    terminated_by uuid,
    created_by uuid NOT NULL,
    CONSTRAINT finance_commission_rule_assignments_cancel_audit_check CHECK ((((cancelled_at IS NULL) AND (cancelled_by IS NULL)) OR ((cancelled_at IS NOT NULL) AND (cancelled_by IS NOT NULL)))),
    CONSTRAINT finance_commission_rule_assignments_effective_period_check CHECK (((effective_to IS NULL) OR ((effective_from)::text <= (effective_to)::text))),
    CONSTRAINT finance_commission_rule_assignments_terminate_audit_check CHECK ((((terminated_at IS NULL) AND (terminated_by IS NULL)) OR ((terminated_at IS NOT NULL) AND (terminated_by IS NOT NULL)))),
    CONSTRAINT finance_commission_rule_assignments_pkey PRIMARY KEY (id),
    CONSTRAINT finance_commission_rule_assignments_finance_commission_rules_as FOREIGN KEY (rule_id) REFERENCES finance_commission_rules(id),
    CONSTRAINT finance_commission_rule_assignments_organizations_finance_commi FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_commission_rule_assignments_users_cancelled_finance_com FOREIGN KEY (cancelled_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT finance_commission_rule_assignments_users_created_finance_commi FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT finance_commission_rule_assignments_users_finance_commission_ru FOREIGN KEY (employee_id) REFERENCES users(id),
    CONSTRAINT finance_commission_rule_assignments_users_terminated_finance_co FOREIGN KEY (terminated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE finance_custom_settings (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    updated_by uuid NOT NULL,
    credit_limit_selection_allowed boolean DEFAULT true NOT NULL,
    CONSTRAINT finance_custom_settings_version_positive CHECK ((version > 0)),
    CONSTRAINT finance_custom_settings_pkey PRIMARY KEY (id),
    CONSTRAINT finance_custom_settings_organization_fk FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_custom_settings_updated_by_fk FOREIGN KEY (updated_by) REFERENCES users(id)
);

CREATE TABLE finance_verifications (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    verification_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    direction character varying NOT NULL,
    settlement_party_id uuid NOT NULL,
    settlement_party_name character varying(200) NOT NULL,
    currency character varying(3) NOT NULL,
    amount numeric(28,8) NOT NULL,
    verification_date character varying(10) NOT NULL,
    note character varying(500),
    version bigint DEFAULT 1 NOT NULL,
    base_currency character varying(3) NOT NULL,
    base_amount numeric(28,8) NOT NULL,
    bill_base_amount numeric(28,8) NOT NULL,
    cashflow_base_amount numeric(28,8) NOT NULL,
    exchange_gain_loss numeric(28,8) NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT verification_amount_positive CHECK ((amount > (0)::numeric)),
    CONSTRAINT verification_direction_check CHECK (((direction)::text = ANY (ARRAY['RECEIVABLE'::character varying, 'PAYABLE'::character varying]))),
    CONSTRAINT finance_verifications_pkey PRIMARY KEY (id),
    CONSTRAINT finance_verifications_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_verifications_settlement_party_id_fkey FOREIGN KEY (settlement_party_id) REFERENCES partners(id)
);

CREATE TABLE memberships (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    organization_id uuid NOT NULL,
    user_id uuid NOT NULL,
    CONSTRAINT memberships_pkey PRIMARY KEY (id),
    CONSTRAINT memberships_organizations_memberships FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT memberships_users_memberships FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE notification_deliveries (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    channel character varying NOT NULL,
    template character varying NOT NULL,
    resource_type character varying(64) NOT NULL,
    resource_id uuid NOT NULL,
    reference_code character varying(64),
    parameter character varying(256),
    external_message_id character varying(256),
    background_task_id uuid NOT NULL,
    recipient_user_id uuid NOT NULL,
    CONSTRAINT notification_deliveries_channel_check CHECK (((channel)::text = 'DINGTALK'::text)),
    CONSTRAINT notification_deliveries_template_check CHECK (((template)::text = ANY (ARRAY['ORDER_PERSONNEL_ASSIGNED'::character varying, 'USER_AUTHORIZED'::character varying, 'DINGTALK_REGISTRATION_PENDING'::character varying, 'DINGTALK_REGISTRATION_REJECTED'::character varying, 'DINGTALK_INVITATION_ACTIVATED'::character varying, 'EXCHANGE_RATE_WEEKLY_REMINDER'::character varying, 'FEE_SUPPLEMENT_APPROVAL_PENDING'::character varying, 'FEE_REVIEW_PENDING'::character varying, 'FEE_REVIEW_RESULT'::character varying]))),
    CONSTRAINT notification_deliveries_pkey PRIMARY KEY (id),
    CONSTRAINT notification_deliveries_background_tasks_notification_delivery FOREIGN KEY (background_task_id) REFERENCES background_tasks(id),
    CONSTRAINT notification_deliveries_users_notification_deliveries FOREIGN KEY (recipient_user_id) REFERENCES users(id)
);

CREATE TABLE number_sequences (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    period_key character varying NOT NULL,
    current_value bigint DEFAULT 0 NOT NULL,
    rule_id uuid NOT NULL,
    CONSTRAINT number_sequences_pkey PRIMARY KEY (id),
    CONSTRAINT number_sequences_number_rules_sequences FOREIGN KEY (rule_id) REFERENCES number_rules(id)
);

CREATE TABLE object_storage_deletions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    object_key character varying(1024) NOT NULL,
    background_task_id uuid NOT NULL,
    CONSTRAINT object_storage_deletions_pkey PRIMARY KEY (id),
    CONSTRAINT object_storage_deletions_background_tasks_object_storage_deleti FOREIGN KEY (background_task_id) REFERENCES background_tasks(id)
);

CREATE TABLE order_attachment_assets (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    object_key character varying(1024) NOT NULL,
    file_name character varying(255) NOT NULL,
    mime_type character varying(127) NOT NULL,
    file_size bigint NOT NULL,
    checksum character varying(128),
    organization_id uuid NOT NULL,
    uploaded_by uuid,
    CONSTRAINT order_attachment_assets_file_size_check CHECK ((file_size > 0)),
    CONSTRAINT order_attachment_assets_pkey PRIMARY KEY (id),
    CONSTRAINT order_attachment_assets_organizations_attachment_assets FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT order_attachment_assets_users_uploaded_attachment_assets FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE orders (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    order_no character varying NOT NULL,
    shipping_line_id uuid,
    booking_agent_id uuid,
    business_type character varying NOT NULL,
    trade_direction character varying NOT NULL,
    trade_term character varying,
    payment_term character varying NOT NULL,
    shipment_type character varying,
    container_ownership character varying,
    flow_status character varying DEFAULT 'DRAFT'::character varying CONSTRAINT orders_status_not_null NOT NULL,
    origin_location_id uuid,
    destination_location_id uuid,
    discharge_location_id uuid,
    transit_location_id uuid,
    vessel_voyage character varying,
    etd character varying,
    eta character varying,
    si_cutoff character varying,
    doc_cutoff character varying,
    customs_cutoff character varying,
    vgm_cutoff character varying,
    goods_description character varying,
    total_packages bigint,
    total_package_unit character varying,
    special_requirements character varying,
    order_date character varying,
    notes character varying,
    organization_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    customer_reference_no character varying,
    foreign_agent_id uuid,
    contract_no character varying,
    cargo_value character varying,
    cargo_currency character varying,
    internal_reference_no character varying,
    shipping_agent_id uuid,
    insurance_premium character varying,
    insurance_currency character varying,
    un_number character varying,
    hazard_class character varying,
    factory_name character varying,
    cargo_ready_at character varying,
    received_at character varying,
    booking_notes character varying,
    allocation_notes character varying,
    operation_notes character varying,
    declaration_cutoff_at character varying(64),
    total_gross_weight_kg double precision,
    total_volume_cbm double precision,
    termination_status character varying(24) DEFAULT 'ACTIVE'::character varying NOT NULL,
    termination_type character varying(32),
    termination_reason character varying(500),
    terminated_at timestamp with time zone,
    terminated_by uuid,
    closure_status character varying(16) DEFAULT 'OPEN'::character varying NOT NULL,
    closure_reason character varying(500),
    closed_at timestamp with time zone,
    closed_by uuid,
    version bigint DEFAULT 1 NOT NULL,
    shipper_short_name character varying(200) DEFAULT ''::character varying NOT NULL,
    consignee_short_name character varying(200) DEFAULT ''::character varying NOT NULL,
    locked_at timestamp with time zone,
    is_shared boolean DEFAULT false NOT NULL,
    locked_by uuid,
    lock_generation bigint DEFAULT 0 NOT NULL,
    booking_no character varying(100),
    idempotency_key character varying(128) NOT NULL,
    lock_source text,
    auto_lock_trigger_type text,
    auto_lock_trigger_resource_id uuid,
    auto_lock_triggered_by uuid,
    fee_review_status character varying DEFAULT 'UNSUBMITTED'::character varying NOT NULL,
    fee_content_version bigint DEFAULT 1 NOT NULL,
    fee_review_version bigint DEFAULT 1 NOT NULL,
    current_fee_review_event_id uuid,
    approved_fee_review_event_id uuid,
    dangerous_packing_group character varying,
    search_keywords text DEFAULT ''::text NOT NULL,
    shipper_search_keywords text DEFAULT ''::text NOT NULL,
    consignee_search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT orders_closure_consistency_check CHECK (((((closure_status)::text = 'OPEN'::text) AND (closure_reason IS NULL) AND (closed_at IS NULL) AND (closed_by IS NULL)) OR (((closure_status)::text = 'CLOSED'::text) AND (closure_reason IS NOT NULL) AND (closed_at IS NOT NULL) AND (closed_by IS NOT NULL)))),
    CONSTRAINT orders_closure_status_check CHECK (((closure_status)::text = ANY (ARRAY['OPEN'::character varying, 'CLOSED'::character varying]))),
    CONSTRAINT orders_fee_review_status_check CHECK (((fee_review_status)::text = ANY (ARRAY['UNSUBMITTED'::character varying, 'PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'REVOKED'::character varying]))),
    CONSTRAINT orders_flow_status_check CHECK (((flow_status)::text = ANY (ARRAY['DRAFT'::character varying, 'BOOKED'::character varying, 'SPACE_ALLOCATED'::character varying, 'TRUCKING_ARRANGED'::character varying, 'DOCUMENT_CUTOFF'::character varying, 'CUSTOMS_DECLARATION_ARRANGED'::character varying, 'DOCUMENT_RELEASED'::character varying, 'IMPORT_NOT_APPLICABLE'::character varying, 'IMPORT_NOT_STARTED'::character varying, 'IMPORT_IN_PROGRESS'::character varying, 'IMPORT_COMPLETED'::character varying]))),
    CONSTRAINT orders_import_flow_applicability_check CHECK (((((business_type)::text = ANY (ARRAY['SI'::character varying, 'AI'::character varying])) AND ((flow_status)::text = ANY (ARRAY['IMPORT_NOT_APPLICABLE'::character varying, 'IMPORT_NOT_STARTED'::character varying, 'IMPORT_IN_PROGRESS'::character varying, 'IMPORT_COMPLETED'::character varying]))) OR (((business_type)::text <> ALL (ARRAY['SI'::character varying, 'AI'::character varying])) AND ((flow_status)::text <> ALL (ARRAY['IMPORT_NOT_APPLICABLE'::character varying, 'IMPORT_NOT_STARTED'::character varying, 'IMPORT_IN_PROGRESS'::character varying, 'IMPORT_COMPLETED'::character varying]))))),
    CONSTRAINT orders_lock_source_check CHECK ((((locked_at IS NULL) AND (locked_by IS NULL) AND (lock_source IS NULL) AND (auto_lock_trigger_type IS NULL) AND (auto_lock_trigger_resource_id IS NULL) AND (auto_lock_triggered_by IS NULL)) OR ((locked_at IS NOT NULL) AND (lock_source = 'MANUAL'::text) AND (locked_by IS NOT NULL) AND (auto_lock_trigger_type IS NULL) AND (auto_lock_trigger_resource_id IS NULL) AND (auto_lock_triggered_by IS NULL)) OR ((locked_at IS NOT NULL) AND (lock_source = 'AUTO_SETTLEMENT'::text) AND (locked_by IS NULL) AND (auto_lock_trigger_type IS NOT NULL) AND (auto_lock_trigger_resource_id IS NOT NULL) AND (auto_lock_triggered_by IS NOT NULL)))),
    CONSTRAINT orders_termination_consistency_check CHECK (((((termination_status)::text = 'ACTIVE'::text) AND (termination_type IS NULL) AND (termination_reason IS NULL) AND (terminated_at IS NULL) AND (terminated_by IS NULL)) OR (((termination_status)::text = 'TERMINATING'::text) AND (termination_type IS NOT NULL) AND (termination_reason IS NOT NULL) AND (terminated_at IS NULL) AND (terminated_by IS NULL)) OR (((termination_status)::text = 'TERMINATED'::text) AND (termination_type IS NOT NULL) AND (termination_reason IS NOT NULL) AND (terminated_at IS NOT NULL) AND (terminated_by IS NOT NULL)))),
    CONSTRAINT orders_termination_status_check CHECK (((termination_status)::text = ANY (ARRAY['ACTIVE'::character varying, 'TERMINATING'::character varying, 'TERMINATED'::character varying]))),
    CONSTRAINT orders_termination_type_check CHECK (((termination_type IS NULL) OR ((termination_type)::text = ANY (ARRAY['CUSTOMER_CANCEL'::character varying, 'CARRIER_CANCEL'::character varying, 'CUSTOMS_RETURN'::character varying, 'OPERATION_CANCEL'::character varying, 'OTHER'::character varying])))),
    CONSTRAINT orders_total_gross_weight_kg_non_negative CHECK (((total_gross_weight_kg IS NULL) OR (total_gross_weight_kg >= (0)::double precision))),
    CONSTRAINT orders_total_volume_cbm_non_negative CHECK (((total_volume_cbm IS NULL) OR (total_volume_cbm >= (0)::double precision))),
    CONSTRAINT orders_version_positive_check CHECK ((version > 0)),
    CONSTRAINT orders_pkey PRIMARY KEY (id),
    CONSTRAINT orders_organizations_orders FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT orders_partners_orders FOREIGN KEY (customer_id) REFERENCES partners(id),
    CONSTRAINT orders_shipping_lines_orders FOREIGN KEY (shipping_line_id) REFERENCES shipping_lines(id),
    CONSTRAINT orders_users_locked_orders FOREIGN KEY (locked_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE partner_accounts (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    currency character varying NOT NULL,
    bank_name character varying NOT NULL,
    swift_code character varying,
    is_default boolean DEFAULT false NOT NULL,
    remark character varying,
    partner_id uuid NOT NULL,
    name character varying NOT NULL,
    account_holder character varying NOT NULL,
    account_no character varying NOT NULL,
    usage character varying NOT NULL,
    is_default_receivable boolean DEFAULT false NOT NULL,
    is_default_payable boolean DEFAULT false NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT partner_accounts_default_usage_check CHECK ((((NOT is_default_receivable) OR (enabled AND ((usage)::text = ANY (ARRAY['RECEIVABLE'::character varying, 'BOTH'::character varying])))) AND ((NOT is_default_payable) OR (enabled AND ((usage)::text = ANY (ARRAY['PAYABLE'::character varying, 'BOTH'::character varying])))))),
    CONSTRAINT partner_accounts_pkey PRIMARY KEY (id),
    CONSTRAINT partner_accounts_partners_accounts FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE partner_alias (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    alias_name character varying NOT NULL,
    normalized_alias_name character varying NOT NULL,
    sort_order bigint DEFAULT 0 NOT NULL,
    partner_id uuid NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT partner_alias_pkey PRIMARY KEY (id),
    CONSTRAINT partner_alias_partners_aliases FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE partner_assignments (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    role character varying NOT NULL,
    organization_id uuid NOT NULL,
    partner_id uuid NOT NULL,
    user_id uuid NOT NULL,
    sort_order bigint DEFAULT 0 NOT NULL,
    CONSTRAINT partner_assignments_pkey PRIMARY KEY (id),
    CONSTRAINT partner_assignments_organizations_partner_assignments FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT partner_assignments_partners_assignments FOREIGN KEY (partner_id) REFERENCES partners(id),
    CONSTRAINT partner_assignments_users_partner_assignments FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE partner_attachments (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    idempotency_key character varying NOT NULL,
    file_name character varying NOT NULL,
    mime_type character varying NOT NULL,
    file_size bigint NOT NULL,
    object_key character varying NOT NULL,
    checksum character varying,
    uploaded_by uuid,
    partner_id uuid NOT NULL,
    CONSTRAINT partner_attachments_pkey PRIMARY KEY (id),
    CONSTRAINT partner_attachments_partners_attachments FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE partner_contacts (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    name character varying NOT NULL,
    phone character varying,
    email character varying,
    note character varying,
    is_primary boolean DEFAULT false NOT NULL,
    partner_id uuid NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT partner_contacts_pkey PRIMARY KEY (id),
    CONSTRAINT partner_contacts_partners_contacts FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE partner_contracts (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    contract_no character varying NOT NULL,
    name character varying NOT NULL,
    status character varying DEFAULT 'pending'::character varying NOT NULL,
    start_date timestamp with time zone NOT NULL,
    end_date timestamp with time zone NOT NULL,
    payment_terms character varying,
    dispute_resolution character varying,
    other_notes character varying,
    partner_id uuid NOT NULL,
    CONSTRAINT partner_contracts_pkey PRIMARY KEY (id),
    CONSTRAINT partner_contracts_partners_contracts FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE partner_invoice_profiles (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    partner_id uuid NOT NULL,
    invoice_title character varying(200) NOT NULL,
    taxpayer_identification_no character varying(64) NOT NULL,
    registered_address character varying(500) DEFAULT ''::character varying NOT NULL,
    registered_phone character varying(50) DEFAULT ''::character varying NOT NULL,
    bank_name character varying(200) DEFAULT ''::character varying NOT NULL,
    bank_account character varying(100) DEFAULT ''::character varying NOT NULL,
    default_invoice_type character varying DEFAULT 'DIGITAL_NORMAL'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT partner_invoice_profile_type_check CHECK (((default_invoice_type)::text = ANY (ARRAY['DIGITAL_NORMAL'::character varying, 'DIGITAL_SPECIAL'::character varying, 'PAPER_NORMAL'::character varying, 'PAPER_SPECIAL'::character varying, 'ELECTRONIC_NORMAL'::character varying, 'ELECTRONIC_SPECIAL'::character varying]))),
    CONSTRAINT partner_invoice_profile_version_check CHECK ((version > 0)),
    CONSTRAINT partner_invoice_profiles_pkey PRIMARY KEY (id),
    CONSTRAINT partner_invoice_profiles_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT partner_invoice_profiles_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE partner_profiles (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    name_en character varying,
    address_en character varying,
    country_code character varying DEFAULT 'CN'::character varying NOT NULL,
    province_code character varying,
    city_code character varying,
    district_code character varying,
    address_detail character varying,
    nature character varying,
    development_method character varying,
    customer_types jsonb,
    business_types jsonb,
    remark character varying,
    partner_id uuid NOT NULL,
    CONSTRAINT partner_profiles_pkey PRIMARY KEY (id),
    CONSTRAINT partner_profiles_partners_profile FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE partner_roles (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    role_type character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    blacklisted boolean DEFAULT false NOT NULL,
    blacklist_reason character varying,
    blacklisted_at timestamp with time zone,
    blacklisted_by uuid,
    partner_id uuid NOT NULL,
    CONSTRAINT partner_roles_role_type_check CHECK (((role_type)::text = ANY (ARRAY['customer'::character varying, 'supplier'::character varying, 'foreign_agent'::character varying]))),
    CONSTRAINT partner_roles_pkey PRIMARY KEY (id),
    CONSTRAINT partner_roles_partners_roles FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE passkey_credentials (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    rp_id character varying NOT NULL,
    credential_id character varying NOT NULL,
    credential_json jsonb NOT NULL,
    name character varying NOT NULL,
    last_used_at timestamp with time zone,
    user_id uuid NOT NULL,
    CONSTRAINT passkey_credentials_pkey PRIMARY KEY (id),
    CONSTRAINT passkey_credentials_users_passkey_credentials FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE role_permissions (
    role_id uuid NOT NULL,
    permission_id uuid NOT NULL,
    CONSTRAINT role_permissions_pkey PRIMARY KEY (role_id, permission_id),
    CONSTRAINT role_permissions_permission_id FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE,
    CONSTRAINT role_permissions_role_id FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE sea_shared_containers (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    container_no character varying(64) NOT NULL,
    container_spec_id uuid NOT NULL,
    seal_no character varying(64),
    package_count integer NOT NULL,
    gross_weight_kg numeric(18,3) NOT NULL,
    volume_cbm numeric(18,6) NOT NULL,
    status character varying(32) DEFAULT 'DRAFT'::character varying NOT NULL,
    confirmed_at timestamp with time zone,
    note character varying(500),
    version bigint DEFAULT 1 NOT NULL,
    organization_id uuid NOT NULL,
    transport_execution_id uuid NOT NULL,
    confirmed_by uuid,
    CONSTRAINT sea_shared_containers_status_check CHECK (((status)::text = ANY (ARRAY['DRAFT'::character varying, 'CONFIRMED'::character varying]))),
    CONSTRAINT sea_shared_containers_pkey PRIMARY KEY (id),
    CONSTRAINT sea_shared_containers_organizations_sea_shared_containers FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_shared_containers_sea_transport_executions_shared_container FOREIGN KEY (transport_execution_id) REFERENCES sea_transport_executions(id),
    CONSTRAINT sea_shared_containers_users_confirmed_sea_shared_containers FOREIGN KEY (confirmed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE sessions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    token_hash character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    ip_address character varying,
    user_agent character varying,
    organization_id uuid NOT NULL,
    user_id uuid NOT NULL,
    CONSTRAINT sessions_pkey PRIMARY KEY (id),
    CONSTRAINT sessions_organizations_sessions FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sessions_users_sessions FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE air_house_waybills (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    house_no character varying NOT NULL,
    status character varying DEFAULT 'DRAFT'::character varying NOT NULL,
    content jsonb NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    organization_id uuid NOT NULL,
    master_waybill_id uuid NOT NULL,
    order_id uuid NOT NULL,
    content_hash character varying(64) DEFAULT '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'::character varying NOT NULL,
    CONSTRAINT air_house_waybills_pkey PRIMARY KEY (id),
    CONSTRAINT air_house_waybills_air_master_waybills_master_waybill FOREIGN KEY (master_waybill_id) REFERENCES air_master_waybills(id),
    CONSTRAINT air_house_waybills_orders_order FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT air_house_waybills_organizations_organization FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE air_master_waybill_order_links (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    status character varying DEFAULT 'ACTIVE'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    ended_reason character varying DEFAULT ''::character varying NOT NULL,
    organization_id uuid NOT NULL,
    master_waybill_id uuid NOT NULL,
    order_id uuid NOT NULL,
    document_mode character varying NOT NULL,
    CONSTRAINT air_links_document_mode_check CHECK (((document_mode)::text = ANY (ARRAY['DIRECT'::character varying, 'HOUSE'::character varying]))),
    CONSTRAINT air_master_waybill_order_links_pkey PRIMARY KEY (id),
    CONSTRAINT air_master_waybill_order_links_b068456a2acbc8038e2abe8b0b0debc1 FOREIGN KEY (master_waybill_id) REFERENCES air_master_waybills(id),
    CONSTRAINT air_master_waybill_order_links_orders_order FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT air_master_waybill_order_links_organizations_organization FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE enterprise_resource_address_types (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    address_type character varying NOT NULL,
    resource_id uuid NOT NULL,
    CONSTRAINT enterprise_resource_address_types_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_address_types_enterprise_resources_address_ FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id)
);

CREATE TABLE enterprise_resource_addresses (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    contact_name character varying,
    contact_phone character varying,
    country_code character varying NOT NULL,
    province_code character varying,
    city_code character varying,
    district_code character varying,
    address_detail character varying NOT NULL,
    remark character varying,
    resource_id uuid NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT enterprise_resource_addresses_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_addresses_enterprise_resources_address FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id)
);

CREATE TABLE enterprise_resource_assignees (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    resource_id uuid NOT NULL,
    user_id uuid NOT NULL,
    CONSTRAINT enterprise_resource_assignees_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_assignees_enterprise_resources_assignees FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id),
    CONSTRAINT enterprise_resource_assignees_users_enterprise_resource_assignm FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE enterprise_resource_images (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    file_name character varying NOT NULL,
    mime_type character varying NOT NULL,
    file_size bigint NOT NULL,
    object_key character varying NOT NULL,
    checksum character varying NOT NULL,
    width bigint,
    height bigint,
    resource_id uuid NOT NULL,
    uploaded_by uuid NOT NULL,
    CONSTRAINT enterprise_resource_images_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_images_enterprise_resources_image FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id),
    CONSTRAINT enterprise_resource_images_users_uploaded_enterprise_resource_i FOREIGN KEY (uploaded_by) REFERENCES users(id)
);

CREATE TABLE enterprise_resource_parties (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    resource_type character varying NOT NULL,
    company_name character varying NOT NULL,
    business_code character varying,
    normalized_business_code character varying,
    address character varying,
    country_code character varying DEFAULT 'CN'::character varying NOT NULL,
    contact_name character varying,
    contact_phone character varying,
    email character varying,
    tax_identifier character varying,
    aeo_code character varying,
    custom_display boolean DEFAULT false NOT NULL,
    display_content character varying,
    remark character varying,
    resource_id uuid NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT enterprise_resource_parties_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_parties_enterprise_resources_party FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id)
);

CREATE TABLE enterprise_resource_partners (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    resource_type character varying NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    resource_id uuid NOT NULL,
    partner_id uuid NOT NULL,
    CONSTRAINT enterprise_resource_partners_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_partners_enterprise_resources_partner_links FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id),
    CONSTRAINT enterprise_resource_partners_partners_enterprise_resource_links FOREIGN KEY (partner_id) REFERENCES partners(id)
);

CREATE TABLE enterprise_resource_remarks (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    remark_type character varying NOT NULL,
    content character varying NOT NULL,
    resource_id uuid NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT enterprise_resource_remarks_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_remarks_enterprise_resources_remark FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id)
);

CREATE TABLE enterprise_resource_shipping_texts (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    content character varying,
    code character varying,
    remark character varying,
    resource_id uuid NOT NULL,
    CONSTRAINT enterprise_resource_shipping_texts_pkey PRIMARY KEY (id),
    CONSTRAINT enterprise_resource_shipping_texts_enterprise_resources_shippin FOREIGN KEY (resource_id) REFERENCES enterprise_resources(id)
);

CREATE TABLE finance_bills (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    bill_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    direction character varying NOT NULL,
    settlement_party_id uuid NOT NULL,
    settlement_party_name character varying(200) NOT NULL,
    currency character varying(3) NOT NULL,
    base_currency character varying(3) NOT NULL,
    total_amount numeric(28,8) NOT NULL,
    net_amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    base_currency_amount numeric(28,8) NOT NULL,
    fee_count bigint NOT NULL,
    bill_date character varying(10) NOT NULL,
    due_date character varying(10),
    note character varying(500),
    version bigint DEFAULT 1 NOT NULL,
    created_by uuid NOT NULL,
    batch_id uuid,
    statement_title character varying(200),
    payment_terms_days bigint,
    exchange_rate numeric(18,8) NOT NULL,
    exchange_rate_source character varying NOT NULL,
    exchange_rate_date character varying(10),
    exchange_rate_setting_id uuid,
    settlement_account_id uuid NOT NULL,
    settlement_account_name character varying NOT NULL,
    settlement_account_holder character varying NOT NULL,
    settlement_bank_name character varying NOT NULL,
    settlement_bank_account character varying NOT NULL,
    settlement_account_currency character varying NOT NULL,
    settlement_swift_code character varying,
    estimated_invoice_currency character varying(3),
    estimated_invoice_rate numeric(18,8),
    estimated_invoice_amount numeric(28,8),
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT finance_bill_payment_terms_check CHECK (((payment_terms_days IS NULL) OR ((payment_terms_days >= 0) AND (payment_terms_days <= 3650)))),
    CONSTRAINT finance_bills_amount_composition CHECK ((total_amount = (net_amount + tax_amount))),
    CONSTRAINT finance_bills_amount_positive CHECK (((total_amount > (0)::numeric) AND (base_currency_amount > (0)::numeric))),
    CONSTRAINT finance_bills_direction_check CHECK (((direction)::text = ANY (ARRAY['RECEIVABLE'::character varying, 'PAYABLE'::character varying]))),
    CONSTRAINT finance_bills_due_date_order CHECK (((due_date IS NULL) OR ((due_date)::text >= (bill_date)::text))),
    CONSTRAINT finance_bills_estimated_invoice_snapshot_check CHECK ((((estimated_invoice_currency IS NULL) AND (estimated_invoice_rate IS NULL) AND (estimated_invoice_amount IS NULL)) OR ((estimated_invoice_currency IS NOT NULL) AND (estimated_invoice_rate IS NOT NULL) AND (estimated_invoice_amount IS NOT NULL) AND (estimated_invoice_rate > (0)::numeric) AND (estimated_invoice_amount >= (0)::numeric)))),
    CONSTRAINT finance_bills_exchange_rate_positive CHECK ((exchange_rate > (0)::numeric)),
    CONSTRAINT finance_bills_exchange_rate_source_check CHECK (((exchange_rate_source)::text = ANY (ARRAY['SYSTEM'::character varying, 'MANUAL'::character varying, 'DERIVED'::character varying, 'WEEKLY'::character varying, 'INHERITED_LAST_WEEK'::character varying, 'BOC_SYNC'::character varying]))),
    CONSTRAINT finance_bills_fee_count_positive CHECK ((fee_count > 0)),
    CONSTRAINT finance_bills_tax_nonnegative CHECK (((net_amount >= (0)::numeric) AND (tax_amount >= (0)::numeric))),
    CONSTRAINT finance_bills_version_positive CHECK ((version > 0)),
    CONSTRAINT finance_bills_pkey PRIMARY KEY (id),
    CONSTRAINT finance_bills_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES finance_bill_batches(id),
    CONSTRAINT finance_bills_exchange_rate_setting_fk FOREIGN KEY (exchange_rate_setting_id) REFERENCES exchange_rate_settings(id),
    CONSTRAINT finance_bills_organizations_finance_bills FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_bills_partners_finance_bills FOREIGN KEY (settlement_party_id) REFERENCES partners(id),
    CONSTRAINT finance_bills_users_created_finance_bills FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE finance_commission_application_lines (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    application_id uuid NOT NULL,
    line_type character varying NOT NULL,
    order_id uuid,
    order_no character varying DEFAULT ''::character varying NOT NULL,
    personnel_role character varying DEFAULT ''::character varying NOT NULL,
    manual_adjustment_id uuid,
    base_currency character varying(3) NOT NULL,
    rules_snapshot character varying DEFAULT '[]'::character varying NOT NULL,
    manual_reason character varying DEFAULT ''::character varying NOT NULL,
    commission_amount numeric(28,8) DEFAULT 0 NOT NULL,
    cny_commission_amount numeric(28,8) DEFAULT 0 CONSTRAINT finance_commission_application_l_cny_commission_amount_not_null NOT NULL,
    cny_exchange_rate numeric(28,8) DEFAULT 0 NOT NULL,
    cumulative_amount numeric(28,8) DEFAULT 0 NOT NULL,
    previously_applied_amount numeric(28,8) DEFAULT 0 CONSTRAINT finance_commission_applicati_previously_applied_amount_not_null NOT NULL,
    receivable_snapshot numeric(28,8) DEFAULT 0 CONSTRAINT finance_commission_application_lin_receivable_snapshot_not_null NOT NULL,
    payable_snapshot numeric(28,8) DEFAULT 0 NOT NULL,
    realized_revenue_snapshot numeric(28,8) DEFAULT 0 CONSTRAINT finance_commission_applicati_realized_revenue_snapshot_not_null NOT NULL,
    CONSTRAINT commission_application_line_kind CHECK (((((line_type)::text = 'ORDER'::text) AND (order_id IS NOT NULL) AND (manual_adjustment_id IS NULL)) OR (((line_type)::text = 'MANUAL'::text) AND (order_id IS NULL) AND (manual_adjustment_id IS NOT NULL)))),
    CONSTRAINT finance_commission_application_lines_line_type_check CHECK (((line_type)::text = ANY (ARRAY['ORDER'::character varying, 'MANUAL'::character varying]))),
    CONSTRAINT finance_commission_application_lines_pkey PRIMARY KEY (id),
    CONSTRAINT finance_commission_application_lines_application_id_fkey FOREIGN KEY (application_id) REFERENCES finance_commission_applications(id),
    CONSTRAINT finance_commission_application_lines_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES users(id),
    CONSTRAINT finance_commission_application_lines_manual_adjustment_id_fkey FOREIGN KEY (manual_adjustment_id) REFERENCES finance_commission_manual_adjustments(id),
    CONSTRAINT finance_commission_application_lines_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT finance_commission_application_lines_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE finance_invoices (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    record_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    direction character varying NOT NULL,
    status character varying DEFAULT 'ISSUED'::character varying NOT NULL,
    invoice_type character varying NOT NULL,
    settlement_party_id uuid NOT NULL,
    settlement_party_name character varying(200) NOT NULL,
    currency character varying(3) NOT NULL,
    total_amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    bill_count bigint NOT NULL,
    tax_invoice_no character varying(100),
    invoice_date character varying(10),
    note character varying(500),
    version bigint DEFAULT 1 NOT NULL,
    issued_at timestamp with time zone,
    issued_by uuid,
    cancelled_at timestamp with time zone,
    cancelled_by uuid,
    cancellation_reason character varying(500),
    red_invoice_no character varying(100),
    red_invoice_date character varying(10),
    red_flushed_at timestamp with time zone,
    red_flushed_by uuid,
    red_flush_reason character varying(500),
    invoice_profile_id uuid,
    invoice_title character varying(200),
    taxpayer_identification_no character varying(64),
    registered_address character varying(500),
    registered_phone character varying(50),
    bank_name character varying(200),
    bank_account character varying(100),
    net_amount numeric(28,8) NOT NULL,
    base_currency character varying(3) NOT NULL,
    exchange_rate numeric(18,8),
    exchange_rate_source character varying,
    exchange_rate_date character varying(10),
    exchange_rate_setting_id uuid,
    base_currency_amount numeric(28,8),
    revision_number bigint DEFAULT 1 NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT finance_invoice_red_flush_consistency CHECK (((((status)::text = 'RED_FLUSHED'::text) AND (red_invoice_no IS NOT NULL) AND (red_invoice_date IS NOT NULL) AND (red_flushed_at IS NOT NULL) AND (red_flushed_by IS NOT NULL) AND (red_flush_reason IS NOT NULL)) OR (((status)::text <> 'RED_FLUSHED'::text) AND (red_invoice_no IS NULL) AND (red_invoice_date IS NULL) AND (red_flushed_at IS NULL) AND (red_flushed_by IS NULL) AND (red_flush_reason IS NULL)))),
    CONSTRAINT finance_invoices_amount_positive CHECK (((total_amount > (0)::numeric) AND (tax_amount >= (0)::numeric))),
    CONSTRAINT finance_invoices_bill_count_positive CHECK ((bill_count > 0)),
    CONSTRAINT finance_invoices_cancel_consistency CHECK (((((status)::text = 'CANCELLED'::text) AND (cancelled_at IS NOT NULL) AND (cancelled_by IS NOT NULL) AND (cancellation_reason IS NOT NULL)) OR (((status)::text <> 'CANCELLED'::text) AND (cancelled_at IS NULL) AND (cancelled_by IS NULL) AND (cancellation_reason IS NULL)))),
    CONSTRAINT finance_invoices_direction_check CHECK (((direction)::text = ANY (ARRAY['RECEIVABLE'::character varying, 'PAYABLE'::character varying]))),
    CONSTRAINT finance_invoices_exchange_rate_positive CHECK (((exchange_rate IS NULL) OR (exchange_rate > (0)::numeric) OR ((exchange_rate = (0)::numeric) AND ((exchange_rate_source)::text = 'DERIVED'::text) AND (base_currency_amount = (0)::numeric)))),
    CONSTRAINT finance_invoices_exchange_rate_source_check CHECK (((exchange_rate_source IS NULL) OR ((exchange_rate_source)::text = ANY (ARRAY['SYSTEM'::character varying, 'MANUAL'::character varying, 'DERIVED'::character varying, 'WEEKLY'::character varying, 'INHERITED_LAST_WEEK'::character varying, 'BOC_SYNC'::character varying])))),
    CONSTRAINT finance_invoices_exchange_snapshot_consistency CHECK (((((status)::text = 'CANCELLED'::text) AND (exchange_rate IS NULL) AND (exchange_rate_source IS NULL) AND (exchange_rate_date IS NULL) AND (base_currency_amount IS NULL)) OR ((exchange_rate IS NOT NULL) AND (exchange_rate_source IS NOT NULL) AND (base_currency_amount IS NOT NULL)))),
    CONSTRAINT finance_invoices_issue_consistency CHECK ((((tax_invoice_no IS NULL) AND (invoice_date IS NULL) AND (issued_at IS NULL) AND (issued_by IS NULL)) OR ((tax_invoice_no IS NOT NULL) AND (invoice_date IS NOT NULL) AND (issued_at IS NOT NULL) AND (issued_by IS NOT NULL)))),
    CONSTRAINT finance_invoices_status_check CHECK (((status)::text = ANY (ARRAY['ISSUED'::character varying, 'CANCELLED'::character varying, 'RED_FLUSHED'::character varying]))),
    CONSTRAINT finance_invoices_type_check CHECK (((invoice_type)::text = ANY (ARRAY['DIGITAL_NORMAL'::character varying, 'DIGITAL_SPECIAL'::character varying, 'PAPER_NORMAL'::character varying, 'PAPER_SPECIAL'::character varying, 'ELECTRONIC_NORMAL'::character varying, 'ELECTRONIC_SPECIAL'::character varying]))),
    CONSTRAINT finance_invoices_version_positive CHECK ((version > 0)),
    CONSTRAINT finance_invoices_pkey PRIMARY KEY (id),
    CONSTRAINT finance_invoices_exchange_rate_setting_fk FOREIGN KEY (exchange_rate_setting_id) REFERENCES exchange_rate_settings(id),
    CONSTRAINT finance_invoices_invoice_profile_id_fkey FOREIGN KEY (invoice_profile_id) REFERENCES partner_invoice_profiles(id),
    CONSTRAINT finance_invoices_organizations_finance_invoices FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_invoices_partners_finance_invoices FOREIGN KEY (settlement_party_id) REFERENCES partners(id),
    CONSTRAINT finance_invoices_red_flushed_by_fkey FOREIGN KEY (red_flushed_by) REFERENCES users(id),
    CONSTRAINT finance_invoices_users_cancelled_finance_invoices FOREIGN KEY (cancelled_by) REFERENCES users(id),
    CONSTRAINT finance_invoices_users_issued_finance_invoices FOREIGN KEY (issued_by) REFERENCES users(id)
);

CREATE TABLE finance_nettings (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    netting_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    request_hash character varying(64) NOT NULL,
    batch_id uuid,
    settlement_party_id uuid NOT NULL,
    settlement_party_name character varying(200) NOT NULL,
    currency character varying(3) NOT NULL,
    amount numeric(28,8) NOT NULL,
    base_currency character varying(3) NOT NULL,
    base_currency_amount numeric(28,8) NOT NULL,
    note character varying(500),
    version bigint DEFAULT 1 NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    payable_base_amount numeric(28,8) NOT NULL,
    exchange_gain_loss numeric(28,8) NOT NULL,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT financenetting_amount_positive CHECK ((amount > (0)::numeric)),
    CONSTRAINT financenetting_base_amount_non_negative CHECK ((base_currency_amount >= (0)::numeric)),
    CONSTRAINT financenetting_payable_base_amount_non_negative CHECK ((payable_base_amount >= (0)::numeric)),
    CONSTRAINT finance_nettings_pkey PRIMARY KEY (id),
    CONSTRAINT finance_nettings_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES finance_bill_batches(id) ON DELETE SET NULL,
    CONSTRAINT finance_nettings_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT finance_nettings_settlement_party_id_fkey FOREIGN KEY (settlement_party_id) REFERENCES partners(id)
);

CREATE TABLE order_abnormal_cases (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    abnormal_case_id uuid NOT NULL,
    status character varying DEFAULT 'ACTIVE'::character varying NOT NULL,
    marked_at timestamp with time zone NOT NULL,
    marked_by uuid NOT NULL,
    resolved_at timestamp with time zone,
    resolved_by uuid,
    order_id uuid NOT NULL,
    CONSTRAINT order_abnormal_cases_status_check CHECK (((status)::text = ANY (ARRAY['ACTIVE'::character varying, 'RESOLVED'::character varying]))),
    CONSTRAINT order_abnormal_cases_pkey PRIMARY KEY (id),
    CONSTRAINT order_abnormal_cases_orders_abnormal_cases FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_attachments (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    doc_type character varying NOT NULL,
    idempotency_key character varying NOT NULL,
    order_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    created_by uuid,
    CONSTRAINT order_attachments_pkey PRIMARY KEY (id),
    CONSTRAINT order_attachments_order_attachment_assets_attachments FOREIGN KEY (asset_id) REFERENCES order_attachment_assets(id),
    CONSTRAINT order_attachments_orders_attachments FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_attachments_users_created_order_attachments FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE order_cargo_categories (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    master_data_item_id uuid NOT NULL,
    order_id uuid NOT NULL,
    CONSTRAINT order_cargo_categories_pkey PRIMARY KEY (id),
    CONSTRAINT order_cargo_categories_orders_cargo_categories FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_cargo_items (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    cargo_name character varying(200) NOT NULL,
    package_count bigint NOT NULL,
    gross_weight_kg numeric(18,3) NOT NULL,
    volume_cbm numeric(18,6) NOT NULL,
    net_weight_kg numeric(18,3),
    note character varying(500),
    order_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT order_cargo_items_gross_weight_kg_check CHECK ((gross_weight_kg > (0)::numeric)),
    CONSTRAINT order_cargo_items_net_weight_kg_check CHECK (((net_weight_kg IS NULL) OR (net_weight_kg > (0)::numeric))),
    CONSTRAINT order_cargo_items_package_count_check CHECK ((package_count > 0)),
    CONSTRAINT order_cargo_items_volume_cbm_check CHECK ((volume_cbm > (0)::numeric)),
    CONSTRAINT order_cargo_items_pkey PRIMARY KEY (id),
    CONSTRAINT order_cargo_items_orders_cargo_items FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_cargo_items_organizations_order_cargo_items FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE order_commission_attributions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    order_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    source_assignment_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    employee_name character varying(100) NOT NULL,
    personnel_role character varying NOT NULL,
    attributed_at timestamp with time zone NOT NULL,
    CONSTRAINT order_commission_attribution_role_check CHECK (((personnel_role)::text = ANY (ARRAY['SALES'::character varying, 'OPERATOR'::character varying, 'CUSTOMER_SERVICE'::character varying]))),
    CONSTRAINT order_commission_attributions_pkey PRIMARY KEY (id),
    CONSTRAINT order_commission_attributions_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES partners(id),
    CONSTRAINT order_commission_attributions_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES users(id),
    CONSTRAINT order_commission_attributions_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_commission_attributions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE order_container_requests (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    order_id uuid NOT NULL,
    container_spec_id uuid NOT NULL,
    quantity bigint NOT NULL,
    CONSTRAINT order_container_requests_pkey PRIMARY KEY (id),
    CONSTRAINT order_container_requests_orders_container_requests FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_containers (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    container_no character varying(64) NOT NULL,
    container_spec_id uuid NOT NULL,
    seal_no character varying(64),
    gross_weight_kg numeric(18,3) NOT NULL,
    volume_cbm numeric(18,6) NOT NULL,
    note character varying(500),
    order_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    package_count integer NOT NULL,
    CONSTRAINT order_containers_gross_weight_kg_check CHECK ((gross_weight_kg > (0)::numeric)),
    CONSTRAINT order_containers_package_count_check CHECK ((package_count > 0)),
    CONSTRAINT order_containers_volume_cbm_check CHECK ((volume_cbm > (0)::numeric)),
    CONSTRAINT order_containers_pkey PRIMARY KEY (id),
    CONSTRAINT order_containers_orders_containers FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_containers_organizations_order_containers FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE order_fee_review_events (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    action character varying NOT NULL,
    submission_id uuid,
    actor_id uuid NOT NULL,
    actor_name character varying DEFAULT ''::character varying NOT NULL,
    authorization_snapshot jsonb NOT NULL,
    comment character varying DEFAULT ''::character varying NOT NULL,
    content_version bigint NOT NULL,
    content_fingerprint character varying NOT NULL,
    snapshot jsonb NOT NULL,
    supplement_request_id uuid,
    idempotency_key character varying NOT NULL,
    request_fingerprint character varying NOT NULL,
    order_id uuid NOT NULL,
    correction_request_id uuid,
    CONSTRAINT order_fee_review_events_action_check CHECK (((action)::text = ANY (ARRAY['SUBMIT'::character varying, 'WITHDRAW'::character varying, 'APPROVE'::character varying, 'REJECT'::character varying, 'REVOKE'::character varying, 'SUPPLEMENT_APPROVE'::character varying, 'CORRECTION_APPROVE'::character varying]))),
    CONSTRAINT order_fee_review_events_pkey PRIMARY KEY (id),
    CONSTRAINT order_fee_review_events_orders_fee_review_events FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_fee_supplement_requests (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    order_id uuid NOT NULL,
    lock_basis character varying(9) NOT NULL,
    business_lock_generation bigint,
    financial_lock_evidence_version character varying(64),
    financial_lock_evidence_hash character varying(64),
    financial_lock_net_amount_snapshot numeric(28,8),
    idempotency_key character varying(128) NOT NULL,
    request_fingerprint character varying(128) NOT NULL,
    direction character varying(10) NOT NULL,
    fee_setting_id uuid,
    fee_code character varying(30) NOT NULL,
    fee_name character varying(80) NOT NULL,
    fee_name_en character varying(128),
    settlement_party_id uuid NOT NULL,
    billing_unit_id uuid,
    billing_unit character varying(32) NOT NULL,
    tax_rate numeric(5,2),
    taxable_service_name character varying(128),
    quantity numeric(18,4) NOT NULL,
    unit_price numeric(18,4) NOT NULL,
    total_amount numeric(28,8) NOT NULL,
    tax_inclusive boolean DEFAULT true NOT NULL,
    net_amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    currency character varying(3) NOT NULL,
    exchange_rate numeric(18,8) NOT NULL,
    exchange_rate_source character varying(19) NOT NULL,
    exchange_rate_date character varying(10) NOT NULL,
    exchange_rate_setting_id uuid,
    base_currency character varying(3) NOT NULL,
    base_currency_amount numeric(28,8) NOT NULL,
    note character varying(500),
    reason character varying(500) NOT NULL,
    requested_by uuid NOT NULL,
    requested_at timestamp with time zone NOT NULL,
    status character varying(9) DEFAULT 'PENDING'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    decision_reason character varying,
    approved_fee_review_event_id uuid,
    approved_fee_content_version bigint,
    CONSTRAINT order_fee_supplement_requests_lock_basis_check CHECK (((((lock_basis)::text = 'APPROVAL'::text) AND (approved_fee_review_event_id IS NOT NULL) AND (approved_fee_content_version > 0)) OR (((lock_basis)::text = 'BUSINESS'::text) AND (business_lock_generation IS NOT NULL) AND (business_lock_generation > 0) AND (financial_lock_evidence_version IS NULL) AND (financial_lock_evidence_hash IS NULL) AND (financial_lock_net_amount_snapshot IS NULL)) OR (((lock_basis)::text = 'FINANCIAL'::text) AND (business_lock_generation IS NULL) AND (financial_lock_evidence_version IS NOT NULL) AND (financial_lock_evidence_hash IS NOT NULL) AND (financial_lock_net_amount_snapshot IS NOT NULL) AND (financial_lock_net_amount_snapshot > (0)::numeric)) OR (((lock_basis)::text = 'BOTH'::text) AND (business_lock_generation IS NOT NULL) AND (business_lock_generation > 0) AND (financial_lock_evidence_version IS NOT NULL) AND (financial_lock_evidence_hash IS NOT NULL) AND (financial_lock_net_amount_snapshot IS NOT NULL) AND (financial_lock_net_amount_snapshot > (0)::numeric)))),
    CONSTRAINT order_fee_supplement_requests_status_check CHECK (((status)::text = ANY (ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'WITHDRAWN'::character varying]))),
    CONSTRAINT order_fee_supplement_requests_pkey PRIMARY KEY (id),
    CONSTRAINT order_fee_supplement_requests_orders_fee_supplement_requests FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_fee_supplement_requests_organizations_order_fee_supplemen FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT order_fee_supplement_requests_users_decided_order_fee_supplemen FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT order_fee_supplement_requests_users_requested_order_fee_supplem FOREIGN KEY (requested_by) REFERENCES users(id)
);

CREATE TABLE order_import_handling_events (
    id uuid NOT NULL,
    actor_id uuid NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    reason character varying(500) DEFAULT ''::character varying NOT NULL,
    before jsonb NOT NULL,
    after jsonb NOT NULL,
    order_id uuid NOT NULL,
    CONSTRAINT order_import_handling_events_pkey PRIMARY KEY (id),
    CONSTRAINT order_import_handling_events_orders_order FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_import_handling_events_users_actor FOREIGN KEY (actor_id) REFERENCES users(id)
);

CREATE TABLE order_import_handlings (
    id uuid NOT NULL,
    state jsonb NOT NULL,
    order_id uuid NOT NULL,
    CONSTRAINT order_import_handlings_pkey PRIMARY KEY (id),
    CONSTRAINT order_import_handlings_orders_order FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_lifecycle_events (
    id uuid NOT NULL,
    order_id uuid NOT NULL,
    dimension character varying(16) NOT NULL,
    from_status character varying(64),
    to_status character varying(64) NOT NULL,
    action character varying(64) NOT NULL,
    reason character varying(500),
    operator_id uuid,
    changed_at timestamp with time zone NOT NULL,
    reference_type character varying(64),
    reference_id uuid,
    CONSTRAINT order_lifecycle_events_dimension_check CHECK (((dimension)::text = ANY (ARRAY['FLOW'::character varying, 'TERMINATION'::character varying, 'CLOSURE'::character varying, 'ORIGIN'::character varying]))),
    CONSTRAINT order_lifecycle_events_pkey PRIMARY KEY (id),
    CONSTRAINT order_lifecycle_events_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_personnels (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    role character varying NOT NULL,
    assigned_at timestamp with time zone NOT NULL,
    order_id uuid NOT NULL,
    user_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    CONSTRAINT order_personnels_pkey PRIMARY KEY (id),
    CONSTRAINT order_personnels_orders_personnel FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_personnels_organizations_order_personnel FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT order_personnels_users_order_personnel FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE order_shipping_documents (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    house_no character varying(64) NOT NULL,
    release_type character varying(64),
    status character varying DEFAULT 'DRAFT'::character varying NOT NULL,
    note character varying(500),
    order_id uuid NOT NULL,
    CONSTRAINT order_shipping_documents_status_check CHECK (((status)::text = ANY (ARRAY['DRAFT'::character varying, 'CONFIRMED'::character varying, 'RELEASED'::character varying]))),
    CONSTRAINT order_shipping_documents_pkey PRIMARY KEY (id),
    CONSTRAINT order_shipping_documents_orders_shipping_documents FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE partner_settlement_rules (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    partner_role_id uuid NOT NULL,
    credit_limit_minor bigint,
    credit_currency character varying,
    payment_terms_days bigint,
    CONSTRAINT partner_settlement_rules_pkey PRIMARY KEY (id),
    CONSTRAINT partner_settlement_rules_partner_roles_settlement_rules FOREIGN KEY (partner_role_id) REFERENCES partner_roles(id)
);

CREATE TABLE role_assignments (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    membership_id uuid NOT NULL,
    role_id uuid NOT NULL,
    CONSTRAINT role_assignments_pkey PRIMARY KEY (id),
    CONSTRAINT role_assignments_memberships_role_assignments FOREIGN KEY (membership_id) REFERENCES memberships(id),
    CONSTRAINT role_assignments_roles_assignments FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE sea_house_bills (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    order_id uuid NOT NULL,
    master_bill_id uuid NOT NULL,
    house_no character varying(128) NOT NULL,
    normalized_house_no character varying(128) NOT NULL,
    issuer_source character varying(64) NOT NULL,
    issuer_organization_id uuid,
    issuer_partner_id uuid,
    status character varying(64) DEFAULT 'DRAFT'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    note character varying(500),
    shipper_text text,
    consignee_text text,
    notify_party_text text,
    second_notify_party_text text,
    marks_text text,
    goods_description_text text,
    package_count integer,
    package_unit character varying(64),
    gross_weight_kg double precision,
    volume_cbm double precision,
    freight_terms character varying(64),
    transport_terms character varying(64),
    bill_form character varying(64),
    release_type character varying(64),
    clauses text,
    current_version_id uuid,
    foreign_agent_text text,
    print_details jsonb,
    CONSTRAINT sea_house_bills_gross_weight_kg_check CHECK (((gross_weight_kg IS NULL) OR (gross_weight_kg >= (0)::double precision))),
    CONSTRAINT sea_house_bills_issuer_check CHECK (((((issuer_source)::text = 'SELF_ORGANIZATION'::text) AND (issuer_organization_id IS NOT NULL) AND (issuer_partner_id IS NULL)) OR (((issuer_source)::text = ANY (ARRAY['CUSTOMER_PARTNER'::character varying, 'OTHER_PARTNER'::character varying])) AND (issuer_organization_id IS NULL) AND (issuer_partner_id IS NOT NULL)))),
    CONSTRAINT sea_house_bills_issuer_source_check CHECK (((issuer_source)::text = ANY (ARRAY['SELF_ORGANIZATION'::character varying, 'CUSTOMER_PARTNER'::character varying, 'OTHER_PARTNER'::character varying]))),
    CONSTRAINT sea_house_bills_package_count_check CHECK (((package_count IS NULL) OR (package_count >= 0))),
    CONSTRAINT sea_house_bills_status_check CHECK (((status)::text = ANY (ARRAY['DRAFT'::character varying, 'CONFIRMED'::character varying, 'RELEASED'::character varying, 'VOIDED'::character varying]))),
    CONSTRAINT sea_house_bills_volume_cbm_check CHECK (((volume_cbm IS NULL) OR (volume_cbm >= (0)::double precision))),
    CONSTRAINT sea_house_bills_pkey PRIMARY KEY (id),
    CONSTRAINT sea_house_bills_orders_sea_house_bills FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT sea_house_bills_organizations_issued_sea_house_bills FOREIGN KEY (issuer_organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_house_bills_organizations_sea_house_bills FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_house_bills_partners_issued_sea_house_bills FOREIGN KEY (issuer_partner_id) REFERENCES partners(id),
    CONSTRAINT sea_house_bills_sea_master_bills_house_bills FOREIGN KEY (master_bill_id) REFERENCES sea_master_bills(id)
);

CREATE TABLE sea_master_bill_order_links (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    master_bill_id uuid NOT NULL,
    order_id uuid NOT NULL,
    status character varying DEFAULT 'ACTIVE'::character varying NOT NULL,
    started_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ended_at timestamp with time zone,
    ended_reason character varying(255),
    version bigint DEFAULT 1 NOT NULL,
    document_structure character varying NOT NULL,
    transport_execution_id uuid NOT NULL,
    CONSTRAINT sea_master_bill_order_links_document_structure_check CHECK (((document_structure)::text = ANY (ARRAY['DIRECT'::character varying, 'HOUSE'::character varying]))),
    CONSTRAINT sea_master_bill_order_links_status_check CHECK (((status)::text = ANY (ARRAY['ACTIVE'::character varying, 'ENDED'::character varying]))),
    CONSTRAINT sea_master_bill_order_links_pkey PRIMARY KEY (id),
    CONSTRAINT sea_master_bill_order_links_orders_sea_master_bill_links FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT sea_master_bill_order_links_organizations_sea_master_bill_order FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_master_bill_order_links_sea_master_bills_order_links FOREIGN KEY (master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_master_bill_order_links_sea_transport_executions_order_link FOREIGN KEY (transport_execution_id) REFERENCES sea_transport_executions(id)
);

CREATE TABLE sea_order_split_events (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    source_order_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    request_fingerprint character varying(128) NOT NULL,
    note character varying(500),
    source_order_version bigint NOT NULL,
    source_link_id uuid NOT NULL,
    source_link_version bigint NOT NULL,
    source_allocation_version bigint NOT NULL,
    before_snapshot jsonb NOT NULL,
    conservation_snapshot jsonb NOT NULL,
    source_order_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    created_by uuid,
    CONSTRAINT sea_order_split_events_pkey PRIMARY KEY (id),
    CONSTRAINT sea_order_split_events_orders_sea_order_split_events FOREIGN KEY (source_order_id) REFERENCES orders(id),
    CONSTRAINT sea_order_split_events_organizations_sea_order_split_events FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_order_split_events_users_created_sea_order_split_events FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE air_house_waybill_versions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    organization_id uuid NOT NULL,
    order_id uuid NOT NULL,
    version bigint NOT NULL,
    house_no character varying NOT NULL,
    status character varying NOT NULL,
    content jsonb NOT NULL,
    actor_id uuid NOT NULL,
    reason character varying NOT NULL,
    house_waybill_id uuid NOT NULL,
    content_hash character varying(64) NOT NULL,
    CONSTRAINT air_house_waybill_versions_pkey PRIMARY KEY (id),
    CONSTRAINT air_house_waybill_versions_air_house_waybills_house_waybill FOREIGN KEY (house_waybill_id) REFERENCES air_house_waybills(id)
);

CREATE TABLE finance_invoice_bills (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    invoice_id uuid NOT NULL,
    bill_id uuid NOT NULL,
    bill_no character varying(64) NOT NULL,
    amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    active boolean DEFAULT true NOT NULL,
    source_fee_ids jsonb NOT NULL,
    CONSTRAINT finance_invoice_bills_amount_positive CHECK (((amount > (0)::numeric) AND (tax_amount >= (0)::numeric))),
    CONSTRAINT finance_invoice_bills_pkey PRIMARY KEY (id),
    CONSTRAINT finance_invoice_bills_finance_bills_invoice_links FOREIGN KEY (bill_id) REFERENCES finance_bills(id),
    CONSTRAINT finance_invoice_bills_finance_invoices_bill_links FOREIGN KEY (invoice_id) REFERENCES finance_invoices(id)
);

CREATE TABLE finance_invoice_exemptions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    marked_by uuid NOT NULL,
    reason character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    revoked_at timestamp with time zone,
    revoked_by uuid,
    revocation_reason character varying,
    bill_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    CONSTRAINT finance_invoice_exemption_reason_check CHECK ((length(TRIM(BOTH FROM reason)) > 0)),
    CONSTRAINT finance_invoice_exemption_revoke_check CHECK ((((revoked_at IS NULL) AND (revoked_by IS NULL) AND (revocation_reason IS NULL)) OR ((revoked_at IS NOT NULL) AND (revoked_by IS NOT NULL) AND (revocation_reason IS NOT NULL) AND (length(TRIM(BOTH FROM revocation_reason)) > 0)))),
    CONSTRAINT finance_invoice_exemptions_pkey PRIMARY KEY (id),
    CONSTRAINT finance_invoice_exemptions_finance_bills_invoice_exemptions FOREIGN KEY (bill_id) REFERENCES finance_bills(id),
    CONSTRAINT finance_invoice_exemptions_org_b1038250fae2ebe660b43531c5005ac9 FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE finance_invoice_lines (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    invoice_id uuid NOT NULL,
    line_no bigint NOT NULL,
    item_code character varying(30) NOT NULL,
    item_name character varying(80) NOT NULL,
    tax_rate numeric(7,4),
    net_amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    total_amount numeric(28,8) NOT NULL,
    currency character varying(3) NOT NULL,
    source_line_count bigint NOT NULL,
    revision_number bigint DEFAULT 1 NOT NULL,
    CONSTRAINT finance_invoice_line_values_check CHECK (((line_no > 0) AND (source_line_count > 0) AND ((tax_rate >= (0)::numeric) AND (tax_rate <= (100)::numeric)))),
    CONSTRAINT finance_invoice_lines_pkey PRIMARY KEY (id),
    CONSTRAINT finance_invoice_lines_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES finance_invoices(id)
);

CREATE TABLE finance_invoice_revisions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    actor_id uuid NOT NULL,
    command_id uuid NOT NULL,
    revision_number bigint NOT NULL,
    reason character varying NOT NULL,
    before_snapshot jsonb NOT NULL,
    after_snapshot jsonb NOT NULL,
    invoice_id uuid NOT NULL,
    CONSTRAINT finance_invoice_revisions_pkey PRIMARY KEY (id),
    CONSTRAINT finance_invoice_revisions_finance_invoices_revisions FOREIGN KEY (invoice_id) REFERENCES finance_invoices(id)
);

CREATE TABLE finance_netting_allocations (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    netting_id uuid NOT NULL,
    bill_id uuid NOT NULL,
    bill_no character varying(64) NOT NULL,
    direction character varying NOT NULL,
    amount numeric(28,8) NOT NULL,
    base_currency_amount numeric(28,8) NOT NULL,
    CONSTRAINT financenettingallocation_amount_positive CHECK ((amount > (0)::numeric)),
    CONSTRAINT financenettingallocation_direction_check CHECK (((direction)::text = ANY (ARRAY['RECEIVABLE'::character varying, 'PAYABLE'::character varying]))),
    CONSTRAINT finance_netting_allocations_pkey PRIMARY KEY (id),
    CONSTRAINT finance_netting_allocations_bill_id_fkey FOREIGN KEY (bill_id) REFERENCES finance_bills(id),
    CONSTRAINT finance_netting_allocations_netting_id_fkey FOREIGN KEY (netting_id) REFERENCES finance_nettings(id)
);

CREATE TABLE finance_verification_allocations (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    verification_id uuid NOT NULL,
    cashflow_id uuid NOT NULL,
    bill_id uuid NOT NULL,
    cashflow_no character varying(64) NOT NULL,
    bill_no character varying(64) NOT NULL,
    amount numeric(28,8) NOT NULL,
    bill_base_amount numeric(28,8) NOT NULL,
    cashflow_base_amount numeric(28,8) NOT NULL,
    exchange_gain_loss numeric(28,8) NOT NULL,
    CONSTRAINT verification_allocation_amount_positive CHECK ((amount > (0)::numeric)),
    CONSTRAINT finance_verification_allocations_pkey PRIMARY KEY (id),
    CONSTRAINT finance_verification_allocations_bill_id_fkey FOREIGN KEY (bill_id) REFERENCES finance_bills(id),
    CONSTRAINT finance_verification_allocations_cashflow_id_fkey FOREIGN KEY (cashflow_id) REFERENCES finance_cashflows(id),
    CONSTRAINT finance_verification_allocations_verification_id_fkey FOREIGN KEY (verification_id) REFERENCES finance_verifications(id)
);

CREATE TABLE order_fees (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    direction character varying NOT NULL,
    fee_code character varying(30) NOT NULL,
    fee_name character varying(80) NOT NULL,
    billing_unit character varying(32) NOT NULL,
    quantity numeric(18,4) NOT NULL,
    unit_price numeric(18,4) NOT NULL,
    total_amount numeric(28,8) NOT NULL,
    currency character varying(3) NOT NULL,
    exchange_rate numeric(18,8) NOT NULL,
    note character varying(500),
    order_id uuid NOT NULL,
    settlement_party_id uuid NOT NULL,
    exchange_rate_source character varying NOT NULL,
    exchange_rate_date character varying(10) NOT NULL,
    exchange_rate_setting_id uuid,
    fee_setting_id uuid,
    billing_unit_id uuid,
    fee_name_en character varying(128),
    tax_rate numeric(5,2),
    taxable_service_name character varying(128),
    idempotency_key character varying(128) NOT NULL,
    tax_inclusive boolean DEFAULT true NOT NULL,
    net_amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    base_currency character varying(3) NOT NULL,
    base_currency_amount numeric(28,8) NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    supplement_request_id uuid,
    economic_effect character varying DEFAULT 'INCREASE'::character varying NOT NULL,
    accounting_required boolean DEFAULT true NOT NULL,
    source_fee_id uuid,
    correction_request_id uuid,
    superseded_by_request_id uuid,
    quantity_source jsonb,
    search_keywords text DEFAULT ''::text NOT NULL,
    CONSTRAINT order_fee_economic_effect_check CHECK ((((economic_effect)::text = ANY (ARRAY['INCREASE'::character varying, 'DECREASE'::character varying])) AND ((source_fee_id IS NULL) OR ((correction_request_id IS NOT NULL) AND (source_fee_id <> id))) AND (((economic_effect)::text = 'INCREASE'::text) OR ((source_fee_id IS NOT NULL) AND (correction_request_id IS NOT NULL) AND (superseded_by_request_id IS NULL))))),
    CONSTRAINT order_fees_base_currency_amount_positive CHECK ((base_currency_amount > (0)::numeric)),
    CONSTRAINT order_fees_direction_check CHECK (((direction)::text = ANY (ARRAY['RECEIVABLE'::character varying, 'PAYABLE'::character varying]))),
    CONSTRAINT order_fees_exchange_rate_positive CHECK ((exchange_rate > (0)::numeric)),
    CONSTRAINT order_fees_exchange_rate_source_check CHECK (((exchange_rate_source)::text = ANY (ARRAY['SYSTEM'::character varying, 'MANUAL'::character varying, 'DERIVED'::character varying, 'WEEKLY'::character varying, 'INHERITED_LAST_WEEK'::character varying, 'BOC_SYNC'::character varying]))),
    CONSTRAINT order_fees_net_amount_nonnegative CHECK ((net_amount >= (0)::numeric)),
    CONSTRAINT order_fees_quantity_positive CHECK ((quantity > (0)::numeric)),
    CONSTRAINT order_fees_tax_amount_nonnegative CHECK ((tax_amount >= (0)::numeric)),
    CONSTRAINT order_fees_tax_rate_range CHECK (((tax_rate IS NULL) OR ((tax_rate >= (0)::numeric) AND (tax_rate <= (100)::numeric)))),
    CONSTRAINT order_fees_total_amount_positive CHECK ((total_amount > (0)::numeric)),
    CONSTRAINT order_fees_unit_price_positive CHECK ((unit_price > (0)::numeric)),
    CONSTRAINT order_fees_version_positive CHECK ((version > 0)),
    CONSTRAINT order_fees_pkey PRIMARY KEY (id),
    CONSTRAINT order_fees_billing_units_order_fees FOREIGN KEY (billing_unit_id) REFERENCES billing_units(id),
    CONSTRAINT order_fees_exchange_rate_settings_fees FOREIGN KEY (exchange_rate_setting_id) REFERENCES exchange_rate_settings(id),
    CONSTRAINT order_fees_fee_settings_order_fees FOREIGN KEY (fee_setting_id) REFERENCES fee_settings(id),
    CONSTRAINT order_fees_order_fee_supplement_requests_fees FOREIGN KEY (supplement_request_id) REFERENCES order_fee_supplement_requests(id),
    CONSTRAINT order_fees_order_fees_derived_fees FOREIGN KEY (source_fee_id) REFERENCES order_fees(id),
    CONSTRAINT order_fees_orders_fees FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_fees_partners_order_fees FOREIGN KEY (settlement_party_id) REFERENCES partners(id)
);

CREATE TABLE order_release_pods (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    release_no character varying(64),
    pod_no character varying(64),
    status character varying DEFAULT 'PENDING'::character varying NOT NULL,
    signed_at timestamp with time zone,
    signed_by uuid,
    note character varying(500),
    order_id uuid NOT NULL,
    shipping_document_id uuid,
    sea_master_bill_id uuid,
    sea_house_bill_id uuid,
    CONSTRAINT order_release_pods_document_reference_check CHECK ((num_nonnulls(shipping_document_id, sea_master_bill_id, sea_house_bill_id) <= 1)),
    CONSTRAINT order_release_pods_status_check CHECK (((status)::text = ANY (ARRAY['PENDING'::character varying, 'SIGNED'::character varying, 'RETURNED'::character varying]))),
    CONSTRAINT order_release_pods_pkey PRIMARY KEY (id),
    CONSTRAINT order_release_pods_order_shipping_documents_release_pods FOREIGN KEY (shipping_document_id) REFERENCES order_shipping_documents(id) ON DELETE SET NULL,
    CONSTRAINT order_release_pods_orders_release_pods FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_release_pods_sea_house_bills_release_pods FOREIGN KEY (sea_house_bill_id) REFERENCES sea_house_bills(id),
    CONSTRAINT order_release_pods_sea_master_bills_release_pods FOREIGN KEY (sea_master_bill_id) REFERENCES sea_master_bills(id)
);

CREATE TABLE sea_house_bill_versions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    version_no bigint NOT NULL,
    source_entity_version bigint NOT NULL,
    house_no character varying(128) NOT NULL,
    normalized_house_no character varying(128) NOT NULL,
    issuer_source character varying(32) NOT NULL,
    issuer_organization_id uuid,
    issuer_partner_id uuid,
    status character varying(32) NOT NULL,
    note character varying(500),
    content_hash character varying(64) NOT NULL,
    source character varying(32) NOT NULL,
    reason character varying(500),
    shipper_text text,
    consignee_text text,
    notify_party_text text,
    second_notify_party_text text,
    marks_text text,
    goods_description_text text,
    package_count integer,
    package_unit character varying(64),
    gross_weight_kg double precision,
    volume_cbm double precision,
    freight_terms character varying(64),
    transport_terms character varying(64),
    bill_form character varying(64),
    release_type character varying(64),
    clauses text,
    created_by uuid,
    house_bill_id uuid NOT NULL,
    master_bill_id uuid NOT NULL,
    order_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    idempotency_key character varying(128),
    request_fingerprint character varying(128),
    confirmed_by_party character varying(128),
    confirmed_at timestamp with time zone,
    confirmation_note character varying(500),
    confirmation_attachment_id uuid,
    foreign_agent_text text,
    print_details jsonb,
    CONSTRAINT sea_house_bill_versions_issuer_check CHECK (((((issuer_source)::text = 'SELF_ORGANIZATION'::text) AND (issuer_organization_id IS NOT NULL) AND (issuer_partner_id IS NULL)) OR (((issuer_source)::text = ANY (ARRAY['CUSTOMER_PARTNER'::character varying, 'OTHER_PARTNER'::character varying])) AND (issuer_organization_id IS NULL) AND (issuer_partner_id IS NOT NULL)))),
    CONSTRAINT sea_house_bill_versions_issuer_source_check CHECK (((issuer_source)::text = ANY (ARRAY['SELF_ORGANIZATION'::character varying, 'CUSTOMER_PARTNER'::character varying, 'OTHER_PARTNER'::character varying]))),
    CONSTRAINT sea_house_bill_versions_source_check CHECK (((source)::text = ANY (ARRAY['ORDER_LOCK'::character varying, 'AMENDMENT'::character varying, 'VOID'::character varying, 'MODE_CHANGE'::character varying, 'DRAFT_SAVE'::character varying]))),
    CONSTRAINT sea_house_bill_versions_status_check CHECK (((status)::text = ANY (ARRAY['DRAFT'::character varying, 'CONFIRMED'::character varying, 'RELEASED'::character varying, 'VOIDED'::character varying]))),
    CONSTRAINT sea_house_bill_versions_pkey PRIMARY KEY (id),
    CONSTRAINT sea_house_bill_versions_order_attachments_sea_house_bill_versio FOREIGN KEY (confirmation_attachment_id) REFERENCES order_attachments(id),
    CONSTRAINT sea_house_bill_versions_orders_sea_house_bill_versions FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT sea_house_bill_versions_organizations_issued_sea_house_bill_ver FOREIGN KEY (issuer_organization_id) REFERENCES organizations(id) ON DELETE SET NULL,
    CONSTRAINT sea_house_bill_versions_organizations_sea_house_bill_versions FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_house_bill_versions_partners_sea_house_bill_versions FOREIGN KEY (issuer_partner_id) REFERENCES partners(id) ON DELETE SET NULL,
    CONSTRAINT sea_house_bill_versions_sea_house_bills_versions FOREIGN KEY (house_bill_id) REFERENCES sea_house_bills(id),
    CONSTRAINT sea_house_bill_versions_sea_master_bills_house_bill_versions FOREIGN KEY (master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_house_bill_versions_users_created_sea_house_bill_versions FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE sea_master_bill_versions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    version_no bigint NOT NULL,
    source_entity_version bigint NOT NULL,
    shipping_line_id uuid CONSTRAINT sea_master_bill_versions_issuer_partner_id_not_null NOT NULL,
    master_no character varying(64) NOT NULL,
    normalized_master_no character varying(64) NOT NULL,
    status character varying(32) NOT NULL,
    vessel_voyage_snapshot character varying(100),
    etd_snapshot character varying(64),
    eta_snapshot character varying(64),
    content_hash character varying(64) NOT NULL,
    source character varying(32) NOT NULL,
    reason character varying(500),
    shipper_text text,
    consignee_text text,
    notify_party_text text,
    second_notify_party_text text,
    marks_text text,
    goods_description_text text,
    package_count integer,
    package_unit character varying(64),
    gross_weight_kg double precision,
    volume_cbm double precision,
    freight_terms character varying(64),
    transport_terms character varying(64),
    bill_form character varying(64),
    release_type character varying(64),
    clauses text,
    created_by uuid,
    master_bill_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    idempotency_key character varying(128),
    request_fingerprint character varying(128),
    confirmed_by_party character varying(128),
    confirmed_at timestamp with time zone,
    confirmation_note character varying(500),
    confirmation_attachment_id uuid,
    foreign_agent_text text,
    business_type character varying(2) NOT NULL,
    CONSTRAINT sea_master_bill_version_business_type_check CHECK (((business_type)::text = ANY (ARRAY['SE'::character varying, 'SI'::character varying]))),
    CONSTRAINT sea_master_bill_versions_source_check CHECK (((source)::text = ANY (ARRAY['ORDER_LOCK'::character varying, 'AMENDMENT'::character varying, 'VOID'::character varying]))),
    CONSTRAINT sea_master_bill_versions_status_check CHECK (((status)::text = ANY (ARRAY['DRAFT'::character varying, 'CONFIRMED'::character varying, 'RELEASED'::character varying, 'VOIDED'::character varying]))),
    CONSTRAINT sea_master_bill_versions_pkey PRIMARY KEY (id),
    CONSTRAINT sea_master_bill_versions_order_attachments_sea_master_bill_vers FOREIGN KEY (confirmation_attachment_id) REFERENCES order_attachments(id),
    CONSTRAINT sea_master_bill_versions_organizations_sea_master_bill_versions FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_master_bill_versions_sea_master_bills_versions FOREIGN KEY (master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_master_bill_versions_shipping_lines_sea_master_bill_version FOREIGN KEY (shipping_line_id) REFERENCES shipping_lines(id),
    CONSTRAINT sea_master_bill_versions_users_created_sea_master_bill_versions FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE sea_order_split_results (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    order_no character varying(64) NOT NULL,
    result_role character varying(32) NOT NULL,
    sequence integer NOT NULL,
    client_result_key character varying(128) NOT NULL,
    result_snapshot jsonb NOT NULL,
    order_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    initial_master_bill_id uuid NOT NULL,
    final_master_bill_id uuid NOT NULL,
    split_event_id uuid NOT NULL,
    CONSTRAINT sea_order_split_results_result_role_check CHECK (((result_role)::text = ANY (ARRAY['ORIGINAL'::character varying, 'CREATED'::character varying]))),
    CONSTRAINT sea_order_split_results_pkey PRIMARY KEY (id),
    CONSTRAINT sea_order_split_results_orders_sea_order_split_results FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT sea_order_split_results_organizations_sea_order_split_results FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_order_split_results_sea_master_bills_final_sea_order_split_ FOREIGN KEY (final_master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_order_split_results_sea_master_bills_initial_sea_order_spli FOREIGN KEY (initial_master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_order_split_results_sea_order_split_events_results FOREIGN KEY (split_event_id) REFERENCES sea_order_split_events(id)
);

CREATE TABLE sea_shared_container_allocations (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    package_count integer NOT NULL,
    gross_weight_kg numeric(18,3) NOT NULL,
    volume_cbm numeric(18,6) NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    order_id uuid NOT NULL,
    cargo_item_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    house_bill_id uuid NOT NULL,
    shared_container_id uuid NOT NULL,
    CONSTRAINT sea_shared_container_allocations_pkey PRIMARY KEY (id),
    CONSTRAINT sea_shared_container_allocations_order_cargo_items_shared_conta FOREIGN KEY (cargo_item_id) REFERENCES order_cargo_items(id),
    CONSTRAINT sea_shared_container_allocations_orders_sea_shared_container_al FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT sea_shared_container_allocations_organizations_sea_shared_conta FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_shared_container_allocations_sea_house_bills_shared_contain FOREIGN KEY (house_bill_id) REFERENCES sea_house_bills(id),
    CONSTRAINT sea_shared_container_allocations_sea_shared_containers_allocati FOREIGN KEY (shared_container_id) REFERENCES sea_shared_containers(id)
);

CREATE TABLE sea_transport_execution_versions (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    version_no bigint NOT NULL,
    source_entity_version bigint NOT NULL,
    origin_location_id uuid,
    discharge_location_id uuid,
    transit_location_id uuid,
    vessel_name character varying(128) DEFAULT ''::character varying NOT NULL,
    voyage_no character varying(64) DEFAULT ''::character varying NOT NULL,
    etd timestamp with time zone,
    eta timestamp with time zone,
    content_hash character varying(64) NOT NULL,
    source character varying(32) NOT NULL,
    reason character varying(500),
    idempotency_key character varying(128),
    request_fingerprint character varying(128),
    confirmed_by_party character varying(128),
    confirmed_at timestamp with time zone,
    confirmation_note character varying(500),
    confirmation_attachment_id uuid,
    organization_id uuid NOT NULL,
    transport_execution_id uuid CONSTRAINT sea_transport_execution_version_transport_execution_id_not_null NOT NULL,
    shipping_line_id uuid NOT NULL,
    created_by uuid,
    CONSTRAINT sea_transport_execution_versions_source_check CHECK (((source)::text = ANY (ARRAY['ORDER_LOCK'::character varying, 'SHARED_UPDATE'::character varying, 'REASSIGNMENT'::character varying]))),
    CONSTRAINT sea_transport_execution_versions_pkey PRIMARY KEY (id),
    CONSTRAINT sea_transport_execution_versions_order_attachments_sea_transpor FOREIGN KEY (confirmation_attachment_id) REFERENCES order_attachments(id),
    CONSTRAINT sea_transport_execution_versions_organizations_sea_transport_ex FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_transport_execution_versions_sea_transport_executions_versi FOREIGN KEY (transport_execution_id) REFERENCES sea_transport_executions(id),
    CONSTRAINT sea_transport_execution_versions_shipping_lines_sea_transport_e FOREIGN KEY (shipping_line_id) REFERENCES shipping_lines(id),
    CONSTRAINT sea_transport_execution_versions_users_created_sea_transport_ex FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE finance_bill_lines (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    bill_id uuid NOT NULL,
    order_fee_id uuid,
    order_id uuid NOT NULL,
    order_no character varying(64) NOT NULL,
    fee_code character varying(30) NOT NULL,
    fee_name character varying(80) NOT NULL,
    total_amount numeric(28,8) NOT NULL,
    net_amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    currency character varying(3) NOT NULL,
    exchange_rate numeric(18,8) NOT NULL,
    base_currency character varying(3) NOT NULL,
    base_currency_amount numeric(28,8) NOT NULL,
    active boolean DEFAULT true NOT NULL,
    tax_rate numeric(7,4),
    quantity numeric(18,4) NOT NULL,
    unit_price numeric(18,4) NOT NULL,
    exchange_rate_source character varying,
    exchange_rate_date character varying(10),
    exchange_rate_setting_id uuid,
    CONSTRAINT finance_bill_line_tax_rate_check CHECK (((tax_rate IS NULL) OR ((tax_rate >= (0)::numeric) AND (tax_rate <= (100)::numeric)))),
    CONSTRAINT finance_bill_lines_amount_composition CHECK ((total_amount = (net_amount + tax_amount))),
    CONSTRAINT finance_bill_lines_amount_positive CHECK (((total_amount > (0)::numeric) AND (base_currency_amount > (0)::numeric))),
    CONSTRAINT finance_bill_lines_exchange_rate_positive CHECK ((exchange_rate > (0)::numeric)),
    CONSTRAINT finance_bill_lines_exchange_rate_source_check CHECK (((exchange_rate_source IS NULL) OR ((exchange_rate_source)::text = ANY (ARRAY['SYSTEM'::character varying, 'MANUAL'::character varying, 'DERIVED'::character varying, 'WEEKLY'::character varying, 'INHERITED_LAST_WEEK'::character varying, 'BOC_SYNC'::character varying])))),
    CONSTRAINT finance_bill_lines_quantity_positive CHECK ((quantity > (0)::numeric)),
    CONSTRAINT finance_bill_lines_tax_nonnegative CHECK (((net_amount >= (0)::numeric) AND (tax_amount >= (0)::numeric))),
    CONSTRAINT finance_bill_lines_unit_price_positive CHECK ((unit_price > (0)::numeric)),
    CONSTRAINT finance_bill_lines_pkey PRIMARY KEY (id),
    CONSTRAINT finance_bill_lines_exchange_rate_setting_fk FOREIGN KEY (exchange_rate_setting_id) REFERENCES exchange_rate_settings(id),
    CONSTRAINT finance_bill_lines_finance_bills_lines FOREIGN KEY (bill_id) REFERENCES finance_bills(id),
    CONSTRAINT finance_bill_lines_order_fees_finance_bill_lines FOREIGN KEY (order_fee_id) REFERENCES order_fees(id) ON DELETE SET NULL,
    CONSTRAINT finance_bill_lines_orders_finance_bill_lines FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_lock_records (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    order_no character varying(64) NOT NULL,
    generation bigint NOT NULL,
    locked_at timestamp with time zone NOT NULL,
    order_version_at_lock bigint NOT NULL,
    unlocked_at timestamp with time zone,
    order_version_at_unlock bigint,
    unlock_reason character varying(500),
    unlock_mode character varying(32),
    idempotency_key character varying(128) NOT NULL,
    request_fingerprint character varying(128) NOT NULL,
    order_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    locked_by uuid,
    unlocked_by uuid,
    master_bill_id uuid,
    master_bill_version_id uuid,
    unlock_request_id uuid,
    business_type character varying NOT NULL,
    transport_execution_id uuid,
    transport_execution_version_id uuid,
    lock_source text DEFAULT 'MANUAL'::text,
    trigger_type text,
    trigger_resource_id uuid,
    triggered_by uuid,
    air_document_snapshot jsonb,
    fee_snapshot jsonb,
    fee_content_version bigint,
    fee_content_fingerprint character varying(64),
    review_comment character varying,
    CONSTRAINT order_lock_records_business_type_document_refs_check CHECK (((((business_type)::text = ANY (ARRAY['SE'::character varying, 'SI'::character varying])) AND (master_bill_id IS NOT NULL) AND (master_bill_version_id IS NOT NULL) AND (transport_execution_id IS NOT NULL) AND (transport_execution_version_id IS NOT NULL)) OR (((business_type)::text = ANY (ARRAY['AE'::character varying, 'AI'::character varying, 'LAND'::character varying, 'RAIL'::character varying])) AND (master_bill_id IS NULL) AND (master_bill_version_id IS NULL) AND (transport_execution_id IS NULL) AND (transport_execution_version_id IS NULL)))),
    CONSTRAINT order_lock_records_fee_review_snapshot_check CHECK ((((fee_snapshot IS NULL) AND (fee_content_version IS NULL) AND (fee_content_fingerprint IS NULL) AND (review_comment IS NULL)) OR ((fee_snapshot IS NOT NULL) AND (fee_content_version IS NOT NULL) AND (fee_content_fingerprint IS NOT NULL) AND (length((fee_content_fingerprint)::text) = 64) AND (review_comment IS NOT NULL)))),
    CONSTRAINT order_lock_records_lock_source_check CHECK ((((lock_source = 'MANUAL'::text) AND (locked_by IS NOT NULL) AND (trigger_type IS NULL) AND (trigger_resource_id IS NULL) AND (triggered_by IS NULL)) OR ((lock_source = 'AUTO_SETTLEMENT'::text) AND (locked_by IS NULL) AND (trigger_type IS NOT NULL) AND (trigger_resource_id IS NOT NULL) AND (triggered_by IS NOT NULL)))),
    CONSTRAINT order_lock_records_unlock_mode_check CHECK (((unlock_mode IS NULL) OR ((unlock_mode)::text = ANY (ARRAY['ROLE_DIRECT'::character varying, 'ADMIN_EMERGENCY'::character varying, 'DINGTALK_APPROVED'::character varying])))),
    CONSTRAINT order_lock_records_pkey PRIMARY KEY (id),
    CONSTRAINT order_lock_records_orders_lock_records FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_lock_records_organizations_order_lock_records FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT order_lock_records_sea_master_bill_versions_lock_records FOREIGN KEY (master_bill_version_id) REFERENCES sea_master_bill_versions(id),
    CONSTRAINT order_lock_records_sea_master_bills_lock_records FOREIGN KEY (master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT order_lock_records_sea_transport_execution_versions_lock_record FOREIGN KEY (transport_execution_version_id) REFERENCES sea_transport_execution_versions(id),
    CONSTRAINT order_lock_records_sea_transport_executions_lock_records FOREIGN KEY (transport_execution_id) REFERENCES sea_transport_executions(id),
    CONSTRAINT order_lock_records_users_auto_triggered_order_lock_records FOREIGN KEY (triggered_by) REFERENCES users(id),
    CONSTRAINT order_lock_records_users_order_lock_records FOREIGN KEY (locked_by) REFERENCES users(id),
    CONSTRAINT order_lock_records_users_unlocked_order_lock_records FOREIGN KEY (unlocked_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE sea_document_mode_change_events (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    previous_mode character varying(32) NOT NULL,
    target_mode character varying(32) NOT NULL,
    reason character varying(500) NOT NULL,
    impact_summary character varying(1000),
    confirmed_by_party character varying(128) NOT NULL,
    confirmed_at timestamp with time zone NOT NULL,
    confirmation_note character varying(500) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    request_fingerprint character varying(128) NOT NULL,
    order_id uuid NOT NULL,
    confirmation_attachment_id uuid,
    organization_id uuid NOT NULL,
    previous_house_bill_id uuid,
    target_house_bill_id uuid,
    previous_house_bill_version_id uuid,
    target_house_bill_version_id uuid,
    created_by uuid NOT NULL,
    CONSTRAINT sea_document_mode_change_events_mode_check CHECK ((((previous_mode)::text <> (target_mode)::text) AND ((((previous_mode)::text = 'HOUSE'::text) AND ((target_mode)::text = 'DIRECT'::text) AND (previous_house_bill_id IS NOT NULL) AND (previous_house_bill_version_id IS NOT NULL) AND (target_house_bill_id IS NULL) AND (target_house_bill_version_id IS NULL)) OR (((previous_mode)::text = 'DIRECT'::text) AND ((target_mode)::text = 'HOUSE'::text) AND (target_house_bill_id IS NOT NULL) AND (target_house_bill_version_id IS NOT NULL) AND (previous_house_bill_id IS NULL) AND (previous_house_bill_version_id IS NULL))))),
    CONSTRAINT sea_document_mode_change_events_pkey PRIMARY KEY (id),
    CONSTRAINT sea_document_mode_change_events_order_attachments_sea_document_ FOREIGN KEY (confirmation_attachment_id) REFERENCES order_attachments(id),
    CONSTRAINT sea_document_mode_change_events_orders_sea_document_mode_change FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT sea_document_mode_change_events_organizations_sea_document_mode FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_document_mode_change_events_sea_house_bill_versions_previou FOREIGN KEY (previous_house_bill_version_id) REFERENCES sea_house_bill_versions(id),
    CONSTRAINT sea_document_mode_change_events_sea_house_bill_versions_target_ FOREIGN KEY (target_house_bill_version_id) REFERENCES sea_house_bill_versions(id),
    CONSTRAINT sea_document_mode_change_events_sea_house_bills_previous_mode_c FOREIGN KEY (previous_house_bill_id) REFERENCES sea_house_bills(id),
    CONSTRAINT sea_document_mode_change_events_sea_house_bills_target_mode_cha FOREIGN KEY (target_house_bill_id) REFERENCES sea_house_bills(id),
    CONSTRAINT sea_document_mode_change_events_users_created_sea_document_mode FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE sea_document_void_events (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    document_type character varying(32) NOT NULL,
    previous_status character varying(32) NOT NULL,
    voided_status character varying(32) NOT NULL,
    reason character varying(500) NOT NULL,
    impact_summary character varying(1000),
    created_by uuid NOT NULL,
    order_id uuid NOT NULL,
    master_bill_id uuid,
    master_bill_version_id uuid,
    house_bill_id uuid,
    house_bill_version_id uuid,
    organization_id uuid NOT NULL,
    previous_master_bill_version_id uuid,
    previous_house_bill_version_id uuid,
    idempotency_key character varying(128) NOT NULL,
    request_fingerprint character varying(128) NOT NULL,
    confirmed_by_party character varying(128) NOT NULL,
    confirmed_at timestamp with time zone NOT NULL,
    confirmation_note character varying(500) NOT NULL,
    confirmation_attachment_id uuid,
    CONSTRAINT sea_document_void_events_document_type_check CHECK (((((document_type)::text = 'MASTER'::text) AND (master_bill_id IS NOT NULL) AND (master_bill_version_id IS NOT NULL) AND (previous_master_bill_version_id IS NOT NULL) AND (house_bill_id IS NULL) AND (house_bill_version_id IS NULL) AND (previous_house_bill_version_id IS NULL)) OR (((document_type)::text = 'HOUSE'::text) AND (house_bill_id IS NOT NULL) AND (house_bill_version_id IS NOT NULL) AND (previous_house_bill_version_id IS NOT NULL) AND (master_bill_id IS NULL) AND (master_bill_version_id IS NULL) AND (previous_master_bill_version_id IS NULL)))),
    CONSTRAINT sea_document_void_events_status_check CHECK (((voided_status)::text = 'VOIDED'::text)),
    CONSTRAINT sea_document_void_events_pkey PRIMARY KEY (id),
    CONSTRAINT sea_document_void_events_order_attachments_sea_document_void_ev FOREIGN KEY (confirmation_attachment_id) REFERENCES order_attachments(id),
    CONSTRAINT sea_document_void_events_orders_sea_document_void_events FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
    CONSTRAINT sea_document_void_events_organizations_sea_document_void_events FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_document_void_events_sea_house_bill_versions_previous_void_ FOREIGN KEY (previous_house_bill_version_id) REFERENCES sea_house_bill_versions(id),
    CONSTRAINT sea_document_void_events_sea_house_bill_versions_void_events FOREIGN KEY (house_bill_version_id) REFERENCES sea_house_bill_versions(id),
    CONSTRAINT sea_document_void_events_sea_house_bills_void_events FOREIGN KEY (house_bill_id) REFERENCES sea_house_bills(id),
    CONSTRAINT sea_document_void_events_sea_master_bill_versions_previous_void FOREIGN KEY (previous_master_bill_version_id) REFERENCES sea_master_bill_versions(id),
    CONSTRAINT sea_document_void_events_sea_master_bill_versions_void_events FOREIGN KEY (master_bill_version_id) REFERENCES sea_master_bill_versions(id),
    CONSTRAINT sea_document_void_events_sea_master_bills_void_events FOREIGN KEY (master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_document_void_events_users_created_sea_document_void_events FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE sea_order_reassignment_events (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    order_no character varying(64) NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    request_fingerprint character varying(128) NOT NULL,
    previous_transport_execution_id uuid CONSTRAINT sea_order_reassignment_even_previous_transport_executi_not_null NOT NULL,
    target_transport_execution_id uuid CONSTRAINT sea_order_reassignment_even_target_transport_execution_not_null NOT NULL,
    previous_link_id uuid NOT NULL,
    target_link_id uuid NOT NULL,
    previous_link_version bigint NOT NULL,
    target_link_version bigint NOT NULL,
    reason character varying(500) NOT NULL,
    responsibility_type character varying(32) NOT NULL,
    responsible_partner_name character varying(255),
    before_snapshot jsonb NOT NULL,
    after_snapshot jsonb NOT NULL,
    order_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    responsible_partner_id uuid,
    previous_master_bill_id uuid NOT NULL,
    target_master_bill_id uuid NOT NULL,
    split_event_id uuid,
    split_result_id uuid,
    created_by uuid,
    confirmed_by_party character varying(128) NOT NULL,
    confirmed_at timestamp with time zone NOT NULL,
    confirmation_note character varying(500) NOT NULL,
    confirmation_attachment_id uuid,
    CONSTRAINT sea_order_reassignment_events_responsibility_type_check CHECK (((responsibility_type)::text = ANY (ARRAY['CARRIER'::character varying, 'CUSTOMER'::character varying, 'CUSTOMS'::character varying, 'OWN_COMPANY'::character varying, 'FORCE_MAJEURE'::character varying, 'OTHER'::character varying]))),
    CONSTRAINT sea_order_reassignment_events_pkey PRIMARY KEY (id),
    CONSTRAINT sea_order_reassignment_events_order_attachments_sea_order_reass FOREIGN KEY (confirmation_attachment_id) REFERENCES order_attachments(id),
    CONSTRAINT sea_order_reassignment_events_orders_sea_order_reassignment_eve FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT sea_order_reassignment_events_organizations_sea_order_reassignm FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT sea_order_reassignment_events_partners_sea_order_reassignments FOREIGN KEY (responsible_partner_id) REFERENCES partners(id) ON DELETE SET NULL,
    CONSTRAINT sea_order_reassignment_events_sea_master_bills_previous_sea_ord FOREIGN KEY (previous_master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_order_reassignment_events_sea_master_bills_target_sea_order FOREIGN KEY (target_master_bill_id) REFERENCES sea_master_bills(id),
    CONSTRAINT sea_order_reassignment_events_sea_order_split_events_reassignme FOREIGN KEY (split_event_id) REFERENCES sea_order_split_events(id) ON DELETE SET NULL,
    CONSTRAINT sea_order_reassignment_events_sea_order_split_results_reassignm FOREIGN KEY (split_result_id) REFERENCES sea_order_split_results(id) ON DELETE SET NULL,
    CONSTRAINT sea_order_reassignment_events_users_created_sea_order_reassignm FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE finance_invoice_fee_allocations (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    order_fee_id uuid NOT NULL,
    fee_code character varying NOT NULL,
    fee_name character varying NOT NULL,
    currency character varying NOT NULL,
    source_tax_rate numeric(7,4),
    amount numeric(28,8) NOT NULL,
    net_amount numeric(28,8) NOT NULL,
    tax_amount numeric(28,8) NOT NULL,
    bill_line_id uuid NOT NULL,
    invoice_id uuid NOT NULL,
    invoice_bill_id uuid NOT NULL,
    base_currency_amount numeric(28,8) DEFAULT 0 NOT NULL,
    CONSTRAINT finance_invoice_fee_allocation_amount_check CHECK (((amount > (0)::numeric) AND (tax_amount >= (0)::numeric) AND (tax_amount <= amount) AND (net_amount = (amount - tax_amount)))),
    CONSTRAINT finance_invoice_fee_allocation_base_nonnegative CHECK ((base_currency_amount >= (0)::numeric)),
    CONSTRAINT finance_invoice_fee_allocations_pkey PRIMARY KEY (id),
    CONSTRAINT finance_invoice_fee_allocation_20c37f764e6cc0b8515e987c989015de FOREIGN KEY (invoice_id) REFERENCES finance_invoices(id),
    CONSTRAINT finance_invoice_fee_allocation_2deb99792eeb22053519bccb493d0efa FOREIGN KEY (bill_line_id) REFERENCES finance_bill_lines(id),
    CONSTRAINT finance_invoice_fee_allocation_e5bc6a319fd786ef3d9efaca75bb72f4 FOREIGN KEY (invoice_bill_id) REFERENCES finance_invoice_bills(id)
);

CREATE TABLE order_fee_correction_requests (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    operation character varying NOT NULL,
    source_fee_version bigint,
    before_snapshot jsonb,
    after_snapshot jsonb,
    approved_fee_review_event_id uuid,
    approved_fee_content_version bigint CONSTRAINT order_fee_correction_reques_approved_fee_content_versi_not_null NOT NULL,
    approved_fee_review_version bigint CONSTRAINT order_fee_correction_reques_approved_fee_review_versio_not_null NOT NULL,
    approval_result_snapshot jsonb,
    reason character varying NOT NULL,
    idempotency_key character varying NOT NULL,
    request_fingerprint character varying NOT NULL,
    requested_at timestamp with time zone NOT NULL,
    status character varying DEFAULT 'PENDING'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    decided_at timestamp with time zone,
    decision_reason character varying,
    approval_token character varying,
    order_id uuid NOT NULL,
    source_fee_id uuid,
    organization_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    decided_by uuid,
    lock_record_id uuid,
    lock_generation bigint,
    CONSTRAINT order_fee_correction_approval_basis_check CHECK (((approved_fee_content_version > 0) AND (version > 0))),
    CONSTRAINT order_fee_correction_lock_basis_check CHECK ((((lock_record_id IS NULL) AND (lock_generation IS NULL)) OR ((lock_record_id IS NOT NULL) AND (lock_generation > 0)))),
    CONSTRAINT order_fee_correction_operation_check CHECK (((((operation)::text = 'ADD'::text) AND (source_fee_id IS NULL) AND (before_snapshot IS NULL) AND (after_snapshot IS NOT NULL)) OR (((operation)::text = 'REPLACE'::text) AND (source_fee_id IS NOT NULL) AND (before_snapshot IS NOT NULL) AND (after_snapshot IS NOT NULL)) OR (((operation)::text = 'VOID'::text) AND (source_fee_id IS NOT NULL) AND (before_snapshot IS NOT NULL) AND (after_snapshot IS NULL)))),
    CONSTRAINT order_fee_correction_status_check CHECK (((status)::text = ANY (ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'WITHDRAWN'::character varying]))),
    CONSTRAINT order_fee_correction_requests_pkey PRIMARY KEY (id),
    CONSTRAINT order_fee_correction_requests__2150d836c34b62e4f3cf2cefe534ff08 FOREIGN KEY (source_fee_id) REFERENCES order_fees(id),
    CONSTRAINT order_fee_correction_requests__2b5dd744ce986509fe4748043bffb17f FOREIGN KEY (requested_by) REFERENCES users(id),
    CONSTRAINT order_fee_correction_requests__2c5befb06fc0d9f17717035a25ac283c FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT order_fee_correction_requests__ad9f3c283758e77c22f9f0e29653dfe2 FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT order_fee_correction_requests_order_lock_records_fee_correction FOREIGN KEY (lock_record_id) REFERENCES order_lock_records(id),
    CONSTRAINT order_fee_correction_requests_orders_fee_correction_requests FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE order_lock_house_bill_snapshots (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    house_no_snapshot character varying(128) NOT NULL,
    lock_record_id uuid NOT NULL,
    house_bill_id uuid NOT NULL,
    house_bill_version_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    CONSTRAINT order_lock_house_bill_snapshots_pkey PRIMARY KEY (id),
    CONSTRAINT order_lock_house_bill_snapshots_order_lock_records_house_bill_s FOREIGN KEY (lock_record_id) REFERENCES order_lock_records(id),
    CONSTRAINT order_lock_house_bill_snapshots_organizations_order_lock_house_ FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT order_lock_house_bill_snapshots_sea_house_bill_versions_lock_sn FOREIGN KEY (house_bill_version_id) REFERENCES sea_house_bill_versions(id),
    CONSTRAINT order_lock_house_bill_snapshots_sea_house_bills_lock_snapshots FOREIGN KEY (house_bill_id) REFERENCES sea_house_bills(id)
);

CREATE TABLE order_unlock_requests (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    order_no character varying(64) NOT NULL,
    lock_generation bigint NOT NULL,
    requested_at timestamp with time zone NOT NULL,
    reason character varying(500),
    expected_order_version bigint NOT NULL,
    idempotency_key character varying(128) NOT NULL,
    request_fingerprint character varying(128) NOT NULL,
    route character varying(32) NOT NULL,
    status character varying(32) NOT NULL,
    dingtalk_process_instance_id character varying(128),
    dingtalk_process_code character varying(128),
    decided_at timestamp with time zone,
    decision_source character varying(64),
    failure_code character varying(64),
    failure_message character varying(500),
    unlocked_at timestamp with time zone,
    result_order_version bigint,
    order_id uuid NOT NULL,
    lock_record_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    decided_by uuid,
    superseded_by_request_id uuid,
    business_type character varying NOT NULL,
    CONSTRAINT order_unlock_requests_route_check CHECK (((route)::text = ANY (ARRAY['ROLE_DIRECT'::character varying, 'ADMIN_EMERGENCY'::character varying, 'DINGTALK_APPROVAL'::character varying]))),
    CONSTRAINT order_unlock_requests_status_check CHECK (((status)::text = ANY (ARRAY['PENDING_DISPATCH'::character varying, 'PENDING_APPROVAL'::character varying, 'APPROVED_PENDING_APPLY'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'CONFIGURATION_FAILED'::character varying, 'DISPATCH_FAILED'::character varying, 'DISPATCH_UNKNOWN'::character varying, 'STALE'::character varying]))),
    CONSTRAINT order_unlock_requests_pkey PRIMARY KEY (id),
    CONSTRAINT order_unlock_requests_order_lock_records_unlock_requests FOREIGN KEY (lock_record_id) REFERENCES order_lock_records(id),
    CONSTRAINT order_unlock_requests_order_unlock_requests_superseded_requests FOREIGN KEY (superseded_by_request_id) REFERENCES order_unlock_requests(id) ON DELETE SET NULL,
    CONSTRAINT order_unlock_requests_orders_unlock_requests FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT order_unlock_requests_organizations_order_unlock_requests FOREIGN KEY (organization_id) REFERENCES organizations(id),
    CONSTRAINT order_unlock_requests_users_decided_order_unlock_requests FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT order_unlock_requests_users_order_unlock_requests FOREIGN KEY (requested_by) REFERENCES users(id)
);

CREATE TABLE ding_talk_approval_dispatches (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    process_code_snapshot character varying(128) NOT NULL,
    applicant_dingtalk_userid character varying(64) CONSTRAINT ding_talk_approval_dispatche_applicant_dingtalk_userid_not_null NOT NULL,
    candidate_dingtalk_userids jsonb CONSTRAINT ding_talk_approval_dispatch_candidate_dingtalk_userids_not_null NOT NULL,
    request_payload_hash character varying(64) NOT NULL,
    dispatch_status character varying(32) NOT NULL,
    process_instance_id character varying(128),
    response_digest character varying(500),
    error_category character varying(64),
    background_task_id uuid NOT NULL,
    unlock_request_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    CONSTRAINT ding_talk_approval_dispatches_dispatch_status_check CHECK (((dispatch_status)::text = ANY (ARRAY['PENDING'::character varying, 'SENDING'::character varying, 'DISPATCHED'::character varying, 'FAILED'::character varying, 'UNKNOWN'::character varying]))),
    CONSTRAINT ding_talk_approval_dispatches_pkey PRIMARY KEY (id),
    CONSTRAINT ding_talk_approval_dispatches_background_tasks_dingtalk_approva FOREIGN KEY (background_task_id) REFERENCES background_tasks(id),
    CONSTRAINT ding_talk_approval_dispatches_order_unlock_requests_dispatch FOREIGN KEY (unlock_request_id) REFERENCES order_unlock_requests(id),
    CONSTRAINT ding_talk_approval_dispatches_organizations_dingtalk_approval_d FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE order_unlock_approver_candidates (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    display_name_snapshot character varying(100) NOT NULL,
    dingtalk_userid_snapshot character varying(64) CONSTRAINT order_unlock_approver_candida_dingtalk_userid_snapshot_not_null NOT NULL,
    request_id uuid NOT NULL,
    user_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    role_id uuid NOT NULL,
    CONSTRAINT order_unlock_approver_candidates_pkey PRIMARY KEY (id),
    CONSTRAINT order_unlock_approver_candidates_memberships_order_unlock_appro FOREIGN KEY (membership_id) REFERENCES memberships(id),
    CONSTRAINT order_unlock_approver_candidates_order_unlock_requests_approver FOREIGN KEY (request_id) REFERENCES order_unlock_requests(id),
    CONSTRAINT order_unlock_approver_candidates_roles_order_unlock_approver_ca FOREIGN KEY (role_id) REFERENCES roles(id),
    CONSTRAINT order_unlock_approver_candidates_users_order_unlock_approver_ca FOREIGN KEY (user_id) REFERENCES users(id)
);

-- 循环依赖的外键在两端表均已创建后添加。
ALTER TABLE ONLY sea_master_bills
    ADD CONSTRAINT sea_master_bills_sea_master_bill_versions_current_version FOREIGN KEY (current_version_id) REFERENCES sea_master_bill_versions(id) ON DELETE SET NULL;

ALTER TABLE ONLY sea_transport_executions
    ADD CONSTRAINT sea_transport_executions_sea_transport_execution_versions_curre FOREIGN KEY (current_version_id) REFERENCES sea_transport_execution_versions(id) ON DELETE SET NULL;

ALTER TABLE ONLY sea_house_bills
    ADD CONSTRAINT sea_house_bills_sea_house_bill_versions_current_version FOREIGN KEY (current_version_id) REFERENCES sea_house_bill_versions(id) ON DELETE SET NULL;

ALTER TABLE ONLY order_fees
    ADD CONSTRAINT order_fees_order_fee_correction_requests_generated_fees FOREIGN KEY (correction_request_id) REFERENCES order_fee_correction_requests(id);

ALTER TABLE ONLY order_fees
    ADD CONSTRAINT order_fees_order_fee_correction_requests_superseded_fees FOREIGN KEY (superseded_by_request_id) REFERENCES order_fee_correction_requests(id);

ALTER TABLE ONLY order_lock_records
    ADD CONSTRAINT order_lock_records_order_unlock_requests_applied_unlock_request FOREIGN KEY (unlock_request_id) REFERENCES order_unlock_requests(id) ON DELETE SET NULL;

-- 查询索引和业务唯一索引。
CREATE INDEX administrative_regions_search_keywords_trgm ON administrative_regions USING gin (search_keywords gin_trgm_ops);
CREATE UNIQUE INDEX administrativeregion_code ON administrative_regions USING btree (code);
CREATE INDEX administrativeregion_level_code ON administrative_regions USING btree (level, code);
CREATE INDEX administrativeregion_name ON administrative_regions USING btree (name);
CREATE INDEX administrativeregion_parent_code_level_code ON administrative_regions USING btree (parent_code, level, code);
CREATE INDEX administrativeregion_updated_at ON administrative_regions USING btree (updated_at);

CREATE UNIQUE INDEX airhousewaybillversion_house_waybill_id_version ON air_house_waybill_versions USING btree (house_waybill_id, version);
CREATE INDEX airhousewaybillversion_organization_id_order_id ON air_house_waybill_versions USING btree (organization_id, order_id);

CREATE UNIQUE INDEX airhousewaybill_master_waybill_id_house_no ON air_house_waybills USING btree (master_waybill_id, house_no);
CREATE UNIQUE INDEX airhousewaybill_order_id ON air_house_waybills USING btree (order_id);
CREATE INDEX airhousewaybill_updated_at ON air_house_waybills USING btree (updated_at);

CREATE UNIQUE INDEX airmasterwaybillhistory_master_waybill_id_version ON air_master_waybill_histories USING btree (master_waybill_id, version);
CREATE INDEX airmasterwaybillhistory_updated_at ON air_master_waybill_histories USING btree (updated_at);

CREATE INDEX airmasterwaybillorderlink_organization_id_master_waybill_id ON air_master_waybill_order_links USING btree (organization_id, master_waybill_id);
CREATE INDEX airmasterwaybillorderlink_updated_at ON air_master_waybill_order_links USING btree (updated_at);
CREATE UNIQUE INDEX idx_air_links_active_direct_master ON air_master_waybill_order_links USING btree (master_waybill_id) WHERE (((status)::text = 'ACTIVE'::text) AND ((document_mode)::text = 'DIRECT'::text));
CREATE UNIQUE INDEX idx_air_links_active_order ON air_master_waybill_order_links USING btree (order_id) WHERE ((status)::text = 'ACTIVE'::text);

CREATE UNIQUE INDEX air_master_waybill_business_no ON air_master_waybills USING btree (organization_id, business_type, master_no);
CREATE INDEX airmasterwaybill_organization_id_business_type ON air_master_waybills USING btree (organization_id, business_type);
CREATE INDEX airmasterwaybill_updated_at ON air_master_waybills USING btree (updated_at);

CREATE INDEX airweightconfirmation_org_scope_target_source_created_at ON air_weight_confirmations USING btree (organization_id, scope, target_id, source, created_at);
CREATE UNIQUE INDEX airweightconfirmation_org_scope_target_source_version ON air_weight_confirmations USING btree (organization_id, scope, target_id, source, version);
CREATE INDEX airweightconfirmation_updated_at ON air_weight_confirmations USING btree (updated_at);

CREATE UNIQUE INDEX airline_awb_prefix ON airlines USING btree (awb_prefix);
CREATE INDEX airline_enabled_sort_order ON airlines USING btree (enabled, sort_order);
CREATE UNIQUE INDEX airline_iata_code ON airlines USING btree (iata_code);
CREATE UNIQUE INDEX airline_icao_code ON airlines USING btree (icao_code);
CREATE INDEX airline_updated_at ON airlines USING btree (updated_at);
CREATE INDEX airlines_search_keywords_trgm ON airlines USING gin (search_keywords gin_trgm_ops);

CREATE INDEX airport_enabled_sort_order ON airports USING btree (enabled, sort_order);
CREATE INDEX airport_updated_at ON airports USING btree (updated_at);
CREATE UNIQUE INDEX airports_iata_unique ON airports USING btree (iata_code);
CREATE UNIQUE INDEX airports_icao_unique ON airports USING btree (icao_code) WHERE (icao_code IS NOT NULL);
CREATE INDEX airports_search_keywords_trgm ON airports USING gin (search_keywords gin_trgm_ops);

CREATE INDEX auditlog_action_created_at ON audit_logs USING btree (action, created_at);
CREATE INDEX auditlog_organization_id_created_at ON audit_logs USING btree (organization_id, created_at);
CREATE INDEX auditlog_request_id ON audit_logs USING btree (request_id);
CREATE INDEX auditlog_updated_at ON audit_logs USING btree (updated_at);
CREATE INDEX auditlog_user_id_created_at ON audit_logs USING btree (user_id, created_at);

CREATE INDEX backgroundtask_organization_id_created_at ON background_tasks USING btree (organization_id, created_at);
CREATE UNIQUE INDEX backgroundtask_organization_id_kind_idempotency_key ON background_tasks USING btree (organization_id, kind, idempotency_key);
CREATE INDEX backgroundtask_status_lease_expires_at ON background_tasks USING btree (status, lease_expires_at);
CREATE INDEX backgroundtask_status_next_run_at ON background_tasks USING btree (status, next_run_at);
CREATE INDEX backgroundtask_updated_at ON background_tasks USING btree (updated_at);

CREATE INDEX billing_units_search_keywords_trgm ON billing_units USING gin (search_keywords gin_trgm_ops);
CREATE UNIQUE INDEX billingunit_code ON billing_units USING btree (code);
CREATE INDEX billingunit_enabled_sort_order ON billing_units USING btree (enabled, sort_order);
CREATE INDEX billingunit_updated_at ON billing_units USING btree (updated_at);

CREATE INDEX currencies_search_keywords_trgm ON currencies USING gin (search_keywords gin_trgm_ops);
CREATE INDEX currency_enabled_code ON currencies USING btree (enabled, code);
CREATE INDEX currency_updated_at ON currencies USING btree (updated_at);

CREATE UNIQUE INDEX dingtalk_approval_dispatch_bg_task_unique ON ding_talk_approval_dispatches USING btree (background_task_id);
CREATE UNIQUE INDEX dingtalk_approval_dispatch_unlock_req_unique ON ding_talk_approval_dispatches USING btree (unlock_request_id);
CREATE INDEX dingtalkapprovaldispatch_organization_id_dispatch_status ON ding_talk_approval_dispatches USING btree (organization_id, dispatch_status);

CREATE UNIQUE INDEX dingtalk_approval_inbox_event_id_unique ON ding_talk_approval_inbox_events USING btree (event_id);
CREATE INDEX dingtalkapprovalinboxevent_process_instance_id ON ding_talk_approval_inbox_events USING btree (process_instance_id);
CREATE INDEX dingtalkapprovalinboxevent_status_next_run_at_received_at ON ding_talk_approval_inbox_events USING btree (status, next_run_at, received_at);

CREATE UNIQUE INDEX dingtalk_directory_sync_active_corp_unique ON ding_talk_directory_syncs USING btree (corp_id) WHERE (active = true);
CREATE UNIQUE INDEX dingtalkdirectorysync_background_task_id ON ding_talk_directory_syncs USING btree (background_task_id);
CREATE INDEX dingtalkdirectorysync_updated_at ON ding_talk_directory_syncs USING btree (updated_at);

CREATE INDEX dingtalkinvitation_expires_at ON ding_talk_invitations USING btree (expires_at);
CREATE INDEX dingtalkinvitation_invited_by ON ding_talk_invitations USING btree (invited_by);
CREATE UNIQUE INDEX dingtalkinvitation_organization_id_mobile ON ding_talk_invitations USING btree (organization_id, mobile) WHERE (((status)::text = 'PENDING'::text) AND ((kind)::text = 'TARGETED'::text) AND (mobile IS NOT NULL) AND ((mobile)::text <> ''::text));
CREATE UNIQUE INDEX dingtalkinvitation_token ON ding_talk_invitations USING btree (token);
CREATE INDEX dingtalkinvitation_updated_at ON ding_talk_invitations USING btree (updated_at);

CREATE INDEX enterpriseresourceaddresstype_address_type ON enterprise_resource_address_types USING btree (address_type);
CREATE UNIQUE INDEX enterpriseresourceaddresstype_resource_id_address_type ON enterprise_resource_address_types USING btree (resource_id, address_type);
CREATE INDEX enterpriseresourceaddresstype_updated_at ON enterprise_resource_address_types USING btree (updated_at);

CREATE INDEX enterprise_resource_addresses_search_keywords_trgm ON enterprise_resource_addresses USING gin (search_keywords gin_trgm_ops);
CREATE UNIQUE INDEX enterpriseresourceaddress_resource_id ON enterprise_resource_addresses USING btree (resource_id);
CREATE INDEX enterpriseresourceaddress_updated_at ON enterprise_resource_addresses USING btree (updated_at);

CREATE UNIQUE INDEX enterpriseresourceassignee_resource_id_user_id ON enterprise_resource_assignees USING btree (resource_id, user_id);
CREATE INDEX enterpriseresourceassignee_updated_at ON enterprise_resource_assignees USING btree (updated_at);
CREATE INDEX enterpriseresourceassignee_user_id ON enterprise_resource_assignees USING btree (user_id);

CREATE UNIQUE INDEX enterpriseresourceimage_object_key ON enterprise_resource_images USING btree (object_key);
CREATE UNIQUE INDEX enterpriseresourceimage_resource_id ON enterprise_resource_images USING btree (resource_id);
CREATE INDEX enterpriseresourceimage_updated_at ON enterprise_resource_images USING btree (updated_at);

CREATE INDEX enterprise_resource_parties_search_keywords_trgm ON enterprise_resource_parties USING gin (search_keywords gin_trgm_ops);
CREATE UNIQUE INDEX enterpriseresourceparty_organization_id_resource_type_normalize ON enterprise_resource_parties USING btree (organization_id, resource_type, normalized_business_code) WHERE ((normalized_business_code IS NOT NULL) AND ((normalized_business_code)::text <> ''::text));
CREATE UNIQUE INDEX enterpriseresourceparty_resource_id ON enterprise_resource_parties USING btree (resource_id);
CREATE INDEX enterpriseresourceparty_updated_at ON enterprise_resource_parties USING btree (updated_at);

CREATE UNIQUE INDEX enterprise_resource_partner_default_key ON enterprise_resource_partners USING btree (partner_id, resource_type) WHERE (is_default = true);
CREATE INDEX enterpriseresourcepartner_partner_id_resource_type ON enterprise_resource_partners USING btree (partner_id, resource_type);
CREATE UNIQUE INDEX enterpriseresourcepartner_resource_id_partner_id ON enterprise_resource_partners USING btree (resource_id, partner_id);
CREATE INDEX enterpriseresourcepartner_updated_at ON enterprise_resource_partners USING btree (updated_at);

CREATE INDEX enterprise_resource_remarks_search_keywords_trgm ON enterprise_resource_remarks USING gin (search_keywords gin_trgm_ops);
CREATE INDEX enterpriseresourceremark_remark_type ON enterprise_resource_remarks USING btree (remark_type);
CREATE UNIQUE INDEX enterpriseresourceremark_resource_id ON enterprise_resource_remarks USING btree (resource_id);
CREATE INDEX enterpriseresourceremark_updated_at ON enterprise_resource_remarks USING btree (updated_at);

CREATE UNIQUE INDEX enterpriseresourceshippingtext_resource_id ON enterprise_resource_shipping_texts USING btree (resource_id);
CREATE INDEX enterpriseresourceshippingtext_updated_at ON enterprise_resource_shipping_texts USING btree (updated_at);

CREATE INDEX enterprise_resources_search_keywords_trgm ON enterprise_resources USING gin (search_keywords gin_trgm_ops);
CREATE INDEX enterpriseresource_organization_id_resource_type_enabled_sort_o ON enterprise_resources USING btree (organization_id, resource_type, enabled, sort_order);
CREATE INDEX enterpriseresource_organization_id_updated_at ON enterprise_resources USING btree (organization_id, updated_at);
CREATE INDEX enterpriseresource_updated_at ON enterprise_resources USING btree (updated_at);

CREATE INDEX exchange_rate_import_batches_updated_at ON exchange_rate_import_batches USING btree (updated_at);
CREATE INDEX exchange_rate_import_created_at ON exchange_rate_import_batches USING btree (organization_id, created_at);
CREATE UNIQUE INDEX exchange_rate_import_idempotency ON exchange_rate_import_batches USING btree (organization_id, idempotency_key) WHERE (idempotency_key IS NOT NULL);
CREATE INDEX exchange_rate_import_org_id ON exchange_rate_import_batches USING btree (organization_id, id);
CREATE UNIQUE INDEX exchange_rate_import_preview_token ON exchange_rate_import_batches USING btree (preview_token_hash);

CREATE INDEX exchange_rate_setting_active_lookup ON exchange_rate_settings USING btree (organization_id, from_currency, to_currency, is_active);
CREATE UNIQUE INDEX exchange_rate_setting_baseline_effective_from_unique ON exchange_rate_settings USING btree (from_currency, to_currency, effective_from) WHERE (organization_id IS NULL);
CREATE INDEX exchange_rate_setting_effective_range ON exchange_rate_settings USING btree (organization_id, effective_from, effective_to);
CREATE UNIQUE INDEX exchange_rate_setting_org_effective_from_unique ON exchange_rate_settings USING btree (organization_id, from_currency, to_currency, effective_from) WHERE (organization_id IS NOT NULL);
CREATE INDEX exchange_rate_setting_updated_at ON exchange_rate_settings USING btree (updated_at);

CREATE INDEX feesettingtemplate_enabled_sort_order ON fee_setting_templates USING btree (enabled, sort_order);
CREATE UNIQUE INDEX feesettingtemplate_fee_code ON fee_setting_templates USING btree (fee_code);
CREATE INDEX feesettingtemplate_updated_at ON fee_setting_templates USING btree (updated_at);

CREATE UNIQUE INDEX fee_settings_org_code_unique ON fee_settings USING btree (organization_id, fee_code);
CREATE INDEX fee_settings_search_keywords_trgm ON fee_settings USING gin (search_keywords gin_trgm_ops);
CREATE INDEX feesetting_organization_id_enabled_sort_order ON fee_settings USING btree (organization_id, enabled, sort_order);
CREATE INDEX feesetting_updated_at ON fee_settings USING btree (updated_at);

CREATE UNIQUE INDEX financebillbatch_organization_id_batch_no ON finance_bill_batches USING btree (organization_id, batch_no);
CREATE INDEX financebillbatch_organization_id_created_at ON finance_bill_batches USING btree (organization_id, created_at);
CREATE UNIQUE INDEX financebillbatch_organization_id_idempotency_key ON finance_bill_batches USING btree (organization_id, idempotency_key);

CREATE UNIQUE INDEX finance_bill_lines_active_fee_unique ON finance_bill_lines USING btree (order_fee_id) WHERE (active = true);
CREATE INDEX finance_bill_lines_bill_id_active ON finance_bill_lines USING btree (bill_id, active);
CREATE INDEX finance_bill_lines_exchange_rate_setting_id ON finance_bill_lines USING btree (exchange_rate_setting_id);
CREATE INDEX finance_bill_lines_order_fee_id_active ON finance_bill_lines USING btree (order_fee_id, active);
CREATE INDEX finance_bill_lines_order_id ON finance_bill_lines USING btree (order_id);

CREATE INDEX finance_bills_exchange_rate_setting_id ON finance_bills USING btree (exchange_rate_setting_id);
CREATE INDEX finance_bills_search_keywords_trgm ON finance_bills USING gin (search_keywords gin_trgm_ops);
CREATE INDEX financebill_batch_id ON finance_bills USING btree (batch_id);
CREATE INDEX financebill_organization_id_bill_date ON finance_bills USING btree (organization_id, bill_date);
CREATE UNIQUE INDEX financebill_organization_id_bill_no ON finance_bills USING btree (organization_id, bill_no);
CREATE UNIQUE INDEX financebill_organization_id_idempotency_key ON finance_bills USING btree (organization_id, idempotency_key);
CREATE INDEX financebill_settlement_account_id ON finance_bills USING btree (settlement_account_id);
CREATE INDEX financebill_settlement_party_id_direction_currency ON finance_bills USING btree (settlement_party_id, direction, currency);

CREATE INDEX finance_cashflows_exchange_rate_setting_id ON finance_cashflows USING btree (exchange_rate_setting_id);
CREATE INDEX finance_cashflows_search_keywords_trgm ON finance_cashflows USING gin (search_keywords gin_trgm_ops);
CREATE INDEX financecashflow_bank_reference_no ON finance_cashflows USING btree (bank_reference_no);
CREATE UNIQUE INDEX financecashflow_organization_id_flow_no ON finance_cashflows USING btree (organization_id, flow_no);
CREATE UNIQUE INDEX financecashflow_organization_id_idempotency_key ON finance_cashflows USING btree (organization_id, idempotency_key);
CREATE INDEX financecashflow_organization_id_transaction_date ON finance_cashflows USING btree (organization_id, transaction_date);
CREATE INDEX financecashflow_settlement_party_id_direction_currency ON finance_cashflows USING btree (settlement_party_id, direction, currency);

CREATE INDEX financecommissionapplicationline_application_id ON finance_commission_application_lines USING btree (application_id);
CREATE UNIQUE INDEX financecommissionapplicationline_manual_unique ON finance_commission_application_lines USING btree (manual_adjustment_id);
CREATE INDEX financecommissionapplicationline_order_id ON finance_commission_application_lines USING btree (order_id);
CREATE INDEX financecommissionapplicationline_order_lookup ON finance_commission_application_lines USING btree (organization_id, employee_id, personnel_role, order_id);

CREATE INDEX financecommissionapplication_organization_id_application_month ON finance_commission_applications USING btree (organization_id, application_month);
CREATE UNIQUE INDEX financecommissionapplication_organization_id_employee_id_applic ON finance_commission_applications USING btree (organization_id, employee_id, application_month);
CREATE INDEX financecommissionapplication_organization_id_employee_id_status ON finance_commission_applications USING btree (organization_id, employee_id, status);
CREATE INDEX financecommissionapplication_updated_at ON finance_commission_applications USING btree (updated_at);

CREATE UNIQUE INDEX financecommissionmanualadjustment_org_key ON finance_commission_manual_adjustments USING btree (organization_id, idempotency_key);

CREATE INDEX financecommissionruleassignment_organization_id_employee_id_eff ON finance_commission_rule_assignments USING btree (organization_id, employee_id, effective_to);
CREATE UNIQUE INDEX financecommissionruleassignment_organization_id_rule_id_employe ON finance_commission_rule_assignments USING btree (organization_id, rule_id, employee_id, effective_from);
CREATE INDEX financecommissionruleassignment_rule_id_effective_to ON finance_commission_rule_assignments USING btree (rule_id, effective_to);
CREATE INDEX financecommissionruleassignment_updated_at ON finance_commission_rule_assignments USING btree (updated_at);

CREATE INDEX finance_commission_rules_search_keywords_trgm ON finance_commission_rules USING gin (search_keywords gin_trgm_ops);
CREATE INDEX financecommissionrule_org_enabled_role ON finance_commission_rules USING btree (organization_id, enabled, personnel_role);
CREATE UNIQUE INDEX financecommissionrule_org_name ON finance_commission_rules USING btree (organization_id, name);

CREATE UNIQUE INDEX finance_custom_setting_organization_unique ON finance_custom_settings USING btree (organization_id);
CREATE INDEX finance_custom_settings_updated_at ON finance_custom_settings USING btree (updated_at);

CREATE INDEX financeinvoicebill_bill_id_active ON finance_invoice_bills USING btree (bill_id, active);
CREATE INDEX financeinvoicebill_invoice_id_active ON finance_invoice_bills USING btree (invoice_id, active);

CREATE UNIQUE INDEX finance_invoice_command_org_key ON finance_invoice_commands USING btree (organization_id, idempotency_key);
CREATE INDEX financeinvoicecommand_updated_at ON finance_invoice_commands USING btree (updated_at);

CREATE UNIQUE INDEX finance_invoice_exemption_active_bill ON finance_invoice_exemptions USING btree (bill_id) WHERE (revoked_at IS NULL);
CREATE INDEX financeinvoiceexemption_organization_id_bill_id_created_at ON finance_invoice_exemptions USING btree (organization_id, bill_id, created_at);
CREATE INDEX financeinvoiceexemption_updated_at ON finance_invoice_exemptions USING btree (updated_at);

CREATE UNIQUE INDEX finance_invoice_fee_allocation_link_line ON finance_invoice_fee_allocations USING btree (invoice_bill_id, bill_line_id);
CREATE INDEX financeinvoicefeeallocation_bill_line_id ON finance_invoice_fee_allocations USING btree (bill_line_id);
CREATE INDEX financeinvoicefeeallocation_order_fee_id ON finance_invoice_fee_allocations USING btree (order_fee_id);
CREATE INDEX financeinvoicefeeallocation_updated_at ON finance_invoice_fee_allocations USING btree (updated_at);

CREATE UNIQUE INDEX finance_invoice_line_revision_no ON finance_invoice_lines USING btree (invoice_id, revision_number, line_no);

CREATE UNIQUE INDEX financeinvoicerevision_invoice_id_revision_number ON finance_invoice_revisions USING btree (invoice_id, revision_number);
CREATE INDEX financeinvoicerevision_updated_at ON finance_invoice_revisions USING btree (updated_at);

CREATE INDEX finance_invoices_exchange_rate_setting_id ON finance_invoices USING btree (exchange_rate_setting_id);
CREATE INDEX finance_invoices_search_keywords_trgm ON finance_invoices USING gin (search_keywords gin_trgm_ops);
CREATE INDEX financeinvoice_invoice_profile_id ON finance_invoices USING btree (invoice_profile_id);
CREATE UNIQUE INDEX financeinvoice_org_red_invoice_no ON finance_invoices USING btree (organization_id, red_invoice_no) WHERE (red_invoice_no IS NOT NULL);
CREATE UNIQUE INDEX financeinvoice_org_tax_invoice_no ON finance_invoices USING btree (organization_id, tax_invoice_no) WHERE (tax_invoice_no IS NOT NULL);
CREATE UNIQUE INDEX financeinvoice_organization_id_idempotency_key ON finance_invoices USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX financeinvoice_organization_id_record_no ON finance_invoices USING btree (organization_id, record_no);
CREATE INDEX financeinvoice_organization_id_status_created_at ON finance_invoices USING btree (organization_id, status, created_at);
CREATE INDEX financeinvoice_settlement_party_id_direction_currency ON finance_invoices USING btree (settlement_party_id, direction, currency);

CREATE INDEX financenettingallocation_bill_id ON finance_netting_allocations USING btree (bill_id);
CREATE INDEX financenettingallocation_netting_id ON finance_netting_allocations USING btree (netting_id);
CREATE INDEX financenettingallocation_updated_at ON finance_netting_allocations USING btree (updated_at);
CREATE UNIQUE INDEX netting_allocation_pair_unique ON finance_netting_allocations USING btree (netting_id, bill_id);

CREATE INDEX finance_nettings_search_keywords_trgm ON finance_nettings USING gin (search_keywords gin_trgm_ops);
CREATE INDEX financenetting_batch_id ON finance_nettings USING btree (batch_id);
CREATE INDEX financenetting_organization_id_created_at ON finance_nettings USING btree (organization_id, created_at);
CREATE UNIQUE INDEX financenetting_organization_id_idempotency_key ON finance_nettings USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX financenetting_organization_id_netting_no ON finance_nettings USING btree (organization_id, netting_no);
CREATE INDEX financenetting_settlement_party_id_currency ON finance_nettings USING btree (settlement_party_id, currency);
CREATE INDEX financenetting_updated_at ON finance_nettings USING btree (updated_at);

CREATE INDEX financeverificationallocation_bill_id ON finance_verification_allocations USING btree (bill_id);
CREATE INDEX financeverificationallocation_cashflow_id ON finance_verification_allocations USING btree (cashflow_id);
CREATE INDEX financeverificationallocation_verification_id ON finance_verification_allocations USING btree (verification_id);
CREATE UNIQUE INDEX verification_allocation_pair_unique ON finance_verification_allocations USING btree (verification_id, cashflow_id, bill_id);

CREATE INDEX finance_verifications_search_keywords_trgm ON finance_verifications USING gin (search_keywords gin_trgm_ops);
CREATE UNIQUE INDEX financeverification_org_idempotency ON finance_verifications USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX financeverification_org_no ON finance_verifications USING btree (organization_id, verification_no);
CREATE INDEX financeverification_org_verification_date ON finance_verifications USING btree (organization_id, verification_date);

CREATE UNIQUE INDEX loginratelimitbucket_key_hash ON login_rate_limit_buckets USING btree (key_hash);
CREATE INDEX loginratelimitbucket_updated_at ON login_rate_limit_buckets USING btree (updated_at);

CREATE INDEX master_data_items_search_keywords_trgm ON master_data_items USING gin (search_keywords gin_trgm_ops);
CREATE UNIQUE INDEX masterdataitem_kind_code ON master_data_items USING btree (kind, code);
CREATE INDEX masterdataitem_kind_enabled_sort_order ON master_data_items USING btree (kind, enabled, sort_order);
CREATE INDEX masterdataitem_kind_name ON master_data_items USING btree (kind, name);
CREATE INDEX masterdataitem_updated_at ON master_data_items USING btree (updated_at);

CREATE INDEX membership_organization_id_enabled ON memberships USING btree (organization_id, enabled);
CREATE INDEX membership_updated_at ON memberships USING btree (updated_at);
CREATE UNIQUE INDEX membership_user_id_organization_id ON memberships USING btree (user_id, organization_id);

CREATE UNIQUE INDEX notificationdelivery_background_task_id ON notification_deliveries USING btree (background_task_id);
CREATE INDEX notificationdelivery_recipient_user_id_created_at ON notification_deliveries USING btree (recipient_user_id, created_at);
CREATE INDEX notificationdelivery_resource_type_resource_id ON notification_deliveries USING btree (resource_type, resource_id);
CREATE INDEX notificationdelivery_updated_at ON notification_deliveries USING btree (updated_at);

CREATE UNIQUE INDEX numberrule_organization_id_document_type ON number_rules USING btree (organization_id, document_type);
CREATE INDEX numberrule_organization_id_enabled ON number_rules USING btree (organization_id, enabled);
CREATE INDEX numberrule_updated_at ON number_rules USING btree (updated_at);

CREATE UNIQUE INDEX numbersequence_rule_id_period_key ON number_sequences USING btree (rule_id, period_key);
CREATE INDEX numbersequence_updated_at ON number_sequences USING btree (updated_at);

CREATE UNIQUE INDEX objectstoragedeletion_background_task_id ON object_storage_deletions USING btree (background_task_id);
CREATE INDEX objectstoragedeletion_updated_at ON object_storage_deletions USING btree (updated_at);

CREATE UNIQUE INDEX orderabnormalcase_order_id_abnormal_case_id ON order_abnormal_cases USING btree (order_id, abnormal_case_id);
CREATE INDEX orderabnormalcase_order_id_status_marked_at ON order_abnormal_cases USING btree (order_id, status, marked_at);
CREATE INDEX orderabnormalcase_updated_at ON order_abnormal_cases USING btree (updated_at);

CREATE UNIQUE INDEX order_attachment_asset_object_key ON order_attachment_assets USING btree (object_key);
CREATE INDEX orderattachmentasset_organization_id_created_at ON order_attachment_assets USING btree (organization_id, created_at);
CREATE INDEX orderattachmentasset_updated_at ON order_attachment_assets USING btree (updated_at);

CREATE UNIQUE INDEX order_attachment_idempotency_key ON order_attachments USING btree (order_id, idempotency_key);
CREATE UNIQUE INDEX order_attachment_order_asset ON order_attachments USING btree (order_id, asset_id);
CREATE INDEX orderattachment_asset_id ON order_attachments USING btree (asset_id);
CREATE INDEX orderattachment_order_id_doc_type_created_at ON order_attachments USING btree (order_id, doc_type, created_at);
CREATE INDEX orderattachment_updated_at ON order_attachments USING btree (updated_at);

CREATE UNIQUE INDEX ordercargocategory_order_id_master_data_item_id ON order_cargo_categories USING btree (order_id, master_data_item_id);
CREATE INDEX ordercargocategory_updated_at ON order_cargo_categories USING btree (updated_at);

CREATE INDEX ordercargoitem_order_id ON order_cargo_items USING btree (order_id);
CREATE INDEX ordercargoitem_organization_id ON order_cargo_items USING btree (organization_id);
CREATE INDEX ordercargoitem_updated_at ON order_cargo_items USING btree (updated_at);

CREATE INDEX ordercommissionattribution_customer_role ON order_commission_attributions USING btree (customer_id, personnel_role);
CREATE UNIQUE INDEX ordercommissionattribution_order_employee_role ON order_commission_attributions USING btree (order_id, employee_id, personnel_role);
CREATE INDEX ordercommissionattribution_org_employee_role ON order_commission_attributions USING btree (organization_id, employee_id, personnel_role);

CREATE INDEX ordercontainerrequest_container_spec_id ON order_container_requests USING btree (container_spec_id);
CREATE UNIQUE INDEX ordercontainerrequest_order_id_container_spec_id ON order_container_requests USING btree (order_id, container_spec_id);
CREATE INDEX ordercontainerrequest_updated_at ON order_container_requests USING btree (updated_at);

CREATE INDEX ordercontainer_container_spec_id ON order_containers USING btree (container_spec_id);
CREATE INDEX ordercontainer_order_id ON order_containers USING btree (order_id);
CREATE UNIQUE INDEX ordercontainer_order_id_container_no ON order_containers USING btree (order_id, container_no);
CREATE INDEX ordercontainer_organization_id ON order_containers USING btree (organization_id);
CREATE INDEX ordercontainer_updated_at ON order_containers USING btree (updated_at);

CREATE UNIQUE INDEX order_fee_correction_one_pending ON order_fee_correction_requests USING btree (order_id) WHERE ((status)::text = 'PENDING'::text);
CREATE UNIQUE INDEX orderfeecorrectionrequest_organization_id_idempotency_key ON order_fee_correction_requests USING btree (organization_id, idempotency_key);
CREATE INDEX orderfeecorrectionrequest_organization_id_order_id_requested_at ON order_fee_correction_requests USING btree (organization_id, order_id, requested_at);
CREATE INDEX orderfeecorrectionrequest_updated_at ON order_fee_correction_requests USING btree (updated_at);

CREATE UNIQUE INDEX orderfeereviewevent_order_id_idempotency_key ON order_fee_review_events USING btree (order_id, idempotency_key);
CREATE INDEX orderfeereviewevent_organization_id_order_id_created_at ON order_fee_review_events USING btree (organization_id, order_id, created_at);
CREATE INDEX orderfeereviewevent_updated_at ON order_fee_review_events USING btree (updated_at);

CREATE UNIQUE INDEX order_fee_supplement_one_pending ON order_fee_supplement_requests USING btree (order_id) WHERE ((status)::text = 'PENDING'::text);
CREATE INDEX orderfeesupplementrequest_order_id_status ON order_fee_supplement_requests USING btree (order_id, status);
CREATE UNIQUE INDEX orderfeesupplementrequest_organization_id_idempotency_key ON order_fee_supplement_requests USING btree (organization_id, idempotency_key);
CREATE INDEX orderfeesupplementrequest_organization_id_order_id ON order_fee_supplement_requests USING btree (organization_id, order_id);
CREATE INDEX orderfeesupplementrequest_updated_at ON order_fee_supplement_requests USING btree (updated_at);

CREATE INDEX order_fees_search_keywords_trgm ON order_fees USING gin (search_keywords gin_trgm_ops);
CREATE INDEX orderfee_billing_unit_id ON order_fees USING btree (billing_unit_id);
CREATE UNIQUE INDEX orderfee_correction_request_id_economic_effect ON order_fees USING btree (correction_request_id, economic_effect);
CREATE INDEX orderfee_exchange_rate_setting_id ON order_fees USING btree (exchange_rate_setting_id);
CREATE INDEX orderfee_fee_setting_id ON order_fees USING btree (fee_setting_id);
CREATE INDEX orderfee_order_id_direction_created_at ON order_fees USING btree (order_id, direction, created_at);
CREATE UNIQUE INDEX orderfee_order_id_idempotency_key ON order_fees USING btree (order_id, idempotency_key);
CREATE INDEX orderfee_settlement_party_id_direction_currency ON order_fees USING btree (settlement_party_id, direction, currency);
CREATE UNIQUE INDEX orderfee_source_fee_id_economic_effect ON order_fees USING btree (source_fee_id, economic_effect) WHERE ((economic_effect)::text = 'DECREASE'::text);
CREATE UNIQUE INDEX orderfee_supplement_request_id ON order_fees USING btree (supplement_request_id);
CREATE INDEX orderfee_updated_at ON order_fees USING btree (updated_at);

CREATE INDEX orderimporthandlingevent_order_id_occurred_at ON order_import_handling_events USING btree (order_id, occurred_at);

CREATE UNIQUE INDEX orderimporthandling_order_id ON order_import_handlings USING btree (order_id);

CREATE INDEX orderlifecycleevent_order_dimension_changed_at ON order_lifecycle_events USING btree (order_id, dimension, changed_at);

CREATE UNIQUE INDEX order_lock_hbl_snapshot_unique ON order_lock_house_bill_snapshots USING btree (lock_record_id, house_bill_id);
CREATE INDEX orderlockhousebillsnapshot_organization_id_lock_record_id ON order_lock_house_bill_snapshots USING btree (organization_id, lock_record_id);

CREATE UNIQUE INDEX order_lock_record_idempotency_key ON order_lock_records USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX order_lock_record_order_generation ON order_lock_records USING btree (order_id, generation);
CREATE INDEX orderlockrecord_organization_id_locked_at ON order_lock_records USING btree (organization_id, locked_at);
CREATE INDEX orderlockrecord_organization_id_order_id ON order_lock_records USING btree (organization_id, order_id);

CREATE INDEX orderpersonnel_order_id ON order_personnels USING btree (order_id);
CREATE UNIQUE INDEX orderpersonnel_order_id_role ON order_personnels USING btree (order_id, role);
CREATE INDEX orderpersonnel_organization_id_role ON order_personnels USING btree (organization_id, role);
CREATE INDEX orderpersonnel_updated_at ON order_personnels USING btree (updated_at);
CREATE INDEX orderpersonnel_user_id_role ON order_personnels USING btree (user_id, role);

CREATE INDEX orderreleasepod_order_id_status ON order_release_pods USING btree (order_id, status);
CREATE INDEX orderreleasepod_sea_house_bill_id ON order_release_pods USING btree (sea_house_bill_id);
CREATE INDEX orderreleasepod_sea_master_bill_id ON order_release_pods USING btree (sea_master_bill_id);
CREATE INDEX orderreleasepod_shipping_document_id ON order_release_pods USING btree (shipping_document_id);
CREATE INDEX orderreleasepod_updated_at ON order_release_pods USING btree (updated_at);

CREATE UNIQUE INDEX ordershippingdocument_order_id_house_no ON order_shipping_documents USING btree (order_id, house_no);
CREATE INDEX ordershippingdocument_order_id_status ON order_shipping_documents USING btree (order_id, status);
CREATE INDEX ordershippingdocument_updated_at ON order_shipping_documents USING btree (updated_at);

CREATE UNIQUE INDEX order_unlock_approver_candidate_unique ON order_unlock_approver_candidates USING btree (request_id, user_id);
CREATE INDEX orderunlockapprovercandidate_request_id ON order_unlock_approver_candidates USING btree (request_id);

CREATE UNIQUE INDEX order_unlock_request_active_unique ON order_unlock_requests USING btree (order_id, lock_generation) WHERE ((status)::text = ANY (ARRAY['PENDING_DISPATCH'::character varying, 'PENDING_APPROVAL'::character varying, 'APPROVED_PENDING_APPLY'::character varying, 'DISPATCH_UNKNOWN'::character varying]));
CREATE UNIQUE INDEX order_unlock_request_idempotency_key ON order_unlock_requests USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX order_unlock_request_process_instance_id ON order_unlock_requests USING btree (dingtalk_process_instance_id) WHERE (dingtalk_process_instance_id IS NOT NULL);
CREATE INDEX orderunlockrequest_organization_id_order_id_created_at ON order_unlock_requests USING btree (organization_id, order_id, created_at);

CREATE INDEX order_organization_id_booking_no ON orders USING btree (organization_id, booking_no);
CREATE INDEX order_organization_id_business_type ON orders USING btree (organization_id, business_type);
CREATE INDEX order_organization_id_closure_status ON orders USING btree (organization_id, closure_status);
CREATE INDEX order_organization_id_customer_id ON orders USING btree (organization_id, customer_id);
CREATE INDEX order_organization_id_destination_location_id ON orders USING btree (organization_id, destination_location_id);
CREATE INDEX order_organization_id_flow_status ON orders USING btree (organization_id, flow_status);
CREATE UNIQUE INDEX order_organization_id_idempotency_key ON orders USING btree (organization_id, idempotency_key);
CREATE INDEX order_organization_id_is_shared ON orders USING btree (organization_id, is_shared);
CREATE INDEX order_organization_id_locked_at ON orders USING btree (organization_id, locked_at);
CREATE UNIQUE INDEX order_organization_id_order_no ON orders USING btree (organization_id, order_no);
CREATE INDEX order_organization_id_origin_location_id ON orders USING btree (organization_id, origin_location_id);
CREATE INDEX order_organization_id_shipping_line_id ON orders USING btree (organization_id, shipping_line_id);
CREATE INDEX order_organization_id_termination_status ON orders USING btree (organization_id, termination_status);
CREATE INDEX order_updated_at ON orders USING btree (updated_at);
CREATE INDEX orders_consignee_search_keywords_trgm ON orders USING gin (consignee_search_keywords gin_trgm_ops);
CREATE INDEX orders_organization_id_locked_at ON orders USING btree (organization_id, locked_at);
CREATE INDEX orders_search_keywords_trgm ON orders USING gin (search_keywords gin_trgm_ops);
CREATE INDEX orders_shipper_search_keywords_trgm ON orders USING gin (shipper_search_keywords gin_trgm_ops);

CREATE INDEX organization_base_currency ON organizations USING btree (base_currency);
CREATE UNIQUE INDEX organization_code ON organizations USING btree (code);
CREATE INDEX organization_parent_id ON organizations USING btree (parent_id);
CREATE INDEX organization_updated_at ON organizations USING btree (updated_at);
CREATE INDEX organizations_search_keywords_trgm ON organizations USING gin (search_keywords gin_trgm_ops);

CREATE UNIQUE INDEX partner_account_default_payable_key ON partner_accounts USING btree (partner_id, currency) WHERE is_default_payable;
CREATE UNIQUE INDEX partner_account_default_receivable_key ON partner_accounts USING btree (partner_id, currency) WHERE is_default_receivable;
CREATE INDEX partneraccount_partner_id_created_at ON partner_accounts USING btree (partner_id, created_at);
CREATE INDEX partneraccount_partner_id_enabled_currency ON partner_accounts USING btree (partner_id, enabled, currency);
CREATE INDEX partneraccount_updated_at ON partner_accounts USING btree (updated_at);

CREATE UNIQUE INDEX partner_alias_name_key ON partner_alias USING btree (partner_id, normalized_alias_name);
CREATE INDEX partner_alias_search_keywords_trgm ON partner_alias USING gin (search_keywords gin_trgm_ops);
CREATE INDEX partneralias_partner_id_sort_order ON partner_alias USING btree (partner_id, sort_order);
CREATE INDEX partneralias_updated_at ON partner_alias USING btree (updated_at);

CREATE INDEX partnerassignment_organization_id_role ON partner_assignments USING btree (organization_id, role);
CREATE UNIQUE INDEX partnerassignment_partner_id_role_sort_order ON partner_assignments USING btree (partner_id, role, sort_order);
CREATE INDEX partnerassignment_updated_at ON partner_assignments USING btree (updated_at);
CREATE INDEX partnerassignment_user_id_role ON partner_assignments USING btree (user_id, role);

CREATE UNIQUE INDEX partner_attachment_idempotency_key ON partner_attachments USING btree (partner_id, idempotency_key);
CREATE INDEX partnerattachment_partner_id_created_at ON partner_attachments USING btree (partner_id, created_at);
CREATE INDEX partnerattachment_updated_at ON partner_attachments USING btree (updated_at);

CREATE INDEX partner_contacts_search_keywords_trgm ON partner_contacts USING gin (search_keywords gin_trgm_ops);
CREATE UNIQUE INDEX partner_primary_contact_key ON partner_contacts USING btree (partner_id) WHERE is_primary;
CREATE INDEX partnercontact_partner_id ON partner_contacts USING btree (partner_id);
CREATE INDEX partnercontact_updated_at ON partner_contacts USING btree (updated_at);

CREATE UNIQUE INDEX partner_contract_no_key ON partner_contracts USING btree (partner_id, contract_no);
CREATE INDEX partnercontract_partner_id_start_date_end_date ON partner_contracts USING btree (partner_id, start_date, end_date);
CREATE INDEX partnercontract_partner_id_status ON partner_contracts USING btree (partner_id, status);
CREATE INDEX partnercontract_updated_at ON partner_contracts USING btree (updated_at);

CREATE UNIQUE INDEX partner_invoice_profile_default_key ON partner_invoice_profiles USING btree (organization_id, partner_id) WHERE is_default;
CREATE UNIQUE INDEX partner_invoice_profile_title_key ON partner_invoice_profiles USING btree (organization_id, partner_id, invoice_title);
CREATE INDEX partnerinvoiceprofile_organization_id_partner_id ON partner_invoice_profiles USING btree (organization_id, partner_id);
CREATE INDEX partnerinvoiceprofile_organization_id_taxpayer_identification_n ON partner_invoice_profiles USING btree (organization_id, taxpayer_identification_no);

CREATE UNIQUE INDEX partnerprofile_partner_id ON partner_profiles USING btree (partner_id);
CREATE INDEX partnerprofile_province_code_city_code_district_code ON partner_profiles USING btree (province_code, city_code, district_code);
CREATE INDEX partnerprofile_updated_at ON partner_profiles USING btree (updated_at);

CREATE UNIQUE INDEX partner_role_type_key ON partner_roles USING btree (partner_id, role_type);
CREATE INDEX partnerrole_partner_id_blacklisted ON partner_roles USING btree (partner_id, blacklisted);
CREATE INDEX partnerrole_role_type_enabled ON partner_roles USING btree (role_type, enabled);
CREATE INDEX partnerrole_updated_at ON partner_roles USING btree (updated_at);

CREATE UNIQUE INDEX partner_settlement_rule_role_key ON partner_settlement_rules USING btree (partner_role_id);
CREATE INDEX partnersettlementrule_updated_at ON partner_settlement_rules USING btree (updated_at);

CREATE UNIQUE INDEX partner_org_code_key ON partners USING btree (organization_id, code);
CREATE UNIQUE INDEX partner_org_name_key ON partners USING btree (organization_id, normalized_name);
CREATE UNIQUE INDEX partner_org_uscc_key ON partners USING btree (organization_id, unified_social_credit_code);
CREATE INDEX partner_organization_id_enabled ON partners USING btree (organization_id, enabled);
CREATE INDEX partner_updated_at ON partners USING btree (updated_at);
CREATE INDEX partners_search_keywords_trgm ON partners USING gin (search_keywords gin_trgm_ops);

CREATE UNIQUE INDEX passkey_credentials_rp_credential_key ON passkey_credentials USING btree (rp_id, credential_id);
CREATE INDEX passkey_credentials_user_rp ON passkey_credentials USING btree (user_id, rp_id);
CREATE INDEX passkeycredential_updated_at ON passkey_credentials USING btree (updated_at);

CREATE UNIQUE INDEX passwordresetchallenge_mobile_key_hash ON password_reset_challenges USING btree (mobile_key_hash);
CREATE UNIQUE INDEX passwordresetchallenge_token_hash ON password_reset_challenges USING btree (token_hash);
CREATE INDEX passwordresetchallenge_updated_at ON password_reset_challenges USING btree (updated_at);
CREATE INDEX passwordresetchallenge_user_id ON password_reset_challenges USING btree (user_id);

CREATE UNIQUE INDEX permission_key ON permissions USING btree (key);
CREATE INDEX permission_updated_at ON permissions USING btree (updated_at);

CREATE INDEX port_enabled_sort_order ON ports USING btree (enabled, sort_order);
CREATE INDEX port_updated_at ON ports USING btree (updated_at);
CREATE UNIQUE INDEX ports_locode_unique ON ports USING btree (un_locode);
CREATE INDEX ports_search_keywords_trgm ON ports USING gin (search_keywords gin_trgm_ops);

CREATE UNIQUE INDEX roleassignment_membership_id_role_id ON role_assignments USING btree (membership_id, role_id);
CREATE INDEX roleassignment_role_id ON role_assignments USING btree (role_id);
CREATE INDEX roleassignment_updated_at ON role_assignments USING btree (updated_at);

CREATE UNIQUE INDEX role_organization_id_code ON roles USING btree (organization_id, code);
CREATE INDEX role_organization_id_enabled ON roles USING btree (organization_id, enabled);
CREATE INDEX role_updated_at ON roles USING btree (updated_at);

CREATE UNIQUE INDEX sea_doc_mode_change_idempotency_key ON sea_document_mode_change_events USING btree (organization_id, idempotency_key);
CREATE INDEX seadocumentmodechangeevent_organization_id_order_id ON sea_document_mode_change_events USING btree (organization_id, order_id);
CREATE INDEX seadocumentmodechangeevent_organization_id_request_fingerprint ON sea_document_mode_change_events USING btree (organization_id, request_fingerprint);

CREATE UNIQUE INDEX sea_document_void_idempotency_key ON sea_document_void_events USING btree (organization_id, idempotency_key);
CREATE INDEX seadocumentvoidevent_organization_id_document_type ON sea_document_void_events USING btree (organization_id, document_type);
CREATE INDEX seadocumentvoidevent_organization_id_house_bill_id ON sea_document_void_events USING btree (organization_id, house_bill_id);
CREATE INDEX seadocumentvoidevent_organization_id_master_bill_id ON sea_document_void_events USING btree (organization_id, master_bill_id);

CREATE UNIQUE INDEX sea_hbl_version_house_version_no ON sea_house_bill_versions USING btree (house_bill_id, version_no);
CREATE UNIQUE INDEX sea_hbl_version_idempotency_key ON sea_house_bill_versions USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX sea_hbl_version_source_hash ON sea_house_bill_versions USING btree (house_bill_id, source_entity_version, content_hash);
CREATE INDEX seahousebillversion_organization_id_house_bill_id ON sea_house_bill_versions USING btree (organization_id, house_bill_id);
CREATE INDEX seahousebillversion_organization_id_order_id ON sea_house_bill_versions USING btree (organization_id, order_id);

CREATE UNIQUE INDEX idx_sea_house_bills_batch_no_unique ON sea_house_bills USING btree (master_bill_id, normalized_house_no);
CREATE UNIQUE INDEX idx_sea_house_bills_current_order_unique ON sea_house_bills USING btree (order_id) WHERE ((status)::text = ANY (ARRAY['DRAFT'::character varying, 'CONFIRMED'::character varying, 'RELEASED'::character varying]));
CREATE INDEX seahousebill_organization_id_master_bill_id ON sea_house_bills USING btree (organization_id, master_bill_id);
CREATE INDEX seahousebill_organization_id_order_id ON sea_house_bills USING btree (organization_id, order_id);
CREATE INDEX seahousebill_updated_at ON sea_house_bills USING btree (updated_at);

CREATE UNIQUE INDEX idx_sea_mbl_order_links_active_order ON sea_master_bill_order_links USING btree (order_id) WHERE ((status)::text = 'ACTIVE'::text);
CREATE INDEX seamasterbillorderlink_organization_id_master_bill_id ON sea_master_bill_order_links USING btree (organization_id, master_bill_id);
CREATE INDEX seamasterbillorderlink_organization_id_order_id ON sea_master_bill_order_links USING btree (organization_id, order_id);
CREATE INDEX seamasterbillorderlink_organization_id_transport_execution_id ON sea_master_bill_order_links USING btree (organization_id, transport_execution_id);
CREATE INDEX seamasterbillorderlink_updated_at ON sea_master_bill_order_links USING btree (updated_at);

CREATE UNIQUE INDEX sea_mbl_version_idempotency_key ON sea_master_bill_versions USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX sea_mbl_version_master_version_no ON sea_master_bill_versions USING btree (master_bill_id, version_no);
CREATE UNIQUE INDEX sea_mbl_version_source_hash ON sea_master_bill_versions USING btree (master_bill_id, source_entity_version, content_hash);
CREATE INDEX seamasterbillversion_organization_id_master_bill_id ON sea_master_bill_versions USING btree (organization_id, master_bill_id);

CREATE UNIQUE INDEX sea_master_bill_business_no ON sea_master_bills USING btree (organization_id, business_type, shipping_line_id, normalized_master_no);
CREATE INDEX seamasterbill_organization_id_business_type ON sea_master_bills USING btree (organization_id, business_type);
CREATE INDEX seamasterbill_updated_at ON sea_master_bills USING btree (updated_at);

CREATE UNIQUE INDEX sea_order_reassignment_event_idempotency_key ON sea_order_reassignment_events USING btree (organization_id, idempotency_key);
CREATE INDEX seaorderreassignmentevent_organization_id_order_id_created_at ON sea_order_reassignment_events USING btree (organization_id, order_id, created_at);
CREATE INDEX seaorderreassignmentevent_organization_id_request_fingerprint ON sea_order_reassignment_events USING btree (organization_id, request_fingerprint);

CREATE UNIQUE INDEX sea_order_split_event_idempotency_key ON sea_order_split_events USING btree (organization_id, idempotency_key);
CREATE INDEX seaordersplitevent_organization_id_request_fingerprint ON sea_order_split_events USING btree (organization_id, request_fingerprint);
CREATE INDEX seaordersplitevent_organization_id_source_order_id_created_at ON sea_order_split_events USING btree (organization_id, source_order_id, created_at);

CREATE UNIQUE INDEX sea_order_split_result_client_key ON sea_order_split_results USING btree (split_event_id, client_result_key);
CREATE UNIQUE INDEX sea_order_split_result_sequence ON sea_order_split_results USING btree (split_event_id, sequence);
CREATE INDEX seaordersplitresult_organization_id_order_id ON sea_order_split_results USING btree (organization_id, order_id);

CREATE UNIQUE INDEX sea_shared_cntr_alloc_unique ON sea_shared_container_allocations USING btree (shared_container_id, cargo_item_id);
CREATE INDEX seasharedcontainerallocation_organization_id_house_bill_id ON sea_shared_container_allocations USING btree (organization_id, house_bill_id);
CREATE INDEX seasharedcontainerallocation_organization_id_order_id ON sea_shared_container_allocations USING btree (organization_id, order_id);
CREATE INDEX seasharedcontainerallocation_organization_id_shared_container_i ON sea_shared_container_allocations USING btree (organization_id, shared_container_id);
CREATE INDEX seasharedcontainerallocation_updated_at ON sea_shared_container_allocations USING btree (updated_at);

CREATE UNIQUE INDEX sea_shared_container_execution_no ON sea_shared_containers USING btree (transport_execution_id, container_no);
CREATE INDEX seasharedcontainer_organization_id_container_spec_id ON sea_shared_containers USING btree (organization_id, container_spec_id);
CREATE INDEX seasharedcontainer_organization_id_transport_execution_id ON sea_shared_containers USING btree (organization_id, transport_execution_id);
CREATE INDEX seasharedcontainer_updated_at ON sea_shared_containers USING btree (updated_at);

CREATE UNIQUE INDEX sea_te_version_idempotency_key ON sea_transport_execution_versions USING btree (organization_id, idempotency_key);
CREATE UNIQUE INDEX sea_te_version_source_hash ON sea_transport_execution_versions USING btree (transport_execution_id, source_entity_version, content_hash);
CREATE UNIQUE INDEX sea_te_version_transport_version_no ON sea_transport_execution_versions USING btree (transport_execution_id, version_no);
CREATE INDEX seatransportexecutionversion_organization_id_transport_executio ON sea_transport_execution_versions USING btree (organization_id, transport_execution_id);

CREATE INDEX seatransportexecution_organization_id_origin_location_id_discha ON sea_transport_executions USING btree (organization_id, origin_location_id, discharge_location_id);
CREATE INDEX seatransportexecution_organization_id_shipping_line_id ON sea_transport_executions USING btree (organization_id, shipping_line_id);
CREATE INDEX seatransportexecution_updated_at ON sea_transport_executions USING btree (updated_at);

CREATE INDEX session_expires_at_revoked_at ON sessions USING btree (expires_at, revoked_at);
CREATE INDEX session_updated_at ON sessions USING btree (updated_at);
CREATE INDEX session_user_id_expires_at ON sessions USING btree (user_id, expires_at);
CREATE UNIQUE INDEX sessions_token_hash_key ON sessions USING btree (token_hash);

CREATE UNIQUE INDEX shippinglinecontainerprefix_prefix ON shipping_line_container_prefixes USING btree (prefix);
CREATE UNIQUE INDEX shippinglinecontainerprefix_shipping_line_id_prefix ON shipping_line_container_prefixes USING btree (shipping_line_id, prefix);
CREATE INDEX shippinglinecontainerprefix_updated_at ON shipping_line_container_prefixes USING btree (updated_at);

CREATE INDEX shipping_lines_search_keywords_trgm ON shipping_lines USING gin (search_keywords gin_trgm_ops);
CREATE INDEX shippingline_enabled_sort_order ON shipping_lines USING btree (enabled, sort_order);
CREATE UNIQUE INDEX shippingline_scac_code ON shipping_lines USING btree (scac_code);
CREATE INDEX shippingline_updated_at ON shipping_lines USING btree (updated_at);

CREATE INDEX taxable_services_search_keywords_trgm ON taxable_services USING gin (search_keywords gin_trgm_ops);
CREATE INDEX taxableservice_organization_id_enabled_name ON taxable_services USING btree (organization_id, enabled, name);
CREATE UNIQUE INDEX taxableservice_organization_id_name ON taxable_services USING btree (organization_id, name);
CREATE INDEX taxableservice_updated_at ON taxable_services USING btree (updated_at);

CREATE INDEX user_dingtalk_mobile_normalized ON users USING btree (dingtalk_mobile_normalized);
CREATE INDEX user_dingtalk_requested_organization_id ON users USING btree (dingtalk_requested_organization_id);
CREATE UNIQUE INDEX user_dingtalk_unionid ON users USING btree (dingtalk_unionid);
CREATE UNIQUE INDEX user_dingtalk_userid ON users USING btree (dingtalk_userid);
CREATE INDEX user_email ON users USING btree (email);
CREATE INDEX user_updated_at ON users USING btree (updated_at);
CREATE UNIQUE INDEX user_username ON users USING btree (username) WHERE ((username IS NOT NULL) AND ((username)::text <> ''::text));
CREATE INDEX users_search_keywords_trgm ON users USING gin (search_keywords gin_trgm_ops);

-- 业务触发器。
CREATE TRIGGER background_tasks_schedule_changed AFTER INSERT OR UPDATE OF kind, status, next_run_at, lease_expires_at ON background_tasks FOR EACH ROW EXECUTE FUNCTION notify_background_task_schedule();

CREATE TRIGGER check_sea_house_bill_current_version_trigger BEFORE INSERT OR UPDATE OF current_version_id ON sea_house_bills FOR EACH ROW EXECUTE FUNCTION check_sea_house_bill_current_version();

CREATE TRIGGER check_sea_master_bill_current_version_trigger BEFORE INSERT OR UPDATE OF current_version_id ON sea_master_bills FOR EACH ROW EXECUTE FUNCTION check_sea_master_bill_current_version();

CREATE TRIGGER dingtalk_approval_inbox_schedule_changed AFTER INSERT OR UPDATE OF status, next_run_at, processing_expires_at ON ding_talk_approval_inbox_events FOR EACH ROW EXECUTE FUNCTION notify_background_task_schedule();
