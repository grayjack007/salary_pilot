import {
  ALL_STORES,
  type StorageDriver,
  type StorageStoreName,
} from './storageDriver';

/**
 * Parameterized SQL executor contract satisfied by:
 * - Capacitor `@capacitor-community/sqlite` wrapper
 * - Tauri 2 `@tauri-apps/plugin-sql` SQLite wrapper
 * - Node/in-memory SQLite test doubles
 */
export interface NativeSqlExecutor {
  execute(sql: string, params?: unknown[]): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

const STORE_TABLE_MAP: Record<StorageStoreName, string> = {
  accounts: 'sp_accounts',
  licensing: 'sp_licensing',
  financial_vault: 'sp_financial_vault',
  preferences: 'sp_preferences',
  migrations: 'sp_migrations',
};

function resolveTableName(store: StorageStoreName): string {
  const table = STORE_TABLE_MAP[store];
  if (!table) {
    throw new Error(`Invalid storage store: ${String(store)}`);
  }
  return table;
}

/**
 * StorageDriver implementation backed by native SQLite on Android/iOS (Capacitor)
 * and Windows desktop (Tauri 2). Enforces separated tables and parameterized SQL.
 */
export class SqliteBridgeStorageDriver implements StorageDriver {
  readonly driverName: 'capacitor-sqlite' | 'tauri-sqlite';
  private readonly executor: NativeSqlExecutor;
  private initialized = false;

  constructor(
    driverName: 'capacitor-sqlite' | 'tauri-sqlite',
    executor: NativeSqlExecutor
  ) {
    this.driverName = driverName;
    this.executor = executor;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    for (const store of ALL_STORES) {
      const table = resolveTableName(store);
      await this.executor.execute(
        `CREATE TABLE IF NOT EXISTS ${table} (
          record_key TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      );
    }
    this.initialized = true;
  }

  async get<T>(store: StorageStoreName, key: string): Promise<T | null> {
    await this.init();
    const table = resolveTableName(store);
    const rows = await this.executor.query<{ payload_json: string }>(
      `SELECT payload_json FROM ${table} WHERE record_key = ? LIMIT 1`,
      [key]
    );
    if (!rows || rows.length === 0) {
      return null;
    }
    return JSON.parse(rows[0].payload_json) as T;
  }

  async put<T>(store: StorageStoreName, key: string, value: T): Promise<void> {
    await this.init();
    const table = resolveTableName(store);
    const json = JSON.stringify(value);
    const updatedAt = new Date().toISOString();
    await this.executor.execute(
      `INSERT INTO ${table} (record_key, payload_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(record_key) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
      [key, json, updatedAt]
    );
  }

  async delete(store: StorageStoreName, key: string): Promise<void> {
    await this.init();
    const table = resolveTableName(store);
    await this.executor.execute(`DELETE FROM ${table} WHERE record_key = ?`, [key]);
  }

  async getAll<T>(store: StorageStoreName): Promise<Array<{ key: string; value: T }>> {
    await this.init();
    const table = resolveTableName(store);
    const rows = await this.executor.query<{ record_key: string; payload_json: string }>(
      `SELECT record_key, payload_json FROM ${table} ORDER BY record_key ASC`
    );
    return rows.map((row) => ({
      key: row.record_key,
      value: JSON.parse(row.payload_json) as T,
    }));
  }

  async clearStore(store: StorageStoreName): Promise<void> {
    await this.init();
    const table = resolveTableName(store);
    await this.executor.execute(`DELETE FROM ${table}`);
  }
}

export interface StorageMigrationReport {
  sourceDriver: StorageDriver['driverName'];
  targetDriver: StorageDriver['driverName'];
  migratedAt: string;
  countsByStore: Record<StorageStoreName, number>;
  encryptedVaultRecordsVerified: number;
  verifiedIntegrity: boolean;
}

/**
 * Migrates all isolated stores (`accounts`, `licensing`, `financial_vault`, `preferences`, `migrations`)
 * from `sourceDriver` (e.g. IndexedDB) to `targetDriver` (e.g. native SQLite) with full payload
 * verification and safe rollback of newly written target entries if any check fails.
 * Never mutates or deletes records from `sourceDriver`.
 */
export async function migrateStorageWithVerification(
  sourceDriver: StorageDriver,
  targetDriver: StorageDriver
): Promise<StorageMigrationReport> {
  await sourceDriver.init();
  await targetDriver.init();

  const countsByStore: Record<StorageStoreName, number> = {
    accounts: 0,
    licensing: 0,
    financial_vault: 0,
    preferences: 0,
    migrations: 0,
  };

  // Snapshot pre-existing target entries so failed migration restores prior state safely
  const targetSnapshots: Array<{
    store: StorageStoreName;
    key: string;
    previousValue: unknown | undefined;
  }> = [];
  let encryptedVaultRecordsVerified = 0;

  try {
    for (const store of ALL_STORES) {
      const entries = await sourceDriver.getAll<unknown>(store);
      countsByStore[store] = entries.length;
      const existingTargetEntries = await targetDriver.getAll<unknown>(store);
      const existingMap = new Map(existingTargetEntries.map((item) => [item.key, item.value]));

      for (const entry of entries) {
        targetSnapshots.push({
          store,
          key: entry.key,
          previousValue: existingMap.get(entry.key),
        });
        await targetDriver.put(store, entry.key, entry.value);
      }
    }

    // Verify 100% parity and encrypted vault integrity
    for (const store of ALL_STORES) {
      const sourceEntries = await sourceDriver.getAll<unknown>(store);
      const targetEntries = await targetDriver.getAll<unknown>(store);
      const targetMap = new Map(targetEntries.map((item) => [item.key, item.value]));

      for (const src of sourceEntries) {
        const dstVal = targetMap.get(src.key);
        if (dstVal === undefined) {
          throw new Error(`Migration verification missing ${store}:${src.key} in target store.`);
        }
        if (JSON.stringify(src.value) !== JSON.stringify(dstVal)) {
          throw new Error(`Migration verification checksum mismatch on ${store}:${src.key}.`);
        }

        if (store === 'financial_vault') {
          const rec = dstVal as { payload?: { algorithm?: string; iv?: string; ciphertext?: string } };
          if (
            !rec?.payload ||
            rec.payload.algorithm !== 'AES-GCM' ||
            typeof rec.payload.iv !== 'string' ||
            typeof rec.payload.ciphertext !== 'string'
          ) {
            throw new Error(`Encrypted vault payload invalid after migration for ${src.key}.`);
          }
          encryptedVaultRecordsVerified += 1;
        }
      }
    }

    return {
      sourceDriver: sourceDriver.driverName,
      targetDriver: targetDriver.driverName,
      migratedAt: new Date().toISOString(),
      countsByStore,
      encryptedVaultRecordsVerified,
      verifiedIntegrity: true,
    };
  } catch (err) {
    // Roll back written keys on target without touching sourceDriver
    for (const snap of targetSnapshots) {
      try {
        if (snap.previousValue === undefined) {
          await targetDriver.delete(snap.store, snap.key);
        } else {
          await targetDriver.put(snap.store, snap.key, snap.previousValue);
        }
      } catch {
        // Best-effort rollback cleanup
      }
    }
    throw err;
  }
}
