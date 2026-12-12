function pagination(query, defaultSize = 50) {
  const page = Number(query.page ?? 1), pageSize = Number(query.pageSize ?? query.limit ?? defaultSize);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 500 ||
      !Number.isSafeInteger((page - 1) * pageSize)) {
    throw Object.assign(new Error('Use a positive page and a page size between 1 and 500.'), { status: 400 });
  }
  return { page, pageSize, offset: (page - 1) * pageSize };
}
function metadata(page, pageSize, total) { return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) }; }
module.exports = { pagination, metadata };
