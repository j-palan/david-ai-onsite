import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  SlidersHorizontal,
  ChevronDown,
  Clock3,
  ArrowUpRight,
  Play,
  Pause,
} from 'lucide-react';
import type { Clip, Collection, Filters, Snapshot } from './types';
import { time } from './types';

export function Modal({
  title,
  onClose,
  children,
  drawer = false,
  dismissible = true,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  drawer?: boolean;
  dismissible?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const previous = useRef(document.activeElement as HTMLElement | null);
  const id = drawer ? 'detail-dialog-title' : 'modal-title';
  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const background = [
      ...document.querySelectorAll<HTMLElement>('.app-header, .sidebar, main, .player'),
    ];
    const oldInert = background.map((node) => node.inert);
    background.forEach((node) => {
      node.inert = true;
    });
    if (!panel.contains(document.activeElement))
      panel.querySelector<HTMLElement>('input,select,button')?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const nodes = [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]',
        ),
      ].filter((node) => node.offsetParent !== null);
      const first = nodes[0],
        last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    panel.addEventListener('keydown', trap);
    return () => {
      panel.removeEventListener('keydown', trap);
      background.forEach((node, index) => {
        node.inert = oldInert[index];
      });
      if (previous.current?.isConnected) previous.current.focus();
    };
  }, []);
  return (
    <div
      className={`overlay ${drawer ? 'drawer-overlay' : ''}`}
      onClick={() => {
        if (dismissible) onClose();
      }}
    >
      <section
        ref={ref}
        className={drawer ? 'drawer' : 'dialog'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && dismissible) onClose();
        }}
      >
        <header className="dialog-header">
          <h2 id={id}>{title}</h2>
          <button
            className="icon-button"
            aria-label="Close dialog"
            disabled={!dismissible}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function DurationFilter({
  filters,
  onChange,
}: {
  filters: Filters;
  onChange: (value: Filters) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [min, setMin] = useState(''),
    [max, setMax] = useState(''),
    [error, setError] = useState('');
  const close = () => {
    if (ref.current) {
      ref.current.open = false;
      ref.current.querySelector('summary')?.focus();
    }
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node))
        ref.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  const caption =
    filters.min_duration != null || filters.max_duration != null
      ? `${filters.min_duration ?? 0}–${filters.max_duration ?? '∞'}s`
      : 'Duration';
  return (
    <details
      ref={ref}
      className="duration-filter"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setMin(filters.min_duration?.toString() || '');
          setMax(filters.max_duration?.toString() || '');
          setError('');
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <summary className={`filter-button ${caption !== 'Duration' ? 'is-filtered' : ''}`}>
        <Clock3 size={15} />
        {caption}
        <ChevronDown size={13} />
      </summary>
      <div className="filter-popover">
        <h3>Duration range</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (min !== '' && max !== '' && Number(min) > Number(max)) {
              setError('Minimum must be less than or equal to maximum.');
              return;
            }
            onChange({
              ...filters,
              min_duration: min === '' ? null : Number(min),
              max_duration: max === '' ? null : Number(max),
            });
            close();
          }}
        >
          <div className="form-grid">
            <label>
              Min duration (s)
              <input
                type="number"
                min="0"
                step="0.1"
                value={min}
                placeholder="0"
                onChange={(event) => {
                  setMin(event.target.value);
                  setError('');
                }}
              />
            </label>
            <label>
              Max duration (s)
              <input
                type="number"
                min="0.1"
                step="0.1"
                value={max}
                placeholder="No limit"
                onChange={(event) => {
                  setMax(event.target.value);
                  setError('');
                }}
              />
            </label>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => {
                onChange({ ...filters, min_duration: null, max_duration: null });
                close();
              }}
            >
              Reset
            </button>
            <button className="button primary" type="submit">
              Apply duration
            </button>
          </div>
        </form>
      </div>
    </details>
  );
}

export function FilterToolbar({
  filters,
  onChange,
  onAdvanced,
}: {
  filters: Filters;
  onChange: (value: Filters) => void;
  onAdvanced: () => void;
}) {
  const advanced = ['language', 'sample_rate', 'channels', 'max_silence', 'max_clipping'].filter(
    (key) => filters[key as keyof Filters] != null,
  ).length;
  const any = Object.values(filters).some((value) => value != null);
  return (
    <div className="filter-toolbar" aria-label="Dataset filters">
      <label className="select-filter">
        <span>Type</span>
        <select
          aria-label="Audio type"
          value={filters.kind || ''}
          onChange={(event) => onChange({ ...filters, kind: event.target.value || null })}
        >
          <option value="">All audio</option>
          <option value="speech">Speech</option>
          <option value="sound">Sounds</option>
        </select>
      </label>
      <label className="select-filter">
        <span>Source</span>
        <select
          aria-label="Source dataset"
          value={filters.source || ''}
          onChange={(event) => onChange({ ...filters, source: event.target.value || null })}
        >
          <option value="">All datasets</option>
          {['LibriSpeech', 'ESC-50', 'RAVDESS'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <label className="select-filter">
        <span>Emotion</span>
        <select
          aria-label="Emotion"
          value={filters.emotion || ''}
          onChange={(event) => onChange({ ...filters, emotion: event.target.value || null })}
        >
          <option value="">Any emotion</option>
          {['angry', 'calm', 'happy', 'sad', 'neutral', 'fearful', 'disgust', 'surprised'].map(
            (value) => (
              <option key={value}>{value}</option>
            ),
          )}
          <option value="unknown">Unlabelled</option>
        </select>
      </label>
      <DurationFilter filters={filters} onChange={onChange} />
      <button className={`filter-button ${advanced ? 'is-filtered' : ''}`} onClick={onAdvanced}>
        <SlidersHorizontal size={15} />
        More filters{advanced > 0 && <span className="count-badge">{advanced}</span>}
      </button>
      {any && (
        <button className="text-button clear-filters" onClick={() => onChange({})}>
          Clear filters
        </button>
      )}
    </div>
  );
}

export function AdvancedFilters({
  filters,
  onApply,
  onClose,
}: {
  filters: Filters;
  onApply: (value: Filters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(filters);
  const field = (key: keyof Filters, value: string, numeric = false, percent = false) =>
    setDraft({
      ...draft,
      [key]: value === '' ? null : numeric ? Number(value) / (percent ? 100 : 1) : value,
    });
  return (
    <Modal title="More filters" onClose={onClose}>
      <form
        className="dialog-body"
        onSubmit={(event) => {
          event.preventDefault();
          onApply(draft);
          onClose();
        }}
      >
        <p className="helper">Filter the original recordings before ranking results.</p>
        <div className="form-grid">
          <label>
            Language
            <select
              value={draft.language || ''}
              onChange={(event) => field('language', event.target.value)}
            >
              <option value="">Any language</option>
              <option value="en">English</option>
              <option value="unknown">Unknown / non-speech</option>
            </select>
          </label>
          <label>
            Sample rate
            <select
              value={draft.sample_rate ?? ''}
              onChange={(event) => field('sample_rate', event.target.value, true)}
            >
              <option value="">Any sample rate</option>
              {[16000, 44100, 48000].map((value) => (
                <option key={value} value={value}>
                  {value / 1000} kHz
                </option>
              ))}
            </select>
          </label>
          <label>
            Channels
            <select
              value={draft.channels ?? ''}
              onChange={(event) => field('channels', event.target.value, true)}
            >
              <option value="">Any channels</option>
              <option value="1">Mono</option>
              <option value="2">Stereo</option>
            </select>
          </label>
        </div>
        <fieldset className="quality-fields">
          <legend>Measured audio properties</legend>
          <div className="form-grid">
            <label>
              Max silence (%)
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                placeholder="No limit"
                value={draft.max_silence == null ? '' : Math.round(draft.max_silence * 100)}
                onChange={(event) => field('max_silence', event.target.value, true, true)}
              />
            </label>
            <label>
              Max clipping (%)
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                placeholder="No limit"
                value={
                  draft.max_clipping == null ? '' : Number((draft.max_clipping * 100).toFixed(4))
                }
                onChange={(event) => field('max_clipping', event.target.value, true, true)}
              />
            </label>
          </div>
          <p className="helper">
            Silence: frames below −40 dBFS. Clipping: samples near full scale. These measurements
            are not noise or perceptual quality scores.
          </p>
        </fieldset>
        <div className="form-actions">
          <button className="button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" type="submit">
            Apply filters
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CollectionDialog({
  selection,
  existing,
  snapshot,
  onSave,
  onClose,
}: {
  selection: string[];
  existing: Collection | null;
  snapshot: Snapshot;
  onSave: (value: Collection) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(existing?.name || '');
  return (
    <Modal title={existing ? 'Rename collection' : 'Save collection'} onClose={onClose}>
      <form
        className="dialog-body"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim())
            onSave({
              id: existing?.id || crypto.randomUUID(),
              name: name.trim(),
              clipIds: selection,
              createdAt: existing?.createdAt || new Date().toISOString(),
              snapshot,
            });
        }}
      >
        <p className="helper">{selection.length} clips. Collections are saved in this browser.</p>
        <label>
          Collection name
          <input
            autoFocus
            required
            maxLength={80}
            placeholder="e.g. Angry speech evaluation"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="form-actions">
          <button className="button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" type="submit">
            {existing ? 'Save name' : 'Create collection'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ExportDialog({
  clips,
  snapshot,
  name,
  onClose,
}: {
  clips: Clip[];
  snapshot: Snapshot;
  name: string;
  onClose: () => void;
}) {
  const [format, setFormat] = useState('zip'),
    [rate, setRate] = useState(''),
    [mono, setMono] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/exports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clip_ids: clips.map((clip) => clip.id),
          name,
          format,
          snapshot,
          ...(format === 'zip' ? { sample_rate: rate ? Number(rate) : null, mono } : {}),
        }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(
          typeof data.detail === 'string'
            ? data.detail
            : 'Export failed. Check the selected clips and try again.',
        );
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download =
        response.headers.get('Content-Disposition')?.match(/filename="?([^";]+)/)?.[1] ||
        `dataset.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Export dataset" onClose={onClose} dismissible={!busy}>
      <form
        className="dialog-body"
        onSubmit={(event) => {
          event.preventDefault();
          download();
        }}
      >
        <p className="export-summary">
          <strong>{clips.length} clips</strong>
          <span>·</span>
          {time(clips.reduce((sum, clip) => sum + clip.duration, 0))} of audio
        </p>
        <fieldset className="format-choices" disabled={busy}>
          <legend>File format</legend>
          {[
            {
              id: 'zip',
              title: 'Audio + manifest',
              description: 'Original recordings and metadata in a ZIP file',
              extension: '.zip',
            },
            {
              id: 'jsonl',
              title: 'JSONL manifest',
              description: 'One metadata record per line',
              extension: '.jsonl',
            },
            {
              id: 'csv',
              title: 'CSV manifest',
              description: 'Metadata for spreadsheets and scripts',
              extension: '.csv',
            },
          ].map((option) => (
            <label
              className={`format-choice ${format === option.id ? 'selected' : ''}`}
              key={option.id}
            >
              <input
                type="radio"
                name="export-format"
                value={option.id}
                checked={format === option.id}
                onChange={() => setFormat(option.id)}
              />
              <span>
                <strong>{option.title}</strong>
                <small>{option.description}</small>
              </span>
              <code>{option.extension}</code>
            </label>
          ))}
        </fieldset>
        {format === 'zip' && (
          <details className="conversion-options">
            <summary>Audio format options</summary>
            <div>
              <label>
                Output sample rate
                <select
                  disabled={busy}
                  value={rate}
                  onChange={(event) => setRate(event.target.value)}
                >
                  <option value="">Keep original</option>
                  {[16000, 44100, 48000].map((value) => (
                    <option key={value} value={value}>
                      {value / 1000} kHz
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={mono}
                  onChange={(event) => setMono(event.target.checked)}
                />
                Convert to mono
              </label>
            </div>
          </details>
        )}
        <p className="helper">
          Full recordings, source annotations, and original source splits are preserved.
        </p>
        <details className="license-details">
          <summary>Source licenses</summary>
          {[...new Map(clips.map((clip) => [clip.source, clip.license])).entries()].map(
            ([source, license]) => (
              <p key={source}>
                {source}
                <span>{license}</span>
              </p>
            ),
          )}
        </details>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button className="button" type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={busy} type="submit">
            <Download size={16} />
            {busy ? 'Preparing…' : 'Download dataset'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Waveform({ peaks }: { peaks: number[] }) {
  return (
    <div className="waveform" aria-hidden="true">
      {peaks.map((peak, index) => (
        <span key={index} style={{ height: `${Math.max(5, Math.sqrt(peak) * 100)}%` }} />
      ))}
    </div>
  );
}
export function ClipInspector({
  clip,
  playing,
  onPlay,
  onSimilar,
  onClose,
}: {
  clip: Clip;
  playing: boolean;
  onPlay: () => void;
  onSimilar: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Clip details" onClose={onClose} drawer>
      <div className="drawer-body">
        <div className="clip-origin">
          {clip.source}
          <span>{clip.kind === 'speech' ? 'Speech' : 'Environmental audio'}</span>
        </div>
        <h3 className="inspector-title">{clip.title}</h3>
        <code className="inspector-id">{clip.id}</code>
        <div className="inspector-audio">
          <Waveform peaks={clip.peaks} />
          <div>
            <button className="button primary" onClick={onPlay}>
              {playing ? <Pause size={15} /> : <Play size={15} />}{' '}
              {playing ? 'Pause audio' : 'Play audio'}
            </button>
            <button className="button" onClick={onSimilar}>
              Find similar
            </button>
            <span>{time(clip.duration)}</span>
          </div>
        </div>
        <section className="inspector-section">
          <h4>Transcript</h4>
          <p>{clip.transcript || 'No speech transcript is provided for this recording.'}</p>
        </section>
        <section className="inspector-section">
          <h4>Annotations</h4>
          <dl className="metadata-grid">
            <dt>Emotion</dt>
            <dd>{clip.emotion || 'Unlabelled'}</dd>
            {clip.emotion && (
              <>
                <dt>Label origin</dt>
                <dd>Source annotation · acted speech</dd>
              </>
            )}
            {clip.label && (
              <>
                <dt>Sound event</dt>
                <dd>{clip.label.replaceAll('_', ' ')}</dd>
              </>
            )}
            <dt>Language</dt>
            <dd>{clip.language === 'en' ? 'English' : 'Not applicable / unknown'}</dd>
          </dl>
        </section>
        <section className="inspector-section">
          <h4>Recording</h4>
          <dl className="metadata-grid">
            <dt>Duration</dt>
            <dd>{clip.duration.toFixed(3)} seconds</dd>
            <dt>Sample rate</dt>
            <dd>{clip.sample_rate.toLocaleString()} Hz</dd>
            <dt>Channels</dt>
            <dd>{clip.channels === 1 ? 'Mono' : clip.channels}</dd>
            <dt>Encoding</dt>
            <dd>{clip.encoding}</dd>
            <dt>Speaker</dt>
            <dd>{clip.speaker_id || 'Unknown / not applicable'}</dd>
            <dt>Source split</dt>
            <dd>{clip.source_split}</dd>
            <dt>Recording ID</dt>
            <dd>{clip.recording_id}</dd>
            <dt>License</dt>
            <dd>{clip.license}</dd>
          </dl>
          <a className="source-link" href={clip.source_url} target="_blank" rel="noreferrer">
            View source dataset
            <ArrowUpRight size={15} />
          </a>
        </section>
        {clip.matches && (
          <section className="inspector-section">
            <h4>Retrieval evidence</h4>
            {Object.entries(clip.matches).map(([space, match]) => (
              <p className="evidence-line" key={space}>
                <span>
                  {space === 'audio' ? 'Acoustic' : 'Transcript'} rank #{match.rank}
                </span>
                <code>{match.similarity.toFixed(3)} cosine</code>
              </p>
            ))}
            <p className="helper">Similarity is not a confidence score.</p>
          </section>
        )}
        <details className="inspector-more">
          <summary>Quality measurements &amp; checksum</summary>
          <dl className="metadata-grid">
            <dt>Silence</dt>
            <dd>{(clip.silence_ratio * 100).toFixed(1)}% of frames below −40 dBFS</dd>
            <dt>Clipping</dt>
            <dd>{(clip.clipping_ratio * 100).toFixed(3)}% near-full-scale samples</dd>
            <dt>SHA-256</dt>
            <dd>
              <code className="hash">{clip.content_hash}</code>
            </dd>
          </dl>
        </details>
      </div>
    </Modal>
  );
}
