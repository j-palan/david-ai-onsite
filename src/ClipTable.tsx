import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, MoreHorizontal, Pause, Play, Search } from 'lucide-react';
import type { Clip } from './types';
import { time } from './types';

export type Sort = 'default' | 'duration-asc' | 'duration-desc';
function SelectAll({
  checked,
  mixed,
  onChange,
  disabled,
}: {
  checked: boolean;
  mixed: boolean;
  onChange: () => void;
  disabled: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className="check-hit">
      <input
        ref={ref}
        type="checkbox"
        aria-label="Select all results"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
    </label>
  );
}
export function ClipTable({
  clips,
  picked,
  allPicked,
  loading,
  error,
  playingId,
  sort,
  onSort,
  onToggle,
  onSelectAll,
  onPlay,
  onInspect,
  onReset,
}: {
  clips: Clip[];
  picked: string[];
  allPicked: boolean;
  loading: boolean;
  error: string;
  playingId: string | null;
  sort: Sort;
  onSort: () => void;
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  onPlay: (clip: Clip) => void;
  onInspect: (clip: Clip) => void;
  onReset: () => void;
}) {
  return (
    <div
      className="table-scroll"
      role="region"
      aria-label="Audio clips"
      tabIndex={0}
      aria-busy={loading}
    >
      <table className="clip-table">
        <caption className="sr-only">Audio clips matching the current search and filters</caption>
        <thead>
          <tr>
            <th scope="col" className="check-cell">
              <SelectAll
                checked={allPicked}
                mixed={!allPicked && clips.some((clip) => picked.includes(clip.id))}
                disabled={!clips.length || loading}
                onChange={onSelectAll}
              />
            </th>
            <th scope="col">Clip / transcript</th>
            <th scope="col" className="source-cell">
              Dataset
            </th>
            <th
              scope="col"
              className="duration-heading"
              aria-sort={
                sort === 'duration-asc'
                  ? 'ascending'
                  : sort === 'duration-desc'
                    ? 'descending'
                    : 'none'
              }
            >
              <button className="sort-button" onClick={onSort} aria-label="Sort by duration">
                Duration
                {sort === 'duration-asc' ? (
                  <ArrowUp size={13} />
                ) : sort === 'duration-desc' ? (
                  <ArrowDown size={13} />
                ) : (
                  <ArrowUpDown size={13} />
                )}
              </button>
            </th>
            <th scope="col" className="format-cell">
              Audio
            </th>
            <th scope="col" className="emotion-cell">
              Emotion
            </th>
            <th scope="col" className="actions-heading">
              <span className="sr-only">Preview and details</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={7}>
                <div className="table-loading" role="status">
                  Loading clips…
                </div>
              </td>
            </tr>
          ) : (
            clips.map((clip) => (
              <tr
                key={clip.id}
                className={`clip-row ${picked.includes(clip.id) ? 'is-selected' : ''} ${playingId === clip.id ? 'is-playing' : ''}`}
              >
                <td className="check-cell">
                  <label className="check-hit">
                    <input
                      type="checkbox"
                      checked={picked.includes(clip.id)}
                      aria-label={`Select clip ${clip.id}`}
                      onChange={() => onToggle(clip.id)}
                    />
                  </label>
                </td>
                <td className="clip-cell">
                  <button
                    className="clip-title"
                    onClick={() => onInspect(clip)}
                    aria-label={`Inspect clip ${clip.id}`}
                    title={clip.title}
                  >
                    <span className="clip-text">{clip.title}</span>
                    <span className="clip-id">{clip.id}</span>
                  </button>
                </td>
                <td className="source-cell">
                  <span className="source-name">
                    <span
                      className={`source-dot source-${clip.source.toLowerCase().replace('-', '')}`}
                      aria-hidden="true"
                    />
                    {clip.source}
                  </span>
                </td>
                <td className="numeric duration-cell">{time(clip.duration)}</td>
                <td className="format-cell">
                  <span>{clip.sample_rate / 1000} kHz</span>
                  <small>
                    {clip.channels === 1 ? 'Mono' : `${clip.channels} channels`} · {clip.encoding}
                  </small>
                </td>
                <td className="emotion-cell">
                  {clip.emotion ? (
                    <span className="emotion-tag" title="Source annotation · acted speech">
                      {clip.emotion}
                    </span>
                  ) : (
                    <span className="unknown-emotion" aria-label="Emotion unlabelled">
                      —
                    </span>
                  )}
                </td>
                <td className="actions-cell">
                  <button
                    className={`icon-button ${playingId === clip.id ? 'active' : ''}`}
                    onClick={() => onPlay(clip)}
                    aria-label={`${playingId === clip.id ? 'Pause' : 'Play'} ${clip.title}`}
                  >
                    {playingId === clip.id ? (
                      <Pause size={16} fill="currentColor" />
                    ) : (
                      <Play size={16} fill="currentColor" />
                    )}
                  </button>
                  <button
                    className="icon-button"
                    onClick={() => onInspect(clip)}
                    aria-label={`Details for ${clip.id}`}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                </td>
              </tr>
            ))
          )}
          {!loading && !clips.length && !error && (
            <tr>
              <td colSpan={7}>
                <div className="empty-state">
                  <Search size={26} />
                  <h2>No matching clips</h2>
                  <p>Try a wider duration range or remove a filter.</p>
                  <button className="button" onClick={onReset}>
                    Clear filters
                  </button>
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
