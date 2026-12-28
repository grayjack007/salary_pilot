# Android Packaging Guide (Capacitor) — SalaryPilot Ghana

## Build Status Note
This repository provides the Capacitor configuration (`capacitor.config.ts`), Android manifest security template (`AndroidManifest.permissions.xml`), and `SqliteBridgeStorageDriver`. Native Android APK/AAB binary compilation requires an environment with Android Studio, Android SDK, and JDK 17+ and has **not** been compiled or signed inside this Linux web workspace.

## Prerequisites
- Node.js 20+
- JDK 17 or 21
- Android Studio + Android SDK (API Level 34+) + Gradle
- Production Android upload keystore (never committed to source control)

## Setup & Build Commands
```bash
# 1. Build production web bundle
npm run build

# 2. Install Capacitor Android runtime & SQLite plugin (in native build workspace)
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor-community/sqlite

# 3. Initialize native Android project
npx cap add android
npx cap sync android

# 4. Merge permissions & android:allowBackup="false" from packaging/android/AndroidManifest.permissions.xml
# 5. Generate adaptive launcher icons & splash screen matching Navy/Blue/Gold branding
# 6. Open Android Studio or build release bundle:
cd android
./gradlew bundleRelease   # Generates signed .aab for Google Play Store
./gradlew assembleRelease # Generates .apk for direct QA testing
```
