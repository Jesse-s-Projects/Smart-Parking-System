// Reports UI for the admin page

import { useEffect, useState } from "react";
import { api, apiUrl } from "./api.js";
import { money } from "./utilities.js";
import { Notice } from "./common.jsx";

// Creates presets of reports and timelines
const presets = ["Today", "Last 7 days", "This month", "Last month", "Custom"];
const columns = {
  Sessions: {
    starts: "Starts", completed: "Completed", active: "Still active", walk_up: "Walk-ups",
    reserved: "Reservations", average_minutes: "Avg. minutes",
  },
  Financial: {
    departures: "Departures", assessed_cents: "Assessed", paid_count: "Payments",
    paid_cents: "Demo receipts", unpaid_cents: "Unpaid fees", average_fee_cents: "Avg. fee",
  },
  Feedback: {
    reviews: "Reviews", average_rating: "Avg. rating", stars_1: "1 star", stars_2: "2 stars",
    stars_3: "3 stars", stars_4: "4 stars", stars_5: "5 stars",
  },
};

// Date conversion
const utcDay = date => date.toISOString().slice(0, 10);

// Creates the actual time variables based on the selected timeline preset
function period(preset) {
  const end = new Date();
  const start = new Date(end);
  if (preset === "This month") start.setUTCDate(1);
  if (preset === "Last 7 days") start.setUTCDate(start.getUTCDate() - 6);
  if (preset === "Last month") {
    end.setUTCDate(0);
    start.setTime(end.getTime());
    start.setUTCDate(1);
  }
  return [utcDay(start), utcDay(end)];
}

// Handles the automated monthly reporting function. This needs more work to make it more user friendly (Maybe pre-made integrations with common mail providers too?).
function MonthlyReports({ kind, onExpired }) {
  const [month, setMonth] = useState(() => period("Last month")[0].slice(0, 7));
  const [recipient, setRecipient] = useState("");
  const [enabled, setEnabled] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    api("/admin/reports/email").then(result => {
      if (current) setEnabled(result.enabled);
    }).catch(failure => {
      if (!current) return;
      if (failure.status === 401) onExpired();
      else setError(failure.message);
    });
    return () => { current = false; };
  }, [onExpired]);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("/admin/reports/email", { month, recipient });
      setMessage(`Monthly reports sent to ${recipient}.`);
    } catch (failure) {
      if (failure.status === 401) onExpired();
      else setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="monthly-reports">
    <h3>Monthly reports</h3>
    <form className="report-filters" onSubmit={send}>
      <label>Month (UTC)<input type="month" value={month} required onChange={event => setMonth(event.target.value)} /></label>
      {month && <a className="button-link" href={apiUrl("/admin/reports/csv?" + new URLSearchParams({ kind, month }))}>Download {kind.toLowerCase()} CSV</a>}
      {enabled && <>
        <label>Recipient email<input type="email" value={recipient} required maxLength={254}
          onChange={event => setRecipient(event.target.value)} /></label>
        <button className="primary" disabled={busy}>{busy ? "Sending…" : "Email all three reports"}</button>
      </>}
    </form>
    {enabled === false && <p className="muted">Configure SMTP to email monthly reports from ParkSmart.</p>}
    <Notice error={error} />
    {message && <p role="status">{message}</p>}
  </section>;
}

// Handles arranging and displaying the relevant data for whichever kind of report and timeline is selected.
export default function Reports({ onExpired }) {
  const [kind, setKind] = useState("Sessions");
  const [preset, setPreset] = useState("This month");
  const [[start, end], setRange] = useState(() => period("This month"));
  const [expenses, setExpenses] = useState("");
  const [result, setResult] = useState(null);
  const query = new URLSearchParams({ kind, start, end }).toString();
  const rows = result?.query === query ? result.rows : null;
  const error = result?.query === query ? result.error : "";
  const invalidRange = !start || !end || start > end;

  useEffect(() => {
    if (invalidRange) return;
    let current = true;
    api("/admin/reports?" + query).then(rows => {
      if (current) setResult({ query, rows });
    }).catch(failure => {
      if (!current) return;
      if (failure.status === 401) onExpired();
      else setResult({ query, error: failure.message });
    });
    return () => { current = false; };
  }, [query, invalidRange, onExpired]);

  function changePeriod(event) {
    const selection = event.target.value;
    setPreset(selection);
    setExpenses("");
    if (selection !== "Custom") setRange(period(selection));
  }

  const net = rows?.reduce((sum, row) => sum + Number(row.paid_cents), 0) - Math.round(Number(expenses) * 100);

  return <section className="surface section">
    <h2>Reports</h2>
    <div className="report-filters">
      <label>Report type<select aria-label="Report type" value={kind} onChange={event => setKind(event.target.value)}>
        {Object.keys(columns).map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Period<select aria-label="Period" value={preset} onChange={changePeriod}>
        {presets.map(value => <option key={value}>{value}</option>)}
      </select></label>
      {preset === "Custom" && <>
        <label>From (UTC)<input type="date" value={start} onChange={event => { setExpenses(""); setRange([event.target.value, end]); }} /></label>
        <label>Through (UTC)<input type="date" value={end} onChange={event => { setExpenses(""); setRange([start, event.target.value]); }} /></label>
      </>}
    </div>
    <Notice error={invalidRange ? "Choose a valid date range." : error} />
    {!invalidRange && !error && !rows && <p role="status">Loading report…</p>}
    {rows?.length > 0 ? <div className="table-wrap"><table>
      <thead><tr><th scope="col">Date (UTC)</th>{Object.values(columns[kind]).map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.day}><th scope="row">{row.day}</th>
        {Object.keys(columns[kind]).map(key => <td key={key}>{row[key] == null ? "—" : key.endsWith("_cents") ? money(row[key]) : row[key]}</td>)}
      </tr>)}</tbody>
    </table></div> : rows && <p>No activity in this period.</p>}
    {kind === "Financial" && rows && <div className="row">
      <label>Operating expenses for this period ($)<input type="number" min="0" step=".01" value={expenses}
        onChange={event => setExpenses(event.target.value)} /></label>
      {expenses !== "" && Number(expenses) >= 0 && <p>Estimated demo profit <strong>{money(net)}</strong></p>}
    </div>}
    <MonthlyReports kind={kind} onExpired={onExpired} />
  </section>;
}