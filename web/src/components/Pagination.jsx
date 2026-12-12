export default function Pagination({ data, page, onChange, busy = false }) {
  if (!Number.isInteger(data?.total)) return null;
  const size = data.pageSize || 50, pages = data.totalPages || 1;
  return <nav className="row no-print" aria-label="Record pages" style={{ marginTop: 16, flexWrap: 'wrap' }}>
    <button className="ghost" disabled={busy || page <= 1} onClick={() => onChange(page - 1)}>Previous page</button>
    <span role="status">{data.total ? `${(page - 1) * size + 1}–${Math.min(page * size, data.total)} of ${data.total}` : '0 records'} · Page {page} of {pages}</span>
    <button className="ghost" disabled={busy || page >= pages} onClick={() => onChange(page + 1)}>Next page</button>
  </nav>;
}
