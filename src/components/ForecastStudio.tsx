import React, { useState, useMemo } from 'react';
import {
  BarChart2,
  Calendar,
  Activity,
  GitBranch,
  Layers,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { WeatherStation, UnitSystem } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { formatTemp, formatWind, formatPressure } from '../utils/metCalculations';
import { SkewTDiagram } from './SkewTDiagram';
import { MultiStationSkewTComparison } from './MultiStationSkewTComparison';
import {
  buildEnsembleAnalysis,
  buildDualEnsembleComparison,
  ENSEMBLE_MODELS,
  EnsembleModelId,
  EnsembleVariable,
  EnsembleTimestep,
  DualEnsembleComparison,
  DualEnsembleTimestep,
} from '../utils/ensembleModel';

interface ForecastStudioProps {
  station: WeatherStation;
  unit: UnitSystem;
  onSwitchView?: (view: any) => void;
}

const SPAGHETTI_KEYS = [
  'm0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7',
  'm8', 'm9', 'm10', 'm11', 'm12', 'm13', 'm14', 'm15',
] as const;

const DUAL_ECMWF_KEYS = [
  'ecmwf_m0', 'ecmwf_m1', 'ecmwf_m2', 'ecmwf_m3',
  'ecmwf_m4', 'ecmwf_m5', 'ecmwf_m6', 'ecmwf_m7',
] as const;

const DUAL_GFS_KEYS = [
  'gfs_m0', 'gfs_m1', 'gfs_m2', 'gfs_m3',
  'gfs_m4', 'gfs_m5', 'gfs_m6', 'gfs_m7',
] as const;

const SPAGHETTI_COLORS = [
  'rgba(56, 189, 248, 0.34)',
  'rgba(34, 211, 238, 0.30)',
  'rgba(96, 165, 250, 0.30)',
  'rgba(148, 163, 184, 0.32)',
];

type PlumeVariableView = 'temp-precip' | EnsembleVariable;

export const ForecastStudio: React.FC<ForecastStudioProps> = ({ station, unit, onSwitchView }) => {
  const [selectedTab, setSelectedTab] = useState<'skewt' | 'compare' | 'ensemble' | 'forecast'>('skewt');
  const [plumeMode, setPlumeMode] = useState<'dual-gfs-ecmwf' | 'single'>('dual-gfs-ecmwf');
  const [ensembleModel, setEnsembleModel] = useState<EnsembleModelId>('ecmwf-eps');
  const [plumeVariableView, setPlumeVariableView] = useState<PlumeVariableView>('temp-precip');
  const [showSpaghetti, setShowSpaghetti] = useState<boolean>(true);
  const [showOuterEnvelope, setShowOuterEnvelope] = useState<boolean>(true);
  const [showInnerIqr, setShowInnerIqr] = useState<boolean>(true);
  const [showControlRun, setShowControlRun] = useState<boolean>(true);
  const [showEcmwfInDual, setShowEcmwfInDual] = useState<boolean>(true);
  const [showGfsInDual, setShowGfsInDual] = useState<boolean>(true);

  const ensembleVariable: EnsembleVariable = plumeVariableView === 'temp-precip' ? 'temp' : plumeVariableView;

  const observation = MeteorologicalApiService.getCurrentObservation(station.id);
  const hourly = MeteorologicalApiService.getHourlyForecast(station.id);
  const daily = MeteorologicalApiService.getDailyForecast(station.id);
  const sounding = useMemo(
    () => MeteorologicalApiService.getSounding(station.id),
    [station.id, observation.timestamp]
  );

  const ensemble = useMemo(
    () => buildEnsembleAnalysis(station, observation, daily, ensembleModel, ensembleVariable, unit),
    [station, observation, daily, ensembleModel, ensembleVariable, unit]
  );

  const ensemblePrecip = useMemo(
    () => buildEnsembleAnalysis(station, observation, daily, ensembleModel, 'precip', unit),
    [station, observation, daily, ensembleModel, unit]
  );

  const dualTemp = useMemo(
    () => buildDualEnsembleComparison(station, observation, daily, 'temp', unit),
    [station, observation, daily, unit]
  );

  const dualPrecip = useMemo(
    () => buildDualEnsembleComparison(station, observation, daily, 'precip', unit),
    [station, observation, daily, unit]
  );

  const dualWind = useMemo(
    () => buildDualEnsembleComparison(station, observation, daily, 'wind', unit),
    [station, observation, daily, unit]
  );

  const renderDualComparisonCard = (comp: DualEnsembleComparison) => (
    <div key={comp.variable} className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 bg-[#050914] border border-slate-800/80 p-4 rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div>
            <span className="text-slate-100 font-bold">
              {comp.variableTitle} · GFS vs ECMWF Spaghetti Plume ({comp.unitLabel})
            </span>
            <span className="text-[11px] text-slate-400 block mt-0.5">
              ECMWF EPS (51 members, cyan) overlaid with GFS / NCEP GEFS (31 members, amber) across 10-day horizon
            </span>
          </div>
          <span className="text-cyan-300 font-bold tabular-nums">
            ΔMean: {comp.meanInterModelDelta} {comp.unitLabel} · Consensus {comp.consensusAgreementPct}%
          </span>
        </div>

        <div className="h-[310px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={comp.series}
              margin={{ top: 10, right: 14, left: 0, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="stepLabel"
                stroke="#94a3b8"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                interval={1}
              />
              <YAxis
                stroke="#94a3b8"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                width={50}
                unit={` ${comp.unitLabel}`}
                domain={comp.variable === 'precip' ? [0, 'auto'] : ['auto', 'auto']}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || !payload.length) return null;
                  const row = payload[0].payload as DualEnsembleTimestep;
                  return (
                    <div className="bg-[#080f1e]/95 border border-slate-700 rounded-lg p-3 shadow-2xl text-[11px] font-mono tabular-nums space-y-2 min-w-[240px]">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                        <span className="font-bold text-white">{label} · {comp.variableTitle}</span>
                        <span className="text-purple-300 font-semibold">
                          Δ {row.deltaMean >= 0 ? `+${row.deltaMean}` : row.deltaMean} {comp.unitLabel}
                        </span>
                      </div>

                      <div className="space-y-0.5">
                        <div className="text-cyan-300 font-bold">ECMWF EPS (51m)</div>
                        <div className="flex justify-between text-slate-300">
                          <span>Median / Control:</span>
                          <span className="font-bold text-cyan-200">{row.ecmwfP50} / {row.ecmwfControl} {comp.unitLabel}</span>
                        </div>
                        <div className="flex justify-between text-slate-400">
                          <span>P10–P90 (σ ±{row.ecmwfSpreadStd}):</span>
                          <span>{row.ecmwfP10} – {row.ecmwfP90} {comp.unitLabel}</span>
                        </div>
                        <div className="flex justify-between text-cyan-400">
                          <span>Exceedance:</span>
                          <span className="font-semibold">{row.ecmwfExceedPct}%</span>
                        </div>
                      </div>

                      <div className="space-y-0.5 border-t border-slate-800 pt-1.5">
                        <div className="text-amber-300 font-bold">GFS / NCEP GEFS (31m)</div>
                        <div className="flex justify-between text-slate-300">
                          <span>Median / Control:</span>
                          <span className="font-bold text-amber-200">{row.gfsP50} / {row.gfsControl} {comp.unitLabel}</span>
                        </div>
                        <div className="flex justify-between text-slate-400">
                          <span>P10–P90 (σ ±{row.gfsSpreadStd}):</span>
                          <span>{row.gfsP10} – {row.gfsP90} {comp.unitLabel}</span>
                        </div>
                        <div className="flex justify-between text-amber-400">
                          <span>Exceedance:</span>
                          <span className="font-semibold">{row.gfsExceedPct}%</span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />

              {showOuterEnvelope && showEcmwfInDual && (
                <Area
                  type="monotone"
                  dataKey="ecmwfBand"
                  stroke="none"
                  fill="#22d3ee"
                  fillOpacity={0.13}
                  isAnimationActive={false}
                />
              )}

              {showOuterEnvelope && showGfsInDual && (
                <Area
                  type="monotone"
                  dataKey="gfsBand"
                  stroke="none"
                  fill="#f59e0b"
                  fillOpacity={0.12}
                  isAnimationActive={false}
                />
              )}

              {showSpaghetti &&
                showEcmwfInDual &&
                DUAL_ECMWF_KEYS.map((key) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke="rgba(34, 211, 238, 0.34)"
                    strokeWidth={1}
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                ))}

              {showSpaghetti &&
                showGfsInDual &&
                DUAL_GFS_KEYS.map((key) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke="rgba(245, 158, 11, 0.34)"
                    strokeWidth={1}
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                ))}

              {showControlRun && showEcmwfInDual && (
                <Line
                  type="monotone"
                  dataKey="ecmwfControl"
                  stroke="#38bdf8"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {showControlRun && showGfsInDual && (
                <Line
                  type="monotone"
                  dataKey="gfsControl"
                  stroke="#fb923c"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {showEcmwfInDual && (
                <Line
                  type="monotone"
                  dataKey="ecmwfP50"
                  stroke="#22d3ee"
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 4, fill: '#22d3ee', stroke: '#050914', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}

              {showGfsInDual && (
                <Line
                  type="monotone"
                  dataKey="gfsP50"
                  stroke="#fbbf24"
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 4, fill: '#fbbf24', stroke: '#050914', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Paired Horizon Exceedance Probability Comparison */}
        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
            <span className="uppercase tracking-wider">
              Threshold Exceedance Comparison · {comp.exceedanceThresholdLabel}
            </span>
            <span className="flex items-center gap-3">
              <span className="text-cyan-300 font-bold">ECMWF Peak {comp.ecmwf.peakExceedancePct}%</span>
              <span className="text-amber-300 font-bold">GFS Peak {comp.gfs.peakExceedancePct}%</span>
            </span>
          </div>
          <div className="overflow-x-auto scrollbar-none pb-1">
            <div className="grid grid-cols-11 gap-1.5 items-end h-9 min-w-[360px]">
              {comp.series
                .filter((_, idx) => idx % 2 === 0)
                .map((pt) => (
                  <div key={pt.stepLabel} className="flex flex-col items-center gap-0.5 h-full justify-end">
                    <div className="w-full flex items-end gap-0.5 h-6">
                      <div
                        className="flex-1 bg-cyan-400/85 rounded-t-xs"
                        style={{ height: `${Math.max(10, pt.ecmwfExceedPct)}%` }}
                        title={`${pt.stepLabel} ECMWF: ${pt.ecmwfExceedPct}%`}
                      />
                      <div
                        className="flex-1 bg-amber-400/85 rounded-t-xs"
                        style={{ height: `${Math.max(10, pt.gfsExceedPct)}%` }}
                        title={`${pt.stepLabel} GFS: ${pt.gfsExceedPct}%`}
                      />
                    </div>
                    <span className="text-[8px] font-mono text-slate-400 tabular-nums">{pt.stepLabel}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right: GFS vs ECMWF Probabilistic Spread Breakdown */}
      <div className="bg-[#050914] border border-slate-800/80 p-4 rounded-xl flex flex-col justify-between space-y-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-white uppercase font-mono tracking-wider">
              GFS vs ECMWF Spread Metrics
            </h4>
            <span className="text-[10px] font-mono text-emerald-400 font-bold tabular-nums">
              {comp.consensusAgreementPct}% Sync
            </span>
          </div>

          <div className="space-y-2 text-xs font-mono tabular-nums">
            <div className="bg-slate-900/70 border border-cyan-900/60 p-2.5 rounded-lg space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-cyan-300 font-bold">ECMWF EPS (51m)</span>
                <span className="text-[10px] text-slate-400">{comp.ecmwf.spreadClassification} Spread</span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Mean / Peak σ:</span>
                <span className="text-white font-semibold">
                  ±{comp.ecmwf.meanSpread} / ±{comp.ecmwf.maxSpread} {comp.unitLabel}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Consensus · Peak Prob:</span>
                <span className="text-cyan-300 font-semibold">
                  {comp.ecmwf.consensusPct}% · {comp.ecmwf.peakExceedancePct}%
                </span>
              </div>
            </div>

            <div className="bg-slate-900/70 border border-amber-900/60 p-2.5 rounded-lg space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-amber-300 font-bold">GFS / NCEP GEFS (31m)</span>
                <span className="text-[10px] text-slate-400">{comp.gfs.spreadClassification} Spread</span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Mean / Peak σ:</span>
                <span className="text-white font-semibold">
                  ±{comp.gfs.meanSpread} / ±{comp.gfs.maxSpread} {comp.unitLabel}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Consensus · Peak Prob:</span>
                <span className="text-amber-300 font-semibold">
                  {comp.gfs.consensusPct}% · {comp.gfs.peakExceedancePct}%
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between bg-slate-900/70 border border-slate-800/70 p-2.5 rounded-lg">
              <span className="text-slate-400">Inter-Model ΔMean</span>
              <span className="text-purple-300 font-bold">
                ±{comp.meanInterModelDelta} {comp.unitLabel} (Max {comp.maxInterModelDelta})
              </span>
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 font-mono border-t border-slate-800 pt-3 space-y-1">
          <div className="text-slate-300 font-semibold">Multi-Center Probabilistic Synthesis</div>
          <p className="leading-relaxed">
            Compares European (ECMWF 51-member) and NOAA Global (GFS / GEFS 31-member) perturbation plumes to diagnose bimodal regime splits.
          </p>
        </div>
      </div>
    </div>
  );

  const renderSingleEnsembleCard = (summary: typeof ensemble) => (
    <div key={summary.variable} className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 bg-[#050914] border border-slate-800/80 p-4 rounded-xl space-y-3">
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-slate-200 font-semibold">
            {summary.variableTitle} · {summary.modelName} Spaghetti Plume ({summary.unitLabel})
          </span>
          <span className="text-cyan-400 font-bold tabular-nums">
            {summary.totalMembers} Perturbation Vectors
          </span>
        </div>

        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={summary.series}
              margin={{ top: 10, right: 14, left: 0, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="stepLabel"
                stroke="#94a3b8"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                interval={1}
              />
              <YAxis
                stroke="#94a3b8"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                width={48}
                unit={` ${summary.unitLabel}`}
                domain={summary.variable === 'precip' ? [0, 'auto'] : ['auto', 'auto']}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || !payload.length) return null;
                  const row = payload[0].payload as EnsembleTimestep;
                  return (
                    <div className="bg-[#080f1e]/95 border border-slate-700 rounded-lg p-3 shadow-2xl text-[11px] font-mono tabular-nums space-y-1.5 min-w-[200px]">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                        <span className="font-bold text-white">{label}</span>
                        <span className="text-cyan-400 font-semibold">
                          ±{row.spreadStd} {summary.unitLabel} σ
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>P90 (Upper 10%):</span>
                        <span className="font-bold text-white">{row.p90} {summary.unitLabel}</span>
                      </div>
                      <div className="flex justify-between text-sky-300">
                        <span>P75 (Upper IQR):</span>
                        <span className="font-semibold">{row.p75} {summary.unitLabel}</span>
                      </div>
                      <div className="flex justify-between text-cyan-400">
                        <span>P50 Median:</span>
                        <span className="font-bold">{row.p50} {summary.unitLabel}</span>
                      </div>
                      <div className="flex justify-between text-amber-300">
                        <span>Control Run:</span>
                        <span className="font-bold">{row.control} {summary.unitLabel}</span>
                      </div>
                      <div className="flex justify-between text-sky-300">
                        <span>P25 (Lower IQR):</span>
                        <span className="font-semibold">{row.p25} {summary.unitLabel}</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>P10 (Lower 10%):</span>
                        <span className="font-bold text-slate-200">{row.p10} {summary.unitLabel}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-800 pt-1 text-purple-300">
                        <span>{summary.exceedanceThresholdLabel}:</span>
                        <span className="font-bold">{row.exceedanceProbPct}%</span>
                      </div>
                    </div>
                  );
                }}
              />

              {showOuterEnvelope && (
                <Area
                  type="monotone"
                  dataKey="p10p90Band"
                  stroke="none"
                  fill="#22d3ee"
                  fillOpacity={0.14}
                  isAnimationActive={false}
                />
              )}

              {showInnerIqr && (
                <Area
                  type="monotone"
                  dataKey="p25p75Band"
                  stroke="none"
                  fill="#06b6d4"
                  fillOpacity={0.24}
                  isAnimationActive={false}
                />
              )}

              {showSpaghetti &&
                SPAGHETTI_KEYS.map((key, idx) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={SPAGHETTI_COLORS[idx % SPAGHETTI_COLORS.length]}
                    strokeWidth={1}
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                ))}

              {showControlRun && (
                <Line
                  type="monotone"
                  dataKey="control"
                  stroke="#fbbf24"
                  strokeWidth={1.8}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              <Line
                type="monotone"
                dataKey="p50"
                stroke="#22d3ee"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 4, fill: '#22d3ee', stroke: '#050914', strokeWidth: 1.5 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Horizon Exceedance Probability Mini Strip */}
        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
            <span className="uppercase tracking-wider">Threshold Exceedance · {summary.exceedanceThresholdLabel}</span>
            <span className="text-purple-300 font-bold">Peak {summary.peakExceedancePct}%</span>
          </div>
          <div className="overflow-x-auto scrollbar-none pb-1">
            <div className="grid grid-cols-11 gap-1 items-end h-8 min-w-[360px]">
              {summary.series
                .filter((_, idx) => idx % 2 === 0)
                .map((pt) => (
                  <div key={pt.stepLabel} className="flex flex-col items-center gap-0.5 h-full justify-end">
                    <div
                      className={`w-full rounded-t-xs ${
                        pt.exceedanceProbPct >= 65
                          ? 'bg-rose-500'
                          : pt.exceedanceProbPct >= 35
                          ? 'bg-amber-400'
                          : 'bg-cyan-500/75'
                      }`}
                      style={{ height: `${Math.max(12, pt.exceedanceProbPct)}%` }}
                      title={`${pt.stepLabel}: ${pt.exceedanceProbPct}% probability`}
                    />
                    <span className="text-[8px] font-mono text-slate-400 tabular-nums">{pt.stepLabel}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right: Ensemble Statistical Breakdown */}
      <div className="bg-[#050914] border border-slate-800/80 p-4 rounded-xl flex flex-col justify-between space-y-4">
        <div className="space-y-3">
          <h4 className="text-xs font-bold text-white uppercase font-mono tracking-wider">
            Ensemble Spread Diagnostics
          </h4>
          <div className="space-y-2 text-xs font-mono tabular-nums">
            <div className="flex items-center justify-between bg-slate-900/70 border border-slate-800/70 p-2.5 rounded-lg">
              <span className="text-slate-400">Mean Spread (σ)</span>
              <span className="text-cyan-400 font-bold">
                ±{summary.meanSpread} {summary.unitLabel} ({summary.spreadClassification})
              </span>
            </div>
            <div className="flex items-center justify-between bg-slate-900/70 border border-slate-800/70 p-2.5 rounded-lg">
              <span className="text-slate-400">Peak Horizon Spread</span>
              <span className="text-sky-300 font-bold">
                ±{summary.maxSpread} {summary.unitLabel}
              </span>
            </div>
            <div className="flex items-center justify-between bg-slate-900/70 border border-slate-800/70 p-2.5 rounded-lg">
              <span className="text-slate-400">Model Consensus</span>
              <span className="text-emerald-400 font-bold">{summary.consensusPct}%</span>
            </div>
            <div className="flex items-center justify-between bg-slate-900/70 border border-slate-800/70 p-2.5 rounded-lg">
              <span className="text-slate-400">Outlier Members</span>
              <span className="text-amber-400 font-bold">
                {summary.outlierCount} / {summary.totalMembers}
              </span>
            </div>
            <div className="flex items-center justify-between bg-slate-900/70 border border-slate-800/70 p-2.5 rounded-lg">
              <span className="text-slate-400">Peak Exceedance</span>
              <span className="text-purple-300 font-bold">{summary.peakExceedancePct}%</span>
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 font-mono border-t border-slate-800 pt-3 space-y-1">
          <div className="text-slate-300 font-semibold">{ENSEMBLE_MODELS[ensembleModel].shortLabel} Perturbation Matrix</div>
          <p className="leading-relaxed">
            Quantiles P10, P25, P50, P75, and P90 computed across all {summary.totalMembers} singular-vector and stochastic physics ensemble members.
          </p>
        </div>
      </div>
    </div>
  );

  const renderEnsembleSection = () => (
    <div className="bg-[#0b1324] border border-slate-800/80 p-5 rounded-xl space-y-4 shadow-xl">
      {/* Header + Model & Variable Selectors */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div>
          <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-cyan-400" />
            GFS &amp; ECMWF Ensemble Spaghetti Plumes &amp; Probabilistic Spread
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {plumeMode === 'dual-gfs-ecmwf'
              ? 'Dual GFS / NCEP GEFS (31m) vs ECMWF EPS (51m) perturbation trajectories with P10–P90 spread envelopes'
              : `${ensemble.modelName} perturbation trajectories with P10–P90 confidence envelope & P25–P75 interquartile spread`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Meteorological Variable Switch */}
          <div className="flex bg-[#050914] border border-slate-800 p-0.5 rounded-lg text-[11px] font-mono">
            {(
              [
                { id: 'temp-precip', label: 'Temp + Precip' },
                { id: 'temp', label: '2m Temp' },
                { id: 'precip', label: '12h Precip' },
                { id: 'wind', label: '10m Wind' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPlumeVariableView(item.id)}
                className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                  plumeVariableView === item.id
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Model Mode Switch: GFS vs ECMWF Dual Plume or Single Model */}
          <div className="flex bg-[#050914] border border-slate-800 p-0.5 rounded-lg text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setPlumeMode('dual-gfs-ecmwf')}
              className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                plumeMode === 'dual-gfs-ecmwf'
                  ? 'bg-purple-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              GFS vs ECMWF
            </button>
            <button
              type="button"
              onClick={() => {
                setPlumeMode('single');
                setEnsembleModel('ecmwf-eps');
              }}
              className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                plumeMode === 'single' && ensembleModel === 'ecmwf-eps'
                  ? 'bg-cyan-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              ECMWF EPS
            </button>
            <button
              type="button"
              onClick={() => {
                setPlumeMode('single');
                setEnsembleModel('gefs');
              }}
              className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                plumeMode === 'single' && ensembleModel === 'gefs'
                  ? 'bg-amber-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              GFS (GEFS)
            </button>
          </div>

          {plumeMode === 'single' && (
            <select
              aria-label="Ensemble Model Selection"
              value={ensembleModel}
              onChange={(e) => setEnsembleModel(e.target.value as EnsembleModelId)}
              className="bg-[#050914] border border-slate-700 text-xs text-slate-200 font-mono rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-cyan-500"
            >
              {(Object.keys(ENSEMBLE_MODELS) as EnsembleModelId[]).map((id) => (
                <option key={id} value={id}>
                  {ENSEMBLE_MODELS[id].name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Layer Toggles & Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#050914] border border-slate-800/80 px-3.5 py-2 rounded-lg text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400 uppercase flex items-center gap-1 mr-1">
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            Layers:
          </span>
          {plumeMode === 'dual-gfs-ecmwf' && (
            <>
              <button
                type="button"
                onClick={() => setShowEcmwfInDual((v) => !v)}
                className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showEcmwfInDual
                    ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-300'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                ECMWF EPS (51m)
              </button>
              <button
                type="button"
                onClick={() => setShowGfsInDual((v) => !v)}
                className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showGfsInDual
                    ? 'bg-amber-950/60 border-amber-500/60 text-amber-300'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                GFS / GEFS (31m)
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowSpaghetti((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
              showSpaghetti
                ? 'bg-sky-950/60 border-sky-500/60 text-sky-300'
                : 'bg-slate-900 border-slate-800 text-slate-500'
            }`}
          >
            Spaghetti ({plumeMode === 'dual-gfs-ecmwf' ? 16 : ensemble.plottedMembers})
          </button>
          <button
            type="button"
            onClick={() => setShowOuterEnvelope((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
              showOuterEnvelope
                ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-300'
                : 'bg-slate-900 border-slate-800 text-slate-500'
            }`}
          >
            P10–P90 Envelope
          </button>
          {plumeMode === 'single' && (
            <button
              type="button"
              onClick={() => setShowInnerIqr((v) => !v)}
              className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
                showInnerIqr
                  ? 'bg-sky-950/60 border-sky-500/60 text-sky-300'
                  : 'bg-slate-900 border-slate-800 text-slate-500'
              }`}
            >
              P25–P75 IQR
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowControlRun((v) => !v)}
            className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
              showControlRun
                ? 'bg-amber-950/60 border-amber-500/60 text-amber-300'
                : 'bg-slate-900 border-slate-800 text-slate-500'
            }`}
          >
            Control Run
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[10px] text-slate-300">
          {plumeMode === 'dual-gfs-ecmwf' ? (
            <>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3.5 h-0.5 bg-cyan-400 inline-block" />
                ECMWF P50 &amp; Plume
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3.5 h-0.5 bg-amber-400 inline-block" />
                GFS (GEFS) P50 &amp; Plume
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3.5 h-0.5 border-t-2 border-dashed border-slate-300 inline-block" />
                Control Runs
              </span>
            </>
          ) : (
            <>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3.5 h-0.5 bg-cyan-400 inline-block" />
                P50 Median
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3.5 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" />
                Control Run
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3 h-2.5 bg-cyan-500/25 border border-cyan-400/50 inline-block rounded-xs" />
                P25–P75 / P10–P90
              </span>
            </>
          )}
        </div>
      </div>

      {/* Rendered Plume Charts */}
      {plumeMode === 'dual-gfs-ecmwf' ? (
        <div className="space-y-4">
          {plumeVariableView === 'temp-precip' ? (
            <>
              {renderDualComparisonCard(dualTemp)}
              {renderDualComparisonCard(dualPrecip)}
            </>
          ) : plumeVariableView === 'temp' ? (
            renderDualComparisonCard(dualTemp)
          ) : plumeVariableView === 'precip' ? (
            renderDualComparisonCard(dualPrecip)
          ) : (
            renderDualComparisonCard(dualWind)
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {plumeVariableView === 'temp-precip' ? (
            <>
              {renderSingleEnsembleCard(ensemble)}
              {renderSingleEnsembleCard(ensemblePrecip)}
            </>
          ) : (
            renderSingleEnsembleCard(ensemble)
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex-1 bg-[#070b14] overflow-y-auto p-3 sm:p-5 text-slate-200 space-y-5 sm:space-y-6">
      
      {/* ── TOP SECTION HEADER ── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-fluid-title font-bold tracking-tight text-white">
            Meteorological Forecasting &amp; Upper-Air Soundings
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono mt-1">
            <span className="text-cyan-400 font-semibold">{station.icao}</span>
            <span aria-hidden="true">·</span>
            <span>{station.name}</span>
            <span aria-hidden="true">·</span>
            <span>Synoptic Outlook, NWP Ensembles &amp; Skew-T Thermodynamics</span>
          </div>
        </div>

        {/* View Switcher: Skew-T Sounding vs Comparative Overlay vs GFS/ECMWF Spaghetti vs Synoptic Forecast */}
        <div className="flex bg-[#0b1324] border border-slate-800 p-1 rounded-lg text-xs font-medium shrink-0 overflow-x-auto touch-scroll-x scrollbar-none max-w-full">
          <button
            type="button"
            onClick={() => setSelectedTab('skewt')}
            className={`px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              selectedTab === 'skewt'
                ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Skew-T Log-P Sounding</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedTab('compare')}
            className={`px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              selectedTab === 'compare'
                ? 'bg-emerald-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Comparative Overlay</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedTab('ensemble')}
            className={`px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              selectedTab === 'ensemble'
                ? 'bg-purple-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>GFS / ECMWF Spaghetti</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedTab('forecast')}
            className={`px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              selectedTab === 'forecast'
                ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>14-Day Synoptic &amp; Hourly</span>
          </button>
        </div>

        {onSwitchView && (
          <button
            type="button"
            onClick={() => onSwitchView('sounding')}
            className="px-3 py-2 sm:py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-500 text-cyan-300 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-mono font-bold shrink-0 shadow-sm"
            title="Open Dedicated Full-Screen Skew-T Sounding & Severe Convection Workspace"
          >
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>Dedicated Skew-T Sounding Desk</span>
          </button>
        )}
      </div>

      {/* ── CURRENT HIGH-PRECISION TELEMETRY STRIP ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Temperature</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
            {formatTemp(observation.temperatureC, unit)}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block tabular-nums">
            Feels like {formatTemp(observation.feelsLikeC, unit)}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Dew Point / RH</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-cyan-400 mt-1">
            {formatTemp(observation.dewPointC, unit)}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block tabular-nums">
            RH: {observation.relativeHumidity}%
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Barometric Pressure</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {formatPressure(observation.pressureHpa, unit)}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block capitalize">
            Tendency: {observation.pressureTendency}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Wind &amp; Vector</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
            {formatWind(observation.windSpeedKmh, unit)}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block tabular-nums">
            {observation.windCardinal} ({observation.windDirectionDeg}°) · Gust {formatWind(observation.windGustKmh, unit)}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Air Quality (AQI)</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-400 mt-1">
            {observation.aqi.index}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block tabular-nums">
            PM2.5: {observation.aqi.pm25} µg/m³
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Solar &amp; UV</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-yellow-400 mt-1">
            UV {observation.uvIndex}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block tabular-nums">
            {observation.solarRadiationWm2} W/m²
          </span>
        </div>
      </div>

      {selectedTab === 'ensemble' ? (
        renderEnsembleSection()
      ) : selectedTab === 'compare' ? (
        <MultiStationSkewTComparison primaryStation={station} unit={unit} />
      ) : selectedTab === 'forecast' ? (
        <>
          {/* ── 24-HOUR HIGH-RESOLUTION HOURLY STRIP ── */}
          <div className="bg-[#0b1324] border border-slate-800/80 p-4 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-cyan-400" />
                24-Hour High-Resolution Synoptic Meteogram
              </h3>
              <span className="text-xs text-slate-400 font-mono">Hourly Intervals (UTC)</span>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-none">
              {hourly.map((h, i) => (
                <div
                  key={i}
                  className="w-20 bg-slate-900/80 border border-slate-800 p-2.5 rounded-lg flex flex-col items-center text-center space-y-1.5 shrink-0"
                >
                  <span className="text-xs font-mono text-slate-400 tabular-nums">{h.time}</span>
                  <span className="text-sm font-bold font-mono text-white tabular-nums">
                    {formatTemp(h.tempC, unit)}
                  </span>
                  
                  {/* Probability of precipitation bar */}
                  <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden mt-1">
                    <div 
                      className={`h-full ${h.popPercent > 50 ? 'bg-cyan-400' : 'bg-slate-600'}`}
                      style={{ width: `${h.popPercent}%` }}
                    />
                  </div>

                  <span className="text-[10px] font-mono text-cyan-400 font-semibold tabular-nums">
                    {h.popPercent}% PoP
                  </span>

                  <span className="text-[10px] text-slate-400 truncate w-full text-center tabular-nums">
                    {formatWind(h.windSpeedKmh, unit)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* ── 14-DAY SYNOPTIC OUTLOOK ── */}
          <div className="bg-[#0b1324] border border-slate-800/80 p-4 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
                <Calendar className="w-4 h-4 text-cyan-400" />
                14-Day Global Meteorological Forecast
              </h3>
              <span className="text-xs text-slate-400 font-mono">ECMWF IFS / GraphCast AI Consensus</span>
            </div>

            <div className="divide-y divide-slate-800/80">
              {daily.map((day, i) => (
                <div key={i} className="py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between text-xs font-mono hover:bg-slate-900/40 px-2 rounded transition-colors gap-2">
                  <div className="w-24 sm:w-28 font-semibold text-slate-200 shrink-0">
                    {day.dayName}
                    <span className="text-slate-400 block text-[10px] tabular-nums">{day.date}</span>
                  </div>

                  <div className="flex-1 min-w-[120px] sm:px-4 text-slate-300">
                    <span className="font-sans font-medium text-white">{day.condition}</span>
                    <span className="text-slate-400 block text-[10px] tabular-nums">
                      Precip: {day.precipMm} mm · Wind: {formatWind(day.windMaxKmh, unit)}
                    </span>
                  </div>

                  <div className="w-20 sm:w-28 text-left sm:text-center shrink-0">
                    <span className={`text-[11px] font-semibold ${
                      day.hazardRisk === 'Severe'
                        ? 'text-rose-400'
                        : day.hazardRisk === 'High'
                        ? 'text-amber-400'
                        : day.hazardRisk === 'Moderate'
                        ? 'text-cyan-400'
                        : 'text-slate-400'
                    }`}>
                      {day.hazardRisk} Risk
                    </span>
                  </div>

                  <div className="w-24 sm:w-28 text-right font-bold tabular-nums shrink-0">
                    <span className="text-white">{formatTemp(day.tempMaxC, unit)}</span>
                    <span className="text-slate-400 mx-1.5">/</span>
                    <span className="text-slate-400">{formatTemp(day.tempMinC, unit)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ── INTERACTIVE ENSEMBLE SPAGHETTI & PROBABILISTIC CONFIDENCE ENVELOPE ── */}
          {renderEnsembleSection()}
        </>
      ) : (
        /* ── INTERACTIVE SKEW-T LOG-P ATMOSPHERIC SOUNDING DIAGRAM ── */
        <SkewTDiagram
          sounding={sounding}
          stationName={station.name}
          stationIcao={station.icao}
          unit={unit}
        />
      )}

    </div>
  );
};
