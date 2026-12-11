export type Mode = 'combined' | 'transcript' | 'audio';
export type Filters = {
  kind?: string | null;
  source?: string | null;
  emotion?: string | null;
  language?: string | null;
  min_duration?: number | null;
  max_duration?: number | null;
  sample_rate?: number | null;
  channels?: number | null;
  max_silence?: number | null;
  max_clipping?: number | null;
  clip_ids?: string[] | null;
};
export type Clip = {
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
  sample_rate: number;
  channels: number;
  encoding: string;
  content_hash: string;
  emotion: string | null;
  emotion_source: string | null;
  delivery: string | null;
  speaker_id: string | null;
  source_id: string;
  source_split: string;
  recording_id: string;
  split_group: string;
  language: string | null;
  silence_ratio: number;
  clipping_ratio: number;
  matches?: Record<string, { rank: number; similarity: number }>;
};
export type Snapshot = {
  query?: string | null;
  mode: Mode;
  similar_to?: string | null;
  filters: Filters;
};
export type Collection = {
  id: string;
  name: string;
  clipIds: string[];
  createdAt: string;
  snapshot: Snapshot;
};
export type Summary = {
  count: number;
  duration: number;
  speakers: number;
  split_groups: number;
  sources: Record<string, number>;
  emotions: Record<string, number>;
  sample_rates: Record<string, number>;
  licenses: Record<string, number>;
  transcripts: number;
};
export const time = (seconds: number) =>
  seconds < 60
    ? `${seconds.toFixed(1)}s`
    : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
export function summarize(clips: Clip[]): Summary {
  const counts = (key: keyof Clip) =>
    clips.reduce<Record<string, number>>((result, clip) => {
      const value = String(clip[key] || 'unknown');
      result[value] = (result[value] || 0) + 1;
      return result;
    }, {});
  return {
    count: clips.length,
    duration: clips.reduce((sum, c) => sum + c.duration, 0),
    speakers: new Set(clips.map((c) => c.speaker_id).filter(Boolean)).size,
    split_groups: new Set(clips.map((c) => c.split_group).filter(Boolean)).size,
    sources: counts('source'),
    emotions: counts('emotion'),
    sample_rates: counts('sample_rate'),
    licenses: counts('license'),
    transcripts: clips.filter((c) => c.transcript).length,
  };
}
