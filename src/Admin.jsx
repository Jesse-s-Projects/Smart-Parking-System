// Admin page to provide management capabilities.

import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import { dateTime, money, spaceTypes } from "./utilities.js";
import { Notice, Status, VehicleDescription } from "./common.jsx";
import { FloorPlan, FloorSelector } from "./ParkingMap.jsx";
import Reports from "./Reports.jsx";

// Sections/tabs for different functions. Still not sure exactly how to split these, as I think some of them can be combined maybe?
const sections = ["Reports", "Sessions", "Vehicle records", "Spaces and floors"];

// General admin interface to hold the different views. This section is a bit of a mess and needs refactoring.
function Overview({ section, onExpired }) {
  const [month] = useState(new Date().toISOString().slice(0, 7));
  const [plate, setPlate] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!month) return;
    let live = true;
    const query = new URLSearchParams({ month, plate });
    async function refresh() {
      try {
        const result = await api(`/admin/dashboard?${query}`);
        if (live) { setData(result); setError(""); }
      } catch (failure) {
        if (!live) return;
        if (failure.status === 401) onExpired();
        else setError(failure.message);
      }
    }
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => { live = false; clearInterval(timer); };
  }, [month, plate, onExpired]);

  // Returns the combined session and vehicle data, but needs to be split at some point into different componenets.
  return <section className="surface section">
    <div className="section-heading">
      <h2>{section}</h2>
      {section === "Vehicle records" && <label>Search plate<input value={plate} maxLength={20} onChange={event => setPlate(event.target.value)} /></label>}
    </div>
    <Notice error={error} />
    {!data && !error && <p className="muted" role="status">Loading {section.toLowerCase()}…</p>}
    {section === "Sessions" && data && <div className="table-wrap"><table>
      <thead><tr><th>Space</th><th>Plate</th><th>Status</th><th>Arrival</th><th>Departure</th><th>Fee</th><th>Feedback</th></tr></thead>
      <tbody>{data.sessions.map(session => <tr key={session.session_id}>
        <th scope="row">{session.space_number}</th><td>{session.license_plate}</td><td><Status status={session.status} /></td>
        <td>{dateTime(session.arrival_time)}</td><td>{session.departure_time ? dateTime(session.departure_time) : "—"}</td>
        <td>{session.fee_cents == null ? "—" : money(session.fee_cents)}</td>
        <td>{session.rating ? `${session.rating}/5${session.comment ? ` · ${session.comment}` : ""}` : "—"}</td>
      </tr>)}{!data.sessions.length && <tr><td colSpan="7">No sessions recorded.</td></tr>}</tbody>
    </table></div>}
    {section === "Vehicle records" && data && <div className="table-wrap"><table>
      <thead><tr><th>Plate</th><th>State</th><th>Vehicle</th></tr></thead>
      <tbody>{data.vehicles.map(vehicle => <tr key={vehicle.vehicle_id}><th scope="row">{vehicle.license_plate}</th>
        <td>{vehicle.state}</td><td><VehicleDescription vehicle={vehicle} /></td></tr>)}
        {!data.vehicles.length && <tr><td colSpan="3">No matching vehicles.</td></tr>}</tbody>
    </table></div>}
  </section>;
}

// Floor editor, also a mess and probably needs separate components.
function LayoutEditor({ floor, spots, refresh, floors, changeFloor }) {
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState("");

  // Allows uploading a new image for a floor plan.
  async function upload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const image = new FormData(form).get("image");
    if (!image?.size || image.size > 5 * 1024 * 1024) {
      setError("Choose a PNG, JPEG, or WebP file up to 5 MB.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/admin/floors/${floor.floor_id}/image`, image, "PUT");
      await refresh();
      setVersion(value => value + 1);
      setDraft({});
      setNotice("Floor plan uploaded.");
      form.reset();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  // Tracks changes to the spots on the image for use in a single 'save' action.
  const [draft, setDraft] = useState({});
  const visible = spots.map(item => ({ ...item, ...draft[item.id] }));
  const spot = visible.find(item => item.id === id);
  const updateSpot = changes => setDraft(current => ({...current, [id]: {...current[id], ...changes}}));
  async function createSpace(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const created = await api(`/admin/floors/${floor.floor_id}/spaces`, values);
      await refresh();
      setId(created.id);
      setAdding(false);
      setNotice(`${created.space_number} added.`);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  // Blocks a space from being available for maintenance, etc.
  async function removeSpace() {
    if (confirmRemoval !== spot?.id) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/admin/spots/${spot.id}`, undefined, "DELETE");
      setDraft(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== spot.id)));
      setConfirmRemoval("");
      setId("");
      await refresh();
      setNotice(`${spot.space_number} removed from availability.`);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  // Updates the position of a space on the floor plan.
  function place(x, y) {
    if (spot) updateSpot({map_x: x, map_y: y});
    setNotice("");
  }
  // Pushes all changes to save at once. QoL change later may be to save immediately after change in case the page is closed before saving.
  async function save() {
    setBusy(true);
    setError("");
    try {
      const markers = Object.entries(draft).map(([id, point]) => ({id, x: point.map_x, y: point.map_y, type: point.type, status: point.status}));
      await api(`/admin/floors/${floor.floor_id}/markers`, {markers}, "PUT");
      await refresh();
      setDraft({});
      setNotice("Changes saved.");
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  // Renders the interface for the floor plan editor. 
  return <div className="editor-grid">
    <aside className="editor-side"><FloorSelector floors={floors} value={floor.floor_id} onChange={changeFloor}/>
      <button type="button" disabled={busy} onClick={() => { setAdding(true); setConfirmRemoval(""); }}>Add space</button>
      {visible.map(item => <button key={item.id} disabled={busy} aria-pressed={id===item.id}
        onClick={() => { setId(item.id); setConfirmRemoval(""); }}>
        {item.space_number}<span>{spaceTypes[item.type]} · {item.status}</span></button>)}</aside>
    <div className="section-stack">
      <form className="floor-upload" onSubmit={upload}><label>Floor plan image<input type="file" name="image" accept="image/png,image/jpeg,image/webp" required/></label>
        <button className="primary" disabled={busy}>Upload floor plan</button></form>
      {adding && <form className="spot-editor form" onSubmit={createSpace}>
        <h3>Add space</h3>
        <div className="row">
          <label>Space label<input name="number" required maxLength={20} /></label>
          <label>New space type<select name="type">
            {Object.entries(spaceTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        <div className="actions">
          <button className="primary" disabled={busy}>Create space</button>
          <button type="button" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
        </div>
      </form>}
      {floor.has_image && <p className="muted">Uploading a replacement clears this floor’s markers.</p>}
      {floor.has_image && <FloorPlan floor={floor} spots={visible} selected={id} onSelect={value => { if (!busy) { setId(value); setConfirmRemoval(""); } }} onPosition={spot && !busy ? place : undefined} imageVersion={version}/>}
      {spot && <fieldset className="spot-editor" disabled={busy}>
        <legend>Space {spot.space_number}</legend>
        <div className="row">
          <label>Type<select aria-label="Type" value={spot.type} onChange={event => updateSpot({type: event.target.value})}>
            {Object.entries(spaceTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Status<select aria-label="Status" disabled={["occupied", "reserved"].includes(spot.status)} value={spot.status}
            onChange={event => updateSpot({status: event.target.value})}>
            <option value="available">Available</option><option value="blocked">Blocked</option>
            {["occupied", "reserved"].includes(spot.status) && <option value={spot.status}>{spot.status}</option>}
          </select></label>
        </div>
        {confirmRemoval === spot.id ? <div className="confirm-row">
          <p>Remove {spot.space_number} from availability? Past reservations and sessions stay in the system.</p>
          <div className="actions">
            <button type="button" className="danger" onClick={removeSpace}>Confirm removal</button>
            <button type="button" onClick={() => setConfirmRemoval("")}>Cancel removal</button>
          </div>
        </div> : <div className="actions"><button type="button" className="danger"
          disabled={["occupied", "reserved"].includes(spot.status)}
          onClick={() => setConfirmRemoval(spot.id)}>Remove space</button></div>}
        {floor.has_image && <p className="muted">Click an open point on the plan to move this marker.</p>}
      </fieldset>}
      <div><button className="primary" disabled={busy || !Object.keys(draft).length} onClick={save}>Save all changes</button></div>
      <Notice error={error}/>{notice && <p role="status">{notice}</p>}
    </div>
  </div>;
}

// Helper function to pull the data for the editor and change the floor being edited.
function Facility({ section, onExpired }) {
  const [data, setData] = useState(null);
  const [floorId, setFloorId] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const [floors, spots] = await Promise.all([api("/floors"), api("/parking-spots")]);
      setData({ floors, spots });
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
  const floors = data?.floors ?? [];
  const floor = floors.find(item => item.floor_id === floorId) ?? floors[0];
  const spots = (data?.spots ?? []).filter(spot => spot.floor_id === floor?.floor_id);

  return <section className="surface section">
    <div className="section-heading"><h2>{section}</h2>

    </div>
    <Notice error={error} />
    {!data && !error && <p className="muted" role="status">Loading floors…</p>}
    {floor && <LayoutEditor floors={floors} changeFloor={setFloorId} key={floor.floor_id} floor={floor} spots={spots} refresh={refresh} />}
  </section>;
}

// Main admin tab component. 
export default function Admin({ onExpired }) {
  const [section, setSection] = useState(sections[0]);
  return <>
    <h1>Admin</h1>
    <nav className="subnav" aria-label="Admin sections">{sections.map(item =>
      <button type="button" key={item} aria-current={section === item ? "page" : undefined} onClick={() => setSection(item)}>{item}</button>
    )}</nav>
    {section === "Reports" ? <Reports onExpired={onExpired} /> : sections.slice(1, 3).includes(section) ? <Overview section={section} onExpired={onExpired} />
      : <Facility section={section} onExpired={onExpired} />}
  </>;
}