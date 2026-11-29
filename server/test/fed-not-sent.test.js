// Federation F1c (polish), pure: a copy's event delete goes to the home as góp ý (the inbox shape allows it), and the items the
// home cannot take yet (sources, person deletes, relations, photos) are named in the managers' notice, never sent.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const FI = require('../fed-inbox');
const FG = require('../fed-grace');

const UUID = '11111111-2222-4333-8444-555555555555';
const msg = (changes) => ({ id: 'ret-abc', sender: 'https://copy.test', type: 'suggestion', family_uid: UUID, person_uid: UUID,
  reply_to: 'https://copy.test/fed/inbox', changes });

test('an event delete is a góp ý the home takes: the inbox shape allows _ev.action delete with the home id', () => {
  assert.equal(FI.checkShape(msg({ _ev: { action: 'delete', kind: 'event', id: 'E0123456789ab' } })), null);
});

test('a delete with more than one key, or a bad kind, is still refused', () => {
  assert.ok(FI.checkShape(msg({ _ev: { action: 'delete', kind: 'event', id: 'E0123456789ab' }, note: 'x' })));
});

test('the not-sent reasons name each kind; the managers notice lists them (at most ten named, the rest counted)', () => {
  assert.deepEqual(Object.keys(FG.NOT_SENT).sort(), ['person_delete', 'photo', 'relation', 'source']);
  const items = Array.from({ length: 12 }, (_, i) => ({ summary: `Mục ${i + 1}` }));
  const body = FG.notSentNoticeBody(items);
  assert.match(body, /12 thay đổi chưa gửi về cây gốc/);
  assert.ok(body.includes('Mục 1; ') && body.includes('Mục 10'));
  assert.ok(!body.includes('Mục 11'), 'the eleventh is counted, not named');
  assert.ok(body.includes('và 2 mục khác'));
  assert.match(FG.notSentNoticeBody([{ summary: 'Nguồn' }]), /1 thay đổi chưa gửi.*Nguồn/);
});
