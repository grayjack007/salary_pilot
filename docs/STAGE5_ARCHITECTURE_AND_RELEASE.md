# SalaryPilot Ghana — Stage 5 Architecture, Security & Release Readiness

## 1. Storage & Database Architecture Evaluation
- **Current Web/Preview Runtime**: `IndexedDbStorageDriver` persists 5 strictly separated object stores (`accounts`, `licensing`, `financial_vault`, `preferences`, `migrations`). Sensitive profile, salary, payslip, attendance, overtime, bonus, deduction, and forecast snapshot records exist **only** as AES-256-GCM encrypted ciphertext blobs in `financial_vault`.
- **Native Target Runtime (Android, iOS, Windows)**: `SqliteBridgeStorageDriver` (`src/core/db/sqliteAdapter.ts`) maps those exact 5 isolated stores to parameterized SQLite tables (`sp_accounts`, `sp_licensing`, `sp_financial_vault`, `sp_preferences`, `sp_migrations`), plugging into `@capacitor-community/sqlite` (mobile) or `@tauri-apps/plugin-sql` (Windows).
- **Verified Migration Utility**: `migrateStorageWithVerification(sourceDriver, targetDriver)` migrates all stores non-destructively, verifies JSON checksum parity and `AES-GCM` vault envelope integrity across every record, and rolls back target writes if any verification fails—never deleting or mutating the source store.

## 2. Security Hardening Audit
1. **No Private Keys in Client**: Offline license verification uses ECDSA P-256 **public-key-only** JWK (`EMBEDDED_LICENSE_PUBLIC_KEY_JWK`). No private signing keys or payment gateway secrets (`PAYSTACK_SECRET_KEY`, etc.) exist in `src/`.
2. **Encrypted Backup Integrity**: `restoreEncryptedBackup` enforces strict envelope field checks (`algorithm === 'AES-GCM'`, valid `iv`, `ciphertext`, `salt`, `iterations`), AES-GCM tag integrity checks, and decrypted vault schema verification before writing any database record.
3. **Key Material Hygiene**: `App.tsx` zeroes `session.dekBytes.fill(0)` on lock, sign-out, inactivity timeout, and account deletion; `restoreEncryptedBackup` zeroes temporary DEK bytes on validation error.
4. **Offline Clock Tamper Protection**: Monotonic UTC checkpoint (`_sys:clock_checkpoint_ms` in isolated `licensing` store) detects backward clock rollbacks greater than 5 minutes.
5. **Vault Isolation & User Data Rights**: Licensing expiry, cancellation, revocation, or clock-tamper rejection **never** modifies `financial_vault`. Users retain full read, encrypted `.spgvault` export, readable `.json` export, and permanent deletion rights regardless of plan status.

## 3. Ghana Statutory Payroll Verification
- **SSNIT Employee (5.5%) & Employer (13%)** under National Pensions Act 766 with **official NPRA insurable ceilings** enforced (`GH₵61,000/month` for 2025; `GH₵69,000/month` effective 1 Jan 2026).
- **GRA Graduated Monthly PAYE**: Act 1111 (`2024–Aug 2026`, `GH₵490` tax-free) and Act 1178 (`Sep 2026–Present`, `GH₵588` tax-free) resolved by configurable payroll payment date (`paymentDateIsoOverride` or `period.endDateIso`).
- **GRA Concessional Bonus & Junior-Staff Overtime**: Optional 5% final bonus tax up to 15% annual basic (excess pooled into graduated PAYE), and optional 5%/10% qualifying junior-staff overtime tax (≤ `GH₵18,000/yr` threshold).

## 4. Recommended Commercial Release Sequence
1. Complete full automated test & lint verification (`npm test`, `npm run lint`, `npm run build`).
2. Provision production backend signing service (ECDSA P-256 private key stored in HSM/KMS) and verified Ghanaian PSP webhooks (`PaymentProviderAdapter` server implementation).
3. Finalize `Basic / Pro / Premium` GH₵ prices in `subscriptionConfig.ts` (`pricingFinalized: true`).
4. Build & sign platform packages in native CI environments:
   - Windows `.exe`/`.msi` (Tauri 2 + Authenticode)
   - Android `.aab`/`.apk` (Capacitor + Play Upload Key)
   - iOS/iPadOS `.ipa` (macOS Xcode + Apple Developer Distribution Cert)
5. Conduct pilot user acceptance testing with real Ghana payslips and release staged rollout.
