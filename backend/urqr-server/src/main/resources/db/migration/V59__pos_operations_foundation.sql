-- Additive backend foundation for chair operations, courses, stock, shifts,
-- refunds, Manager void approvals, and shared kitchen SLA policy.
-- Existing order, payment, receipt, and chair identifiers remain unchanged.

ALTER TABLE dining_chair
    ADD COLUMN IF NOT EXISTS physical_table_id VARCHAR(96);
ALTER TABLE menu_item
    ADD COLUMN IF NOT EXISTS inventory_available BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'dining_chair'::regclass
                    AND conname = 'fk_dining_chair_physical_table') THEN
        ALTER TABLE dining_chair ADD CONSTRAINT fk_dining_chair_physical_table
            FOREIGN KEY (hotel_id, physical_table_id)
            REFERENCES dining_table (hotel_id, id) ON DELETE RESTRICT;
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS ix_dining_chair_physical_table
    ON dining_chair (hotel_id, physical_table_id, chair_code)
    WHERE physical_table_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS service_session (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    chair_id VARCHAR(96) NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    opened_by VARCHAR(96),
    assigned_waiter_id VARCHAR(96),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    closed_at TIMESTAMPTZ,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_service_session_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_service_session_chair FOREIGN KEY (hotel_id, chair_id)
        REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_service_session_waiter FOREIGN KEY (hotel_id, assigned_waiter_id)
        REFERENCES staff_user (hotel_id, id) ON DELETE SET NULL (assigned_waiter_id),
    CONSTRAINT ck_service_session_state CHECK (state IN ('ACTIVE', 'CLOSED')),
    CONSTRAINT ck_service_session_dates CHECK
        ((state = 'ACTIVE' AND closed_at IS NULL) OR (state = 'CLOSED' AND closed_at IS NOT NULL))
);

-- Give pre-existing live chair orders a shared session without changing their order IDs.
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS service_session_id VARCHAR(96);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS split_from_order_id VARCHAR(96);
INSERT INTO service_session(id, hotel_id, chair_id, opened_by, assigned_waiter_id, opened_at)
SELECT 'LEGACY-' || substr(md5(o.hotel_id || ':' || o.chair_id), 1, 32),
       o.hotel_id, o.chair_id, min(o.created_by), chair.assigned_waiter_id,
       min(o.created_at)
  FROM pos_order o
  JOIN dining_chair chair ON chair.hotel_id = o.hotel_id AND chair.id = o.chair_id
 WHERE o.chair_id IS NOT NULL AND o.status <> 'CANCELLED' AND o.vacated_at IS NULL
 GROUP BY o.hotel_id, o.chair_id, chair.assigned_waiter_id
ON CONFLICT DO NOTHING;

UPDATE pos_order o
   SET service_session_id = session.id
  FROM service_session session
 WHERE o.hotel_id = session.hotel_id AND o.chair_id = session.chair_id
   AND session.state = 'ACTIVE' AND o.service_session_id IS NULL
   AND o.status <> 'CANCELLED' AND o.vacated_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uk_service_session_active_chair
    ON service_session (hotel_id, chair_id) WHERE state = 'ACTIVE';
CREATE INDEX IF NOT EXISTS ix_service_session_waiter_active
    ON service_session (hotel_id, assigned_waiter_id, opened_at DESC) WHERE state = 'ACTIVE';

ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS service_session_id VARCHAR(96);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS split_from_order_id VARCHAR(96);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'pos_order'::regclass
                    AND conname = 'fk_pos_order_service_session') THEN
        ALTER TABLE pos_order ADD CONSTRAINT fk_pos_order_service_session
            FOREIGN KEY (hotel_id, service_session_id)
            REFERENCES service_session (hotel_id, id) ON DELETE RESTRICT;
    END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS ix_pos_order_service_session
    ON pos_order (hotel_id, service_session_id, created_at) WHERE service_session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS session_location_history (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    service_session_id VARCHAR(96) NOT NULL,
    action VARCHAR(16) NOT NULL,
    source_chair_id VARCHAR(96),
    target_chair_id VARCHAR(96) NOT NULL,
    actor_id VARCHAR(96) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT fk_session_history_session FOREIGN KEY (hotel_id, service_session_id)
        REFERENCES service_session (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_session_history_source_chair FOREIGN KEY (hotel_id, source_chair_id)
        REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_session_history_target_chair FOREIGN KEY (hotel_id, target_chair_id)
        REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_session_history_action CHECK (action IN ('TRANSFER', 'MERGE', 'SPLIT'))
);
CREATE INDEX IF NOT EXISTS ix_session_location_history
    ON session_location_history (hotel_id, service_session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chair_operation_idempotency (
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(96) NOT NULL,
    operation VARCHAR(16) NOT NULL,
    response JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (hotel_id, idempotency_key),
    CONSTRAINT ck_chair_operation_kind CHECK (operation IN ('TRANSFER', 'MERGE', 'SPLIT'))
);

CREATE TABLE IF NOT EXISTS chair_bill_group (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    idempotency_key VARCHAR(96) NOT NULL,
    created_by VARCHAR(96) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    closed_at TIMESTAMPTZ,
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT uk_chair_bill_group_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT uk_chair_bill_group_idempotency UNIQUE (hotel_id, idempotency_key),
    CONSTRAINT ck_chair_bill_group_status CHECK (status IN ('OPEN', 'SETTLED', 'CANCELLED'))
);

CREATE TABLE IF NOT EXISTS chair_bill_group_member (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    bill_group_id VARCHAR(96) NOT NULL,
    chair_id VARCHAR(96) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    removed_at TIMESTAMPTZ,
    CONSTRAINT fk_bill_group_member_group FOREIGN KEY (hotel_id, bill_group_id)
        REFERENCES chair_bill_group (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bill_group_member_chair FOREIGN KEY (hotel_id, chair_id)
        REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_bill_group_member_dates CHECK
        ((active AND removed_at IS NULL) OR (NOT active AND removed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_chair_bill_group_active_chair
    ON chair_bill_group_member (hotel_id, chair_id) WHERE active;
CREATE INDEX IF NOT EXISTS ix_chair_bill_group_member_group
    ON chair_bill_group_member (hotel_id, bill_group_id, active);

CREATE TABLE IF NOT EXISTS chair_bill_group_order (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    bill_group_id VARCHAR(96) NOT NULL,
    order_id VARCHAR(96) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    removed_at TIMESTAMPTZ,
    CONSTRAINT fk_bill_group_order_group FOREIGN KEY (hotel_id, bill_group_id)
        REFERENCES chair_bill_group (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bill_group_order_order FOREIGN KEY (hotel_id, order_id)
        REFERENCES pos_order (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_bill_group_order_dates CHECK
        ((active AND removed_at IS NULL) OR (NOT active AND removed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_chair_bill_group_active_order
    ON chair_bill_group_order (hotel_id, order_id) WHERE active;
CREATE INDEX IF NOT EXISTS ix_chair_bill_group_order_group
    ON chair_bill_group_order (hotel_id, bill_group_id, active);

CREATE TABLE IF NOT EXISTS chair_bill_group_item (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    bill_group_id VARCHAR(96) NOT NULL,
    order_item_id VARCHAR(96) NOT NULL,
    quantity INTEGER NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT fk_bill_group_item_group FOREIGN KEY (hotel_id, bill_group_id)
        REFERENCES chair_bill_group (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bill_group_item_order_item FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_bill_group_item_quantity CHECK (quantity BETWEEN 1 AND 999)
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_chair_bill_group_active_item
    ON chair_bill_group_item (hotel_id, order_item_id) WHERE active;
CREATE INDEX IF NOT EXISTS ix_chair_bill_group_item_group
    ON chair_bill_group_item (hotel_id, bill_group_id, active);

CREATE TABLE IF NOT EXISTS order_course (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    order_id VARCHAR(96) NOT NULL,
    course_number INTEGER NOT NULL,
    label VARCHAR(80) NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'HELD',
    fired_at TIMESTAMPTZ,
    fired_by VARCHAR(96),
    completed_at TIMESTAMPTZ,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_order_course_hotel_order_number UNIQUE (hotel_id, order_id, course_number),
    CONSTRAINT uk_order_course_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_order_course_order FOREIGN KEY (hotel_id, order_id)
        REFERENCES pos_order (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT ck_order_course_number CHECK (course_number BETWEEN 1 AND 20),
    CONSTRAINT ck_order_course_state CHECK (state IN ('HELD', 'FIRED', 'COMPLETED')),
    CONSTRAINT ck_order_course_fired CHECK ((state = 'HELD' AND fired_at IS NULL) OR
        (state IN ('FIRED', 'COMPLETED') AND fired_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_order_course_state
    ON order_course (hotel_id, state, fired_at) WHERE state <> 'COMPLETED';

ALTER TABLE order_item ADD COLUMN IF NOT EXISTS course_number INTEGER NOT NULL DEFAULT 1;
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS kitchen_queued_at TIMESTAMPTZ;
UPDATE order_item SET kitchen_queued_at = COALESCE(created_at, kitchen_updated_at, clock_timestamp())
 WHERE kitchen_queued_at IS NULL;
ALTER TABLE order_item ALTER COLUMN kitchen_queued_at SET DEFAULT clock_timestamp();
ALTER TABLE order_item ALTER COLUMN kitchen_queued_at SET NOT NULL;
INSERT INTO order_course (id, hotel_id, order_id, course_number, label, state, fired_at, created_at, updated_at)
SELECT 'CRS-' || o.id, o.hotel_id, o.id, 1, 'Course 1', 'FIRED', COALESCE(o.created_at, clock_timestamp()),
       COALESCE(o.created_at, clock_timestamp()), COALESCE(o.updated_at, clock_timestamp())
  FROM pos_order o
 WHERE NOT EXISTS (SELECT 1 FROM order_course c
                    WHERE c.hotel_id = o.hotel_id AND c.order_id = o.id AND c.course_number = 1);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'order_item'::regclass
                    AND conname = 'fk_order_item_course') THEN
        ALTER TABLE order_item ADD CONSTRAINT fk_order_item_course
            FOREIGN KEY (hotel_id, order_id, course_number)
            REFERENCES order_course (hotel_id, order_id, course_number) ON DELETE RESTRICT;
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS inventory_ingredient (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    base_unit VARCHAR(16) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_inventory_ingredient_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT uk_inventory_ingredient_name UNIQUE (hotel_id, name)
);

CREATE TABLE IF NOT EXISTS inventory_balance (
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    ingredient_id VARCHAR(96) NOT NULL,
    available_quantity NUMERIC(14,3) NOT NULL DEFAULT 0,
    reserved_quantity NUMERIC(14,3) NOT NULL DEFAULT 0,
    version BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (hotel_id, ingredient_id),
    CONSTRAINT fk_inventory_balance_ingredient FOREIGN KEY (hotel_id, ingredient_id)
        REFERENCES inventory_ingredient (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_inventory_balance_nonnegative CHECK
        (available_quantity >= 0 AND reserved_quantity >= 0 AND reserved_quantity <= available_quantity)
);

CREATE TABLE IF NOT EXISTS recipe_component (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    menu_item_id VARCHAR(96),
    menu_item_addon_id VARCHAR(96),
    ingredient_id VARCHAR(96) NOT NULL,
    quantity_per_unit NUMERIC(14,3) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_recipe_component_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_recipe_component_menu_item FOREIGN KEY (hotel_id, menu_item_id)
        REFERENCES menu_item (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_recipe_component_ingredient FOREIGN KEY (hotel_id, ingredient_id)
        REFERENCES inventory_ingredient (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_recipe_component_target CHECK ((menu_item_id IS NOT NULL) <> (menu_item_addon_id IS NOT NULL)),
    CONSTRAINT ck_recipe_component_quantity CHECK (quantity_per_unit > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_recipe_component_item
    ON recipe_component (hotel_id, menu_item_id, ingredient_id) WHERE active AND menu_item_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_recipe_component_addon
    ON recipe_component (hotel_id, menu_item_addon_id, ingredient_id) WHERE active AND menu_item_addon_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_recipe_component_item_active
    ON recipe_component (hotel_id, menu_item_id) WHERE active;

CREATE TABLE IF NOT EXISTS inventory_reservation (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    order_item_id VARCHAR(96) NOT NULL,
    ingredient_id VARCHAR(96) NOT NULL,
    quantity NUMERIC(14,3) NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'RESERVED',
    reserved_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    completed_at TIMESTAMPTZ,
    CONSTRAINT fk_inventory_reservation_item FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_inventory_reservation_ingredient FOREIGN KEY (hotel_id, ingredient_id)
        REFERENCES inventory_ingredient (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_inventory_reservation_quantity CHECK (quantity > 0),
    CONSTRAINT ck_inventory_reservation_state CHECK (state IN ('RESERVED', 'CONSUMED', 'RELEASED', 'WASTED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_inventory_reservation_item_ingredient
    ON inventory_reservation (hotel_id, order_item_id, ingredient_id);
CREATE INDEX IF NOT EXISTS ix_inventory_reservation_state
    ON inventory_reservation (hotel_id, state, order_item_id);

CREATE TABLE IF NOT EXISTS inventory_movement (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    ingredient_id VARCHAR(96) NOT NULL,
    order_item_id VARCHAR(96),
    movement_type VARCHAR(20) NOT NULL,
    quantity_delta NUMERIC(14,3) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    actor_id VARCHAR(96) NOT NULL,
    idempotency_key VARCHAR(96) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT fk_inventory_movement_ingredient FOREIGN KEY (hotel_id, ingredient_id)
        REFERENCES inventory_ingredient (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_movement_item FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE SET NULL (order_item_id),
    CONSTRAINT uk_inventory_movement_idempotency UNIQUE (hotel_id, idempotency_key),
    CONSTRAINT ck_inventory_movement_type CHECK
        (movement_type IN ('RECEIPT', 'ADJUSTMENT', 'RESERVE', 'RELEASE', 'CONSUME', 'WASTE')),
    CONSTRAINT ck_inventory_movement_nonzero CHECK (quantity_delta <> 0)
);
CREATE INDEX IF NOT EXISTS ix_inventory_movement_ingredient
    ON inventory_movement (hotel_id, ingredient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cashier_shift (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    operator_id VARCHAR(96) NOT NULL,
    drawer_code VARCHAR(48) NOT NULL,
    state VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    opening_float NUMERIC(12,2) NOT NULL,
    closing_count NUMERIC(12,2),
    expected_cash NUMERIC(12,2),
    variance NUMERIC(12,2),
    business_date DATE NOT NULL,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    closed_at TIMESTAMPTZ,
    close_reason VARCHAR(500),
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT uk_cashier_shift_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_cashier_shift_operator FOREIGN KEY (hotel_id, operator_id)
        REFERENCES staff_user (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_cashier_shift_state CHECK (state IN ('OPEN', 'CLOSED')),
    CONSTRAINT ck_cashier_shift_amounts CHECK (opening_float >= 0 AND
        (closing_count IS NULL OR closing_count >= 0) AND
        (expected_cash IS NULL OR expected_cash >= 0)),
    CONSTRAINT ck_cashier_shift_dates CHECK
        ((state = 'OPEN' AND closed_at IS NULL) OR (state = 'CLOSED' AND closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_cashier_shift_open_operator_drawer
    ON cashier_shift (hotel_id, operator_id, drawer_code) WHERE state = 'OPEN';
CREATE INDEX IF NOT EXISTS ix_cashier_shift_hotel_date
    ON cashier_shift (hotel_id, business_date, opened_at DESC);

ALTER TABLE payment ADD COLUMN IF NOT EXISTS cashier_shift_id VARCHAR(96);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'payment'::regclass
                    AND conname = 'fk_payment_cashier_shift') THEN
        ALTER TABLE payment ADD CONSTRAINT fk_payment_cashier_shift
            FOREIGN KEY (hotel_id, cashier_shift_id) REFERENCES cashier_shift (hotel_id, id) ON DELETE RESTRICT;
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS cash_movement (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    shift_id VARCHAR(96) NOT NULL,
    payment_id VARCHAR(96),
    movement_type VARCHAR(20) NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    actor_id VARCHAR(96) NOT NULL,
    idempotency_key VARCHAR(96) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT fk_cash_movement_shift FOREIGN KEY (hotel_id, shift_id)
        REFERENCES cashier_shift (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_cash_movement_payment FOREIGN KEY (hotel_id, payment_id)
        REFERENCES payment (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT uk_cash_movement_idempotency UNIQUE (hotel_id, idempotency_key),
    CONSTRAINT ck_cash_movement_type CHECK
        (movement_type IN ('CASH_SALE', 'CASH_REFUND', 'PAID_IN', 'PAID_OUT', 'ADJUSTMENT')),
    CONSTRAINT ck_cash_movement_amount CHECK (amount <> 0 AND
        (movement_type = 'ADJUSTMENT' OR amount > 0))
);
CREATE INDEX IF NOT EXISTS ix_cash_movement_shift
    ON cash_movement (hotel_id, shift_id, created_at, id);

CREATE TABLE IF NOT EXISTS z_report_snapshot (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    shift_id VARCHAR(96) NOT NULL,
    snapshot JSONB NOT NULL,
    closed_by VARCHAR(96) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_z_report_shift UNIQUE (hotel_id, shift_id),
    CONSTRAINT fk_z_report_shift FOREIGN KEY (hotel_id, shift_id)
        REFERENCES cashier_shift (hotel_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS payment_refund (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    payment_id VARCHAR(96) NOT NULL,
    provider_refund_id VARCHAR(96),
    amount NUMERIC(12,2) NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'REQUESTED',
    reason VARCHAR(500) NOT NULL,
    requested_by VARCHAR(96) NOT NULL,
    idempotency_key VARCHAR(96) NOT NULL,
    provider_error VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    completed_at TIMESTAMPTZ,
    CONSTRAINT fk_payment_refund_payment FOREIGN KEY (hotel_id, payment_id)
        REFERENCES payment (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT uk_payment_refund_idempotency UNIQUE (hotel_id, idempotency_key),
    CONSTRAINT ck_payment_refund_amount CHECK (amount > 0),
    CONSTRAINT ck_payment_refund_state CHECK (state IN ('REQUESTED', 'PENDING', 'SUCCEEDED', 'FAILED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_payment_refund_provider_id
    ON payment_refund (hotel_id, provider_refund_id) WHERE provider_refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payment_refund_payment
    ON payment_refund (hotel_id, payment_id, created_at DESC);
ALTER TABLE payment ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'payment'::regclass
                    AND conname = 'ck_payment_refunded_amount') THEN
        ALTER TABLE payment ADD CONSTRAINT ck_payment_refunded_amount
            CHECK (refunded_amount >= 0 AND refunded_amount <= amount);
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS manager_void_credential (
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    manager_id VARCHAR(96) NOT NULL,
    credential_hash VARCHAR(100) NOT NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (hotel_id, manager_id),
    CONSTRAINT fk_manager_void_credential_manager FOREIGN KEY (hotel_id, manager_id)
        REFERENCES staff_user (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT ck_manager_void_credential_attempts CHECK (failed_attempts BETWEEN 0 AND 20)
);

CREATE TABLE IF NOT EXISTS manager_void_approval (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    manager_id VARCHAR(96) NOT NULL,
    order_id VARCHAR(96) NOT NULL,
    order_item_id VARCHAR(96) NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    kitchen_status_snapshot VARCHAR(20) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_manager_void_approval_token UNIQUE (token_hash),
    CONSTRAINT fk_manager_void_approval_manager FOREIGN KEY (hotel_id, manager_id)
        REFERENCES staff_user (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_manager_void_approval_order FOREIGN KEY (hotel_id, order_id)
        REFERENCES pos_order (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_manager_void_approval_item FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ix_manager_void_approval_expiry
    ON manager_void_approval (hotel_id, expires_at) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS kitchen_sla_policy (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    station_code VARCHAR(32) NOT NULL DEFAULT 'ALL',
    warning_seconds INTEGER NOT NULL DEFAULT 300,
    overdue_seconds INTEGER NOT NULL DEFAULT 720,
    start_event VARCHAR(16) NOT NULL DEFAULT 'ITEM_QUEUED',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by VARCHAR(96) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_kitchen_sla_hotel_station UNIQUE (hotel_id, station_code),
    CONSTRAINT ck_kitchen_sla_thresholds CHECK
        (warning_seconds BETWEEN 30 AND 86400 AND overdue_seconds > warning_seconds AND overdue_seconds <= 172800),
    CONSTRAINT ck_kitchen_sla_start_event CHECK (start_event IN ('ITEM_QUEUED', 'COURSE_FIRED'))
);

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'service_session', 'session_location_history', 'chair_operation_idempotency', 'chair_bill_group',
        'chair_bill_group_member', 'chair_bill_group_order', 'chair_bill_group_item',
        'order_course', 'inventory_ingredient', 'inventory_balance', 'recipe_component',
        'inventory_reservation', 'inventory_movement', 'cashier_shift', 'cash_movement',
        'z_report_snapshot', 'payment_refund', 'manager_void_credential',
        'manager_void_approval', 'kitchen_sla_policy'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('DROP POLICY IF EXISTS hotel_isolation ON %I', table_name);
        EXECUTE format(
            'CREATE POLICY hotel_isolation ON %I USING (hotel_id = NULLIF(current_setting(''app.hotel_id'', true), '''') OR current_setting(''app.platform_admin'', true) = ''true'') WITH CHECK (hotel_id = NULLIF(current_setting(''app.hotel_id'', true), '''') OR current_setting(''app.platform_admin'', true) = ''true'')',
            table_name);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO urqr_app', table_name);
    END LOOP;
END;
$$;

GRANT UPDATE ON pos_order, order_item, payment, dining_chair TO urqr_app;
GRANT SELECT, INSERT, UPDATE ON payment_item_allocation TO urqr_app;

