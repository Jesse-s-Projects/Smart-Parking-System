// This is the main parking map/selection component. A bit gross in some places, really needs some TLC.

import { useCallback, useEffect, useState } from "react";
import { api, apiUrl } from "./api.js";
import { dateTime, money, spaceTypes, statuses } from "./utilities.js";
import { Notice, Status } from "./common.jsx";

// Allows a user to change the currently displayed floor for viewing/seletcion.
export function FloorSelector({ floors, value, onChange }) {
  return <label><span>Floor</span><select aria-label="Floor" value={value} onChange={event => onChange(event.target.value)}>
    {!floors.length && <option value="">No floors</option>}
    {floors.map(floor => <option key={floor.floor_id} value={floor.floor_id}>{floor.floor_name}</option>)}
  </select></label>;
}

// Shows the floor plan for the current floor, falls back to a normal list of the spots if no floor plan image is available.
export function FloorPlan({ floor, spots, selected, onSelect, onPosition, imageVersion }) {
  const [imageFailed, setImageFailed] = useState(false);
  if (!floor || !floor.has_image) return <p className="muted">No floor plan uploaded.</p>;

  function place(event) {
    if (!onPosition) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    onPosition(100 * (event.clientX - left) / width, 100 * (event.clientY - top) / height);
  }

  return <div className="floor-plan">
    <img key={imageVersion} src={apiUrl(`/floors/${floor.floor_id}/image?v=${imageVersion ?? 0}`)}
      onError={() => setImageFailed(true)} onLoad={() => setImageFailed(false)}
      alt={`${floor.floor_name} layout`} draggable={false} />
    {imageFailed && floor.has_image ? <p className="error">The floor image could not be loaded.</p> : <>
      {onPosition && <button type="button" className="position-target" aria-label="Place marker on image"
        onClick={event => { if (event.detail > 0) place(event); }} tabIndex={-1} />}
      {spots.filter(spot => spot.map_x != null && spot.map_y != null).map(spot => {
        const position = { left: `${spot.map_x}%`, top: `${spot.map_y}%` };
        return <button key={spot.id} type="button" style={position} className={`map-pin status-${spot.status} ${selected === spot.id ? "chosen" : ""}`}
            aria-label={`${spot.space_number}, ${spaceTypes[spot.type]}, ${statuses[spot.status]}`} aria-pressed={selected === spot.id}
            onClick={() => onSelect(spot.id)}>{spot.space_number}</button>;
      })}
    </>}
  </div>;
}

// Handles showing space info and sending reservation requests.
function Reservation({ spot, vehicles, user, config, onReserve, openParking }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!spot) return null;

  async function reserve(event) {
    event.preventDefault();
    const { vehicleId } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      onReserve(await api("/reservations", { vehicleId, spotId: spot.id }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="surface section">
    <div className="section-heading"><h2>{spot.space_number}</h2><Status status={spot.status} /></div>
    <p className="muted">{spot.floor_name} · {spaceTypes[spot.type]}</p>
    {spot.status === "available" && <>
      {config && <p>{money(config.hourlyRateCents)}/hour · {config.holdMinutes}-minute hold</p>}
      {!vehicles.length || !user.phone ? <>
        <p>{!user.phone ? "Add a phone number before reserving." : "Add a vehicle before reserving."}</p>
        <button type="button" onClick={openParking}>Open My parking</button>
      </> : <form className="form" onSubmit={reserve}>
        <label><span>Vehicle</span><select aria-label="Vehicle" name="vehicleId" required>
          {vehicles.map(vehicle => <option value={vehicle.vehicle_id} key={vehicle.vehicle_id}>{vehicle.license_plate} · {vehicle.make} {vehicle.model}</option>)}
        </select></label>
        <Notice error={error} />
        <button className="primary" disabled={busy}>{busy ? "Reserving…" : "Reserve space"}</button>
      </form>}
    </>}
  </section>;
}

// Main 'runner' function
export default function ParkingMap({ user, onExpired, openParking }) {
  const [data, setData] = useState(null);
  const [floorId, setFloorId] = useState("");
  const [type, setType] = useState("");
  const [selected, setSelected] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Continuous refresh
  const refresh = useCallback(async () => {
    try {
      const [spots, floors, vehicles, config] = await Promise.all(["/parking-spots", "/floors", "/vehicles", "/health"].map(path => api(path)));
      setData({ spots, floors, vehicles, config });
      setError("");
      return true;
    } catch (failure) {
      if (failure.status === 401) onExpired();
      else setError(failure.message);
      return false;
    }
  }, [onExpired]);

  useEffect(() => {
    const initial = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 10000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [refresh]);

  // Manual refresh
  async function refreshByUser() {
    setBusy(true);
    setFeedback("");
    const succeeded = await refresh();
    if (succeeded) setFeedback(`Updated at ${new Date().toLocaleTimeString()}`);
    setBusy(false);
  }

  // Setting relevant variables for knowing what to display
  const floors = data?.floors ?? [];
  const floor = floors.find(item => item.floor_id === floorId) ?? floors[0];
  const spots = (data?.spots ?? []).filter(spot => spot.floor_id === floor?.floor_id && (!type || spot.type === type));
  const spot = spots.find(item => item.id === selected);
  const isAdmin = user.role === "admin";
  const hasPlan = floor?.has_image;
  const unmapped = hasPlan ? spots.filter(item => item.map_x == null || item.map_y == null) : spots;

  function select(id) {
    setSelected(id);
    setReceipt(null);
  }

  // Monstrous UI component is returns. Maybe look into splitting this out for easier work on it?
  return <>
    <div className="toolbar">
      <div className="row">
        <FloorSelector floors={floors} value={floor?.floor_id ?? ""} onChange={id => { setFloorId(id); select(""); }} />
        <label><span>Space type</span><select aria-label="Space type" value={type} onChange={event => { setType(event.target.value); select(""); }}>
          <option value="">All types</option>{Object.entries(spaceTypes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
      </div>
      <div className="refresh-group">
        <span className="muted" role="status">{feedback}</span>
        <button type="button" disabled={busy} onClick={refreshByUser}>{busy ? "Refreshing…" : "Refresh availability"}</button>
      </div>
    </div>
    <Notice error={error} />
    {!data && !error ? <p role="status" className="muted">Loading spaces…</p> : <div className={hasPlan ? "map-columns" : "section-stack"}>
      <section className="surface section">
        <div className="section-heading"><h2>{floor?.facility ?? "Parking facility"}</h2><span className="muted">
          {isAdmin ? `${spots.length} spaces` : `${spots.length} available`}</span></div>
        {isAdmin && <div className="row"><Status status="available" /><Status status="reserved" /><Status status="occupied" /><Status status="blocked" /></div>}
        {!hasPlan && <div className="table-wrap"><table><thead><tr><th>Space</th><th>Type</th>{isAdmin && <th>Status</th>}<th></th></tr></thead><tbody>{spots.map(item => <tr key={item.id}><th>{item.space_number}</th><td>{spaceTypes[item.type]}</td>{isAdmin && <td><Status status={item.status} /></td>}<td><button onClick={() => select(item.id)}>Select {item.space_number}</button></td></tr>)}</tbody></table></div>}
        {hasPlan && <FloorPlan key={floor?.floor_id} floor={floor} spots={spots} selected={selected} onSelect={select} />}
        {!spots.length && <p className="muted">{isAdmin ? "No matching spaces." : "No spaces available for this selection."}</p>}
        {hasPlan && !!unmapped.length && (spot || receipt) && <div className="spot-list">
          {hasPlan && <h3>Spaces without markers</h3>}
          {unmapped.map(item => <button type="button" key={item.id} aria-pressed={selected === item.id} onClick={() => select(item.id)}>
            <strong>{item.space_number}</strong> <span>{spaceTypes[item.type]}</span>{isAdmin && <Status status={item.status} />}
          </button>)}
        </div>}
      </section>
      {receipt ? <section className="surface section" role="status">
        <h2>{receipt.space_number} reserved</h2>
        <code className="ticket-code">{receipt.kiosk_code}</code>
        <p>Check in at the kiosk by {dateTime(receipt.expires_at)}.</p>
      </section> : spot ? <Reservation key={spot.id} spot={spot} vehicles={data.vehicles} user={user} config={data.config}
        onReserve={value => { setReceipt(value); refresh(); }} openParking={openParking} /> : hasPlan && spots.length > 0 && <aside className="surface section">
        <h2>{isAdmin ? "Spaces on this floor" : "Available spaces"}</h2>
        <div className="spot-list">{spots.map(item => <button key={item.id} type="button" onClick={() => select(item.id)}>
          <strong>{item.space_number}</strong><span>{spaceTypes[item.type]}</span>{isAdmin && <Status status={item.status} />}
        </button>)}</div>
      </aside>}
    </div>}
  </>;
}