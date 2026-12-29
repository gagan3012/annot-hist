# C1 sampling evaluation

## Compare methods in the dashboard

Open **Setup → C1 · Sampling evaluation → Evaluation dashboard**. The left bars use the [30-seed benchmark](../results/c1-ppc/coverage.csv). The right bars use saved C1 judgments from the organizer’s current workspace. Choose a metric and outcome independently. The two scales measure different quantities. For example, compare cluster coverage with relevance yield to see whether methods that cover more topics also retrieve useful material.

Use the heatmap to compare the eight methods across German, English, Italian, Polish and Turkish. Switch to **C1 completion** to check how much evidence each rate has. Select a cell to inspect its language. A single assignment filter restricts C1 data only. Choose **All languages** to clear it. **Refresh C1** reloads responses on demand. Offline organizers must import returned JSON first.

Only complete method lists contribute by default. **Include partial results** adds saved judgments from unfinished lists. Within each language the dashboard pools judgments across matching assignments, then averages available language rates equally per method. Check the language counts before comparing methods. The benchmark and C1 assignments can differ in budget, seed, filters and criteria. **Export CSV** includes one row per language and method, separate controls where available, counts and rates. Empty outcome cells indicate missing evidence. No sentence text or individual answers are exported.

## Assign the same pool to multiple reviewers

In hosted Setup, choose **Screening material → Assign C1 to annotators**. Enter the first email and put the remaining emails under **Additional annotator emails**. Each address gets its own copy with identical material, order and criteria. Duplicate addresses within a batch are rejected. Copy the passwords before closing the dialog and share them separately from the links. The app sends no invitations. If creation is interrupted, refresh the assignment list before retrying.

Under **Evaluation dashboard → Inter-annotator agreement**, select a pool and optionally a method or the random controls. Selecting one assignment brings in its peers with the same language, pool, iteration and criteria. The whole-pool view counts overlapping sentences once. For each of the five questions, observed agreement is the share of matching unordered reviewer pairs. Nominal Krippendorff’s alpha weights items by their number of ratings, corrects for chance and is undefined with no category variation. Use the CSV to inspect all method subsets together.

Only items with at least two complete saved answers contribute, including from ongoing assignments. Uncertain is a category. Matching emails or offline identifiers count once per item and conflicting repeats are excluded. Unnamed copies are treated as separate people, so never give the same person multiple links to one pool.

## Build a blinded assignment

1. Open **Setup → C1 · Sampling evaluation → Create C1 pool**. Choose the expanded pool, a language and a fixed design. Leave mandatory AI review off. Run **Ordered semantic diversity** before comparing to include all eight methods. The other seven run automatically.
2. Choose **Review C1 pool** or **Compare → Evaluate methods · C1**. Check the number of methods and unique candidates. Choose **Add C1 pool to Setup**. This uses all original candidates before optional review and hand selection. It keeps your regular sampling draft.
3. In Setup, choose the pool under **Screening material**. Adapt the criteria to local usage, the active codebook and the historical period. Keep the title neutral and preview the task. Give each annotator their own copy of the same passage. Use separate passages for separate language or seed experiments.
4. Review responses under **Assignments → Preview annotations → Download method scores**. For an offline study, first import the completed JSON into the original organizer workspace. Keep the original passage and audit. The organizer joins answers by passage, ordered candidate IDs and sample positions. The assignment excludes the audit.

The presentation order is a seeded shuffle of sorted candidate IDs. An item retrieved by several methods appears once per passage. Shared controls appear in the same order as other items after shuffling and are summarized separately. Relevance includes informative counterexamples. Record explicit or implicit bias, insinuation, group reference and context sufficiency independently. A complete response requires all five judgments. An edit invalidates the saved response until the annotator saves it again.

The report is per annotator and passage. The numerator counts relevant items and the denominator includes uncertain judgments. Yield remains pending until all items for that method are saved. Implicit bias includes mixed explicit and implicit cases. An implicit reference alone does not establish bias. Preserve individual ratings before adjudication. Do not infer population prevalence, full-corpus recall or inter-annotator agreement from pooled yields.

## Check against downstream annotations

In Setup, select the same pool and choose **Assign same pool for C2 and C3**. Assign the full pool, including C1 negatives and controls, to an independent annotator. Keep the C1 responses hidden. Map group categories to C2 and discourse categories to C3. Document any schema changes. Open the C1 response under **Assignments → Preview annotations**, select the corresponding C2/C3 assignment, then **Compare saved annotations**. Download the paired CSV for the audit. The join checks the pool ID, language, text, exact sentence offsets and ordered candidate IDs.

Count C2 evidence when the annotator marked a group span or a positive C2 label, excluding explicit absence. Count C3 evidence from positive C3 sentence or shared paragraph labels, excluding WP3 confidence, context, group reference and absent or uncertain expression codes. The mapping determines what these counts mean. Othering, implicit reference and insinuation are separate indicators with empty values for unavailable code families. Only saved triples count. C2 yield requires complete coverage and is the proportion with C2 evidence. The missed-group count captures C1 negatives with C2 evidence. Investigate those cases and the uncertain cases before revising the screening criteria. A relevant C1 example can still have no positive group label, including a C3-only case. These are diagnostics, not an adjudicated gold standard.

## Automatic evaluation

The [repository results](../results/c1-ppc/) contain automatic diagnostics only. No human judgments or identifiable source records are included.

Run `npm run evaluate:c1`, then `node scripts/c1-coverage.cjs` against the expanded files in `dist/full-ppc/draw-2027-10000`. The first command runs one process per language. Set PPC_SEEDS, PPC_K or PPC_STRATA (decade or random) to change the design. For non-default runs pass the printed output directory to the second command.

The default experiment uses seeds 1–30, one sentence per PPC record, decade balancing, 4 controls and 38 candidates per method, no relevance feedback and no AI review. MMR weight is 0.35 and the adaptive threshold is 2. Each language uses its own lexical lists and cached multilingual MiniLM embeddings. Compare within the same language and seed. Repetitions share a fixed first-stage corpus draw. They are not 30 independent samples from the full corpus.

* **summary.csv** gives means, descriptive standard deviations, unique IDs and gate activations. **runs.csv** gives the corresponding individual draws. Timing includes selection on an already decoded index with five concurrent processes. It does not measure page loading.
* **coverage.csv** aggregates the extended measures by language and equally weighted language macro average. **metrics.csv** records each draw. **pooling.csv** gives required judgments per seed and language. The private per-language JSON files retain IDs, options, revision and digest.
* **ILD** equals one minus mean cosine over unordered distinct pairs. Vendi is the exponential entropy of the normalized cosine Gram spectrum. Near pairs have cosine at least 0.80. Distinct-2 divides unique within-sentence word bigrams by all such bigrams. No-cue rate uses the lexical matches recorded by retrieval. None measures implicit bias directly.
* **Coverage** counts occupied clusters divided by the number of nonempty clusters from one spherical k-means fit per eligible language pool. It uses 32 centers, seed 2027 and at most 15 iterations. Linear MMD is the Euclidean distance between mean embeddings. Lower values mean closer centroids only. Retrieval and evaluation share an encoder, so these metrics are diagnostic.
* **Jensen–Shannon divergence** uses base-2 logs on decade and party frequencies relative to the deduplicated eligible pool, with missing parties grouped. Deliberately balancing decades can increase divergence. Seed Jaccard averages set overlap over all 435 seed pairs for a method and language. This is a group statistic repeated on each corresponding metrics row.

## Expanded PPC results

The 1,200 draws cover 8 methods, 5 languages and 30 matched seeds. The 48,895 cached sentences yielded 48,530 eligible sentences after filtering and deduplication. Every draw returned 38 candidates plus four controls, all from distinct records. The seed-1 IDs matched the archived benchmark for all 40 method–language combinations.

| Method | Cluster coverage ↑ | Vendi ↑ | ILD ↑ | Linear MMD ↓ | Across-seed Jaccard |
|---|---:|---:|---:|---:|---:|
| Seeded random | 66.2% | 18.34 | .727 | .165 | .015 |
| Keyword quotas | 64.8% | 18.43 | .720 | .191 | .080 |
| Hybrid retrieval | 51.9% | 14.21 | .624 | .310 | .999 |
| Hybrid + MMR | 59.4% | 17.63 | .700 | .279 | .994 |
| Semantic coverage | 70.4% | 17.18 | .718 | .143 | .045 |
| Relevance DPP | 68.7% | 22.17 | .772 | .253 | .984 |
| Ordered semantic diversity | 73.3% | 17.59 | .681 | .147 | .895 |
| Adaptive diversification | 51.9% | 14.21 | .624 | .310 | .999 |

Ordered semantic diversity reached the most clusters, DPP maximized pairwise dispersion and Vendi, and semantic coverage came closest to the eligible centroid. The keyword baseline had the lowest decade and party divergence. These findings describe the embedding space and metadata. C1 judgments are needed to determine which methods retrieve relevant material and implicit bias.

**Gate sensitivity.** All 150 adaptive draws matched the hybrid candidate IDs in order. The threshold of 2 never activated MMR. Applying the strict gate to the observed hybrid Vendi scores gives 30 activations at 9.5, 120 at 15.2, 120 at 19 and 150 at 22.8. This diagnostic does not establish an optimal threshold. Tune on separate development data and lock settings before collecting confirmatory judgments. Since most ranked methods return nearly identical sets across seeds, treat shared items as repeated observations.

**Annotation budget.** Across 150 language–seed pools the mean was 206.15 unique candidates from 304 slots, a 32.19% reduction in candidate judgments. With controls the mean was 210.15 judgments per annotator per pool. Seed 1 needs 1,042 unique candidate judgments plus 20 controls across all languages. This is a count of items, not measured annotation time.

## Research context

* [Select, Label, Evaluate, EMNLP 2026](https://aclanthology.org/2026.emnlp-main.1160/) studies budgeted performance estimation across NLP tasks. Here the estimation target is each sampler's yield on the retrieved set. No claim of unbiased estimation on unseen items follows.
* [Incremental Pooled LLM Evaluation, 2026 preprint](https://arxiv.org/abs/2609.02745) reuses judgments across overlapping retrieval systems. C1 applies pooling to human judgments, without automatic relevance labels.
* [Reassessing Active Learning Adoption, EACL 2026](https://aclanthology.org/2026.eacl-long.120/) identifies unresolved questions about costs and tooling. The pooling report counts saved judgments, a workload proxy that does not directly establish time saved.
* [Annotator-Centric Active Learning, EMNLP 2024](https://aclanthology.org/2024.emnlp-main.1031/) motivates retaining individual perspectives for subjective tasks. C1 keeps each assignment separate.
