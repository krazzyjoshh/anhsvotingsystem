const crypto = require("crypto");
const express = require("express");
const { parseStudentsCsv, inspectStudentsCsv } = require("../student-csv");
const db = require("../db");
const settings = require("../settings");
const models = require("../models");
const registration = require('../registration-security');
const { fields: studentFields, normalizeGrade, studentError } = require('../student-validation');
const { pagination, metadata } = require('../pagination');
const { normalizeName, studentName, gradeNumber, representativeGrade, alreadyCandidate } = require("../candidate-eligibility");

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
       ORDER BY CAST(REPLACE(lower(grade), 'grade ', '') AS INTEGER), grade, section`
    )
    .all();
}

function activeValue(value, fallback = null) {
  if (value === true || value === 1 || value === "1" || value === "active") return 1;
  if (value === false || value === 0 || value === "0" || value === "inactive") return 0;
  return fallback;
}

function assertUniqueEmail(student) {
  if (student.school_email && db.prepare('SELECT 1 FROM students WHERE lower(trim(school_email)) = ? AND lrn != ?')
    .get(student.school_email, student.lrn)) throw registration.fail(409, 'A student with this school email already exists.');
}
function emailConflict(student) {
  if (!registration.validEmail(student.school_email || '')) return 'A valid student email is required.';
  return student.school_email && db.prepare('SELECT 1 FROM students WHERE lower(trim(school_email))=? AND lrn!=?').get(student.school_email,student.lrn)
    ? 'A different Student ID already uses this email.' : '';
}

function invalidateEmail(id) {
  db.prepare("UPDATE vote_email_verifications SET consumed=1,status='expired' WHERE student_id=?").run(id);
  db.prepare('UPDATE students SET email_verified_at=NULL WHERE id=?').run(id);
  db.prepare('DELETE FROM voter_sessions WHERE token_id IN (SELECT id FROM voting_tokens WHERE student_id=?)').run(id);
}
function mutableStudent(id) {
  if (db.prepare("SELECT 1 FROM voting_tokens WHERE student_id=? AND state='VOTING'").get(id))
    throw registration.fail(409,'Wait for the pending blockchain transaction to finish.');
}
router.patch('/students/:id/email', registration.csrf, (req,res) => {
  const id = Number(req.params.id), email = registration.email(req.body?.email);
  if (!registration.validEmail(email)) throw registration.fail(400,'Enter a valid email address.');
  const student = db.prepare('SELECT * FROM students WHERE id=?').get(id);
  if (!student) throw registration.fail(404,'Student not found.');
  db.transaction(() => {
    mutableStudent(id);
    assertUniqueEmail({ lrn:student.lrn,school_email:email });
    if (student.school_email !== email) invalidateEmail(id);
    db.prepare('UPDATE students SET school_email=? WHERE id=?').run(email,id);
  })();
  res.json({ ok:true, warning:email.endsWith('@gmail.com') ? '' : 'This email is not @gmail.com. Verify it with the student.' });
});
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
  const tokens = db.prepare("SELECT COUNT(*) AS n FROM voting_tokens WHERE state != 'REVOKED'").get().n;
  const usedTokens = db.prepare("SELECT COUNT(*) AS n FROM voting_tokens WHERE used = 1").get().n;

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
    protocol: settings.get('voting_protocol', 'legacy'),
  });
});

router.get("/students", (req, res) => {
  const where = [];
  const params = {};

  if (req.query.search) {
    const words = clean(req.query.search).replace(/,/g, ' ').split(/\s+/).filter(Boolean).slice(0, 20);
    words.forEach((word, index) => {
      const key = `search${index}`;
      params[key] = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
      where.push(`(lrn LIKE @${key} ESCAPE '\\' OR last_name LIKE @${key} ESCAPE '\\' OR first_name LIKE @${key} ESCAPE '\\' OR given_name LIKE @${key} ESCAPE '\\')`);
    });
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

  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM students ${filter}`).get(params).n;
  const { page, pageSize, offset } = pagination(req.query, 500);
  const sql = `
    SELECT *
    FROM students
    ${filter}
    ORDER BY CAST(REPLACE(lower(grade), 'grade ', '') AS INTEGER), grade, section, last_name COLLATE NOCASE, first_name COLLATE NOCASE, id
    LIMIT @pageSize OFFSET @offset
  `;

  res.json({ students: db.prepare(sql).all({ ...params, pageSize, offset }), sections: sections(), missingEmails:db.prepare("SELECT COUNT(*) AS n FROM students WHERE trim(school_email)=''").get().n, ...metadata(page, pageSize, total) });
});

router.post("/students", (req, res) => {
  const body = req.body ?? {};
  for (const field of Object.keys(studentFields)) {
    if (body[field] != null && typeof body[field] !== 'string') return fail(res, 400, `${field} must be text.`);
  }
  const student = {
    lrn: clean(body.lrn),
    last_name: clean(body.last_name),
    first_name: clean(body.first_name),
    given_name: clean(body.given_name),
    grade: normalizeGrade(body.grade),
    section: clean(body.section),
    sex: clean(body.sex) || "Male",
    school_email: registration.email(body.school_email),
  };

  const error = studentError(student, { voterRoll: registration.modern() });
  if (error) return fail(res, 400, error);
  if (!registration.validEmail(student.school_email)) return fail(res,400,'A valid student email is required.');

  try {
    const info = db.transaction(() => {
      assertUniqueEmail(student);
      return db
      .prepare(
        `INSERT INTO students (lrn, last_name, first_name, given_name, grade, section, sex, school_email)
         VALUES (@lrn, @last_name, @first_name, @given_name, @grade, @section, @sex, @school_email)`
      )
      .run(student);
    })();
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT_UNIQUE" || err.errcode === 2067) return fail(res, 409, "A student with this LRN already exists.");
    throw err;
  }
});

router.post("/students/preview", (req, res) => {
  if (!assertUnlocked(res)) return;
  try {
    const { students, ...preview } = inspectStudentsCsv(String(req.body?.csv ?? ""), { ...req.body?.options, voterRoll: registration.modern() }, emailConflict);
    for (const student of students) if (db.prepare('SELECT 1 FROM students WHERE lrn=?').get(student.lrn)) preview.warnings.push(`Existing Student ID ${student.lrn} will be updated.`);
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
    parsed = parseStudentsCsv(String(req.body?.csv ?? ""), { ...req.body?.options, voterRoll: registration.modern() }, emailConflict);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, details: err.details });
    throw err;
  }

  const insert = db.prepare(
    `INSERT INTO students (lrn, last_name, first_name, given_name, grade, section, sex, school_email)
     VALUES (@lrn, @last_name, @first_name, @given_name, @grade, @section, @sex, @school_email)
     ON CONFLICT(lrn) DO UPDATE SET
       last_name = excluded.last_name,
       first_name = excluded.first_name,
       given_name = excluded.given_name,
       grade = excluded.grade,
       section = excluded.section,
       sex = CASE WHEN excluded.sex = '' THEN students.sex ELSE excluded.sex END,
       school_email = CASE WHEN excluded.school_email = '' THEN students.school_email ELSE excluded.school_email END`
  );

  const save = db.transaction((items) => {
    let inserted = 0, updated = 0;
    const exists = db.prepare("SELECT 1 FROM students WHERE lrn = ?");
    for (const student of items) {
      assertUniqueEmail(student);
      const old = db.prepare('SELECT * FROM students WHERE lrn = ?').get(student.lrn);
      if (old && old.school_email !== student.school_email) { mutableStudent(old.id); invalidateEmail(old.id); }
      if (exists.get(student.lrn)) updated++;
      else inserted++;
      insert.run({ ...student, school_email: student.school_email || '' });
    }
    return { count: inserted + updated, inserted, updated };
  });

  const imported = save(parsed.students);
  registration.audit(req.adminId, 'VOTER_ROLL_IMPORTED');
  res.json({ ...imported, skipped: parsed.skipped, details: parsed.details });
});

router.patch("/students/:id/active", (req, res) => {
  if (db.prepare("SELECT 1 FROM voting_tokens WHERE student_id=? AND state='VOTING'").get(Number(req.params.id)))
    return fail(res,409,'Wait for this student\'s pending blockchain transaction to be reconciled before changing eligibility.');
  if (settings.get("publishing") === "1") return fail(res, 409, "Student eligibility is locked until publishing is complete.");
  const active = activeValue(req.body?.active);
  if (active === null) return fail(res, 400, "Select a valid active status.");
  const id = Number(req.params.id);
  const changed = db.transaction(() => {
    const info = db.prepare('UPDATE students SET active=?, registration_blocked=0 WHERE id=?').run(active,id);
    if (info.changes && !active) invalidateEmail(id);
    return info.changes;
  })();
  if (!changed) return fail(res, 404, "Student not found.");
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

  const name = clean(req.body?.name);
  if (!name || name.length > 32) return fail(res, 400, "A position name is required and must not exceed 32 characters.");
  if (Buffer.byteLength(name, 'utf8') > 32) return fail(res, 400, 'A position name must not exceed 32 UTF-8 bytes.');
  if (db.prepare('SELECT COUNT(*) AS n FROM positions').get().n >= 20) return fail(res, 400, 'An election supports at most 20 positions.');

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
    if (db.prepare('SELECT COUNT(*) AS n FROM candidates WHERE position_id = ?').get(candidate.position_id).n >= 10)
      reject(400, 'A position can have at most 10 candidates.');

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
    if (Buffer.byteLength(candidate.full_name, 'utf8') > 40) reject(400, 'A candidate name must not exceed 40 UTF-8 bytes.');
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
  if (req.query.status === "unused") where.push("t.used = 0 AND t.state = 'ACTIVE'");
  if (req.query.status === "used") where.push("t.used = 1");
  if (req.query.active === "1") where.push("(t.student_id IS NULL OR s.active = 1)");
  if (req.query.active === "0") where.push("s.active = 0");

  const exporting = req.query.export === '1';
  if (exporting) where.push("t.source != 'self' AND t.used = 0 AND t.state = 'ACTIVE'");
  const filter = `WHERE t.state != 'REVOKED' ${where.length ? `AND ${where.join(' AND ')}` : ''}`;
  const total = db.prepare(`SELECT COUNT(*) AS n FROM voting_tokens t LEFT JOIN students s ON s.id = t.student_id ${filter}`).get(params).n;
  const { page, pageSize, offset } = pagination(req.query, 500);

  const sql = `
    SELECT
      t.id, CASE WHEN t.source = 'self' THEN NULL ELSE t.code END AS code, t.source, t.state, t.grade, t.used, t.used_at, t.student_id,
      s.last_name, s.first_name, s.given_name, s.section, s.active AS student_active, s.has_voted AS student_has_voted, s.registration_blocked AS student_blocked,
      COALESCE(s.grade, t.grade) AS grade
    FROM voting_tokens t
    LEFT JOIN students s ON s.id = t.student_id
    ${filter}
    ORDER BY COALESCE(s.grade, t.grade), s.section, s.last_name COLLATE NOCASE, s.first_name COLLATE NOCASE, t.id
    ${exporting ? '' : 'LIMIT @pageSize OFFSET @offset'}
  `;

  const tokens = db.prepare(sql).all(exporting ? params : { ...params, pageSize, offset });
  const unused = db
    .prepare(
      `SELECT COUNT(*) AS n FROM voting_tokens t
       JOIN students s ON s.id = t.student_id AND s.active = 1
       WHERE t.used = 0 AND t.state = 'ACTIVE'`
    )
    .get().n;
  res.json({ tokens, unused, sections: sections(), ...metadata(page, exporting ? Math.max(1, total) : pageSize, total) });
});

router.post("/tokens/generate", (req, res) => {
  if (!registration.modern() && !assertUnlocked(res)) return;
  if (settings.get('publishing') === '1' || settings.get('status') === 'closed') return fail(res, 409, 'Token issuance is currently locked.');

  let students;
  const body = req.body ?? {};
  if (body.mode === "name") {
    const studentId = Number(body.student_id);
    students = db.prepare("SELECT * FROM students WHERE id = ? AND active = 1").all(studentId);
  } else {
    const grade = clean(body.grade);
    const section = clean(body.section);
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
      if (registration.modern()) {
        const existing = db.prepare("SELECT 1 FROM voting_tokens WHERE student_id = ? AND state IN ('ACTIVE','VOTING','USED')").get(student.id);
        if (existing || student.has_voted || student.registration_blocked) { skipped++; continue; }
        registration.issue(student, 'admin'); registration.audit(req.adminId, 'ADMIN_TOKEN_GENERATED', student.id); created++; continue;
      }
      if (hasToken.get(student.id)) { skipped += 1; continue; }
      insert.run(uniqueCode(), student.id, student.grade);
      db.prepare("UPDATE students SET registration_status = 'VERIFIED' WHERE id = ?").run(student.id);
      created += 1;
    }
    return { created, skipped };
  });

  const result = save(students);
  if (!result.created) return fail(res, 409, body.mode === "name"
    ? "This student already has a voting token. Duplicate tokens are not allowed."
    : "All selected students already have voting tokens. Duplicate tokens are not allowed.");
  res.status(201).json(result);
});

module.exports = router;
