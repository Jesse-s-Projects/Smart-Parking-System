// Primary web app component.

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { Brand, Notice } from "./common.jsx";
import ParkingMap from "./ParkingMap.jsx";
import MyParking from "./MyParking.jsx";
import Admin from "./Admin.jsx";
import "../ui/theme.css";
import "./App.css";

// Function that handles sign in and new account registration.
function SignIn({ onLogin }) {
  // Register state variable controls which API endpoint to hit and how to display the UI.
  const [register, setRegister] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [passwordFocus, setPasswordFocus] = useState(false);
  const [password, setPassword] = useState("");

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      onLogin(await api(register ? "/auth/register" : "/auth/login", values));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-shell">
    <section className="surface login-panel">
      <Brand />
      <h1>{register ? "Create account" : "Sign in"}</h1>
      <form className="form" onSubmit={submit}>
        {register && <div className="field-pair">
          <label>First name<input name="first_name" autoComplete="given-name" maxLength={100} required /></label>
          <label>Last name<input name="last_name" autoComplete="family-name" maxLength={100} required /></label>
        </div>}
        <label>Email<input name="email" type="email" autoComplete="username" maxLength={100} required /></label>
        {register && <label>Phone number<input name="phone" type="tel" autoComplete="tel" maxLength={40} required /></label>}
        <label>Password<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"}
          value={password} onFocus={() => setPasswordFocus(true)} onBlur={() => setPasswordFocus(false)}
          onChange={event => { setPassword(event.target.value); setError(""); }}
          onInvalid={() => { if (register) setError(password.length ? "Password needs at least 8 characters." : "Enter a password."); }}
          minLength={register ? 8 : undefined} maxLength={200} required /></label>
        {register && passwordFocus && <aside className="password-tip" role="status">{password.length >= 8 ? "✓" : "○"} 8–200 characters</aside>}
        <Notice error={error} />
        <button className="primary" disabled={busy}>{busy ? (register ? "Creating account…" : "Signing in…") : (register ? "Create account" : "Sign in")}</button>
      </form>
      <button type="button" className="auth-toggle" disabled={busy} onClick={() => { setError(""); setRegister(!register); }}>
        {register ? "Back to sign in" : "Create an account"}
      </button>
    </section>
  </main>;
}

// Decides which UI components to display based on the user.
function Dashboard({ user, onUser, onLogout }) {
  const admin = user.role === "admin";
  const [page, setPage] = useState(admin ? "Admin" : "Parking map");
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [error, setError] = useState("");

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const onSessionExpired = useCallback(() => {
    if (mounted.current) onLogout();
  }, [onLogout]);

  async function logout() {
    setLogoutBusy(true);
    setError("");
    try {
      await api("/auth/logout", {});
      onLogout();
    } catch (failure) {
      if (failure.status === 401) onLogout();
      else setError(failure.message);
    } finally {
      setLogoutBusy(false);
    }
  }

  const pages = admin ? ["Admin", "Parking map"] : ["Parking map", "My parking"];
  return <>
    <header className="site-header">
      <div className="site-header-inner">
        <Brand />
        <nav aria-label="Main navigation">{pages.map(item =>
          <button key={item} type="button" aria-current={page === item ? "page" : undefined} onClick={() => setPage(item)}>{item}</button>
        )}</nav>
        <div className="account"><span>{user.first_name} {user.last_name}</span>
          <button type="button" onClick={logout} disabled={logoutBusy}>{logoutBusy ? "Signing out…" : "Sign out"}</button>
        </div>
      </div>
    </header>
    <main className="workspace">
      <Notice error={error} />
      {page !== "Admin" && <h1>{page}</h1>}
      {page === "Parking map" && <ParkingMap user={user} onExpired={onSessionExpired} openParking={() => setPage("My parking")} />}
      {page === "My parking" && <MyParking user={user} onUser={onUser} onExpired={onSessionExpired} />}
      {page === "Admin" && <Admin onExpired={onSessionExpired} />}
    </main>
  </>;
}

// Primary app 'director'. Checks for valid session and displays relevant components.
export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => {
    let active = true;
    api("/auth/me").then(result => { if (active) setUser(result); }).catch(() => { if (active) setUser(null); });
    return () => { active = false; };
  }, []);
  const logout = useCallback(() => setUser(null), []);
  if (user === undefined) return <main className="login-shell" role="status">Loading ParkSmart…</main>;
  return user ? <Dashboard key={user.user_id} user={user} onUser={setUser} onLogout={logout} /> : <SignIn onLogin={setUser} />;
}