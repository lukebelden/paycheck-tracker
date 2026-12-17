# Paycheck Tracker

A small web app for tracking work shifts, estimated pay, and recurring bills and subscriptions.
It runs entirely in the browser, so it can be hosted for free on GitHub Pages and added to a phone's home screen.

## What it does

- **Home**: this week's scheduled pay and hours, estimated monthly pay, monthly bills, what's left over, next shifts, and bills due in the next two weeks.
- **Schedule**: a week view. Tap **+** to add a shift, tap a shift to edit it, or press **Fill week from template** to add your usual week in one go. Unpaid breaks are subtracted from paid hours.
- **Bills**: subscriptions and bills with amount, frequency, next due date, category and autopay. **Paid** moves the due date to the next cycle. Shows monthly and yearly totals and a breakdown by category.
- **Jobs**: each job is a template with its own hourly rate, usual hours per week, unpaid break and usual week of shifts. Add a second job, switch between them, or delete one; logged shifts keep their pay.
- **Demo mode**: Settings → Demo mode fills the app with made-up jobs, shifts and bills so you can try it or show it to someone. Demo data is stored separately, never syncs, and your real data comes back when you press **Exit demo**.
- **Settings**: jobs, optional tax estimate, first day of the week, sync, and backup/restore.

On first use, add your job in Settings. A new job starts at 32 hours a week with a 30-minute unpaid break, and a usual week of Monday to Thursday, 9:00 to 5:30 (8 paid hours a day = 32 hours). Change any of it in Settings.

## Sync between phone and computer

Data is stored in the browser on each device. To keep devices in step, the app saves a copy to a **secret GitHub Gist** on your account:

1. Create a token at <https://github.com/settings/tokens/new?scopes=gist&description=Paycheck%20Tracker> with only the **gist** scope.
2. In the app, open **Settings → Sync**, paste the token and press **Connect**.
3. Do the same on your other device with the same token.

Changes sync a few seconds after you make them and whenever you open the app. If two devices change the same item, the most recent change wins.
The token is stored only in that browser's local storage. Anyone holding the token could read and edit your gists, so don't share it.

## Hosting on GitHub Pages

In the repository on GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
After a minute the app is at `https://<your-username>.github.io/paycheck-tracker/`.

On iPhone, open that link in Safari, tap **Share → Add to Home Screen**. On Android, open it in Chrome and tap **Install app** (or menu → **Add to Home screen**).

## Keeping private info out of the repo

This repo is public. Your shifts, bills, settings and sync token live only in your browser and in your secret Gist, never in these files. Three safeguards stop personal details getting committed by accident:

1. **`.gitignore`** keeps backups (`paycheck-tracker-*.json`), archives, `.env` files and keys out of git.
2. **A pre-commit hook** (`.githooks/pre-commit`) refuses any commit that adds a GitHub token, a private key, or a word from your own `.private-words` list. Turn it on once in each clone:
   ```
   git config core.hooksPath .githooks
   ```
   Then copy `.private-words.example` to `.private-words` and list your employer, pay rate, username and anything else you never want published. That file is ignored by git, so the list itself stays private.
3. **A GitHub Actions check** (`.github/workflows/secret-check.yml`) scans every push for tokens, keys and backup files and fails loudly if it finds any.

Also turn on GitHub's own protection: repo **Settings → Advanced Security → Secret Protection → Push protection**.

## Run it locally

Any static file server works, for example:

```
npx serve .
```

or `python -m http.server 8000`, then open <http://localhost:8000>.

## Files

- `index.html`, `style.css`, `app.js`: the app
- `sw.js`, `manifest.webmanifest`, icons: home-screen install and offline support
