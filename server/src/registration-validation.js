const email = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
function validEmail(value) {
  if (typeof value !== "string" || value.length > 254) return false;
  const parts = value.split("@");
  if (parts.length !== 2 || parts[0].length > 64 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(parts[0])) return false;
  const labels = parts[1].split(".");
  return labels.length >= 2 && /^[a-z]{2,63}$/i.test(labels.at(-1)) && labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
const strongPassword = (value) => typeof value === "string" && value.length >= 12 && Buffer.byteLength(value, "utf8") <= 72 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^a-zA-Z0-9]/.test(value);
function studentError(student, strict = false) {
  if (strict && !/^\d{12}$/.test(student.lrn)) return "Enter a 12-digit LRN.";
  if (!student.lrn || student.lrn.length > 64) return "Enter a valid LRN.";
  for (const key of ["first_name", "last_name", "section"]) {
    if (!student[key] || student[key].length > 100) return "Complete the name and section (at most 100 characters each).";
  }
  if ((student.given_name || "").length > 100) return "The middle name must not exceed 100 characters.";
  if (strict && !/^Grade (?:[7-9]|1[0-2])$/.test(student.grade)) return "Select Grade 7 through Grade 12.";
  if (!student.grade || student.grade.length > 32) return "Enter a valid grade.";
  if (student.sex !== undefined && !["Male", "Female"].includes(student.sex)) return "Select a valid sex.";
  if (student.approved_email && !validEmail(student.approved_email)) return "Enter a valid approved email address.";
  return null;
}
module.exports = { email, validEmail, strongPassword, studentError };
