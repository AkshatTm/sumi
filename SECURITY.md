# Security Policy

## Data and privacy model

Sumi is a local-first desktop application.

- All notes are stored in a single SQLite file on your own disk (default `C:\LocalNotes\sumi.db`), with daily backups next to it.
- The app makes no network calls, sends no telemetry and loads no remote assets. The Content Security Policy in `src-tauri/tauri.conf.json` allows only the app's own resources and the local Tauri IPC channel.
- Handwriting recognition uses the offline Windows ink recognizer on your machine.
- The database is not encrypted. Anyone with access to your user account or the file can read your notes; use disk encryption such as BitLocker if that matters to you.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.0.x   | Yes       |
| < 1.0   | No        |

## Reporting a vulnerability

Please do not open a public issue for a security problem.

1. Use GitHub private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**.
2. If that is not available to you, open a public issue that says only that you have a security concern and ask for a private contact, without any details.

Include the version, steps to reproduce and the impact you see. You can expect an acknowledgement within a few days. Fixes are released as patch versions and noted in [`CHANGELOG.md`](CHANGELOG.md).

## Scope

In scope: the Sumi application, its installer and its build configuration. Out of scope: vulnerabilities in Windows, WebView2 or third-party libraries that are not specific to how Sumi uses them; please report those upstream.
