import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines,
  Search,
  ArrowUpRight,
  Play,
  Pause,
  Sparkles,
  Library,
  Folder,
  FolderPlus,
  Download,
  X,
  Headphones,
  ChevronRight,
  ExternalLink,
  Info,
  Trash2,
  Pencil,
  CheckSquare,
} from 'lucide-react';
import { CollectionDialog, ExportDialog, FilterPanel, Stats } from './Curation';
import { Clip, Collection, Filters, Mode, Snapshot, Summary, summarize, time } from './types';
import './style.css';

const initial = new URLSearchParams(location.search);
const emptySummary = summarize([]);
const modes = [
  { id: 'combined', title: 'Combined' },
  { id: 'transcript', title: 'Transcript' },
  { id: 'audio', title: 'Acoustic' },
] as const;
const filterKeys = [
  'kind',
  'source',
  'emotion',
  'language',
  'min_duration',
  'max_duration',
  'sample_rate',
  'channels',
  'max_silence',
  'max_clipping',
];
const numericFilters = [
  'min_duration',
  'max_duration',
  'sample_rate',
  'channels',
  'max_silence',
  'max_clipping',
];
function initialFilters(): Filters {
  return Object.fromEntries(
    filterKeys
      .filter((key) => initial.has(key))
      .map((key) => [
        key,
        numericFilters.includes(key) ? Number(initial.get(key)) : initial.get(key),
      ]),
  );
}
function readCollections(): Collection[] {
  try {
    const stored = JSON.parse(localStorage.getItem('resonance-collections') || 'null');
    if (Array.isArray(stored))
      return stored.filter(
        (c) => typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.clipIds),
      );
    const saved = JSON.parse(localStorage.getItem('resonance-saved') || '[]');
    return Array.isArray(saved) && saved.length
      ? [
          {
            id: 'saved-migration',
            name: 'Saved clips',
            clipIds: saved,
            createdAt: new Date().toISOString(),
            snapshot: { mode: 'combined', filters: {} },
          },
        ]
      : [];
  } catch {
    return [];
  }
}
function Waveform({ peaks }: { peaks: number[] }) {
  return (
    <div className="waveform" aria-hidden="true">
      {peaks.map((peak, i) => (
        <span key={i} style={{ height: `${Math.max(8, Math.sqrt(peak) * 100)}%` }} />
      ))}
    </div>
  );
}

function App() {
  const [health, setHealth] = useState({ ready: false, error: null as string | null, clips: 0 });
  const [catalog, setCatalog] = useState<Clip[]>([]);
  const [draft, setDraft] = useState(initial.get('q') || '');
  const [query, setQuery] = useState(initial.get('q') || '');
  const [mode, setMode] = useState<Mode>(
    ['combined', 'transcript', 'audio'].includes(initial.get('mode') || '')
      ? (initial.get('mode') as Mode)
      : 'combined',
  );
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [collections, setCollections] = useState<Collection[]>(readCollections);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const activeCollection = collections.find((c) => c.id === collectionId) || null;
  const effectiveFilters = useMemo(
    () => ({ ...filters, ...(activeCollection ? { clip_ids: activeCollection.clipIds } : {}) }),
    [filters, activeCollection],
  );
  const [picked, setPicked] = useState<string[]>([]);
  const pickedClips = catalog.filter((c) => picked.includes(c.id));
  const [results, setResults] = useState<Clip[]>([]);
  const [summary, setSummary] = useState<Summary>(emptySummary);
  const [eligibleTotal, setEligibleTotal] = useState(0);
  const [similar, setSimilar] = useState<Clip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [limit, setLimit] = useState(50);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<Clip | null>(null);
  const [playing, setPlaying] = useState(false);
  const [collectionDialog, setCollectionDialog] = useState<{
    existing: Collection | null;
    ids: string[];
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const snapshot: Snapshot = {
    query: query || null,
    mode,
    similar_to: similar?.id || null,
    filters: effectiveFilters,
  };

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const response = await fetch('/api/health');
        if (!response.ok) throw new Error();
        const value = await response.json();
        if (active) setHealth(value);
      } catch {
        if (active)
          setHealth({
            ready: false,
            error: 'Cannot reach the API. Check that the server is running.',
            clips: 0,
          });
      }
    };
    check();
    const timer = setInterval(check, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/clips', { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (!controller.signal.aborted) setCatalog(data.results || []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [health.clips]);
  useEffect(() => {
    try {
      localStorage.setItem('resonance-collections', JSON.stringify(collections));
      setStorageError('');
    } catch {
      setStorageError('Browser storage is unavailable. Export your collection to preserve it.');
    }
  }, [collections]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !document.querySelector('[role="dialog"]')
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query) {
      params.set('q', query);
      params.set('mode', mode);
    }
    Object.entries(filters).forEach(([key, value]) => {
      if (value != null) params.set(key, String(value));
    });
    history.replaceState({}, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
    setLoading(true);
    setError('');
    setElapsed(null);
    if (
      filters.min_duration != null &&
      filters.max_duration != null &&
      filters.min_duration > filters.max_duration
    ) {
      setError('Minimum duration must be no greater than maximum duration.');
      setLoading(false);
      setResults([]);
      setSummary(emptySummary);
      setEligibleTotal(0);
      return () => controller.abort();
    }
    const run = async () => {
      try {
        const url = similar ? '/api/similar' : query ? '/api/search' : '/api/browse';
        const response = await fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...effectiveFilters,
            ...(similar ? { clip_id: similar.id, limit } : query ? { query, mode, limit } : {}),
          }),
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            typeof data.detail === 'string'
              ? data.detail
              : 'Check the filter values and try again.',
          );
        if (!controller.signal.aborted) {
          setResults(data.results);
          setSummary(data.summary);
          setEligibleTotal(data.eligible_total);
          setElapsed(data.elapsed_ms ?? null);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Request failed');
          setResults([]);
          setSummary(emptySummary);
          setEligibleTotal(0);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    run();
    return () => controller.abort();
  }, [query, mode, effectiveFilters, similar, health.ready, attempt, limit]);

  const reset = () => {
    setQuery('');
    setDraft('');
    setSimilar(null);
    setFilters({});
    setCollectionId(null);
  };
  const play = (clip: Clip) => {
    if (selected?.id === clip.id) {
      if (audioRef.current?.paused)
        audioRef.current.play().catch(() => setError('Playback failed. Try again.'));
      else audioRef.current?.pause();
    } else setSelected(clip);
  };
  const toggle = (id: string) =>
    setPicked((previous) =>
      previous.includes(id) ? previous.filter((key) => key !== id) : [...previous, id],
    );
  const allPicked = results.length > 0 && results.every((c) => picked.includes(c.id));
  const selectResults = () =>
    setPicked((previous) =>
      allPicked
        ? previous.filter((id) => !results.some((c) => c.id === id))
        : [...new Set([...previous, ...results.map((c) => c.id)])],
    );
  const openCollection = (collection: Collection) => {
    reset();
    setCollectionId(collection.id);
    setPicked(collection.clipIds);
  };
  const saveCollection = (collection: Collection) => {
    setCollections((previous) => [...previous.filter((c) => c.id !== collection.id), collection]);
    setCollectionDialog(null);
    setCollectionId(collection.id);
    setQuery('');
    setDraft('');
    setFilters({});
    setSimilar(null);
  };
  const filterCount = Object.values(filters).filter((value) => value != null).length;

  return (
    <div className="app-shell curation-workspace">
      <aside className="sidebar">
        <button className="brand" onClick={reset} aria-label="Resonance home">
          <span className="brand-mark">
            <AudioLines size={23} />
          </span>
          resonance<span className="brand-dot">.</span>
        </button>
        <div className="workspace">
          <span className="workspace-icon">
            <Headphones size={17} />
          </span>
          <div>
            Dataset workspace<small>Local research environment</small>
          </div>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <button className={`nav-item ${!activeCollection ? 'active' : ''}`} onClick={reset}>
          <Library size={18} />
          Explore data<span>{health.clips || '—'}</span>
        </button>
        <p className="nav-label collections-label">YOUR COLLECTIONS</p>
        <div className="collection-list">
          {collections.map((collection) => (
            <button
              key={collection.id}
              className={`nav-item ${collection.id === collectionId ? 'active' : ''}`}
              aria-label={`Open collection ${collection.name}`}
              onClick={() => openCollection(collection)}
              title={collection.name}
            >
              <Folder size={17} />
              <span className="collection-name">{collection.name}</span>
              <span>{collection.clipIds.length}</span>
            </button>
          ))}
          {!collections.length && (
            <p className="empty-collections">
              Select clips and save a collection to build a reusable dataset.
            </p>
          )}
        </div>
        <p className="nav-label collections-label">SOURCE DATASETS</p>
        {['LibriSpeech', 'ESC-50', 'RAVDESS'].map((source) => (
          <button
            className={`collection ${filters.source === source ? 'chosen' : ''}`}
            key={source}
            onClick={() =>
              setFilters({ ...filters, source: filters.source === source ? null : source })
            }
          >
            <span className={`dot ${source === 'ESC-50' ? 'sound-dot' : 'speech-dot'}`} />
            {source}
            <span>
              {source === 'RAVDESS'
                ? 'Acted emotion'
                : source === 'ESC-50'
                  ? 'Sounds'
                  : 'Read speech'}
            </span>
          </button>
        ))}
        <div className="sidebar-note">
          <span className="note-icon">
            <CheckSquare size={19} />
          </span>
          <strong>From discovery to training data.</strong>
          <p>Filter your corpus, inspect annotations, and export a reproducible selection.</p>
        </div>
        <div className="sidebar-bottom">
          <span className={`status-dot ${health.ready ? 'online' : ''}`} />
          {health.ready
            ? 'Search engine ready'
            : health.error
              ? 'Setup required'
              : 'Models warming up'}
          <small>Audio and inference stay local</small>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <span>
            Dataset workspace
            <ChevronRight size={14} />
            <strong>{activeCollection?.name || 'Explore data'}</strong>
          </span>
          <details className="about">
            <summary>
              About this corpus <Info size={15} />
            </summary>
            <div>
              <strong>Inspect before you train</strong>
              <p>
                Read speech from LibriSpeech, environmental audio from ESC-50, and acted emotional
                speech from RAVDESS. Unknown emotion is not neutral.
              </p>
              <p>
                Transcript search finds spoken meaning. Acoustic search compares actual audio with
                CLAP. Emotion filters use supplied RAVDESS labels, not model predictions.
              </p>
              <p>
                Nearest neighbors can be irrelevant. Duration and metadata filters establish
                eligibility before ranking.
              </p>
              <a href="/docs" target="_blank" rel="noreferrer">
                Explore the API <ArrowUpRight size={14} />
              </a>
            </div>
          </details>
        </header>
        <div className="content">
          <div className="eyebrow">
            <span />
            AUDIO DATA CURATION
          </div>
          <div className="heading-row">
            <div>
              <h1>{activeCollection ? activeCollection.name : 'Build your next training set.'}</h1>
              <p className="subtitle">
                Find the right audio. Inspect the evidence. Export data you can reproduce.
              </p>
            </div>
            {activeCollection && (
              <div className="collection-management">
                <button
                  title="Rename collection"
                  aria-label="Rename collection"
                  onClick={() =>
                    setCollectionDialog({
                      existing: activeCollection,
                      ids: activeCollection.clipIds,
                    })
                  }
                >
                  <Pencil size={17} />
                </button>
                <button
                  title="Delete collection"
                  aria-label="Delete collection"
                  onClick={() => {
                    setCollections((previous) =>
                      previous.filter((c) => c.id !== activeCollection.id),
                    );
                    setCollectionId(null);
                  }}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            )}
          </div>
          {activeCollection && (
            <details className="collection-recipe">
              <summary>Inspect saved selection criteria</summary>
              <p>
                Collection membership is frozen by clip ID. This snapshot records the active query
                and filters at save time; selections may span multiple views.
              </p>
              <pre>{JSON.stringify(activeCollection.snapshot, null, 2)}</pre>
            </details>
          )}
          <section className="search-panel" aria-label="Search audio">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setSimilar(null);
                setQuery(draft.trim());
                setAttempt((previous) => previous + 1);
              }}
            >
              <Search size={23} />
              <label className="sr-only" htmlFor="search">
                Describe the audio you want to find
              </label>
              <input
                ref={searchRef}
                id="search"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Search spoken content or describe an acoustic event…"
                maxLength={500}
              />
              {draft && (
                <button
                  className="clear-query"
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setDraft('');
                    setQuery('');
                    setSimilar(null);
                  }}
                >
                  <X size={17} />
                </button>
              )}
              <button
                className="search-submit"
                type="submit"
                disabled={!health.ready || !draft.trim()}
              >
                Search
                <ArrowUpRight size={17} />
              </button>
            </form>
            <div className="search-options">
              <div className="mode-tabs" role="group" aria-label="Retrieval mode">
                {modes.map((item) => (
                  <button
                    key={item.id}
                    className={mode === item.id ? 'selected' : ''}
                    aria-pressed={mode === item.id}
                    onClick={() => {
                      setMode(item.id);
                      setSimilar(null);
                    }}
                  >
                    {item.id === 'combined' ? <Sparkles size={14} /> : <AudioLines size={14} />}{' '}
                    {item.title}
                  </button>
                ))}
              </div>
              <span className="search-hint">
                Semantic ranking is optional<kbd>/</kbd> to focus
              </span>
            </div>
          </section>
          <div className="examples">
            <span>Start with a data requirement</span>
            <button
              onClick={() => {
                reset();
                setFilters({ min_duration: 10, max_duration: 15, kind: 'speech' });
              }}
            >
              10–15 second speech
              <ArrowUpRight size={12} />
            </button>
            <button
              onClick={() => {
                reset();
                setFilters({ emotion: 'angry', kind: 'speech' });
              }}
            >
              Angry speech · annotated
              <ArrowUpRight size={12} />
            </button>
            <button
              onClick={() => {
                setSimilar(null);
                setDraft('a dog barking');
                setQuery('a dog barking');
                setMode('audio');
              }}
            >
              A dog barking
              <ArrowUpRight size={12} />
            </button>
          </div>
          <FilterPanel filters={filters} onChange={setFilters} />
          {!health.ready && (
            <div className={`notice ${health.error ? 'error' : ''}`} role="status">
              {health.error ||
                'Models are warming up. Metadata filtering, playback, and exports remain available.'}
            </div>
          )}
          {storageError && (
            <div className="notice error" role="alert">
              {storageError}
            </div>
          )}
          <Stats
            summary={summary}
            label={query || similar ? 'Retrieved results' : 'Matching data'}
          />
          <section className="library" aria-label="Audio results">
            <div className="results-heading">
              <div>
                <h2>
                  {similar
                    ? 'Acoustically similar'
                    : query
                      ? 'Ranked results'
                      : activeCollection
                        ? 'Collection clips'
                        : 'Matching clips'}
                  <span>{results.length}</span>
                </h2>
                <p>
                  {similar
                    ? `Similar to ${similar.id}`
                    : query
                      ? `“${query}” · top ${results.length} from ${eligibleTotal} eligible clips`
                      : `${eligibleTotal} clips meet your metadata filters`}
                  {elapsed !== null && <span className="elapsed"> · {elapsed} ms</span>}
                </p>
              </div>
              <div className="results-controls">
                {(query || similar) && (
                  <label>
                    Result limit
                    <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                      {[20, 50, 100].map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                )}
                {(filterCount > 0 || query || similar) && (
                  <button
                    className="secondary-action"
                    onClick={() => {
                      setFilters({});
                      setDraft('');
                      setQuery('');
                      setSimilar(null);
                    }}
                  >
                    Clear filters
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
            <div className="selection-toolbar">
              <div>
                <button
                  className="secondary-action"
                  disabled={!results.length || loading}
                  onClick={selectResults}
                >
                  <CheckSquare size={15} />
                  {allPicked ? 'Deselect results' : `Select ${results.length} results`}
                </button>
                <span>
                  <strong>{pickedClips.length} selected</strong>
                  {pickedClips.length > 0 &&
                    ` · ${time(pickedClips.reduce((sum, c) => sum + c.duration, 0))} · ${summarize(pickedClips).speakers} speakers`}
                </span>
                {picked.length > 0 && (
                  <button className="text-action" onClick={() => setPicked([])}>
                    Clear selection
                  </button>
                )}
              </div>
              <div>
                <button
                  className="secondary-action"
                  disabled={!pickedClips.length}
                  onClick={() =>
                    setCollectionDialog({ existing: null, ids: pickedClips.map((c) => c.id) })
                  }
                >
                  <FolderPlus size={15} />
                  Save collection
                </button>
                <button
                  className="primary-action"
                  disabled={!pickedClips.length}
                  onClick={() => setExporting(true)}
                >
                  <Download size={15} />
                  Export dataset
                </button>
              </div>
            </div>
            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}
            <div className="list-header dataset-list-header">
              <span>SELECT / CLIP & ANNOTATIONS</span>
              <span>AUDIO PREVIEW</span>
              <span>PROPERTIES</span>
              <span>ACTIONS</span>
            </div>
            {loading ? (
              <div className="skeletons" role="status" aria-label="Loading clips">
                {[1, 2, 3].map((i) => (
                  <div className="skeleton" key={i} />
                ))}
              </div>
            ) : results.length ? (
              <div className="clip-list">
                {results.map((clip) => (
                  <article
                    className={`clip-row dataset-row ${selected?.id === clip.id ? 'current' : ''} ${picked.includes(clip.id) ? 'picked' : ''}`}
                    key={clip.id}
                  >
                    <div className="clip-description">
                      <input
                        className="clip-checkbox"
                        type="checkbox"
                        checked={picked.includes(clip.id)}
                        onChange={() => toggle(clip.id)}
                        aria-label={`Select clip ${clip.id}`}
                      />
                      <button
                        className={`play-button ${clip.kind}`}
                        onClick={() => play(clip)}
                        aria-label={`${selected?.id === clip.id && playing ? 'Pause' : 'Play'} ${clip.title}`}
                      >
                        {selected?.id === clip.id && playing ? (
                          <Pause size={17} fill="currentColor" />
                        ) : (
                          <Play size={17} fill="currentColor" />
                        )}
                      </button>
                      <div>
                        <div className="clip-meta">
                          <a href={clip.source_url} target="_blank" rel="noreferrer">
                            {clip.source}
                            <ExternalLink size={10} />
                          </a>
                          <span>{clip.id}</span>
                        </div>
                        <h3>{clip.title}</h3>
                        <div className="annotation-row">
                          {clip.emotion ? (
                            <span className="emotion-tag">
                              {clip.emotion}
                              <span>source label · acted</span>
                            </span>
                          ) : (
                            <span className="unknown-tag">Emotion unlabelled</span>
                          )}
                          {clip.label && (
                            <span className="event-tag">{clip.label.replaceAll('_', ' ')}</span>
                          )}
                        </div>
                        <div className="clip-bottom">
                          {clip.transcript && (
                            <details className="transcript-details">
                              <summary>Read transcript</summary>
                              <p>{clip.transcript}</p>
                            </details>
                          )}
                          <details className="metadata-details">
                            <summary>Inspect metadata</summary>
                            <dl>
                              <dt>Speaker</dt>
                              <dd>{clip.speaker_id || 'Unknown / not applicable'}</dd>
                              <dt>Source split</dt>
                              <dd>{clip.source_split}</dd>
                              <dt>Split group</dt>
                              <dd>{clip.split_group}</dd>
                              <dt>License</dt>
                              <dd>{clip.license}</dd>
                              <dt>Transcript</dt>
                              <dd>
                                {clip.transcript ? 'Source annotation' : 'Unavailable / non-speech'}
                              </dd>
                              <dt>Silence</dt>
                              <dd>
                                {(clip.silence_ratio * 100).toFixed(1)}% of 20ms frames below −40
                                dBFS
                              </dd>
                              <dt>Clipping</dt>
                              <dd>
                                {(clip.clipping_ratio * 100).toFixed(3)}% near-full-scale samples
                              </dd>
                              <dt>Audio SHA-256</dt>
                              <dd className="hash-value">{clip.content_hash}</dd>
                            </dl>
                          </details>
                          {clip.matches && (
                            <details className="match-details">
                              <summary>Retrieval evidence</summary>
                              <div>
                                {Object.entries(clip.matches).map(([space, match]) => (
                                  <p key={space}>
                                    {space === 'audio' ? 'Acoustic' : 'Transcript'} rank #
                                    {match.rank} · cosine {match.similarity.toFixed(3)}
                                  </p>
                                ))}
                                <small>Similarity is not confidence.</small>
                              </div>
                            </details>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      className="waveform-button"
                      onClick={() => play(clip)}
                      aria-label={`Preview ${clip.id}`}
                    >
                      <Waveform peaks={clip.peaks} />
                    </button>
                    <div className="clip-properties">
                      <strong>{time(clip.duration)}</strong>
                      <span>
                        {clip.sample_rate / 1000} kHz ·{' '}
                        {clip.channels === 1 ? 'mono' : `${clip.channels} channels`}
                      </span>
                      <span>
                        {clip.encoding} · {clip.language || 'Non-speech'}
                      </span>
                    </div>
                    <div className="row-actions">
                      <button
                        className="similar-button"
                        aria-label="Find similar"
                        disabled={!health.ready}
                        onClick={() => {
                          setSimilar(clip);
                          setDraft('');
                          setQuery('');
                        }}
                      >
                        <Sparkles size={15} />
                        <span>Find similar</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              !error && (
                <div className="empty">
                  <Search size={30} />
                  <h3>No clips meet these requirements.</h3>
                  <p>
                    Try a wider duration range or remove a metadata filter. Unknown emotion does not
                    imply neutral emotion.
                  </p>
                  <button onClick={() => setFilters({})}>
                    Clear metadata filters
                    <ArrowUpRight size={15} />
                  </button>
                </div>
              )
            )}
            <footer className="library-footer">
              <span>Source annotations and measured properties remain distinct.</span>
              <span>LibriSpeech · ESC-50 · RAVDESS · Review source licenses before training.</span>
            </footer>
          </section>
        </div>
      </main>
      {selected && (
        <section className="player" aria-label="Audio player">
          <div className="player-icon">
            <AudioLines size={22} />
          </div>
          <div className="player-title">
            <small>
              PREVIEW · {selected.source} · {time(selected.duration)}
            </small>
            <strong>{selected.title}</strong>
          </div>
          <audio
            ref={audioRef}
            key={selected.id}
            src={`/api/clips/${selected.id}/audio`}
            controls
            autoPlay
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => setError('This audio could not be played. Check the local files.')}
          />
          <button
            className="player-close"
            aria-label="Close player"
            onClick={() => {
              setSelected(null);
              setPlaying(false);
            }}
          >
            <X size={19} />
          </button>
        </section>
      )}
      {collectionDialog && (
        <CollectionDialog
          selection={collectionDialog.ids}
          existing={collectionDialog.existing}
          snapshot={
            activeCollection && collectionDialog.existing ? activeCollection.snapshot : snapshot
          }
          onClose={() => setCollectionDialog(null)}
          onSave={saveCollection}
        />
      )}
      {exporting && (
        <ExportDialog
          clips={pickedClips}
          snapshot={snapshot}
          name={activeCollection?.name || 'audio-selection'}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
