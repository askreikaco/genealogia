import { encryptExport, generateKey, open, seal, sha256Hex } from './crypto.js';
import { META, OUTBOX, colStore, deleteDb, openDb, reqP, txDone } from './idb.js';
const DAY_MS = 24 * 60 * 60 * 1000;
const RESERVED = new Set([OUTBOX, META]);
const recordAad = (coll, id) => `col\u0000${coll}\u0000${id}`;
const outboxAad = (opId) => `outbox\u0000${opId}`;
function validateOptions(o) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(o.name))
        throw new Error('name must be lowercase letters, digits, dashes');
    if (!o.userId)
        throw new Error('userId is required');
    if (!Number.isInteger(o.schemaVersion) || o.schemaVersion < 1) {
        throw new Error('schemaVersion must be an integer >= 1');
    }
    if (!Array.isArray(o.collections) || o.collections.length === 0) {
        throw new Error('collections must be a non-empty array');
    }
    for (const c of o.collections) {
        if (!c || RESERVED.has(c))
            throw new Error(`invalid collection name "${c}"`);
    }
    if (new Set(o.collections).size !== o.collections.length)
        throw new Error('duplicate collection names');
}
async function loadOrCreateKey(db) {
    const existing = await reqP(db.transaction(META, 'readonly').objectStore(META).get('key'));
    if (existing)
        return existing;
    const key = await generateKey();
    const tx = db.transaction(META, 'readwrite');
    const meta = tx.objectStore(META);
    let won = true;
    // A second tab may race us; the loser's ConstraintError is swallowed, not allowed to abort.
    const keyReq = meta.add(key, 'key');
    keyReq.onerror = (ev) => {
        ev.preventDefault();
        won = false;
    };
    const createdReq = meta.add(Date.now(), 'createdAt');
    createdReq.onerror = (ev) => ev.preventDefault();
    await txDone(tx);
    if (won)
        return key;
    return (await reqP(db.transaction(META, 'readonly').objectStore(META).get('key')));
}
export async function createStore(options) {
    validateOptions(options);
    const dbName = `reika-data:${options.name}:${await sha256Hex(options.userId)}`;
    const db = await openDb(dbName, options.schemaVersion, options.collections);
    for (const c of options.collections) {
        if (!db.objectStoreNames.contains(colStore(c))) {
            db.close();
            throw new Error(`collection "${c}" is missing from the database; bump schemaVersion`);
        }
    }
    db.onversionchange = () => db.close();
    const key = await loadOrCreateKey(db);
    return new StoreImpl(options, dbName, db, key);
}
class StoreImpl {
    options;
    dbName;
    db;
    key;
    closed = false;
    chain = Promise.resolve();
    collections;
    constructor(options, dbName, db, key) {
        this.options = options;
        this.dbName = dbName;
        this.db = db;
        this.key = key;
        this.collections = new Set(options.collections);
    }
    /** Serializes read-then-write operations within this store instance. */
    exclusive(fn) {
        const run = this.chain.then(fn, fn);
        this.chain = run.catch(() => undefined);
        return run;
    }
    live() {
        if (this.closed)
            throw new Error('store is closed (wiped, revoked or closed); create a new store');
        return this.db;
    }
    coll(coll) {
        if (!this.collections.has(coll))
            throw new Error(`unknown collection "${coll}"`);
        return colStore(coll);
    }
    async get(coll, id) {
        const db = this.live();
        const store = this.coll(coll);
        const row = (await reqP(db.transaction(store, 'readonly').objectStore(store).get(id)));
        if (!row)
            return undefined;
        return (await open(this.key, row, recordAad(coll, id)));
    }
    async list(coll) {
        const db = this.live();
        const store = this.coll(coll);
        const rows = (await reqP(db.transaction(store, 'readonly').objectStore(store).getAll()));
        const out = [];
        for (const row of rows)
            out.push((await open(this.key, row, recordAad(coll, row.id))));
        return out;
    }
    async put(coll, record) {
        this.live();
        const store = this.coll(coll);
        if (typeof record.id !== 'string' || record.id === '')
            throw new Error('record.id must be a non-empty string');
        return this.exclusive(async () => {
            const db = this.live();
            const stored = { ...record, id: record.id, updatedAt: Date.now() };
            const row = { id: stored.id, updatedAt: stored.updatedAt, ...(await seal(this.key, stored, recordAad(coll, stored.id))) };
            const opId = crypto.randomUUID();
            const outRow = await this.sealOp(opId, stored.updatedAt, { coll, op: 'put', record: stored });
            const tx = db.transaction([store, OUTBOX], 'readwrite');
            tx.objectStore(store).put(row, stored.id);
            tx.objectStore(OUTBOX).add(outRow);
            await txDone(tx);
            return stored;
        });
    }
    async delete(coll, id) {
        this.live();
        const store = this.coll(coll);
        if (typeof id !== 'string' || id === '')
            throw new Error('id must be a non-empty string');
        return this.exclusive(async () => {
            const db = this.live();
            const ts = Date.now();
            const opId = crypto.randomUUID();
            const outRow = await this.sealOp(opId, ts, { coll, op: 'delete', record: { id, updatedAt: ts } });
            const tx = db.transaction([store, OUTBOX], 'readwrite');
            tx.objectStore(store).delete(id);
            tx.objectStore(OUTBOX).add(outRow);
            await txDone(tx);
        });
    }
    async outbox() {
        const db = this.live();
        const rows = (await reqP(db.transaction(OUTBOX, 'readonly').objectStore(OUTBOX).getAll()));
        const out = [];
        for (const row of rows) {
            const p = (await open(this.key, row, outboxAad(row.id)));
            out.push({ id: row.id, coll: p.coll, op: p.op, record: p.record, ts: row.ts });
        }
        return out;
    }
    async ackOutbox(ids) {
        this.live();
        const want = new Set(ids);
        return this.exclusive(async () => {
            const db = this.live();
            const read = db.transaction(OUTBOX, 'readonly');
            const outbox = read.objectStore(OUTBOX);
            const keysReq = outbox.getAllKeys();
            const rowsReq = outbox.getAll();
            await txDone(read);
            const keys = keysReq.result;
            const rows = rowsReq.result;
            const doomed = keys.filter((_, i) => want.has(rows[i].id));
            if (doomed.length === 0)
                return 0;
            const write = db.transaction(OUTBOX, 'readwrite');
            for (const k of doomed)
                write.objectStore(OUTBOX).delete(k);
            await txDone(write);
            return doomed.length;
        });
    }
    async applyRemote(coll, records) {
        this.live();
        const store = this.coll(coll);
        for (const r of records) {
            if (typeof r.id !== 'string' || r.id === '' || typeof r.updatedAt !== 'number' || !Number.isFinite(r.updatedAt)) {
                throw new Error('remote records need a string id and a numeric updatedAt');
            }
        }
        return this.exclusive(async () => {
            const db = this.live();
            // Keep the newest copy per id within the batch.
            const latest = new Map();
            for (const r of records) {
                const prev = latest.get(r.id);
                if (!prev || r.updatedAt >= prev.updatedAt)
                    latest.set(r.id, r);
            }
            const read = db.transaction(store, 'readonly').objectStore(store);
            const keysReq = read.getAllKeys();
            const rowsReq = read.getAll();
            await txDone(read.transaction);
            const localAt = new Map();
            keysReq.result.forEach((k, i) => localAt.set(String(k), rowsReq.result[i].updatedAt));
            const writes = [];
            for (const r of latest.values()) {
                const cur = localAt.get(r.id);
                if (cur !== undefined && cur >= r.updatedAt)
                    continue; // local is newer or equal: keep local
                writes.push({ id: r.id, updatedAt: r.updatedAt, ...(await seal(this.key, r, recordAad(coll, r.id))) });
            }
            if (writes.length > 0) {
                const tx = db.transaction(store, 'readwrite');
                for (const w of writes)
                    tx.objectStore(store).put(w, w.id);
                await txDone(tx);
            }
            return { applied: writes.length, skipped: records.length - writes.length };
        });
    }
    async lastSyncAt() {
        const db = this.live();
        const v = await reqP(db.transaction(META, 'readonly').objectStore(META).get('lastSyncAt'));
        return typeof v === 'number' ? v : null;
    }
    async markSynced(at = Date.now()) {
        const db = this.live();
        const tx = db.transaction(META, 'readwrite');
        tx.objectStore(META).put(at, 'lastSyncAt');
        await txDone(tx);
    }
    async checkExpiry(opts = {}) {
        const maxDays = opts.maxOfflineDays ?? 14;
        if (!(maxDays > 0) || !Number.isFinite(maxDays))
            throw new Error('maxOfflineDays must be a positive number');
        const db = this.live();
        const created = await reqP(db.transaction(META, 'readonly').objectStore(META).get('createdAt'));
        const base = (await this.lastSyncAt()) ?? (typeof created === 'number' ? created : 0);
        if (Date.now() - base <= maxDays * DAY_MS)
            return { expired: false };
        const unsent = (await this.outbox()).length;
        if (unsent === 0) {
            await this.wipe();
            return { expired: true, wiped: true };
        }
        return { expired: true, blocked: true, unsent };
    }
    async wipe() {
        this.closed = true;
        this.db.close();
        await deleteDb(this.dbName);
    }
    async signOut(opts = {}) {
        const unsent = (await this.outbox()).length;
        if (unsent > 0 && !opts.force)
            return { blocked: true, unsent };
        await this.wipe();
        return { wiped: true, discarded: opts.force ? unsent : 0 };
    }
    async onRevoked() {
        const discarded = (await this.outbox()).length;
        await this.wipe();
        return { discarded };
    }
    async exportEncrypted(passphrase) {
        if (!passphrase)
            throw new Error('passphrase is required');
        const collections = {};
        for (const c of [...this.options.collections].sort())
            collections[c] = await this.list(c);
        const payload = {
            format: 'reika-data-export',
            v: 1,
            store: this.options.name,
            schemaVersion: this.options.schemaVersion,
            exportedAt: Date.now(),
            collections,
            outbox: await this.outbox(),
        };
        return encryptExport(payload, passphrase);
    }
    close() {
        if (this.closed)
            return;
        this.closed = true;
        this.db.close();
    }
    async sealOp(opId, ts, payload) {
        return { id: opId, ts, ...(await seal(this.key, payload, outboxAad(opId))) };
    }
}
