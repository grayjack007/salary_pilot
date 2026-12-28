import type { MigrationRecord, StorageDriver } from './storageDriver';
import { IndexedDbStorageDriver } from './storageDriver';
import type {
  AccountRecord,
  EncryptedVaultRecord,
  LicenseRecord,
  UserUiPreferences,
} from '../types/domain';

interface MigrationStep {
  version: number;
  name: string;
  up: (driver: StorageDriver) => Promise<void>;
}

const MIGRATIONS: MigrationStep[] = [
  {
    version: 1,
    name: 'initial_separated_stores_and_ui_defaults',
    up: async (driver) => {
      const existingPrefs = await driver.get<UserUiPreferences>('preferences', 'ui_preferences');
      if (!existingPrefs) {
        await driver.put<UserUiPreferences>('preferences', 'ui_preferences', {
          theme: 'system',
          platformOverride: 'auto',
          autoLockMinutes: 5,
        });
      }
    },
  },
];

export async function runMigrations(driver: StorageDriver): Promise<MigrationRecord[]> {
  await driver.init();
  const applied = await driver.getAll<MigrationRecord>('migrations');
  const appliedVersions = new Set(applied.map((item) => item.value.version));

  for (const step of MIGRATIONS) {
    if (!appliedVersions.has(step.version)) {
      await step.up(driver);
      const record: MigrationRecord = {
        id: `v${step.version}`,
        version: step.version,
        name: step.name,
        appliedAt: new Date().toISOString(),
      };
      await driver.put('migrations', record.id, record);
    }
  }

  const finalRecords = await driver.getAll<MigrationRecord>('migrations');
  return finalRecords.map((r) => r.value).sort((a, b) => a.version - b.version);
}

/**
 * Repository boundary enforcing separation between:
 * - `accounts` (credentials & key wrappers)
 * - `licensing` (tier & commercial license metadata)
 * - `financial_vault` (AES-256-GCM encrypted employee profile & salary records)
 */
export class SalaryPilotDatabase {
  private readonly driver: StorageDriver;
  private initialized = false;

  constructor(driver?: StorageDriver) {
    this.driver = driver ?? new IndexedDbStorageDriver();
  }

  async ensureReady(): Promise<void> {
    if (this.initialized) return;
    await runMigrations(this.driver);
    this.initialized = true;
  }

  getDriverName(): string {
    return this.driver.driverName;
  }

  // ---- Accounts store ----
  async getAccountById(accountId: string): Promise<AccountRecord | null> {
    await this.ensureReady();
    return this.driver.get<AccountRecord>('accounts', accountId);
  }

  async getAccountByEmail(email: string): Promise<AccountRecord | null> {
    await this.ensureReady();
    const normalized = email.trim().toLowerCase();
    const all = await this.driver.getAll<AccountRecord>('accounts');
    const match = all.find((entry) => entry.value.email.toLowerCase() === normalized);
    return match ? match.value : null;
  }

  async listAccounts(): Promise<AccountRecord[]> {
    await this.ensureReady();
    const all = await this.driver.getAll<AccountRecord>('accounts');
    return all.map((entry) => entry.value);
  }

  async saveAccount(account: AccountRecord): Promise<void> {
    await this.ensureReady();
    await this.driver.put('accounts', account.id, account);
  }

  async deleteAccount(accountId: string): Promise<void> {
    await this.ensureReady();
    await this.driver.delete('accounts', accountId);
    await this.driver.delete('licensing', accountId);
    await this.driver.delete('financial_vault', accountId);
  }

  // ---- Licensing store (isolated from financial records) ----
  async getLicense(accountId: string): Promise<LicenseRecord | null> {
    await this.ensureReady();
    return this.driver.get<LicenseRecord>('licensing', accountId);
  }

  async saveLicense(license: LicenseRecord): Promise<void> {
    await this.ensureReady();
    await this.driver.put('licensing', license.accountId, license);
  }

  async getSystemLicensingMeta<T>(key: string): Promise<T | null> {
    await this.ensureReady();
    return this.driver.get<T>('licensing', `_sys:${key}`);
  }

  async saveSystemLicensingMeta<T>(key: string, value: T): Promise<void> {
    await this.ensureReady();
    await this.driver.put('licensing', `_sys:${key}`, value);
  }

  // ---- Encrypted Financial Vault store ----
  async getEncryptedVault(accountId: string): Promise<EncryptedVaultRecord | null> {
    await this.ensureReady();
    return this.driver.get<EncryptedVaultRecord>('financial_vault', accountId);
  }

  async saveEncryptedVault(record: EncryptedVaultRecord): Promise<void> {
    await this.ensureReady();
    await this.driver.put('financial_vault', record.accountId, record);
  }

  // ---- UI Preferences ----
  async getUiPreferences(): Promise<UserUiPreferences> {
    await this.ensureReady();
    const prefs = await this.driver.get<UserUiPreferences>('preferences', 'ui_preferences');
    return (
      prefs ?? {
        theme: 'system',
        platformOverride: 'auto',
        autoLockMinutes: 5,
      }
    );
  }

  async saveUiPreferences(prefs: UserUiPreferences): Promise<void> {
    await this.ensureReady();
    await this.driver.put('preferences', 'ui_preferences', prefs);
  }

  async getMigrations(): Promise<MigrationRecord[]> {
    await this.ensureReady();
    const all = await this.driver.getAll<MigrationRecord>('migrations');
    return all.map((r) => r.value).sort((a, b) => a.version - b.version);
  }
}

export const appDatabase = new SalaryPilotDatabase();
