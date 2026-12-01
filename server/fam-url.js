'use strict';
// The one address of a family's pages on the server: <base>/#/t/<short uid>/<path> (the permanent id; the custom URL and
// the legacy ids are aliases the app moves to this form). Emails, notices, redirects and exports all build links here.
// The short uid is the first 12 hex characters of the family's uid without dashes (web/js/slug-core.js has the same rule).
const shortUid = (uid) => String(uid || '').replace(/-/g, '').toLowerCase().slice(0, 12);
// fam: a families row with uid (select it with the link). Without a uid the link falls back to the bare base.
const famPath = (base, fam, path = 'tree') => {
  const s = shortUid(fam && fam.uid);
  return s ? `${base}/#/t/${s}/${path}` : `${base}/#/`;
};
module.exports = { shortUid, famPath };
