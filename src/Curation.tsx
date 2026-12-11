import { useEffect, useRef, useState } from 'react';
import { Download, FolderPlus, X, SlidersHorizontal, Check, Info } from 'lucide-react';
import type { Clip, Collection, Filters, Snapshot, Summary } from './types';
import { time } from './types';

function useDialogFocus() {
  const ref = useRef<HTMLElement>(null);
  const previous = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const background = [...document.querySelectorAll<HTMLElement>('main, .sidebar, .player')];
    const oldInert = background.map((node) => node.inert);
    background.forEach((node) => {
      node.inert = true;
    });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!panel.contains(document.activeElement))
      panel.querySelector<HTMLElement>('input, select, button')?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const nodes = [
        ...panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]',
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
      document.body.style.overflow = overflow;
      if (previous.current?.isConnected) previous.current.focus();
    };
  }, []);
  return ref;
}

export function FilterPanel({
  filters,
  onChange,
}: {
  filters: Filters;
  onChange: (value: Filters) => void;
}) {
  const field = (key: keyof Filters, value: string, numeric = false, percent = false) =>
    onChange({
      ...filters,
      [key]: value === '' ? null : numeric ? Number(value) / (percent ? 100 : 1) : value,
    });
  return (
    <details className="filter-panel" open>
      <summary>
        <SlidersHorizontal size={16} />
        Dataset filters<span>Applied before semantic ranking</span>
      </summary>
      <div className="filter-grid">
        <label>
          Audio type
          <select
            aria-label="Audio type"
            value={filters.kind || ''}
            onChange={(e) => field('kind', e.target.value)}
          >
            <option value="">All audio</option>
            <option value="speech">Speech</option>
            <option value="sound">Environmental sounds</option>
          </select>
        </label>
        <label>
          Source dataset
          <select value={filters.source || ''} onChange={(e) => field('source', e.target.value)}>
            <option value="">All sources</option>
            {['LibriSpeech', 'ESC-50', 'RAVDESS'].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Emotion · source label
          <select value={filters.emotion || ''} onChange={(e) => field('emotion', e.target.value)}>
            <option value="">Any / unlabelled</option>
            {['angry', 'calm', 'happy', 'sad', 'neutral', 'fearful', 'disgust', 'surprised'].map(
              (value) => (
                <option key={value}>{value}</option>
              ),
            )}
            <option value="unknown">Unlabelled only</option>
          </select>
        </label>
        <label>
          Min duration (s)
          <input
            type="number"
            min="0"
            step="0.1"
            placeholder="No minimum"
            value={filters.min_duration ?? ''}
            onChange={(e) => field('min_duration', e.target.value, true)}
          />
        </label>
        <label>
          Max duration (s)
          <input
            type="number"
            min="0.1"
            step="0.1"
            placeholder="No maximum"
            value={filters.max_duration ?? ''}
            onChange={(e) => field('max_duration', e.target.value, true)}
          />
        </label>
        <label>
          Original sample rate
          <select
            value={filters.sample_rate ?? ''}
            onChange={(e) => field('sample_rate', e.target.value, true)}
          >
            <option value="">Any rate</option>
            {[16000, 44100, 48000].map((value) => (
              <option key={value} value={value}>
                {value / 1000} kHz
              </option>
            ))}
          </select>
        </label>
        <details className="advanced-filters">
          <summary>Quality and format options</summary>
          <div className="advanced-filter-grid">
            <label>
              Language
              <select
                value={filters.language || ''}
                onChange={(e) => field('language', e.target.value)}
              >
                <option value="">Any language</option>
                <option value="en">English</option>
                <option value="unknown">Unknown / non-speech</option>
              </select>
            </label>
            <label>
              Channels
              <select
                value={filters.channels ?? ''}
                onChange={(e) => field('channels', e.target.value, true)}
              >
                <option value="">Any channels</option>
                <option value="1">Mono</option>
                <option value="2">Stereo</option>
              </select>
            </label>
            <label>
              Max silence (%)
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                placeholder="No limit"
                value={filters.max_silence == null ? '' : Math.round(filters.max_silence * 100)}
                onChange={(e) => field('max_silence', e.target.value, true, true)}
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
                  filters.max_clipping == null
                    ? ''
                    : Number((filters.max_clipping * 100).toFixed(4))
                }
                onChange={(e) => field('max_clipping', e.target.value, true, true)}
              />
            </label>
            <div className="filter-note">
              <Info size={15} />
              <span>
                Emotion labels describe acted RAVDESS recordings. Silence uses a −40 dBFS frame
                threshold; clipping counts near-full-scale samples. These are measurements, not
                noise or quality guarantees.
              </span>
            </div>
          </div>
        </details>
      </div>
    </details>
  );
}

export function Stats({ summary, label }: { summary: Summary; label: string }) {
  return (
    <section className="dataset-stats" aria-label={label}>
      <div>
        <small>{label}</small>
        <strong>
          {summary.count}
          <span> clips</span>
        </strong>
      </div>
      <div>
        <small>Total audio</small>
        <strong>{time(summary.duration)}</strong>
      </div>
      <div>
        <small>Known speakers</small>
        <strong>{summary.speakers}</strong>
      </div>
      <div>
        <small>Source datasets</small>
        <strong>{Object.keys(summary.sources).length}</strong>
      </div>
      <details>
        <summary>Inspect distribution</summary>
        <div className="distribution">
          <strong>Source composition</strong>
          {Object.entries(summary.sources).map(([key, value]) => (
            <p key={key}>
              <span>{key}</span>
              <meter min="0" max={summary.count || 1} value={value} />
              <b>{value}</b>
            </p>
          ))}
          <strong>Emotion annotation coverage</strong>
          {Object.entries(summary.emotions).map(([key, value]) => (
            <p key={key}>
              <span>{key === 'unknown' ? 'Unlabelled' : key}</span>
              <meter min="0" max={summary.count || 1} value={value} />
              <b>{value}</b>
            </p>
          ))}
          <small>
            {summary.split_groups} speaker/source groups · {summary.transcripts} transcripts
          </small>
        </div>
      </details>
    </section>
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
  onSave: (collection: Collection) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(existing?.name || 'Untitled dataset');
  const dialogRef = useDialogFocus();
  return (
    <div className="dialog-overlay" onClick={onClose}>
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="collection-title"
        className="curation-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <button className="dialog-close" aria-label="Close dialog" onClick={onClose}>
          <X size={20} />
        </button>
        <FolderPlus className="dialog-symbol" size={28} />
        <h2 id="collection-title">{existing ? 'Update collection' : 'Create a collection'}</h2>
        <p>
          Keep a fixed selection of {selection.length} clips and the search criteria that led you
          here. Collections are saved in this browser.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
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
          <label>
            Collection name
            <input
              autoFocus
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button className="primary-action" type="submit">
            <Check size={16} />
            {existing ? 'Update collection' : 'Create collection'}
          </button>
        </form>
      </section>
    </div>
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
  const [format, setFormat] = useState('zip');
  const dialogRef = useDialogFocus();
  const [rate, setRate] = useState('');
  const [mono, setMono] = useState(false);
  const [crop, setCrop] = useState('');
  const [splits, setSplits] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tooShort = crop && clips.some((c) => c.duration < Number(crop));
  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/exports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clip_ids: clips.map((c) => c.id),
          name,
          format,
          assign_splits: splits,
          snapshot,
          ...(format === 'zip'
            ? {
                sample_rate: rate ? Number(rate) : null,
                mono,
                duration: crop ? Number(crop) : null,
              }
            : {}),
        }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(
          typeof data.detail === 'string'
            ? data.detail
            : 'Invalid export settings. Check the duration and format.',
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download =
        response.headers.get('Content-Disposition')?.match(/filename="?([^";]+)/)?.[1] ||
        `dataset.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="dialog-overlay"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
        className="curation-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) onClose();
        }}
      >
        <button
          className="dialog-close"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          <X size={20} />
        </button>
        <Download className="dialog-symbol" size={28} />
        <h2 id="export-title">Export your dataset</h2>
        <p>
          {clips.length} clips · {time(clips.reduce((sum, c) => sum + c.duration, 0))} of source
          audio. Includes hashes, provenance, annotations, and your selection criteria.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            download();
          }}
        >
          <label>
            Export format
            <select autoFocus value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="zip">Audio bundle + JSONL manifest (.zip)</option>
              <option value="jsonl">JSONL manifest only</option>
              <option value="csv">CSV manifest only</option>
            </select>
          </label>
          {format === 'zip' && (
            <div className="export-options">
              <label>
                Output sample rate
                <select value={rate} onChange={(e) => setRate(e.target.value)}>
                  <option value="">Keep original</option>
                  {[16000, 44100, 48000].map((value) => (
                    <option key={value} value={value}>
                      {value / 1000} kHz
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Exact duration (s)
                <input
                  type="number"
                  min="0.1"
                  max="60"
                  step="0.1"
                  placeholder="Keep full recording"
                  value={crop}
                  onChange={(e) => setCrop(e.target.value)}
                />
              </label>
              <label className="check-label">
                <input type="checkbox" checked={mono} onChange={(e) => setMono(e.target.checked)} />
                Convert to mono
              </label>
              <small>
                Crops start at 0s. Clips are never padded. Cropped speech retains its full-source
                transcript separately because word timing is unavailable.
              </small>
            </div>
          )}
          <label className="check-label">
            <input type="checkbox" checked={splits} onChange={(e) => setSplits(e.target.checked)} />
            Assign train / validation / test splits
          </label>
          <small>
            Stable 80/10/10 grouping by known speaker or source recording. Small collections may not
            populate every split. Original split metadata is retained.
          </small>
          {tooShort && (
            <div className="notice error" role="alert">
              Some clips are shorter than {crop}s. Filter by minimum duration before selecting an
              exact-length export.
            </div>
          )}
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          <div className="license-note">
            <Info size={16} />
            <span>
              Source licenses travel with your export. ESC-50 and RAVDESS include non-commercial
              restrictions; inspect the manifest before training or redistribution.
            </span>
          </div>
          <button className="primary-action" disabled={busy || !!tooShort} type="submit">
            <Download size={16} />
            {busy ? 'Preparing export…' : 'Download dataset'}
          </button>
        </form>
      </section>
    </div>
  );
}
