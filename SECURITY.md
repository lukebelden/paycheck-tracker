# Security

## What this app stores

- The app's code is public. **No personal data is kept in this repository.**
- Shifts, bills, jobs and settings live in the browser on each device. If sync is turned on, they are also saved to a secret GitHub Gist on the owner's account.
- With **Passcode lock** on, data on the device and the synced Gist copy are encrypted with AES-256-GCM, using a key made from the passcode (PBKDF2, 250,000 rounds). The passcode is never stored or sent anywhere. If you choose "Remember this device", the unlock key (not the passcode) is kept in that browser's IndexedDB as a non-extractable CryptoKey: the page can use it, but it can't be exported. The synced copy stays encrypted.
- The sync token is kept only in that browser's local storage and is sent only to `api.github.com`.
- The page's Content Security Policy only allows the app's own scripts and connections to GitHub's API, so other sites can't receive your data.

## Reporting a problem

Please don't open a public issue for a security problem. Use **Security → Report a vulnerability** on this repo instead.

## If a token leaks

1. Delete it right away at <https://github.com/settings/tokens>.
2. Create a new one with only the **gist** scope, and paste it into **Settings → Sync** on each device.
