# HistoBias Annotation Lab

## Illustrated guides

- [Admin guide](docs/admins.md) — import texts, assign passes, review responses and compare annotators.
- [Annotator guide](docs/annotators.md) — mark groups and spans, review speech acts and save work.

## Repository layout

| Path | Contents |
| --- | --- |
| `src/client/` | Browser interface, styles, import dialog, cycles and worked examples |
| `src/shared/` | Schema, workflow, text import and agreement calculations |
| `src/server/` | RRZE HTTP server, SQLite storage and migration utility |
| `src/supabase/` | Browser adapter and database setup SQL |
| `scripts/` | Offline and GitHub Pages builds |
| `tests/` | Node tests for workflows, agreement, imports and storage |
| `docs/` | Role guides and annotated screenshots |

From the repository root, run `npm ci`, `npm test` and `npm run build` with Node.js 22.13 or later. The build generates `index.html`. Edit the source in `src/` and rebuild to see changes. Keep the optional private `guidelines-v1.5.json` in the repository root.

Open `index.html` in a current desktop browser. The standalone app works offline and includes five synthetic practice passages.

## WP3 tools

Open **Codebook → WP3 worked example** to review how sentiment, solidarity and bias can differ.

In **Edit schema → WP3 pilot categories**, review optional label sets for bias expression, sentiment, solidarity, deservingness, linguistic devices, ambiguity and viewpoint attribution. These are draft proposals. Check overlap with existing categories and save only the additions you choose.

For paired statements, import a CSV with the original statement in the selected text column and a reference version in `modern_text` or `simplified_text`. Other optional columns are `speaker`, `date`, `period`, `domain`, `language`, `source_id` and `historical_context`. These fields travel with the sample in assignments and exports. Only the original text supplies annotation offsets. New CSV imports use only `context_before` and `context_after` for discourse context, so unrelated rows do not become context.

## Explore the workspace

Use **Get to know the interface** on Setup, Annotate, Codebook or the schema editor for a guided tour of that page. Annotators can also start the tour from Quick start. Use the moon or sun in the header to change the theme. The initial setting follows the device, and a manual choice is stored locally when browser storage is available.

Search passages by title or collapse the passage panel for more reading space. **Save and Next** saves the current review before advancing. **Save** keeps the current sample open.

The offline build embeds Inter and Source Serif 4 (SIL Open Font License) and [Intro.js](https://introjs.com/) (AGPL-3.0 or commercial license). The bundled files include the license texts. Review the applicable licensing terms before distribution or hosting.

## Prepare and share copies

1. In **Setup → Add data**, paste your source text or upload a `.txt` or `.csv` file. Select multiple TXT files together (2 MB total). Review **Before**, **Text to annotate** and **After** for each document. The default joins wrapped lines and repairs split words. Check the joins in **Edit prepared text**. Offsets refer to this prepared version. Choose **Sentence**, **Paragraph** or **Original line**. Recognized parliamentary reactions stay in context by default in sentence and paragraph mode. Turn the option off to include them in the text to label. Context is limited to the selected number of surrounding sentences per side within one document. **Download samples CSV** saves the prepared rows before import. BTP filenames supply a source ID, year, domain and presumed German language. Blank lines separate paragraphs. CSV imports use the first row as headings and take one sample per nonempty row of the chosen text column, including cells that contain line breaks. Use optional `context_before` and `context_after` columns to supply context from each sample's original source.
2. Select **Create annotator copy**, then choose the workflow, passages, and categories. Enter an annotator name or ID so you can identify their responses later. Use **Preview** to check how a source passage will look. In a standalone build configured with the RRZE address, **Create assignment link** in the same dialog opens the hosted assignment form.
3. Send the downloaded HTML file to the annotator. Each copy saves its own responses independently. Ask them to return **Download responses → JSON → Entire collection**. In the same admin browser profile, use **Import returned JSON** to update the assignment’s status and preview and download imported responses from Setup.

## Inter-annotator agreement

On Setup, select two or more annotators under **Inter-annotator agreement** and choose **Compare**. Repeat to reload. Hosted comparisons use the organizer’s existing read-only response access. Offline comparisons use imported JSON. Create both assignments from the same source records. Matching requires the same passage ID, text, sample offsets, schema, selected categories, iteration and cycle mapping. An independently reuploaded text has a new passage ID.

Choose a cycle card to review differences side by side or include matches. Only responses saved by every selected annotator count. Missing ratings are excluded for every metric. With three or more annotators the cards show unanimous agreement, mean agreement across all pairs, Fleiss’ kappa and nominal Krippendorff’s alpha. Each distinct combination of decision and label set is treated as one nominal category. The per-label table instead treats each code as binary. Span F1 pools exact matches and span totals over all pairs. Skips, missing criteria and drafts are excluded. Label agreement compares decisions and unordered sets of code values. It ignores object grouping, label order, free text and repeats. Span F1 counts exact boundary matches per sample, with label values for anchors and evidence, and separate group spans. The label table scores binary presence or absence per code, including joint absences. A dash means the metric is undefined. Paragraph decisions are separate from sample scores and require both responses and completed paragraph reviews.

## Preview cycle data

The default HistoBias v1.5 schema includes **gen LGBTQIA+** and retains **int TransImmig**. Open the Codebook for the searchable guidelines and examples.

## Run C2 then C3

Use **Setup → Preview cycles** for a passage or choose **C2 then C3** when creating a copy or link. Select passages and map categories to both passes. Chapter 1 defaults to C2 and chapters 2 and 3 to C3. Record changes and rationale for each new iteration. **Preview data** shows temporary responses for both passes.

1. Screen relevance separately. In C2, mark groups and spans across all passages. **Save and Next** returns to skipped samples before unlocking C3.
2. In C3, review speech acts. **Show C2 groups and spans during C3** is checked by default in the assignment form. Clear it for an iteration to hide the read-only summary and highlights in C3. Annotators can still revisit C2. The setting is recorded in JSON and CSV. Choose **No applicable labels** when appropriate. Editing C2 requires another C3 review of the affected sample.
3. The editor counts saves for each pass. Assignment totals count samples with both passes saved. Existing three-cycle assignments retain C1 and their original order. Flexible and ordered sentence/span workflows remain available.

JSON stores the assignment's cycle plan, iteration, rationale, category mapping and one sentence entry per started cycle. Match entries by passage ID, sample index and cycle. CSV adds iteration, rationale, schema version, cycle, save status, timestamp and group span text and offsets. The regular workflows keep their existing export format.

## Edit the schema

From **Setup → Edit schema**, choose a category and edit its name or annotation level. Open a label to edit its name, description, or optional parent code. Add and remove categories and labels as needed, then select **Save schema**. The editor keeps existing label codes stable while allowing new labels to have their own codes. A new assignment includes a snapshot of the saved schema. Responses identify the schema that was used.

Select **Import YAML** to upload a `.yaml` or `.yml` file or paste YAML, then select **Review schema**. The editor loads a draft for review. Select **Save schema** to use it for new assignments. **Download YAML** exports the current draft as a template. Quote category IDs and version strings that look like numbers. A minimal schema looks like this:

```yaml
name: Rhetorical tone pilot
version: "2.0"
categories:
  - id: "2.1"
    name: Rhetorical tone
    level: Span
    labels:
      - code: tone Nuanced
        name: Nuanced tone
        description: A qualified or nuanced statement.
```

## Annotate your assignment

**Quick start** opens for new annotators and is available any time from **Annotate**. It uses one Bundestag sentence to show how to apply a Sentence label to the whole sample and a Span label to a highlighted phrase. Select **Try this example** to practice on the same sentence, or **Continue to annotation** to begin your assignment.

1. Highlight exact words to switch to **Span**, or highlight a full sentence to switch to **Sentence**. Selecting a category switches to a mode that can use its labels. A category that supports both modes keeps whichever is active. You can switch manually with **Sentence** and **Span** at the top of the **Categories** panel. Select an existing annotation to reopen it in the right mode. Progress resumes on reload.
2. Apply labels at either level, or at both if they apply. In the bottom bar, **Save** finishes the current sample and keeps it open. **Save and Next** saves before advancing. **Irrelevant** records no relevant group (the existing `null` decision) and stays on the sample. Select it again to clear that decision. **Skip** records an unlabeled sample as skipped and moves forward. Skipped samples count toward completion and appear as `skipped` in CSV and JSON.
3. Use **None** inside a category to record that you reviewed it and its labels do not apply. In the Span stage, choose **None** without highlighting to record no applicable span for that category in the current sample. You can also mark **None** for a particular highlighted span. **No relevant group** records a separate null decision. Copies restricted to specific categories instead offer **No applicable label**.
4. Review sentence and span labels in **Categories**. The full-width action bar stays visible as you scroll. Double-click an applied label to remove it, or use **Clear annotations** to reset the current sample after confirming. Use the **Notes** box for free-text observations. **Additional context** is always visible below the sample. Use **Attach selection** for separate evidence or an object anchor.
5. Select **Download responses** to save CSV or JSON at any point. Reopen the same HTML file in the same browser profile to continue your autosaved work.

Press `?` for the shortcut list. Use `1` for Sentence, `2` for Span, `/` to find a label, and `Enter` to apply the first search result. Use `P` or `N` to move between samples, `Shift+S` to skip, `Ctrl+Enter` or `Cmd+Enter` to save, and add `Shift` to save and advance.

## Data and scope

- Copies contain the selected source text and fixed sample boundaries. Each copy has a unique storage key and exports its name and identifier with its responses. The offline workflow has no accounts or shared server.
- JSON and CSV keep explicit category **None** responses distinct from positive labels and unmarked categories. They also include free-text notes and preserve earlier paragraph annotations and guideline notes. Offsets are zero-based UTF-16 indices with exclusive ends. Anchors carry the exact boundaries of the selected text.
- Earlier Paragraph + span categories now appear under Span. Paragraph-only categories in an older custom schema appear under Sentence.
- After changing the app or the optional local codebook, run `npm run build` to regenerate the self-contained `index.html` before distributing assignments.

## GitHub Pages with Supabase

Run `src/supabase/setup.sql` in a dedicated project. In Authentication, create a confirmed organizer account and disable open signup if unused. As database owner, run `insert into histobias.allowed_emails(email) values ('organizer@example.org');` using the lowercase organizer address. Tables are private. The public RPC checks access on each operation. Optionally insert the private codebook as a JSON array of [title, body] pairs into histobias.codebook.sections.

Set repository variables HISTOBIAS_SUPABASE_URL and HISTOBIAS_SUPABASE_PUBLISHABLE_KEY (sb_publishable_ only). Choose GitHub Actions for Pages and run **Publish protected annotation workspace**. The build publishes only dist/index.html. No custom data, admin accounts or private credentials belong in the repository. For local builds run npm ci and npm run build:pages with the same environment variables. Run npm run build separately to generate an offline index.html. Offline files have no server access controls.

The base page signs organizers in. Each assignment uses a #/a/UUID link and a random password shown once. Send these separately. In Assignment access, edit the email draft and copy its fields or choose Open email app. No email is sent automatically. Reopen Show link for a fresh draft. **Show link → Reset password** replaces lost passwords. The annotator email is a label for migration, not proof of identity. Anyone with both credentials can access that assignment. Sign-in lasts until reload. Use **Profile** to sign out. Wait for save confirmation before leaving.

## Moving to RRZE

Pause editing and let all drafts save. From the organizer profile download the private RRZE migration backup. Keep it outside source control. On the RRZE host run `node src/server/restore-rrze.mjs /private/histobias.rrze.json /private/new-data RRZE_SUBJECT` with the organizer's Cloudflare Access subject (sub). The destination must be new. It includes unfinished work and preserves assignment IDs. If present, copy the restored guidelines-v1.5.json to the application root before building the RRZE edition. Set HISTOBIAS_DATA_DIR to the verified new directory, follow the server steps below and distribute the new /a/UUID links. RRZE authenticates by the assigned email. Passwords do not transfer. Disable the old cloud access after confirming the transition. The two deployments do not synchronize.

## RRZE hosted login and admin access

The hosted edition uses Cloudflare Access for email-code sign-in. Admins can add data and create email-bound assignment links. Annotators sign in and see only assignments for their email address. Their account profile shows the verified email and accepts an optional name. Hosted response downloads include these details. The offline HTML copies use local drafts and open without login.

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
