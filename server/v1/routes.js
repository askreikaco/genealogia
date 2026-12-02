// The /v1 surface: a versioned alias of stable /api routes. Each entry is forwarded to /api<path> with the same method,
// so the very same handler, auth, body limits and rate limits run (v1/index.js). Adding a route here needs its operation
// in v1/openapi.js (test/v1-api.test.js fails otherwise). Reads: the stable ones; writes: only admin routes
// that already check the role and write an audit row (history, family_history, trash_audit, account_events, ai_requests).
'use strict';
module.exports = [
  // reads
  ['GET', '/me'],
  ['GET', '/me/data-export'],
  ['GET', '/families'],
  ['GET', '/families/:ref'],
  ['GET', '/persons'],
  ['GET', '/events'],
  ['GET', '/events/titles'],
  ['GET', '/families/:ref/sources'],
  ['GET', '/history/:id'],
  // Biểu quyết + Tin họ settings (owner; family_history)
  ['GET', '/council-setting'],
  ['POST', '/council-setting'],
  ['POST', '/news-setting'],
  // Thùng rác (trash.js; history 'thung_rac' + trash_audit)
  ['GET', '/trash'],
  ['POST', '/trash/:id/restore'],
  ['POST', '/trash/:id/approve'],
  ['POST', '/trash/:id/reject'],
  ['POST', '/trash/:id/cancel'],
  ['POST', '/trash/:id/archive'],
  ['POST', '/trash/:id/purge'],
  // Invite links (admin; account_events)
  ['GET', '/invites'],
  ['POST', '/invites'],
  ['POST', '/invites/:id/revoke'],
  // AI requests waiting for an admin (ai_requests.decided_by)
  ['GET', '/ai/requests'],
  ['POST', '/ai/requests/:id/approve'],
  ['POST', '/ai/requests/:id/reject'],
  // own account (privacy-routes.js): deletion request and cancel, signed-in account only
  ['POST', '/me/delete-request'],
  ['POST', '/me/delete-cancel'],
].map(([method, path]) => ({ method, path }));
