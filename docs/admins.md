# HistoBias · Admin guide

[Open the organizer portal](https://gagan3012.github.io/annot-hist/) · [Annotator guide](annotators.md)

Use this guide for the password-protected GitHub Pages edition. The example uses three Bundestag excerpts, 15 samples and fictional annotators. The numbered outlines match the steps under each screenshot.

## 1. Prepare the source material

Sign in with your organizer email and password. Open **Setup**.

![Setup with Add data, Preview cycles and Create assignment link outlined](images/setup.png)

1. Choose **+ Add data** and select the text files together. You can also use a prepared CSV.
2. After import, use **Preview cycles** on a passage to check what the annotator will see.
3. Once you have checked the schema below, choose **Create assignment link**. Create a separate assignment for each person.

### Check the import before adding it

![Text import showing segmentation options, the highlighted target between context blocks and Add 15 samples](images/import.png)

1. Choose the sample unit and context window. For transcripts, check how the importer joins split words and handles parliamentary reactions.
2. Use **Previous** and **Next** to inspect several samples. Only **Text to annotate** is the target. Check the first and last sample of each document for misplaced context. Use **Edit prepared text** to correct segmentation or word joins.
3. Confirm the document and sample totals, then choose **Add 15 samples**. The number changes with your selection.

## 2. Edit the annotation schema

In **Setup → Assignments**, choose **Edit schema**. The schema defines what annotators can label and which codes appear in exports. **Existing assignments keep the schema they were created with.** If the rules change during a study, save the revised schema and create new assignments for the next iteration.

![Schema editor with numbered outlines around the schema name, category list, annotation level, expanded label and Save schema button](images/schema.png)

1. **Name the schema.** Before editing, choose **Download YAML** to keep a copy of the current definition. Give the draft a recognizable name, such as `HistoBias · Tone pilot 2`.
2. **Choose a category.** Select an existing category on the left or choose **+ Add category**. For a new category, enter its name, chapter and annotation level. In the two-pass workflow, **Speech object** defaults to C2. **Discursive practices** and **Speaker and audience** default to C3. Check the mapping when creating assignments.
3. **Set the annotation level.** Choose **Sentence** for a judgment about the whole statement, **Span** for a selection of exact words, or **Sentence + span** when the category can apply at either level.
4. **Define the labels.** Expand a label to edit its name, description or optional parent. Existing codes are read-only. Choose **+ Add label** to create a new code. A parent must be another label’s code in the same category. Leave it blank for a top-level label. Before removing a parent, clear or reassign its children’s parent codes.
5. **Save and check.** Choose **Save schema** and look for **Schema saved for new assignments**. Open **Preview cycles** on a sample to check the category and its labels. Use **Cancel** to leave without applying a draft.

### Example — Add a C3 span label

Suppose the next iteration asks annotators to highlight qualified claims. Choose **+ Add category**, name it **Rhetorical tone**, select **Discursive practices** and **Span**, then confirm **Add category**. Choose **+ Add label** and enter these values.

| Field | Example |
| --- | --- |
| Label name | Nuanced tone |
| Code | `tone Nuanced` |
| Description | Highlight the words that limit a claim, such as “in manchen Fällen”. |
| Parent code | Leave blank |

Save the schema. In the assignment form, check that **Rhetorical tone** is selected for C3 and record why you added it. Use the same saved schema and category mapping for everyone you plan to compare.

### Import, reuse or troubleshoot a schema

- **Import YAML** accepts a file or pasted text. Choose **Review schema** to load the draft, inspect it and choose **Save schema** to apply it. Start from **Download YAML** to keep all existing categories. Importing loads a full definition. Quote numeric-looking IDs and versions, such as `"2.1"` and `"1.5"`.
- **WP3 pilot categories** offers optional categories. Review descriptions for overlap with existing labels before adding them.
- **If saving fails**, check that the schema, categories and labels all have names. Each category needs at least one label. Codes must be unique across the schema. Check for missing parents, self-references and circular parent relationships.

## 3. Configure comparable assignments

![Assignment form showing the language dropdown, iteration settings and passage list](images/assignment.png)

1. Enter a recognizable assignment name and the recipient’s email. Select the language of the texts under **Assignment language**. Choose from German (`de`), English (`en`), Italian (`it`), Polish (`pl`) and Turkish (`tr`). Choose **C2 then C3** for two passes. This workflow assumes relevance screening happened separately.
2. Set the iteration number. Leave **Show C2 groups and spans during C3** checked to show each person their own read-only highlights. Clear it to hide that context. Record what changed in the guidelines and why.
3. Select the passages and check the category mapping below them. Create the link. For an agreement study, reuse the **same imported passages**, iteration, workflow, visibility setting and category mapping for each person. Reimporting identical text can create different sample identities.

### Keep language runs separate

Create one assignment per language for each annotator. The selected code appears alongside the assignment name and in downloaded filenames. It identifies the run and leaves the interface and source text unchanged. Filter exports by **Assignment language** in CSV or the top-level `language` field in JSON. The separate CSV **Language** column, when present, comes from the source material.

Agreement comparisons reject conflicting language codes. Older assignments without a code still work. Check their source texts before including them in a comparison.

## 4. Share access privately

![Assignment access with a fictional link, hidden demo password and invitation draft](images/access.png)

1. Copy the personal link. Check that the recipient matches this assignment.
2. Copy the password **before closing the dialog**. Send it through a separate channel. If lost, use **Show link → Reset password** and share the replacement.
3. Review the invitation draft. Copy its fields into your mail client or use **Open email app**. You still need to send the email yourself.

## 5. Review work in progress

![Assignment card with Refresh progress, two pass counts and response actions](images/progress.png)

1. Click **Refresh progress** to request current saved counts. The page does not poll automatically.
2. Read C2 and C3 separately. For example, 15/15 in C2 and 0/15 in C3 means the first pass is complete. Check the last save time before following up.
3. Choose **Preview annotations**, **CSV** or **JSON** at any stage. Partial exports can include drafts.

![Read-only preview showing export controls, group labels and spans, and speech acts](images/preview.png)

1. Enable **Show untouched samples** to include unstarted items. Download from this dialog to keep the exact snapshot you reviewed.
2. Check C2 group labels and quoted spans against the source text.
3. Review C3 decisions alongside C2. Distinguish an explicit no-label response from an unfinished item. Reopen the preview to see later saves.

## 6. Compare annotators

![Three assignments selected above C2 and C3 scorecards and the label and difference controls](images/agreement.png)

1. In **Inter-annotator agreement**, choose one assignment per person from the same iteration. Use **Add annotator** for additional people, then **Compare**. Repeat **Compare** after new saves.
2. Select a C2 or C3 card. Check the shared and excluded counts first. Only samples saved by everyone selected for that pass count. Adding a person can change which samples qualify.
3. Open **Agreement by label** and use **Differences only** to find cases to discuss.

| Measure | How to read it |
| --- | --- |
| Unanimous label agreement | All selected people chose the same decision and label set. Here 13 of 15 C2 samples match, or 86.7%. |
| Mean pairwise agreement | Each of three people forms a pair with each of the others, giving three pairs per sample. Two split votes still contribute one matching pair each. That gives 41 of 45 matches, or 91.1%. |
| Exact span F1 | Compares exact start and end boundaries. “Migranten” and “Migranten und Einheimischen” differ even when the group label matches. |
| Cohen’s κ | For two people, adjusts agreement using each person’s labeling frequencies. |
| Fleiss’ κ and nominal Krippendorff’s α | For a group, κ uses pooled response frequencies to estimate chance agreement. α compares observed disagreement with expected disagreement. |

For κ and α, **1** means perfect agreement, **0** means the chance baseline and **negative** means less agreement than expected. A dash means no score is available. For rare labels, check usage counts because shared omissions can make raw agreement look high.

Use disagreements to refine the next iteration. For example, ask which words justify a positive or neutral stance. Preserve the original responses and record the revised rule in the next assignment.
