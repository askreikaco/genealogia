export const OUTBOX = 'outbox';
export const META = 'meta';
export const colStore = (coll) => `col:${coll}`;
export function reqP(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
export function txDone(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
    });
}
export function openDb(name, version, collections) {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(name, version);
        req.onupgradeneeded = () => {
            const db = req.result;
            for (const c of collections) {
                if (!db.objectStoreNames.contains(colStore(c)))
                    db.createObjectStore(colStore(c));
            }
            if (!db.objectStoreNames.contains(OUTBOX)) {
                const outbox = db.createObjectStore(OUTBOX, { autoIncrement: true });
                outbox.createIndex('id', 'id', { unique: true });
            }
            if (!db.objectStoreNames.contains(META))
                db.createObjectStore(META);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
export function deleteDb(name) {
    return new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}
