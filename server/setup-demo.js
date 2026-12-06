// Demo setup script. This is run automatically by the Docker container when the database is first created, and can also be run manually to reset the demo data.

import { readFile } from "node:fs/promises";
import { pool } from "./db.js";
import { hashPassword } from "./auth.js";

// SQL scripts that run to build the schema and seed the demo data.
const scripts = [
  "schema/db_bootstrap_v5.sql",
  "seeds/db_seed_demo_v1.sql",
];

// Run the scripts and update the demo user passwords if they are set in server/.env.
try {
  const passwords = [process.env.DEMO_USER_PASSWORD, process.env.DEMO_ADMIN_PASSWORD];
  if (passwords.some(password => password && (password.length < 8 || password.length > 200))) {
    throw new Error("Demo website passwords in server/.env must be 8 to 200 characters when set.");
  }
  for (const script of scripts) {
    await pool.query(await readFile(new URL(`../database/${script}`, import.meta.url), "utf8"));
  }
  for (const [index, email] of ["demo@parking.local", "admin@parking.local"].entries()) {
    if (!passwords[index]) continue;
    await pool.query("UPDATE users SET password_hash = $1, updated_at = NOW() WHERE email = $2",
      [hashPassword(passwords[index]), email]);
  }
  console.log("ParkSmart schema, demo accounts, and demo spaces are ready.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}