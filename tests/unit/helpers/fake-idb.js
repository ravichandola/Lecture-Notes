/**
 * A small in-memory IndexedDB for the `lecture-notes` database: compound primary keys, key ranges, key cursors,
 * get/getAll/put/delete, and transactions that complete once every request (and those they start) has finished.
 * Enough for platform/storage/history.ts; not a general IndexedDB.
 */
function compare(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const c = compare(a[i], b[i]);
      if (c) return c;
    }
    return a.length - b.length;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

class Range {
  constructor(lower, upper) {
    this.lower = lower;
    this.upper = upper;
  }
  includes(key) {
    return (
      (this.lower === undefined || compare(key, this.lower) >= 0) &&
      (this.upper === undefined || compare(key, this.upper) <= 0)
    );
  }
}

export function installFakeIndexedDB() {
  const stores = new Map();
  globalThis.IDBKeyRange = {
    bound: (lower, upper) => new Range(lower, upper),
    only: value => new Range(value, value),
    upperBound: upper => new Range(undefined, upper),
  };
  const matches = (query, key) =>
    query === undefined || (query instanceof Range ? query.includes(key) : compare(query, key) === 0);

  function objectStore(name, tx) {
    const data = stores.get(name);
    const keyOf = record =>
      Array.isArray(data.keyPath) ? data.keyPath.map(path => record[path]) : record[data.keyPath];
    const sorted = () => [...data.rows.values()].sort((a, b) => compare(a.key, b.key));
    function request(compute) {
      const req = {result: undefined, error: null, onsuccess: null, onerror: null};
      tx.pending++;
      queueMicrotask(() => {
        req.result = compute();
        req.onsuccess?.({target: req});
        tx.settle();
      });
      return req;
    }
    function keyCursor(rows) {
      const req = {result: null, onsuccess: null, onerror: null};
      let index = 0;
      tx.pending++;
      const step = () => {
        const row = rows[index];
        req.result = row
          ? {
              primaryKey: row.key,
              key: row.key,
              value: row.value,
              continue: () => {
                index++;
                queueMicrotask(step);
              },
              delete: () => data.rows.delete(JSON.stringify(row.key)),
            }
          : null;
        req.onsuccess?.({target: req});
        if (!row) tx.settle();
      };
      queueMicrotask(step);
      return req;
    }
    return {
      get: key => request(() => data.rows.get(JSON.stringify(key))?.value),
      getAll: query =>
        request(() =>
          sorted()
            .filter(row => matches(query, row.key))
            .map(row => row.value),
        ),
      put: value =>
        request(() => {
          data.rows.set(JSON.stringify(keyOf(value)), {key: keyOf(value), value: structuredClone(value)});
        }),
      delete: key =>
        request(() => {
          data.rows.delete(JSON.stringify(key));
        }),
      openKeyCursor: query => keyCursor(sorted().filter(row => matches(query, row.key))),
      openCursor: query => keyCursor(sorted().filter(row => matches(query, row.key))),
      index: indexName => {
        const path = data.indexes.get(indexName);
        const byIndex = query => sorted().filter(row => matches(query, row.value[path]));
        return {
          getAll: query => request(() => byIndex(query).map(row => row.value)),
          openKeyCursor: query => keyCursor(byIndex(query)),
          openCursor: query => keyCursor(byIndex(query)),
        };
      },
      createIndex: (indexName, path) => {
        data.indexes.set(indexName, path);
      },
    };
  }

  function transaction() {
    const tx = {
      pending: 0,
      done: false,
      error: null,
      oncomplete: null,
      onabort: null,
      objectStore: name => objectStore(name, tx),
      settle() {
        tx.pending--;
        queueMicrotask(() => {
          if (tx.pending === 0 && !tx.done) {
            tx.done = true;
            tx.oncomplete?.();
          }
        });
      },
    };
    // A transaction with no requests still completes.
    tx.pending++;
    queueMicrotask(() => tx.settle());
    return tx;
  }

  const db = {
    transaction: () => transaction(),
    createObjectStore(name, {keyPath}) {
      stores.set(name, {keyPath, rows: new Map(), indexes: new Map()});
      return objectStore(name, {pending: 0, settle() {}});
    },
  };

  globalThis.indexedDB = {
    open() {
      const req = {result: db, onupgradeneeded: null, onsuccess: null, onerror: null};
      queueMicrotask(() => {
        if (!stores.size) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };

  return {stores};
}
