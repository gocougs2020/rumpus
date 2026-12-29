import type { PackedTake } from './recording';

const NAME = 'rumpus-training', TAKES = 'takes';

/**
 * Keeps recordings in this browser until they are downloaded and deleted, so that a reload loses nothing.
 * They are far too big for the storage that settings use.
 */
export class TakeStore {
  /** Everything recorded so far, oldest first. */
  takes: PackedTake[] = [];
  /** This browser won't keep them, as in a private window or when it is full. They are only here until the page closes. */
  fleeting = false;
  private db: IDBDatabase | null = null;

  async open() {
    if (this.db || this.fleeting) return;
    try {
      this.db = await new Promise<IDBDatabase>((done, fail) => {
        const ask = indexedDB.open(NAME, 1);
        ask.onupgradeneeded = () => { ask.result.createObjectStore(TAKES, { keyPath: 'id' }); };
        ask.onsuccess = () => done(ask.result); ask.onerror = ask.onblocked = () => fail(ask.error);
      });
      const kept = await this.ask<PackedTake[]>('readonly', (s) => s.getAll() as IDBRequest<PackedTake[]>);
      this.takes = [...kept, ...this.takes].sort((a, b) => (a.made < b.made ? -1 : 1));
    } catch { this.db = null; this.fleeting = true; }
  }
  async add(take: PackedTake) {
    this.takes.push(take);
    if (!this.db) return;
    try { await this.ask('readwrite', (s) => s.put(take)); } catch { this.fleeting = true; }
  }
  /** @throws when this browser wouldn't delete them, and then they are all still here. */
  async remove(ids: string[]) {
    if (this.db) await Promise.all(ids.map((id) => this.ask('readwrite', (s) => s.delete(id))));
    this.takes = this.takes.filter((t) => !ids.includes(t.id));
  }
  private ask<T>(how: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>) {
    return new Promise<T>((done, fail) => {
      const go = this.db!.transaction(TAKES, how), r = what(go.objectStore(TAKES));
      go.oncomplete = () => done(r.result); go.onerror = go.onabort = () => fail(go.error);
    });
  }
}
