const crypto = require("node:crypto");
const db = require("./db");
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

function claim(studentId, electionId, credentialKey, selections, positionIds) {
  const ballotHash = crypto.createHmac("sha256", process.env.TOKEN_PEPPER).update(JSON.stringify(selections)).digest("hex");
  const owner = crypto.randomUUID();
  db.transaction(() => {
    const old = db.prepare("SELECT * FROM vote_submissions WHERE student_id = ? AND election_id = ?").get(studentId, electionId);
    if (old && (old.credential_key !== credentialKey || old.state === "complete")) throw fail(409, "This student already has a submission for this election.", "TOKEN_USED");
    if (old && old.ballot_hash !== ballotHash) throw fail(409, "Keep your original selections when resuming your submission.", "BALLOT_LOCKED");
    if (old?.lease_until > Date.now()) throw fail(423, "Your vote is still being processed. Please wait.");
    if (!old) {
      db.prepare("INSERT INTO vote_submissions(student_id, election_id, credential_key, ballot_hash, state) VALUES (?, ?, ?, ?, 'pending')").run(studentId, electionId, credentialKey, ballotHash);
      for (const positionId of positionIds) db.prepare("INSERT INTO vote_participation(student_id, election_id, position_id) VALUES (?, ?, ?)").run(studentId, electionId, positionId);
    }
    db.prepare("UPDATE vote_submissions SET lease_owner = ?, lease_until = ? WHERE student_id = ? AND election_id = ?").run(owner, Date.now() + 120000, studentId, electionId);
  })();
  const heartbeat = setInterval(() => {
    db.prepare("UPDATE vote_submissions SET lease_until = ? WHERE student_id = ? AND election_id = ? AND lease_owner = ?").run(Date.now() + 120000, studentId, electionId, owner);
  }, 15000);
  heartbeat.unref();
  return {
    assertOwned() {
      const row = db.prepare("SELECT lease_owner FROM vote_submissions WHERE student_id = ? AND election_id = ?").get(studentId, electionId);
      if (row?.lease_owner !== owner) throw fail(409, "Submission ownership changed. Contact COMELEC.");
    },
    complete() {
      const result = db.prepare("UPDATE vote_submissions SET state = 'complete', lease_owner = NULL, lease_until = 0 WHERE student_id = ? AND election_id = ? AND lease_owner = ?").run(studentId, electionId, owner);
      if (!result.changes) throw fail(409, "Submission ownership changed. Contact COMELEC.");
    },
    release() {
      clearInterval(heartbeat);
      db.prepare("UPDATE vote_submissions SET lease_owner = NULL, lease_until = 0 WHERE student_id = ? AND election_id = ? AND lease_owner = ?").run(studentId, electionId, owner);
    },
  };
}
module.exports = { claim };
