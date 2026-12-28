import { APP_CONFIG } from '../config/appConfig';

export type StorageStoreName =
  | 'accounts'
  | 'licensing'
  | 'financial_vault'
  | 'preferences'
  | 'migrations';

export const ALL_STORES: StorageStoreName[] = [
  'accounts',
  'licensing',
  'financial_vault',
  'preferences',
  'migrations',
];

export interface MigrationRecord {
  id: string;
  version: number;
  name: string;
  appliedAt: string;
}

export interface StorageDriver {
  readonly driverName: 'indexeddb' | 'memory' | 'capacitor-sqlite' | 'tauri-sqlite';
  init(): Promise<void>;
  get<T>(store: StorageStoreName, key: string): Promise<T | null>;
  put<T>(store: StorageStoreName, key: string, value: T): Promise<void>;
  delete(store: StorageStoreName, key: string): Promise<void>;
  getAll<T>(store: StorageStoreName): Promise<Array<{ key: string; value: T }>>;
  clearStore(store: StorageStoreName): Promise<void>;
}

/**
 * Browser / Capacitor WebView / Tauri WebView persistent IndexedDB driver.
 * Stores accounts & licensing in separate object stores from encrypted financial_vault records.
 */
export class IndexedDbStorageDriver implements StorageDriver {
  readonly driverName = 'indexeddb' as const;
  private db: IDBDatabase | null = null;
  private readonly dbName: string;
  private readonly dbVersion: number;

  constructor(dbName: string = APP_CONFIG.dbName, dbVersion: number = APP_CONFIG.dbVersion) {
    this.dbName = dbName;
    this.dbVersion = dbVersion;
  }

  async init(): Promise<void> {
    if (this.db) return;
    if (typeof indexedDB === 'undefined') {
      throw new Error('IndexedDB is not available in this runtime.');
    }

    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);

      request.onupgradeneeded = () => {
        const database = request.result;
        for (const store of ALL_STORES) {
          if (!database.objectStoreNames.contains(store)) {
            database.createObjectStore(store);
          }
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
    });
  }

  private async ensureDb(): Promise<IDBDatabase> {
    if (!this.db) {
      await this.init();
    }
    if (!this.db) {
      throw new Error('Storage database failed to initialize.');
    }
    return this.db;
  }

  async get<T>(store: StorageStoreName, key: string): Promise<T | null> {
    const db = await this.ensureDb();
    return new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const objectStore = tx.objectStore(store);
      const req = objectStore.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error(`Failed reading ${store}:${key}`));
    });
  }

  async put<T>(store: StorageStoreName, key: string, value: T): Promise<void> {
    const db = await this.ensureDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const objectStore = tx.objectStore(store);
      const req = objectStore.put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error(`Failed writing ${store}:${key}`));
    });
  }

  async delete(store: StorageStoreName, key: string): Promise<void> {
    const db = await this.ensureDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const objectStore = tx.objectStore(store);
      const req = objectStore.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error(`Failed deleting ${store}:${key}`));
    });
  }

  async getAll<T>(store: StorageStoreName): Promise<Array<{ key: string; value: T }>> {
    const db = await this.ensureDb();
    return new Promise<Array<{ key: string; value: T }>>((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const objectStore = tx.objectStore(store);
      const results: Array<{ key: string; value: T }> = [];
      const cursorReq = objectStore.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          results.push({ key: String(cursor.key), value: cursor.value as T });
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error ?? new Error(`Failed scanning ${store}`));
    });
  }

  async clearStore(store: StorageStoreName): Promise<void> {
    const db = await this.ensureDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error(`Failed clearing ${store}`));
    });
  }
}

/**
 * Deterministic in-memory storage driver used in automated tests and SSR-safe environments.
 */
export class MemoryStorageDriver implements StorageDriver {
  readonly driverName = 'memory' as const;
  private stores = new Map<StorageStoreName, Map<string, unknown>>();

  async init(): Promise<void> {
    for (const name of ALL_STORES) {
      if (!this.stores.has(name)) {
        this.stores.set(name, new Map());
      }
    }
  }

  private getMap(store: StorageStoreName): Map<string, unknown> {
    let map = this.stores.get(store);
    if (!map) {
      map = new Map();
      this.stores.set(store, map);
    }
    return map;
  }

  async get<T>(store: StorageStoreName, key: string): Promise<T | null> {
    const val = this.getMap(store).get(key);
    return val === undefined ? null : (structuredClone(val) as T);
  }

  async put<T>(store: StorageStoreName, key: string, value: T): Promise<void> {
    this.getMap(store).set(key, structuredClone(value));
  }

  async delete(store: StorageStoreName, key: string): Promise<void> {
    this.getMap(store).delete(key);
  }

  async getAll<T>(store: StorageStoreName): Promise<Array<{ key: string; value: T }>> {
    const entries: Array<{ key: string; value: T }> = [];
    for (const [key, value] of this.getMap(store).entries()) {
      entries.push({ key, value: structuredClone(value) as T });
    }
    return entries;
  }

  async clearStore(store: StorageStoreName): Promise<void> {
    this.getMap(store).clear();
  }
}
