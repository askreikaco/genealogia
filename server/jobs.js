// In-process job queue for heavy exports (principle §8 server load): one job at a time, results kept 1 hour.
//   POST <export>/jobs   -> 202 { job_id }               (gedcom-routes.js, package-routes.js; same checks as the download)
//   GET  /api/jobs/:id         -> { id, kind, status: queued|running|done|error, progress 0..100, error? }
//   GET  /api/jobs/:id/result  -> the file once done (409 before)
// A job belongs to the account that started it; anyone else reads 404. The result route also re-runs the job's own
// access check (still a member), so a removal applies to a finished export too. Lost on restart (in memory).
'use strict';
const crypto = require('crypto');

const TTL_MS = 3600e3; const MAX_OPEN_PER_OWNER = 3;

function createQueue({ concurrency = 1, ttlMs = TTL_MS } = {}) {
  const jobs = new Map(); const waiting = []; let running = 0;
  const sweep = (now = Date.now()) => { for (const [id, j] of jobs) if (j.finishedAt && now - j.finishedAt > ttlMs) jobs.delete(id); };
  function pump() {
    while (running < concurrency && waiting.length) {
      const j = waiting.shift(); running++; j.status = 'running';
      Promise.resolve().then(() => j.run((p) => { j.progress = Math.max(0, Math.min(99, Math.round(p))); }))
        .then((r) => { j.result = r; j.status = 'done'; j.progress = 100; }, (e) => { j.status = 'error'; j.error = e; })
        .finally(() => { j.run = null; j.finishedAt = Date.now(); running--; j.settle(); pump(); });
    }
  }
  // run(progress) resolves to { body, type, filename }; check(req) -> true while the requester may still read the result.
  // uncapped: the synchronous download (its request is waiting), not held by the per-account cap.
  function start({ owner, kind, run, check, uncapped = false }) {
    sweep();
    if (!uncapped && [...jobs.values()].filter((j) => j.owner === owner && !j.finishedAt).length >= MAX_OPEN_PER_OWNER) return null;
    const j = { id: crypto.randomBytes(12).toString('base64url'), owner, kind, status: 'queued', progress: 0, createdAt: Date.now(), run, check };
    j.done = new Promise((r) => { j.settle = r; });
    jobs.set(j.id, j); waiting.push(j); pump();
    return j;
  }
  const get = (id) => { sweep(); return jobs.get(String(id)) || null; };
  return { start, get, sweep, jobs, size: () => ({ running, waiting: waiting.length }) };
}

const queue = createQueue();

// An export file { body, type, filename } as a download.
const sendFile = (res, r) => res.set({ 'Cache-Control': 'no-store', 'Content-Type': r.type, 'Content-Disposition': `attachment; filename="${r.filename}"` }).send(r.body);

// deps: { ownerOf(req) -> account key or null, HttpError }
function mount(app, { ownerOf, HttpError }) {
  const mine = (req) => { const j = queue.get(req.params.id); const o = ownerOf(req); return j && o && j.owner === o ? j : null; };
  const view = (j) => ({ id: j.id, kind: j.kind, status: j.status, progress: j.progress,
    ...(j.status === 'error' ? { error: j.error instanceof HttpError ? j.error.message : 'Có trục trặc khi xuất, vui lòng thử lại.' } : {}),
    ...(j.status === 'done' ? { result_url: `/api/jobs/${j.id}/result` } : {}) });
  app.get('/api/jobs/:id', (req, res) => {
    const j = mine(req); res.set('Cache-Control', 'no-store');
    if (!j) return res.status(404).json({ error: 'Không tìm thấy việc xuất này.' });
    res.json(view(j));
  });
  app.get('/api/jobs/:id/result', async (req, res, next) => {
    try {
      const j = mine(req); res.set('Cache-Control', 'no-store');
      if (!j) return res.status(404).json({ error: 'Không tìm thấy việc xuất này.' });
      if (j.status !== 'done') return res.status(j.status === 'error' ? 410 : 409).json(view(j));
      if (!await j.check(req)) return res.status(403).json({ error: 'Chỉ thành viên mới tải được bản xuất này.' });
      sendFile(res, j.result);
    } catch (e) { next(e); }
  });
}

// Starts a job for a request, answers 202 { job_id } (429 when the account already has too many open).
function startFor(res, spec) {
  const j = queue.start(spec);
  res.set('Cache-Control', 'no-store');
  if (!j) return res.status(429).set('Retry-After', '30').json({ error: 'Đang có nhiều bản xuất chưa xong. Thử lại sau.' });
  return res.status(202).json({ job_id: j.id, status_url: `/api/jobs/${j.id}` });
}
// The synchronous download: small trees inline; a large one waits its turn in the same queue (one heavy job at a time).
const SYNC_INLINE_MAX = 500;
async function runSync({ size, kind, run }) {
  if (size < SYNC_INLINE_MAX) return run(() => {});
  const j = queue.start({ owner: 'sync', kind, run, check: async () => false, uncapped: true });
  await j.done;
  if (j.status === 'error') throw j.error;
  queue.jobs.delete(j.id);
  return j.result;
}

module.exports = { createQueue, queue, mount, startFor, runSync, sendFile, SYNC_INLINE_MAX, TTL_MS };
