import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Msg } from "../ui";
import { useSearchParams, useOutletContext } from "react-router-dom";
import { Icon } from "../admin";
import { PageHeading, SummaryCards, PanelHeading, EmptyState, NameAvatar } from "../components/PageUI";
import StudentCsvImport from "../components/StudentCsvImport";
import StudentModal from "../components/StudentModal";
import Pagination from '../components/Pagination';
import EmailSettings from '../components/EmailSettings';
import SchoolEmailImport from '../components/SchoolEmailImport';
import { downloadAdminCsv } from '../admin-download';

const empty = { lrn: "", last_name: "", first_name: "", given_name: "", grade: "Grade 7", section: "", sex: "Male", school_email: "" };

export default function Students() {
  const { stats, refresh } = useOutletContext();
  const [params] = useSearchParams();
  const querySearch = params.get("search") || "";
  const [data, setData] = useState({ students: [], sections: [] });
  const [f, setF] = useState({ search: querySearch, grade: "", section: "", status: "", active: "" });
  const [form, setForm] = useState(empty);
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(false);
  const [activePanel, setActivePanel] = useState(null);
  const [csvBusy, setCsvBusy] = useState(false);
  const [page, setPage] = useState(1);
  const loadId = useRef(0);

  function closePanel() {
    setActivePanel(null);
  }

  useEffect(() => { setPage(1); setF((current) => ({ ...current, search: querySearch })); }, [querySearch]);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    q.set('page', page); q.set('pageSize', 50);
    const next = await api(`/admin/students?${q}`);
    if (id === loadId.current) setData(next);
  }, [f, page]);

  useEffect(() => {
    load().catch((e) => setM({ type: "err", text: e.message }));
    return () => { loadId.current++; };
  }, [load]);

  async function run(fn, ok) {
    if (busy) return false;
    setBusy(true);
    try {
      const r = await fn();
      setM({ type: "ok", text: typeof ok === "function" ? ok(r) : ok });
      await Promise.all([load(), refresh()]);
      return true;
    } catch (e) {
      setM({ type: "err", text: e.message });
      return false;
    } finally { setBusy(false); }
  }

  const grades = [...new Set(data.sections.map((s) => s.grade))];
  const sections = [...new Set(data.sections.filter((s) => !f.grade || s.grade === f.grade).map((s) => s.section))];
  const setFilter = (k) => (e) => { setPage(1); setF({ ...f, [k]: e.target.value, ...(k === 'grade' ? { section: '' } : {}) }); };
  const setField = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function add(e) {
    e.preventDefault();
    if (await run(() => api("/admin/students", { method: "POST", body: form }), "Student added.")) {
      setForm(empty);
      closePanel();
    }
  }

  return <div className="admin-content students-page">
    <PageHeading title="Students" subtitle="Manage registered voters at Agusan National High School." icon="people">
      <button type="button" disabled={busy} aria-haspopup="dialog" aria-expanded={activePanel === "add"} aria-controls="student-add-panel" onClick={() => { setM(null); setActivePanel("add"); }}><Icon name="people" size={16} />Add student</button>
      <button type="button" className="ghost" disabled={busy} aria-haspopup="dialog" aria-expanded={activePanel === "csv"} aria-controls="student-csv-panel" onClick={() => { setM(null); setActivePanel("csv"); }}><Icon name="download" size={16} />CSV upload</button>
      <button type="button" className="ghost" disabled={busy} onClick={()=>{setM(null);setActivePanel('email-settings');}}>Email settings</button>
      <button type="button" className="ghost" disabled={busy} onClick={()=>run(()=>downloadAdminCsv('voters/export?kind=report','voter-report.csv'),'Voter report downloaded.')}><Icon name="download" size={16} />Export report</button>
    </PageHeading>
    {!activePanel && <Msg m={m} />}
    {stats?.published && <div className="page-info-banner"><Icon name="people" size={20} /><span>You can add students to the directory. Voting tokens for new students can be generated when preparing the next election.</span></div>}
    <SummaryCards items={[
      {label:"Registered students", value:stats?.students, detail:"All student records", icon:"people"},
      {label:"Active students", value:stats?.activeStudents, detail:"Eligible voters", icon:"check"},
      {label:"Students voted", value:stats?.voted, detail:"Completed votes", icon:"ballot"},
    ]} />
    <StudentModal id="student-add-panel" label="Add student" open={activePanel === "add"} busy={busy} onClose={closePanel}>
      <form className="card" onSubmit={add}>
        <PanelHeading title="Add student" description="Enter the new voter’s information." icon="people" />
        {activePanel === "add" && <Msg m={m} />}
        <fieldset disabled={busy} className="page-form-grid" style={{ border: 0, padding: 0, margin: 0 }}>
          <label>LRN<input placeholder="LRN" required maxLength={64} pattern='[A-Za-z0-9-]+' value={form.lrn} onChange={setField("lrn")} /></label>
          <label>Last name<input placeholder="Last name" required maxLength={100} value={form.last_name} onChange={setField("last_name")} /></label>
          <label>First name<input placeholder="First name" required maxLength={100} value={form.first_name} onChange={setField("first_name")} /></label>
          <label>School email<input type="email" placeholder="School email" required maxLength={254} value={form.school_email} onChange={setField("school_email")} /></label>
          <label>Given / Middle name<input placeholder="Given/Middle name" maxLength={100} value={form.given_name} onChange={setField("given_name")} /></label>
          <label>Grade<input placeholder="Grade (e.g. Grade 7)" required maxLength={32} value={form.grade} onChange={setField("grade")} /></label>
          <label>Section<input placeholder="Section" required maxLength={100} value={form.section} onChange={setField("section")} /></label>
          <label>Sex<select aria-label="Student sex" value={form.sex} onChange={setField("sex")}><option>Male</option><option>Female</option></select></label>
        </fieldset><div className="page-form-actions"><button type="submit" disabled={busy}><Icon name="people" size={16} />{busy ? "Saving..." : "Add"}</button><button type="button" className="ghost" disabled={busy} onClick={closePanel}>Close</button></div>
      </form>
    </StudentModal>
    <StudentModal id="student-csv-panel" label="CSV upload" open={activePanel === "csv"} busy={csvBusy} onClose={closePanel} wide>
      <StudentCsvImport disabled={stats?.published} onImported={() => Promise.all([load(), refresh()])} onMessage={setM} onClose={closePanel} onBusyChange={setCsvBusy} message={activePanel === "csv" ? m : null} />
      {stats?.protocol==='receipt-v2' && <div className="page-form-actions"><button className="ghost" disabled={csvBusy} onClick={()=>setActivePanel('school-emails')}>Complete missing emails</button></div>}
    </StudentModal>
    <StudentModal id="student-school-emails" label="Complete missing emails" open={activePanel==='school-emails'} busy={csvBusy} onClose={closePanel} wide>
      {activePanel==='school-emails' && <SchoolEmailImport missingEmails={data.missingEmails} onImported={()=>Promise.all([load(),refresh()])} onBusyChange={setCsvBusy} />}
    </StudentModal>
    <StudentModal id="student-email-settings" label="Email settings" open={activePanel==='email-settings'} busy={busy} onClose={closePanel}>
      <Msg m={m} />{activePanel==='email-settings' && <EmailSettings onMessage={setM} onBusyChange={setBusy} />}
    </StudentModal>
    <section className="card page-table-panel">
      <PanelHeading title="Student directory" description="Search and filter voters." icon="ledger"><span className="admin-pill">{data.students.length} shown</span></PanelHeading>
      <div className="page-filters">
        <div className="page-search-field"><Icon name="search" size={18} /><input aria-label="Student search" placeholder="Search by name or LRN" value={f.search} onChange={setFilter("search")} /></div>
        <select aria-label="Filter grade" value={f.grade} onChange={setFilter('grade')}><option value="">All grades</option>{grades.map((g) => <option key={g}>{g}</option>)}</select>
        <select aria-label="Filter section" value={f.section} onChange={setFilter("section")}><option value="">All sections</option>{sections.map((s) => <option key={s}>{s}</option>)}</select>
        <select aria-label="Filter voting status" value={f.status} onChange={setFilter("status")}><option value="">All voting statuses</option><option value="voted">Voted</option><option value="not">Not yet</option></select>
        <select aria-label="Filter student status" value={f.active} onChange={setFilter("active")}><option value="">All student statuses</option><option value="1">Active</option><option value="0">Inactive</option></select>
      </div>
      <div className="page-table-scroll"><table><thead><tr><th>LRN</th><th>Name</th><th>Grade</th><th>Section</th><th>Sex</th><th>Email</th><th>Student status</th><th>Voted</th><th>Action</th></tr></thead><tbody>
        {data.students.map((s) => <tr key={s.id}><td className="page-lrn">{s.lrn}</td><td><div className="page-person-cell"><NameAvatar name={`${s.first_name} ${s.last_name}`} /><strong>{s.last_name}, {s.first_name} {s.given_name ?? ""}</strong></div></td><td>{s.grade}</td><td>{s.section}</td><td>{s.sex}</td>
          <td>{s.school_email || 'Not supplied'}<p className="page-helper">{s.email_verified_at?'Email confirmed':'Not confirmed'}</p></td><td><span className={`badge ${s.active && !s.registration_blocked ? "unused" : "used"}`}>{s.registration_blocked ? 'Blocked' : s.active ? "Active" : "Inactive"}</span></td><td><span className={`badge ${s.has_voted ? "used" : "unused"}`}>{s.has_voted ? "Yes" : "No"}</span></td>
          <td><button className="ghost small" disabled={busy} onClick={() => run(() => api(`/admin/students/${s.id}/active`, { method: "PATCH", body: { active: s.registration_blocked ? true : !s.active } }), s.active && !s.registration_blocked ? "Student marked inactive; voting is blocked." : "Student access approved. Generate a token in Tokens if needed.")}>{s.registration_blocked ? "Unblock" : s.active ? "Set inactive" : "Set active"}</button></td></tr>)}
      </tbody></table></div>
      {!data.students.length && <EmptyState title="No students to display" description="Add a student or adjust the filters." icon="people" />}
      <Pagination data={data} page={page} onChange={setPage} busy={busy} />
    </section>
  </div>;
}
