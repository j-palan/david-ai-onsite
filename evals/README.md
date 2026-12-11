# Retrieval evaluation

Run the app first, then `make eval`. The CLI evaluates the **actual HTTP search endpoints** using the same models, vectors, filters, and ranking as the UI. Results are saved to `evals/results.json`; `--url` and `--output` can be passed to `uv run python -m backend.evaluate`.

## Judgments

`queries.json` contains 24 text queries: 16 sound descriptions (two formulations per category) and eight speech queries targeting specific utterances. There are 12 development and 12 test queries, split evenly by formulation or speech case. The test set is a small fixed diagnostic set authored during development, not an external blind benchmark.

Sound relevance uses the supplied ESC-50 category labels (four clips per query). Speech relevance uses manually selected target utterance IDs for specific paraphrases (one relevant clip per query). Speech judgments are not exhaustive for broad concepts. Audio-example evaluation adds eight cases: the first selected recording in each sound category is the query; the other three distinct source recordings are relevant. Retrieval excludes the query clip and corpus selection avoids reusing the same ESC source recording.

`corpus.json` pins all 112 IDs and audio hashes. The evaluator refuses to score a different corpus against these judgments. The report also records model revisions and a corpus fingerprint. Labels are only evaluation ground truth; they are not embedded or used by retrieval.

## Metrics

- **Recall@5:** relevant clips retrieved in the first five divided by all judged relevant clips.
- **nDCG@5:** discounted relevance, normalized by the ideal ranking. Current judgments are binary; the implementation also supports graded judgments.
- **Success@1:** whether the first result is relevant.
- **Observed p95 latency:** API-reported request time in this sequential run. Models are warm and the query cache is shared across modes, so combined and RRF usually reuse earlier embeddings. These timings do **not** establish comparative inference performance; p95 is especially noisy with four or eight cases.

## Measured test results

| Task | Retrieval | Queries | Recall@5 | nDCG@5 | Success@1 |
| --- | --- | ---: | ---: | ---: | ---: |
| Sound descriptions | Audio | 8 | 0.906 | 0.906 | 0.875 |
| Sound descriptions | Combined | 8 | 0.906 | 0.861 | 0.750 |
| Sound descriptions | Transcript | 8 | 0.000 | 0.000 | 0.000 |
| Sound descriptions | Summed RRF | 8 | 0.000 | 0.000 | 0.000 |
| Speech paraphrases | Transcript | 4 | 1.000 | 1.000 | 1.000 |
| Speech paraphrases | Combined | 4 | 1.000 | 1.000 | 1.000 |
| Speech paraphrases | Audio | 4 | 0.000 | 0.000 | 0.000 |
| Speech paraphrases | Summed RRF | 4 | 0.250 | 0.108 | 0.000 |
| Audio examples | Audio | 8 | 0.958 | 0.971 | 1.000 |

Summed RRF performs poorly here because speech clips participate in two vector spaces while environmental clips participate in only one. The combined baseline standardizes scores within each space and takes the strongest signal per clip, avoiding that structural coverage advantage. It still trails dedicated acoustic retrieval on some descriptions. This result illustrates why the product exposes both modes and why fusion needs measurement.

The report includes two absent-concept probes. They have no retrieval accuracy score: nearest-neighbor search still returns clips, and the app explicitly describes results as nearest matches. Calibrated abstention is future work.

These results describe this curated corpus and these hand-authored queries. Public dataset overlap with model pretraining may exist. They do not demonstrate generalization to unseen audio, conversational speech, or larger datasets. Next steps are independent relevance annotation, broader queries, and a separately designed latency benchmark.

The current corpus adds eight longer LibriSpeech utterances and 32 source-annotated RAVDESS recordings to the original 72 clips. The existing query judgments are unchanged; these recordings are additional distractors. Metadata and export correctness are tested separately rather than counted as retrieval-accuracy successes.
