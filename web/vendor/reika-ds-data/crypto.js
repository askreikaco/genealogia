const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ITERATIONS = 210000;
const EXPORT_MAGIC = enc.encode('RDX1');
const SALT_LEN = 16;
const IV_LEN = 12;
const EXPORT_HEADER = EXPORT_MAGIC.length + SALT_LEN + IV_LEN;
export function randomBytes(n) {
    return crypto.getRandomValues(new Uint8Array(n));
}
/** Non-extractable AES-GCM 256 key. Only the CryptoKey handle is ever stored. */
export function generateKey() {
    return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Encrypts a JSON value with a fresh random IV. `aad` binds the ciphertext to its slot. */
export async function seal(key, value, aad) {
    const iv = randomBytes(IV_LEN);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(value)));
    return { iv, ct };
}
export async function open(key, sealed, aad) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv, additionalData: enc.encode(aad) }, key, sealed.ct);
    return JSON.parse(dec.decode(pt));
}
export async function sha256Hex(text) {
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
function deriveExportKey(passphrase, salt, usages) {
    return crypto.subtle
        .importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
        .then((base) => crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, usages));
}
/** Layout: "RDX1" | salt(16) | iv(12) | AES-GCM ciphertext. */
export async function encryptExport(payload, passphrase) {
    const salt = randomBytes(SALT_LEN);
    const iv = randomBytes(IV_LEN);
    const key = await deriveExportKey(passphrase, salt, ['encrypt']);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: EXPORT_MAGIC }, key, enc.encode(JSON.stringify(payload))));
    const out = new Uint8Array(EXPORT_HEADER + ct.length);
    out.set(EXPORT_MAGIC, 0);
    out.set(salt, EXPORT_MAGIC.length);
    out.set(iv, EXPORT_MAGIC.length + SALT_LEN);
    out.set(ct, EXPORT_HEADER);
    return out;
}
/** Decrypts an export made by Store.exportEncrypted. Throws on a wrong passphrase or damaged blob. */
export async function decryptExport(blob, passphrase) {
    if (blob.length <= EXPORT_HEADER)
        throw new Error('not a reika-data export');
    for (let i = 0; i < EXPORT_MAGIC.length; i++) {
        if (blob[i] !== EXPORT_MAGIC[i])
            throw new Error('not a reika-data export');
    }
    const salt = blob.slice(EXPORT_MAGIC.length, EXPORT_MAGIC.length + SALT_LEN);
    const iv = blob.slice(EXPORT_MAGIC.length + SALT_LEN, EXPORT_HEADER);
    const ct = blob.slice(EXPORT_HEADER);
    const key = await deriveExportKey(passphrase, salt, ['decrypt']);
    let pt;
    try {
        pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: EXPORT_MAGIC }, key, ct);
    }
    catch {
        throw new Error('wrong passphrase or damaged export');
    }
    return JSON.parse(dec.decode(pt));
}
