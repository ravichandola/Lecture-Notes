# NoteStream Console setup

The Docker service runs the account portal, platform console and billing endpoints. Supabase manages identity and the commercial database. Each company uses a workspace within the same application. [SaaS implementation plan](../../../docs/plans/notestream-saas.md)

## Run locally

To open the whole app (console, database and the extension in a test browser), run `npm run app -- you@example.com`.

For the console alone, one command does all of the steps below: `npm run console -- you@example.com`. It starts Supabase and the console, writes the local keys into `.env.saas` and makes that account the platform operator. `npm run console -- stop` stops both.

1. Install Docker, Node.js 22.18 or later and the Supabase CLI. From the repository root, run `supabase --workdir src/admin-console/backend/database start`. The project uses API port `55321`, database port `55322` and Mailpit port `55324`.
2. Copy `deploy/.env.saas.example` to `.env.saas`. Fill in the local publishable and service-role keys printed by Supabase. Keep `SUPABASE_URL=http://host.docker.internal:55321` when using Compose. Use `http://127.0.0.1:55321` if running `node --env-file=.env.saas src/admin-console/backend/server.mjs` on the host.
3. Run `docker compose -f deploy/compose.yaml --env-file .env.saas up --build -d`. Open `http://localhost:8787`. Sign in using an email code from `http://127.0.0.1:55324`.
4. Make your verified account a platform operator by running the query below in the NoteStream database. With the local stack, connect using its reported `DB_URL`. Replace the email with the verified operator email.
5. Reload the console and select **Verify MFA**. Enroll an authenticator once. **Workspaces** opens the operator directory after verification.

```sql
insert into notestream.operators (user_id)
select id from auth.users
where lower(email) = lower('admin@example.com') and email_confirmed_at is not null
on conflict do nothing;
```

## Sell and provision a company workspace

Use **Workspaces → New company**. Enter a unique agreement reference, total contracted amount in the currency’s minor units, currency, billing interval, seat cap and access dates. For example, enter `1250000` for ₹12,500. Select the products in the agreement and create the company. Copy the generated invitation link and send it to the owner. Its seven-day token can only be redeemed by the invited verified email. The owner can issue staff invites within the seat cap. Pending invites reserve seats, and revoking or expiring them releases those seats. To reissue an invitation, use the same email and role.

Use **Feature access** to apply workspace overrides, **Members** for individual overrides, **Contract** to amend pricing and grants, and **Activity** to review changes. **Product catalog** controls each capability across all workspaces, and whether it is part of the Free plan. Signed-out extensions pick up the Free plan the next time a NoteStream page opens or regains focus. An expired or suspended workspace grants no features. Company payments and invoices are handled through your sales process.

## Enable self-service subscriptions

Subscriptions use Razorpay. In the Razorpay Dashboard (start in test mode), create a monthly and a yearly plan for the same Pro product. Create an API key, and a webhook at `https://<account-host>/api/billing/webhook` with its own secret. Subscribe it to every `subscription.*` event. Fill all five `RAZORPAY_*` values. Razorpay's payment page opens in a new tab, and the account page shows Pro once the first charge is confirmed. Subscribers cancel from the account page: a paid period runs to its end. Subscriptions run for at most ten years. [Razorpay subscriptions](https://razorpay.com/docs/api/payments/subscriptions/) · [Webhook validation](https://razorpay.com/docs/webhooks/validate-test/)

Point ads to `https://<account-host>/#subscribe`. The showcase site's build also displays a **Subscription** footer link when `NOTESTREAM_ACCOUNT_ORIGIN` is set in the site's Vercel environment. Enter the account origin there, including `https://`.

## Connect the Chrome extension

Build with `NOTESTREAM_ACCOUNT_ORIGIN=https://<account-host> npm run build` or use the same variable with `npm run package`. For local testing, the origin may be `http://localhost:8787`. Load `dist/extension` for a configured unpacked build. For a package, extract the ZIP and load the folder containing `manifest.json`. Add the deployed Chrome extension origin from `chrome://extensions` to `NOTESTREAM_EXTENSION_ORIGINS` and restart the container. In the panel, select **Note settings → NoteStream account** to sign in and pick a workspace.

For managed Chrome installations, set the extension's managed policy `companyWorkspaceId` to the Workspace ID shown under Feature access. The policy pins account access to that company and requires its membership before opening the extension products. Use a managed Chrome profile for company use. The existing local lecture database belongs to the Chrome profile. Keep separate Chrome profiles for personal and company lecture material. [Chrome storage management](https://developer.chrome.com/docs/extensions/reference/api/storage#storage_areas)

## Stage and deploy

Apply `src/admin-console/backend/database/supabase/migrations` to the intended Supabase project. Configure the confirmation and magic-link email templates to display the code from `src/admin-console/backend/database/supabase/templates/otp.html`, use six-digit codes and enable TOTP MFA. Configure SMTP for delivery and verify email sign-in before exposing the console. Supply secrets to the container through the deployment environment and terminate HTTPS at the ingress. Use the externally visible HTTPS origin for `NOTESTREAM_PUBLIC_ORIGIN`. Configure TLS, checkout and email independently in staging and production. `/healthz` is a container liveness check.

While changing the console, run `npm run console:dev` instead of the Docker container. It serves the same address against the local database only, refuses a hosted `SUPABASE_URL`, and updates the browser when you save: styles swap in place, page code reloads, and server changes restart it. Run `npm run console` once beforehand for setup, and again to return to the container.

Run the Postgres isolation and billing checks using `docker run --rm --network none --mount type=bind,source="$PWD",target=/workspace,readonly postgres:16-alpine sh /workspace/tests/database/run-isolated.sh`. The same assertions can run with `psql` against a fresh local NoteStream Supabase test database through `tests/database/workspace.sql`. Run the HTTP checks with `npm run test:saas`. With the local stack running and `.env.saas` filled in, `npm run test:saas:e2e` drives the console and the extension in a browser with a faked Razorpay. It adds test users and companies to the local database. Pass `console`, `members` or `billing` after `--` to run one flow.
