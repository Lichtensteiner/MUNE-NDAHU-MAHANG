import React, { useState } from 'react';
import type { BreakdownSlice, TimeSeriesPoint } from '../../services/adminAnalyticsService';

interface AreaTrendChartProps {
  title: string;
  subtitle?: string;
  data: TimeSeriesPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  emptyText?: string;
}

export const AreaTrendChart: React.FC<AreaTrendChartProps> = ({
  title,
  subtitle,
  data,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#1B4332',
  secondaryColor = '#A68438',
  emptyText = 'Aucune donnée enregistrée sur cette période.',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const totalPrimary = data.reduce((acc, p) => acc + p.value, 0);
  const totalSecondary = data.reduce((acc, p) => acc + (p.secondary ?? 0), 0);
  const hasAnyData = totalPrimary > 0 || totalSecondary > 0;

  const width = 560;
  const height = 210;
  const pad = { top: 20, right: 16, bottom: 32, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.value, d.secondary ?? 0))
  );

  const getX = (idx: number) =>
    data.length <= 1 ? pad.left + plotW / 2 : pad.left + (idx / (data.length - 1)) * plotW;
  const getY = (val: number) => pad.top + plotH - (val / maxVal) * plotH;

  const buildPath = (accessor: (p: TimeSeriesPoint) => number) =>
    data
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(accessor(p)).toFixed(1)}`)
      .join(' ');

  const buildArea = (accessor: (p: TimeSeriesPoint) => number) => {
    if (data.length === 0) return '';
    const line = buildPath(accessor);
    const lastX = getX(data.length - 1).toFixed(1);
    const firstX = getX(0).toFixed(1);
    const baseY = (pad.top + plotH).toFixed(1);
    return `${line} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  };

  const labelStep = Math.max(1, Math.ceil(data.length / 7));
  const hoveredPoint = hoveredIdx !== null ? data[hoveredIdx] : null;
  const gradId = `grad-${title.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}`;

  return (
    <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            {title}
          </h3>
          {subtitle && (
            <p className="text-[11px] text-[#78655A] dark:text-[#B5AEA0]">{subtitle}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: primaryColor }} />
            {primaryLabel} : <strong className="text-[#111411] dark:text-[#F8F6F0]">{totalPrimary}</strong>
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: secondaryColor }} />
              {secondaryLabel} : <strong className="text-[#111411] dark:text-[#F8F6F0]">{totalSecondary}</strong>
            </span>
          )}
        </div>
      </div>

      {!hasAnyData ? (
        <div className="h-[190px] flex items-center justify-center rounded-lg bg-[#F8F6F0] dark:bg-[#101410] text-xs text-[#78655A] dark:text-[#B5AEA0] px-4 text-center">
          {emptyText}
        </div>
      ) : (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label={title}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={primaryColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={primaryColor} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = pad.top + plotH - ratio * plotH;
              const tick = Math.round(ratio * maxVal);
              return (
                <g key={ratio}>
                  <line
                    x1={pad.left}
                    y1={y}
                    x2={width - pad.right}
                    y2={y}
                    stroke="currentColor"
                    className="text-[#DFDAD0] dark:text-[#253B2F]"
                    strokeWidth="1"
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    className="fill-[#78655A] dark:fill-[#9D9689] tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            <path d={buildArea((p) => p.value)} fill={`url(#${gradId})`} />
            <path
              d={buildPath((p) => p.value)}
              fill="none"
              stroke={primaryColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {secondaryLabel && (
              <path
                d={buildPath((p) => p.secondary ?? 0)}
                fill="none"
                stroke={secondaryColor}
                strokeWidth="2"
                strokeDasharray="5 3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {data.map((point, idx) => {
              const cx = getX(idx);
              const cy = getY(point.value);
              const showLabel = idx % labelStep === 0 || idx === data.length - 1;
              return (
                <g
                  key={point.key}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  className="cursor-pointer"
                >
                  <rect
                    x={cx - plotW / Math.max(data.length * 2, 2)}
                    y={pad.top}
                    width={plotW / Math.max(data.length, 1)}
                    height={plotH}
                    fill="transparent"
                  />
                  {hoveredIdx === idx && (
                    <line
                      x1={cx}
                      y1={pad.top}
                      x2={cx}
                      y2={pad.top + plotH}
                      stroke="#A68438"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={hoveredIdx === idx ? 5 : 3}
                    fill={hoveredIdx === idx ? '#A68438' : primaryColor}
                    stroke="#F8F6F0"
                    strokeWidth="1.5"
                  />
                  {secondaryLabel && (
                    <circle
                      cx={cx}
                      cy={getY(point.secondary ?? 0)}
                      r={hoveredIdx === idx ? 4.5 : 2.5}
                      fill={secondaryColor}
                      stroke="#F8F6F0"
                      strokeWidth="1.2"
                    />
                  )}
                  {showLabel && (
                    <text
                      x={cx}
                      y={height - 8}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-[#78655A] dark:fill-[#9D9689]"
                    >
                      {point.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {hoveredPoint && (
            <div className="absolute top-2 right-3 rounded-lg bg-[#111411] text-[#F8F6F0] border border-[#A68438]/60 px-3 py-1.5 text-[11px] shadow-lg pointer-events-none">
              <p className="font-semibold text-[#A68438]">{hoveredPoint.label}</p>
              <p className="tabular-nums">
                {primaryLabel} : <strong>{hoveredPoint.value}</strong>
              </p>
              {secondaryLabel && (
                <p className="tabular-nums">
                  {secondaryLabel} : <strong>{hoveredPoint.secondary ?? 0}</strong>
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface BarSeriesChartProps {
  title: string;
  subtitle?: string;
  data: TimeSeriesPoint[];
  barColor?: string;
  secondaryColor?: string;
  primaryLabel: string;
  secondaryLabel?: string;
  emptyText?: string;
}

export const GroupedBarChart: React.FC<BarSeriesChartProps> = ({
  title,
  subtitle,
  data,
  barColor = '#1B4332',
  secondaryColor = '#A68438',
  primaryLabel,
  secondaryLabel,
  emptyText = 'Aucune donnée enregistrée sur cette période.',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const totalPrimary = data.reduce((a, b) => a + b.value, 0);
  const totalSecondary = data.reduce((a, b) => a + (b.secondary ?? 0), 0);
  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.value, d.secondary ?? 0)));
  const hasAnyData = totalPrimary > 0 || totalSecondary > 0;

  const width = 560;
  const height = 210;
  const pad = { top: 20, right: 16, bottom: 32, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const slotW = plotW / Math.max(data.length, 1);
  const barW = secondaryLabel
    ? Math.max(4, Math.min(18, slotW * 0.34))
    : Math.max(6, Math.min(28, slotW * 0.6));
  const labelStep = Math.max(1, Math.ceil(data.length / 7));
  const hoveredPoint = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            {title}
          </h3>
          {subtitle && (
            <p className="text-[11px] text-[#78655A] dark:text-[#B5AEA0]">{subtitle}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: barColor }} />
            {primaryLabel} : <strong className="text-[#111411] dark:text-[#F8F6F0]">{totalPrimary}</strong>
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: secondaryColor }} />
              {secondaryLabel} : <strong className="text-[#111411] dark:text-[#F8F6F0]">{totalSecondary}</strong>
            </span>
          )}
        </div>
      </div>

      {!hasAnyData ? (
        <div className="h-[190px] flex items-center justify-center rounded-lg bg-[#F8F6F0] dark:bg-[#101410] text-xs text-[#78655A] dark:text-[#B5AEA0] px-4 text-center">
          {emptyText}
        </div>
      ) : (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto"
            role="img"
            aria-label={title}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            {[0, 0.5, 1].map((ratio) => {
              const y = pad.top + plotH - ratio * plotH;
              return (
                <g key={ratio}>
                  <line
                    x1={pad.left}
                    y1={y}
                    x2={width - pad.right}
                    y2={y}
                    stroke="currentColor"
                    className="text-[#DFDAD0] dark:text-[#253B2F]"
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    className="fill-[#78655A] dark:fill-[#9D9689] tabular-nums"
                  >
                    {Math.round(ratio * maxVal)}
                  </text>
                </g>
              );
            })}

            {data.map((point, idx) => {
              const centerX = pad.left + idx * slotW + slotW / 2;
              const h1 = (point.value / maxVal) * plotH;
              const h2 = ((point.secondary ?? 0) / maxVal) * plotH;
              const showLabel = idx % labelStep === 0 || idx === data.length - 1;
              return (
                <g
                  key={point.key}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  className="cursor-pointer"
                >
                  <rect
                    x={pad.left + idx * slotW}
                    y={pad.top}
                    width={slotW}
                    height={plotH}
                    fill={hoveredIdx === idx ? 'rgba(166,132,56,0.08)' : 'transparent'}
                  />
                  <rect
                    x={secondaryLabel ? centerX - barW - 1 : centerX - barW / 2}
                    y={pad.top + plotH - h1}
                    width={barW}
                    height={Math.max(0, h1)}
                    rx="3"
                    fill={barColor}
                  />
                  {secondaryLabel && (
                    <rect
                      x={centerX + 1}
                      y={pad.top + plotH - h2}
                      width={barW}
                      height={Math.max(0, h2)}
                      rx="3"
                      fill={secondaryColor}
                    />
                  )}
                  {showLabel && (
                    <text
                      x={centerX}
                      y={height - 8}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-[#78655A] dark:fill-[#9D9689]"
                    >
                      {point.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {hoveredPoint && (
            <div className="absolute top-2 right-3 rounded-lg bg-[#111411] text-[#F8F6F0] border border-[#A68438]/60 px-3 py-1.5 text-[11px] shadow-lg pointer-events-none">
              <p className="font-semibold text-[#A68438]">{hoveredPoint.label}</p>
              <p className="tabular-nums">
                {primaryLabel} : <strong>{hoveredPoint.value}</strong>
              </p>
              {secondaryLabel && (
                <p className="tabular-nums">
                  {secondaryLabel} : <strong>{hoveredPoint.secondary ?? 0}</strong>
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface DonutBreakdownChartProps {
  title: string;
  subtitle?: string;
  data: BreakdownSlice[];
  emptyText?: string;
}

export const DonutBreakdownChart: React.FC<DonutBreakdownChartProps> = ({
  title,
  subtitle,
  data,
  emptyText = 'Aucun média enregistré pour le moment.',
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const total = data.reduce((sum, item) => sum + item.value, 0);

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  return (
    <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 flex flex-col gap-3">
      <div>
        <h3 className="text-base font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
          {title}
        </h3>
        {subtitle && (
          <p className="text-[11px] text-[#78655A] dark:text-[#B5AEA0]">{subtitle}</p>
        )}
      </div>

      {total === 0 ? (
        <div className="h-[190px] flex items-center justify-center rounded-lg bg-[#F8F6F0] dark:bg-[#101410] text-xs text-[#78655A] dark:text-[#B5AEA0] px-4 text-center">
          {emptyText}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <div className="relative w-40 h-40 shrink-0">
            <svg viewBox="0 0 150 150" className="w-full h-full -rotate-90" role="img" aria-label={title}>
              {data.map((slice) => {
                const frac = slice.value / total;
                const dash = frac * circumference;
                const offset = -cumulative * circumference;
                cumulative += frac;
                const active = hoveredKey === slice.key;
                return (
                  <circle
                    key={slice.key}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="transparent"
                    stroke={slice.color}
                    strokeWidth={active ? 22 : 18}
                    strokeDasharray={`${dash} ${circumference}`}
                    strokeDashoffset={offset}
                    onMouseEnter={() => setHoveredKey(slice.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    className="transition-all duration-150 cursor-pointer"
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
              <span className="text-2xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] tabular-nums">
                {hoveredKey ? data.find((d) => d.key === hoveredKey)?.value ?? total : total}
              </span>
              <span className="text-[10px] uppercase tracking-wider text-[#78655A] dark:text-[#B5AEA0]">
                {hoveredKey ? 'médias' : 'au total'}
              </span>
            </div>
          </div>

          <ul className="flex-1 w-full space-y-2 text-xs">
            {data.map((slice) => {
              const pct = Math.round((slice.value / total) * 100);
              return (
                <li
                  key={slice.key}
                  onMouseEnter={() => setHoveredKey(slice.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={`flex items-center justify-between gap-2 px-2 py-1 rounded transition-colors cursor-default ${
                    hoveredKey === slice.key ? 'bg-[#EFECE4] dark:bg-[#1E261E]' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate text-[#111411] dark:text-[#F8F6F0]">
                      {slice.label}
                    </span>
                  </span>
                  <span className="tabular-nums text-[#5C4033] dark:text-[#C9C2B2] shrink-0">
                    <strong className="text-[#111411] dark:text-[#F8F6F0]">{slice.value}</strong> ({pct}%)
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
