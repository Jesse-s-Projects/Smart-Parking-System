// Handful of reusable components so they arne't defined multiple times

import { dateTime, money } from "./api.js";
import { statuses } from "./parking.js";

// General error display
export function Notice({ error }) {
  return error && <p className="error" role="alert">{error}</p>;
}

// "Logo" (kinda?) and name
export function Brand() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true">P</span>ParkSmart</span>;
}

// General status display
export function Status({ status }) {
  return <span className={`status status-${status}`}>{statuses[status] || status}</span>;
}

// Builds a single object for vehicle descriptions from its attributes
export function VehicleDescription({ vehicle }) {
  return [vehicle.year, vehicle.color, vehicle.make, vehicle.model].filter(Boolean).join(" ");
}

// Pulls together data on a session for easier display.
export function SessionDetails({ session }) {
  const seconds = session.duration_seconds;
  const values = [
    ["Arrival", session.arrival_time && dateTime(session.arrival_time)],
    ["Departure", session.departure_time && dateTime(session.departure_time)],
    ["Duration", seconds == null ? null : `${Math.floor(seconds / 60)}m ${seconds % 60}s`],
    ["Parking fee", session.fee_cents == null ? null : money(session.fee_cents)],
  ].filter(([, value]) => value != null);
  if (!values.length) return null;
  return <dl className="details">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}