// Firestore falso em memória, só com o que o projeto usa. Apenas para testes e para scripts/dev.mjs.

export function createFakeDb(seed = {}) {
  const store = new Map();
  const db = { reads: 0 };

  const put = (path, data, merge = false) => {
    store.set(path, { ...(merge ? store.get(path) : {}), ...structuredClone(data) });
  };
  for (const [collection, docs] of Object.entries(seed)) {
    for (const [id, data] of Object.entries(docs)) put(`${collection}/${id}`, data);
  }

  const snapshot = (path) => {
    const data = store.get(path);
    return { exists: data !== undefined, id: path.split('/').at(-1), data: () => (data === undefined ? undefined : structuredClone(data)), ref: docRef(path) };
  };
  const listDirect = (collectionPath) => {
    const depth = collectionPath.split('/').length + 1;
    return [...store.keys()].filter(path => path.startsWith(collectionPath + '/') && path.split('/').length === depth).sort().map(snapshot);
  };

  function docRef(path) {
    const segments = path.split('/');
    return {
      id: segments.at(-1), path,
      get parent() { return collectionRef(segments.slice(0, -1).join('/')); },
      async get() { db.reads++; return snapshot(path); },
      async set(data, options) { put(path, data, Boolean(options?.merge)); },
      async update(data) {
        if (!store.has(path)) throw new Error('NOT_FOUND: ' + path);
        put(path, data, true);
      },
      collection: name => collectionRef(`${path}/${name}`)
    };
  }
  function collectionRef(path) {
    const segments = path.split('/');
    return {
      id: segments.at(-1), path,
      get parent() { return segments.length > 1 ? docRef(segments.slice(0, -1).join('/')) : null; },
      doc: id => docRef(`${path}/${id}`),
      async get() { db.reads++; const docs = listDirect(path); return { docs, empty: docs.length === 0, size: docs.length }; }
    };
  }

  db.commits = 0; db.maxBatch = 0;
  db.batch = () => {
    const operations = [];
    return {
      set: (ref, data, options) => { operations.push([ref, data, options]); },
      async commit() { db.commits++; db.maxBatch = Math.max(db.maxBatch, operations.length); for (const [ref, data, options] of operations) await ref.set(data, options); }
    };
  };
  db.collection = name => collectionRef(name);
  db.collectionGroup = name => ({
    async get() {
      db.reads++;
      const docs = [...store.keys()].filter(path => { const s = path.split('/'); return s.length % 2 === 0 && s.at(-2) === name; }).sort().map(snapshot);
      return { docs, empty: docs.length === 0, size: docs.length };
    }
  });
  db.runTransaction = async fn => fn({
    get: ref => ref.get(),
    set: (ref, data, options) => ref.set(data, options),
    update: (ref, data) => ref.update(data)
  });
  db.dump = () => Object.fromEntries([...store].map(([path, data]) => [path, structuredClone(data)]));
  return db;
}
