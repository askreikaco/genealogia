// Server identity (federation F0): one Ed25519 key pair per server, kept in server_keys (migrations/048).
// Created lazily, the first time anything asks for the public key (server start, or the first /.well-known/giapha):
// the insert is "on conflict do nothing", so two processes that start together end up with one key, and both read it back.
// The private key never leaves the database: publicKeyPem() reads the public column; signingKey() is the only reader of
// the private one, and it returns a key object for fed-sign.js (never the PEM text, never a response).
'use strict';
const crypto = require('crypto');

async function publicKeyPem(pool) {
  const have = await pool.query('select public_key from server_keys where id = 1');
  if (have.rows[0]) return have.rows[0].public_key;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  await pool.query('insert into server_keys (id, public_key, private_key) values (1, $1, $2) on conflict (id) do nothing',
    [publicKey.export({ type: 'spki', format: 'pem' }), privateKey.export({ type: 'pkcs8', format: 'pem' })]);
  const { rows } = await pool.query('select public_key from server_keys where id = 1');
  return rows[0].public_key;
}

// The private key object for signing (federation feed). Creates the pair first when it does not exist yet.
async function signingKey(pool) {
  await publicKeyPem(pool);
  const { rows } = await pool.query('select private_key from server_keys where id = 1');
  return crypto.createPrivateKey(rows[0].private_key);
}

module.exports = { publicKeyPem, signingKey };
