# Cadence

A local audio dataset curation workspace for engineers. Find clips by content and metadata, inspect annotations, build named collections, and export reproducible training or evaluation data.

## Run

Requires Python 3.11–3.13, [uv](https://docs.astral.sh/uv/), Node 20.19+ or 22.12+, and npm. No API keys or GPU required. First setup downloads roughly 1–2 GB of packages, pretrained weights, and source archives. Everything runs locally after setup.

```bash
make setup        # install locked dependencies
make data         # download and select 112 real clips
make ingest       # build the vector index; stop the API first
make serve        # production frontend and API on one port
```

Open **http://127.0.0.1:8000**. The header shows “Ready” when search models have loaded; metadata filtering, playback, and export remain available while they warm up. This workspace already has the data and index, so only `make serve` is needed when restarting it. Stop an existing API on port 8000 first.

Development: run `make api` and `make dev` in separate terminals, then open **http://localhost:5173**. Vite proxies `/api` to port 8000. Interactive API documentation: **http://127.0.0.1:8000/docs**.

If you see **Index unavailable**, finish `make data` and `make ingest`, then restart the API. Ingestion and the API cannot access local Qdrant simultaneously. Use one API worker. Once weights are cached, `HF_HUB_OFFLINE=1 make serve` avoids model-hub requests at startup.

## Curate a dataset

1. **Find eligible audio.** Filter by duration, source, emotion annotation, language, original sample rate, channels, measured silence, or clipping. Filters run before vector retrieval.
2. **Optionally rank by meaning or sound.** Transcript search uses MiniLM; acoustic search uses CLAP against actual waveforms. Combined search merges both. “Find similar” uses an existing audio vector and excludes its source clip.
3. **Inspect.** Read transcripts, preview waveforms, inspect provenance and licenses, and compare result distributions. Emotion labels explicitly show source annotation and acted delivery. Unknown emotion is not neutral.
4. **Select and collect.** Select individual clips or all current results. Selection can span searches. Named collections preserve fixed clip IDs and a selection snapshot in browser local storage. Existing bookmarks migrate to a “Saved clips” collection.
5. **Export.** Download CSV/JSONL manifests or a ZIP containing audio, a JSONL manifest, selection metadata, and attribution. ZIP exports preserve full recordings by default. Optional audio-format settings support mono conversion and resampled PCM16 WAV.

Use the Duration filter for 10–15 second clips, choose “angry” in the Emotion filter, or use Acoustic search for “a dog barking”. Short emotion requests such as “angry”, “anger”, or “angry speech” select supplied emotion annotations, with other active filters preserved. The interface shows the interpreted emotion, and exports retain the resolved filter. Longer or ambiguous queries such as “anger management”, “not angry”, or “angry dog barking” remain semantic searches. This does not add inferred emotion labels.

The interface distinguishes matching metadata from ranked results. Semantic search defaults to the top 50 eligible candidates; selection applies to the displayed results, not every clip that passed the filters. Result summaries describe returned rows. Selections can include clips from earlier views; their IDs are authoritative, and the saved snapshot records the active query/filter state at save time.

## Corpus and attribution

| Source | Selected audio | Annotation |
| --- | --- | --- |
| [LibriSpeech / OpenSLR](https://www.openslr.org/12) | 48 utterances, eight speakers: 40 at 2–10s, eight at 10.5–20s | Provided transcripts; read English speech |
| [ESC-50, Karol J. Piczak](https://github.com/karolpiczak/ESC-50) | 32 five-second clips, eight sound categories | Environmental event categories; no invented transcript |
| [RAVDESS, Livingstone & Russo](https://zenodo.org/records/1188976) | 32 speech recordings, four actors × eight emotions | Acted source emotion labels, normal intensity, supplied statement text |

LibriSpeech is CC BY 4.0, downloaded from its pinned [OpenSLR mirror](https://huggingface.co/datasets/openslr/librispeech_asr) with SHA-256 verification. ESC-50 is overall CC BY-NC 3.0, with per-recording attribution preserved in `data/ESC-50-LICENSE.txt`. RAVDESS is CC BY-NC-SA 4.0, downloaded from the official immutable Zenodo record and checked against its published MD5; attribution is in `data/RAVDESS-ATTRIBUTION.txt`. Retain source notices and review licenses before training, commercial use, or redistribution.

RAVDESS labels describe actors' instructed recording conditions. They do not establish a person's internal emotional state or spontaneous real-world delivery. Other sources have no emotion annotation. Sound category labels and emotion labels are **never embedded or used to manufacture text captions**. They are separate metadata filters and evaluation judgments.

`data/manifest.json` records IDs, source splits, source URLs, speaker/source groups, languages, annotation origins, original audio properties, measured quality fields, hashes, and waveform peaks. Selection is deterministic. ESC source recordings are distinct. Source revisions and model revisions are pinned. Audio and generated artifacts are gitignored; `make data` recreates them.

## Measured properties and exports

Silence is the fraction of approximately 20ms frames whose RMS is below −40 dBFS. Clipping is the proportion of samples with absolute amplitude ≥0.999 full scale. These are heuristic measurements, not SNR, perceptual quality, or proof of recording defects; pauses may be desirable data.

Exports preserve original duration, transcript, source split, file hash, and provenance. Optional format conversion records both original and output sample rates and channels, recomputes waveform measurements, and hashes the output. Duration-changing exports and automatic train/validation/test assignment have been removed. The existing `source_split` and speaker/source grouping metadata remain available for downstream dataset preparation.

ZIP manifests use relative `audio/` paths. Manifest-only exports include relative paths plus original API audio URLs; they do not contain or transform audio. Audio transformations require ZIP format. Each export includes explicit selected IDs, the query/filter snapshot, model/index versions, and a content fingerprint. Manifests are portable and exports retain source restrictions. Local exports are limited to 2,000 clips and 500 MB of source audio per request.

## Architecture

```text
Offline: download → validate/select → measure → embed → Qdrant
Online:  filters → eligible corpus → optional vector search → inspect/select → export
Storage: Qdrant named vectors + metadata, local audio, browser-local collections
```

One record per clip has a 384-dimensional MiniLM transcript vector where a transcript exists, and a 512-dimensional CLAP audio vector. CLAP text queries share its audio embedding space; MiniLM queries use a separate text space. Vectors are normalized and searched with cosine similarity.

Audio inference uses mono 48 kHz input. Recordings longer than ten seconds are encoded in consecutive windows, pooled with duration weights, then normalized; originals stay intact. Ingestion caches vectors by audio hash, transcript, preprocessing version, and resolved model revisions. Index readiness checks count, manifest fingerprint, preprocessing version, and model revisions. Models load once, query encoding is bounded by an LRU cache, and local index access is serialized.

Combined search retrieves at least 50 candidates per space (or the requested result limit), standardizes cosine scores within each list, and takes each clip's strongest signal. This avoids rewarding speech just because it has two vectors. It is an unsupervised relative ranking baseline, not calibrated confidence. Summed reciprocal rank fusion remains available for evaluation. Dedicated modes preserve single-space cosine ranking.

`Filters` is the shared contract for browsing, search, and collection scope. Numeric ranges, null annotations, and source criteria compile to Qdrant conditions before top-N retrieval. Export validates IDs, verifies source hashes, transforms audio explicitly, recomputes output measurements, and includes provenance. No SQL database, queue, hosted inference, or LLM generation is needed for this local subset.

## Checks and evaluations

```bash
make test
PLAYWRIGHT_BROWSERS_PATH=.cache/playwright npx playwright install chromium
make test-browser            # run while the app is listening on port 8000
make eval                    # same running app; saves evals/results.json
```

Backend tests exercise pre-ranking filters, unknown emotion, validation, full-length resampling, source metadata preservation, portable ZIP manifests, removed-option rejection, and retrieval contracts. Browser tests cover metadata filtering, collections across reloads, manifest downloads, playback, audio search, dialog behavior, responsive layouts, and accessibility rules.

The retrieval evaluator uses fixed judgments and real HTTP requests for transcript-only, acoustic, combined, and RRF search. It reports Recall@5, nDCG@5, success@1, per-query results, and observed sequential request latency. `evals/corpus.json` pins the current 112-clip corpus; the original speech/sound judgments are unchanged, with new audio acting as additional distractors. See [evals/README.md](evals/README.md).

## Limits

This is a curated demo, not a production training corpus. Audio emotion classification, microphone/upload ingestion, conversational data, SNR estimation, arbitrary segment selection, word alignment, and calibrated no-match decisions are not implemented. Similar voices or sounds do not imply similar spoken meaning. Named collections stay in the current browser; export them to share or preserve them. Semantic and metadata claims remain distinct.

For scale: move to Qdrant server and object storage, add persistent shared collections and background ingestion, and broaden relevance judgments and annotation review. Exact-phrase lexical retrieval and time-aligned long-recording segments are useful next improvements.

## Interface

The explorer uses a compact table with search and common filters above it. Click a clip title to open its transcript, waveform, source metadata, and retrieval evidence in a detail drawer. Duration sorts directly from the column header. Advanced filters stay behind “More filters”; selection actions appear only after choosing clips. Collections and source datasets remain in the left navigation. The local fonts are bundled with their open licenses.
