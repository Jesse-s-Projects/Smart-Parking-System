// Primary server backend. Contains the Express server, API routes, and database operations.

import "dotenv/config";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { pool, transaction } from "./db.js";
import { dailyReport, emailMonthlyReport, monthBounds, reportAttachment, reportEmailAvailable, reports, validDay } from "./reports.js";
import { derivePassword, requireAdmin, requireUser, signIn, signOut, verifyPassword } from "./auth.js";

// Creating an Express app and applying .env config.
const app = express();
const port = Number(process.env.PORT || 5000);
const holdMinutes = Number(process.env.RESERVATION_HOLD_MINUTES || 15);
const hourlyRateCents = Number(process.env.HOURLY_RATE_CENTS || 250);
if (!Number.isSafeInteger(holdMinutes) || holdMinutes <= 0 ||
    !Number.isSafeInteger(hourlyRateCents) || hourlyRateCents < 0) {
  throw new Error("Configure a positive reservation hold and a nonnegative hourly rate in whole cents.");
}

// Allow CORS from the configured origins and reject requests from other origins. Also disable caching for all responses.
const origins = (process.env.CORS_ORIGINS || "http://localhost:5173,http://localhost:5174")
  .split(",").map(origin => origin.trim());

app.use(cors({ origin: origins, credentials: true }));
app.use((req, res, next) => {
  if (req.headers.origin && !origins.includes(req.headers.origin)) {
    return res.status(403).json({ error: "This origin is not allowed." });
  }
  res.set("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "16kb" }));

// Reusable field names for use across the app.
const accountFields = "user_id, email, first_name, last_name, role, phone";

// Route handling.
function route(action) {
  return (req, res, next) => Promise.resolve(action(req, res)).catch(next);
}

// Error handling.
function problem(status, message) {
  throw Object.assign(new Error(message), { status });
}

// Field validation.
function field(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength + 1) : "";
}

// UUID validation.
function uuid(value) {
  if (typeof value !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)) {
    problem(400, "Select a valid record.");
  }
  return value;
}

// Phone number validation and formatting.
function phoneNumber(value) {
  const phone = field(value, 40).replace(/[\s().-]/g, "");
  const international = /^\d{10}$/.test(phone) ? `+1${phone}` : `+${phone.replace(/^\+/, "")}`;
  if (!/^\+[1-9]\d{7,14}$/.test(international)) problem(400, "Enter a valid phone number.");
  return international;
}

// API health check endpoint. Verifies the database connection and returns the configured hourly rate and reservation hold time.
app.get("/api/health", route(async (_req, res) => {
  await pool.query("SELECT 1 FROM parking_reservation LIMIT 1");
  res.json({ status: "ok", database: "ready", hourlyRateCents, holdMinutes });
}));

// API login endpoint. Verifies the user's credentials and returns a signed-in session.
app.post("/api/auth/login", route(async (req, res) => {
  const email = field(req.body?.email, 100).toLowerCase();
  const password = req.body?.password;
  if (!email || email.length > 100 || typeof password !== "string" || !password || password.length > 200) {
    problem(400, "Enter your email and password.");
  }
  const { rows: [record] } = await pool.query(
    `SELECT ${accountFields}, password_hash FROM users WHERE email = $1`, [email]);
  if (!(await verifyPassword(password, record?.password_hash))) problem(401, "Email or password is incorrect.");
  const { user_id, email: address, first_name, last_name, role, phone } = record;
  const user = { user_id, email: address, first_name, last_name, role, phone };
  signIn(req, res, user);
  res.json(user);
}));

// API registration endpoint. Creates a new user account and returns a signed-in session.
app.post("/api/auth/register", route(async (req, res) => {
  const email = field(req.body?.email, 100).toLowerCase();
  const first = field(req.body?.first_name, 100);
  const last = field(req.body?.last_name, 100);
  const phone = phoneNumber(req.body?.phone);
  const password = req.body?.password;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100 ||
      !first || !last || first.length > 100 || last.length > 100 ||
      typeof password !== "string" || password.length < 8 || password.length > 200) {
    problem(400, "Enter your name, a valid email, and a password with 8 to 200 characters.");
  }
  const { rows: [user] } = await pool.query(`
    INSERT INTO users (email, first_name, last_name, phone, password_hash)
    VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING RETURNING ${accountFields}`,
    [email, first, last, phone, await derivePassword(password)]);
  if (!user) problem(409, "An account already uses that email.");
  signIn(req, res, user);
  res.status(201).json(user);
}));

// API endpoint to return the current signed-in user record. Requires a valid session.
app.get("/api/auth/me", requireUser, route(async (req, res) => {
  const { rows: [user] } = await pool.query(`SELECT ${accountFields} FROM users WHERE user_id = $1`, [req.user.user_id]);
  if (!user) problem(401, "Sign in to continue.");
  res.json(user);
}));

// API endpoint to update the current signed-in user's phone number. Requires a valid session.
app.patch("/api/auth/profile", requireUser, route(async (req, res) => {
  const phone = phoneNumber(req.body?.phone);
  const { rows: [user] } = await pool.query(`
    UPDATE users SET phone = $1, updated_at = NOW() WHERE user_id = $2 RETURNING ${accountFields}`, [phone, req.user.user_id]);
  res.json(user);
}));

// API endpoint to log out the current signed-in user.
app.post("/api/auth/logout", (req, res) => {
  signOut(req, res);
  res.status(204).end();
});

// API endpoint to return all parking spots with their status.
async function parkingSpots(availableOnly = false) {
  const { rows } = await pool.query(`
    SELECT p.space_id AS id, p.space_number, p.space_type AS type, f.floor_name, f.facility,
           f.floor_id, p.map_x, p.map_y,
           CASE WHEN s.session_id IS NOT NULL THEN 'occupied'
                WHEN r.reservation_id IS NOT NULL THEN 'reserved'
                WHEN p.is_blocked THEN 'blocked'
                ELSE 'available' END AS status
    FROM parking_space p
    JOIN (
      SELECT fl.floor_id, fl.name AS floor_name, fl.floor_number, fa.name AS facility
      FROM parking_floor fl JOIN parking_facility fa USING (facility_id)
      WHERE fl.is_active AND fa.is_active
    ) f USING (floor_id)
    LEFT JOIN parking_session s ON s.space_id = p.space_id AND s.status = 'active'
    LEFT JOIN parking_reservation r ON r.space_id = p.space_id AND r.status = 'held' AND r.expires_at > NOW()
    WHERE p.is_active AND (NOT $1 OR (s.session_id IS NULL AND r.reservation_id IS NULL AND NOT p.is_blocked))
    ORDER BY f.facility, f.floor_number, p.space_number`, [availableOnly]);
  return rows;
}

// API endpoint to return all parking spots with their status (uses parkingSpots() helper function). Admins see all spots, while non-admins only see available spots.
app.get("/api/parking-spots", requireUser, route(async (req, res) => {
  res.json(await parkingSpots(req.user.role !== "admin"));
}));

// API endpoint to return the hourly rate and all available parking spots for kiosk use. Does not require authentication.
app.get("/api/kiosk/availability", route(async (_req, res) => {
  res.json({ hourlyRateCents, spaces: await parkingSpots(true) });
}));

// API endpoint to return all active floors.
app.get("/api/floors", requireUser, route(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT f.floor_id, f.name AS floor_name, FALSE AS demo_plan,
           f.layout_image IS NOT NULL AS has_image, a.name AS facility
    FROM parking_floor f JOIN parking_facility a USING (facility_id)
    WHERE f.is_active AND a.is_active ORDER BY a.name, f.floor_number`);
  res.json(rows);
}));

// API endpoint to return the image for a specific floor.
app.get("/api/floors/:id/image", requireUser, route(async (req, res) => {
  const { rows: [floor] } = await pool.query(`
    SELECT layout_image, layout_content_type FROM parking_floor WHERE floor_id = $1 AND is_active`, [uuid(req.params.id)]);
  if (!floor?.layout_image) problem(404, "No floor image has been uploaded.");
  res.set("X-Content-Type-Options", "nosniff").type(floor.layout_content_type).send(floor.layout_image);
}));

// Determines image type based on the file header rather than file extension. Returns null if the type is not recognized.
function imageType(bytes) {
  if (!Buffer.isBuffer(bytes)) return null;
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

// API endpoint to upload a floor image. Requires admin privileges and accepts PNG, JPEG, or WebP images up to 5MB in size. Updates the floor's layout image and resets any map references and space coordinates.
app.put("/api/admin/floors/:id/image", requireUser, requireAdmin,
  express.raw({ type: ["image/png", "image/jpeg", "image/webp", "application/octet-stream"], limit: "5mb" }),
  route(async (req, res) => {
    const floor = uuid(req.params.id);
    const type = imageType(req.body);
    if (!type) problem(400, "Upload a PNG, JPEG, or WebP image.");
    await transaction(async db => {
      const result = await db.query(`
        UPDATE parking_floor SET layout_image = $1, layout_content_type = $2, map_reference = NULL
        WHERE floor_id = $3 AND is_active`, [req.body, type, floor]);
      if (!result.rowCount) problem(404, "Floor not found.");
      await db.query("UPDATE parking_space SET map_x = NULL, map_y = NULL WHERE floor_id = $1", [floor]);
    });
    res.status(204).end();
  }));

// API endpoint to create a new parking space on a specific floor. Requires admin privileges and validates the space label and type. Returns the created space record.
app.post("/api/admin/floors/:id/spaces", requireUser, requireAdmin, route(async (req, res) => {
  const floor = uuid(req.params.id);
  const number = field(req.body?.number, 20).toUpperCase();
  const type = req.body?.type;
  if (!/^[A-Z0-9][A-Z0-9 -]{0,19}$/.test(number)) {
    problem(400, "Enter a space label of up to 20 letters, numbers, spaces, or hyphens.");
  }
  if (!["standard", "accessible", "ev", "compact"].includes(type)) problem(400, "Invalid space type.");
  const spot = await transaction(async db => {
    const found = await db.query(`
      SELECT 1 FROM parking_floor f JOIN parking_facility a USING (facility_id)
      WHERE f.floor_id = $1 AND f.is_active AND a.is_active FOR UPDATE OF f`, [floor]);
    if (!found.rowCount) problem(404, "Floor not found.");

    const { rows: [created] } = await db.query(`
      INSERT INTO parking_space (floor_id, space_number, space_type)
      VALUES ($1, $2, $3)
      ON CONFLICT (floor_id, space_number) DO NOTHING
      RETURNING space_id AS id, space_number, space_type AS type`, [floor, number, type]);
    if (!created) problem(409, "That label is already assigned to an active or retired space on this floor.");
    return created;
  });
  res.status(201).json(spot);
}));

// API endpoint to delete a parking space by ID. Requires admin privileges and checks for any active sessions or reservations before marking the space as inactive. Returns no content on success.
app.delete("/api/admin/spots/:id", requireUser, requireAdmin, route(async (req, res) => {
  const id = uuid(req.params.id);
  await transaction(async db => {
    // Check activity after taking the same row lock used by reservations and kiosk actions.
    const { rows: [spot] } = await db.query("SELECT is_active FROM parking_space WHERE space_id = $1 FOR UPDATE", [id]);
    if (!spot) problem(404, "Space not found.");
    if (!spot.is_active) return;
    if (await hasParkingActivity(db, "space_id", id)) problem(409, "Wait until the space has no active session or reservation before removing it.");
    await db.query("UPDATE parking_space SET is_active = FALSE WHERE space_id = $1", [id]);
  });
  res.status(204).end();
}));

// API endpoint to update multiple parking space markers on a specific floor. Requires admin privileges and validates the marker data, including position, type, and status. Updates the corresponding parking space records in the database. Returns no content on success.
app.put("/api/admin/floors/:id/markers", requireUser, requireAdmin, route(async (req, res) => {
  const floor = uuid(req.params.id);
  const markers = req.body?.markers;
  if (!Array.isArray(markers)) problem(400, "Invalid markers.");
  await transaction(async db => {
    const floorResult = await db.query(
      "SELECT layout_image IS NOT NULL AS has_image FROM parking_floor WHERE floor_id = $1 AND is_active FOR UPDATE",
      [floor]
    );
    if (!floorResult.rowCount) problem(404, "Floor not found.");
    const changes = markers.map(marker => ({ ...marker, id: uuid(marker?.id) }));
    changes.sort((first, second) => first.id.localeCompare(second.id));
    for (const { id, x, y, type, status } of changes) {
      const moving = x !== undefined || y !== undefined;
      if (moving && !floorResult.rows[0].has_image) problem(409, "Upload a floor image first.");
      if (moving && ![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 100)) {
        problem(400, "Invalid marker location.");
      }
      if (type !== undefined && !["standard", "accessible", "ev", "compact"].includes(type)) problem(400, "Invalid space type.");
      if (status !== undefined && !["available", "blocked"].includes(status)) problem(400, "Invalid space status.");
      const found = await db.query(
        "SELECT 1 FROM parking_space WHERE space_id = $1 AND floor_id = $2 AND is_active FOR UPDATE",
        [id, floor]
      );
      if (!found.rowCount) problem(400, "Space does not belong to this floor.");
      if (status === "blocked" && await hasParkingActivity(db, "space_id", id)) {
        problem(409, "An occupied or reserved space cannot be blocked.");
      }
      await db.query(`
        UPDATE parking_space SET map_x = COALESCE($1, map_x), map_y = COALESCE($2, map_y),
          space_type = COALESCE($3, space_type), is_blocked = COALESCE($4, is_blocked)
        WHERE space_id = $5`, [x, y, type, status === undefined ? null : status === "blocked", id]);
    }
  });
  res.status(204).end();
}));

// API endpoint to update the position of a specific parking space on the floor image. Requires admin privileges and validates the position coordinates. Updates the corresponding parking space record in the database. Returns no content on success.
app.patch("/api/admin/spots/:id/position", requireUser, requireAdmin, route(async (req, res) => {
  const spot = uuid(req.params.id);
  const { x, y } = req.body ?? {};
  if (![x, y].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100)) {
    problem(400, "Select a position on the floor image.");
  }
  await transaction(async db => {
    const floor = await db.query(`
      SELECT f.floor_id FROM parking_floor f JOIN parking_space p USING (floor_id)
      WHERE p.space_id = $1 AND p.is_active AND (f.layout_image IS NOT NULL OR f.map_reference = 'parksmart-demo-plan')
      FOR SHARE OF f`, [spot]);
    if (!floor.rowCount) problem(404, "Space or floor layout not found.");
    await db.query("UPDATE parking_space SET map_x = $1, map_y = $2 WHERE space_id = $3", [x, y, spot]);
  });
  res.status(204).end();
}));

// API endpoint to block or unblock a specific parking space. Requires admin privileges and checks for any active sessions or reservations before blocking the space. Updates the corresponding parking space record in the database. Returns no content on success.
app.patch("/api/admin/spots/:id/block", requireUser, requireAdmin, route(async (req, res) => {
  const spot = uuid(req.params.id);
  const blocked = req.body?.blocked;
  if (typeof blocked !== "boolean") problem(400, "Choose whether to block the space.");
  await transaction(async db => {
    const found = await db.query("SELECT 1 FROM parking_space WHERE space_id = $1 AND is_active FOR UPDATE", [spot]);
    if (!found.rowCount) problem(404, "Space not found.");
    if (blocked && await hasParkingActivity(db, "space_id", spot)) {
      problem(409, "An occupied or reserved space cannot be blocked.");
    }
    await db.query("UPDATE parking_space SET is_blocked = $1 WHERE space_id = $2", [blocked, spot]);
  });
  res.status(204).end();
}));

// API endpoint to return all vehicles registered to the current signed-in user.
app.get("/api/vehicles", requireUser, route(async (req, res) => {
  const { rows } = await pool.query(
    "SELECT vehicle_id, license_plate, state, make, model, year, color FROM vehicle WHERE user_id = $1 ORDER BY license_plate",
    [req.user.user_id]);
  res.json(rows);
}));

// Validation and normalization of field values for vehicles.
function vehicleDetails(body) {
  const plate = field(body?.license_plate, 20).toUpperCase();
  const state = field(body?.state, 20).toUpperCase();
  const make = field(body?.make, 50);
  const model = field(body?.model, 50);
  const color = field(body?.color, 50);
  const year = body?.year ? Number(body.year) : null;
  if (!plate || plate.length > 20 || !state || state.length > 20 || !make || make.length > 50 ||
      !model || model.length > 50 || color.length > 50 ||
      (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100))) {
    problem(400, "Enter a plate, state, make, and model. Year and color are optional.");
  }
  return [plate, state, make, model, year, color || null];
}

// API endpoint to create a new vehicle for the current signed-in user. Validates the vehicle details and checks for conflicts with existing vehicles. Returns the created vehicle record.
app.post("/api/vehicles", requireUser, route(async (req, res) => {
  const { rows: [vehicle] } = await pool.query(`
    INSERT INTO vehicle (user_id, license_plate, state, make, model, year, color)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (license_plate, state) DO UPDATE SET
      user_id = EXCLUDED.user_id, make = EXCLUDED.make, model = EXCLUDED.model,
      year = EXCLUDED.year, color = EXCLUDED.color
    WHERE vehicle.user_id IS NULL
    RETURNING vehicle_id, license_plate, state, make, model, year, color`,
    [req.user.user_id, ...vehicleDetails(req.body)]);
  if (!vehicle) problem(409, "A vehicle with that plate and state is already registered.");
  res.status(201).json(vehicle);
}));

// Checks if a vehicle or parking space has any active parking sessions or held reservations.
async function hasParkingActivity(db, key, id) {
  const column = key === "space_id" ? "space_id" : "vehicle_id";
  const { rowCount } = await db.query(`
    SELECT 1 FROM parking_session WHERE ${column} = $1 AND status = 'active'
    UNION ALL
    SELECT 1 FROM parking_reservation WHERE ${column} = $1 AND status = 'held' AND expires_at > clock_timestamp()
    LIMIT 1`, [id]);
  return rowCount > 0;
}

// Prevents a user from modifying or deleting a vehicle they do not own.
async function lockOwnedVehicle(db, id, user) {
  const { rows: [vehicle] } = await db.query(`
    SELECT vehicle_id, license_plate, state FROM vehicle
    WHERE vehicle_id = $1 AND user_id = $2 FOR NO KEY UPDATE`, [id, user]);
  if (!vehicle) problem(404, "Vehicle not found on your account.");
  return vehicle;
}

// API endpoint to update the details of a vehicle. Validates no active sessions or reservations before changes.
app.patch("/api/vehicles/:id", requireUser, route(async (req, res) => {
  const id = uuid(req.params.id);
  const details = vehicleDetails(req.body);
  const updated = await transaction(async db => {
    const vehicle = await lockOwnedVehicle(db, id, req.user.user_id);
    const [plate, state] = details;
    if ((plate !== vehicle.license_plate || state !== vehicle.state) && await hasParkingActivity(db, "vehicle_id", id)) {
      problem(409, "You can change the plate once the vehicle has no active reservation or parking session.");
    }
    const { rows: [record] } = await db.query(`
      UPDATE vehicle SET license_plate = $1, state = $2, make = $3, model = $4, year = $5, color = $6
      WHERE vehicle_id = $7 RETURNING vehicle_id, license_plate, state, make, model, year, color`, [...details, id]);
    return record;
  });
  res.json(updated);
}));

// API endpoint to delete a vehicle. Validates no active sessions or reservations before deletion.
app.delete("/api/vehicles/:id", requireUser, route(async (req, res) => {
  const id = uuid(req.params.id);
  await transaction(async db => {
    await lockOwnedVehicle(db, id, req.user.user_id);
    if (await hasParkingActivity(db, "vehicle_id", id)) {
      problem(409, "You can remove the vehicle once it has no active reservation or parking session.");
    }
    await db.query("UPDATE vehicle SET user_id = NULL WHERE vehicle_id = $1", [id]);
  });
  res.status(204).end();
}));

// Query to retrieve parking reservation and session activity for a user, including status, space number, license plate, session details, feedback, and duration.
const activityQuery = `
  SELECT r.reservation_id, r.kiosk_code, r.expires_at, r.created_at,
         CASE WHEN r.status = 'held' AND r.expires_at <= NOW() THEN 'expired'
              WHEN s.status IS NOT NULL THEN s.status ELSE r.status END AS status,
         p.space_number, COALESCE(r.recorded_plate, s.recorded_plate, v.license_plate) AS license_plate, s.session_id, s.arrival_time, s.departure_time, s.fee_cents,
         f.rating, f.comment,
         CASE WHEN s.arrival_time IS NOT NULL THEN
            floor(EXTRACT(EPOCH FROM (COALESCE(s.departure_time, NOW()) - s.arrival_time)))::integer END AS duration_seconds
  FROM parking_reservation r
  JOIN parking_space p ON p.space_id = r.space_id
  JOIN vehicle v ON v.vehicle_id = r.vehicle_id
  LEFT JOIN parking_session s ON s.session_id = r.session_id
  LEFT JOIN parking_feedback f ON f.session_id = s.session_id`;

// API endpoint to return all reservations and parking sessions for the current signed-in user.
app.get("/api/reservations", requireUser, route(async (req, res) => {
  const { rows } = await pool.query(`${activityQuery}
    WHERE r.user_id = $1
    UNION ALL
    SELECT NULL, NULL, NULL, s.created_at, s.status,
           p.space_number, COALESCE(s.recorded_plate, v.license_plate), s.session_id, s.arrival_time, s.departure_time, s.fee_cents,
           f.rating, f.comment,
           floor(EXTRACT(EPOCH FROM (COALESCE(s.departure_time, NOW()) - s.arrival_time)))::integer
    FROM parking_session s
    JOIN parking_space p USING (space_id)
    JOIN vehicle v USING (vehicle_id)
    LEFT JOIN parking_feedback f USING (session_id)
    WHERE s.user_id = $1 AND NOT EXISTS (SELECT 1 FROM parking_reservation WHERE session_id = s.session_id)
    ORDER BY created_at DESC LIMIT 100`, [req.user.user_id]);
  res.json(rows);
}));

// Locks a parking space in anticipation for a check-in or reservation.
async function lockAvailableSpot(db, space, vehicle) {
  const { rows: [spot] } = await db.query(`
    SELECT p.space_number, f.name AS floor_name FROM parking_space p JOIN parking_floor f USING (floor_id)
    JOIN parking_facility a USING (facility_id)
    WHERE p.space_id = $1 AND p.is_active AND NOT p.is_blocked AND f.is_active AND a.is_active FOR UPDATE OF p`, [space]);
  if (!spot) problem(404, "That parking space is unavailable.");
  await db.query(`UPDATE parking_reservation SET status = 'expired'
    WHERE (space_id = $1 OR vehicle_id = $2) AND status = 'held' AND expires_at <= clock_timestamp()`, [space, vehicle]);
  const conflict = await db.query(`
    SELECT 1 FROM parking_session WHERE (space_id = $1 OR vehicle_id = $2) AND status = 'active'
    UNION ALL
    SELECT 1 FROM parking_reservation WHERE (space_id = $1 OR vehicle_id = $2) AND status = 'held'`, [space, vehicle]);
  if (conflict.rowCount) problem(409, "That space or vehicle already has a reservation or active session.");
  return spot;
}

// Starts a new parking session.
async function startParking(db, user, vehicle, space) {
  const { rows: [session] } = await db.query(`
    INSERT INTO parking_session (user_id, vehicle_id, space_id, arrival_time, recorded_plate)
    SELECT $1, vehicle_id, $3, clock_timestamp(), license_plate FROM vehicle WHERE vehicle_id = $2 RETURNING session_id, arrival_time, status`,
    [user, vehicle, space]);
  return session;
}

// API endpoint to create a new parking reservation. Requires a valid user session and checks for a phone number, vehicle ownership, and space availability. Returns the created reservation record.
app.post("/api/reservations", requireUser, route(async (req, res) => {
  const space = uuid(req.body?.spotId);
  const vehicle = uuid(req.body?.vehicleId);
  const user = req.user.user_id;
  const reservation = await transaction(async db => {
    const { rows: [account] } = await db.query("SELECT phone FROM users WHERE user_id = $1", [user]);
    if (!account?.phone) problem(400, "Add a phone number in My parking before reserving a space.");
    const { license_plate } = await lockOwnedVehicle(db, vehicle, user);
    const spot = await lockAvailableSpot(db, space, vehicle);
    const { rows: [record] } = await db.query(`
      INSERT INTO parking_reservation (kiosk_code, phone, user_id, vehicle_id, space_id, expires_at, recorded_plate)
      VALUES ($1, $2, $3, $4, $5, clock_timestamp() + $6::integer * interval '1 minute', $7)
      RETURNING reservation_id, kiosk_code, expires_at, status`,
      [randomBytes(6).toString("hex").toUpperCase(), account.phone, user, vehicle, space, holdMinutes, license_plate]);
    return { ...record, space_number: spot.space_number };
  });
  res.status(201).json(reservation);
}));

// API endpoint to create a new walk-in parking session. Validates the license plate, state, and phone number, and checks for space availability. Returns the created ticket with session details.
app.post("/api/kiosk/walk-in", route(async (req, res) => {
  const space = uuid(req.body?.spotId);
  const plate = field(req.body?.plate, 20).toUpperCase();
  const state = field(req.body?.state, 20).toUpperCase();
  const phone = phoneNumber(req.body?.phone);
  if (!/^[A-Z0-9 -]{1,20}$/.test(plate) || !/[A-Z0-9]/.test(plate) ||
      !/^[A-Z]{2}$/.test(state)) {
    problem(400, "Enter a license plate and its two-letter state code.");
  }
  const ticket = await transaction(async db => {
    await db.query(`
      INSERT INTO vehicle (license_plate, state) VALUES ($1, $2)
      ON CONFLICT (license_plate, state) DO NOTHING`, [plate, state]);
    const { rows: [vehicle] } = await db.query(`
      SELECT vehicle_id FROM vehicle WHERE license_plate = $1 AND state = $2 FOR NO KEY UPDATE`, [plate, state]);
    const spot = await lockAvailableSpot(db, space, vehicle.vehicle_id);
    const session = await startParking(db, null, vehicle.vehicle_id, space);
    const code = randomBytes(6).toString("hex").toUpperCase();
    await db.query(`
      INSERT INTO parking_reservation (kiosk_code, phone, vehicle_id, space_id, session_id, status, recorded_plate)
      VALUES ($1, $2, $3, $4, $5, 'checked_in', $6)`,
      [code, phone, vehicle.vehicle_id, space, session.session_id, plate]);
    return { code, space_number: spot.space_number, floor_name: spot.floor_name,
      license_plate: plate, status: session.status, arrival_time: session.arrival_time, hourlyRateCents };
  });
  res.status(201).json(ticket);
}));

// Code validation for kiosk actions.
function kioskCredentials(body) {
  const code = field(body?.code, 12).toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(code)) problem(400, "Enter the 12-character reservation code.");
  return [code];
}

// API endpoint to look up a parking reservation or session by kiosk code. Returns the reservation or session details, including status, space number, license plate, and estimated fee.
app.post("/api/kiosk/lookup", route(async (req, res) => {
  const { rows: [record] } = await pool.query(`
    SELECT activity.*, s.demo_paid_at, ceil(EXTRACT(EPOCH FROM (clock_timestamp() - s.arrival_time)) * $2::integer / 3600)::integer AS estimated_fee
    FROM (${activityQuery} WHERE r.kiosk_code = $1) activity
    LEFT JOIN parking_session s USING (session_id)`, [...kioskCredentials(req.body), hourlyRateCents]);
  if (!record) problem(404, "No ticket matches that code.");
  const { status, space_number, license_plate, expires_at, arrival_time, departure_time, fee_cents, duration_seconds } = record;
  res.json({ status, space_number, license_plate, expires_at, arrival_time, departure_time,
    fee_cents, duration_seconds, demo_paid_at: record.demo_paid_at, estimated_fee: record.estimated_fee, hourlyRateCents });
}));

// Helper function to ensure a parking reservation is locked for either check-in or check-out. Prevents simultaneous modifications using the same code.
async function lockKioskReservation(db, credentials) {
  const { rows: [reservation] } = await db.query(`
    SELECT r.* FROM parking_reservation r JOIN parking_space p USING (space_id)
    WHERE r.kiosk_code = $1 FOR UPDATE OF p`, credentials);
  if (!reservation) problem(404, "No ticket matches that code.");
  // Re-read after obtaining the space lock so racing requests see the latest committed state.
  const { rows: [current] } = await db.query(`
    SELECT r.*, r.expires_at <= clock_timestamp() AS expired
    FROM parking_reservation r WHERE r.reservation_id = $1 FOR UPDATE`, [reservation.reservation_id]);
  return current;
}

// API endpoint to check in a parking reservation.
app.post("/api/kiosk/check-in", route(async (req, res) => {
  const credentials = kioskCredentials(req.body);
  const session = await transaction(async db => {
    const record = await lockKioskReservation(db, credentials);
    if (record.status !== "held" || record.expired) problem(409, "This reservation is no longer eligible for check-in.");
    const session = await startParking(db, record.user_id, record.vehicle_id, record.space_id);
    await db.query("UPDATE parking_reservation SET status = 'checked_in', session_id = $1 WHERE reservation_id = $2",
      [session.session_id, record.reservation_id]);
    return { arrival_time: session.arrival_time, status: session.status };
  });
  res.json(session);
}));

// API endpoint to check out a parking session.
app.post("/api/kiosk/check-out", route(async (req, res) => {
  const credentials = kioskCredentials(req.body);
  const session = await transaction(async db => {
    const record = await lockKioskReservation(db, credentials);
    if (record.status !== "checked_in") problem(409, "Only active parking sessions can check out.");
    const { rows: [completed] } = await db.query(`
      WITH timing AS (
        SELECT session_id, GREATEST(clock_timestamp(), arrival_time + interval '1 microsecond') AS departed
        FROM parking_session WHERE session_id = $1 AND status = 'active'
      )
      UPDATE parking_session AS s
      SET departure_time = timing.departed,
          fee_cents = ceil(EXTRACT(EPOCH FROM (timing.departed - s.arrival_time)) * $2::integer / 3600)::integer,
          demo_paid_at = timing.departed,
          status = 'completed'
      FROM timing
      WHERE s.session_id = timing.session_id AND s.status = 'active'
      RETURNING s.arrival_time, s.departure_time, s.fee_cents, s.status, s.demo_paid_at,
        floor(EXTRACT(EPOCH FROM (s.departure_time - s.arrival_time)))::integer AS duration_seconds`,
      [record.session_id, hourlyRateCents]);
    if (!completed) problem(409, "This parking session is already closed.");
    return completed;
  });
  res.json(session);
}));

// API endpoint to submit feedback for a completed parking session.
app.post("/api/sessions/:id/feedback", requireUser, route(async (req, res) => {
  const session = uuid(req.params.id);
  const rating = Number(req.body?.rating);
  const comment = field(req.body?.comment, 1000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length > 1000) {
    problem(400, "Select a rating from 1 to 5 and keep comments within 1,000 characters.");
  }
  const result = await pool.query(`
    INSERT INTO parking_feedback (session_id, rating, comment)
    SELECT session_id, $2, $3 FROM parking_session
    WHERE session_id = $1 AND user_id = $4 AND status = 'completed'
    ON CONFLICT (session_id) DO NOTHING
    RETURNING rating, comment`, [session, rating, comment || null, req.user.user_id]);
  if (!result.rowCount) problem(409, "Feedback requires a completed session without an existing review.");
  res.json(result.rows[0]);
}));

// API endpoint to validate and return daily report data.
app.get("/api/admin/reports", requireUser, requireAdmin, route(async (req, res) => {
  const { start, end, kind } = req.query;
  if (!validDay(start) || !validDay(end) || start > end) problem(400, "Choose a valid date range.");
  if (typeof kind !== "string" || !Object.hasOwn(reports, kind)) problem(400, "Choose a report type.");
  res.json(await dailyReport(kind, start, end));
}));

// API endpoint to generate and return a CSV report for a specific month and report type.
app.get("/api/admin/reports/csv", requireUser, requireAdmin, route(async (req, res) => {
  const { month, kind } = req.query;
  const bounds = monthBounds(month);
  if (!bounds || typeof kind !== "string" || !Object.hasOwn(reports, kind)) problem(400, "Choose a report type and month.");
  const file = await reportAttachment(kind, month, bounds);
  res.attachment(file.filename).type(file.contentType).send(file.content);
}));

// API endpoint to check if report email functionality is enabled.
app.get("/api/admin/reports/email", requireUser, requireAdmin, (_req, res) => {
  res.json({ enabled: reportEmailAvailable() });
});

// API endpoint to send a monthly report via email.
app.post("/api/admin/reports/email", requireUser, requireAdmin, route(async (req, res) => {
  if (!reportEmailAvailable()) problem(503, "Report email has not been configured.");
  const month = req.body?.month;
  const bounds = monthBounds(month);
  const recipient = field(req.body?.recipient, 254);
  if (!bounds || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(recipient) || recipient.length > 254) {
    problem(400, "Enter a valid email address and reporting month.");
  }
  try {
    await emailMonthlyReport(recipient, month, bounds);
  } catch {
    problem(502, "The mail server could not deliver the report.");
  }
  res.status(204).end();
}));

// API endpoint to return a dashboard summary for admin users, including session counts, fees, and vehicle information for a specified month.
app.get("/api/admin/dashboard", requireUser, requireAdmin, route(async (req, res) => {
  const month = req.query.month ?? new Date().toISOString().slice(0, 7);
  if (typeof month !== "string" || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) problem(400, "Select a valid month.");
  const search = field(req.query.plate, 20).toUpperCase();
  const [report, history, vehicles] = await Promise.all([
    pool.query(`
      WITH period AS (SELECT ($1::date::timestamp AT TIME ZONE 'UTC') AS start_time,
                        (($1::date + interval '1 month') AT TIME ZONE 'UTC') AS end_time)
      SELECT count(*) FILTER (WHERE arrival_time >= start_time AND arrival_time < end_time)::integer AS sessions_started,
             count(*) FILTER (WHERE departure_time >= start_time AND departure_time < end_time)::integer AS sessions_completed,
             COALESCE(sum(fee_cents) FILTER (WHERE departure_time >= start_time AND departure_time < end_time), 0)::bigint AS fees_cents,
             COALESCE(sum(EXTRACT(EPOCH FROM (
               LEAST(COALESCE(departure_time, NOW()), end_time) - GREATEST(arrival_time, start_time)
             ))) FILTER (WHERE status IN ('active', 'completed') AND arrival_time < LEAST(end_time, NOW())
               AND COALESCE(departure_time, NOW()) > start_time), 0) AS occupied_seconds
      FROM parking_session CROSS JOIN period`, [`${month}-01`]),
    pool.query(`
      SELECT s.session_id, s.status, s.arrival_time, s.departure_time, s.fee_cents,
             p.space_number, COALESCE(s.recorded_plate, v.license_plate) AS license_plate, f.rating, f.comment
      FROM parking_session s JOIN parking_space p USING (space_id) JOIN vehicle v USING (vehicle_id)
      LEFT JOIN parking_feedback f USING (session_id)
      ORDER BY (s.status = 'active') DESC, s.arrival_time DESC LIMIT 100`),
    pool.query(`
      SELECT vehicle_id, license_plate, state, make, model, year, color
      FROM vehicle WHERE strpos(license_plate, $1) > 0 OR $1 = ''
      ORDER BY license_plate LIMIT 50`, [search]),
  ]);
  res.json({ report: report.rows[0], sessions: history.rows, vehicles: vehicles.rows });
}));

// Serves the built UI for the kiosk and web app.
if (process.env.SERVE_BUILT_UI === "true") {
  app.use("/kiosk", express.static(fileURLToPath(new URL("../kiosk/dist/", import.meta.url))));
  app.use(express.static(fileURLToPath(new URL("../dist/", import.meta.url))));
} else {
  app.get("/", (_req, res) => res.json({ message: "ParkSmart API is running" }));
}

// Catch-all for non-existent API routes and error handling.
app.use((_req, res) => res.status(404).json({ error: "API route not found." }));
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === "23505") return res.status(409).json({ error: "That plate, email, or booking already exists." });
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "ParkSmart could not complete the request. Check the server and database." });
});

// Start the server and listen on the specified port and host.
app.listen(port, process.env.HOST || "localhost", () => console.log(`ParkSmart API listening on port ${port}`));