# HistoBias Annotation Lab — ACL 2027 system demonstration plan

**Working title**
HistoBias Annotation Lab for Studying How Prior Annotations Shape Historical Discourse Judgments

## Draft abstract

Historical discourse annotation often asks readers to identify a social group and then interpret what a speaker says about it. Showing readers their earlier selections may help them recover relevant evidence, but it may also steer later judgments. We present HistoBias Annotation Lab, a browser-based system for studying this design choice. Organizers configure separate passes for group identification and speech-act interpretation and control whether the second pass displays earlier evidence. Annotators can consult historical context and a modernized reference while selecting evidence in the source passage. The demonstration follows a passage from assignment creation through disagreement inspection. An optional post-task survey connects usability, perceived workload and satisfaction to the assigned workflow. We describe a counterbalanced evaluation that pairs these measures with independent assessments of annotation quality.

This draft describes the system and study design. Replace the final sentence with measured results and uncertainty after data collection. Check the ACL 2027 call when available. The [2026 demonstration call](https://2026.aclweb.org/calls/system_demonstration/) is provisional guidance only.

## Live demo in three minutes

1. **0–45 s** — Show a synthetic passage such as “They call the newcomers a burden. I reject that description.” Ask whose attitude the negative phrase expresses. Show how to retain the original wording alongside a reference.
2. **45–100 s** — Use two prepared copies of the same example. Mark “newcomers” in C2. Open C3 side by side with C2 highlights visible and hidden. Show the evidence a reader has when judging attribution. Readers can still revisit C2 in both conditions.
3. **100–140 s** — Compare two simulated readers within the same condition. Show agreement on group boundaries alongside a difference in interpretation. Identify simulated records throughout the demo.
4. **140–180 s** — Show the post-task form, then open a completed synthetic response in the organizer preview. Explain how the copy ID joins a survey row to annotations. Keep real participants and private guidelines out of public materials.

## Running evaluation mode

In Setup, create a copy or link, select **Evaluation mode** and optionally enter a neutral block identifier. Use a new assignment for each participant and condition. The survey is in English. Existing assignments are unchanged.

After completing the task, select **Evaluate**. The button is available earlier so moderators should give an explicit stop cue. The survey is optional and does not affect progress. Within a survey, provide all displayed ratings. Back preserves selections. Unsaved selections last only until reload. Saving again replaces the previous submission. Hosted users should wait for the normal save confirmation.

For offline collection, return **Download responses → JSON → Entire collection** after saving. Import that JSON in Setup. In the response preview, select **Evaluation CSV**. Annotators can also obtain this file from Download responses. The annotation CSV and single-passage JSON exclude the survey. The full JSON may contain names and email. The survey CSV omits both, but copy IDs and timestamps can still link to individuals. Obtain consent, keep the participant key separately, and restrict raw data access.

## Study and analysis

**Primary question** — Does displaying C2 evidence during C3 change perceived workload? Use the same two-pass workflow, texts across the study, training, category definitions and interface in both conditions. Change only the C2 display setting. Hiding the summary cannot eliminate memory or prevent revisits.

- Recruit readers with proficiency in the source language and record historical expertise. Pilot comprehension and timing before determining sample size for a meaningful paired difference.
- Prepare matched passage sets X and Y, balanced by length, period and difficulty. Allocate participants evenly to visible X then hidden Y, hidden X then visible Y, visible Y then hidden X, or hidden Y then visible X. Each reader sees each passage once. Ensure multiple independent readers per passage per condition.
- Collect one survey immediately after each block, before discussion. Maintain a separate block log with pseudonymous participant, copy ID, order, stimulus set and completion. Report eligible assignments, submitted surveys and missing pairs by condition.
- Estimate the within-reader difference in Raw NASA-TLX (visible minus hidden) with a participant-level bootstrap 95% interval. Report order and passage-set sensitivity. Treat SUS and Q11 as secondary. Show distributions for individual satisfaction items and report NA separately.
- Compute C3 label agreement within each condition on shared passages using nominal Krippendorff’s alpha when enough readers overlap. Report coverage, skipped cases and label prevalence. Use C2 exact span F1 as a descriptive check. Review disputed attributions with independent experts blinded to condition and report defensible alternative readings. Agreement alone cannot establish validity. A self-report about influence cannot establish anchoring.
- An optional flexible-workflow arm can investigate staging. A comparison with another platform needs equivalent tasks, training and an external survey with identical wording. This experiment alone cannot support a superiority claim over other platforms.

## Export dictionary

One evaluation CSV row represents one assignment. Join copy_id to Copy ID, then aggregate annotations per reader before comparing survey outcomes. Avoid counting repeated annotation rows as independent surveys.

| Fields | Interpretation |
| --- | --- |
| condition, workflow, iteration, show_c2, submitted_at | Organizer tag, actual workflow, iteration, C2 display setting for passes, submission time in UTC |
| sus1–sus10, sus | [Brooke SUS](https://hci-studies.org/methods-and-measures/downloads/SUS_Brooke1996.pdf), agreement 1–5. Add odd ratings minus one and five minus even ratings, then multiply the sum by 2.5. Higher indicates greater perceived usability on a 0–100 scale. |
| mental, physical, temporal, performance, effort, frustration, raw_tlx | [NASA-TLX](https://www.nasa.gov/wp-content/uploads/2026/03/nasa-tlx-v1-0-searchable-text-and-forms.pdf) dimensions presented as numeric 0–100 choices in steps of five. Performance runs from good to poor. Raw TLX averages all six without pairwise weighting. Higher means greater reported workload. |
| q1–q4 | Group selection, annotation levels, guidelines, historical context |
| q5–q7 | Concentration across passes, usefulness of prior annotations, unwanted influence. Q5 appears for cycles and passes. Q6–7 appear when previous annotations are displayed in those workflows. |
| q8–q11 | Confidence, repetition, future use, overall satisfaction |

The custom items use 1–7 agreement. NA means explicitly inapplicable. Blank means omitted by design. Q7 and Q9 express negative experiences. Report items separately, without claiming a validated composite. Compare only items administered in both conditions. See [question wording](../src/client/evaluation.js).

## Paper structure

Lead with the attribution example. Situate the contribution alongside [INCEpTION](https://inception-project.github.io/documentation/latest/user-guide) and [Label Studio](https://labelstud.io/templates/named_entity). Describe schema snapshots, pass dependencies, original-text offsets, offline and hosted storage, and scoring. Show a paired C3 screenshot and disagreement example. Report participant characteristics, outcomes with uncertainty, limitations, ethics and a reproducible synthetic demo. Verify release permissions, anonymous access and venue requirements before submission.
