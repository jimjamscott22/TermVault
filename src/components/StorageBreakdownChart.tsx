import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StoredSnapshot } from '../types/backup';
import { formatBytes } from '../services/cryptoEngine';

export interface StorageBreakdownChartProps {
  snapshots: StoredSnapshot[];
  totalChunkRawBytes: number;
  totalChunkStoredBytes: number;
  chunkCount: number;
  variant?: 'compact' | 'full';
}

type CompactChartMode = 'ratio' | 'composition' | 'chunks';

interface SnapshotSeriesPoint {
  id: string;
  shortLabel: string;
  mode: string;
  label: string;
  rawBytes: number;
  storedBytes: number;
  dedupSavedBytes: number;
  dedupRatioPercent: number;
  newChunkCount: number;
  reusedChunkCount: number;
}

interface CompositionSlice {
  name: string;
  value: number;
  color: string;
  description: string;
}

const COLORS = {
  raw: '#3B4859',
  stored: '#34D399',
  dedupSaved: '#38BDF8',
  compressionSaved: '#F59E0B',
  ratioLine: '#A7F3D0',
  newChunks: '#34D399',
  reusedChunks: '#38BDF8',
  grid: '#1E242D',
  axis: '#6E7681',
};

function formatCompactBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatRatioPct(numerator: number, denominator: number): string {
  if (denominator <= 0) return '0%';
  return `${Math.round((numerator / denominator) * 100)}%`;
}

interface CustomTooltipPayloadItem {
  dataKey?: string;
  name?: string;
  value?: number;
  color?: string;
  payload?: SnapshotSeriesPoint & { description?: string };
}

interface RatioTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}

const RatioTooltip: React.FC<RatioTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="min-w-[210px] rounded-md border border-[#2B3442] bg-[#0B0E11] px-3 py-2.5 text-xs shadow-xl">
      <div className="font-mono font-medium text-[#E6EDF3]">{point.id}</div>
      <div className="mt-0.5 truncate text-[#8B949E]">
        {point.label} · {point.mode}
      </div>
      <dl className="mt-2 space-y-1 border-t border-[#1E242D] pt-2 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <dt className="flex items-center gap-1.5 text-[#8B949E]">
            <span className="h-2 w-2 rounded-xs bg-[#3B4859]" />
            Raw Size
          </dt>
          <dd className="text-[#E6EDF3]">{formatBytes(point.rawBytes)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="flex items-center gap-1.5 text-[#8B949E]">
            <span className="h-2 w-2 rounded-xs bg-[#34D399]" />
            Encrypted Delta
          </dt>
          <dd className="text-emerald-400">{formatBytes(point.storedBytes)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="flex items-center gap-1.5 text-[#8B949E]">
            <span className="h-2 w-2 rounded-xs bg-[#38BDF8]" />
            Dedup Saved
          </dt>
          <dd className="text-sky-400">{formatBytes(point.dedupSavedBytes)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-[#1E242D] pt-1">
          <dt className="text-[#8B949E]">Dedup Ratio</dt>
          <dd className="font-semibold text-emerald-200">{point.dedupRatioPercent}%</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-[#8B949E]">Chunks (reused/new)</dt>
          <dd className="text-[#C9D1D9]">
            {point.reusedChunkCount} / {point.newChunkCount}
          </dd>
        </div>
      </dl>
    </div>
  );
};

const ChunkTooltip: React.FC<RatioTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const total = point.reusedChunkCount + point.newChunkCount;

  return (
    <div className="min-w-[190px] rounded-md border border-[#2B3442] bg-[#0B0E11] px-3 py-2.5 text-xs shadow-xl">
      <div className="font-mono font-medium text-[#E6EDF3]">{point.id}</div>
      <div className="mt-0.5 text-[#8B949E]">{point.mode} snapshot</div>
      <dl className="mt-2 space-y-1 border-t border-[#1E242D] pt-2 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <dt className="flex items-center gap-1.5 text-[#8B949E]">
            <span className="h-2 w-2 rounded-xs bg-[#38BDF8]" />
            Reused Chunks
          </dt>
          <dd className="text-sky-400">{point.reusedChunkCount}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="flex items-center gap-1.5 text-[#8B949E]">
            <span className="h-2 w-2 rounded-xs bg-[#34D399]" />
            New Chunks
          </dt>
          <dd className="text-emerald-400">{point.newChunkCount}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-[#1E242D] pt-1">
          <dt className="text-[#8B949E]">Reuse Share</dt>
          <dd className="font-semibold text-[#E6EDF3]">
            {formatRatioPct(point.reusedChunkCount, total)}
          </dd>
        </div>
      </dl>
    </div>
  );
};

interface CompositionTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: CompositionSlice }>;
  totalBytes: number;
}

const CompositionTooltip: React.FC<CompositionTooltipProps> = ({
  active,
  payload,
  totalBytes,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="max-w-[230px] rounded-md border border-[#2B3442] bg-[#0B0E11] px-3 py-2.5 text-xs shadow-xl">
      <div className="flex items-center gap-2 font-medium text-[#E6EDF3]">
        <span className="h-2.5 w-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.color }} />
        <span>{item.name}</span>
      </div>
      <div className="mt-1.5 font-mono tabular-nums text-[#E6EDF3]">
        {formatBytes(item.value)}{' '}
        <span className="text-[#8B949E]">({formatRatioPct(item.value, totalBytes)})</span>
      </div>
      <p className="mt-1 text-[#8B949E] leading-snug">{item.description}</p>
    </div>
  );
};

export const StorageBreakdownChart: React.FC<StorageBreakdownChartProps> = ({
  snapshots,
  totalChunkRawBytes,
  totalChunkStoredBytes,
  chunkCount,
  variant = 'compact',
}) => {
  const [compactMode, setCompactMode] = useState<CompactChartMode>('ratio');
  const [fullLeftMode, setFullLeftMode] = useState<'ratio' | 'chunks'>('ratio');

  const series = useMemo<SnapshotSeriesPoint[]>(() => {
    const limit = variant === 'full' ? 14 : 8;
    return [...snapshots]
      .slice(0, limit)
      .reverse()
      .map((snap) => ({
        id: snap.id,
        shortLabel: snap.id.slice(-4),
        mode: snap.mode,
        label: snap.label,
        rawBytes: snap.totalRawBytes,
        storedBytes: snap.storedEncryptedBytes,
        dedupSavedBytes: snap.dedupSavedBytes,
        dedupRatioPercent: snap.dedupRatioPercent,
        newChunkCount: snap.newChunkCount,
        reusedChunkCount: snap.reusedChunkCount,
      }));
  }, [snapshots, variant]);

  const totals = useMemo(() => {
    const totalLogicalBytes = snapshots.reduce((acc, s) => acc + s.totalRawBytes, 0);
    const totalDedupSavedFromSnaps = snapshots.reduce((acc, s) => acc + s.dedupSavedBytes, 0);
    const dedupSavedBytes =
      totalLogicalBytes > totalChunkRawBytes && totalChunkRawBytes > 0
        ? totalLogicalBytes - totalChunkRawBytes
        : totalDedupSavedFromSnaps;

    const compressionSavedBytes = Math.max(0, totalChunkRawBytes - totalChunkStoredBytes);
    const effectiveTotal = Math.max(
      totalLogicalBytes,
      totalChunkStoredBytes + compressionSavedBytes + dedupSavedBytes,
      totalChunkRawBytes
    );
    const totalSpaceSavedBytes = Math.max(0, effectiveTotal - totalChunkStoredBytes);
    const totalEfficiencyPct =
      effectiveTotal > 0 ? Math.round((totalSpaceSavedBytes / effectiveTotal) * 100) : 0;
    const dedupRatioPct =
      effectiveTotal > 0 ? Math.round((dedupSavedBytes / effectiveTotal) * 100) : 0;

    const totalReusedChunks = snapshots.reduce((acc, s) => acc + s.reusedChunkCount, 0);
    const totalNewChunks = snapshots.reduce((acc, s) => acc + s.newChunkCount, 0);

    const slices: CompositionSlice[] = [
      {
        name: 'Stored Ciphertext',
        value: totalChunkStoredBytes,
        color: COLORS.stored,
        description: 'Unique compressed AES-256-GCM chunks persisted in the local IndexedDB vault.',
      },
      {
        name: 'Chunk Dedup Saved',
        value: dedupSavedBytes,
        color: COLORS.dedupSaved,
        description: 'Raw file volume skipped by reusing matching SHA-256 content-addressed blocks.',
      },
      {
        name: 'Gzip Compression Saved',
        value: compressionSavedBytes,
        color: COLORS.compressionSaved,
        description: 'Bytes eliminated by Gzip pre-encryption compression on unique stored chunks.',
      },
    ].filter((slice) => slice.value > 0);

    return {
      totalLogicalBytes: effectiveTotal,
      dedupSavedBytes,
      compressionSavedBytes,
      totalSpaceSavedBytes,
      totalEfficiencyPct,
      dedupRatioPct,
      totalReusedChunks,
      totalNewChunks,
      slices,
    };
  }, [snapshots, totalChunkRawBytes, totalChunkStoredBytes]);

  if (snapshots.length === 0 && totalChunkRawBytes === 0) {
    return (
      <div className="flex h-56 flex-col items-center justify-center rounded-md border border-dashed border-[#222933] bg-[#0B0E11] px-4 text-center">
        <p className="text-sm font-medium text-[#C9D1D9]">No storage breakdown recorded yet</p>
        <p className="mt-1 max-w-sm text-xs text-[#8B949E]">
          Run your first backup to compare raw file size against deduplicated, compressed AES-256-GCM
          chunk storage.
        </p>
      </div>
    );
  }

  const renderRatioChart = (heightClass: string) => (
    <div className={`${heightClass} w-full min-w-0`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={series} margin={{ top: 8, right: 6, left: 0, bottom: 2 }}>
          <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="shortLabel"
            stroke={COLORS.axis}
            tick={{ fill: '#8B949E', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
            tickLine={false}
            axisLine={{ stroke: COLORS.grid }}
          />
          <YAxis
            yAxisId="bytes"
            stroke={COLORS.axis}
            width={54}
            tickFormatter={formatCompactBytes}
            tick={{ fill: '#6E7681', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            yAxisId="pct"
            orientation="right"
            domain={[0, 100]}
            width={38}
            tickFormatter={(v: number) => `${v}%`}
            tick={{ fill: '#6E7681', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ fill: 'rgba(255, 255, 255, 0.03)' }}
            content={<RatioTooltip />}
          />
          <Bar
            yAxisId="bytes"
            dataKey="rawBytes"
            name="Raw file size"
            fill={COLORS.raw}
            radius={[2, 2, 0, 0]}
            maxBarSize={variant === 'full' ? 24 : 18}
          />
          <Bar
            yAxisId="bytes"
            dataKey="storedBytes"
            name="Encrypted delta"
            fill={COLORS.stored}
            radius={[2, 2, 0, 0]}
            maxBarSize={variant === 'full' ? 24 : 18}
          />
          <Line
            yAxisId="pct"
            type="monotone"
            dataKey="dedupRatioPercent"
            name="Dedup ratio"
            stroke={COLORS.ratioLine}
            strokeWidth={2}
            dot={{ r: 3, fill: '#0B0E11', stroke: COLORS.ratioLine, strokeWidth: 1.75 }}
            activeDot={{ r: 4.5, fill: COLORS.ratioLine, stroke: '#0B0E11', strokeWidth: 1.5 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );

  const renderChunkChart = (heightClass: string) => (
    <div className={`${heightClass} w-full min-w-0`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 2 }}>
          <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="shortLabel"
            stroke={COLORS.axis}
            tick={{ fill: '#8B949E', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
            tickLine={false}
            axisLine={{ stroke: COLORS.grid }}
          />
          <YAxis
            stroke={COLORS.axis}
            width={40}
            allowDecimals={false}
            tick={{ fill: '#6E7681', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ fill: 'rgba(255, 255, 255, 0.03)' }}
            content={<ChunkTooltip />}
          />
          <Bar
            dataKey="reusedChunkCount"
            stackId="chunks"
            name="Reused chunks"
            fill={COLORS.reusedChunks}
            radius={[0, 0, 0, 0]}
            maxBarSize={variant === 'full' ? 32 : 24}
          />
          <Bar
            dataKey="newChunkCount"
            stackId="chunks"
            name="New chunks"
            fill={COLORS.newChunks}
            radius={[2, 2, 0, 0]}
            maxBarSize={variant === 'full' ? 32 : 24}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  const renderCompositionChart = (heightClass: string) => (
    <div className="flex flex-col gap-4">
      <div className={`relative ${heightClass} w-full min-w-0`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={totals.slices}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius="62%"
              outerRadius="86%"
              paddingAngle={totals.slices.length > 1 ? 2 : 0}
              stroke="#12161C"
              strokeWidth={1.5}
            >
              {totals.slices.map((slice) => (
                <Cell key={slice.name} fill={slice.color} />
              ))}
            </Pie>
            <Tooltip content={<CompositionTooltip totalBytes={totals.totalLogicalBytes} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-2xl font-semibold tabular-nums text-[#E6EDF3]">
            {totals.totalEfficiencyPct}%
          </span>
          <span className="mt-0.5 text-[11px] text-[#8B949E]">Space reduced</span>
        </div>
      </div>

      <dl className="divide-y divide-[#1E242D] text-xs">
        {totals.slices.map((slice) => (
          <div key={slice.name} className="flex items-center justify-between gap-3 py-2">
            <dt className="flex items-center gap-2 text-[#C9D1D9] min-w-0">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-xs"
                style={{ backgroundColor: slice.color }}
              />
              <span className="truncate">{slice.name}</span>
            </dt>
            <dd className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
              <span className="text-[#E6EDF3]">{formatBytes(slice.value)}</span>
              <span className="w-9 text-right text-[#8B949E]">
                {formatRatioPct(slice.value, totals.totalLogicalBytes)}
              </span>
            </dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 pt-2.5 font-medium">
          <dt className="text-[#8B949E]">Total Logical Archived</dt>
          <dd className="font-mono tabular-nums text-[#E6EDF3]">
            {formatBytes(totals.totalLogicalBytes)}
          </dd>
        </div>
      </dl>
    </div>
  );

  if (variant === 'full') {
    return (
      <div className="space-y-5">
        <div className="flex flex-col gap-3 border-b border-[#1E242D] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#E6EDF3]">
              Storage Usage &amp; Deduplication Breakdown
            </h2>
            <p className="mt-1 text-xs text-[#8B949E]">
              Compares raw logical dataset size across snapshots against unique encrypted chunks and
              SHA-256 block deduplication ratio.
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1 self-start rounded-md border border-[#222933] bg-[#0B0E11] p-1 shrink-0"
            role="tablist"
            aria-label="Chart series mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={fullLeftMode === 'ratio'}
              onClick={() => setFullLeftMode('ratio')}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                fullLeftMode === 'ratio'
                  ? 'bg-[#1D242E] text-emerald-400'
                  : 'text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              Size vs. Dedup Ratio
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={fullLeftMode === 'chunks'}
              onClick={() => setFullLeftMode('chunks')}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                fullLeftMode === 'chunks'
                  ? 'bg-[#1D242E] text-emerald-400'
                  : 'text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              Chunk Reuse
            </button>
          </div>
        </div>

        {/* Summary KPI line (no nested card borders) */}
        <div className="grid grid-cols-2 gap-4 border-b border-[#1E242D] pb-4 lg:grid-cols-4">
          <div>
            <div className="text-xs text-[#8B949E]">Raw Logical Archived</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6EDF3]">
              {formatBytes(totals.totalLogicalBytes)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#8B949E]">Encrypted Vault Footprint</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-400">
              {formatBytes(totalChunkStoredBytes)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#8B949E]">Dedup Space Avoided</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-sky-400">
              {formatBytes(totals.dedupSavedBytes)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#8B949E]">Total Efficiency</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6EDF3]">
              {totals.totalEfficiencyPct}%
              <span className="ml-1.5 text-xs font-normal text-[#8B949E]">
                ({chunkCount} chunks)
              </span>
            </div>
          </div>
        </div>

        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <div className="flex flex-col justify-between lg:col-span-7 min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B949E]">
              <div className="flex flex-wrap items-center gap-4">
                {fullLeftMode === 'ratio' ? (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#3B4859]" />
                      Raw file size
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#34D399]" />
                      Encrypted delta
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-0.5 w-3.5 bg-[#A7F3D0]" />
                      Dedup ratio (%)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#38BDF8]" />
                      Reused blocks ({totals.totalReusedChunks})
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#34D399]" />
                      New encrypted blocks ({totals.totalNewChunks})
                    </span>
                  </>
                )}
              </div>
              <span className="font-mono tabular-nums text-[#8B949E]">
                Last {series.length} snapshot{series.length === 1 ? '' : 's'}
              </span>
            </div>

            {fullLeftMode === 'ratio' ? renderRatioChart('h-[280px]') : renderChunkChart('h-[280px]')}
          </div>

          <div className="flex flex-col justify-between border-t border-[#1E242D] pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8 min-w-0">
            <div className="mb-2 text-xs font-medium text-[#C9D1D9]">
              Aggregate Storage Composition
            </div>
            {renderCompositionChart('h-[190px]')}
          </div>
        </div>
      </div>
    );
  }

  // Compact variant (Overview View)
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex items-center gap-1 rounded-md border border-[#222933] bg-[#0B0E11] p-0.5 shrink-0"
          role="tablist"
          aria-label="Storage chart view"
        >
          {(
            [
              { id: 'ratio', label: 'Ratio vs. Size' },
              { id: 'composition', label: 'Breakdown' },
              { id: 'chunks', label: 'Chunks' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={compactMode === tab.id}
              onClick={() => setCompactMode(tab.id)}
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                compactMode === tab.id
                  ? 'bg-[#1D242E] text-emerald-400'
                  : 'text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="font-mono text-[11px] tabular-nums text-[#8B949E]">
          {totals.totalEfficiencyPct}% saved · {chunkCount} blocks
        </span>
      </div>

      {compactMode === 'ratio' && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8B949E]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-[#3B4859]" />
              Raw size
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-[#34D399]" />
              Encrypted delta
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-[#A7F3D0]" />
              Dedup %
            </span>
          </div>
          {renderRatioChart('h-[215px]')}
        </>
      )}

      {compactMode === 'composition' && renderCompositionChart('h-[168px]')}

      {compactMode === 'chunks' && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8B949E]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-[#38BDF8]" />
              Reused ({totals.totalReusedChunks})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-[#34D399]" />
              New ({totals.totalNewChunks})
            </span>
          </div>
          {renderChunkChart('h-[215px]')}
        </>
      )}

      <div className="grid grid-cols-3 gap-2 border-t border-[#1E242D] pt-3 text-xs">
        <div>
          <div className="text-[11px] text-[#8B949E]">Logical</div>
          <div className="font-mono font-medium tabular-nums text-[#E6EDF3]">
            {formatBytes(totals.totalLogicalBytes)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#8B949E]">Vault Stored</div>
          <div className="font-mono font-medium tabular-nums text-emerald-400">
            {formatBytes(totalChunkStoredBytes)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#8B949E]">Dedup Saved</div>
          <div className="font-mono font-medium tabular-nums text-sky-400">
            {formatBytes(totals.dedupSavedBytes)}
          </div>
        </div>
      </div>
    </div>
  );
};
