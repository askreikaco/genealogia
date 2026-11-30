// E2E: Dòng đời shows the birth of each child and grandchild (auto rows). A member sees the name and the year. Signed out,
// a hidden (living, not visible) child or grandchild is a privacy card: the usual label without the name ("Con thứ N ra
// đời", "Cháu ra đời"), a redaction bar where the name would be, the year cell a bar too, the notice and a link. No
// hidden name or year appears in the page. A child with no recorded birth year is an undated card for members
// ("Chưa rõ năm sinh") and a privacy card for a guest, so the count line agrees in both views.
// Mocked API, no database. GP_SHOT_DIR=<dir> writes life-kids-1600-member-full.png, life-kids-1600-guest.png,
// life-kids-1600-guest-dark.png, life-kids-390-guest.png and life-kids-390-member.png.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open, P } = require('./_form-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

// P088 is deceased (visible to a signed-out visitor). C1 (short name), C2 (long name) and C3 (no recorded birth) are living
// children; G1 is C1's child, G2 is C2's child. Names of different length, so a test can prove the guest DOM has none.
const NAME = { C1: 'Trần Hữu Bí', C2: 'Trần Thị Mận Hồng Ngọc', C3: 'Trần Văn Út', G1: 'Trần Nhật An', G2: 'Trần Bảo Châu' };
const FULL = [
  P('P088', { name: 'Trần Văn Tổ', sex: 'm', gen: 1, born: '1940', died: '2000' }),
  P('C1', { name: NAME.C1, sex: 'm', gen: 2, parent: 'P088', thu: '1', born: '1966' }),
  P('C2', { name: NAME.C2, sex: 'f', gen: 2, parent: 'P088', thu: '2', born: '1969' }),
  P('C3', { name: NAME.C3, sex: 'm', gen: 2, parent: 'P088', thu: '3' }),
  P('G1', { name: NAME.G1, sex: 'm', gen: 3, parent: 'C1', born: '1994' }),
  P('G2', { name: NAME.G2, sex: 'f', gen: 3, parent: 'C2', born: '1997' }),
];
// What the server sends a signed-out visitor for a living person (core.publicView): no name, no born, the links kept.
const placeholder = (id, data) => ({ id, deleted: false, v: 1, data: { name: '', hidden_living: true, sex: data.sex, gen: data.gen, ...(data.parent ? { parent: data.parent } : {}) } });
const GUEST = FULL.map((x) => (x.id === 'P088' ? x : placeholder(x.id, x.data)));
const HIDDEN_TEXT = [...Object.values(NAME), 'Hữu Bí', 'Thị Mận', 'Hồng Ngọc', 'Văn Út', 'Nhật An', 'Bảo Châu', '1966', '1969', '1994', '1997'];

const countOf = (page) => page.$eval('#tl-body .tl-sum', (el) => { const m = el.textContent.match(/(\d+)\s+sự kiện/); return m ? Number(m[1]) : null; });
const rowsOf = (page) => page.$$eval('#tl-body .tl2 > li', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
const scrollToCards = (page) => page.evaluate(() => { const el = document.querySelector('#tl-body .tl2 > li.priv') || document.querySelector('#tl-body .tl2 > li.undated'); el?.scrollIntoView({ block: 'center' }); });

test('a member sees the child and grandchild births with names and years; a child with no recorded birth is an undated card', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#person/P088?tab=life', persons: FULL, viewport: { width: 1600, height: 900 }, scheme: 'light', ready: '#tl-body .tl2' });
    await s.page.waitForSelector('#tl-body .tl2 > li', { timeout: 15000 });
    const rows = await rowsOf(s.page);
    const has = (re) => rows.filter((t) => re.test(t));
    assert.equal(has(/Con Trần Hữu Bí ra đời/).length, 1, 'child 1 birth, named');
    assert.match(has(/Con Trần Hữu Bí ra đời/)[0], /1966/, 'child 1 birth year');
    assert.equal(has(/Con Trần Thị Mận Hồng Ngọc ra đời/).length, 1, 'child 2 birth, named');
    assert.match(has(/Con Trần Thị Mận Hồng Ngọc ra đời/)[0], /1969/);
    assert.equal(has(/Cháu Trần Nhật An ra đời/).length, 1, 'grandchild 1 birth, named');
    assert.match(has(/Cháu Trần Nhật An ra đời/)[0], /1994/);
    assert.equal(has(/Cháu Trần Bảo Châu ra đời/).length, 1, 'grandchild 2 birth, named');
    assert.match(has(/Cháu Trần Bảo Châu ra đời/)[0], /1997/);
    const undated = has(/Con thứ 3 ra đời/);
    assert.equal(undated.length, 1, 'child 3 (no recorded birth): an undated card with the usual label');
    assert.match(undated[0], /Chưa rõ năm sinh/, 'and the line Chưa rõ năm sinh');
    assert.equal(await s.page.locator('#tl-body .priv').count(), 0, 'no privacy card for a member');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    globalThis.__memberCount = await countOf(s.page);
    if (SHOTS) await s.page.screenshot({ path: path.join(SHOTS, 'life-kids-1600-member-full.png') });
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('signed out: the same births are privacy cards with no name and no year; bars equal width; the count line matches; no hidden name or year in the page', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#person/P088?tab=life', persons: GUEST, viewport: { width: 1600, height: 900 }, scheme: 'light', ready: '#tl-body .tl2' });
    await s.page.waitForSelector('#tl-body .tl2 > li', { timeout: 15000 });
    const rows = await rowsOf(s.page);
    const privs = await s.page.$$eval('#tl-body .tl2 > li.priv', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    assert.equal(privs.length, 5, 'five privacy cards: three children, two grandchildren');
    assert.equal(privs.filter((t) => /Con thứ 1 ra đời/.test(t)).length, 1, 'child 1 labelled by its order');
    assert.equal(privs.filter((t) => /Con thứ 2 ra đời/.test(t)).length, 1, 'child 2 labelled by its order');
    assert.equal(privs.filter((t) => /Con thứ 3 ra đời/.test(t)).length, 1, 'child 3 (no birth) labelled by its order');
    assert.equal(privs.filter((t) => /Cháu ra đời/.test(t)).length, 2, 'grandchildren labelled Cháu ra đời');
    for (const t of privs) {
      assert.match(t, /Riêng tư — Đăng nhập bằng tài khoản thành viên dòng họ để xem\./, 'privacy notice on each card');
      assert.match(t, /Đăng nhập/, 'sign-in link text');
    }
    // the name's place: a redaction bar with no text, the same width for every card (names of different length)
    const bars = await s.page.$$eval('#tl-body .tl2 > li.priv .redact:not(.redact-yr)', (els) => els.map((e) => ({ w: Math.round(e.getBoundingClientRect().width), text: e.textContent.trim(), label: e.getAttribute('aria-label') })));
    assert.equal(bars.length, 5, 'a name bar on each privacy card');
    assert.ok(bars.every((b) => b.text.length === 0), 'no text inside a bar');
    assert.ok(bars.every((b) => /Riêng tư — Đăng nhập bằng tài khoản thành viên dòng họ để xem\./.test(b.label)), 'each bar is labelled with the notice');
    assert.equal(new Set(bars.map((b) => b.w)).size, 1, 'all name bars share one width, whatever the name length');
    // neutral: no gender and no relation kind (ruột / nuôi) in the text, no gender colour class on the card or its dot
    const neutral = await s.page.$$eval('#tl-body .tl2 > li.priv', (els) => els.map((e) => ({ text: e.innerText.toLowerCase(), cls: [e.className, ...[...e.querySelectorAll('[class]')].map((x) => x.getAttribute('class'))].join(' ') })));
    assert.ok(neutral.every((n) => !/trai|gái|ruột|nuôi/.test(n.text)), 'no gender or relation-kind word in a privacy card');
    assert.ok(neutral.every((n) => !/\b(male|female|gender|sex|nam|nữ)\b/i.test(n.cls)), 'no gender colour class on a privacy card or its dot');
    // the year cell of each privacy card is a bar with no digits
    const years = await s.page.$$eval('#tl-body .tl2 > li.priv .dt', (els) => els.map((e) => ({ text: e.textContent.trim(), bar: !!e.querySelector('.redact-yr[aria-hidden="true"]') })));
    assert.equal(years.length, 5);
    assert.ok(years.every((y) => y.bar && !/\d/.test(y.text)), 'the year cell holds the bar and no digits');
    const loginHref = await s.page.$eval('#tl-body .tl2 > li.priv a.priv-cta', (a) => a.getAttribute('href')).catch(() => '');
    assert.match(loginHref, /^\/api\/auth\/google\?next=/, 'the sign-in link goes through Google login first');
    const html = await s.page.content();
    for (const x of HIDDEN_TEXT) assert.equal(html.includes(x), false, `hidden name or year is not in the page: ${x}`);
    assert.equal(rows.some((t) => /Hữu Bí|Thị Mận|Hồng Ngọc|Văn Út|Nhật An|Bảo Châu/.test(t)), false, 'no hidden name in the list');
    assert.equal(await countOf(s.page), globalThis.__memberCount, 'the count line matches the member view');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    await scrollToCards(s.page);
    if (SHOTS) await s.page.screenshot({ path: path.join(SHOTS, 'life-kids-1600-guest.png') });
    await s.ctx.close();
    const d = await open(browser, { role: 'guest', path: '#person/P088?tab=life', persons: GUEST, viewport: { width: 1600, height: 900 }, scheme: 'dark', ready: '#tl-body .tl2' });
    await d.page.waitForSelector('#tl-body .tl2 > li.priv', { timeout: 15000 });
    await scrollToCards(d.page);
    if (SHOTS) await d.page.screenshot({ path: path.join(SHOTS, 'life-kids-1600-guest-dark.png') });
    await d.ctx.close();
  } finally { await browser.close(); }
});

test('phone (390 px): the privacy cards fit, no horizontal scroll, both views', { skip }, async () => {
  const browser = await launch();
  try {
    const g = await open(browser, { role: 'guest', path: '#person/P088?tab=life', persons: GUEST, viewport: { width: 390, height: 844 }, scheme: 'light', ready: '#tl-body .tl2' });
    await g.page.waitForSelector('#tl-body .tl2 > li.priv', { timeout: 15000 });
    assert.ok(await g.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'guest: no horizontal scroll');
    await scrollToCards(g.page);
    if (SHOTS) await g.page.screenshot({ path: path.join(SHOTS, 'life-kids-390-guest.png') });
    await g.ctx.close();
    const m = await open(browser, { role: 'member', path: '#person/P088?tab=life', persons: FULL, viewport: { width: 390, height: 844 }, scheme: 'light', ready: '#tl-body .tl2' });
    await m.page.waitForSelector('#tl-body .tl2 > li', { timeout: 15000 });
    assert.ok(await m.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'member: no horizontal scroll');
    if (SHOTS) await m.page.screenshot({ path: path.join(SHOTS, 'life-kids-390-member.png') });
    await m.ctx.close();
  } finally { await browser.close(); }
});
