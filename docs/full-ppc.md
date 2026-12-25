# Full PPC sampling and comparison

The local source is [PPC at revision ca14d7aa](https://huggingface.co/datasets/gagan3012/ppc/tree/ca14d7aa8fb08f51171dff014e82b3570bcf48c6). The source snapshot occupies 19,558,604,429 bytes of Parquet data under dist/full-ppc/data. Keep that folder for new draws. The app loads a derived sample, so an annotation copy never needs the raw corpus.

## Local vector storage

The sampler stores 384-dimensional int8 MiniLM vectors in `dist/full-ppc/vectors.sqlite3`. No account, cloud key or separate database server is required. The full embedding script and local sampling server automatically reuse vectors across draws. Run `npm run vectors:import` to initialize the database from the existing five-language draw, or run `python scripts/ppc_vectors.py path/to/draw` with any standard Python installation that includes SQLite.

Keys include model revision, language, query or sentence type, source position and the exact input including nearby context. The store contains hashes and vectors, while source text stays in the local PPC files. Back up the database alongside the draw folders before clearing dist. The archived index remains authoritative for a published draw because quantized values can vary with batch composition.

SQLite stores embeddings for sampled sentences. The browser still searches the selected draw using the portable index. This does not embed all 45 million records or provide a shared cloud search service. To check reuse and invalidation, run `python tests/test_ppc_vectors.py`.

## Data pools and saved work

Open **Selection and sampling** or visit the deployment's `/setup_data/` path. The signed-in organizer can resume one unfinished draft. In the local HTML file the URL ends in `?setup_data` and the draft uses browser storage. Adding the selection to Setup completes the draft. A different pool digest prevents replay of obsolete candidate IDs.

The **Standard pool** and **Expanded pool** both support seeded random sampling, keyword quotas, hybrid retrieval and hybrid retrieval with MMR. The **Expanded pool** draws up to a rounded quota per file with a target of 10,000 sentences per language. Both use seed 2027. They overlap, so their sizes should not be added. Expanded counts are German 9,913, English 9,989, Italian 9,815, Polish 9,920 and Turkish 9,258. Both represent samples of the raw records. The Charts tab compares selection shares with the filtered, deduplicated pool. Its Sankey diagram traces candidate and control decisions, including manual additions.

For the expanded data run the scan below with `--per-language 10000`, then run the embedding script on `dist/full-ppc/draw-2027-10000`. Run `node scripts/pack-supabase-ppc.cjs --expanded` and import the private `dist/supabase-ppc/pools.sql` after applying setup.sql. Build the offline HTML after both draw directories are present. The Pages build loads the compressed pools from Supabase on demand.

## What the scan covered

| Configuration | Files | Records scanned | Indexed sentences | Distinct date strings |
|---|---:|---:|---:|---:|
| German | 55 | 4,466,585 | 2,035 | 1,122 |
| English | 115 | 17,782,842 | 2,070 | 1,933 |
| Italian | 57 | 5,151,530 | 2,052 | 1,870 |
| Polish | 82 | 15,607,398 | 2,050 | 1,562 |
| Turkish | 13 | 2,044,815 | 1,866 | 1,145 |
| Total | 322 | 45,053,170 | 10,073 | |

All 22 sources contributed. German includes Austria. The frame includes newspapers, manifestos and parliamentary material, with some dates recorded only to year or month. Restrict to comparable document types, countries and periods before making historical comparisons.

## Two stages

1. **Corpus draw.** Each file is scanned in Arrow batches. We retain records with a four-digit year prefix and at least 55 characters. The first-stage seed is 2027. A generator seeded by that number and the shard name assigns a random priority to each row. Within each language, each shard gets a quota of 2,000 divided by its shard count, rounded up. The scanner checks up to the greater of 150 records and eight times the quota in priority order. It segments in the local language, selects one eligible sentence per record, and stops at the quota. It retains 55–360 characters, terminal punctuation and adjacent context. Unfilled places stay empty. This balances physical shards and oversamples small files. These are not population weights. The scanner does not embed every sentence in the source.
2. **Retrieval.** MiniLM indexes the first-stage sentences. After normalized text deduplication, the comparison uses 10 second-stage seeds per language. Four held-out controls are identical across methods for each seed. Each method nominates 38 additional sentences. Random continues the decade-balanced control draw. Keyword uses the five local cue lists. Hybrid combines keyword bonuses with maximum similarity to five local example statements. Hybrid + diversity adds a redundancy penalty with weight 0.35. Scores use the same initial draw, so these runs measure sensitivity to retrieval seeds only. See [retrieval details](sampling.md).

The comparison records unique IDs, date strings, named speakers, source counts, cue-free selections, overlap with the keyword baseline and average cosine similarity among the 703 pairs per batch. Lower pair similarity means less redundancy in this encoder’s representation. It cannot establish better human relevance. Candidate-pool metrics precede optional model review. No machine-generated or proxy labels are used as human feedback. To evaluate reranking and active learning, collect blinded judgments and record time for a shared set of nominations, then hold out complete sittings for evaluation.

## Results for the 2027 first-stage seed

Means across five languages and ten second-stage seeds per language. All 200 batches filled 38 places. Controls are excluded from these measures.

| Method | No matching cue | Distinct sources | Named speakers | Mean pair cosine |
|---|---:|---:|---:|---:|
| Random within decades | 33.6 | 3.34 | 18.66 | 0.272 |
| Keyword | 0.0 | 3.64 | 20.14 | 0.271 |
| Hybrid | 11.2 | 3.22 | 17.80 | 0.351 |
| Hybrid + diversity | 9.0 | 3.36 | 19.78 | 0.282 |

The diversity penalty reduced mean similarity by about 20% relative to hybrid retrieval alone. The keyword baseline covered more sources on average and had slightly lower similarity. Random retrieval routinely found sentences without cues because it ignores them. Only blinded judgments can tell us whether those sentences are useful.

| Language | Hybrid without cues | Hybrid + diversity without cues | Unique hybrid + diversity IDs across ten runs |
|---|---:|---:|---:|
| German | 12 | 6 | 38 |
| English | 5 | 7 | 52 |
| Italian | 6 | 4 | 38 |
| Polish | 13 | 11 | 39 |
| Turkish | 20 | 17 | 40 |

The ranked methods are highly repeatable on a fixed pool. In German and Italian, the ten diversity draws return the same set of 38 candidates. Use a different corpus seed for independent first-stage draws, or retire the previous candidates during active learning to avoid repeat annotations. Keeping a fixed first stage is useful for paired method comparisons. Different seeds do not guarantee disjoint samples.

## Change the pool

Open the built index.html to work on the completed draw. For fresh corpus draws, run `npm run sampling` from the project root. Open the printed loopback URL, choose Setup → Selection and sampling, and expand **Draw from all local PPC files**. Select a language, set filters and year range, then enter the first-stage target, random seed and cap. Choose **Scan and index**. Adjust the date bounds explicitly to include records outside the displayed sample. The source, chamber and party menus reflect available values in the current draw. Browser storage is separate from the offline file. Each local redraw scans all shards for the chosen language and caches matched results on disk. The current pool changes for this session. Save the audit and batch before leaving. The hosted Pages shell has no access to local Parquet files.

## Reproduce on Windows

Use the existing dist/semantic-venv or create it with uv and Python 3.10. These commands require Node.js and curl. The initial download and model weights need internet. Subsequent runs use cached outputs.

```powershell
uv pip install --python dist/semantic-venv/Scripts/python.exe numpy==2.2.6 onnxruntime==1.23.2 tokenizers==0.23.3 pyarrow==25.0.1
dist/semantic-venv/Scripts/python.exe scripts/fetch-ppc.py
dist/semantic-venv/Scripts/python.exe scripts/scan-ppc.py --seed 2027 --per-language 2000
dist/semantic-venv/Scripts/python.exe scripts/embed-full-ppc.py dist/full-ppc/draw-2027-2000
npm run build
npm run compare:corpus
```

For another draw, change the seed or size in the scan, point the embedding script at its directory, and set the PPC_DRAW environment variable to that directory name before building and comparing. The build selects the original pilot if the five indexes are incomplete. The comparison requires every manifest shard and checks the data digest against the corresponding index. Outputs are coverage.csv, comparison.csv and runs.json in the draw directory.
