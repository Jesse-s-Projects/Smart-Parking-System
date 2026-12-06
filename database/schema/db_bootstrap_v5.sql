-- ParkSmart database bootstrap V5
-- Creates the complete current schema in a new database.

BEGIN;

-- Base tables
CREATE TABLE IF NOT EXISTS users (
    user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(100) NOT NULL UNIQUE,
    password_hash TEXT, -- nullable ONLY for demo users; enforce for real authentication
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    phone VARCHAR(16),
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicle (
    vehicle_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT,
    license_plate VARCHAR(20) NOT NULL,
    state VARCHAR(20) NOT NULL,
    make VARCHAR(50),
    model VARCHAR(50),
    year SMALLINT CHECK (year BETWEEN 1900 AND 2100),
    color VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (license_plate, state),
    CONSTRAINT registered_vehicle_details
        CHECK (user_id IS NULL OR (make IS NOT NULL AND model IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS parking_facility (
    facility_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    address TEXT NOT NULL,
    latitude NUMERIC(9,6) CHECK (latitude BETWEEN -90 AND 90),
    longitude NUMERIC(9,6) CHECK (longitude BETWEEN -180 AND 180),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS parking_floor (
    floor_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES parking_facility(facility_id) ON DELETE RESTRICT,
    name VARCHAR(100) NOT NULL,
    floor_number INTEGER NOT NULL,
    map_reference TEXT,
    layout_image BYTEA,
    layout_content_type TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (facility_id, floor_number)
);

CREATE TABLE IF NOT EXISTS parking_space (
    space_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    floor_id UUID NOT NULL REFERENCES parking_floor(floor_id) ON DELETE RESTRICT,
    space_number VARCHAR(20) NOT NULL,
    space_type VARCHAR(20) NOT NULL DEFAULT 'standard'
        CHECK (space_type IN ('standard', 'accessible', 'ev', 'compact')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    map_x NUMERIC(6,3) CHECK (map_x BETWEEN 0 AND 100),
    map_y NUMERIC(6,3) CHECK (map_y BETWEEN 0 AND 100),
    UNIQUE (floor_id, space_number)
);

CREATE TABLE IF NOT EXISTS parking_session (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT,
    vehicle_id UUID NOT NULL REFERENCES vehicle(vehicle_id) ON DELETE RESTRICT,
    space_id UUID NOT NULL REFERENCES parking_space(space_id) ON DELETE RESTRICT,
    arrival_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    departure_time TIMESTAMPTZ,
    fee_cents INTEGER CHECK (fee_cents >= 0),
    demo_paid_at TIMESTAMPTZ,
    recorded_plate VARCHAR(20),
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'completed', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT valid_session_times CHECK (
        (status = 'active' AND departure_time IS NULL)
        OR (status = 'completed' AND departure_time > arrival_time)
        OR (status = 'cancelled' AND departure_time IS NULL)
    )
);

CREATE TABLE IF NOT EXISTS parking_reservation (
    reservation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kiosk_code VARCHAR(12) NOT NULL UNIQUE,
    phone VARCHAR(16) NOT NULL,
    user_id UUID REFERENCES users(user_id),
    vehicle_id UUID NOT NULL REFERENCES vehicle(vehicle_id),
    space_id UUID NOT NULL REFERENCES parking_space(space_id),
    session_id UUID UNIQUE REFERENCES parking_session(session_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    recorded_plate VARCHAR(20),
    status VARCHAR(20) NOT NULL DEFAULT 'held'
        CHECK (status IN ('held', 'expired', 'checked_in')),
    CHECK ((status = 'checked_in') = (session_id IS NOT NULL)),
    CHECK (expires_at IS NULL OR expires_at > created_at),
    CONSTRAINT valid_walk_in_ticket
        CHECK (
            (user_id IS NOT NULL AND expires_at IS NOT NULL)
            OR (user_id IS NULL AND expires_at IS NULL AND status = 'checked_in')
        )
);

CREATE TABLE IF NOT EXISTS parking_feedback (
    session_id UUID PRIMARY KEY REFERENCES parking_session(session_id),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes to enforce only one active session or held reservation per space and per vehicle.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_session_per_space
    ON parking_session (space_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS one_active_session_per_vehicle
    ON parking_session (vehicle_id) WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS one_held_reservation_per_space
    ON parking_reservation (space_id) WHERE status = 'held';
CREATE UNIQUE INDEX IF NOT EXISTS one_held_reservation_per_vehicle
    ON parking_reservation (vehicle_id) WHERE status = 'held';

COMMIT;