import React, { useMemo, useState } from 'react';
import {
  Compass,
  Download,
  Maximize2,
  RotateCcw,
  Wind,
  X,
  BarChart3,
  Radar as RadarIcon,
  Activity,
  Layers,
  ChevronRight,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  CurrentObservation,
  DailyForecast,
  HourlyForecast,
  UnitSystem,
  WeatherStation,
} from '../types/weather';
import {
  buildWindRoseCsv,
  computeWindRoseSummary,
  formatSpeedValue,
  WIND_SPEED_BRACKETS,
  WindRoseSectorDatum,
  WindRoseSummary,
  WindRoseWindow,
  COMPASS_SECTORS_16,
} from '../utils/windRoseAnalytics';
import { triggerTextDownload } from '../utils/spatialExport';
import {
  ResponsiveContainer,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ReferenceLine,
} from 'recharts';

export type WindRoseChartTab = 'polar' | 'distribution' | 'dual' | 'climatology';

interface WindRosePanelProps {
  station: WeatherStation;
  obs: CurrentObservation;
  hourly: HourlyForecast[];
  daily: DailyForecast[];
  unit: UnitSystem;
  timelineOffsetHours: number;
  variant?: 'compact' | 'expanded';
  onExpand?: () => void;
  onClose?: () => void;
}

/**
 * Calculates climatological Weibull distribution curve and wind energy index
 */
function computeClimatologicalMetrics(summary: WindRoseSummary) {
  const vScalarMs = (summary.scalarMeanSpeedKmh * 1000) / 3600;
  // Estimate shape factor k from persistence (higher persistence => higher k, typical 1.6 - 2.5)
  const k = Math.max(1.4, Math.min(2.8, 1.5 + summary.persistenceRatio * 1.1));
  // Scale factor c ~ vMean / Gamma(1 + 1/k) ~ vMean * 1.12
  const cMs = vScalarMs * 1.128;
  const cKmh = summary.scalarMeanSpeedKmh * 1.128;

  // Air density standard at sea level ~ 1.225 kg/m3
  const airDensity = 1.225;
  // Mean power density P/A = 0.5 * rho * c^3 * Gamma(1 + 3/k)
  const gammaFactor = k >= 2.0 ? 1.77 : 1.95;
  const powerDensityWm2 = Math.round(0.5 * airDensity * Math.pow(cMs, 3) * gammaFactor);

  // IEC 61400 / NREL Wind Resource Class
  let windClass = 'Class 1 (Marginal)';
  let windClassColor = 'text-slate-300';
  if (powerDensityWm2 > 400) {
    windClass = 'Class 5 (Outstanding / Utility Grade)';
    windClassColor = 'text-rose-400';
  } else if (powerDensityWm2 > 300) {
    windClass = 'Class 4 (Superb)';
    windClassColor = 'text-amber-400';
  } else if (powerDensityWm2 > 200) {
    windClass = 'Class 3 (Fair / Commercial)';
    windClassColor = 'text-emerald-400';
  } else if (powerDensityWm2 > 100) {
    windClass = 'Class 2 (Moderate)';
    windClassColor = 'text-cyan-400';
  }

  // Weibull curve over the 16 sectors normalized to total percentage
  const weibullSectorPcts = summary.sectors.map((s) => {
    // Sector-specific speed
    const v = s.meanSpeedKmh;
    // PDF: (k/c) * (v/c)^(k-1) * exp(-(v/c)^k)
    const factor = (k / cKmh) * Math.pow(Math.max(0.1, v / cKmh), k - 1) * Math.exp(-Math.pow(v / cKmh, k));
    return Math.max(0.2, Math.min(25, factor * s.totalPct * 1.45));
  });

  return {
    k: Number(k.toFixed(2)),
    cKmh: Number(cKmh.toFixed(1)),
    cMs: Number(cMs.toFixed(1)),
    powerDensityWm2,
    windClass,
    windClassColor,
    weibullSectorPcts,
  };
}

export const WindRoseChart: React.FC<WindRosePanelProps> = ({
  station,
  obs,
  hourly,
  daily,
  unit,
  timelineOffsetHours,
  variant = 'expanded',
  onExpand,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<WindRoseChartTab>('polar');
  const [windowMode, setWindowMode] = useState<WindRoseWindow>('24h');
  const [activeBrackets, setActiveBrackets] = useState<boolean[]>(() =>
    WIND_SPEED_BRACKETS.map(() => true)
  );
  const [hoveredSectorIdx, setHoveredSectorIdx] = useState<number | null>(null);
  const [lockedSectorIdx, setLockedSectorIdx] = useState<number | null>(null);

  const summary = useMemo(
    () => computeWindRoseSummary(station, obs, hourly, daily, windowMode, timelineOffsetHours),
    [station, obs, hourly, daily, windowMode, timelineOffsetHours]
  );

  const climatology = useMemo(() => computeClimatologicalMetrics(summary), [summary]);

  // Dynamic max percentage for scales
  const { visibleSectorTotals, dynamicMaxPct } = useMemo(() => {
    const totals = summary.sectors.map((s) =>
      s.bracketPcts.reduce((acc, pct, bIdx) => (activeBrackets[bIdx] ? acc + pct : acc), 0)
    );
    const peak = Math.max(4, ...totals);
    const step = peak > 20 ? 10 : 5;
    const roundedMax = Math.max(step, Math.ceil(peak / step) * step);
    return { visibleSectorTotals: totals, dynamicMaxPct: roundedMax };
  }, [summary.sectors, activeBrackets]);

  const inspectedIdx = lockedSectorIdx ?? hoveredSectorIdx;
  const inspectedSector: WindRoseSectorDatum =
    inspectedIdx !== null
      ? summary.sectors[inspectedIdx]
      : summary.sectors.find((s) => s.sector === summary.prevailingSector) || summary.sectors[0];

  const toggleBracket = (idx: number) => {
    setActiveBrackets((prev) => {
      const next = [...prev];
      const activeCount = prev.filter(Boolean).length;
      if (next[idx] && activeCount === 1) return prev;
      next[idx] = !next[idx];
      return next;
    });
  };

  const resetBrackets = () => {
    setActiveBrackets(WIND_SPEED_BRACKETS.map(() => true));
    setLockedSectorIdx(null);
  };

  const handleDownloadCsv = () => {
    const csv = buildWindRoseCsv(summary, station, unit);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      `wind-rose-${station.icao.toLowerCase()}-${windowMode}-${stamp}.csv`,
      csv,
      'text/csv'
    );
  };

  const isCompact = variant === 'compact';

  // Prepare Recharts Polar Wind Rose dataset
  const polarChartData = useMemo(() => {
    return summary.sectors.map((s) => {
      const b1 = activeBrackets[0] ? s.bracketPcts[0] : 0;
      const b2 = activeBrackets[1] ? s.bracketPcts[1] : 0;
      const b3 = activeBrackets[2] ? s.bracketPcts[2] : 0;
      const b4 = activeBrackets[3] ? s.bracketPcts[3] : 0;
      const b5 = activeBrackets[4] ? s.bracketPcts[4] : 0;

      // Cumulative layers for stacked polar radar chart
      const cumB1 = b1;
      const cumB2 = cumB1 + b2;
      const cumB3 = cumB2 + b3;
      const cumB4 = cumB3 + b4;
      const cumB5 = cumB4 + b5;

      return {
        sector: s.sector,
        angleDeg: s.angleDeg,
        totalPct: s.totalPct,
        b1,
        b2,
        b3,
        b4,
        b5,
        cumB1: Number(cumB1.toFixed(2)),
        cumB2: Number(cumB2.toFixed(2)),
        cumB3: Number(cumB3.toFixed(2)),
        cumB4: Number(cumB4.toFixed(2)),
        cumB5: Number(cumB5.toFixed(2)),
        meanSpeedKmh: s.meanSpeedKmh,
        peakGustKmh: s.peakGustKmh,
      };
    });
  }, [summary.sectors, activeBrackets]);

  // Prepare Recharts Directional Frequency Distribution stacked bar dataset
  const barChartData = useMemo(() => {
    return summary.sectors.map((s, idx) => ({
      sector: s.sector,
      label: `${s.sector}`,
      angleDeg: s.angleDeg,
      totalPct: s.totalPct,
      b1: activeBrackets[0] ? s.bracketPcts[0] : 0,
      b2: activeBrackets[1] ? s.bracketPcts[1] : 0,
      b3: activeBrackets[2] ? s.bracketPcts[2] : 0,
      b4: activeBrackets[3] ? s.bracketPcts[3] : 0,
      b5: activeBrackets[4] ? s.bracketPcts[4] : 0,
      weibullFitPct: Number(climatology.weibullSectorPcts[idx].toFixed(2)),
      meanSpeedKmh: s.meanSpeedKmh,
      peakGustKmh: s.peakGustKmh,
    }));
  }, [summary.sectors, activeBrackets, climatology.weibullSectorPcts]);

  const topSectors = useMemo(
    () => [...summary.sectors].sort((a, b) => b.totalPct - a.totalPct).slice(0, 5),
    [summary.sectors]
  );

  const windowOptions: { id: WindRoseWindow; label: string }[] = [
    { id: '24h', label: '24h' },
    { id: '7d', label: '7d' },
    { id: '30d', label: '30d' },
    {
      id: 'timeline',
      label: timelineOffsetHours === 0 ? 'Live' : `${timelineOffsetHours > 0 ? `+${timelineOffsetHours}` : timelineOffsetHours}h`,
    },
  ];

  const persistenceLabel =
    summary.persistenceRatio >= 0.72
      ? 'High Persistence'
      : summary.persistenceRatio >= 0.45
      ? 'Moderate Shift'
      : 'Variable Flow';

  return (
    <div
      className={
        isCompact
          ? 'bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2.5 text-slate-200 shadow-xl'
          : 'bg-[#080f20]/95 border border-cyan-500/50 rounded-2xl p-4 shadow-2xl backdrop-blur-xl text-slate-100 space-y-3.5 w-full'
      }
    >
      {/* ── HEADER ROW ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/90 pb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-cyan-400 font-bold">
            <Wind className="w-4 h-4 shrink-0" />
            <span className="truncate">Recharts Wind Rose & Vector Climatology</span>
          </div>
          {!isCompact && (
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate tabular-nums flex items-center gap-2">
              <span>{station.city} ({station.icao})</span>
              <span>•</span>
              <span className="text-cyan-300 font-medium">{summary.totalSamples} vector observations</span>
              <span>•</span>
              <span className="text-emerald-300 font-medium">Prevailing: {summary.prevailingSector} ({Math.round(summary.prevailingAngleDeg)}°)</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {/* Time Window Switcher */}
          <div className="flex items-center bg-[#050914] border border-slate-800 rounded-lg p-0.5 text-[9px] font-mono">
            {windowOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWindowMode(opt.id)}
                className={`px-1.5 py-0.5 rounded whitespace-nowrap shrink-0 transition-colors ${
                  windowMode === opt.id
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Tab Mode Buttons (Expanded only) */}
          {!isCompact && (
            <div className="flex items-center bg-[#050914] border border-slate-800 rounded-lg p-0.5 text-[10px] font-mono">
              <button
                type="button"
                onClick={() => setActiveTab('polar')}
                className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors ${
                  activeTab === 'polar'
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Recharts Polar Radar Wind Rose"
              >
                <RadarIcon className="w-3 h-3" />
                <span className="hidden md:inline">Polar Rose</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('distribution')}
                className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors ${
                  activeTab === 'distribution'
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Recharts 16-Sector Stacked Frequency Distribution & Weibull Curve"
              >
                <BarChart3 className="w-3 h-3" />
                <span className="hidden md:inline">Distribution</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dual')}
                className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors ${
                  activeTab === 'dual'
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Dual Workstation: Polar Rose + Frequency Distribution"
              >
                <Layers className="w-3 h-3" />
                <span className="hidden md:inline">Dual</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('climatology')}
                className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors ${
                  activeTab === 'climatology'
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Climatological Wind Vector Analytics & Weibull Parameters"
              >
                <Activity className="w-3 h-3" />
                <span className="hidden md:inline">Climatology</span>
              </button>
            </div>
          )}

          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="p-1 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/60 text-cyan-300 transition-colors"
              title="Open Expanded Wind Rose Workstation"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}

          {!isCompact && (
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="p-1.5 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/60 text-slate-300 hover:text-cyan-300 transition-colors"
              title="Export 16-Sector Matrix (CSV)"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title="Close Wind Rose"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* ── SPEED BRACKET FILTER STRIP ── */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#050914] border border-slate-800/80 rounded-xl px-2.5 py-1.5 text-[9px] font-mono">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-slate-400 uppercase tracking-wider text-[8.5px]">Filter Speed Brackets:</span>
          {WIND_SPEED_BRACKETS.map((b, bIdx) => {
            const enabled = activeBrackets[bIdx];
            const label = unit === 'metric' ? b.labelMetric : b.labelImperial;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => toggleBracket(bIdx)}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded border transition-colors ${
                  enabled
                    ? 'bg-[#091224] border-slate-700 text-slate-200 hover:border-cyan-500/60'
                    : 'bg-slate-950/60 border-slate-800/60 text-slate-600 line-through'
                }`}
                title={`Toggle ${label} speed bracket`}
              >
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: enabled ? b.color : '#334155' }}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-slate-400">
          <span>Calm: <strong className="text-white">{summary.calmPct}%</strong></span>
          {(activeBrackets.some((a) => !a) || lockedSectorIdx !== null) && (
            <button
              type="button"
              onClick={resetBrackets}
              className="p-0.5 rounded text-cyan-400 hover:text-cyan-200 flex items-center gap-0.5"
              title="Reset filters & unlock sector"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* ── MAIN CHART CANVAS SECTION ── */}
      {/* Mode 1: Recharts Polar Radar Wind Rose */}
      {(activeTab === 'polar' || isCompact) && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-center">
          {/* Polar RadarChart container */}
          <div className={isCompact ? 'col-span-1 flex flex-col items-center' : 'md:col-span-7 flex flex-col items-center'}>
            <div className="w-full h-64 sm:h-72 relative">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart
                  cx="50%"
                  cy="50%"
                  outerRadius={isCompact ? '70%' : '76%'}
                  data={polarChartData}
                >
                  <PolarGrid stroke="#1e293b" />
                  <PolarAngleAxis
                    dataKey="sector"
                    stroke="#94a3b8"
                    tick={{ fill: '#cbd5e1', fontSize: 10, fontFamily: 'monospace' }}
                  />
                  <PolarRadiusAxis
                    angle={90}
                    domain={[0, dynamicMaxPct]}
                    stroke="#475569"
                    tick={{ fill: '#64748b', fontSize: 9, fontFamily: 'monospace' }}
                  />
                  {/* Stacked Radars: render largest cumulative first so inner layers are visible */}
                  {activeBrackets[4] && (
                    <Radar
                      name="65+ km/h"
                      dataKey="cumB5"
                      stroke="#f43f5e"
                      fill="#f43f5e"
                      fillOpacity={0.75}
                    />
                  )}
                  {activeBrackets[3] && (
                    <Radar
                      name="45–65 km/h"
                      dataKey="cumB4"
                      stroke="#f97316"
                      fill="#f97316"
                      fillOpacity={0.75}
                    />
                  )}
                  {activeBrackets[2] && (
                    <Radar
                      name="28–45 km/h"
                      dataKey="cumB3"
                      stroke="#fbbf24"
                      fill="#fbbf24"
                      fillOpacity={0.75}
                    />
                  )}
                  {activeBrackets[1] && (
                    <Radar
                      name="15–28 km/h"
                      dataKey="cumB2"
                      stroke="#2dd4bf"
                      fill="#2dd4bf"
                      fillOpacity={0.75}
                    />
                  )}
                  {activeBrackets[0] && (
                    <Radar
                      name="4–15 km/h"
                      dataKey="cumB1"
                      stroke="#38bdf8"
                      fill="#38bdf8"
                      fillOpacity={0.85}
                    />
                  )}
                  <RechartsTooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const d = payload[0].payload;
                      return (
                        <div className="bg-[#050914]/95 border border-cyan-500/80 rounded-xl p-2.5 shadow-2xl text-[10px] font-mono tabular-nums text-slate-200">
                          <div className="font-bold text-cyan-300 flex items-center justify-between border-b border-slate-800 pb-1 mb-1">
                            <span>Sector {d.sector} ({d.angleDeg}°)</span>
                            <span className="text-white">{d.totalPct.toFixed(1)}% Freq</span>
                          </div>
                          <div className="space-y-0.5">
                            <div className="flex justify-between text-sky-300">
                              <span>4–15 km/h:</span>
                              <span>{d.b1.toFixed(1)}%</span>
                            </div>
                            <div className="flex justify-between text-teal-300">
                              <span>15–28 km/h:</span>
                              <span>{d.b2.toFixed(1)}%</span>
                            </div>
                            <div className="flex justify-between text-amber-300">
                              <span>28–45 km/h:</span>
                              <span>{d.b3.toFixed(1)}%</span>
                            </div>
                            <div className="flex justify-between text-orange-300">
                              <span>45–65 km/h:</span>
                              <span>{d.b4.toFixed(1)}%</span>
                            </div>
                            <div className="flex justify-between text-rose-300">
                              <span>65+ km/h:</span>
                              <span>{d.b5.toFixed(1)}%</span>
                            </div>
                            <div className="pt-1 border-t border-slate-800 flex justify-between text-slate-400">
                              <span>Mean Speed:</span>
                              <span className="text-white font-semibold">{formatSpeedValue(d.meanSpeedKmh, unit)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                </RadarChart>
              </ResponsiveContainer>
              <div className="absolute bottom-1 left-2 text-[9px] font-mono text-slate-500">
                Recharts Polar Radar System · 16 Compass Sectors
              </div>
            </div>
          </div>

          {/* Right Telemetry & Persistence Metrics */}
          <div className={isCompact ? 'col-span-1 space-y-2' : 'md:col-span-5 space-y-2'}>
            <div className="grid grid-cols-2 gap-1.5 font-mono tabular-nums text-[10px]">
              <div className="bg-[#050914] border border-slate-800 rounded-lg p-2">
                <span className="text-slate-400 uppercase tracking-wider text-[8.5px] block">Prevailing Axis</span>
                <strong className="text-sm text-cyan-300 block">{summary.prevailingSector} ({Math.round(summary.prevailingAngleDeg)}°)</strong>
                <span className="text-slate-400">{summary.prevailingPct}% frequency</span>
              </div>
              <div className="bg-[#050914] border border-slate-800 rounded-lg p-2">
                <span className="text-slate-400 uppercase tracking-wider text-[8.5px] block">Persistence</span>
                <strong className="text-sm text-emerald-400 block">{summary.persistenceRatio.toFixed(2)}</strong>
                <span className="text-slate-400">{persistenceLabel}</span>
              </div>
              <div className="bg-[#050914] border border-slate-800 rounded-lg p-2">
                <span className="text-slate-400 uppercase tracking-wider text-[8.5px] block">Vector Mean</span>
                <strong className="text-xs text-white block">{formatSpeedValue(summary.vectorMeanSpeedKmh, unit)}</strong>
                <span className="text-slate-400">Scalar: {formatSpeedValue(summary.scalarMeanSpeedKmh, unit)}</span>
              </div>
              <div className="bg-[#050914] border border-slate-800 rounded-lg p-2">
                <span className="text-slate-400 uppercase tracking-wider text-[8.5px] block">Weibull Scale (c)</span>
                <strong className="text-xs text-amber-300 block">{climatology.cKmh} km/h</strong>
                <span className="text-slate-400">Shape k = {climatology.k}</span>
              </div>
            </div>

            {/* Inspected Sector Deep Dive Card */}
            <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5 space-y-1.5 font-mono tabular-nums text-[10px]">
              <div className="flex items-center justify-between">
                <span className="text-cyan-300 font-bold flex items-center gap-1">
                  <Compass className="w-3.5 h-3.5" /> Sector {inspectedSector.sector} ({inspectedSector.angleDeg}°)
                </span>
                <span className="text-white font-bold">{inspectedSector.totalPct.toFixed(1)}% Total</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[9px] text-slate-400">
                <span>Mean: <strong className="text-slate-200">{formatSpeedValue(inspectedSector.meanSpeedKmh, unit)}</strong></span>
                <span>Peak Gust: <strong className="text-amber-300">{formatSpeedValue(inspectedSector.peakGustKmh, unit)}</strong></span>
              </div>
              <div className="space-y-1 pt-1 border-t border-slate-800/80">
                {WIND_SPEED_BRACKETS.map((b, bIdx) => {
                  const pct = inspectedSector.bracketPcts[bIdx];
                  const share = inspectedSector.totalPct > 0 ? (pct / inspectedSector.totalPct) * 100 : 0;
                  return (
                    <div key={b.id} className="flex items-center gap-1.5 text-[8.5px]">
                      <span className={`w-14 shrink-0 ${b.textColor}`}>{unit === 'metric' ? b.labelMetric : b.labelImperial}</span>
                      <div className="flex-1 h-1.5 bg-slate-900 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${Math.min(100, share)}%`, backgroundColor: b.color }}
                        />
                      </div>
                      <span className="w-8 text-right text-slate-300">{pct.toFixed(1)}%</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mode 2: Recharts Directional Frequency Distribution Diagram */}
      {activeTab === 'distribution' && (
        <div className="space-y-3">
          <div className="w-full h-72 sm:h-80">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={barChartData} margin={{ top: 12, right: 12, left: -10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="sector"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'monospace' }}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'monospace' }}
                  unit="%"
                />
                <RechartsTooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const d = payload[0].payload;
                    return (
                      <div className="bg-[#050914]/95 border border-cyan-500/80 rounded-xl p-2.5 shadow-2xl text-[10px] font-mono tabular-nums text-slate-200">
                        <div className="font-bold text-cyan-300 flex items-center justify-between border-b border-slate-800 pb-1 mb-1">
                          <span>{d.sector} ({d.angleDeg}°)</span>
                          <span className="text-white font-bold">{d.totalPct.toFixed(1)}% Total Freq</span>
                        </div>
                        <div className="space-y-0.5">
                          <div className="flex justify-between text-sky-300">
                            <span>4–15 km/h:</span>
                            <span>{d.b1.toFixed(1)}%</span>
                          </div>
                          <div className="flex justify-between text-teal-300">
                            <span>15–28 km/h:</span>
                            <span>{d.b2.toFixed(1)}%</span>
                          </div>
                          <div className="flex justify-between text-amber-300">
                            <span>28–45 km/h:</span>
                            <span>{d.b3.toFixed(1)}%</span>
                          </div>
                          <div className="flex justify-between text-orange-300">
                            <span>45–65 km/h:</span>
                            <span>{d.b4.toFixed(1)}%</span>
                          </div>
                          <div className="flex justify-between text-rose-300">
                            <span>65+ km/h:</span>
                            <span>{d.b5.toFixed(1)}%</span>
                          </div>
                          <div className="flex justify-between text-sky-300 pt-1 border-t border-slate-800">
                            <span>Weibull Climatology Model:</span>
                            <span>{d.weibullFitPct.toFixed(1)}%</span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '10px', fontFamily: 'monospace', paddingTop: '4px' }}
                />
                <ReferenceLine
                  x={summary.prevailingSector}
                  stroke="#22d3ee"
                  strokeDasharray="4 4"
                  label={{ value: 'PREVAILING', fill: '#22d3ee', fontSize: 9, position: 'top' }}
                />
                {/* Stacked Bars for Speed Brackets */}
                <Bar dataKey="b1" stackId="speed" fill="#38bdf8" name="4–15 km/h" />
                <Bar dataKey="b2" stackId="speed" fill="#2dd4bf" name="15–28 km/h" />
                <Bar dataKey="b3" stackId="speed" fill="#fbbf24" name="28–45 km/h" />
                <Bar dataKey="b4" stackId="speed" fill="#f97316" name="45–65 km/h" />
                <Bar dataKey="b5" stackId="speed" fill="#f43f5e" name="65+ km/h" />
                {/* Overlaid Climatological Weibull Fit Curve */}
                <Line
                  type="monotone"
                  dataKey="weibullFitPct"
                  stroke="#e2e8f0"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#38bdf8' }}
                  name="Weibull PDF Climatology"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 bg-[#050914] p-2 rounded-lg border border-slate-800">
            <span>Directional frequency distribution across 16 cardinal sectors with stacked wind speed classifications.</span>
            <span className="text-cyan-300 font-semibold">Weibull Scale c = {climatology.cKmh} km/h (k = {climatology.k})</span>
          </div>
        </div>
      )}

      {/* Mode 3: Dual Workstation View (Side by Side) */}
      {activeTab === 'dual' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Left: Polar RadarChart */}
          <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
            <div className="text-[10px] font-mono text-cyan-300 font-bold mb-1 flex items-center justify-between">
              <span>Recharts Polar Rose</span>
              <span className="text-slate-400">{summary.prevailingSector} ({Math.round(summary.prevailingAngleDeg)}°)</span>
            </div>
            <div className="w-full h-56">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart cx="50%" cy="50%" outerRadius="72%" data={polarChartData}>
                  <PolarGrid stroke="#1e293b" />
                  <PolarAngleAxis dataKey="sector" stroke="#94a3b8" tick={{ fill: '#cbd5e1', fontSize: 9 }} />
                  <PolarRadiusAxis angle={90} domain={[0, dynamicMaxPct]} stroke="#475569" tick={{ fill: '#64748b', fontSize: 8 }} />
                  {activeBrackets[4] && <Radar name="65+" dataKey="cumB5" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.7} />}
                  {activeBrackets[3] && <Radar name="45–65" dataKey="cumB4" stroke="#f97316" fill="#f97316" fillOpacity={0.7} />}
                  {activeBrackets[2] && <Radar name="28–45" dataKey="cumB3" stroke="#fbbf24" fill="#fbbf24" fillOpacity={0.7} />}
                  {activeBrackets[1] && <Radar name="15–28" dataKey="cumB2" stroke="#2dd4bf" fill="#2dd4bf" fillOpacity={0.7} />}
                  {activeBrackets[0] && <Radar name="4–15" dataKey="cumB1" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.8} />}
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Right: Stacked Frequency BarChart */}
          <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
            <div className="text-[10px] font-mono text-cyan-300 font-bold mb-1 flex items-center justify-between">
              <span>Directional Frequency & Weibull Fit</span>
              <span className="text-emerald-400">Persistence {summary.persistenceRatio.toFixed(2)}</span>
            </div>
            <div className="w-full h-56">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={barChartData} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="2 2" stroke="#1e293b" />
                  <XAxis dataKey="sector" stroke="#64748b" tick={{ fill: '#94a3b8', fontSize: 9 }} />
                  <YAxis stroke="#64748b" tick={{ fill: '#64748b', fontSize: 8 }} unit="%" />
                  <Bar dataKey="b1" stackId="s" fill="#38bdf8" />
                  <Bar dataKey="b2" stackId="s" fill="#2dd4bf" />
                  <Bar dataKey="b3" stackId="s" fill="#fbbf24" />
                  <Bar dataKey="b4" stackId="s" fill="#f97316" />
                  <Bar dataKey="b5" stackId="s" fill="#f43f5e" />
                  <Line type="monotone" dataKey="weibullFitPct" stroke="#e2e8f0" strokeWidth={1.5} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Mode 4: Climatological Wind Vector Analytics */}
      {activeTab === 'climatology' && (
        <div className="space-y-3 font-mono">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[10px] tabular-nums">
            <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
              <span className="text-slate-400 uppercase text-[9px] block">Weibull Scale (c)</span>
              <strong className="text-base text-cyan-300 block">{climatology.cKmh} km/h</strong>
              <span className="text-slate-400">{climatology.cMs} m/s characteristic speed</span>
            </div>
            <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
              <span className="text-slate-400 uppercase text-[9px] block">Weibull Shape (k)</span>
              <strong className="text-base text-sky-300 block">{climatology.k}</strong>
              <span className="text-slate-400">Rayleigh / Wind variance index</span>
            </div>
            <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
              <span className="text-slate-400 uppercase text-[9px] block">Wind Power Density</span>
              <strong className="text-base text-amber-300 block">{climatology.powerDensityWm2} W/m²</strong>
              <span className="text-slate-400">Standard air density @ 1.225 kg/m³</span>
            </div>
            <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
              <span className="text-slate-400 uppercase text-[9px] block">IEC 61400 Class</span>
              <strong className={`text-xs block mt-1 ${climatology.windClassColor}`}>{climatology.windClass}</strong>
              <span className="text-slate-400">Atmospheric boundary rating</span>
            </div>
          </div>

          {/* Top 5 Corridors Table */}
          <div className="bg-[#050914] border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="text-[11px] text-cyan-300 font-bold flex items-center justify-between">
              <span>Dominant Climatological Persistence Corridors</span>
              <span className="text-slate-400 text-[10px]">Ranked by Directional Frequency</span>
            </div>
            <div className="divide-y divide-slate-800/80 text-[10px] tabular-nums">
              {topSectors.map((sec, rank) => (
                <div key={sec.sector} className="py-1.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-5 text-slate-500 font-bold">#{rank + 1}</span>
                    <span className="font-bold text-white w-10">{sec.sector} ({sec.angleDeg}°)</span>
                    <span className="text-slate-400">Mean: {formatSpeedValue(sec.meanSpeedKmh, unit)}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-amber-300">Gust: {formatSpeedValue(sec.peakGustKmh, unit)}</span>
                    <span className="font-bold text-cyan-300">{sec.totalPct.toFixed(1)}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
