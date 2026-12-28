# PPC sampling benchmark

This directory records 1,200 automatic draws on five expanded PPC pools with eight methods and 30 matched seeds. For interpretations and the C1, C2 and C3 evaluation protocol see [the evaluation guide](../../docs/c1-evaluation.md).

| File | Contents |
|---|---|
| [coverage.csv](coverage.csv) | Language and macro averages including cluster coverage, lexical diversity, mean embedding distance and seed stability |
| [summary.csv](summary.csv) | Selection metrics, descriptive standard deviations, unique candidates and adaptive gate activations |
| [metrics.csv](metrics.csv) | Extended diagnostics per method, language and seed |
| [runs.csv](runs.csv) | Raw automatic draws summarized without sentence IDs |
| [pooling.csv](pooling.csv) | Unique candidates, shared controls and expected judgments per blinded pool |
| [manifest.json](manifest.json) | PPC revision, input digests, search terms and sampling settings |

Method keys follow the application. The key `plain` denotes Hybrid retrieval, `hybrid` denotes Hybrid + MMR, and `baseline` denotes keyword quotas. Timings reflect concurrent processes on one machine. The benchmark uses the same encoder as retrieval. Only human judgments on the same pool can establish relevance and annotation yield.
