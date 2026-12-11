# Resonance

A local audio explorer: search what was said, describe a sound, or follow a clip to acoustically similar recordings. Built with React/TypeScript, FastAPI, MiniLM, CLAP, and persistent local Qdrant.

## Run

Requires Python 3.11–3.13, [uv](https://docs.astral.sh/uv/), Node 20.19+ or 22.12+, and npm. No API keys or GPU required. First setup downloads about 1–2 GB including packages, model weights, and the source archive. CPU inference is supported and used by default.

```bash
make setup        # locked Python and JavaScript dependencies
make data         # download and select 72 real clips
make ingest       # compute embeddings and build the index; stop the API first
make serve        # build the frontend and serve everything
```

Open **http://127.0.0.1:8000**. Wait for “Search engine ready”; you can browse and play audio while models warm up. The current workspace already has downloaded audio and an index, so only `make serve` is needed here (stop any existing API on port 8000 first).

For frontend development, run `make api` and `make dev` in separate terminals, then open **http://localhost:5173**. Vite proxies `/api` to port 8000. The backend watches Python files for changes. API documentation: **http://127.0.0.1:8000/docs**.

If you see **Index unavailable**, finish `make data` and `make ingest`, then restart the API. Ingestion and the API cannot share the local Qdrant directory at the same time. Never start multiple API workers with local Qdrant. Once weights are cached, `HF_HUB_OFFLINE=1 make serve` avoids model-hub requests at startup.

## Try it

- **Sounds:** “a dog barking”, “someone coughing”, “rain on a window”, “typing on a keyboard”.
- **Speech:** “a merchant with three daughters”, “having to pay someone money”, “someone asking for pity”.
- **Combined:** searches both vector spaces and merges results.
- **Find similar:** searches using the selected clip’s actual audio vector and excludes that clip.
- Play any clip, inspect its waveform or retrieval evidence, save it locally, and filter by audio type. Playback persists across searches. `/` focuses the search field.

## Dataset and attribution

The corpus has **40 LibriSpeech dev-clean utterances from eight speakers** and **32 ESC-50 clips across eight categories**. Each speech clip is 2–10 seconds; each environmental clip is five seconds. Selection is deterministic, with at most five utterances per speaker and four distinct source recordings per sound category.

- [LibriSpeech / OpenSLR](https://www.openslr.org/12): CC BY 4.0. Downloaded through the [OpenSLR Hugging Face mirror](https://huggingface.co/datasets/openslr/librispeech_asr), pinned to a revision and verified with SHA-256. Transcripts are the provided dataset text, not generated ASR.
- [ESC-50, Karol J. Piczak](https://github.com/karolpiczak/ESC-50): overall dataset CC BY-NC 3.0; original recordings have their own attribution/license entries. Downloaded from a pinned repository revision. Full recording attribution is saved to `data/ESC-50-LICENSE.txt`. Retain it with the audio. This research demo is not a commercial redistribution package.

Every clip includes source ID, URL, license, duration, sample rate, waveform peaks, and content hash in `data/manifest.json`. Audio and downloaded artifacts are gitignored; reproduce them with `make data`. Sound labels are displayed and used as evaluation judgments; **they are never embedded or included in search text**. Sound retrieval therefore uses the waveform, not a category lookup.

## Architecture

```text
Offline:  download → validate/select → mono/resample → embed → Qdrant
Online:   React → FastAPI → query encoder → vector retrieval → ranking → playable results
Storage:  Qdrant named vectors + metadata payload; audio files on disk
```

One vector record per clip:

| Vector | Model | Dimensions | Indexed content |
| --- | --- | --- | --- |
| `transcript` | `sentence-transformers/all-MiniLM-L6-v2` | 384 | Speech transcript only |
| `audio` | `laion/clap-htsat-unfused` | 512 | Actual audio, for every clip |

CLAP’s text encoder supports descriptions matched directly to audio embeddings. MiniLM handles transcript meaning in its separate vector space. Vectors are normalized and searched with cosine similarity. Audio is converted to mono at 48 kHz for CLAP; original playback files are preserved. Longer recordings are rejected rather than silently truncated. Model and dataset revisions are pinned in code and index metadata.

Combined search retrieves up to 50 candidates per space, standardizes cosine scores **within each candidate list**, then ranks clips by their strongest standardized signal. Taking the maximum avoids favoring speech merely because it has both vectors. This is an unsupervised baseline, not calibrated relevance confidence; a large relative outlier can still be irrelevant. Summed reciprocal rank fusion is retained as an eval baseline to show its coverage bias on this mixed corpus. Single-space search preserves cosine ranking.

Ingestion caches embeddings by audio hash, transcript, preprocessing version, and resolved model revisions. Rerunning ingestion reuses unchanged embeddings. Models load once per API process; bounded query caches avoid repeated encoding. The local index is accessed under a lock, and readiness checks catch missing/incomplete indexes and model revision mismatches. No queue, SQL database, LLM generation, or external inference service is needed at this size.

## Validation and evals

```bash
make test                    # backend contracts, lint, production frontend build
PLAYWRIGHT_BROWSERS_PATH=.cache/playwright npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH=.cache/playwright npx playwright test
make eval                    # run with the app listening on port 8000
```

Browser checks exercise real playback, text/sound search, similar clips, bookmarks, filtering, keyboard focus, desktop/mobile layout, and automated accessibility rules. Screenshots go to `test-results/`.

The evaluation CLI compares transcript-only, audio-only, combined, and RRF retrieval with fixed speech paraphrases and sound descriptions. It reports Recall@5, nDCG@5, success@1, per-query results, and observed request latency. Audio-example evals exclude the query recording. See `evals/README.md` for judgments, methodology, and measured results.

## Limits and next steps

- This is a small curated demo corpus, not conversational support data. A pricing question may have no relevant recording.
- Retrieval always returns nearest neighbors; there is no calibrated “no match” threshold. Cosine values and fused scores are not probabilities.
- CLAP similarity captures acoustic content and context; similar voice or ambience does not guarantee similar spoken meaning.
- Query-relative normalization depends on the candidate distribution. The small eval set is diagnostic, not a general benchmark or proof of model generalization.
- Saved clips live in browser local storage. There are no accounts, user uploads, or microphone recording.
- Local Qdrant is a single-process demo choice. For concurrent ingestion or deployment, switch to Qdrant server and object storage; keep the retrieval interfaces.

Future priorities: broader relevance judgments, calibrated abstention, lexical retrieval for exact phrases, overlapping segments for long recordings, and audio uploads with size/duration limits.
