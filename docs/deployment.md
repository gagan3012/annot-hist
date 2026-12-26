# HistoBias · Deployment and migration

[Project README](../README.md) · [Admin guide](admins.md)

Run the commands below from the repository root.

- [GitHub Pages with Supabase](#github-pages-with-supabase)
- [Moving to RRZE](#moving-to-rrze)
- [RRZE hosted login and admin access](#rrze-hosted-login-and-admin-access)
- [RRZE Compute Cloud deployment](#rrze-compute-cloud-deployment)

## GitHub Pages with Supabase

Run `src/supabase/setup.sql` in a dedicated project. In Authentication, create a confirmed organizer account and disable open signup if unused. As database owner, run `insert into histobias.allowed_emails(email) values ('organizer@example.org');` using the lowercase organizer address. Tables are private. The public RPC checks access on each operation. Optionally insert the private codebook as a JSON array of [title, body] pairs into histobias.codebook.sections.

For an existing project upgrading to multilingual assignments, update the `public.histo_api` function from [setup.sql](../src/supabase/setup.sql) before publishing the new client. The assignment list reads the language from each stored snapshot. Older snapshots remain unchanged.

### Hosted PPC vectors

Apply the current [setup SQL](../src/supabase/setup.sql) to install the private `histobias.ppc_indexes` table and organizer read operation. On the machine with the indexed PPC draw, run `npm run vectors:pack`. Import `dist/supabase-ppc/indexes.sql` as the database owner using psql with `-v ON_ERROR_STOP=1 -f dist/supabase-ppc/indexes.sql`. The transaction updates one compressed snapshot per language and skips unchanged digests. Verify with `select language, octet_length(payload) from histobias.ppc_indexes order by language;` and open Sampling & selection as an approved organizer. Keep the generated SQL private and outside the Pages artifact.

The hosted app fetches each language through the existing organizer allowlist and checks its digest before decompressing. Ranking stays in the browser to preserve the offline sampling order. This is compact vector storage in Supabase Postgres, without a server-side nearest-neighbor index. SQL snapshots are shared by approved organizers. Local SQLite accelerates re-embedding on the preparation machine only. Publish the Pages client after the database is ready.

Set repository variables HISTOBIAS_SUPABASE_URL and HISTOBIAS_SUPABASE_PUBLISHABLE_KEY (sb_publishable_ only). Choose GitHub Actions for Pages and run **Publish protected annotation workspace**. Publish dist/index.html, dist/setup_data/index.html and the matching dist/workspace-*.json asset together. The two routes share the same versioned application code. No custom data, admin accounts or private credentials belong in the repository. For local builds run npm ci and npm run build:pages with the same environment variables. Run npm run build separately to generate an offline index.html. Offline files have no server access controls.

The base page signs organizers in. Each assignment uses a #/a/UUID link and a random password shown once. Send these separately. In Assignment access, edit the email draft and copy its fields or choose Open email app. No email is sent automatically. Reopen Show link for a fresh draft. **Show link → Reset password** replaces lost passwords. The annotator email is a label for migration, not proof of identity. Anyone with both credentials can access that assignment. Sign-in lasts until reload. Use **Profile** to sign out. Wait for save confirmation before leaving.

## Moving to RRZE

Pause editing and let all drafts save. From the organizer profile download the private RRZE migration backup. Keep it outside source control. On the RRZE host run `node src/server/restore-rrze.mjs /private/histobias.rrze.json /private/new-data RRZE_SUBJECT` with the organizer's Cloudflare Access subject (sub). The destination must be new. It includes unfinished work and preserves assignment IDs. If present, copy the restored guidelines-v1.5.json to the application root before building the RRZE edition. Set HISTOBIAS_DATA_DIR to the verified new directory, follow the server steps below and distribute the new /a/UUID links. RRZE authenticates by the assigned email. Passwords do not transfer. Disable the old cloud access after confirming the transition. The two deployments do not synchronize.

## RRZE hosted login and admin access

The hosted edition uses Cloudflare Access for email-code sign-in. Admins can add data and create email-bound assignment links. Annotators sign in and see only assignments for their email address. Their account profile shows the verified email and accepts an optional name. Hosted response downloads include these details. The offline HTML copies use local drafts and open without login. When creating an annotator copy in a standalone build configured with the RRZE address, choose **Create assignment link** to open the hosted assignment form.

1. Install Node.js 22.13 or later. Run `npm ci` and `npm run build` in the workspace.
2. Create a Cloudflare Tunnel to `http://127.0.0.1:8080` and a self-hosted Access application covering the **entire** HTTPS hostname. Enable one-time PIN and allowlist the admin and annotator email addresses. Keep the origin private. [Access email-code setup](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/) · [Application token verification](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
3. Set `CF_ACCESS_TEAM_URL` to the Access team’s HTTPS URL, `CF_ACCESS_AUD` to the application audience tag, `HISTOBIAS_ORIGIN` to the public HTTPS origin without a trailing slash, and `HISTOBIAS_ADMIN_EMAILS` to a comma-separated list of admins. Optionally set `PORT` and `HISTOBIAS_DATA_DIR`. Run `npm start` with those variables set. The process binds only to `127.0.0.1`.
4. Open the public HTTPS URL to sign in. Use **Create assignment link** in Setup and send the link to the matching annotator. The app uses its own HTTPS address. The recipient’s email must also be allowed by Access.
5. In **Assignments**, use **Refresh progress** to retrieve current saved counts for each cycle and the last save time. The dashboard loads once and updates on request. The assignment creator can preview the latest stored annotations and download CSV or JSON at any stage. The preview shows started samples first and can include untouched samples. Downloads from the preview use that same snapshot. Partial downloads have partial in their filenames and include draft responses. Older hosted drafts appear in the dashboard after the assigned annotator reopens their link once.

Hosted data lives in `histobias.sqlite3` under `HISTOBIAS_DATA_DIR`. Assignments share identical passage snapshots, and the dashboard reads saved progress counts directly. When upgrading an existing deployment, stop the old server and start the new version with the same data directory. The first start imports the legacy JSON files into SQLite and leaves those files in place. Offline copies still save their work in the browser.

Run one Node process per data directory on the VM’s persistent volume. The database holds private source passages and drafts. Use SQLite’s backup command for a live backup, or stop the service before copying the database.

### RRZE Compute Cloud deployment

1. Prepare a Linux VM and mount persistent storage at `/var/lib/histobias`. Put the app in `/opt/histobias`, install Node.js 22.13 or later at `/usr/bin/node`, and run `npm ci` and `npm run build` from the app directory. [RRZE VM guide](https://www.anleitungen.rrze.fau.de/serverdienste/cc/compute-cloud-cc-creating-your-first-virtual-machine/) · [RRZE volume guide](https://www.anleitungen.rrze.fau.de/serverdienste/cc/compute-cloud-cc-user-guide/)
2. Set up the HTTPS hostname and Cloudflare Access as described above. Run the tunnel connector on the VM so it can reach the app on `127.0.0.1:8080`.
3. For the first install, set up the service from the app directory.

   ```sh
   sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin histobias
   sudo install -m 0600 deploy/rrze/histobias.env.example /etc/histobias.env
   sudoedit /etc/histobias.env
   sudo install -m 0644 deploy/rrze/histobias.service /etc/systemd/system/histobias.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now histobias
   sudo systemctl status histobias
   ```

4. Create one pilot assignment, copy its link, and open it while signed in as the assigned annotator. Save one sample and check that the coordinator dashboard shows its progress. The assigned annotator can reopen the same link to resume.

### Optional hosted AI review

Set OPENAI_API_KEY in Supabase Edge Function Secrets. A local .env file alone does not configure a deployed function. For CLI provisioning use a private ignored .env file containing only the review secrets and run `supabase secrets set --env-file .env --project-ref YOUR_PROJECT_REF`. PPC_MODEL is optional. Never put the secret in the Pages build. Deploy supabase/functions/ppc-review/index.mjs with rubric.mjs and JWT verification enabled after applying setup.sql.

Review tools sends batches of up to ten candidates with dates and adjacent context. The organizer's session authorizes each private lookup and save. Matching input, model and prompt reuse saved scores. Changing the order or contents can result in new charges. Closing the dialog stops subsequent batches. Already submitted requests may still incur charges.
