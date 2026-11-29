// Governance G1, pure rules: the reason of a change (what is stored) and the text of a watch notice. No database here.
// The notice names a person only when the watcher may see that person's details (gov-routes.js decides; this only words it).
'use strict';

const REASON_MAX = 200;

// The contributor's "Lý do / nguồn": one line, trimmed, at most 200 characters; anything else is no reason.
function reasonOf(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, REASON_MAX) : '';
}

// The one notice a watcher gets for a person on a day. seeDetails: the watcher may see this person's details.
function watchNoticeBody({ name, seeDetails }) {
  if (!seeDetails || !name) return 'Một hồ sơ bạn theo dõi vừa được cập nhật.';
  return `Hồ sơ ${name} vừa được cập nhật. Xem mục Lịch sử sửa trong hồ sơ.`;
}

module.exports = { REASON_MAX, reasonOf, watchNoticeBody };
