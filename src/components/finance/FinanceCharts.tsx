import React, { useState } from 'react';
import { formatFcfa } from '../../utils/financeCalculations';
import type { AnnualFinancePoint } from '../../types/finance';

interface FinanceChartProps {
  year: number;
  series: AnnualFinancePoint[];
}

function formatCompactFcfa(val: number): string {
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (Math.abs(val) >= 1_000) return `${Math.round(val / 1_000)}k`;
  return String(Math.round(val));
}

export const MonthlyDuesBarChart: React.FC<FinanceChartProps> = ({ year, series }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxVal = Math.max(2000, ...series.map((p) => Math.max(p.expectedFcfa, p.collectedDuesFcfa)));
  const totalCollected = series.reduce((s, p) => s + p.collectedDuesFcfa, 0);
  const totalExpected = series.reduce((s, p) => s + p.expectedFcfa, 0);
  const width = 560;
  const height = 220;
  const pad = { top: 20, right: 16, bottom: 32, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const slotW = plotW / 12;
  const barW = Math.max(6, Math.min(15, slotW * 0.36));
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
            Cotisations mensuelles — {year}
          </h3>
          <p className="text-xs text-[var(--ws-text-subtle)]">
            Encaissé vs attendu par période
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--ws-text-muted)] tabular-nums">
          <span>
            Encaissé : <strong className="text-[#1B4332] dark:text-[#6EE7B7]">{formatFcfa(totalCollected)}</strong>
          </span>
          <span>
            Attendu : <strong className="text-[var(--ws-text)]">{formatFcfa(totalExpected)}</strong>
          </span>
        </div>
      </div>

      <div className="relative w-full">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={`Cotisations mensuelles ${year}`} onMouseLeave={() => setHoverIdx(null)}>
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = pad.top + plotH - ratio * plotH;
            return (
              <g key={ratio}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={width - pad.right}
                  y2={y}
                  stroke="currentColor"
                  className="text-[#DFDAD0] dark:text-[#2E3640]"
                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                />
                <text x={pad.left - 8} y={y + 3.5} textAnchor="end" fontSize="10" className="fill-[#687380] dark:fill-[#8C96A3] tabular-nums">
                  {formatCompactFcfa(ratio * maxVal)}
                </text>
              </g>
            );
          })}

          {series.map((pt, i) => {
            const cx = pad.left + i * slotW + slotW / 2;
            const hExp = (pt.expectedFcfa / maxVal) * plotH;
            const hCol = (pt.collectedDuesFcfa / maxVal) * plotH;
            return (
              <g key={pt.month} onMouseEnter={() => setHoverIdx(i)} className="cursor-pointer">
                <rect x={pad.left + i * slotW} y={pad.top} width={slotW} height={plotH} fill={hoverIdx === i ? 'rgba(166,132,56,0.08)' : 'transparent'} />
                <rect x={cx - barW - 1} y={pad.top + plotH - hExp} width={barW} height={Math.max(0, hExp)} rx="2" fill="#D5CFC2" className="dark:fill-[#38414C]" />
                <rect x={cx + 1} y={pad.top + plotH - hCol} width={barW} height={Math.max(0, hCol)} rx="2" fill="#1B4332" className="dark:fill-[#2D6A4F]" />
                <text x={cx} y={height - 10} textAnchor="middle" fontSize="10" className="fill-[#687380] dark:fill-[#9CA6B2]">
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="absolute top-2 right-2 rounded-lg bg-[#1D2228] text-[#F8F6F0] border border-[#A68438]/60 px-3 py-2 text-[11px] pointer-events-none tabular-nums shadow-lg">
            <p className="font-semibold text-[#E2C374]">{hovered.label} {year}</p>
            <p>Encaissé : <strong>{formatFcfa(hovered.collectedDuesFcfa)}</strong></p>
            <p>Attendu : <strong>{formatFcfa(hovered.expectedFcfa)}</strong></p>
            <p>En retard : <strong>{hovered.lateCount} membre(s)</strong></p>
          </div>
        )}
      </div>
    </div>
  );
};

export const IncomeExpenseAreaChart: React.FC<FinanceChartProps> = ({ year, series }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxVal = Math.max(2000, ...series.map((p) => Math.max(p.totalIncomeFcfa, p.expensesFcfa)));
  const totalIn = series.reduce((s, p) => s + p.totalIncomeFcfa, 0);
  const totalOut = series.reduce((s, p) => s + p.expensesFcfa, 0);
  const width = 560;
  const height = 220;
  const pad = { top: 20, right: 16, bottom: 32, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const getX = (i: number) => pad.left + (i / 11) * plotW;
  const getY = (v: number) => pad.top + plotH - (v / maxVal) * plotH;
  const linePath = (fn: (p: AnnualFinancePoint) => number) =>
    series.map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(fn(p)).toFixed(1)}`).join(' ');
  const areaPath = (fn: (p: AnnualFinancePoint) => number) =>
    `${linePath(fn)} L ${getX(11).toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${getX(0).toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`;

  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
            Recettes &amp; dépenses — {year}
          </h3>
          <p className="text-xs text-[var(--ws-text-subtle)]">
            Cotisations encaissées + contributions vs dépenses
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--ws-text-muted)] tabular-nums">
          <span>
            Recettes : <strong className="text-[#1B4332] dark:text-[#6EE7B7]">{formatFcfa(totalIn)}</strong>
          </span>
          <span>
            Dépenses : <strong className="text-[#8B261D] dark:text-[#FCA5A5]">{formatFcfa(totalOut)}</strong>
          </span>
        </div>
      </div>

      <div className="relative w-full">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={`Recettes et dépenses ${year}`} onMouseLeave={() => setHoverIdx(null)}>
          <defs>
            <linearGradient id="finIncGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1B4332" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#1B4332" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((ratio) => {
            const y = pad.top + plotH - ratio * plotH;
            return (
              <g key={ratio}>
                <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="currentColor" className="text-[#DFDAD0] dark:text-[#2E3640]" strokeDasharray={ratio === 0 ? undefined : '3 3'} />
                <text x={pad.left - 8} y={y + 3.5} textAnchor="end" fontSize="10" className="fill-[#687380] dark:fill-[#8C96A3] tabular-nums">
                  {formatCompactFcfa(ratio * maxVal)}
                </text>
              </g>
            );
          })}
          <path d={areaPath((p) => p.totalIncomeFcfa)} fill="url(#finIncGrad)" />
          <path d={linePath((p) => p.totalIncomeFcfa)} fill="none" stroke="#1B4332" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d={linePath((p) => p.expensesFcfa)} fill="none" stroke="#8B261D" strokeWidth="2" strokeDasharray="5 3" strokeLinecap="round" strokeLinejoin="round" />

          {series.map((pt, i) => (
            <g key={pt.month} onMouseEnter={() => setHoverIdx(i)} className="cursor-pointer">
              <rect x={getX(i) - plotW / 24} y={pad.top} width={plotW / 12} height={plotH} fill="transparent" />
              <circle cx={getX(i)} cy={getY(pt.totalIncomeFcfa)} r={hoverIdx === i ? 4.5 : 2.6} fill="#1B4332" stroke="#F8F6F0" strokeWidth="1.2" />
              <circle cx={getX(i)} cy={getY(pt.expensesFcfa)} r={hoverIdx === i ? 4.5 : 2.4} fill="#8B261D" stroke="#F8F6F0" strokeWidth="1.2" />
              <text x={getX(i)} y={height - 10} textAnchor="middle" fontSize="10" className="fill-[#687380] dark:fill-[#9CA6B2]">
                {pt.label}
              </text>
            </g>
          ))}
        </svg>

        {hovered && (
          <div className="absolute top-2 right-2 rounded-lg bg-[#1D2228] text-[#F8F6F0] border border-[#A68438]/60 px-3 py-2 text-[11px] pointer-events-none tabular-nums shadow-lg">
            <p className="font-semibold text-[#E2C374]">{hovered.label} {year}</p>
            <p>Recettes : <strong>{formatFcfa(hovered.totalIncomeFcfa)}</strong></p>
            <p>Dépenses : <strong>{formatFcfa(hovered.expensesFcfa)}</strong></p>
          </div>
        )}
      </div>
    </div>
  );
};

export const LateCountBarChart: React.FC<FinanceChartProps> = ({ year, series }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxVal = Math.max(1, ...series.map((p) => p.lateCount));
  const width = 560;
  const height = 200;
  const pad = { top: 20, right: 16, bottom: 32, left: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const slotW = plotW / 12;
  const barW = Math.max(8, Math.min(24, slotW * 0.56));
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
            Retards de paiement — {year}
          </h3>
          <p className="text-xs text-[var(--ws-text-subtle)]">
            Membres non régularisés après le 10 de chaque mois
          </p>
        </div>
      </div>

      <div className="relative w-full">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={`Retards de paiement ${year}`} onMouseLeave={() => setHoverIdx(null)}>
          {[0, 0.5, 1].map((ratio) => {
            const y = pad.top + plotH - ratio * plotH;
            return (
              <g key={ratio}>
                <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="currentColor" className="text-[#DFDAD0] dark:text-[#2E3640]" strokeDasharray={ratio === 0 ? undefined : '3 3'} />
                <text x={pad.left - 8} y={y + 3.5} textAnchor="end" fontSize="10" className="fill-[#687380] dark:fill-[#8C96A3] tabular-nums">
                  {Math.round(ratio * maxVal)}
                </text>
              </g>
            );
          })}
          {series.map((pt, i) => {
            const cx = pad.left + i * slotW + slotW / 2;
            const h = (pt.lateCount / maxVal) * plotH;
            return (
              <g key={pt.month} onMouseEnter={() => setHoverIdx(i)} className="cursor-pointer">
                <rect x={pad.left + i * slotW} y={pad.top} width={slotW} height={plotH} fill={hoverIdx === i ? 'rgba(139,38,29,0.06)' : 'transparent'} />
                <rect x={cx - barW / 2} y={pad.top + plotH - h} width={barW} height={Math.max(0, h)} rx="3" fill={pt.lateCount > 0 ? '#A68438' : '#DFDAD0'} />
                <text x={cx} y={height - 10} textAnchor="middle" fontSize="10" className="fill-[#687380] dark:fill-[#9CA6B2]">
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="absolute top-2 right-2 rounded-lg bg-[#1D2228] text-[#F8F6F0] border border-[#A68438]/60 px-3 py-1.5 text-[11px] pointer-events-none tabular-nums shadow-lg">
            <p className="font-semibold text-[#E2C374]">{hovered.label} {year}</p>
            <p>Retards : <strong>{hovered.lateCount} membre(s)</strong></p>
          </div>
        )}
      </div>
    </div>
  );
};

export const TreasuryBalanceLineChart: React.FC<FinanceChartProps> = ({ year, series }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const values = series.map((p) => p.cumulativeBalanceFcfa);
  const minVal = Math.min(0, ...values);
  const maxVal = Math.max(2000, ...values);
  const range = Math.max(1, maxVal - minVal);
  const endBalance = series[series.length - 1]?.cumulativeBalanceFcfa ?? 0;
  const width = 560;
  const height = 200;
  const pad = { top: 20, right: 16, bottom: 32, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const getX = (i: number) => pad.left + (i / 11) * plotW;
  const getY = (v: number) => pad.top + plotH - ((v - minVal) / range) * plotH;
  const line = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.cumulativeBalanceFcfa).toFixed(1)}`)
    .join(' ');
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
            Solde de trésorerie cumulé — {year}
          </h3>
          <p className="text-xs text-[var(--ws-text-subtle)]">
            Évolution réelle mois par mois
          </p>
        </div>
        <span className="text-xs font-semibold text-[#1B4332] dark:text-[#E2C374] tabular-nums">
          Fin d’année : {formatFcfa(endBalance)}
        </span>
      </div>

      <div className="relative w-full">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={`Solde cumulé ${year}`} onMouseLeave={() => setHoverIdx(null)}>
          {[0, 0.5, 1].map((ratio) => {
            const val = minVal + ratio * range;
            const y = getY(val);
            return (
              <g key={ratio}>
                <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="currentColor" className="text-[#DFDAD0] dark:text-[#2E3640]" strokeDasharray={val === 0 ? undefined : '3 3'} />
                <text x={pad.left - 8} y={y + 3.5} textAnchor="end" fontSize="10" className="fill-[#687380] dark:fill-[#8C96A3] tabular-nums">
                  {formatCompactFcfa(val)}
                </text>
              </g>
            );
          })}
          <path d={line} fill="none" stroke="#A68438" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          {series.map((pt, i) => (
            <g key={pt.month} onMouseEnter={() => setHoverIdx(i)} className="cursor-pointer">
              <rect x={getX(i) - plotW / 24} y={pad.top} width={plotW / 12} height={plotH} fill="transparent" />
              <circle cx={getX(i)} cy={getY(pt.cumulativeBalanceFcfa)} r={hoverIdx === i ? 5 : 2.8} fill="#A68438" stroke="#F8F6F0" strokeWidth="1.4" />
              <text x={getX(i)} y={height - 10} textAnchor="middle" fontSize="10" className="fill-[#687380] dark:fill-[#9CA6B2]">
                {pt.label}
              </text>
            </g>
          ))}
        </svg>

        {hovered && (
          <div className="absolute top-2 right-2 rounded-lg bg-[#1D2228] text-[#F8F6F0] border border-[#A68438]/60 px-3 py-1.5 text-[11px] pointer-events-none tabular-nums shadow-lg">
            <p className="font-semibold text-[#E2C374]">{hovered.label} {year}</p>
            <p>Solde : <strong>{formatFcfa(hovered.cumulativeBalanceFcfa)}</strong></p>
          </div>
        )}
      </div>
    </div>
  );
};
