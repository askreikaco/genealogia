// Governance G1, pure rules (no database): the reason of a change is one trimmed line of at most 200 characters, and
// a watch notice names the person only when the watcher may see that person's details.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { REASON_MAX, reasonOf, watchNoticeBody } = require('../gov-rules');

test('reason: one trimmed line, at most 200 characters, anything else is no reason', () => {
  assert.equal(reasonOf('  Theo sổ gia phả\n\n  năm 1960  '), 'Theo sổ gia phả năm 1960');
  assert.equal(reasonOf('x'.repeat(500)).length, REASON_MAX);
  assert.equal(reasonOf(''), '');
  assert.equal(reasonOf(undefined), '');
  assert.equal(reasonOf(42), '');
  assert.equal(reasonOf(['a']), '');
});

test('watch notice: the name and the details only when the watcher may see them', () => {
  assert.equal(watchNoticeBody({ name: 'Dương Văn Hai', seeDetails: true }),
    'Hồ sơ Dương Văn Hai vừa được cập nhật. Xem mục Lịch sử sửa trong hồ sơ.');
  // a watcher who may not see a living person: no name, no field, no detail
  const hidden = watchNoticeBody({ name: 'Lê Thị Sống', seeDetails: false });
  assert.equal(hidden, 'Một hồ sơ bạn theo dõi vừa được cập nhật.');
  assert.ok(!hidden.includes('Lê Thị Sống'));
});

const { PLEDGE_MSG, pledgeBlock, relationPersons } = require('../gov-rules');

test('pledge: a signed-in account needs its pledged_at (a flag in the body does not count); a guest needs pledged: true', () => {
  assert.equal(PLEDGE_MSG, 'Cần đồng ý cam kết đóng góp trước.');
  assert.equal(pledgeBlock({ signedIn: true, accountPledged: false, guestPledged: true }), PLEDGE_MSG);
  assert.equal(pledgeBlock({ signedIn: true, accountPledged: true, guestPledged: false }), null);
  assert.equal(pledgeBlock({ signedIn: false, accountPledged: false, guestPledged: true }), null);
  assert.equal(pledgeBlock({ signedIn: false, accountPledged: false, guestPledged: false }), PLEDGE_MSG);
  assert.equal(pledgeBlock({ signedIn: false, accountPledged: false, guestPledged: 'yes' }), PLEDGE_MSG, 'only a true flag');
});

test('relation watch: the people a relation joins (the stored row before an edit or remove, the request for an add)', () => {
  assert.deepEqual(relationPersons({ kind: 'parent_child', parent_id: 'P1', child_id: 'P2' }), ['P1', 'P2'], 'an add names the request people');
  assert.deepEqual(relationPersons({ kind: 'couple', a_id: 'P3', b_id: 'P4' }), ['P3', 'P4']);
  assert.deepEqual(relationPersons({ action: 'remove', kind: 'parent_child' }, { parent_id: 'P5', child_id: 'P6' }), ['P5', 'P6'], 'a remove names the stored row');
  assert.deepEqual(relationPersons({ action: 'edit', kind: 'couple' }, { a_id: 'P7', b_id: 'P8' }), ['P7', 'P8'], 'an edit names the stored row');
  assert.deepEqual(relationPersons({ kind: 'couple', a_id: 'P9' }), ['P9'], 'a missing id is dropped');
  assert.deepEqual(relationPersons({ kind: 'bogus' }), []);
});
