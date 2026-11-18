const crypto = require("crypto");
const express = require("express");
const { parseStudentsCsv, inspectStudentsCsv } = require("../student-csv");
const db = require("../db");
const settings = require("../settings");
const models = require("../models");
const { normalizeName, studentName, gradeNumber, representativeGrade, alreadyCandidate } = require("../candidate-eligibility");
const credentials = require("../voting-credentials");
const { email, studentError } = require("../registration-validation");

const router = express.Router();

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function clean(value) {
  return String(value ?? "").trim();
}

function published() {
  const status = settings.get("status", "pending");
  return settings.get("publishing") === "1" || Boolean(settings.get("election_address")) || ["published", "open", "closed"].includes(status);
}

function assertUnlocked(res) {
  if (!published()) return true;
  fail(res, 409, "This is locked because the election has been published.");
  return false;
}

function sections() {
  return db
    .prepare(
      `SELECT grade, section, COUNT(*) AS count
       FROM students
       GROUP BY grade, section
       ORDER BY grade, section`
    )
    .all();
}

function activeValue(value, fallback = null) {
  if (value === true || value === 1 || value === "1" || value === "active") return 1;
  if (value === false || value === 0 || value === "0" || value === "inactive") return 0;
  return fallback;
}

function election() {
  const positions = db.prepare("SELECT * FROM positions ORDER BY sort_order, id").all();
  return positions.map((position) => ({
    ...position,
    candidates: models.positionCandidates(position.id),
  }));
}

function uniqueCode() {
  for (let i = 0; i < 20; i += 1) {
    const code = crypto.randomBytes(4).toString("hex").toUpperCase();
    const exists = db.prepare("SELECT 1 FROM voting_tokens WHERE code = ?").get(code);
    if (!exists) return code;
  }
  throw new Error("Unable to generate a unique token.");
}

router.get("/stats", (_req, res) => {
  const students = db.prepare("SELECT COUNT(*) AS n FROM students").get().n;
  const activeStudents = db.prepare("SELECT COUNT(*) AS n FROM students WHERE active = 1").get().n;
  const voted = db.prepare("SELECT COUNT(*) AS n FROM students WHERE has_voted = 1 AND active = 1").get().n;
  const positions = db.prepare("SELECT COUNT(*) AS n FROM positions").get().n;
  const candidates = db.prepare("SELECT COUNT(*) AS n FROM candidates").get().n;
  const issued = credentials.enabled() ? credentials.all() : null;
  const tokens = issued ? issued.length : db.prepare("SELECT COUNT(*) AS n FROM voting_tokens").get().n;
  const usedTokens = issued ? issued.filter((r) => r.used_at !== null).length : db.prepare("SELECT COUNT(*) AS n FROM voting_tokens WHERE used = 1").get().n;

  res.json({
    students,
    activeStudents,
    voted,
    turnout: activeStudents ? Math.round((voted / activeStudents) * 100) : 0,
    positions,
    candidates,
    tokens,
    usedTokens,
    status: settings.get("status", "pending"),
    published: published(),
    accessMode: credentials.enabled() ? "email" : "legacy",
    emailAccessActive: credentials.active(),
  });
});

router.get("/students", (req, res) => {
  const where = [];
  const params = {};

  if (req.query.search) {
    params.search = `%${clean(req.query.search)}%`;
    where.push("(lrn LIKE @search OR last_name LIKE @search OR first_name LIKE @search OR given_name LIKE @search)");
  }
  if (req.query.grade) {
    params.grade = clean(req.query.grade);
    where.push("grade = @grade");
  }
  if (req.query.section) {
    params.section = clean(req.query.section);
    where.push("section = @section");
  }
  if (req.query.status === "voted") where.push("has_voted = 1");
  if (req.query.status === "not") where.push("has_voted = 0");
  if (req.query.active === "1") where.push("active = 1");
  if (req.query.active === "0") where.push("active = 0");

  const sql = `
    SELECT *
    FROM students
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY grade, section, last_name COLLATE NOCASE, first_name COLLATE NOCASE
    LIMIT 500
  `;

  res.json({ students: db.prepare(sql).all(params), sections: sections() });
});

router.post("/students", (req, res) => {
  const student = {
    lrn: clean(req.body.lrn),
    last_name: clean(req.body.last_name),
    first_name: clean(req.body.first_name),
    given_name: clean(req.body.given_name),
    grade: clean(req.body.grade),
    section: clean(req.body.section),
    sex: clean(req.body.sex) || "Male",
    approved_email: email(req.body.approved_email) || null,
  };

  if (!student.lrn || !student.last_name || !student.first_name || !student.grade || !student.section) {
    return fail(res, 400, "Please complete the LRN, name, grade, and section.");
  }
  const validationError = studentError(student, credentials.enabled());
  if (validationError) return fail(res, 400, validationError);

  try {
    const info = db
      .prepare(
        `INSERT INTO students (lrn, last_name, first_name, given_name, grade, section, sex, approved_email)
         VALUES (@lrn, @last_name, @first_name, @given_name, @grade, @section, @sex, @approved_email)`
      )
      .run(student);
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT_UNIQUE" || err.errcode === 2067) return fail(res, 409, student.approved_email ? "A student with this LRN or approved email already exists." : "A student with this LRN already exists.");
    throw err;
  }
});

router.post("/students/preview", (req, res) => {
  if (!assertUnlocked(res)) return;
  try {
    const { students, ...preview } = inspectStudentsCsv(String(req.body.csv ?? ""), req.body.options, credentials.enabled());
    res.json(preview);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, details: err.details });
    throw err;
  }
});

router.post("/students/upload", (req, res) => {
  if (!assertUnlocked(res)) return;

  let parsed;
  try {
    parsed = parseStudentsCsv(String(req.body.csv ?? ""), req.body.options, credentials.enabled());
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, details: err.details });
    throw err;
  }

  const insert = db.prepare(
        `INSERT INTO students (lrn, last_name, first_name, given_name, grade, section, sex, approved_email)
         VALUES (@lrn, @last_name, @first_name, @given_name, @grade, @section, @sex, @approved_email)
     ON CONFLICT(lrn) DO UPDATE SET
       last_name = excluded.last_name,
       first_name = excluded.first_name,
       given_name = excluded.given_name,
       grade = excluded.grade,
       section = excluded.section,
        sex = excluded.sex,
        approved_email = COALESCE(excluded.approved_email, students.approved_email)`
  );

  const save = db.transaction((items) => {
    let inserted = 0, updated = 0;
    const exists = db.prepare("SELECT 1 FROM students WHERE lrn = ?");
    for (const student of items) {
      const error = studentError(student, credentials.enabled());
      if (error) throw Object.assign(new Error(error), { status: 400 });
      const account = db.prepare("SELECT a.email FROM student_accounts a JOIN students s ON s.id = a.student_id WHERE s.lrn = ?").get(student.lrn);
      if (account && student.approved_email && account.email !== student.approved_email) throw Object.assign(new Error("A registered student's approved email cannot be changed by CSV. Contact COMELEC for account recovery."), { status: 409 });
      if (exists.get(student.lrn)) updated++;
      else inserted++;
      insert.run(student);
    }
    return { count: inserted + updated, inserted, updated };
  });

  try { res.json({ ...save(parsed.students), skipped: parsed.skipped, details: parsed.details }); }
  catch (error) {
    if (error.errcode === 2067) return fail(res, 409, "The CSV contains an approved email assigned to another student. No rows were saved.");
    throw error;
  }
});

router.patch("/students/:id/active", (req, res) => {
  if (settings.get("publishing") === "1") return fail(res, 409, "Student eligibility is locked until publishing is complete.");
  const active = activeValue(req.body?.active);
  if (active === null) return fail(res, 400, "Select a valid active status.");
  const info = db.prepare("UPDATE students SET active = ? WHERE id = ?").run(active, Number(req.params.id));
  if (!info.changes) return fail(res, 404, "Student not found.");
  res.json({ active: Boolean(active) });
});

router.get("/election", (_req, res) => {
  res.json({ positions: election(), published: published(), status: settings.get("status", "pending") });
});

router.get("/election/settings", (_req, res) => {
  res.json({
    title: settings.get("title", "SSLG Election"),
    schoolYear: settings.get("school_year", ""),
    periodStart: settings.get("period_start", ""),
    periodEnd: settings.get("period_end", ""),
    announcement: settings.get("announcement", ""),
    published: published(),
  });
});

router.put("/election/settings", (req, res) => {
  if (published()) return fail(res, 409, "Election information cannot be changed once publishing has started. Start a new election to edit it.");

  const title = clean(req.body?.title);
  const schoolYear = clean(req.body?.schoolYear);
  const periodStart = clean(req.body?.periodStart);
  const periodEnd = clean(req.body?.periodEnd);
  const announcement = clean(req.body?.announcement);

  if (!title || title.length > 64) return fail(res, 400, "An election title is required and must not exceed 64 characters.");
  if (schoolYear.length > 32) return fail(res, 400, "The school year must not exceed 32 characters.");
  if (announcement.length > 500) return fail(res, 400, "The announcement must not exceed 500 characters.");
  if ((periodStart && !Number.isFinite(Date.parse(periodStart))) || (periodEnd && !Number.isFinite(Date.parse(periodEnd)))) {
    return fail(res, 400, "Invalid date or time in the election period.");
  }
  if (periodStart && periodEnd && Date.parse(periodStart) > Date.parse(periodEnd)) {
    return fail(res, 400, "The election period must start before it ends.");
  }
  settings.set("title", title);
  settings.set("school_year", schoolYear);
  settings.set("period_start", periodStart);
  settings.set("period_end", periodEnd);
  settings.set("announcement", announcement);
  res.json({ ok: true });
});

router.post("/positions", (req, res) => {
  if (!assertUnlocked(res)) return;

  const name = clean(req.body.name);
  if (!name || name.length > 32) return fail(res, 400, "A position name is required and must not exceed 32 characters.");

  const next = db.prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM positions").get().n;
  const info = db.prepare("INSERT INTO positions (name, sort_order) VALUES (?, ?)").run(name, next);
  res.status(201).json({ id: info.lastInsertRowid });
});

router.get("/candidate-students", (req, res) => {
  const position = db.prepare("SELECT name FROM positions WHERE id = ?").get(Number(req.query.position_id));
  if (!position) return fail(res, 400, "Select a valid position.");
  const requiredGrade = representativeGrade(position.name);
  const candidates = db.prepare("SELECT student_id, full_name FROM candidates").all();
  // Filter before returning the list so higher grades are not lost to the directory's search limit.
  const students = db.prepare("SELECT * FROM students ORDER BY grade, section, last_name COLLATE NOCASE, first_name COLLATE NOCASE").all()
    .filter((student) => (requiredGrade === null || gradeNumber(student.grade) === requiredGrade)
      && !alreadyCandidate(student, candidates));
  res.json({ students, requiredGrade });
});

router.post("/candidates", (req, res) => {
  if (!assertUnlocked(res)) return;

  const body = req.body ?? {};
  const candidate = {
    full_name: clean(body.full_name),
    position_id: Number(body.position_id),
    partylist: clean(body.partylist),
    grade: clean(body.grade),
    section: clean(body.section),
    photo_url: clean(body.photo_url),
    student_id: null,
  };

  const info = db.transaction(() => {
    const reject = (status, message) => { throw Object.assign(new Error(message), { status }); };
    const position = db.prepare("SELECT name FROM positions WHERE id = ?").get(candidate.position_id);
    if (!position) reject(400, "Select a valid position.");

    let student;
    if (body.student_id !== undefined && body.student_id !== null && body.student_id !== "") {
      const id = Number(body.student_id);
      if (!Number.isSafeInteger(id) || id <= 0) reject(400, "Select a valid student.");
      student = db.prepare("SELECT * FROM students WHERE id = ?").get(id);
      if (!student) reject(400, "Select a valid student.");
    } else {
      // Also recognize manual entries and clients from before student IDs were saved.
      const matches = db.prepare("SELECT * FROM students").all()
        .filter((entry) => normalizeName(studentName(entry)) === normalizeName(candidate.full_name));
      if (matches.length === 1) student = matches[0];
    }
    if (student) {
      candidate.student_id = student.id;
      candidate.full_name = studentName(student);
      candidate.grade = student.grade;
      candidate.section = student.section;
    }
    if (!candidate.full_name || candidate.full_name.length > 40) {
      reject(400, "A candidate name is required and must not exceed 40 characters.");
    }
    const requiredGrade = representativeGrade(position.name);
    if (requiredGrade !== null && gradeNumber(candidate.grade) !== requiredGrade) {
      reject(400, `Only Grade ${requiredGrade} students can run for this position.`);
    }
    const candidates = db.prepare("SELECT student_id, full_name FROM candidates").all();
    const duplicate = student ? alreadyCandidate(student, candidates)
      : candidates.some((entry) => normalizeName(entry.full_name) === normalizeName(candidate.full_name));
    if (duplicate) reject(409, "This student is already a candidate. A student can run for only one position.");

    return db.prepare(
      `INSERT INTO candidates (full_name, position_id, partylist, grade, section, photo_url, student_id)
       VALUES (@full_name, @position_id, @partylist, @grade, @section, @photo_url, @student_id)`
    ).run(candidate);
  })();
  res.status(201).json({ id: info.lastInsertRowid });
});

router.get("/tokens", (req, res) => {
  if (credentials.enabled()) {
    const params = { election: credentials.currentId() };
    const where = ["t.election_id = @election"];
    for (const field of ["grade", "section"]) if (req.query[field]) { where.push(`s.${field} = @${field}`); params[field] = clean(req.query[field]); }
    if (req.query.status === "used") where.push("t.used_at IS NOT NULL");
    if (req.query.status === "unused") where.push("t.used_at IS NULL");
    if (["0", "1"].includes(req.query.active)) { where.push("s.active = @active"); params.active = Number(req.query.active); }
    const tokens = db.prepare(`SELECT t.id, t.student_id, t.used_at, (t.used_at IS NOT NULL) AS used,
      t.delivery_status, NULL AS code, s.grade, s.section, s.first_name, s.last_name, s.given_name, s.active AS student_active
      FROM voting_credentials t JOIN students s ON s.id = t.student_id WHERE ${where.join(" AND ")}
      ORDER BY s.grade, s.section, s.last_name COLLATE NOCASE LIMIT 1000`).all(params);
    return res.json({ tokens, unused: credentials.all().filter((r) => r.used_at === null).length, sections: sections(), accessMode: "email" });
  }
  const where = [];
  const params = {};

  if (req.query.grade) {
    params.grade = clean(req.query.grade);
    where.push("COALESCE(s.grade, t.grade) = @grade");
  }
  if (req.query.section) {
    params.section = clean(req.query.section);
    where.push("s.section = @section");
  }
  if (req.query.status === "unused") where.push("t.used = 0");
  if (req.query.status === "used") where.push("t.used = 1");
  if (req.query.active === "1") where.push("(t.student_id IS NULL OR s.active = 1)");
  if (req.query.active === "0") where.push("s.active = 0");

  const sql = `
    SELECT
      t.id, t.code, t.grade, t.used, t.used_at, t.student_id,
      s.last_name, s.first_name, s.given_name, s.section, s.active AS student_active,
      COALESCE(s.grade, t.grade) AS grade
    FROM voting_tokens t
    LEFT JOIN students s ON s.id = t.student_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY COALESCE(s.grade, t.grade), s.section, s.last_name COLLATE NOCASE, s.first_name COLLATE NOCASE, t.id
    LIMIT 1000
  `;

  const tokens = db.prepare(sql).all(params);
  const unused = db
    .prepare(
      `SELECT COUNT(*) AS n FROM voting_tokens t
       JOIN students s ON s.id = t.student_id AND s.active = 1
       WHERE t.used = 0`
    )
    .get().n;
  res.json({ tokens, unused, sections: sections() });
});

router.post("/tokens/generate", (req, res) => {
  if (credentials.enabled()) return fail(res, 409, "Students receive voting codes only after confirming their approved email address.");
  if (!assertUnlocked(res)) return;

  let students;
  if (req.body.mode === "name") {
    const studentId = Number(req.body.student_id);
    students = db.prepare("SELECT * FROM students WHERE id = ? AND active = 1").all(studentId);
  } else {
    const grade = clean(req.body.grade);
    const section = clean(req.body.section);
    if (!grade) return fail(res, 400, "Select a grade.");
    students = db
      .prepare(
        `SELECT *
         FROM students
         WHERE active = 1 AND grade = ? AND (? = '' OR section = ?)
         ORDER BY section, last_name COLLATE NOCASE, first_name COLLATE NOCASE`
      )
      .all(grade, section, section);
  }

  if (!students.length) return fail(res, 404, "No students found.");

  const hasToken = db.prepare("SELECT 1 FROM voting_tokens WHERE student_id = ?");
  const insert = db.prepare("INSERT INTO voting_tokens (code, student_id, grade) VALUES (?, ?, ?)");
  const save = db.transaction((items) => {
    let created = 0, skipped = 0;
    for (const student of items) {
      if (hasToken.get(student.id)) { skipped += 1; continue; }
      insert.run(uniqueCode(), student.id, student.grade);
      created += 1;
    }
    return { created, skipped };
  });

  const result = save(students);
  if (!result.created) return fail(res, 409, req.body.mode === "name"
    ? "This student already has a voting token. Duplicate tokens are not allowed."
    : "All selected students already have voting tokens. Duplicate tokens are not allowed.");
  res.status(201).json(result);
});

router.get("/election/email-access", (_req, res) => {
  res.json({ accessMode: credentials.enabled() ? "email" : "legacy", enabled: credentials.active(),
    events: db.prepare("SELECT election_id, admin_id, enabled, reason, source, created_at FROM access_events ORDER BY id DESC LIMIT 50").all() });
});
router.post("/election/email-access", async (req, res) => {
  const { enabled, reason } = req.body || {};
  if (typeof enabled !== "boolean" || typeof reason !== "string" || !reason.trim() || reason.length > 500) return fail(res, 400, "Choose an access state and provide a reason (at most 500 characters).");
  const id = credentials.currentId();
  if (published()) {
    if (!credentials.enabled()) return fail(res, 409, "Start a new election before changing the voting method.");
    if ((await require("../election").snapshot({ fresh: true })).status !== 0) return fail(res, 409, "Access can change only before voting opens. The current election is open or closed.");
  }
  db.transaction(() => {
    if (credentials.currentId() !== id || settings.get("opening") === "1" || settings.get("publishing") === "1" || ["open", "closed"].includes(settings.get("status")) ||
        db.prepare("SELECT 1 FROM students WHERE has_voted = 1 LIMIT 1").get() ||
        db.prepare("SELECT 1 FROM vote_submissions WHERE election_id = ? LIMIT 1").get(id)) {
      throw Object.assign(new Error("Access can change only at an election boundary with no submissions or operation in progress."), { status: 409 });
    }
    if (enabled && !db.prepare("SELECT 1 FROM students WHERE active=1 AND approved_email IS NOT NULL LIMIT 1").get()) {
      throw Object.assign(new Error("Import approved LRN/email pairings before activating email access."), { status: 409 });
    }
    if (enabled) settings.set("voting_access", "email");
    settings.set("email_access_active", enabled ? "1" : "0");
    db.prepare("DELETE FROM voter_sessions").run();
    db.prepare("DELETE FROM credential_sessions").run();
    db.prepare("INSERT INTO access_events(election_id, admin_id, enabled, reason, source, created_at) VALUES (?, ?, ?, ?, 'admin', ?)")
      .run(id, req.adminId, enabled ? 1 : 0, reason.trim(), Date.now());
  })();
  res.json({ accessMode: credentials.enabled() ? "email" : "legacy", enabled: credentials.active() });
});

module.exports = router;
