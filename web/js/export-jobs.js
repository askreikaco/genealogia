import { handleStepUp } from './store.js';
// Exports through the background job queue (server/jobs.js): POST the job, poll its status, then download the file.
// A server without the job routes (404/405, or any answer that is not 202 and not an error) gets today's synchronous
// download from syncUrl instead, so the app works before and after the server change. Errors carry the server's text.
const POLL_STEPS_MS = [1000, 2000]; // then 5 s
const POLL_STEP_MAX_MS = 5000;
const CAP_MS = 10 * 60 * 1000;
const FALLBACK_MSG = 'Không tải được tệp.';
const FAIL_MSG = 'Có trục trặc khi xuất, vui lòng thử lại.';

const errText = async (r, fallback) => { try { return (await r.json()).error || fallback; } catch { return fallback; } };
const fileName = (r, fallback) => /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || fallback;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Saves a blob with a temporary <a download>, as the app's other downloads do.
function saveBlob(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function syncDownload(syncUrl, filename) {
  const r = await fetch(syncUrl, { credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) {
    if (await handleStepUp(r)) return new Promise(() => {}); // step-up (store.js): the page is leaving
    throw new Error(await errText(r, FALLBACK_MSG));
  }
  saveBlob(await r.blob(), fileName(r, filename));
  return 'sync';
}

// Resolves 'job' after the file is saved, 'sync' when the server has no job routes; rejects with an Error.
// onProgress(status, progress) runs on every poll; status is queued | running | done.
export async function runExport({ jobUrl, body, syncUrl, filename, onProgress } = {}) {
  const r = await fetch(jobUrl, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (r.status === 404 || r.status === 405 || (r.ok && r.status !== 202)) return syncDownload(syncUrl, filename);
  if (!r.ok) {
    if (await handleStepUp(r)) return new Promise(() => {}); // step-up (store.js): the page is leaving
    throw new Error(await errText(r, FALLBACK_MSG));
  }
  const { job_id: id } = await r.json();
  if (!id) throw new Error(FAIL_MSG);

  const started = Date.now();
  for (let step = 0; ; step++) {
    await sleep(step < POLL_STEPS_MS.length ? POLL_STEPS_MS[step] : POLL_STEP_MAX_MS);
    if (Date.now() - started > CAP_MS) throw new Error('Xuất quá lâu, vui lòng thử lại sau.');
    const s = await fetch(`/api/jobs/${encodeURIComponent(id)}`, { credentials: 'same-origin', cache: 'no-store' });
    if (!s.ok) {
      if (await handleStepUp(s)) return new Promise(() => {}); // step-up (store.js): the page is leaving
      throw new Error(await errText(s, FAIL_MSG));
    }
    const job = await s.json();
    if (onProgress) onProgress(job.status, job.progress);
    // The server says 'error'; 'failed' is accepted too.
    if (job.status === 'error' || job.status === 'failed') throw new Error(job.error || FAIL_MSG);
    if (job.status === 'done') break;
  }

  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/result`, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) {
    if (await handleStepUp(res)) return new Promise(() => {}); // step-up (store.js): the page is leaving
    throw new Error(await errText(res, FAIL_MSG));
  }
  saveBlob(await res.blob(), fileName(res, filename));
  return 'job';
}
