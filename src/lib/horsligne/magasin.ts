/** Petit magasin clé → valeur. Une version en mémoire (tests, navigation privée sans IndexedDB) et une version IndexedDB. */
export interface Magasin<T> {
  lire(cle: string): Promise<T | undefined>;
  ecrire(cle: string, valeur: T): Promise<void>;
  supprimer(cle: string): Promise<void>;
  tout(): Promise<T[]>;
  vider(): Promise<void>;
}

export class MagasinMemoire<T> implements Magasin<T> {
  private m = new Map<string, T>();
  async lire(cle: string) { return this.m.get(cle); }
  async ecrire(cle: string, v: T) { this.m.set(cle, v); }
  async supprimer(cle: string) { this.m.delete(cle); }
  async tout() { return [...this.m.values()]; }
  async vider() { this.m.clear(); }
}

const NOM_BASE = 'gda-hors-ligne';
let ouverture: Promise<IDBDatabase> | null = null;
function ouvrir(): Promise<IDBDatabase> {
  ouverture ??= new Promise((ok, ko) => {
    const r = indexedDB.open(NOM_BASE, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('cache', { keyPath: 'cle' }); r.result.createObjectStore('file', { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  return ouverture;
}
function demande<R>(store: 'cache' | 'file', mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  return ouvrir().then((db) => new Promise<R>((ok, ko) => {
    const r = f(db.transaction(store, mode).objectStore(store));
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  }));
}

/** IndexedDB si disponible, sinon mémoire : l'appli marche, mais sans conservation hors connexion. */
export function magasinIdb<T extends object>(store: 'cache' | 'file', champCle: keyof T & string): Magasin<T> {
  if (typeof indexedDB === 'undefined') return new MagasinMemoire<T>();
  return {
    lire: (cle) => demande<T | undefined>(store, 'readonly', (s) => s.get(cle)),
    ecrire: async (_cle, v) => { await demande(store, 'readwrite', (s) => s.put({ ...v, [champCle]: _cle })); },
    supprimer: async (cle) => { await demande(store, 'readwrite', (s) => s.delete(cle)); },
    tout: () => demande<T[]>(store, 'readonly', (s) => s.getAll()),
    vider: async () => { await demande(store, 'readwrite', (s) => s.clear()); },
  };
}
