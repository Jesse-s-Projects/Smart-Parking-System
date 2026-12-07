// API helper functions for the fronend to communicate with the backend.

// Pulls the correct API URL from the .env if provided, other wise defaults to localhost:5000 (meant for testing or local deployments).
const base = import.meta.env.VITE_API_URL ?? "http://localhost:5000";

// Builts the full API URL
export function apiUrl(path) {
  return `${base}/api${path}`;
}

// General API function to handle all API requests to the backend. Used throughout the project so DO NOT BREAK PLZ.
export async function api(path, body, method = body === undefined ? "GET" : "POST") {
  const binary = body instanceof Blob;
  const response = await fetch(apiUrl(path), {
    method,
    credentials: "include",
    ...(body !== undefined && {
      headers: { "Content-Type": binary ? body.type || "application/octet-stream" : "application/json" },
      body: binary ? body : JSON.stringify(body),
    }),
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || "ParkSmart could not complete the request."), { status: response.status });
  return data;
}

// Currency formatting. These should probably be moved to a separate 'utilities.js' or something at some point.
export function money(cents) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

// Date and time formatting.
export function dateTime(value) {
  return new Date(value).toLocaleString();
}