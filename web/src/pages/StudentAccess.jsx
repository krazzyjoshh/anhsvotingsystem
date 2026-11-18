import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { studentApi } from "../student";

function Layout({ title, children }) {
  return <main className="vote-page student-access"><div className="vote-content"><div className="vote-intro"><h1>ANHS Vote</h1><p>Student registration and verified email access</p></div><section className="vote-card"><h2>{title}</h2>{children}</section><div className="vote-actions"><Link className="vote-button secondary" to="/">Home</Link><Link className="vote-button secondary" to="/vote">Enter voting code</Link></div></div></main>;
}
const blank = { lrn: "", first_name: "", last_name: "", given_name: "", grade: "Grade 7", section: "", email: "", password: "" };
export default function StudentAccess() {
  const [form, setForm] = useState(blank), [config, setConfig] = useState(null), [action, setAction] = useState("register");
  const [message, setMessage] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => { studentApi("/config").then(setConfig).catch((e) => setMessage({ error: true, text: e.message })); }, []);
  const field = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  async function submit(event) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setMessage(null);
    try { const result = await studentApi(`/${action}`, action === "register" ? form : { email: form.email, password: form.password }); setMessage({ text: result.message }); setForm((value) => ({ ...value, password: "" })); }
    catch (error) { setMessage({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }
  return <Layout title="Student email access">
    <p>Use the email approved by your school for your LRN. Register and confirm before voting opens. Your voting code will arrive by email.</p>
    {message && <p role="alert" className={`vote-message ${message.error ? "err" : "ok"}`}>{message.text}</p>}
    {!config && <p role="status">Loading registration information…</p>}
    {config?.accessMode === "legacy" && <p>This election uses codes issued by COMELEC. Email registration is available for elections using verified email access.</p>}
    {config?.accessMode === "email" && <>
      <label>Choose an action<select value={action} disabled={busy} onChange={(event) => { setAction(event.target.value); setMessage(null); }}><option value="register">Register a student account</option><option value="resend-confirmation">Resend confirmation email</option><option value="resend-voting-code">Request this election's voting code</option></select></label>
      {!config.emailAccessActive ? <p>Email enrollment has not been activated by COMELEC. Please check the school's announcement.</p> : !config.registrationOpen && action !== "resend-voting-code" ? <p>Registration and verification are closed. Previously verified students with an issued code can request a replacement.</p> : <form onSubmit={submit}><fieldset disabled={busy}>
        {action === "register" && <>
          <label>LRN<input required inputMode="numeric" pattern="[0-9]{12}" maxLength={12} value={form.lrn} onChange={field("lrn")} /></label>
          <label>First name<input required maxLength={100} autoComplete="given-name" value={form.first_name} onChange={field("first_name")} /></label>
          <label>Last name<input required maxLength={100} autoComplete="family-name" value={form.last_name} onChange={field("last_name")} /></label>
          <label>Middle name (optional)<input maxLength={100} value={form.given_name} onChange={field("given_name")} /></label>
          <label>Grade<select value={form.grade} onChange={field("grade")}>{[7, 8, 9, 10, 11, 12].map((grade) => <option key={grade}>Grade {grade}</option>)}</select></label>
          <label>Section<input required maxLength={100} value={form.section} onChange={field("section")} /></label>
        </>}
        <label>School-approved email<input type="email" required maxLength={254} autoComplete="email" value={form.email} onChange={field("email")} /></label>
        <label>Password<input type="password" required minLength={action === "register" ? 12 : 1} maxLength={72} autoComplete={action === "register" ? "new-password" : "current-password"} value={form.password} onChange={field("password")} /></label>
        {action === "register" && <p className="vote-subtitle">At least 12 characters with uppercase, lowercase, a number and a symbol; at most 72 UTF-8 bytes.</p>}
        {action === "resend-voting-code" && <p className="vote-subtitle">Before opening, verified students can request a code for a new election. A replacement invalidates the old code. Password login only requests email; the emailed code is required to vote.</p>}
        <button className="vote-button primary vote-full-button" type="submit">{busy ? "Please wait…" : action === "register" ? "Register" : "Send email"}</button>
      </fieldset></form>}
    </>}
  </Layout>;
}
export function VerifyEmail() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") || "");
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [message, setMessage] = useState(null);
  useEffect(() => { window.history.replaceState(window.history.state, "", window.location.pathname); }, []);
  async function verify() {
    if (busy || done) return; setBusy(true);
    try { const data = await studentApi("/verify-email", { token }); setMessage({ text: data.message }); setDone(true); }
    catch (error) { setMessage({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }
  return <Layout title="Confirm your student email"><p>Confirm your email to receive a voting code. Links expire after 24 hours and work once.</p>
    {message && <p role="alert" className={`vote-message ${message.error ? "err" : "ok"}`}>{message.text}</p>}
    {!token && <p role="alert">Open the complete link from your email or request another confirmation below.</p>}
    <button className="vote-button primary vote-full-button" disabled={busy || done || !token} onClick={verify}>{busy ? "Confirming…" : done ? "Email confirmed" : "Confirm email"}</button>
    <p><Link to="/register">Resend confirmation or request a voting code</Link></p>
  </Layout>;
}
