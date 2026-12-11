import { useEffect, useMemo, useState } from 'react';
import type { Clip, Collection, Filters, Mode, Snapshot, Summary } from './types';
import { summarize } from './types';

const initial = new URLSearchParams(location.search);
const emptySummary = summarize([]);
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
const numericKeys = [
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
      .map((key) => [key, numericKeys.includes(key) ? Number(initial.get(key)) : initial.get(key)]),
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

export function useExplorer() {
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
  const [interpretedEmotion, setInterpretedEmotion] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const [attempt, setAttempt] = useState(0);
  const snapshot: Snapshot = {
    query: query || null,
    mode,
    similar_to: similar?.id || null,
    filters: interpretedEmotion
      ? { ...effectiveFilters, emotion: interpretedEmotion }
      : effectiveFilters,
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
            error: 'Cannot reach the API. Start the local server to load your data.',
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
    setInterpretedEmotion(null);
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
        const response = await fetch(
          similar ? '/api/similar' : query ? '/api/search' : '/api/browse',
          {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...effectiveFilters,
              ...(similar ? { clip_id: similar.id, limit } : query ? { query, mode, limit } : {}),
            }),
          },
        );
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            typeof data.detail === 'string' ? data.detail : 'Check your filters and try again.',
          );
        if (!controller.signal.aborted) {
          setResults(data.results);
          setSummary(data.summary);
          setEligibleTotal(data.eligible_total);
          setElapsed(data.elapsed_ms ?? null);
          setInterpretedEmotion(data.interpreted_emotion ?? null);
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
  const clearSearch = () => {
    setInterpretedEmotion(null);
    setQuery('');
    setDraft('');
    setSimilar(null);
  };
  const submit = () => {
    setSimilar(null);
    setQuery(draft.trim());
    setAttempt((value) => value + 1);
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
  const openDataset = (source: string) => {
    reset();
    setFilters({ source });
  };
  const saveCollection = (collection: Collection) => {
    setCollections((previous) => [...previous.filter((c) => c.id !== collection.id), collection]);
    setCollectionId(collection.id);
    clearSearch();
    setFilters({});
  };
  const findSimilar = (clip: Clip) => {
    setSimilar(clip);
    setDraft('');
    setQuery('');
  };
  return {
    health,
    catalog,
    draft,
    setDraft,
    query,
    mode,
    setMode,
    filters,
    setFilters,
    collections,
    setCollections,
    activeCollection,
    picked,
    setPicked,
    pickedClips,
    results,
    summary,
    eligibleTotal,
    similar,
    loading,
    error,
    storageError,
    elapsed,
    limit,
    setLimit,
    snapshot,
    interpretedEmotion,
    reset,
    clearSearch,
    submit,
    toggle,
    allPicked,
    selectResults,
    openCollection,
    openDataset,
    saveCollection,
    findSimilar,
  };
}
