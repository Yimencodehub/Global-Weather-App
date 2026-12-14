import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';
import {
  Download,
  GitCompare,
  Layers,
  Thermometer,
  CloudRain,
  CalendarRange,
} from 'lucide-react';
import { CurrentObservation, UnitSystem, WeatherStation } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { triggerTextDownload } from '../utils/spatialExport';
import {
  BaselinePeriodId,
  buildClimatologyComparisonDataset,
  ClimatologyAnnualPoint,
  ClimatologyDecadeBin,
  ClimatologySeasonalPoint,
} from '../utils/climateAnalytics';

interface ClimatologyComparisonModuleProps {
  station: WeatherStation;
  observation: CurrentObservation;
  unit: UnitSystem;
}

type ClimatologyViewMode = 'decadal' | 'annual' | 'seasonal';

const BASELINE_PERIODS: ReadonlyArray<{ id: BaselinePeriodId; label: string }> = [
  { id: '1961-1990', label: '1961–1990 WMO' },
  { id: '1981-2010', label: '1981–2010' },
  { id: '1991-2020', label: '1991–2020 Modern' },
];

export const ClimatologyComparisonModule: React.FC<ClimatologyComparisonModuleProps> = ({
  station,
  observation,
  unit,
}) => {
  const [viewMode, setViewMode] = useState<ClimatologyViewMode>('decadal');
  const [baselinePeriod, setBaselinePeriod] = useState<BaselinePeriodId>('1961-1990');
  const [compareTargetId, setCompareTargetId] = useState<string>('WMO_GLOBAL');
  const [showBenchmark, setShowBenchmark] = useState<boolean>(true);
  const [precipAsPct, setPrecipAsPct] = useState<boolean>(true);

  const allStations = useMemo(() => MeteorologicalApiService.getStations(), []);
  const otherStations = useMemo(
    () => allStations.filter((s) => s.id !== station.id),
    [allStations, station.id]
  );

  const resolvedCompareId = compareTargetId === station.id ? 'WMO_GLOBAL' : compareTargetId;
  const compareStation = useMemo(
    () =>
      resolvedCompareId === 'WMO_GLOBAL'
        ? null
        : allStations.find((s) => s.id === resolvedCompareId) ?? null,
    [allStations, resolvedCompareId]
  );

  const compareObservation = useMemo(
    () =>
      compareStation
        ? MeteorologicalApiService.getCurrentObservation(compareStation.id)
        : null,
    [compareStation]
  );

  const dataset = useMemo(
    () =>
      buildClimatologyComparisonDataset({
        primaryStation: station,
        primaryObservation: observation,
        compareStation,
        compareObservation,
        baselinePeriod,
        unit,
      }),
    [station, observation, compareStation, compareObservation, baselinePeriod, unit]
  );

  const tempUnit = unit === 'metric' ? '°C' : '°F';
  const precipUnit = unit === 'metric' ? 'mm' : 'in';

  const handleExportCsv = () => {
    const lines: string[] = [];
    if (viewMode === 'decadal') {
      lines.push(
        `Decade,Span,Years,${dataset.primaryLabel} dT (${tempUnit}),${dataset.compareLabel} dT (${tempUnit}),Temp Spread (${tempUnit}),${dataset.primaryLabel} dP (%),${dataset.primaryLabel} dP (${precipUnit}),${dataset.compareLabel} dP (%),Regime`
      );
      dataset.decadalBins.forEach((b) => {
        lines.push(
          `${b.decadeLabel},${b.spanLabel},${b.yearCount},${b.primaryTempAnomalyDisplay},${b.compareTempAnomalyDisplay},${b.primaryTempMinDisplay} to ${b.primaryTempMaxDisplay},${b.primaryPrecipPct},${b.primaryPrecipAnomalyDisplay},${b.comparePrecipPct},"${b.regimeLabel}"`
        );
      });
    } else if (viewMode === 'annual') {
      lines.push(
        `Year,${dataset.primaryLabel} Mean (${tempUnit}),Baseline Normal (${tempUnit}),${dataset.primaryLabel} dT (${tempUnit}),OLS Trend (${tempUnit}),${dataset.compareLabel} dT (${tempUnit}),${dataset.primaryLabel} Precip (${precipUnit}),${dataset.primaryLabel} dP (%),${dataset.compareLabel} dP (%)`
      );
      dataset.annualSeries.forEach((a) => {
        lines.push(
          `${a.year},${a.primaryMeanTempDisplay},${a.baselineTempDisplay},${a.primaryTempAnomalyDisplay},${a.primaryTrendLineDisplay},${a.compareTempAnomalyDisplay},${a.primaryPrecipDisplay},${a.primaryPrecipPct},${a.comparePrecipPct}`
        );
      });
    } else {
      lines.push(
        `Month,Baseline Normal (${tempUnit}),2017-2026 Mean (${tempUnit}),${dataset.compareLabel} 2017-2026 (${tempUnit}),Thermal Shift (${tempUnit}),Baseline Precip (${precipUnit}),2017-2026 Precip (${precipUnit}),${dataset.compareLabel} Precip (${precipUnit}),Precip Shift (%)`
      );
      dataset.seasonalCycle.forEach((m) => {
        lines.push(
          `${m.monthLabel},${m.baselineTempDisplay},${m.recentTempDisplay},${m.compareRecentTempDisplay},${m.tempShiftDisplay},${m.baselinePrecipDisplay},${m.recentPrecipDisplay},${m.compareRecentPrecipDisplay},${m.precipShiftPct}`
        );
      });
    }
    triggerTextDownload(
      `${station.icao}_${viewMode}_climatology_${baselinePeriod}.csv`,
      lines.join('\n'),
      'text/csv'
    );
  };

  const formatSigned = (val: number, suffix: string, decimals = 2) =>
    `${val >= 0 ? '+' : ''}${val.toFixed(decimals)}${suffix}`;

  const getRegimeBadgeClass = (regime: ClimatologyDecadeBin['regimeLabel']) => {
    switch (regime) {
      case 'Accelerated Warming':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
      case 'Warming Shift':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
      case 'Cool Baseline':
        return 'bg-sky-500/15 text-sky-300 border-sky-500/35';
      default:
        return 'bg-slate-800/80 text-slate-300 border-slate-700';
    }
  };

  const renderTempTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: unknown }>;
  }) => {
    if (!active || !payload || !payload.length || !payload[0]?.payload) return null;
    const raw = payload[0].payload;

    if (viewMode === 'decadal') {
      const d = raw as ClimatologyDecadeBin;
      return (
        <div className="bg-[#060a14]/95 border border-slate-700/80 rounded-lg p-3 shadow-2xl text-xs font-mono space-y-1.5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
            <span className="font-bold text-white">{d.decadeLabel} ({d.spanLabel})</span>
            <span className="text-[10px] text-slate-400">{d.yearCount} yrs</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">{dataset.primaryLabel} ΔT:</span>
            <span className={`font-bold ${d.primaryTempAnomalyDisplay >= 0 ? 'text-rose-400' : 'text-sky-400'}`}>
              {formatSigned(d.primaryTempAnomalyDisplay, tempUnit)}
            </span>
          </div>
          {showBenchmark && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-400">{dataset.compareLabel} ΔT:</span>
              <span className="font-bold text-slate-200">
                {formatSigned(d.compareTempAnomalyDisplay, tempUnit)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-4 text-[11px] text-slate-400 pt-0.5">
            <span>Spread:</span>
            <span>
              {formatSigned(d.primaryTempMinDisplay, '')} to {formatSigned(d.primaryTempMaxDisplay, tempUnit)}
            </span>
          </div>
        </div>
      );
    }

    if (viewMode === 'annual') {
      const a = raw as ClimatologyAnnualPoint;
      return (
        <div className="bg-[#060a14]/95 border border-slate-700/80 rounded-lg p-3 shadow-2xl text-xs font-mono space-y-1.5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
            <span className="font-bold text-white">Year {a.year}</span>
            <span className="text-[10px] text-slate-400">Mean {a.primaryMeanTempDisplay.toFixed(1)}{tempUnit}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">{dataset.primaryLabel} ΔT:</span>
            <span className={`font-bold ${a.primaryTempAnomalyDisplay >= 0 ? 'text-rose-400' : 'text-sky-400'}`}>
              {formatSigned(a.primaryTempAnomalyDisplay, tempUnit)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">66-Yr OLS Trend:</span>
            <span className="font-bold text-amber-300">
              {formatSigned(a.primaryTrendLineDisplay, tempUnit)}
            </span>
          </div>
          {showBenchmark && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-400">{dataset.compareLabel} ΔT:</span>
              <span className="font-bold text-sky-300">
                {formatSigned(a.compareTempAnomalyDisplay, tempUnit)}
              </span>
            </div>
          )}
        </div>
      );
    }

    const s = raw as ClimatologySeasonalPoint;
    return (
      <div className="bg-[#060a14]/95 border border-slate-700/80 rounded-lg p-3 shadow-2xl text-xs font-mono space-y-1.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
          <span className="font-bold text-white">{s.monthLabel} Climatology</span>
          <span className={`font-bold ${s.tempShiftDisplay >= 0 ? 'text-rose-400' : 'text-sky-400'}`}>
            Shift {formatSigned(s.tempShiftDisplay, tempUnit)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">{baselinePeriod} Normal:</span>
          <span className="font-bold text-slate-300">{s.baselineTempDisplay.toFixed(1)}{tempUnit}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">2017–2026 Mean:</span>
          <span className="font-bold text-rose-400">{s.recentTempDisplay.toFixed(1)}{tempUnit}</span>
        </div>
        {showBenchmark && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">{dataset.compareLabel}:</span>
            <span className="font-bold text-sky-300">{s.compareRecentTempDisplay.toFixed(1)}{tempUnit}</span>
          </div>
        )}
      </div>
    );
  };

  const renderPrecipTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: unknown }>;
  }) => {
    if (!active || !payload || !payload.length || !payload[0]?.payload) return null;
    const raw = payload[0].payload;

    if (viewMode === 'decadal') {
      const d = raw as ClimatologyDecadeBin;
      return (
        <div className="bg-[#060a14]/95 border border-slate-700/80 rounded-lg p-3 shadow-2xl text-xs font-mono space-y-1.5 backdrop-blur-md">
          <div className="font-bold text-white border-b border-slate-800 pb-1">
            {d.decadeLabel} ({d.spanLabel})
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">{dataset.primaryLabel} ΔP:</span>
            <span className={`font-bold ${d.primaryPrecipPct >= 0 ? 'text-cyan-400' : 'text-amber-400'}`}>
              {formatSigned(d.primaryPrecipPct, '%', 1)} ({formatSigned(d.primaryPrecipAnomalyDisplay, ` ${precipUnit}`, 1)})
            </span>
          </div>
          {showBenchmark && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-400">{dataset.compareLabel} ΔP:</span>
              <span className="font-bold text-slate-200">
                {formatSigned(d.comparePrecipPct, '%', 1)} ({formatSigned(d.comparePrecipAnomalyDisplay, ` ${precipUnit}`, 1)})
              </span>
            </div>
          )}
        </div>
      );
    }

    if (viewMode === 'annual') {
      const a = raw as ClimatologyAnnualPoint;
      return (
        <div className="bg-[#060a14]/95 border border-slate-700/80 rounded-lg p-3 shadow-2xl text-xs font-mono space-y-1.5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
            <span className="font-bold text-white">Year {a.year}</span>
            <span className="text-[10px] text-slate-400">{a.primaryPrecipDisplay} {precipUnit}/yr</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">{dataset.primaryLabel} ΔP:</span>
            <span className={`font-bold ${a.primaryPrecipPct >= 0 ? 'text-cyan-400' : 'text-amber-400'}`}>
              {formatSigned(a.primaryPrecipPct, '%', 1)} ({formatSigned(a.primaryPrecipAnomalyDisplay, ` ${precipUnit}`, 1)})
            </span>
          </div>
          {showBenchmark && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-400">{dataset.compareLabel} ΔP:</span>
              <span className="font-bold text-slate-200">
                {formatSigned(a.comparePrecipPct, '%', 1)} ({formatSigned(a.comparePrecipAnomalyDisplay, ` ${precipUnit}`, 1)})
              </span>
            </div>
          )}
        </div>
      );
    }

    const s = raw as ClimatologySeasonalPoint;
    return (
      <div className="bg-[#060a14]/95 border border-slate-700/80 rounded-lg p-3 shadow-2xl text-xs font-mono space-y-1.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
          <span className="font-bold text-white">{s.monthLabel} Precipitation</span>
          <span className={`font-bold ${s.precipShiftPct >= 0 ? 'text-cyan-400' : 'text-amber-400'}`}>
            {formatSigned(s.precipShiftPct, '%', 1)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">{baselinePeriod} Normal:</span>
          <span className="font-bold text-slate-300">{s.baselinePrecipDisplay} {precipUnit}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">2017–2026 Mean:</span>
          <span className="font-bold text-cyan-400">{s.recentPrecipDisplay} {precipUnit}</span>
        </div>
        {showBenchmark && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">{dataset.compareLabel}:</span>
            <span className="font-bold text-amber-300">{s.compareRecentPrecipDisplay} {precipUnit}</span>
          </div>
        )}
      </div>
    );
  };

  const precipDataKey = precipAsPct ? 'primaryPrecipPct' : 'primaryPrecipAnomalyDisplay';
  const comparePrecipDataKey = precipAsPct ? 'comparePrecipPct' : 'comparePrecipAnomalyDisplay';

  return (
    <section
      aria-label="Historical Climate Climatology Comparison"
      className="bg-[#0b1324] border border-slate-800/80 rounded-xl p-5 space-y-5 shadow-lg"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <GitCompare className="w-4 h-4 text-cyan-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-white uppercase tracking-wider font-mono">
              Historical Climate Climatology Comparison (1961–2026)
            </h3>
          </div>
          <p className="text-[11px] font-mono text-slate-400 tabular-nums">
            {dataset.primaryLabel} vs {showBenchmark ? dataset.compareLabel : 'Self-Baseline Only'} · WMO Reference Normal {baselinePeriod} · Mean {dataset.summary.baselineTempDisplay.toFixed(1)}{tempUnit} / {dataset.summary.baselinePrecipDisplay} {precipUnit} yr⁻¹
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-lg text-xs font-mono font-semibold text-cyan-300 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          Export Climatology CSV
        </button>
      </div>

      {/* Interactive Controls Strip */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 bg-[#060a14] border border-slate-800/80 rounded-xl p-3.5">
        {/* Resolution / View Mode Tabs */}
        <div className="xl:col-span-4 flex flex-col gap-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Layers className="w-3 h-3 text-cyan-400" />
            Climatology View
          </span>
          <div className="grid grid-cols-3 gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-800">
            {[
              { id: 'decadal' as const, label: 'Decadal' },
              { id: 'annual' as const, label: '66-Yr Annual' },
              { id: 'seasonal' as const, label: 'Seasonal' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`px-2 py-1.5 rounded text-[11px] font-mono font-semibold transition-colors whitespace-nowrap ${
                  viewMode === tab.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* WMO 30-Year Baseline Selector */}
        <div className="xl:col-span-4 flex flex-col gap-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <CalendarRange className="w-3 h-3 text-amber-400" />
            WMO Reference Normal
          </span>
          <div className="grid grid-cols-3 gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-800">
            {BASELINE_PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setBaselinePeriod(p.id)}
                className={`px-2 py-1.5 rounded text-[11px] font-mono font-semibold transition-colors whitespace-nowrap ${
                  baselinePeriod === p.id
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Benchmark Selector + Toggles */}
        <div className="xl:col-span-4 flex flex-col gap-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Comparative Benchmark &amp; Units
          </span>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <select
              aria-label="Comparative climatology benchmark"
              value={resolvedCompareId}
              onChange={(e) => setCompareTargetId(e.target.value)}
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="WMO_GLOBAL">WMO Global Land Mean</option>
              {otherStations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.icao} · {s.city}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowBenchmark((prev) => !prev)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                showBenchmark
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
            >
              Overlay: {showBenchmark ? 'ON' : 'OFF'}
            </button>

            {viewMode !== 'seasonal' && (
              <button
                type="button"
                onClick={() => setPrecipAsPct((prev) => !prev)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold bg-slate-900 border border-slate-700 text-cyan-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                ΔP: {precipAsPct ? '%' : precipUnit}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-3.5 space-y-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Warmest Decade ({baselinePeriod})
          </span>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-bold font-mono text-rose-400">
              {dataset.summary.warmestDecadeLabel}
            </span>
            <span className="text-sm font-mono font-bold text-white">
              {formatSigned(dataset.summary.warmestDecadeAnomalyDisplay, tempUnit)}
            </span>
          </div>
          <p className="text-[10px] font-mono text-slate-400">Peak decadal thermal anomaly</p>
        </div>

        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-3.5 space-y-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            66-Yr &amp; Post-1990 Slope
          </span>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-bold font-mono text-amber-300">
              {formatSigned(dataset.summary.overallSlopePerDecadeDisplay, `${tempUnit}/dec`)}
            </span>
            <span className="text-xs font-mono font-semibold text-rose-300">
              Post-90: {formatSigned(dataset.summary.post1990SlopePerDecadeDisplay, tempUnit)}
            </span>
          </div>
          <p className="text-[10px] font-mono text-slate-400">OLS decadal warming acceleration</p>
        </div>

        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-3.5 space-y-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Wettest / Driest Decade
          </span>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-sm font-bold font-mono text-cyan-300">
              {dataset.summary.wettestDecadeLabel} ({formatSigned(dataset.summary.wettestDecadePrecipPct, '%', 1)})
            </span>
            <span className="text-sm font-bold font-mono text-amber-300">
              {dataset.summary.driestDecadeLabel} ({formatSigned(dataset.summary.driestDecadePrecipPct, '%', 1)})
            </span>
          </div>
          <p className="text-[10px] font-mono text-slate-400">Hydrological amplitude vs normal</p>
        </div>

        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-3.5 space-y-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            2020s Divergence vs Benchmark
          </span>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span
              className={`text-lg font-bold font-mono ${
                dataset.summary.stationTempDivergenceDisplay >= 0 ? 'text-rose-300' : 'text-sky-300'
              }`}
            >
              {formatSigned(dataset.summary.stationTempDivergenceDisplay, tempUnit)}
            </span>
            <span className="text-[11px] font-mono text-slate-300 truncate max-w-[130px]">
              vs {dataset.compareLabel}
            </span>
          </div>
          <p className="text-[10px] font-mono text-slate-400">Current decade differential</p>
        </div>
      </div>

      {/* Dual Synchronized Climatology Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        {/* Chart A: Temperature Climatology & Anomaly */}
        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Thermometer className="w-4 h-4 text-rose-400 shrink-0" />
              <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-white">
                {viewMode === 'decadal'
                  ? `Decadal Temperature Anomaly (${tempUnit})`
                  : viewMode === 'annual'
                  ? `1961–2026 Annual ΔT Trajectory (${tempUnit})`
                  : `Seasonal Thermal Shift: ${baselinePeriod} vs 2017–2026 (${tempUnit})`}
              </h4>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                {station.icao}
              </span>
              {viewMode === 'annual' && (
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-amber-300 inline-block" />
                  OLS Trend
                </span>
              )}
              {showBenchmark && (
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-sky-300 inline-block" />
                  {compareStation ? compareStation.icao : 'WMO Global'}
                </span>
              )}
            </div>
          </div>

          <div className="w-full h-[270px] sm:h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              {viewMode === 'decadal' ? (
                <ComposedChart data={dataset.decadalBins} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="decadeLabel"
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
                  />
                  <Tooltip content={renderTempTooltip} />
                  <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                  <Bar dataKey="primaryTempAnomalyDisplay" radius={[4, 4, 0, 0]} maxBarSize={38}>
                    {dataset.decadalBins.map((bin) => {
                      const highCutoff = unit === 'imperial' ? 1.8 : 1.0;
                      const fill =
                        bin.primaryTempAnomalyDisplay < 0
                          ? '#38bdf8'
                          : bin.primaryTempAnomalyDisplay < highCutoff
                          ? '#f59e0b'
                          : '#f43f5e';
                      return <Cell key={bin.decadeId} fill={fill} fillOpacity={0.85} />;
                    })}
                  </Bar>
                  {showBenchmark && (
                    <Line
                      type="monotone"
                      dataKey="compareTempAnomalyDisplay"
                      stroke="#e2e8f0"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 3.5, fill: '#060a14', stroke: '#e2e8f0', strokeWidth: 2 }}
                    />
                  )}
                </ComposedChart>
              ) : viewMode === 'annual' ? (
                <ComposedChart data={dataset.annualSeries} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
                  <defs>
                    <linearGradient id="climatologyTempFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="yearLabel"
                    stroke="#64748b"
                    interval={9}
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
                  />
                  <Tooltip content={renderTempTooltip} />
                  <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                  <ReferenceLine
                    x="1991"
                    stroke="#334155"
                    strokeDasharray="3 3"
                    label={{ value: '1991 Normal Era', fill: '#64748b', fontSize: 10, position: 'insideTopRight' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="primaryTempAnomalyDisplay"
                    stroke="#f43f5e"
                    strokeWidth={2}
                    fill="url(#climatologyTempFill)"
                    dot={false}
                    activeDot={{ r: 4, fill: '#fb7185', stroke: '#ffffff', strokeWidth: 1.5 }}
                  />
                  <Line
                    type="linear"
                    dataKey="primaryTrendLineDisplay"
                    stroke="#fcd34d"
                    strokeWidth={1.8}
                    strokeDasharray="6 4"
                    dot={false}
                    activeDot={false}
                  />
                  {showBenchmark && (
                    <Line
                      type="monotone"
                      dataKey="compareTempAnomalyDisplay"
                      stroke="#38bdf8"
                      strokeWidth={1.7}
                      dot={false}
                      activeDot={{ r: 3.5, fill: '#38bdf8' }}
                    />
                  )}
                </ComposedChart>
              ) : (
                <ComposedChart data={dataset.seasonalCycle} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="monthLabel"
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v: number) => `${v.toFixed(0)}${tempUnit}`}
                  />
                  <Tooltip content={renderTempTooltip} />
                  <Line
                    type="monotone"
                    dataKey="baselineTempDisplay"
                    stroke="#94a3b8"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="recentTempDisplay"
                    stroke="#f43f5e"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: '#f43f5e' }}
                  />
                  {showBenchmark && (
                    <Line
                      type="monotone"
                      dataKey="compareRecentTempDisplay"
                      stroke="#38bdf8"
                      strokeWidth={2}
                      dot={false}
                    />
                  )}
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart B: Precipitation Climatology & Anomaly */}
        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CloudRain className="w-4 h-4 text-cyan-400 shrink-0" />
              <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-white">
                {viewMode === 'decadal'
                  ? `Decadal Precipitation Departure (${precipAsPct ? '%' : precipUnit})`
                  : viewMode === 'annual'
                  ? `1961–2026 Hydrological Anomaly (${precipAsPct ? '%' : precipUnit})`
                  : `Seasonal Moisture Shift: ${baselinePeriod} vs 2017–2026 (${precipUnit})`}
              </h4>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500 inline-block" />
                {viewMode === 'seasonal' ? '2017–2026' : 'Wet Anomaly'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" />
                {viewMode === 'seasonal' ? baselinePeriod : 'Dry Deficit'}
              </span>
              {showBenchmark && (
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-slate-200 inline-block" />
                  {compareStation ? compareStation.icao : 'WMO Global'}
                </span>
              )}
            </div>
          </div>

          <div className="w-full h-[270px] sm:h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              {viewMode === 'decadal' ? (
                <ComposedChart data={dataset.decadalBins} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="decadeLabel"
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v}${precipAsPct ? '%' : ''}`}
                  />
                  <Tooltip content={renderPrecipTooltip} />
                  <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                  <Bar dataKey={precipDataKey} radius={[4, 4, 0, 0]} maxBarSize={38}>
                    {dataset.decadalBins.map((bin) => {
                      const val = precipAsPct ? bin.primaryPrecipPct : bin.primaryPrecipAnomalyDisplay;
                      return (
                        <Cell
                          key={bin.decadeId}
                          fill={val >= 0 ? '#06b6d4' : '#f59e0b'}
                          fillOpacity={0.85}
                        />
                      );
                    })}
                  </Bar>
                  {showBenchmark && (
                    <Line
                      type="monotone"
                      dataKey={comparePrecipDataKey}
                      stroke="#e2e8f0"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 3.5, fill: '#060a14', stroke: '#e2e8f0', strokeWidth: 2 }}
                    />
                  )}
                </ComposedChart>
              ) : viewMode === 'annual' ? (
                <ComposedChart data={dataset.annualSeries} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="yearLabel"
                    stroke="#64748b"
                    interval={9}
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v}${precipAsPct ? '%' : ''}`}
                  />
                  <Tooltip content={renderPrecipTooltip} />
                  <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                  <Bar dataKey={precipDataKey} radius={[2, 2, 0, 0]} maxBarSize={10}>
                    {dataset.annualSeries.map((pt) => {
                      const val = precipAsPct ? pt.primaryPrecipPct : pt.primaryPrecipAnomalyDisplay;
                      return (
                        <Cell
                          key={pt.year}
                          fill={val >= 0 ? '#06b6d4' : '#f59e0b'}
                          fillOpacity={0.8}
                        />
                      );
                    })}
                  </Bar>
                  {showBenchmark && (
                    <Line
                      type="monotone"
                      dataKey={comparePrecipDataKey}
                      stroke="#e2e8f0"
                      strokeWidth={1.6}
                      dot={false}
                    />
                  )}
                </ComposedChart>
              ) : (
                <ComposedChart data={dataset.seasonalCycle} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="monthLabel"
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  />
                  <Tooltip content={renderPrecipTooltip} />
                  <Bar dataKey="baselinePrecipDisplay" fill="#475569" radius={[3, 3, 0, 0]} maxBarSize={16} />
                  <Bar dataKey="recentPrecipDisplay" fill="#06b6d4" radius={[3, 3, 0, 0]} maxBarSize={16} />
                  {showBenchmark && (
                    <Line
                      type="monotone"
                      dataKey="compareRecentPrecipDisplay"
                      stroke="#fbbf24"
                      strokeWidth={2}
                      dot={false}
                    />
                  )}
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Decadal Comparison Breakdown Table */}
      <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-white">
            Decadal Climatological Regime Breakdown ({station.icao} vs {dataset.compareLabel})
          </h4>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            Baseline Period: {baselinePeriod}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono border-collapse tabular-nums">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 px-3">DECADE</th>
                <th className="py-2 px-3">SPAN</th>
                <th className="py-2 px-3">{station.icao} ΔT ({tempUnit})</th>
                <th className="py-2 px-3">{compareStation ? compareStation.icao : 'WMO'} ΔT</th>
                <th className="py-2 px-3">THERMAL SPREAD</th>
                <th className="py-2 px-3">{station.icao} ΔP</th>
                <th className="py-2 px-3">{compareStation ? compareStation.icao : 'WMO'} ΔP</th>
                <th className="py-2 px-3">REGIME</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {dataset.decadalBins.map((bin) => (
                <tr key={bin.decadeId} className="hover:bg-slate-900/60 transition-colors">
                  <td className="py-2 px-3 font-bold text-white">{bin.decadeLabel}</td>
                  <td className="py-2 px-3 text-slate-400">{bin.spanLabel}</td>
                  <td
                    className={`py-2 px-3 font-semibold ${
                      bin.primaryTempAnomalyDisplay >= 0 ? 'text-rose-400' : 'text-sky-400'
                    }`}
                  >
                    {formatSigned(bin.primaryTempAnomalyDisplay, tempUnit)}
                  </td>
                  <td className="py-2 px-3 text-slate-300">
                    {formatSigned(bin.compareTempAnomalyDisplay, tempUnit)}
                  </td>
                  <td className="py-2 px-3 text-slate-400">
                    {formatSigned(bin.primaryTempMinDisplay, '')} to {formatSigned(bin.primaryTempMaxDisplay, tempUnit)}
                  </td>
                  <td
                    className={`py-2 px-3 font-semibold ${
                      bin.primaryPrecipPct >= 0 ? 'text-cyan-300' : 'text-amber-300'
                    }`}
                  >
                    {formatSigned(bin.primaryPrecipPct, '%', 1)} ({formatSigned(bin.primaryPrecipAnomalyDisplay, ` ${precipUnit}`, 1)})
                  </td>
                  <td className="py-2 px-3 text-slate-300">
                    {formatSigned(bin.comparePrecipPct, '%', 1)}
                  </td>
                  <td className="py-2 px-3">
                    <span
                      className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${getRegimeBadgeClass(
                        bin.regimeLabel
                      )}`}
                    >
                      {bin.regimeLabel}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
