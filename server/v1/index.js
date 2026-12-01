// /v1: versioned alias of the stable /api routes listed in v1/routes.js, plus GET /v1/openapi.json (built in v1/openapi.js).
// Mounted first in server.js, it only rewrites the URL (/v1/x -> /api/x) of a listed method + path and passes on, so
// everything after it (body parser, session gate, rate limits, the route's own handler and role checks) runs exactly as
// for /api. Any other /v1 path is a 404 JSON (405 for a listed path with another method). Tested in test/v1-api.test.js.
'use strict';
const ROUTES = require('./routes');

const toRe = (p) => new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\/:[a-z_]+/gi, '/[^/]+') + '/?$');
const TABLE = ROUTES.map((r) => ({ ...r, re: toRe(r.path) }));
let spec = null; // built once, on first request

function mount(app) {
  // A root-level middleware (no mount path): express then keeps the rewritten req.url for every later layer.
  app.use((req, res, next) => {
    if (req.path !== '/v1' && !req.path.startsWith('/v1/')) return next();
    if (!req.url.startsWith('/v1')) return res.status(404).json({ error: 'Không có đường dẫn này trong API v1.' }); // absolute-form URL
    const p = req.path.slice(3) || '/'; const m = req.method === 'HEAD' ? 'GET' : req.method;
    if (p === '/openapi.json' && m === 'GET') {
      spec = spec || JSON.stringify(require('./openapi').spec);
      return res.type('application/json').set('Cache-Control', 'public, max-age=300').send(spec);
    }
    const hits = TABLE.filter((r) => r.re.test(p));
    if (!hits.length) return res.status(404).json({ error: 'Không có đường dẫn này trong API v1.', see: '/v1/openapi.json' });
    if (!hits.some((r) => r.method === m)) {
      res.set('Allow', [...new Set(hits.map((r) => r.method))].join(', '));
      return res.status(405).json({ error: 'Phương thức không hợp lệ cho đường dẫn này.' });
    }
    req.url = '/api' + req.url.slice(3); // '/v1/x?q' -> '/api/x?q'
    req.apiVersion = 'v1';
    next();
  });
}

module.exports = { mount, ROUTES, toRe };
