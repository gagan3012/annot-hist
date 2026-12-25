# Sampling historical parliamentary discourse efficiently

## Decision

Keep the current sampler as a baseline. Test whether local semantic retrieval and a small, diverse batch chosen with human feedback improve the number of distinct, interpretable cases per annotation hour. Test the incremental benefit of the frontier model separately. Freeze evaluation data before tuning. This is a proposed experiment, not a result about human relevance.

## What is limiting the current sampler?

Run `node scripts/audit-sampling.cjs` against the five cached PPC pools. The audit repeats the default multi-category strategy using seeds 1 through 30, unrestricted years in the cache, decade rotation, no speaker limit, one sentence per speech row, four controls and 38 requested candidates. Counts below precede model review. A candidate appearance counts once per draw, so the same sentence can recur across draws. These repetitions measure dependence on the seed. They are not independent human annotations.

| Configuration | Sitting dates | Distinct eligible sentences | Match any cue | Outside all cue lists | Mean candidates out of 38 | Unique candidates across 30 draws |
|---|---:|---:|---:|---:|---:|---:|
| German | 12 | 6,691 | 724 | 89.2% | 38 | 440 |
| English | 9 | 754 | 108 | 85.7% | 38 | 97 |
| Italian | 8 | 952 | 135 | 85.8% | 38 | 107 |
| Polish | 7 | 627 | 74 | 88.2% | 38 | 69 |
| Turkish | 2 | 141 | 10 | 92.9% | 5.8 | 9 |

**A full batch can hide a failed search.** The English draws filled every slot but never selected an indirect-language candidate. The matched term *all* accounted for 304 of 1,140 candidate appearances. In Polish, the generalization category averaged 16.4 of 38 places while exclusion and blame averaged 1.1. The Turkish cache needs additional sittings before comparing retrieval methods. Raising the per-speech cap cannot create missing sittings.

**Coverage and relevance are different.** No-cue sentences can still enter as controls. The percentages above measure exclusion from targeted retrieval. We have no independently adjudicated labels for this audit and cannot infer recall, precision, prevalence or cost savings from it. The original two-category German review used a different draw and is unsuitable as a reference standard.

**A costly final rank cannot rescue an omitted example.** With the default budget the model scores 38 candidates to fill six targeted places, or 6.3 scored sentences per intended place before shortfalls. Those are sentences, not API calls. The current ranking also spends places on the same high-scoring patterns and can reverse the source and period mix of the draw. Its 9/12 threshold has not been calibrated against historian judgments.

## Research precedents

| Evidence | Design implication |
|---|---|
| [PopBERT, section on data and annotation](https://www.cambridge.org/core/journals/political-analysis/article/popbert-detecting-populism-and-its-host-ideologies-in-the-german-bundestag/06C14C50B50D5A7AB45C4A7C8A5AD945) started with 2,858 sentences stratified by party and dictionary score. Seven additional rounds targeted ambiguous cases and underrepresented categories. | Use multiple rounds on Bundestag data. Select the next round using actual annotation outcomes. Populism and historical bias are different constructs. |
| [ParlaSent, §3.3](https://aclanthology.org/2024.lrec-main.1393.pdf) used local lexicons and a no-seed stratum. Separate random test samples were drawn for two parliamentary pools within their length filters. | Preserve a path for unanticipated language and keep an untouched evaluation sample. Check whether HistoBias length filters discard short allusions. |
| [King, Lam and Roberts](https://onlinelibrary.wiley.com/doi/10.1111/ajps.12291) investigate computer-assisted expansion of search language. | Inspect recurring expressions in locally confirmed examples and missed cases, with period-specific expert review. |
| [Just Collect, Don’t Filter](https://aclanthology.org/2023.cs4oa-1.4/) found no significant yield improvement from either filter over the chosen German counterspeech collection baseline. | Benchmark a simple baseline before adopting a costly filter. This result concerns a different domain. |
| [Active search](https://proceedings.mlr.press/v70/jiang17d.html) optimizes discoveries under a fixed labeling budget. [Contrastive active learning](https://aclanthology.org/2021.emnlp-main.51/) selects similar examples receiving divergent predictions. | Separate finding interpretable passages from improving the detector. Use contrast pairs for boundaries such as quotation versus endorsement. |
| [Ghorbanpour et al.](https://aclanthology.org/2025.emnlp-main.1507/) use nearest neighbors with limited target-language labels for hate speech detection. | Test semantic retrieval from locally written examples. Their labeled multilingual transfer setting differs from searching unlabeled historical speeches. |
| [Stratified auditing for rare errors](https://ojs.aaai.org/index.php/AIES/article/download/31744/33911/35808) discusses sampling across classifier score strata. | Include likely misses in a probability audit. Never estimate population prevalence from a ranked shortlist alone. |

## Proposed pipeline

1. **Define the frame.** For each country, inventory the available parliamentary sources, sitting dates, chambers, speech rows, named speakers, and missing metadata. Select sittings across the study period by a documented probability design if population claims are intended. Fix a corpus revision, sampling unit and time boundaries. Keep all sentences from the same sitting together across development and evaluation. Cluster republished and near-duplicate versions across sources before splitting. Preserve original context, speaker role and historical metadata. Flag presiding officers, procedural boilerplate and length exclusions for a separate check.
2. **Reserve an evaluation sample.** Draw held-out sittings before searching. Sample eligible sentences at random within country and period. A separate audit can oversample score bands, including no match and model rejection, if the selection probabilities and band sizes are recorded. Keep this material out of example banks, prompts, calibration and active learning. Current controls are a baseline within selected dates. They do not provide this independent test.
3. **Run complementary retrieval.** Index text once. Combine lexical retrieval for local expressions, spelling variants and institutions with multilingual nearest-neighbor retrieval over the target plus short context. Give both methods the same country-period examples, including generalization, unequal treatment, blame, exclusion, solidarity, denial and ordinary references. Include implicit targets. Retrieve from the full eligible pool, even where lexical score is zero. Preserve method membership, ranks and overlap. Cache embeddings by model revision and text hash. Diverse examples from local readers should include cases that contradict a stereotype as well as ones that express it.
4. **Spend review effort in stages.** Remove repeat clusters and repeated quotations from the batch before LLM review. Cap repeated speakers and topics when they dominate. Compare a simple rank-fusion shortlist with the same shortlist reranked using the frontier model. Score interpretability, evidence and context separately from predicted bias. Keep matched counterexamples. Blind annotators to the retrieval method. Human reviewers can flag missing context, uncertainty and alternative interpretations. Record cost, time and exclusions.
5. **Adapt from adjudicated examples.** Use small batches to measure marginal yield for each retrieval method, country, period and phenomenon. Update examples, terms and, once enough labeled data exist, a lightweight classifier. Allocate discovery places to productive methods while retaining a minimum for uncovered categories, semantic-only hits and random exploration. Keep a separate queue of uncertain or contrasting cases for codebook improvement. Stop expanding a method when it mostly repeats existing clusters and no longer improves yield on development data.

## Proposed first experiment

Start in Germany after expanding sitting coverage. Hold out entire sittings. On the remaining development frame compare four methods under the same final annotation budget.

| Method | What it tests |
|---|---|
| A. Random within matched country-period strata | Baseline yield |
| B. Current cue retrieval with seeded selection | Value of keyword filtering |
| C. Lexical plus semantic retrieval with diversity selection | Value of expanding retrieval and limiting redundancy |
| D. Same candidate pool as C, with frontier reranking | Incremental value of the frontier model |

As an initial feasibility check, budget 40 final nominations per method, 160 before overlap. Use the same eligible population and shared budgets for C and D. Merge duplicate nominations for blind annotation, preserve every method membership and credit each arm for its own hits. Separately audit a random subset of rejects and no-cue material. Keep this development audit separate from the untouched test set. Use the feasibility run to plan a larger study. Do not interpret small differences as conclusive.

**Primary outcome:** independently confirmed, distinct relevant passages per person-hour including screening, full annotation and adjudication. Define relevance in advance with examples. Count a coherent group-related proposition with sufficient evidence, including denial or solidarity. Report confirmed bias cases separately. Record time for each adjudicated passage and allocate reproducible standalone costs for overlapping nominations.

**Secondary outcomes:** unique cases by mechanism, number of distinct sittings and speakers, proportion missed by the cue list, irrelevant and insufficient-context rates, cost per useful case including model fees, and agreement by label. Report uncertainty clustered by sitting when there are enough independent sittings. If D only raises model scores or loses coverage with no human yield gain, remove mandatory frontier ranking. Evaluate detector performance separately on the untouched probability sample.
