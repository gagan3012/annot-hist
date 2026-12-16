# HistoBias · Admin guide

[Open the organizer portal](https://gagan3012.github.io/annot-hist/) · [Annotator guide](annotators.md)

Use this guide for the password-protected GitHub Pages edition. The example uses three Bundestag excerpts, 15 samples and fictional annotators. The numbered outlines match the steps under each screenshot.

## 1. Prepare the source material

Sign in with your organizer email and password. Open **Setup**.

![Setup with Add data, Preview cycles and Create assignment link outlined](images/setup.png)

1. Choose **+ Add data** and select the text files together. You can also use a prepared CSV.
2. After import, use **Preview cycles** on a passage to check what the annotator will see.
3. Choose **Create assignment link** when the samples are ready. Create a separate assignment for each person.

### Check the import before adding it

![Text import showing segmentation options, the highlighted target between context blocks and Add 15 samples](images/import.png)

1. Choose the sample unit and context window. For transcripts, check how the importer joins split words and handles parliamentary reactions.
2. Use **Previous** and **Next** to inspect several samples. Only **Text to annotate** is the target. Check the first and last sample of each document for misplaced context. Use **Edit prepared text** to correct segmentation or word joins.
3. Confirm the document and sample totals, then choose **Add 15 samples**. The number changes with your selection.

## 2. Configure comparable assignments

![Assignment form showing the annotator, workflow, iteration settings and passage list](images/assignment.png)

1. Enter a recognizable assignment name and the recipient’s email. Choose **C2 then C3** for two passes. This workflow assumes relevance screening happened separately.
2. Set the iteration number. Leave **Show C2 groups and spans during C3** checked to show each person their own read-only highlights. Clear it to hide that context. Record what changed in the guidelines and why.
3. Select the passages and check the category mapping below them. Create the link. For an agreement study, reuse the **same imported passages**, iteration, workflow, visibility setting and category mapping for each person. Reimporting identical text can create different sample identities.

## 3. Share access privately

![Assignment access with a fictional link, hidden demo password and invitation draft](images/access.png)

1. Copy the personal link. Check that the recipient matches this assignment.
2. Copy the password **before closing the dialog**. Send it through a separate channel. If lost, use **Show link → Reset password** and share the replacement.
3. Review the invitation draft. Copy its fields into your mail client or use **Open email app**. You still need to send the email yourself.

## 4. Review work in progress

![Assignment card with Refresh progress, two pass counts and response actions](images/progress.png)

1. Click **Refresh progress** to request current saved counts. The page does not poll automatically.
2. Read C2 and C3 separately. For example, 15/15 in C2 and 0/15 in C3 means the first pass is complete. Check the last save time before following up.
3. Choose **Preview annotations**, **CSV** or **JSON** at any stage. Partial exports can include drafts.

![Read-only preview showing export controls, group labels and spans, and speech acts](images/preview.png)

1. Enable **Show untouched samples** to include unstarted items. Download from this dialog to keep the exact snapshot you reviewed.
2. Check C2 group labels and quoted spans against the source text.
3. Review C3 decisions alongside C2. Distinguish an explicit no-label response from an unfinished item. Reopen the preview to see later saves.

## 5. Compare annotators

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
