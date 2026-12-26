# Ordered diversity, adaptive diversification and QMAC

GitHub Pages offers eight methods. Run **Ordered semantic diversity** once to include it alongside the seven automatic draws. QMAC requires substantial computation on expanded pools, so new runs are available only through the local research server or offline benchmarks. Previously computed QMAC drafts remain available for review.

Open **Selection and sampling → Configure**. Choose a language, pool, assignment size, candidate count and balancing rule. The sampler uses the existing language-specific MiniLM index. A missing or mismatched index disables vector methods. No re-embedding or additional database migration is required.

**Ordered semantic diversity** and **QMAC** use **Run selection** so that editing a field does not launch a long computation. Run each one you want to compare on the same configuration. The preview retains matching solutions. Enter Compare to inspect the available methods, select rows and export the audit under **AI review & tools**. The basket, optional model review and manual edits follow the draw. A hand-edited or AI-reranked subset no longer has the original optimization guarantee.

## Shared design and reproducibility

The candidate budget K excludes controls. Filters, normalized text deduplication, frozen random controls and exclusion of past rounds happen first. The algorithms operate on the remaining indexed candidates. A record or speaker cap already reached by the controls removes that candidate. Each method returns exactly K distinct candidates or reports insufficient capacity. Use **No balancing** and nonbinding caps to reproduce unconstrained selection. Under balancing, PCA prioritizes the least-used stratum at each slot. QMAC cycles through nonempty strata in score order and enforces remaining capacities in every hard projection, including the 128 random baselines. These constraints are PPC extensions. Both algorithms break exact ties in seeded pool order. The two methods do not train a relevance classifier. Adaptive diversification inherits hybrid feedback.

A saved draft tracks settings, index digest and the solved indices. The audit includes solver metadata under `semanticIndex`, the draw options, original IDs, candidate scores and manual changes. For comparable results, pin the corpus snapshot, language, seed, settings, solver implementation and device. The JS and PyTorch engines implement the same objective with different random streams and floating-point precision. They can return different subsets. Repeated seeds from a fixed index are not independent corpora.

## Ordered semantic diversity

[Principled Sampler v2, Algorithm 2](https://arxiv.org/pdf/2503.10698) uses PCA of centered embeddings. The implementation diagonalizes the centered scatter matrix, sorts axes by descending eigenvalue and orients each axis so its largest absolute loading is positive. For projection p on n axes, the positive group maximizes pᵢ − Σⱼ≠ᵢ |pⱼ|, and the negative group minimizes pᵢ + Σⱼ≠ᵢ |pⱼ|. The central group minimizes maxⱼ |pⱼ|. The groups are emitted in that order. A previously chosen row is skipped in favor of the next admissible score. The paper returns 3n positions. Here n defaults to ceil(K / 3), and the output is truncated after K. Setting more components changes the balance of the prefix. The audit records component count, spectrum, phase, component and score.

## Adaptive diversification

[Finding the Right Balance, Sections 4.2–4.3](https://arxiv.org/pdf/2610.09412) gates diversification using the effective sample size of initial retrieval. PPC uses the existing unpenalized lexical–semantic hybrid draw in place of nearest-neighbor retrieval. Form the cosine Gram matrix for the initial K candidates without controls, divide by K, and normalize its nonnegative numerical eigenvalues to unit sum. ESS = exp(−Σ p log p), with zero eigenvalues ignored. Only ESS below min(h, K) triggers a fresh MMR draw on the same frame and seed. Equality keeps the initial order. The default h = 2 is the paper’s two-evidence setting, not a calibrated estimate for parliament. Set h according to the desired number of distinct directions. The audit includes initial IDs, ESS, threshold, decision and applied weight.

## QMAC

[QMAC, Eqs. 6–19 and 21, Appendix C and Table 2](https://arxiv.org/html/2611.08495v1) optimizes the binary subset jointly.

1. Subtract the eligible mean and divide each vector by its norm plus 1e-8. Compute the median unordered pair distance in a random 10% subsample, rounding down with a two-row minimum. A zero median is reported because the frequency scale is undefined.
2. Use Gaussian standard deviations [¼, ½, 1, 2, 4] divided by that median. Each band uses 1,024 frequencies. Compute real and imaginary components in batches and cache one float32 feature table (40,960 bytes per candidate, about 391 MiB for 10,000 candidates). Batching limits projection temporaries. No candidate shortlist or frequency reduction is used.
3. For each band compute the mean squared complex difference between subset and full-pool characteristic functions. Normalize each band and mean quality against the same 128 random size-K subsets. Weight the mean normalized CFD by one, subtract the weighted relative quality gain, and add mean squared logits times the regularizer.
4. Initialize every logit to log(K / (N − K)). Use sigmoid temperature one and a hard size-K forward mask. PyTorch uses a detached mask correction. The JS worker differentiates the same normalized means analytically using (featureᵢ − subset mean) / K and the sigmoid derivative. Adam uses β₁ = 0.9, β₂ = 0.999, ε = 1e-8. Keep the lowest total loss, stop after 128 non-improving evaluations or 1,024 evaluations, and restore that checkpoint for the final hard projection. K = N returns all feasible rows directly because the logit would be infinite.
5. All six text-only Table 2 presets are in `src/shared/research.js`. OpenHermes and SmallThoughts each offer 10%, 20% and 30% settings for learning rate, quality weight and regularization. The percentage identifies the source experiment. It never overrides the configured K. OpenHermes 10% is the default. For shorter diagnostic runs reduce the step cap explicitly.

### Quality adaptation

The paper uses instruction and reasoning datasets and external Qwen quality judgments. PPC retains MiniLM and uses only text quality (βtxt = 1). The default **ppc-text-v1** score adds 0.4 times the largest positive cosine with the five cached topic queries, 0.15 for each nonempty context side and 0.3 times the fraction of Unicode letters. This is a transparent task-specific heuristic. It may favor common topics or well-transcribed records and is not a validated measure of annotation quality. To supply independent scores, use **Text quality and optimization → Export eligible texts for scoring**, score those IDs and paste a JSON object mapping every ID to a finite nonnegative number. At least one score must be positive. The app never silently requests external model scoring. Baseline normalization uses ε = 1e-8. The quality values are distinct from optional post-selection AI review.

### Local tensor engine and API

The standalone and Pages builds run the full browser solver in a worker. For optional PyTorch or Optuna use an isolated Python environment at `dist/qmac-venv` or set `QMAC_PYTHON` to its interpreter. Install NumPy, Optuna and a PyTorch build appropriate for the device. Tested versions are Python 3.10, NumPy 2.2.6, Optuna 5.1.0 and PyTorch 2.11.0+cu128. Run `npm run sampling` and select **PyTorch CPU** or **PyTorch CUDA** in the QMAC settings. Only the local server exposes this compute path. A GPU error is returned directly without silently changing engines.

The local server accepts same-origin JSON `POST /sample`. It loads verified standard or expanded cached indexes. The request has `mode` (indexed or expanded), optional `digest`, and `options` matching the audit. Method keys are `ordered`, `adaptive`, and `qmac`. The response contains `batch` and, for the two optimization methods, `solution`. For instance, with a saved audit object:

```js
const response = await fetch('/sample', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({
    mode: 'expanded', digest: audit.semanticIndex.digest,
    options: {...audit.options, method: 'qmac', qmac: {
      preset: 'OpenHermes-10', engine: 'cuda', steps: 1024, batch: 128, trials: 0
    }}
  })
});
if (!response.ok) throw Error((await response.json()).error);
const {batch} = await response.json();
```

Set `components` for PCA or `vendiThreshold` and `diversity` for the adaptive rule. The QMAC API accepts `qmac.scores` as an ID-to-score object. Tensor trials are opt-in. Use 128 for the paper’s trial count. The paper does not specify the full tuning search or a PPC validation task. The local implementation seeds Optuna TPE, starts from the chosen preset and searches log-uniform learning rate [1e-4, 1e-2], quality weight [1, 100] and regularizer [1e-8, 1e-3]. It ranks trials by normalized distribution loss plus the fixed preset quality weight times normalized quality loss. This is an internal selection criterion, not downstream validation.

## Verification

Run `npm test`, then `python -m unittest discover -s tests -p test_qmac.py` in the tensor environment. Run `npm run compare:research` on the cached standard pools. For the expanded experiment set `PPC_DRAW=draw-2027-10000` and `QMAC_ENGINE=cuda`. Each run writes `research-runs.json` next to its index with IDs, embedding digest, runtime, mean pairwise cosine, and optimizer or gate diagnostics.

### PPC comparison

One seeded draw per language and method on each of two pools produced 90 draws. Each used seed 1, decade balancing, a one-sentence record limit, four shared controls and 38 candidates. The benchmark checks exact counts, unique records, unique IDs and identical controls. It uses the OpenHermes 10% preset without tuning. The table averages candidate pairwise cosine and selection time over German, English, Italian, Polish and Turkish. Smaller cosine indicates less similar embeddings within the draw. Runtimes are illustrative wall-clock seconds on the development machine, excluding initial index decoding. Expanded QMAC includes starting Python on an RTX 3050 Ti. Pool sizes and engines differ, so the columns cannot estimate a GPU speedup.

| Method | Standard cosine | Expanded cosine | Standard seconds | Expanded seconds |
|---|---:|---:|---:|---:|
| Seeded random | 0.271 | 0.271 | 0.18 | 0.62 |
| Keyword quotas | 0.272 | 0.284 | 0.10 | 0.49 |
| Hybrid | 0.351 | 0.376 | 0.40 | 1.76 |
| Hybrid + MMR | 0.282 | 0.300 | 0.38 | 1.84 |
| Semantic coverage | 0.281 | 0.275 | 0.85 | 2.91 |
| Relevance DPP | 0.222 | 0.228 | 0.38 | 1.83 |
| Ordered semantic diversity | 0.327 | 0.317 | 2.61 | 8.46 |
| Adaptive diversification | 0.351 | 0.376 | 0.37 | 1.95 |
| QMAC | 0.321 | 0.301 | 67.15 | 21.83 |

Adaptive selection retained hybrid order throughout. Expanded ESS ranged from 9.13 to 19.07, above the default of two. A separate test with h = 38 activated MMR. Expanded QMAC stopped after 142–162 evaluations. The browser and Node JS draws matched on standard German, and the local CUDA API and benchmark matched on expanded German. These tests measure implementation behavior. Evaluating research utility still requires blinded human judgments at comparable budgets.
