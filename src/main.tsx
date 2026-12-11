import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines,
  Search,
  ArrowUpRight,
  Play,
  Pause,
  Sparkles,
  Library,
  Bookmark,
  SlidersHorizontal,
  X,
  Headphones,
  ChevronRight,
  ExternalLink,
  Radio,
  Volume2,
} from 'lucide-react';
import './style.css';

type Kind = 'speech' | 'sound' | '';
type Mode = 'combined' | 'transcript' | 'audio';
type Clip = {
  id: string;
  title: string;
  transcript: string | null;
  label: string | null;
  kind: 'speech' | 'sound';
  source: string;
  duration: number;
  peaks: number[];
  source_url: string;
  license: string;
  matches?: Record<string, { rank: number; similarity: number }>;
};
type Health = { ready: boolean; error: string | null; clips: number };
const modes = [
  { id: 'combined', title: 'Combined', hint: 'Meaning + sound' },
  { id: 'transcript', title: 'Speech', hint: 'What was said' },
  { id: 'audio', title: 'Sounds', hint: 'What it sounds like' },
] as const;
const duration = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const initial = new URLSearchParams(location.search);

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
  const [health, setHealth] = useState<Health>({ ready: false, error: null, clips: 0 });
  const [draft, setDraft] = useState(initial.get('q') || '');
  const [query, setQuery] = useState(initial.get('q') || '');
  const [mode, setMode] = useState<Mode>(
    (['combined', 'transcript', 'audio'].includes(initial.get('mode') || '')
      ? initial.get('mode')
      : 'combined') as Mode,
  );
  const [kind, setKind] = useState<Kind>('');
  const [results, setResults] = useState<Clip[]>([]);
  const [similar, setSimilar] = useState<Clip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<Clip | null>(null);
  const [playing, setPlaying] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('resonance-saved') || '[]');
    } catch {
      return [];
    }
  });
  const audioRef = useRef<HTMLAudioElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const response = await fetch('/api/health');
        if (!response.ok) throw new Error();
        const h = await response.json();
        if (active) setHealth(h);
      } catch {
        if (active)
          setHealth({
            ready: false,
            error: 'Cannot reach the server. Check that the API is running.',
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
    const params = new URLSearchParams();
    if (query) {
      params.set('q', query);
      params.set('mode', mode);
    }
    history.replaceState({}, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
    setLoading(true);
    setError('');
    setElapsed(null);
    const execute = async () => {
      try {
        const filter = kind ? `?kind=${kind}` : '';
        const url = similar
          ? `/api/clips/${similar.id}/similar${filter}`
          : query
            ? '/api/search'
            : `/api/clips${filter}`;
        const response = await fetch(url, {
          signal: controller.signal,
          ...(query && !similar
            ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query, mode, kind: kind || null, limit: 50 }),
              }
            : {}),
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            typeof data.detail === 'string' ? data.detail : 'Search failed. Try a shorter query.',
          );
        if (!controller.signal.aborted) {
          setResults(data.results);
          setElapsed(data.elapsed_ms ?? null);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Something went wrong.');
          setResults([]);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    execute();
    return () => controller.abort();
  }, [query, mode, kind, similar, health.ready, attempt]);

  useEffect(() => {
    try {
      localStorage.setItem('resonance-saved', JSON.stringify(saved));
    } catch {
      /* Saving is optional in private browsing. */
    }
  }, [saved]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === '/' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const play = (clip: Clip) => {
    if (selected?.id === clip.id) {
      if (audioRef.current?.paused)
        audioRef.current.play().catch(() => setError('Playback failed. Try again.'));
      else audioRef.current?.pause();
    } else {
      setSelected(clip);
    }
  };
  const reset = () => {
    setQuery('');
    setDraft('');
    setSimilar(null);
    setKind('');
    setSavedOnly(false);
  };
  const example = (text: string, nextMode: Mode) => {
    setSimilar(null);
    setDraft(text);
    setQuery(text);
    setMode(nextMode);
  };
  const visible = results.filter((clip) => !savedOnly || saved.includes(clip.id));

  return (
    <div className="app-shell">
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
            Audio workspace<small>Personal collection</small>
          </div>
          <span className="workspace-badge">LOCAL</span>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <button className={`nav-item ${!savedOnly ? 'active' : ''}`} onClick={reset}>
          <Library size={18} />
          Explore library<span>{health.clips || '—'}</span>
        </button>
        <button
          className={`nav-item ${savedOnly ? 'active' : ''}`}
          onClick={() => {
            reset();
            setSavedOnly(true);
          }}
        >
          <Bookmark size={18} />
          Saved clips<span>{saved.length}</span>
        </button>
        <p className="nav-label collections-label">COLLECTIONS</p>
        <button
          className={`collection ${kind === 'speech' ? 'chosen' : ''}`}
          onClick={() => setKind(kind === 'speech' ? '' : 'speech')}
        >
          <span className="dot speech-dot" />
          Spoken words<span>LibriSpeech</span>
        </button>
        <button
          className={`collection ${kind === 'sound' ? 'chosen' : ''}`}
          onClick={() => setKind(kind === 'sound' ? '' : 'sound')}
        >
          <span className="dot sound-dot" />
          Everyday sounds<span>ESC-50</span>
        </button>
        <div className="sidebar-note">
          <span className="note-icon">
            <Sparkles size={19} />
          </span>
          <strong>A little curiosity goes a long way.</strong>
          <p>Find a phrase. Follow a sound. Discover something unexpected.</p>
        </div>
        <div className="sidebar-bottom">
          <span className={`status-dot ${health.ready ? 'online' : ''}`} />
          {health.ready
            ? 'Search engine ready'
            : health.error
              ? 'Setup required'
              : 'Models warming up'}
          <small>Runs on your machine</small>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <span>
            Workspace <ChevronRight size={14} /> <strong>Explore library</strong>
          </span>
          <details className="about">
            <summary>
              How search works <span>?</span>
            </summary>
            <div>
              <strong>Two ways to listen</strong>
              <p>
                Speech search finds meaning in transcripts using MiniLM. Sound search matches your
                description to audio with CLAP. Combined merges their rankings.
              </p>
              <p>
                Find similar compares audio embeddings. Similarity describes sound, not necessarily
                the words being spoken.
              </p>
              <p>
                This is a small research collection. Every search returns nearest matches, even when
                the concept is absent.
              </p>
              <a href="/docs" target="_blank" rel="noreferrer">
                Explore the API <ArrowUpRight size={14} />
              </a>
            </div>
          </details>
        </header>
        <div className="content">
          <div className="eyebrow">
            <span /> THE AUDIO EXPLORER
          </div>
          <div className="heading-row">
            <div>
              <h1>Every sound has a story.</h1>
              <p className="subtitle">
                Search beyond filenames. Discover audio by words, meaning, or sound.
              </p>
            </div>
            <div className="collection-count">
              <AudioLines size={23} />
              <div>
                <strong>{health.clips || '—'}</strong>
                <span>clips to discover</span>
              </div>
            </div>
          </div>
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
                onChange={(event) => setDraft(event.target.value)}
                placeholder="A phrase, a feeling, a familiar sound…"
                maxLength={500}
              />
              {draft && (
                <button
                  className="clear-query"
                  type="button"
                  onClick={() => {
                    setDraft('');
                    setQuery('');
                    setSimilar(null);
                  }}
                  aria-label="Clear search"
                >
                  <X size={17} />
                </button>
              )}
              <button
                className="search-submit"
                disabled={!health.ready || !draft.trim()}
                type="submit"
              >
                Search <ArrowUpRight size={17} />
              </button>
            </form>
            <div className="search-options">
              <div className="mode-tabs" role="group" aria-label="Search mode">
                {modes.map((item) => (
                  <button
                    key={item.id}
                    aria-pressed={mode === item.id}
                    title={item.hint}
                    className={mode === item.id ? 'selected' : ''}
                    onClick={() => {
                      setMode(item.id);
                      setSimilar(null);
                    }}
                  >
                    {item.id === 'combined' ? (
                      <Sparkles size={14} />
                    ) : item.id === 'transcript' ? (
                      <Volume2 size={14} />
                    ) : (
                      <AudioLines size={14} />
                    )}{' '}
                    {item.title}
                  </button>
                ))}
              </div>
              <span className="search-hint">
                {modes.find((item) => item.id === mode)?.hint}
                <kbd>/</kbd> to focus
              </span>
            </div>
          </section>
          <div className="examples">
            <span>Try a little inspiration</span>
            {[
              ['A dog barking', 'audio'],
              ['Someone coughing', 'audio'],
              ['A question', 'transcript'],
              ['Rain on a window', 'audio'],
            ].map(([text, m]) => (
              <button key={text} onClick={() => example(text, m as Mode)}>
                {text}
                <ArrowUpRight size={12} />
              </button>
            ))}
          </div>
          {!health.ready && (
            <div className={`notice ${health.error ? 'error' : ''}`} role="status">
              {health.error ||
                'The search models are warming up. You can browse and play the collection while they load.'}
            </div>
          )}
          <section className="library" aria-label="Audio results">
            <div className="results-heading">
              <div>
                <h2>
                  {similar
                    ? 'Follow the sound'
                    : savedOnly
                      ? 'Your saved clips'
                      : query
                        ? 'Search results'
                        : 'The collection'}
                  <span>{visible.length}</span>
                </h2>
                <p>
                  {similar
                    ? `Sounds like “${similar.title.slice(0, 70)}${similar.title.length > 70 ? '…' : ''}”`
                    : query
                      ? `Closest matches for “${query}”`
                      : 'A small collection. A world of things to hear.'}
                  {elapsed !== null && <span className="elapsed"> · {elapsed} ms</span>}
                </p>
              </div>
              <label className="filter">
                <SlidersHorizontal size={15} />
                <span className="sr-only">Filter audio type</span>
                <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
                  <option value="">All audio</option>
                  <option value="speech">Speech only</option>
                  <option value="sound">Sounds only</option>
                </select>
              </label>
            </div>
            {(query || similar || kind || savedOnly) && (
              <div className="active-filters">
                <button onClick={reset}>
                  Reset view <X size={13} />
                </button>
                {similar && <span>Audio-to-audio similarity</span>}
                {kind && <span>{kind === 'speech' ? 'Spoken words' : 'Everyday sounds'}</span>}
              </div>
            )}
            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}
            <div className="list-header">
              <span>CLIP / DESCRIPTION</span>
              <span>AUDIO PREVIEW</span>
              <span>SOURCE</span>
              <span>ACTIONS</span>
            </div>
            {loading ? (
              <div className="skeletons" role="status" aria-label="Loading clips">
                {[1, 2, 3, 4].map((i) => (
                  <div className="skeleton" key={i} />
                ))}
              </div>
            ) : visible.length ? (
              <div className="clip-list">
                {visible.map((clip, index) => (
                  <article
                    className={`clip-row ${selected?.id === clip.id ? 'current' : ''}`}
                    key={clip.id}
                  >
                    <div className="clip-description">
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
                          <span>{clip.kind === 'speech' ? 'SPOKEN WORDS' : 'EVERYDAY SOUNDS'}</span>
                          <span className="clip-number">{String(index + 1).padStart(2, '0')}</span>
                        </div>
                        <h3>{clip.title}</h3>
                        <div className="clip-bottom">
                          {clip.transcript ? (
                            <details className="transcript-details">
                              <summary>Read transcript</summary>
                              <p>{clip.transcript}</p>
                            </details>
                          ) : (
                            <span>Environmental audio · no speech transcript</span>
                          )}
                          {clip.matches && (
                            <details className="match-details">
                              <summary>Why this match?</summary>
                              <div>
                                {Object.entries(clip.matches).map(([name, match]) => (
                                  <p key={name}>
                                    {name === 'audio' ? 'Acoustic' : 'Transcript'} rank #
                                    {match.rank} · cosine {match.similarity.toFixed(3)}
                                  </p>
                                ))}
                                <small>Similarity scores are not probabilities.</small>
                              </div>
                            </details>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      className="waveform-button"
                      onClick={() => play(clip)}
                      aria-label={`Preview ${clip.title}`}
                    >
                      <Waveform peaks={clip.peaks} />
                      <span>{duration(clip.duration)}</span>
                    </button>
                    <a
                      className={`source-label ${clip.kind}`}
                      href={clip.source_url}
                      target="_blank"
                      rel="noreferrer"
                      title={`${clip.source} · ${clip.license}`}
                    >
                      {clip.source}
                      <ExternalLink size={11} />
                    </a>
                    <div className="row-actions">
                      <button
                        className="similar-button"
                        disabled={!health.ready}
                        onClick={() => {
                          setSimilar(clip);
                          setQuery('');
                          setDraft('');
                          setSavedOnly(false);
                        }}
                        title="Find acoustically similar clips"
                      >
                        <Sparkles size={15} />
                        <span>Find similar</span>
                      </button>
                      <button
                        className={`save-button ${saved.includes(clip.id) ? 'is-saved' : ''}`}
                        aria-label={`${saved.includes(clip.id) ? 'Unsave' : 'Save'} ${clip.title}`}
                        aria-pressed={saved.includes(clip.id)}
                        onClick={() =>
                          setSaved((previous) =>
                            previous.includes(clip.id)
                              ? previous.filter((id) => id !== clip.id)
                              : [...previous, clip.id],
                          )
                        }
                      >
                        <Bookmark
                          size={17}
                          fill={saved.includes(clip.id) ? 'currentColor' : 'none'}
                        />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              !error && (
                <div className="empty">
                  <Radio size={30} />
                  <h3>{savedOnly ? 'Keep something worth hearing.' : 'No clips in this view.'}</h3>
                  <p>
                    {savedOnly
                      ? 'Bookmark a clip to find it here later.'
                      : 'Try another audio type or reset your search.'}
                  </p>
                  <button onClick={reset}>
                    Explore the collection <ArrowUpRight size={15} />
                  </button>
                </div>
              )
            )}
            <footer className="library-footer">
              <span>
                <span className="dot" />
                Real audio. Open datasets. Endless curiosity.
              </span>
              <span>LibriSpeech + ESC-50 · Attribution in source links</span>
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
            <small>NOW LISTENING · {selected.source}</small>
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
            onError={() =>
              setError('This clip could not be played. Check the audio files and try again.')
            }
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
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
