// File to handle kiosk operations like walk-up, availability checking, check-in, and check-out. This will later be modified to work with physical kiosk hardware to generate and print tickets.

import { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, dateTime, money } from "../../src/api.js";
import "../../ui/theme.css";
import "./kiosk.css";

// Mapping values for display.
const spaceTypes = { standard: "Standard", accessible: "Accessible", ev: "EV charging", compact: "Compact" };
const titles = { walk: "Find a space", arrive: "Check in", leave: "Check out" };
const headings = { held: "Reservation found", active: "Parking session", completed: "Checked out", expired: "Reservation expired" };

const Keyboard = createContext(null);

// Touch input setup
function TouchInput({label, value, onChange, maxLength, required, type = "text"}) {
  const {active, setActive, panel} = useContext(Keyboard);

  // Setting keys to show based on current field. I.e. if phone is the selected field, only show characters needed for phone numbers, same for codes and license plates.
  const keys = type === "tel" ? "1234567890+" : type === "code" ? "1234567890ABCDEF" : "1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ";

  // Returns input field with correct label and handlers, as well as renders the keyboard panel.
  return <div className="touch-field">
    <div className="touch-input-line">
      <label>{label}<input type={type === "tel" ? "tel" : "text"} autoCapitalize="characters" spellCheck={false}
        autoComplete="off" inputMode={type === "tel" ? "tel" : "text"}
        onFocus={() => setActive(label)} value={value} maxLength={maxLength} required={required}
        onChange={event => onChange(event.target.value)} /></label>
    </div>
    {active === label && panel && createPortal(<aside className="key-panel"><h2>{label}</h2><output>{value || "—"}</output><div className="touch-keys" aria-label={`${label} keypad`}>
      {[...keys].map(key => <button key={key} type="button" onClick={() => onChange((value + key).slice(0, maxLength))}>{key}</button>)}
      <button type="button" className="key-back" aria-label="Backspace" onClick={() => onChange(value.slice(0, -1))}>⌫</button>
    </div></aside>, panel)}
  </div>;
}

function WalkUp({busy, onSubmit}) {

  // Setting state variables for the walk-up form, along with any relevant defaults.
  const [availability, setAvailability] = useState(null);
  const [floorId, setFloorId] = useState("");
  const [selected, setSelected] = useState("");
  const [plate, setPlate] = useState("");
  const [state, setState] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");

  // Poll availability endpoint every 5 seconds to keep the kiosk up to date with available spaces.
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const result = await api("/kiosk/availability");
        if (live) {
          setAvailability(result); 
          setError("");
        }
      } catch (failure) {
        if (live) setError(failure.message);
      }
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  // Pull available space data from API response, and filter by currently selected floor.
  const spaces = availability?.spaces ?? [];
  const floors = [...new Map(spaces.map(spot => [spot.floor_id, spot.floor_name])).entries()];
  const floor = floors.find(([id]) => id === floorId) ?? floors[0];
  const displayed = spaces.filter(spot => spot.floor_id === floor?.[0]);
  const selection = displayed.some(spot => spot.id === selected) ? selected : "";

  // Handles form submission and renders the form with the appropriate fields and buttons.
  return <form className="form walk-up" onSubmit={event => {
    event.preventDefault();
    if (selection) onSubmit({ spotId: selection, plate, state, phone });
  }}>
    <div className="touch-section space-column">
      <label><span>Floor</span><select aria-label="Floor" value={floor?.[0] ?? ""} disabled={!floor}
        onChange={event => { setFloorId(event.target.value); setSelected(""); }}>
        {!floors.length && <option value="">No available floors</option>}
        {floors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <div className="space-buttons" aria-label="Available spaces">
        {displayed.map(spot => <button type="button" key={spot.id} aria-pressed={selection === spot.id}
          onClick={() => setSelected(spot.id)}><strong>{spot.space_number}</strong><span>{spaceTypes[spot.type]}</span></button>)}
      </div>
      {!availability && !error && <p role="status">Loading spaces…</p>}
      {availability && !spaces.length && <p role="status">No spaces available.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="touch-section">
      <TouchInput label="License plate" value={plate} onChange={setPlate} maxLength={20} required />
      <TouchInput label="Plate state" value={state} onChange={setState} maxLength={2} required />
      <TouchInput label="Phone number" type="tel" value={phone} onChange={setPhone} maxLength={24} required />
      {availability && <p className="muted">{money(availability.hourlyRateCents)}/hour, prorated</p>}
      <button className="primary" disabled={busy || !selection}>{busy ? "Starting…" : "Start parking"}</button>
    </div>
  </form>;
}

// Renders the lookup form for users with a code.
function Lookup({busy, onSubmit}) {
  const [code, setCode] = useState("");
  return <form className="form lookup-form" onSubmit={event => {
    event.preventDefault();
    onSubmit({code});
  }}>
    <TouchInput label="Parking code" type="code" value={code} onChange={setCode} maxLength={12} required />
    <button className="primary" disabled={busy || code.length !== 12}>{busy ? "Searching…" : "Find parking record"}</button>
  </form>;
}

// Form for handling check-in and check-out.
function Receipt({ record, mode, arrived, busy, onAction }) {
  // Pull status and check for discrepancies. I.e. if someone already checked in but is trying to check in again, etc.
  const status = record.status;
  const atArrival = arrived || Boolean(record.code);
  const arrivalMismatch = mode === "arrive" && status === "active" && !atArrival;
  const departureMismatch = mode === "leave" && status === "held";

  // Render the form and relevant data. This section is still built out assuming a demo environment, so no payment integration or handling is included yet. This will be added in a future update.
  return <>
    <h1>{atArrival ? "Checked in" : arrivalMismatch ? "Already checked in" : headings[status] || status}</h1>
    {record.code && <div className="ticket" role="status">
      <strong>Your parking code</strong><code>{record.code}</code>
      <p>Save this code for checkout.</p>
    </div>}
    <dl className="receipt">
      <div><dt>Space</dt><dd>{record.space_number}{record.floor_name && ` · ${record.floor_name}`}</dd></div>
      <div><dt>Vehicle</dt><dd>{record.license_plate}</dd></div>
      {status === "held" && <div><dt>Hold expires</dt><dd>{dateTime(record.expires_at)}</dd></div>}
      {record.arrival_time && <div><dt>Arrival</dt><dd>{dateTime(record.arrival_time)}</dd></div>}
      {record.departure_time && <div><dt>Departure</dt><dd>{dateTime(record.departure_time)}</dd></div>}
      {status === "completed" && record.duration_seconds != null && <div><dt>Time parked</dt>
        <dd>{Math.floor(record.duration_seconds / 60)}m {record.duration_seconds % 60}s</dd></div>}
      {mode === "leave" && record.fee_cents != null && <div><dt>Parking fee</dt><dd>{money(record.fee_cents)}</dd></div>}
    </dl>
    {mode === "arrive" && status === "held" && <button className="primary" disabled={busy} onClick={() => onAction("check-in")}>
      {busy ? "Checking in…" : "Confirm check-in"}
    </button>}
    {departureMismatch && <p className="error" role="status">This reservation has not checked in. Return to the start and select Check in.</p>}
    {mode === "leave" && status === "active" && <div className="touch-section">
      <p>Estimated charge <strong>{money(record.estimated_fee)}</strong></p><p className="muted">{money(record.hourlyRateCents)}/hour through confirmation.</p>
      <button className="primary" disabled={busy} onClick={() => onAction("check-out")}>{busy ? "Checking out…" : "Check out with demo payment"}</button>
    </div>}
    {mode === "leave" && record.demo_paid_at && <p className="notice" role="status">Demo payment recorded.</p>}
  </>;
}

// Main component that controls the kiosk flow and state.
export default function Kiosk() {
  // Setting state variables for controlling which kiosk flow is active.
  const [mode, setMode] = useState("");
  const [panel, setPanel] = useState(null);
  const [active, setActive] = useState("License plate");
  function openMode(next) {
    setActive(next === "walk" ? "License plate" : "Parking code");
    setMode(next);
  }
  const [record, setRecord] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [arrived, setArrived] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Begins whichever flow is selected.
  async function begin(values) {
    setBusy(true);
    setError("");
    // Calls the correct API endpoint and sets relevant state variables accordingly.
    try {
      const result = await api(`/kiosk/${mode === "walk" ? "walk-in" : "lookup"}`, values);
      setRecord(result);
      setCredentials({ code: result.code ?? values.code, phone: values.phone });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  // Passes the code and phone number to the API for check-in or check-out and updates the state accordingly. This will later be modified to handle payment processing and ticket printing.
  async function action(name) {
    setBusy(true);
    setError("");
    try {
      const result = await api(`/kiosk/${name}`, credentials);
      setRecord(current => ({ ...current, ...result }));
      if (name === "check-in") setArrived(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  // Clears state variables to reset the kiosk back to the start screen.
  function reset() {
    setMode("");
    setRecord(null);
    setCredentials(null);
    setArrived(false);
    setError("");
  }

  // Renders the entire kiosk UI, changing the displayed page based on the current state.
  return <main className="kiosk">
    <header className="kiosk-header"><span className="brand"><span aria-hidden="true" className="brand-mark">P</span>ParkSmart</span></header>
    <section className="surface kiosk-panel">
      {!mode && <>
        <h1>Parking Kiosk</h1>
        <div className="kiosk-start">
          <button type="button" className="primary" onClick={() => openMode("walk")}>Find a space</button>
          <button type="button" onClick={() => openMode("arrive")}>Check in with a reservation</button>
          <button type="button" onClick={() => openMode("leave")}>Check out</button>
        </div>
      </>}
      {mode && !record && <>
        <h1>{titles[mode]}</h1>
        <div className="kiosk-entry"><Keyboard.Provider value={{active,setActive,panel}}>{mode === "walk" ? <WalkUp busy={busy} onSubmit={begin} /> : <Lookup busy={busy} onSubmit={begin} />}</Keyboard.Provider><div ref={setPanel}/></div>
      </>}
      {record && <Receipt record={record} mode={mode} arrived={arrived} busy={busy} onAction={action} />}
      {error && <p className="error" role="alert">{error}</p>}
      {mode && <footer><button type="button" disabled={busy} onClick={reset}>{record ? "Done" : "Back"}</button></footer>}
    </section>
  </main>;
}
