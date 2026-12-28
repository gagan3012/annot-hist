# HistoBias Annotation Lab

## Guides

- [C1 sampling evaluation](docs/c1-evaluation.md) — create blinded screening assignments, compare method yields and reproduce the automatic benchmark.

- [Corpus-wide sampling](docs/full-ppc.md) — scan all five PPC configurations, rebuild the first-stage draw and compare retrieval methods.
- [Research selectors](docs/research-selectors.md) — compare eight methods on GitHub Pages, including ordered semantic diversity and adaptive diversification. The local research server and nine-method benchmark also support QMAC.

- [PPC sampling and selection](docs/sampling.md) — configure five parliamentary corpora, draw controls, rank candidates and audit selections.

- [Evaluation mode and ACL demo study](docs/evaluation.md) — collect SUS, Raw NASA-TLX and satisfaction ratings per assignment.

- [Admin guide](docs/admins.md) — import texts, edit the schema, assign passes, review responses and compare annotators.
- [Annotator guide](docs/annotators.md) — mark groups and spans, review speech acts and save work.
- [Deployment and migration](docs/deployment.md) — configure hosting, access and data transfers.

## Repository layout

| Path | Contents |
| --- | --- |
| `src/client/` | Browser interface, styles, import dialog, cycles and worked examples |
| `src/shared/` | Schema, workflow, text import and agreement calculations |
| `src/server/` | HTTP server, SQLite storage and migration utility |
| `src/supabase/` | Browser adapter and database setup SQL |
| `scripts/` | Offline and hosted builds |
| `tests/` | Node tests for workflows, agreement, imports and storage |
| `docs/` | Role guides, screenshots and deployment instructions |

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
2. Select **Create annotator copy**, then select the assignment language (`de`, `en`, `it`, `pl` or `tr`), workflow, passages and categories. Enter an annotator name or ID so you can identify their responses later. Use **Preview** to check how a source passage will look.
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
