# NoteStream: Setup Guide

This guide takes you from an empty machine to a running NoteStream. Follow only the parts you need.

| I want to… | Read | Needs Docker? |
| --- | --- | --- |
| Use the extension in Chrome | [1](#1-prerequisites) → [2](#2-get-the-code) → [3](#3-build-and-load-the-extension) → [4](#4-turn-on-ai-notes) | No |
| Change the code | the above, then [5](#5-development-workflow) and [9](#9-tests-and-checks) | No |
| Run accounts, the admin console and billing | [6](#6-admin-console-optional) → [7](#7-connect-the-extension-to-the-console) | Yes |
| Put it on a server | [8](#8-staging-and-production) | Yes |

The extension works fully on its own. The admin console is only for accounts, company workspaces and subscriptions.

---

## 1. Prerequisites

### For the extension

| Tool | Version | Check with | Notes |
| --- | --- | --- | --- |
| Git | any recent | `git --version` | |
| Node.js | **22.18 or newer** | `node -v` | [nodejs.org](https://nodejs.org). Includes npm. |
| Google Chrome | **114 or newer**, desktop | `chrome://version` | The side panel needs 114+. |
| `zip` | any | `zip -v` | Only for `npm run package`. Preinstalled on macOS; on Linux, `sudo apt install zip`. |

### Extra, for the admin console

| Tool | Check with | Notes |
| --- | --- | --- |
| Docker Desktop (or Docker Engine with Compose) | `docker info` | Must be **running**, not just installed. |
| Supabase CLI | `supabase --version` | On macOS, `npm run console` installs it through Homebrew if it is missing. Otherwise see the [install guide](https://supabase.com/docs/guides/local-development/cli/getting-started). |
| `bash` and `curl` | `bash --version` | Used by `scripts/console.sh`. |

### Operating systems

macOS and Linux are the expected environments. CI runs on Ubuntu. **Native Windows has not been tested**: several scripts are Bash and the build uses `zip`, so use WSL2.

---

## 2. Get the code

```sh
git clone https://github.com/ravichandola/Lecture-Notes.git
cd Lecture-Notes
npm ci
```

Use `npm ci`, not `npm install`: it installs the exact versions in `package-lock.json`. It also installs the Git pre-commit hook.

Run every command in this guide from the repository root unless it says otherwise.

---

## 3. Build and load the extension

### 3.1 Build

```sh
npm run build
```

This creates `dist/extension/`. That folder **is** the extension. It is generated and not committed, so a fresh clone has nothing to load until you build.

### 3.2 Load into Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select the **`dist/extension`** folder. Do not select the repository root.
5. Open the puzzle-piece menu and pin **NoteStream**.

### 3.3 Check that it works

1. Open a YouTube lecture (or a Udemy lecture you are signed in to).
2. Play the video and turn on **CC**.
3. Click the NoteStream toolbar icon. The side panel opens.
4. Captions should start appearing in the panel.

If they do not, open **Note settings → Self-check** in the panel. See [Troubleshooting](#11-troubleshooting).

> **Keep the folder where it is.** Chrome ties your saved lectures to the extension's folder path and Chrome profile. Moving the folder, or removing the extension, loses access to them. Back up first from **Study Studio → Manage library → Backup & restore**.

---

## 4. Turn on AI notes

Captions, screenshots, saved notes, flashcard review and exports work without AI. Note generation, Ask, quizzes and interview questions need one of these:

### Option A: Gemini API key

1. Create a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. In the side panel, open **Note settings (⋯) → Gemini** (or click **Connect Gemini**).
3. Paste the key, click **Connect**, and allow Chrome's permission request.
4. Wait for **Gemini connected**.

The key is entered in the extension itself. **There is no `.env` file for it; never commit a key to the repository.** Chrome keeps it for the session, so you connect again after restarting Chrome. Usage counts against your Google quota and billing.

### Option B: Chrome built-in AI

Enable it from the panel or Study Studio when the option is offered. It runs on your device and needs no key, but it depends on your Chrome version and hardware, and each section can take up to a minute.

---

## 5. Development workflow

```sh
npm run dev
```

This watches `src/` and rebuilds `dist/extension` on every change. Then:

1. Click **Reload** on NoteStream in `chrome://extensions`.
2. Refresh the lecture tab.
3. Reopen the side panel.

Chrome does not reload an unpacked extension by itself.

### Where things live

| Path | Contents |
| --- | --- |
| `src/extension/` | The Chrome extension: `ui/`, `backend/`, `manifest.json` |
| `src/admin-console/` | Console UI, server, and Supabase config and migrations |
| `src/shared/` | Design system, icons and theme catalog used by both |
| `scripts/` | Build, dev and run scripts |
| `tests/` | Unit, backend, database and browser tests |
| `deploy/` | Dockerfile, Compose file and the example environment file |
| `site/` | Public showcase website ([its README](site/README.md)) |
| `docs/` | [Architecture and developer documentation](docs/README.md) |

### Debugging

| What | How |
| --- | --- |
| Side panel | Right-click inside the panel → **Inspect** |
| Service worker | `chrome://extensions` → NoteStream → **service worker** |
| Caption and screenshot scripts | DevTools on the YouTube or Udemy tab |
| Saved lectures | DevTools → Application → IndexedDB → `lecture-notes` |

---

## 6. Admin console (optional)

The console is a Node server in Docker. Supabase provides the database and email sign-in, and also runs locally in Docker.

### 6.1 Quick start

Start Docker, then run this with **your own email address**:

```sh
npm run console -- you@example.com
```

The script:

1. starts local Supabase and applies the database migrations (the first run downloads images and takes a few minutes);
2. creates `.env.saas` from `deploy/.env.saas.example` and writes the local keys into it;
3. builds and starts the console container;
4. creates that account and makes it the **platform operator**.

### 6.2 Local addresses

| Service | Address |
| --- | --- |
| Admin console | http://localhost:8787 |
| Email inbox, where sign-in codes arrive | http://127.0.0.1:55324 |
| Supabase API | http://127.0.0.1:55321 |
| Postgres | port 55322 |

No real email is sent locally. Every code lands in the local inbox.

### 6.3 First sign-in

1. Open http://localhost:8787 and enter the email you used above.
2. Get the 6-digit code from http://127.0.0.1:55324 and enter it.
3. Click **Verify MFA** and scan the QR code with an authenticator app (Google Authenticator, 1Password, etc.). You do this once.
4. **Workspaces** now opens.

### 6.4 Everyday commands

| Command | What it does |
| --- | --- |
| `npm run console` | Start everything |
| `npm run console -- stop` | Stop everything; the local database is kept |
| `npm run dev:console` | Console with live reload, for editing its code. Run `npm run console` once first. |
| `docker compose -f deploy/compose.yaml --env-file .env.saas logs -f console` | Follow the console logs |

### 6.5 Manual setup

Use this if the script fails or you want to see each step.

```sh
# 1. Start the database. --workdir is required: the Supabase folder is not at the root.
supabase --workdir src/admin-console/backend/database start

# 2. Print the local keys
supabase --workdir src/admin-console/backend/database status -o env

# 3. Create your environment file
cp deploy/.env.saas.example .env.saas
```

Edit `.env.saas`:

- `SUPABASE_PUBLISHABLE_KEY`: the `PUBLISHABLE_KEY` value (or `ANON_KEY`)
- `SUPABASE_SERVICE_ROLE_KEY`: the `SECRET_KEY` value (or `SERVICE_ROLE_KEY`)
- `SUPABASE_URL`: leave as `http://host.docker.internal:55321`

```sh
# 4. Start the console
docker compose -f deploy/compose.yaml --env-file .env.saas up --build -d
```

Sign in once at http://localhost:8787, then make that account the operator:

```sh
docker exec -i supabase_db_notestream psql -U postgres -d postgres <<'SQL'
insert into notestream.operators (user_id)
select id from auth.users
where lower(email) = lower('you@example.com') and email_confirmed_at is not null
on conflict do nothing;
SQL
```

Reload the console and complete MFA.

### 6.6 Environment variables

All live in `.env.saas`, which is git-ignored. **Never commit it.**

| Variable | Required | Meaning |
| --- | --- | --- |
| `NOTESTREAM_PUBLIC_ORIGIN` | yes | Address users open. Local: `http://localhost:8787` |
| `NOTESTREAM_PORT` | no | Host port, default `8787` |
| `SUPABASE_URL` | yes | Supabase API address as the container sees it |
| `SUPABASE_PUBLISHABLE_KEY` | yes | Public key |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **Secret.** Full database access |
| `NOTESTREAM_EXTENSION_ORIGINS` | to connect the extension | Comma-separated `chrome-extension://<id>`, no trailing slash |
| `NOTESTREAM_BIND_ADDRESS` | no | Host interface for Compose, default `127.0.0.1` |
| `RAZORPAY_KEY_ID` | for billing | Razorpay API key id |
| `RAZORPAY_KEY_SECRET` | for billing | **Secret** |
| `RAZORPAY_WEBHOOK_SECRET` | for billing | **Secret** |
| `RAZORPAY_MONTHLY_PLAN_ID` | for billing | Monthly plan id |
| `RAZORPAY_YEARLY_PLAN_ID` | for billing | Yearly plan id |

### 6.7 Billing (optional)

Billing stays off unless the service role key and **all five** `RAZORPAY_*` values are set.

1. In the Razorpay Dashboard, in **test mode**, create a monthly and a yearly plan for the same product.
2. Create an API key.
3. Create a webhook to `https://<account-host>/api/billing/webhook` with its own secret, subscribed to every `subscription.*` event.
4. Fill the five values and restart the console.

Razorpay cannot reach `localhost`. To test webhooks locally you need a public HTTPS tunnel. The automated browser tests use a fake Razorpay and need no account.

---

## 7. Connect the extension to the console

A normal build has no account features. You must build with the console's address.

**1. Build with the address**

```sh
NOTESTREAM_ACCOUNT_ORIGIN=http://localhost:8787 npm run build
```

Only `https://`, or `http://` on `localhost` / `127.0.0.1`, is accepted.

**2. Load or reload** `dist/extension` in Chrome and copy the extension **ID** from its card.

**3. Allow that extension** by editing `.env.saas`:

```ini
NOTESTREAM_EXTENSION_ORIGINS=chrome-extension://<your-extension-id>
```

**4. Restart the console**

```sh
docker compose -f deploy/compose.yaml --env-file .env.saas up -d
```

**5. Sign in**, as described below.

### How a user signs in

There is no password. Sign-in is a 6-digit code sent by email, and a new email address gets an account automatically.

1. Open the side panel or Study Studio and click **Sign in** in the header. The same form is in settings under **NoteStream account**.
2. Enter your email and click **Send sign-in code**.
3. Chrome asks to allow access to the console's address. Click **Allow**.
4. Get the code from your email. **Locally, no email is sent: open http://127.0.0.1:55324.**
5. Enter the code and click **Verify and sign in**.
6. Choose a workspace under **Active workspace**. If you have none, click **Create personal workspace**.

**Joining a company workspace:** the owner sends an invitation link. Open it in a browser, sign in with the invited email and accept (the link lasts 7 days). Then sign in to the extension with the same email and choose the company workspace.

**Sign out** is in the same **NoteStream account** section. If that section is missing, the extension was built without `NOTESTREAM_ACCOUNT_ORIGIN`.

Any later build without the variable removes the account features, including the builds run by `npm run test:e2e` and `npm run verify`. While developing against the console, use:

```sh
NOTESTREAM_ACCOUNT_ORIGIN=http://localhost:8787 npm run dev
```

### About `npm run app`

`npm run app -- you@example.com` does steps 1 to 4 for you in a separate test browser: it starts the database and console, loads a console-connected copy of the extension from `dist/app-extension`, and allows its ID. Your own Chrome and `dist/extension` are not affected. `npm run app -- stop` stops the services.

### Managed company devices

Set the Chrome managed policy `companyWorkspaceId` to the Workspace ID shown under **Feature access** in the console. The extension then requires membership of that workspace.

---

## 8. Staging and production

Use a separate Supabase project and separate Razorpay keys for each environment.

### 8.1 Database

```sh
supabase --workdir src/admin-console/backend/database link --project-ref <project-ref>
supabase --workdir src/admin-console/backend/database db push
```

Check the project ref before `db push`: it changes that database.

In the Supabase Dashboard:

- use [`otp.html`](src/admin-console/backend/database/supabase/templates/otp.html) for both the confirmation and magic-link email templates;
- set 6-digit codes;
- enable TOTP MFA;
- configure your own SMTP, and confirm a sign-in email arrives before opening the console to users.

### 8.2 Console

Build the image and run it on your host:

```sh
docker build -f deploy/Dockerfile -t notestream-console .
docker run -d --name notestream-console --restart unless-stopped \
  --env-file /secure/path/notestream.env -p 127.0.0.1:8787:8787 notestream-console
```

- In that env file, set `SUPABASE_URL` to the hosted project URL, and `NOTESTREAM_PUBLIC_ORIGIN` to your public **HTTPS** address.
- Keep the file **outside the repository**, or supply the values from your host's secret manager.
- Terminate HTTPS at a reverse proxy or load balancer.
- Health check: `GET /healthz`.
- Make the first operator with the SQL from [6.5](#65-manual-setup), run in the Supabase SQL editor.

`npm run console`, `npm run app` and `npm run dev:console` are for local use only and refuse a hosted `SUPABASE_URL`.

### 8.3 Extension release

```sh
NOTESTREAM_ACCOUNT_ORIGIN=https://<account-host> npm run package
```

Omit the variable for a release without accounts. The ZIP is written to `dist/NoteStream-Chrome-<version>.zip`, with `manifest.json` at its root, ready for the Chrome Web Store. Add the published extension's `chrome-extension://<id>` to `NOTESTREAM_EXTENSION_ORIGINS` and restart the console. See also [store listing](docs/guides/store-listing.md) and [privacy policy](PRIVACY.md).

### 8.4 Showcase website

See [site/README.md](site/README.md).

---

## 9. Tests and checks

No test needs a real Gemini or Razorpay key.

| Command | What it does | Needs |
| --- | --- | --- |
| `npm run lint` | ESLint | |
| `npm run format:check` | Prettier check (`npm run format` fixes) | |
| `npm run typecheck` | TypeScript | |
| `npm test` | Unit tests | |
| `npm run test:saas` | Console HTTP tests | |
| `npm run test:e2e` | Browser tests (builds first) | Playwright Chromium |
| `npm run package` | Build the release ZIP | `zip` |
| `npm run verify` | All of the above, in order. CI runs this. | Chromium and `zip` |
| `npm run test:saas:e2e` | Console and extension in a browser | Running console setup, Playwright Chromium, free port 8799 |

Install the test browser once:

```sh
npx playwright-core install chromium
# Linux, including system libraries:
npx playwright-core install --with-deps chromium
```

`test:saas:e2e` is not part of `verify`. It adds test users and companies to your local database.

Database isolation and billing checks (Docker only):

```sh
docker run --rm --network none \
  --mount type=bind,source="$PWD",target=/workspace,readonly \
  postgres:16-alpine sh /workspace/tests/database/run-isolated.sh
```

**Before opening a pull request**, run `npm run verify`. The pre-commit hook already lints, formats and type-checks what you commit. See [contributing](docs/guides/contributing.md).

---

## 10. Updating to the latest code

```sh
git pull
npm ci
npm run build          # then Reload the extension in chrome://extensions
```

If you run the console, also apply new database migrations. `npm run console` does **not** do this when the database is already running.

```sh
supabase --workdir src/admin-console/backend/database start        # if it is stopped
supabase --workdir src/admin-console/backend/database migration up
npm run console
```

To start the local database again from nothing (**this erases all local console data**):

```sh
supabase --workdir src/admin-console/backend/database db reset
```

### Moving from an old checkout

The repository root used to be the extension. If your installed copy was loaded from the root, **do not click Remove**, or you lose its lectures.

1. `npm run backup:old-install`
2. In `chrome://extensions`, **Reload** the old extension, open **Details → Extension options**, and click **Download backup**.
3. **Load unpacked** → `dist/extension`, then **Study Studio → Manage library → Backup & restore** and choose the file.
4. `npm run backup:old-install -- --remove`

---

## 11. Troubleshooting

### Install and build

| Problem | Fix |
| --- | --- |
| `npm ci` or tests fail with syntax errors on `.ts` files | Your Node.js is too old. Install 22.18 or newer. |
| "Manifest file is missing" in Chrome | Run `npm run build` and select `dist/extension`, not the root. |
| Your changes do not show | Rebuild, **Reload** the extension, refresh the lecture tab, reopen the panel. |
| `npm run package` fails with `zip` not found | Install `zip`. |
| e2e tests cannot find a browser | `npx playwright-core install chromium` |

### Extension

| Problem | Fix |
| --- | --- |
| Stuck on **Waiting for captions** | Use a normal watch page, turn on **CC**, let the video play, click **Retry captions**. |
| Captions appear but no AI notes | Connect Gemini or built-in AI. Wait for enough captions; pausing gives a partial section. |
| Gemini disconnected after restarting Chrome | Expected. Connect again. |
| Screenshots missing | Open the panel from the toolbar icon on the lecture tab and keep the player visible. |
| Saved lectures missing | Check you are using the same folder and Chrome profile as before. |

### Console

| Problem | Fix |
| --- | --- |
| "Docker is not running" | Start Docker Desktop and retry. |
| "points to a hosted Supabase project" | `.env.saas` has a remote `SUPABASE_URL`. The script only manages local setups. Move that file elsewhere first. |
| `supabase start` fails: image `postgrest:...` **not found** | You ran `supabase link`, which pins the hosted project's service versions. Rename `src/admin-console/backend/database/supabase/.temp/rest-version` to `rest-version.bak` and start again. Linking again brings the file back. |
| Console runs but sign-in fails after reopening Docker | Some Supabase containers did not restart. Run `supabase --workdir src/admin-console/backend/database stop`, then `npm run console`. Data is kept. |
| "The console did not start" | Check the console logs ([6.4](#64-everyday-commands)). |
| Port already in use | Stop what is using it, or change `NOTESTREAM_PORT` **and** `NOTESTREAM_PUBLIC_ORIGIN` together. |
| No sign-in email | Locally, look at http://127.0.0.1:55324. |
| Errors about a missing table or function | Apply migrations: [Updating](#10-updating-to-the-latest-code). |
| Extension cannot reach or sign in to the console | Built without `NOTESTREAM_ACCOUNT_ORIGIN`, or its ID is missing from `NOTESTREAM_EXTENSION_ORIGINS`. See [7](#7-connect-the-extension-to-the-console). |
