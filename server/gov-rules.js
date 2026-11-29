// Governance G1, pure rules: the reason of a change (what is stored) and the text of a watch notice. No database here.
// The notice names a person only when the watcher may see that person's details (gov-routes.js decides; this only words it).
'use strict';

const REASON_MAX = 200;
// The server's answer (428) to a write before the Honor Code is agreed to. The client asks, then retries.
const PLEDGE_MSG = 'Cần đồng ý cam kết đóng góp trước.';

// Why a write waits for the pledge, or null. A signed-in account keeps pledged_at (POST /api/me/pledge); a guest's góp ý
// carries pledged: true (the device flag). accountPledged: the account's pledged_at is set.
function pledgeBlock({ signedIn, accountPledged, guestPledged }) {
  if (signedIn) return accountPledged ? null : PLEDGE_MSG;
  return guestPledged === true ? null : PLEDGE_MSG;
}

// The contributor's "Lý do / nguồn": one line, trimmed, at most 200 characters; anything else is no reason.
function reasonOf(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, REASON_MAX) : '';
}

// The one notice a watcher gets for a person on a day. seeDetails: the watcher may see this person's details.
function watchNoticeBody({ name, seeDetails }) {
  if (!seeDetails || !name) return 'Một hồ sơ bạn theo dõi vừa được cập nhật.';
  return `Hồ sơ ${name} vừa được cập nhật. Xem mục Lịch sử sửa trong hồ sơ.`;
}

// The people a relation op joins. row: the stored relation before the change (an edit or a remove); without it, the request
// (an add). parent_child joins parent_id and child_id; couple joins a_id and b_id. Returns the non-empty ids.
function relationPersons(b, row) {
  const two = (x, a, c) => (x ? [x[a], x[c]] : []);
  let ids = [];
  if (row) ids = row.parent_id !== undefined ? two(row, 'parent_id', 'child_id') : two(row, 'a_id', 'b_id');
  else if (b && b.kind === 'parent_child') ids = two(b, 'parent_id', 'child_id');
  else if (b && b.kind === 'couple') ids = two(b, 'a_id', 'b_id');
  return ids.filter((x) => typeof x === 'string' && x);
}

module.exports = { REASON_MAX, PLEDGE_MSG, pledgeBlock, reasonOf, watchNoticeBody, relationPersons };
