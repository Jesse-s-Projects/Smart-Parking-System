// Reporting module. Subject to change as reporting requirements change.

import nodemailer from "nodemailer";
import { pool } from "./db.js";

// Defines each report type and its data sources.
export const reports = {
  Sessions: {
    source: "parking_session",
    stamp: "arrival_time",
    metrics: {
      starts: "count(*)",
      completed: "count(*) FILTER (WHERE status = 'completed')",
      active: "count(*) FILTER (WHERE status = 'active')",
      walk_up: "count(*) FILTER (WHERE user_id IS NULL)",
      reserved: "count(*) FILTER (WHERE user_id IS NOT NULL)",
      average_minutes: "round(avg(EXTRACT(EPOCH FROM departure_time - arrival_time) / 60), 1)",
    },
  },
  Financial: {
    source: "parking_session",
    stamp: "departure_time",
    metrics: {
      departures: "count(*)",
      assessed_cents: "coalesce(sum(fee_cents), 0)",
      paid_count: "count(*) FILTER (WHERE demo_paid_at IS NOT NULL)",
      paid_cents: "coalesce(sum(fee_cents) FILTER (WHERE demo_paid_at IS NOT NULL), 0)",
      unpaid_cents: "coalesce(sum(fee_cents) FILTER (WHERE demo_paid_at IS NULL), 0)",
      average_fee_cents: "round(avg(fee_cents))",
    },
  },
  Feedback: {
    source: "parking_feedback",
    stamp: "created_at",
    metrics: {
      reviews: "count(*)",
      average_rating: "round(avg(rating), 2)",
      ...Object.fromEntries([1, 2, 3, 4, 5].map(rating => [
        `stars_${rating}`, `count(*) FILTER (WHERE rating = ${rating})`,
      ])),
    },
  },
};

// Checks for valid day format (YYYY-MM-DD) and that the date is a real calendar day.
export function validDay(value) {
  return typeof value === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

// Checks for a valid month (YYYY-MM) and returns its start and end dates (YYYY-MM-DD) if valid, or null if invalid.
export function monthBounds(month) {
  if (typeof month !== "string" || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const start = `${month}-01`;
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return [start, end.toISOString().slice(0, 10)];
}

// Report for a specific date range.
export async function dailyReport(kind, start, end) {
  const { source, stamp, metrics } = reports[kind];
  const columns = Object.entries(metrics).map(([key, expression]) => `${expression} AS ${key}`);
  const { rows } = await pool.query(`
    SELECT to_char(${stamp} AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, ${columns.join(", ")}
    FROM ${source}
    WHERE ${stamp} >= ($1::date::timestamp AT TIME ZONE 'UTC')
      AND ${stamp} < (($2::date + 1)::timestamp AT TIME ZONE 'UTC')
    GROUP BY 1 ORDER BY 1 DESC`, [start, end]);
  return rows;
}

// Generates a CSV attachment for a report type and date range.
export async function reportAttachment(kind, month, bounds) {
  const rows = await dailyReport(kind, ...bounds);
  const keys = ["day", ...Object.keys(reports[kind].metrics)];
  // The report contains only generated dates and aggregated numeric fields.
  const content = [keys.join(","), ...rows.map(row => keys.map(key => row[key] ?? "").join(","))].join("\r\n") + "\r\n";
  return { filename: `parksmart-${kind.toLowerCase()}-${month}.csv`, content, contentType: "text/csv" };
}

// Checks if the environment is configured to send report emails.
export function reportEmailAvailable() {
  return Boolean(process.env.REPORT_SMTP_URL && process.env.REPORT_FROM_EMAIL);
}

// Sends a monthly report email to the specified recipient with CSV attachments for each report type.
export async function emailMonthlyReport(recipient, month, bounds) {
  const transport = nodemailer.createTransport(process.env.REPORT_SMTP_URL, {
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  const attachments = await Promise.all(Object.keys(reports).map(kind => reportAttachment(kind, month, bounds)));
  await transport.sendMail({
    from: process.env.REPORT_FROM_EMAIL,
    to: recipient,
    subject: `ParkSmart monthly reports · ${month}`,
    text: `Attached are the sessions, financial, and feedback reports for ${month} (UTC). Payments reflect the demo payment system.`,
    attachments,
  });
}