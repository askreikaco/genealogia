'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { claims } = require('../gsheets');

const KEY = { client_email: 'x@y.iam.gserviceaccount.com' };

test('no subject: no sub claim, spreadsheets scope', () => {
  const c = claims(KEY, { subject: '' }, 1000);
  assert.equal('sub' in c, false);
  assert.equal(c.scope, 'https://www.googleapis.com/auth/spreadsheets');
  const c2 = claims(KEY, {}, 1000);
  assert.equal('sub' in c2, false);
  assert.equal(c2.scope, 'https://www.googleapis.com/auth/spreadsheets');
});

test('subject set: sub claim and drive scope', () => {
  const c = claims(KEY, { subject: 'a@b.c' }, 1000);
  assert.equal(c.sub, 'a@b.c');
  assert.equal(c.scope, 'https://www.googleapis.com/auth/drive');
});

test('empty-string subject: no sub claim', () => {
  const c = claims(KEY, { subject: '' }, 1000);
  assert.equal(Object.prototype.hasOwnProperty.call(c, 'sub'), false);
});

test('exp = iat + 3600 and iss from client_email', () => {
  const c = claims(KEY, { subject: '' }, 1700000000);
  assert.equal(c.iat, 1700000000);
  assert.equal(c.exp, c.iat + 3600);
  assert.equal(c.iss, KEY.client_email);
});

test('aud defaults when token_uri is missing, uses token_uri when present', () => {
  assert.equal(claims(KEY, { subject: '' }, 1).aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims({ ...KEY, token_uri: 'https://example.test/token' }, { subject: '' }, 1).aud, 'https://example.test/token');
});
