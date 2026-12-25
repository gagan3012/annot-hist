# Multilingual PPC sampling and selection

## Preparing an annotation batch

Open **Setup → Selection and sampling** and choose the language, filters, balance, caps and assignment size. The **Configure** preview shows the filtered pool, planned assignment, and decade shares for the draw before review. **Compare methods** compares random, keyword, hybrid, MMR, semantic coverage and relevance DPP draws on the same indexed records. Only random and keyword are available without an index. Legacy rules and controls-only assignments skip comparison.

**Compare methods** shows the same draw position in each column. Narrow windows have two method selectors. Use **Unique only** to hide sentences found by multiple methods. **How to compare** explains the methods and shows coverage statistics.

**Use this draw** changes the active draft. **Select** adds an individual sentence to the active draft, even from another column. Shared picks count once. A mixed selection keeps its original base draw and records additional rows, their source method and available ratings under `manualAdditions` in the audit. Record and speaker limits still apply. If AI review is required, review the base draw and any other source draws before combining candidates. Applying a new review replaces manual choices.

**Select** shows the proposed annotation batch. Use the filter to browse all sentences or controls. Clear candidates to choose by hand, or restore automatic picks. **AI review & tools** contains AI review, feedback for hybrid draws and the audit download. Switching methods preserves separate drafts while the dialog stays open with the same design and round. Use the basket in the footer to inspect selected sentences. **Confirm** shows the actual counts and lets you name the passage and choose whether to extend the schema. Adding the passage to Setup saves the active selection and its audit. Annotators see the sentences and source context without the comparison or review scores.

**Charts** compares the eligible pool with the selection by decade and party. The Sankey diagram tracks sentences in the current draw and manual additions. The overlap matrix reports shared candidate IDs divided by the union of candidate IDs for each pair of methods. The semantic diversity histogram uses all unordered pairs of selected sentences, including controls, and their MiniLM cosine similarity. Inspect the closest pair to check for repetition. Measuring annotation quality requires separate judgments.

For an unfiltered random comparison, disable reranking and retain the initial picks. Manual changes or model review can change the distribution. Relevance and bias require independent human judgments.

The [full-corpus workflow](full-ppc.md) takes precedence when all five corpus indexes are present. The fixed-window instructions and counts below document the original pilot. Set PPC_PILOT=1 before building to reproduce that version.

## Two further selection methods for PPC

These methods reuse normalized multilingual MiniLM embeddings. They share the configured eligibility filters, seeded ordering, controls, record and speaker caps, and least-represented stratum rule with the hybrid methods. Comparisons use the same pool within each language. The diagrams and audit identify the selection objective. Scores have different units across methods.

### Semantic coverage

[Bae, Noh and Sutherland (2024)](https://arxiv.org/abs/2407.12212) study generalized coverage in low-budget active learning on image classification tasks. Our text adaptation estimates the objective over at most 128 anchors, taken from the seeded permutation after controls and exclusions. All remaining eligible sentences can be selected, including the anchors. For each anchor, track the maximum positive cosine similarity to any selected candidate, starting at zero. Pick the candidate that produces the largest mean improvement. The audit stores the anchor IDs and per-pick gains.

This arm is query-independent. The shared comparison still requires a search category for the other methods. Topic matches are descriptive only. Previous exclusions apply, but relevance feedback does not reweight this arm. Small or unusual groups may be missed by the anchor sample. Repeating seeds helps measure that sensitivity.

### Relevance DPP

[Wang et al. (EMNLP 2024)](https://aclanthology.org/2024.emnlp-main.74/) use a determinantal point process for selective annotation. [Du et al. (EMNLP 2025)](https://aclanthology.org/2025.emnlp-main.1376/) study nonsymmetric correlations for in-context example selection. Our implementation uses a symmetric, relevance-weighted DPP and [incremental Cholesky updates](https://papers.neurips.cc/paper/7805-fast-greedy-map-inference-for-determinantal-point-process-to-improve-recommendation-diversity.pdf). It does not reproduce either paper’s language-model scoring or training.

For unit embedding rows X and diagonal weights Q, the kernel is Q (XXᵀ + 0.01 I) Q. Each diagonal weight is exp(utility). Greedy fixed-budget MAP selection maximizes the incremental log determinant subject to the same draw constraints. The score is twice the current utility plus the log residual variance after projecting against earlier selections. The ridge keeps duplicate directions finite. This is deterministic greedy selection, not a random draw from a DPP. Initial utility is hybrid relevance. After training, the same feedback blend and every-fourth uncertainty step used for hybrid retrieval apply. Switching utility during an active round means the objective changes within that round.

### Evaluation

Run `PPC_DRAW=draw-2027-10000 node scripts/compare-corpus.cjs` followed by `node scripts/measure-coverage.cjs` with the expanded local indexes. This benchmark used PPC revision `ca14d7aa8fb08f51171dff014e82b3570bcf48c6`, five languages, seeds 1–10, decade balancing, one sentence per record, four shared controls, and 38 candidates per draw. No AI review or feedback was applied.

| Method | Mean pair cosine ↓ | Mean reference coverage ↑ | Mean candidates without cue |
|---|---:|---:|---:|
| Seeded random | 0.275 | 0.527 | 34.36 |
| Keyword quotas | 0.283 | 0.518 | 0 |
| Hybrid retrieval | 0.376 | 0.506 | 4.80 |
| Hybrid + MMR | 0.300 | 0.499 | 3.40 |
| Semantic coverage | 0.282 | 0.559 | 33.52 |
| Relevance DPP | 0.228 | 0.475 | 5.56 |

Each cell averages 50 language–seed combinations. Pair cosine measures similarity among candidates. Reference coverage measures the mean maximum positive cosine between a reference and any of the 38 candidates. Within each language and seed, sort pool IDs by SHA-256, exclude all control and candidate IDs from all six draws, then take the first 256 remaining IDs as common references. These references can include unselected anchors. This diagnostic uses the same embeddings and pools as selection and cannot establish generalization.

Seeds are repeated draws from a fixed index. In German, Italian, Polish and Turkish, Relevance DPP returned the same set of 38 candidates across all ten seeds. English yielded 48 distinct candidates. Semantic coverage yielded 276–349 distinct candidates per language. The seed changes the reference sample for coverage, whereas DPP uses the seed for control selection and tie resolution. Do not count ten runs as ten independent batches.

For the annotation study, pool and deduplicate nominations, conceal method and scores, and assign language-qualified reviewers. Compare verified relevance per hour, distinct group references, implicit references and disagreement at equal annotation budgets. Report by language and time period. Keep a separate probability sample to estimate prevalence.

## Compare retrieval methods

Open the rebuilt local index.html, choose Setup → Selection and sampling, and select a language. **Hybrid + diversity** uses the local multilingual index. **Keyword baseline** retains the original lexical sampler and the German pilot preset. Both honor the same corpus filters, initial random controls, candidate budget, seed, strata and speech limits. For a controls-only draw set assignment size equal to the control count. For the original German example, select Keyword baseline first.

1. **Prepare sample** shows the two candidate pools side by side in hybrid mode. The comparison counts dates, named speakers, overlap and sentences that matched no enabled lexical cue. The audit saves both ID lists. It measures candidate coverage before model review.
2. **Require AI review before assignment** is off by default. Select sentences manually or use **AI review & tools** for optional AI review. Use `npm run sampling` with OPENAI_API_KEY in the shell, or export batch.json, run `node scripts/rank-ppc.cjs batch.json review.json`, and import the review. The default model is gpt-5.5. The service receives candidate IDs, dates, sentence text and context. Controls, method scores and relevance judgments stay out of the prompt. Review uses the same acceptance rule for either method. By default, the first candidates in retrieval order are preselected and you can change them before assignment.
3. **Active learning** uses organizer judgments of usefulness. Mark candidates Relevant or Other after reading the context. Include useful rebuttals and negative examples according to the research question. These judgments are independent of the annotation schema and LLM score. The app does not automatically treat a returned bias label as a relevance judgment.
4. **Learn and draw next round** retires all current hybrid candidates, including unjudged ones, and keeps the controls fixed. With at least one example of each class the app fits a class-balanced regularized logistic regression on the marked embeddings. Before both classes are available it continues diversity retrieval. Each fourth learned acquisition emphasizes uncertainty. With limited labels the relevance estimates are provisional.
5. **Save feedback** exports a separate file. Use **Resume feedback** under the same language, seed, filters, terms, candidate budget, diversity and index. Save before changing settings or closing the dialog. Save a separate audit for each round to retain its scores and overrides. No training service is required.

### Retrieval and reproducibility

The index uses quantized Xenova/paraphrase-multilingual-MiniLM-L12-v2 at the revision pinned in scripts/index-ppc.py. Each representation starts with the sentence, then up to 90 characters from each adjacent sentence. Input is truncated at 128 tokens. The index stores 384-dimensional mean-pooled vectors and five local example statements per language. Inspect these under Semantic retrieval and diversity. Editing terms changes the lexical bonus. Clearing a category disables that example. The custom field is lexical only.

Initial relevance is 0.8 times the largest enabled cosine similarity plus 0.11 per matched category, capped at a 0.20 lexical bonus. Learned retrieval uses 45% of this initial score and 55% of the classifier estimate. Within the least represented available strata, greedy selection maximizes (1 − diversity) × utility − diversity × maximum nonnegative similarity to earlier picks. Default diversity is 0.35. Uncertainty picks use 1 − 2 × |p − 0.5| as utility. These parameters are starting assumptions requiring validation. The baseline category quotas do not constrain hybrid retrieval.

The index is bound to the exact cached data by SHA-256. A browser-only source refresh switches to keyword sampling. To update all five offline indexes from the public PPC windows, run the following from the project root. Omit the first command to retain existing snapshots. The initial index run downloads model weights. Subsequent unchanged builds reuse the local vectors.

```powershell
node scripts/ppc-pilot.cjs all
uv venv dist/semantic-venv --python 3.10
uv pip install --python dist/semantic-venv/Scripts/python.exe numpy==2.2.6 onnxruntime==1.23.2 tokenizers==0.23.3
dist/semantic-venv/Scripts/python.exe scripts/index-ppc.py
npm run build
node scripts/compare-ppc.cjs
```

The comparison writes dist/retrieval-comparison.json. The generated pools, weights and indexes are local build files. The Pages build excludes these cached pools and indexes. Shared HTML assignment copies exclude them too. To measure usefulness, blind raters to retrieval and evaluate distinct confirmed examples per hour on common held-out sittings. The automated report cannot establish improved accuracy.

See the [30-seed audit and research design](sampling-research.md) for measured coverage, relevant studies and a proposed comparison of retrieval methods.

## Configure a study

Use Setup → Selection and sampling. Choose one language per draw. Run `node scripts/ppc-pilot.cjs all` and then `npm run build` to rebuild the offline language pools. Substitute a single language code to refresh just one. The browser can refresh individual pools from PPC. Enter up to 30 non-overlapping row offsets in Advanced settings and select Refresh from PPC. A browser refresh lasts for the current sampling session. Keep the exported batch and audit.

| PPC configuration | Country | Eligible sentences in the current cache | Sitting dates |
| --- | --- | ---: | ---: |
| German (de) | DE | 6,696 | 12 |
| English (en) | GB | 754 | 9 |
| Italian (it) | IT | 1,013 | 8 |
| Polish (pl) | PL | 628 | 7 |
| Turkish (tr) | TR | 141 | 2 |

These fixed windows provide unequal coverage. To compare countries, first align periods, source types and chambers and review the terms with local experts. The windows do not justify estimates of national prevalence. The German configuration retains Bundestag records. The others retain parliamentary speeches for the indicated country. Segmentation uses each language’s locale. For duplicate normalized sentences, the first occurrence survives. Near duplicates may remain.

Choose decade, year, source, party or chamber to rotate through strata, or disable balancing. These choices affect the draw before ranking. Each round visits each remaining stratum once. The optional speaker cap uses normalized names, so spelling variants may split a speaker and namesakes may be combined. Missing names are exempt. The speech cap uses the PPC row because source document IDs can recur. The original German pilot alone retains its document-based grouping.

For random sampling alone, make controls equal to the assignment size. Otherwise controls are drawn before search. Edit or clear terms for indirect language, group references, generalizations, exclusion and blame, rights and solidarity, and custom terms. The terms are starter lists. They require local validation. Each enabled category gets an equal integer quota. Remainders go to earlier categories. A sentence can match multiple categories but can be drawn only once. A second pass fills shortages from the other categories in display order. Each draw records all matched categories, source rows, limits and counts. Inspect the selected distribution after model ranking, as coverage can change.

## Reproducing the original German pilot

Select German and **Original German pilot · two categories**. Keep the default dates, balancing, seed, speech limit and counts. The following study description applies only to that preset.

### Methods text for the ACL demo

We used a two-stage, decade-stratified sampling design with a random comparison arm and targeted linguistic retrieval. We drew on the German train split of the [Political Parliamentary Corpus](https://huggingface.co/datasets/gagan3012/ppc). We purposively chose 12 windows of 50 consecutive records spanning Bundestag sitting dates from 1950 to 2026. Within those windows, we retained 452 speech rows with eligible text across 212 document IDs. German sentence segmentation yielded 6,696 eligible units, of which 6,691 remained after normalized text deduplication. We retained the previous and following sentence when available, limiting each to 450 characters within the same speech.

Using the seed `Bundestag`, we shuffled the pool and cycled through decades without reusing a speech ID. We reserved four random controls before applying any retrieval cues. We selected 19 sentences with potential indirect cues and 19 with group-related lexical cues. The indirect arm had first choice in case of overlap. These retrieval categories do not establish whether a passage expresses bias.

We used an illustrative Codex review of the 38 candidates to assess the strength of group evidence, adequacy of context and usefulness for studying interpretation. Each dimension was scored from 0 to 4. We retained accepted items scoring at least 2 on every dimension and 9 of 12 in total. Ten candidates passed. The six highest-ranked candidates comprised two indirect-cue and four group-cue examples. Ties followed retrieval order. We included all four unscored controls, giving ten samples for the demonstration. The final six targets come from ParlaMint DE beta. Source composition and decade coverage change during ranking.

This is a feasibility demonstration. The comparison arm comes from purposively chosen dates, and four controls are insufficient for population estimates. The scores are judgments of annotation value, not ground truth, probabilities or estimates of bias. Have local experts assess the selected items and a blinded sample of rejects. For a larger study, evaluate yield on held-out sessions, report exclusions and source coverage, and check for repeated speeches across corpora and different IDs. A live API run may change scores and selections. Report its actual model and counts separately.

## How to reproduce

1. Run `npm run pilot` to retrieve the windows and build the offline app. The downloaded pool stays in `dist/bundestag.json`. A plain build without that cache starts from the smaller supplied CSV. The offline workspace can also refresh directly from Hugging Face when network access permits.
2. Open Setup → Selection and sampling. Name the passage and set the inclusive year range and party. The years default to the first and last available years. Set **Maximum sentences per speech** from 1 to 500. The default of 1 reproduces the original pilot. This cap applies to the combined draw before ranking. At a limit of 3, a speech with 1 control can contribute up to 2 candidates. Model rejections do not release places. Context sentences do not count.

   Enter the assignment size, controls within that total, and candidate pool size. A total of 10 with 4 controls leaves 6 places after review. Set controls equal to the total for a random-only assignment. Inspect **Sampling method and counts by decade** before choosing **Prepare sample**. Advanced settings defaults to seed 1. To reproduce the original German draw, use seed 3437729852 and the legacy rules with the original data.
3. For model review, set OPENAI_API_KEY in the shell, optionally set PPC_MODEL (default gpt-5.5), and run `npm run sampling`. Open the printed loopback URL. This is a separate browser storage origin. Use **Run OpenAI review** to confirm a paid call. The local server sends target IDs, dates, text and adjacent context in batches of ten. It omits party and speaker fields, although names may appear in speech text. Controls are withheld. Keep keys outside HTML and Git.
4. Alternatively, export batch.json and run `node scripts/rank-ppc.cjs batch.json review.json`. Use a new output filename for each run. Import the resulting review into the same draw. Missing or duplicate IDs, incomplete ratings and invalid scores are rejected.
5. Inspect candidate explanations and use the checkboxes to override rankings. Download the audit JSON. Adding the selection creates a passage in Setup with an audit download. Audit entries include the speech cap, decade counts, draw, retrieval group, source row, raw text, ratings, automatic selection and final IDs. Assignment copies omit the audit and order samples by source ID. Preserve the actual batch because upstream data and ICU segmentation can change.
6. Keep the schema extension checked to add five categories to the active schema for new assignments. Existing copies retain their original schema. C2 records reference type and a possible inferred group without requiring an invented span. C3 records bias expression, inference mechanism, contextual requirements and confidence, with optional proposition and alternative reading fields. Use **No supported bias** for mere mention and **Uncertain bias** when interpretations compete. The C2 context switch also controls visibility of the inferred group.

## Retrieval details

The [sampler](../src/shared/sampling.js) lists exact PPC row offsets, filters, German regular expressions and randomization. The 12 windows cover 12 dates, not complete decades. Targets have 55–360 characters and terminal punctuation. Text normalization ignores case, spacing and punctuation for duplicate detection. Indirect expressions include *gewisse*, *angeblich* and *wir alle wissen*. Explicit cues include forms of *Flüchtling*, *Frauen* and *Arbeitnehmer*. Group terms can match institutions and indirect cues can be literal. Records may match both rules. When one cue pool runs out, the other can fill remaining target slots.

See the [model rubric](../scripts/rank-ppc.cjs), [saved illustrative review](../scripts/ppc-review.json) and [evaluation protocol](evaluation.md). The review supports sample selection only. Annotators independently decide whether a group or insinuation is present.
