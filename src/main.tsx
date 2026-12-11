import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines,
  ChevronRight,
  Download,
  ExternalLink,
  Folder,
  FolderPlus,
  Library,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AdvancedFilters,
  ClipInspector,
  CollectionDialog,
  ExportDialog,
  FilterToolbar,
  Modal,
} from './Curation';
import { ClipTable, Sort } from './ClipTable';
import type { Clip, Collection, Mode } from './types';
import { summarize, time } from './types';
import { useExplorer } from './useExplorer';
import './style.css';

function App() {
  const data = useExplorer();
  const [selected, setSelected] = useState<Clip | null>(null);
  const [playing, setPlaying] = useState(false);
  const [inspected, setInspected] = useState<Clip | null>(null);
  const [collectionDialog, setCollectionDialog] = useState<{
    existing: Collection | null;
    ids: string[];
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [about, setAbout] = useState(false);
  const [sort, setSort] = useState<Sort>('default');
  const [playbackError, setPlaybackError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const corpus = useMemo(() => summarize(data.catalog), [data.catalog]);
  const scopeSummary = useMemo(
    () =>
      summarize(
        data.catalog.filter((clip) =>
          data.activeCollection
            ? data.activeCollection.clipIds.includes(clip.id)
            : !data.filters.source || clip.source === data.filters.source,
        ),
      ),
    [data.catalog, data.activeCollection, data.filters.source],
  );
  const rows = useMemo(
    () =>
      sort === 'default'
        ? data.results
        : [...data.results].sort((a, b) =>
            sort === 'duration-asc' ? a.duration - b.duration : b.duration - a.duration,
          ),
    [data.results, sort],
  );
  const playingId = playing ? selected?.id || null : null;
  const title =
    data.activeCollection?.name ||
    data.filters.source ||
    (data.similar ? 'Similar clips' : data.query ? 'Search results' : 'All clips');
  const modalOpen = !!(inspected || collectionDialog || exporting || advanced || about);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !modalOpen
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);
  const play = (clip: Clip) => {
    setPlaybackError('');
    if (selected?.id === clip.id) {
      if (audioRef.current?.paused)
        audioRef.current.play().catch(() => setPlaybackError('Playback failed. Try again.'));
      else audioRef.current?.pause();
    } else setSelected(clip);
  };
  const clearView = () => {
    data.setFilters({});
    data.clearSearch();
    setSort('default');
  };

  return (
    <div className={`app-shell ${selected ? 'has-player' : ''}`}>
      <header className="app-header">
        <button className="brand" onClick={data.reset} aria-label="Cadence home">
          <AudioLines size={24} />
          <span>cadence</span>
        </button>
        <span className="header-divider" />
        <span className="workspace-label">Audio datasets</span>
        <div className="header-end">
          <span className={`engine-status ${data.health.ready ? 'ready' : ''}`} role="status">
            <span aria-hidden="true" />
            {data.health.ready ? 'Ready' : data.health.error ? 'Offline' : 'Loading models'}
          </span>
          <a className="docs-link" href="/docs" target="_blank" rel="noreferrer">
            API docs
            <ExternalLink size={13} />
          </a>
        </div>
      </header>
      <aside className="sidebar" aria-label="Dataset navigation">
        <div className="sidebar-scroll">
          <button
            className={`nav-item ${!data.activeCollection && !data.filters.source ? 'active' : ''}`}
            aria-current={!data.activeCollection && !data.filters.source ? 'page' : undefined}
            onClick={data.reset}
          >
            <Library size={17} />
            <span>All clips</span>
            <span className="nav-count">{data.health.clips || '—'}</span>
          </button>
          <div className="collection-nav">
            <h2 className="nav-label">Collections</h2>
            {data.collections.map((collection) => (
              <button
                className={`nav-item ${collection.id === data.activeCollection?.id ? 'active' : ''}`}
                aria-current={collection.id === data.activeCollection?.id ? 'page' : undefined}
                key={collection.id}
                aria-label={`Open collection ${collection.name}`}
                title={collection.name}
                onClick={() => data.openCollection(collection)}
              >
                <Folder size={16} />
                <span className="nav-name">{collection.name}</span>
                <span className="nav-count">{collection.clipIds.length}</span>
              </button>
            ))}
            {!data.collections.length && (
              <p className="nav-empty">Save selected clips as a collection.</p>
            )}
          </div>
          <div className="sources-nav">
            <h2 className="nav-label">Datasets</h2>
            {['LibriSpeech', 'ESC-50', 'RAVDESS'].map((source) => (
              <button
                className={`nav-item source-nav ${!data.activeCollection && data.filters.source === source ? 'active' : ''}`}
                aria-current={
                  !data.activeCollection && data.filters.source === source ? 'page' : undefined
                }
                key={source}
                onClick={() => data.openDataset(source)}
              >
                <span
                  className={`source-dot source-${source.toLowerCase().replace('-', '')}`}
                  aria-hidden="true"
                />
                <span>{source}</span>
                <span className="nav-count">{corpus.sources[source] || 0}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="sidebar-footer">
          <span className="local-indicator" />
          Local workspace
          <button className="text-button" onClick={() => setAbout(true)}>
            Dataset information
            <ChevronRight size={13} />
          </button>
        </div>
      </aside>
      <main className="workspace-main">
        <div className="page-heading">
          <div>
            <div className="breadcrumb">
              Library
              <ChevronRight size={12} />
              {data.activeCollection ? 'Collection' : data.filters.source ? 'Dataset' : 'Explore'}
            </div>
            <h1>{title}</h1>
            <p className="corpus-summary">
              {data.activeCollection
                ? `${data.activeCollection.clipIds.length} saved clips`
                : `${scopeSummary.count} clips`}
              <span>·</span>
              {time(scopeSummary.duration)} of audio<span>·</span>
              {data.activeCollection
                ? 'Browser-local collection'
                : `${scopeSummary.speakers} speakers`}
            </p>
          </div>
          {data.activeCollection && (
            <div className="collection-actions">
              <button
                className="icon-button"
                aria-label="Rename collection"
                title="Rename collection"
                onClick={() =>
                  setCollectionDialog({
                    existing: data.activeCollection,
                    ids: data.activeCollection!.clipIds,
                  })
                }
              >
                <Pencil size={16} />
              </button>
              <button
                className="icon-button"
                aria-label="Delete collection"
                title="Delete collection"
                onClick={() => {
                  data.setCollections((previous) =>
                    previous.filter((collection) => collection.id !== data.activeCollection?.id),
                  );
                  data.reset();
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          )}
        </div>
        <form
          className="search-bar"
          onSubmit={(event) => {
            event.preventDefault();
            setSort('default');
            data.submit();
          }}
        >
          <Search size={19} aria-hidden="true" />
          <label className="sr-only" htmlFor="audio-search">
            Search audio
          </label>
          <input
            id="audio-search"
            ref={searchRef}
            value={data.draft}
            onChange={(event) => data.setDraft(event.target.value)}
            maxLength={500}
            placeholder="Search transcripts or describe a sound…"
          />
          {data.draft && (
            <button
              className="icon-button"
              type="button"
              aria-label="Clear search"
              onClick={data.clearSearch}
            >
              <X size={16} />
            </button>
          )}
          <label className="search-mode">
            <span className="sr-only">Search mode</span>
            <select
              value={data.mode}
              onChange={(event) => data.setMode(event.target.value as Mode)}
            >
              <option value="combined">Combined</option>
              <option value="transcript">Transcript</option>
              <option value="audio">Acoustic</option>
            </select>
          </label>
          <button
            className="button primary search-submit"
            type="submit"
            disabled={!data.health.ready || !data.draft.trim()}
          >
            Search
          </button>
        </form>
        <FilterToolbar
          filters={data.filters}
          onChange={data.setFilters}
          onAdvanced={() => setAdvanced(true)}
        />
        {(data.similar || data.interpretedEmotion) && (
          <div className="query-context">
            <AudioLines size={15} />
            <span>
              {data.similar ? (
                <>
                  Audio query: <code>{data.similar.id}</code>
                </>
              ) : (
                <>
                  Emotion: <strong>{data.interpretedEmotion}</strong> · source annotation
                </>
              )}
            </span>
            <button
              className="icon-button"
              aria-label={data.similar ? 'Clear audio query' : 'Clear emotion search'}
              onClick={data.clearSearch}
            >
              <X size={15} />
            </button>
          </div>
        )}
        {!data.health.ready && (
          <p className={`notice ${data.health.error ? 'error' : ''}`} role="status">
            {data.health.error ||
              'Search models are loading. You can filter, listen, and export while they warm up.'}
          </p>
        )}
        {(data.error || data.storageError || playbackError) && (
          <p className="notice error" role="alert">
            {data.error || data.storageError || playbackError}
          </p>
        )}
        <section className="results-area" aria-label="Search results">
          <div className="results-toolbar">
            <div className="results-count">
              <strong>{data.results.length} clips</strong>
              {data.query || data.similar ? (
                <span>
                  {data.interpretedEmotion
                    ? 'matching source annotations'
                    : `ranked from ${data.eligibleTotal} eligible`}
                </span>
              ) : (
                <span>{time(data.summary.duration)} total</span>
              )}
              {data.elapsed !== null && <span className="request-time">{data.elapsed} ms</span>}
            </div>
            <div className="results-tools">
              {(data.query || data.similar) && (
                <label>
                  Show
                  <select
                    aria-label="Result limit"
                    value={data.limit}
                    onChange={(event) => data.setLimit(Number(event.target.value))}
                  >
                    {[20, 50, 100].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
              )}
              {(Object.values(data.filters).some((value) => value != null) ||
                data.query ||
                data.similar) && (
                <button className="text-button" onClick={clearView}>
                  Reset view
                </button>
              )}
            </div>
          </div>
          {data.pickedClips.length > 0 && (
            <div className="selection-bar">
              <div>
                <strong>{data.pickedClips.length} selected</strong>
                <span>{time(data.pickedClips.reduce((sum, clip) => sum + clip.duration, 0))}</span>
                <button className="text-button" onClick={() => data.setPicked([])}>
                  Clear selection
                </button>
              </div>
              <div>
                <button
                  className="button"
                  onClick={() =>
                    setCollectionDialog({
                      existing: null,
                      ids: data.pickedClips.map((clip) => clip.id),
                    })
                  }
                >
                  <FolderPlus size={15} />
                  Save collection
                </button>
                <button className="button primary" onClick={() => setExporting(true)}>
                  <Download size={15} />
                  Export dataset
                </button>
              </div>
            </div>
          )}
          <ClipTable
            clips={rows}
            picked={data.picked}
            allPicked={data.allPicked}
            loading={data.loading}
            error={data.error}
            playingId={playingId}
            sort={sort}
            onSort={() =>
              setSort((previous) =>
                previous === 'default'
                  ? 'duration-asc'
                  : previous === 'duration-asc'
                    ? 'duration-desc'
                    : 'default',
              )
            }
            onToggle={data.toggle}
            onSelectAll={data.selectResults}
            onPlay={play}
            onInspect={setInspected}
            onReset={() => data.setFilters({})}
          />
          <footer className="table-footer">
            <span>
              {data.interpretedEmotion
                ? 'Matched using source emotion annotations.'
                : data.query || data.similar
                  ? 'Semantic results are nearest matches.'
                  : 'Select clips to save a collection or export a dataset.'}
            </span>
            <span>Emotion labels are source annotations.</span>
          </footer>
        </section>
      </main>
      {selected && (
        <section className="player" aria-label="Audio player">
          <div className="player-info">
            <span className="player-symbol">
              <AudioLines size={20} />
            </span>
            <div>
              <strong>{selected.title}</strong>
              <small>
                {selected.source} · {time(selected.duration)}
              </small>
            </div>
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
            onError={() =>
              setPlaybackError('This audio could not be played. Check the local files.')
            }
          />
          <button
            className="icon-button"
            aria-label="Close player"
            onClick={() => {
              setSelected(null);
              setPlaying(false);
            }}
          >
            <X size={18} />
          </button>
        </section>
      )}
      {inspected && (
        <ClipInspector
          clip={inspected}
          playing={playingId === inspected.id}
          onPlay={() => play(inspected)}
          onSimilar={() => {
            data.findSimilar(inspected);
            setInspected(null);
          }}
          onClose={() => setInspected(null)}
        />
      )}
      {advanced && (
        <AdvancedFilters
          filters={data.filters}
          onApply={data.setFilters}
          onClose={() => setAdvanced(false)}
        />
      )}
      {collectionDialog && (
        <CollectionDialog
          selection={collectionDialog.ids}
          existing={collectionDialog.existing}
          snapshot={collectionDialog.existing ? collectionDialog.existing.snapshot : data.snapshot}
          onSave={(collection) => {
            data.saveCollection(collection);
            setCollectionDialog(null);
          }}
          onClose={() => setCollectionDialog(null)}
        />
      )}
      {exporting && (
        <ExportDialog
          clips={data.pickedClips}
          snapshot={data.snapshot}
          name={data.activeCollection?.name || 'audio-selection'}
          onClose={() => setExporting(false)}
        />
      )}
      {about && (
        <Modal title="About the datasets" onClose={() => setAbout(false)}>
          <div className="dialog-body">
            <p className="helper">
              A small local corpus for testing audio discovery and curation. Source annotations are
              preserved; unknown emotion does not mean neutral.
            </p>
            {[
              {
                name: 'LibriSpeech',
                text: '48 English read-speech clips from eight speakers.',
                license: 'CC BY 4.0',
                url: 'https://www.openslr.org/12',
              },
              {
                name: 'ESC-50',
                text: '32 environmental recordings across eight sound categories.',
                license: 'CC BY-NC 3.0',
                url: 'https://github.com/karolpiczak/ESC-50',
              },
              {
                name: 'RAVDESS',
                text: '32 acted-speech clips from four actors across eight emotions.',
                license: 'CC BY-NC-SA 4.0',
                url: 'https://zenodo.org/records/1188976',
              },
            ].map((source) => (
              <section className="dataset-info" key={source.name}>
                <h3>
                  {source.name}
                  <span>{source.license}</span>
                </h3>
                <p>{source.text}</p>
                <a className="source-link" href={source.url} target="_blank" rel="noreferrer">
                  View dataset
                  <ExternalLink size={13} />
                </a>
              </section>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
