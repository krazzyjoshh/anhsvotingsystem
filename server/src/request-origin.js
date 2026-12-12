const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

function allowedOrigins(req, env = process.env) {
  const configured = (env.APP_ORIGIN || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (configured.length) return configured;

  const origins = [`${req.protocol}://${req.get('host')}`];
  // Vite forwards same-origin browser requests to the API on a different port.
  // These defaults apply only to development; production uses its actual origin.
  if (env.NODE_ENV !== 'production') origins.push('http://127.0.0.1:5173', 'http://localhost:5173');
  return origins;
}

function acceptsOrigin(req, env = process.env) {
  if (req.get('sec-fetch-site') === 'cross-site') return false;
  const origin = req.get('origin');
  return !origin || allowedOrigins(req, env).includes(origin);
}

function requireOrigin(req, res, next) {
  if (!safeMethods.has(req.method) && !acceptsOrigin(req))
    return res.status(403).json({ error: 'Invalid request origin.' });
  next();
}

module.exports = { allowedOrigins, acceptsOrigin, requireOrigin };
