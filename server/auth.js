// Authentication service. Handles password hashing, session management, and user authorization.

import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const deriveKey = promisify(scrypt);
const cookieName = "parksmart_session";
const lifetime = 8 * 60 * 60 * 1000; // Session lifetime in milliseconds (8 hours)
const sessions = new Map();
const dummySalt = randomBytes(16);

// Hashes a password using scrypt with a random salt. Returns a string in the format "salt:hash".
export function hashPassword(password) {
  const salt = randomBytes(16);
  return [salt, scryptSync(password, salt, 64)].map(value => value.toString("hex")).join(":");
}

// Same as above hashPassword() function, but uses async/await and returns a promise for use in async operations.
export async function derivePassword(password) {
  const salt = randomBytes(16);
  return [salt, await deriveKey(password, salt, 64)].map(value => value.toString("hex")).join(":");
}

// Verifies a password against a stored hash. Returns true if the password is correct, false otherwise.
export async function verifyPassword(password, hash) {
  const [salt, key] = hash?.split(":") ?? [];
  const actual = await deriveKey(password, salt ? Buffer.from(salt, "hex") : dummySalt, 64);
  const expected = key ? Buffer.from(key, "hex") : Buffer.alloc(64);
  return Boolean(hash && expected.length === actual.length && timingSafeEqual(expected, actual));
}

// Grabs the session token from the request cookies.
function sessionToken(req) {
  return req.headers.cookie?.split(";").map(part => part.trim())
    .find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
}

// Setting secure options for the session cookie.
const cookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

// Signs in a user by creating a new session and setting a cookie with the session token.
export function signIn(req, res, user) {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expires <= now) sessions.delete(token);
  }
  sessions.delete(sessionToken(req));
  const token = randomBytes(32).toString("hex");
  sessions.set(token, {user, expires: now + lifetime});
  res.cookie(cookieName, token, {...cookieOptions, maxAge: lifetime});
}

// Revokes a user's session by deleting the session and clearing the cookie.
export function signOut(req, res) {
  sessions.delete(sessionToken(req));
  res.clearCookie(cookieName, cookieOptions);
}

// Middleware to require a valid user session. If the session is invalid or expired, responds with 401 Unauthorized.
export function requireUser(req, res, next) {
  const token = sessionToken(req);
  const session = sessions.get(token);
  if (!session || session.expires <= Date.now()) {
    sessions.delete(token);
    return res.status(401).json({ error: "Sign in to continue." });
  }
  req.user = session.user;
  next();
}

// Middleware to require an admin user session. If the user is not an admin, responds with 403 Forbidden.
export function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Administrator access is required." });
  }
  next();
}