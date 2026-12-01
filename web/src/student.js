export async function studentApi(path, body) {
  const response = await fetch(`/api/student${path}`, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Please try again later.");
  return data;
}
