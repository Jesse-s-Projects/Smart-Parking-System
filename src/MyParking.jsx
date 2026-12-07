// Component to show the user's sessions, history, vehicles, and contact info.

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { dateTime } from "./utilities.js";
import { Notice, SessionDetails, Status, VehicleDescription } from "./common.jsx";

// Allows adding of new vehicles and editing of current ones.
function VehicleForm({ vehicle, onSave, onCancel }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const path = vehicle ? `/vehicles/${vehicle.vehicle_id}` : "/vehicles";
      const result = await api(path, values, vehicle ? "PATCH" : "POST");
      onSave(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="form vehicle-form" onSubmit={submit}>
    <h3>{vehicle ? "Edit vehicle" : "Add vehicle"}</h3>
    <div className="field-pair">
      <label>License plate<input name="license_plate" defaultValue={vehicle?.license_plate} maxLength={20} required /></label>
      <label>Plate state<input name="state" defaultValue={vehicle?.state ?? "TX"} maxLength={20} required /></label>
      <label>Make<input name="make" defaultValue={vehicle?.make} maxLength={50} required /></label>
      <label>Model<input name="model" defaultValue={vehicle?.model} maxLength={50} required /></label>
      <label>Year<input name="year" type="number" defaultValue={vehicle?.year ?? ""} min="1900" max="2100" /></label>
      <label>Color<input name="color" defaultValue={vehicle?.color ?? ""} maxLength={50} /></label>
    </div>
    <Notice error={error} />
    <div className="actions">
      <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save vehicle"}</button>
      <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  </form>;
}

// Lists current vehicles and allows deletion of current one. This should probably be combined with the other function eventually.
function Vehicles({ vehicles, refresh }) {
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function remove(id) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/vehicles/${id}`, undefined, "DELETE");
      setRemoving("");
      setNotice("Vehicle removed.");
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="surface section">
    <div className="section-heading"><h2>Vehicles</h2>
      {editing === null && <button type="button" onClick={() => { setEditing("new"); setRemoving(""); setError(""); setNotice(""); }}>Add vehicle</button>}
    </div>
    {!vehicles.length && <p className="muted">No registered vehicles.</p>}
    <ul className="item-list">{vehicles.map(vehicle => <li key={vehicle.vehicle_id}>
      <div className="section-heading">
        <div><strong>{vehicle.license_plate} · {vehicle.state}</strong><p className="muted"><VehicleDescription vehicle={vehicle} /></p></div>
        <div className="actions">
          <button type="button" disabled={busy} onClick={() => { setEditing(vehicle); setRemoving(""); setError(""); setNotice(""); }}>Edit</button>
          <button type="button" className="danger" disabled={busy} onClick={() => { setRemoving(vehicle.vehicle_id); setEditing(null); setError(""); setNotice(""); }}>Remove</button>
        </div>
      </div>
      {removing === vehicle.vehicle_id && <div className="confirm-row">
        <p>Remove {vehicle.license_plate} from your account?</p>
        <div className="actions">
          <button type="button" className="danger" disabled={busy} onClick={() => remove(vehicle.vehicle_id)}>{busy ? "Removing…" : "Remove vehicle"}</button>
          <button type="button" disabled={busy} onClick={() => { setRemoving(""); setError(""); }}>Cancel</button>
        </div>
      </div>}
    </li>)}</ul>
    {editing && <VehicleForm key={editing.vehicle_id ?? "new"} vehicle={editing === "new" ? null : editing}
      onCancel={() => setEditing(null)} onSave={() => { setEditing(null); setNotice("Vehicle saved."); refresh(); }} />}
    <Notice error={error} />
    {notice && <p className="notice" role="status">{notice}</p>}
  </section>;
}

// Section to display the current contact info (just phone number, still need to add email and password editing, etc.)
function Contact({ user, onUser }) {
  const [editing, setEditing] = useState(!user.phone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    const phone = new FormData(event.currentTarget).get("phone");
    setBusy(true);
    setError("");
    try {
      onUser(await api("/auth/profile", { phone }, "PATCH"));
      setEditing(false);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="surface section">
    <h2>Contact</h2>
    {editing ? <form className="form" onSubmit={submit}>
      <label>Phone number<input name="phone" type="tel" defaultValue={user.phone || ""} maxLength={40} required /></label>
      <Notice error={error} />
      <div className="actions"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save phone number"}</button>
        {user.phone && <button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>}</div>
    </form> : <div className="section-heading"><span>{user.phone}</span>
      <button type="button" onClick={() => { setError(""); setEditing(true); }}>Edit phone</button></div>}
  </section>;
}

// Handles the feedback submission function (pretty neat huh)
function Feedback({ session, refresh }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      await api(`/sessions/${session.session_id}/feedback`, values);
      setSaved(true);
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  const dialog = useRef(null);
  const [rating, setRating] = useState(0);
  if (session.rating || saved) return <p className="notice">Feedback submitted · {session.rating || rating}/5</p>;
  return <div><button onClick={() => dialog.current.showModal()}>Leave feedback</button>
    <dialog ref={dialog}><form className="form" onSubmit={submit}>
      <h2>Rate your stay</h2>
      <div className="stars">{[1,2,3,4,5].map(n => <button type="button" key={n} aria-label={n+" stars"} aria-pressed={rating===n} onClick={() => setRating(n)}>{rating>=n?"★":"☆"}</button>)}</div>
      <input type="hidden" name="rating" value={rating}/>
      <label>Comments<textarea name="comment" maxLength={1000}/></label>
      <Notice error={error}/><div className="actions"><button className="primary" disabled={!rating || busy}>Submit feedback</button><button type="button" onClick={() => dialog.current.close()}>Cancel</button></div>
    </form></dialog></div>;

}

// Primary function to pull all of the user's data together for formatting and display.
export default function MyParking({ user, onUser, onExpired }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const [vehicles, reservations] = await Promise.all([api("/vehicles"), api("/reservations")]);
      setData({ vehicles, reservations });
      setError("");
    } catch (failure) {
      if (failure.status === 401) onExpired();
      else setError(failure.message);
    }
  }, [onExpired]);

  useEffect(() => {
    const initial = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 10000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [refresh]);
  const records = data?.reservations ?? [];
  const isCurrent = record => ["held", "active"].includes(record.status);
  const [tab, setTab] = useState("Sessions");
  const history = tab === "History";
  const visible = records.filter(record => history ? !isCurrent(record) : isCurrent(record));
  return <>
    <nav className="subnav" aria-label="My parking sections">{["Sessions","History","Vehicles","Contact"].map(name =>
      <button key={name} aria-current={tab===name?"page":undefined} onClick={() => setTab(name)}>{name}</button>)}</nav>
    <Notice error={error}/>
    {data && (tab === "Vehicles" ? <Vehicles vehicles={data.vehicles} refresh={refresh}/> :
      tab === "Contact" ? <Contact user={user} onUser={onUser}/> :
      <section className="surface section"><h2>{history ? "Parking history" : "Reservations and active sessions"}</h2>
        {!visible.length && <p className="muted">No records.</p>}
        {visible.map(session => <article key={session.reservation_id || session.session_id}>
          {history ? <details className="history-row"><summary>{session.license_plate} · {dateTime(session.departure_time || session.created_at)}</summary>
            <p>{session.space_number} · <Status status={session.status}/></p><SessionDetails session={session}/>
            {session.status==="completed" && <Feedback session={session} refresh={refresh}/>}</details> :
            <><h3>{session.space_number} · {session.license_plate}</h3><Status status={session.status}/>
            <p>Kiosk code <code>{session.kiosk_code}</code></p>{session.status==="held" && <p>Hold expires {dateTime(session.expires_at)}</p>}<SessionDetails session={session}/></>}
        </article>)}</section>)}
  </>;
}