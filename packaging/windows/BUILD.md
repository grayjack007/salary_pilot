# Windows Desktop Packaging Guide (Tauri 2) — SalaryPilot Ghana

## Build Status Note
This repository provides the Tauri 2 desktop configuration (`src-tauri/tauri.conf.json`, `Cargo.toml`, `capabilities/default.json`) and TypeScript `SqliteBridgeStorageDriver`. Compiling a Windows `.exe` (NSIS) or `.msi` installer requires a Windows 10/11 build environment with Rust (`rustup`), MSVC C++ Build Tools, and WebView2, and has **not** been compiled or Authenticode-signed inside this Linux web workspace.

## Prerequisites
- Windows 10/11 (x64)
- Rust stable toolchain + MSVC Build Tools 2022
- Microsoft Edge WebView2 Runtime
- `@tauri-apps/cli` and `@tauri-apps/plugin-sql` installed in the packaging workspace
- Code-signing certificate thumbprint configured in `src-tauri/tauri.conf.json` for release distribution

## Setup & Build Commands
```bash
# 1. Install Tauri 2 JS tooling in Windows build environment
npm install -D @tauri-apps/cli
npm install @tauri-apps/api @tauri-apps/plugin-sql

# 2. Build Windows NSIS (.exe) & MSI (.msi) installers
npx tauri build --target x86_64-pc-windows-msvc
```
