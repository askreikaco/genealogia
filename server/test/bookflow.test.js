// Unit tests for the book's page flow and printed references (web/js/bookplan.js): a short section shares the page
// before it, entries flow without a forced break, a reference URL prints in full with break points and readable text.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

let L = null;
const lib = async () => L || (L = await import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', 'bookplan.js')).href));
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'demo-persons.json'), 'utf8'));
const persons = () => SEED.map((p) => ({ id: p.id, data: JSON.parse(JSON.stringify(p.data)), ev: [], st: [] }));
const ZW = /​/g;
const EDITORS = { groups: { lead: [{ name: 'Ông A', contact: null }], editor: [], member: [] }, hidden: { lead: 0, editor: 0, member: 0 } };
const REFS = [{ n: 1, title: 'Gia phả', author: 'A', year: 2020, url: 'https://vi.wikipedia.org/wiki/D%C6%B0%C6%A1ng_V%C4%83n_Minh', uses: 2 }];
const LONG = 'https://example.org/archive/' + 'segment-' + 'abcdefghij'.repeat(18) + '?q=1&x=2';

// the page that holds an inline or head item of a section (by its print id)
const pageWith = (plan, pred) => plan.pages.find((pg) => pg.kind === 'flow' && (pg.cols || []).some((col) => col.some(pred)));

test('a short section shares the page of the section before it (Tài liệu then Ban biên soạn)', async () => {
  const { bookModel, planBook } = await lib();
  const plan = planBook(bookModel(persons()), { root: '', refs: REFS, editors: EDITORS, externals: [], admins: [], guide: null, url: 'https://x.example/' });
  const refs = pageWith(plan, (it) => it[0] === 7);
  const editors = pageWith(plan, (it) => it[0] === 10 && it[1] === 'editors');
  assert.ok(refs && editors, 'both sections are printed');
  assert.equal(editors.n, refs.n, 'Ban biên soạn starts on the page where Tài liệu ends, not on a new page');
  assert.ok(!editors.head, 'an inline section starts without a page head');
});

test('a section starts a new page only at a part start (Tổ tiên, Hướng dẫn)', async () => {
  const { bookModel, planBook } = await lib();
  const plan = planBook(bookModel(persons()), { root: '', refs: REFS, editors: EDITORS, externals: [], admins: [], guide: { intro: 'x', parts: [{ h: 'Một', steps: ['a'], fallback: 'f' }], qr_caption: 'QR' }, url: 'https://x.example/' });
  const guide = plan.pages.find((pg) => pg.head && pg.head.type === 'guide');
  const editors = pageWith(plan, (it) => it[0] === 10 && it[1] === 'editors');
  assert.ok(guide && editors);
  assert.equal(guide.head.type, 'guide');
  assert.equal(guide.cls, 'guide');
  assert.ok(editors.n >= guide.n, 'Ban biên soạn follows the guide');
  assert.ok(editors.n - guide.n <= 1, 'a one-page guide does not push Ban biên soạn further than the next page');
});

test('entries flow with no forced break between persons: the flow uses about the page capacity', async () => {
  const { bookModel, planBook, entryHeight } = await lib();
  const M = bookModel(persons());
  const plan = planBook(M, '');
  // every flow page of entries, in print order; a forced break per person would need far more pages than the text
  const flowPages = plan.pages.filter((pg) => pg.kind === 'flow' && pg.cols.some((col) => col.some((it) => it[0] === 1)));
  const total = M.all.reduce((a, p) => a + entryHeight(M, p), 0);
  const CAP = 595 - 48 - 40 - 18; // page text height at the 842 px reference, less the footer
  const pages = flowPages.length;
  const need = total / (3 * CAP); // pages needed at full columns
  assert.ok(pages <= Math.ceil(need * 1.6) + 2, `flow pages ${pages}, need about ${need.toFixed(1)}`);
});

test('a reference URL prints in full: all characters present, break points only in the text, the href is exact', async () => {
  const { printUrl, breakable } = await lib();
  const printed = breakable(printUrl(LONG));
  assert.equal(printed.replace(ZW, ''), LONG.replace(/^https?:\/\//, ''), 'every character of the URL is printed');
  assert.ok(printed.includes('/​'), 'a break point after a slash');
  assert.ok(!printed.includes('…') && !printed.includes('...'), 'nothing is shortened');
  assert.ok(!printed.includes('https://'), 'no scheme in the printed text');
});

test('printed forms: percent-decoded Wikipedia, DOI, Wikidata', async () => {
  const { printUrl } = await lib();
  assert.equal(printUrl('https://vi.wikipedia.org/wiki/D%C6%B0%C6%A1ng_V%C4%83n_Minh'), 'vi.wikipedia.org/wiki/Dương_Văn_Minh');
  assert.equal(printUrl('https://www.example.org/a'), 'example.org/a');
  assert.equal(printUrl('https://doi.org/10.1000/xyz'), 'doi:10.1000/xyz');
  assert.equal(printUrl('https://www.wikidata.org/wiki/Q334419'), 'Wikidata Q334419');
  assert.equal(printUrl(''), '');
});
