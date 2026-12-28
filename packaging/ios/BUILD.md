# iOS & iPadOS Packaging Guide (Capacitor) — SalaryPilot Ghana

## Build Status Note
This repository provides the Capacitor configuration (`capacitor.config.ts`), iOS `Info.plist` privacy additions (`Info.plist.additions.xml`), and `SqliteBridgeStorageDriver`. Compiling and signing an `.ipa` requires macOS, Xcode, CocoaPods, and an active Apple Developer Program account, and has **not** been executed in this Linux web workspace.

## Prerequisites
- macOS with Xcode 15+
- CocoaPods (`sudo gem install cocoapods`)
- Apple Developer Program signing certificate & App Store provisioning profile for `gh.salarypilot.app`

## Setup & Build Commands
```bash
# 1. Build production web bundle
npm run build

# 2. Install Capacitor iOS runtime & SQLite plugin
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor-community/sqlite

# 3. Add iOS project & sync assets
npx cap add ios
npx cap sync ios

# 4. Merge keys from packaging/ios/Info.plist.additions.xml into ios/App/App/Info.plist
# 5. Add iOS & iPadOS app icons (1024x1024 App Store + adaptive sizes)
# 6. Open in Xcode, select Team/Provisioning Profile, then Archive -> Distribute App (.ipa):
npx cap open ios
```
