import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Download, TrendingUp, Zap } from 'lucide-react';
import { CurrentObservation, WeatherStation } from '../types/weather';
import { generate24hCgLightningHistory, HourlyCgLightningBin } from '../utils/lightningHistory';
import { triggerTextDownload } from '../utils/spatialExport';

interface Lightning24hTrendChartProps {
  station: WeatherStation;
  observation: CurrentObservation;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: HourlyCgLightningBin }>;
}

const LightningHistoryTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || !payload.length) return null;
  const bin = payload[0].payload;

  return (
    <div className="bg-[#060a14]/95 border border-slate-700 rounded-lg px-3 py-2.5 shadow-2xl text-xs font-mono tabular-nums space-y-1.5 min-w-[220px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-1">
        <span className="font-bold text-white">
          {bin.hourLabel} UTC ({bin.relativeLabel})
        </span>
        <span className={bin.severeBreach ? 'text-rose-400 font-bold' : 'text-emerald-400 font-semibold'}>
          {bin.severeBreach ? '▲ SEVERE' : '● NOMINAL'}
        </span>
      </div>
      <div className="flex items-center justify-between text-slate-300">
        <span>Total CG Flashes</span>
        <span className="font-bold text-white">{bin.totalCgCount} / hr</span>
      </div>
      <div className="flex items-center justify-between text-sky-300">
        <span>Negative CG (-CG)</span>
        <span className="font-bold">{bin.negCgCount}</span>
      </div>
      <div className="flex items-center justify-between text-amber-300">
        <span>Positive CG (+CG)</span>
        <span className="font-bold">{bin.posCgCount}</span>
      </div>
      <div className="flex items-center justify-between text-rose-300 border-t border-slate-800/80 pt-1">
        <span>CG Density</span>
        <span className="font-bold">{bin.cgDensityPer100Km2Hr} CG/100km²/h</span>
      </div>
      <div className="flex items-center justify-between text-slate-400">
        <span>Max Current / Mult</span>
        <span className="text-slate-200">
          {bin.peakCurrentKa} kA · {bin.avgMultiplicity}x
        </span>
      </div>
    </div>
  );
};

export const Lightning24hTrendChart: React.FC<Lightning24hTrendChartProps> = ({
  station,
  observation,
}) => {
  const [chartMode, setChartMode] = useState<'frequency' | 'density'>('frequency');
  const [showMovingAvg, setShowMovingAvg] = useState(true);
  const [severeThreshold, setSevereThreshold] = useState<number>(3.5);

  const report = useMemo(
    () => generate24hCgLightningHistory(station, observation, severeThreshold),
    [station, observation, severeThreshold]
  );

  const handleExportCsv = () => {
    const header =
      'station_icao,utc_hour,relative_offset,neg_cg_count,pos_cg_count,total_cg_count,moving_avg_3h,cg_density_per_100km2_hr,peak_current_ka,avg_multiplicity,severe_breach\n';
    const rows = report.bins
      .map(
        (b) =>
          `${report.stationIcao},${b.hourLabel},${b.relativeLabel},${b.negCgCount},${b.posCgCount},${b.totalCgCount},${b.movingAvgCg},${b.cgDensityPer100Km2Hr},${b.peakCurrentKa},${b.avgMultiplicity},${b.severeBreach}`
      )
      .join('\n');
    triggerTextDownload(
      `CG_Lightning_24h_History_${report.stationIcao}.csv`,
      header + rows,
      'text/csv'
    );
  };

  return (
    <section className="bg-[#0b1324] border border-slate-800/90 p-5 rounded-xl space-y-4">
      {/* Header Row */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400 shrink-0" />
            <span>24-Hour Cloud-to-Ground (CG) Lightning Strike Frequency Trend</span>
          </h3>
          <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
            {station.icao} ({station.city}) · {report.domainRadiusKm} km Terminal Sensor Domain · Severe Safety Threshold{' '}
            <span className="text-rose-300 font-semibold">
              {report.severeDensityThreshold.toFixed(1)} CG/100km²/h
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
          {/* Configurable Threshold Slider */}
          <div className="flex items-center gap-2 bg-[#060a14] border border-slate-800 rounded-lg px-2 py-1 text-[11px]">
            <span className="text-slate-400">Threshold:</span>
            <input
              type="range"
              min={1.0}
              max={8.0}
              step={0.5}
              value={severeThreshold}
              onChange={(e) => setSevereThreshold(Number(e.target.value))}
              className="w-20 accent-rose-500 cursor-pointer"
              aria-label="Severe Threshold"
            />
            <span className="text-rose-300 font-bold tabular-nums w-8 text-right">
              {severeThreshold.toFixed(1)}
            </span>
          </div>

          <div className="flex items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setChartMode('frequency')}
              className={`px-2.5 py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'frequency'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Hourly Strike Polarity
            </button>
            <button
              type="button"
              onClick={() => setChartMode('density')}
              className={`px-2.5 py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'density'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Strike Density vs Threshold
            </button>
          </div>

          {chartMode === 'frequency' && (
            <button
              type="button"
              onClick={() => setShowMovingAvg((prev) => !prev)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                showMovingAvg
                  ? 'bg-rose-950/60 border-rose-500/60 text-rose-200 font-semibold'
                  : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              <span>3h Moving Avg</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 bg-[#060a14] border border-slate-700 hover:bg-slate-800 text-amber-300 px-2.5 py-1 rounded-lg text-[11px] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export 24h CSV</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
        <div className="bg-[#060a14] border border-slate-800 p-3 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase block">24h Total CG Flashes</span>
          <div className="text-xl font-bold text-white mt-0.5 flex items-baseline gap-1.5">
            {report.summary.total24hCg.toLocaleString()}
            <span className="text-[11px] text-sky-400 font-normal">
              {100 - report.summary.posCgSharePct}% -CG / {report.summary.posCgSharePct}% +CG
            </span>
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800 p-3 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase block">Peak Hourly Frequency</span>
          <div className="text-xl font-bold text-amber-300 mt-0.5 flex items-baseline gap-1.5">
            {report.summary.peakHourCount}
            <span className="text-[11px] text-slate-400 font-normal">
              CG/hr · {report.summary.peakHourLabel}
            </span>
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800 p-3 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase block">Peak Discharge Current</span>
          <div className="text-xl font-bold text-cyan-300 mt-0.5 flex items-baseline gap-1.5">
            +{report.summary.peakPositiveKa}
            <span className="text-[11px] text-slate-400 font-normal">kA max amplitude</span>
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800 p-3 rounded-lg">
          <span className="text-[10px] text-slate-400 uppercase block">Severe Density Breaches</span>
          <div className="text-xl font-bold mt-0.5 flex items-baseline gap-1.5">
            <span className={report.summary.breachHoursCount > 0 ? 'text-rose-400' : 'text-emerald-400'}>
              {report.summary.breachHoursCount} hrs
            </span>
            <span className="text-[11px] text-slate-400 font-normal flex items-center gap-1">
              {report.summary.breachHoursCount > 0 && (
                <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
              )}
              Peak {report.summary.peakDensityPer100Km2Hr} CG/100km²/h
            </span>
          </div>
        </div>
      </div>

      {/* Inline Legend */}
      <div className="flex flex-wrap items-center gap-5 text-[11px] font-mono text-slate-300">
        {chartMode === 'frequency' ? (
          <>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-sky-400 inline-block rounded-xs" />
              <span>Negative CG (-CG flashes/hr)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-amber-400 inline-block rounded-xs" />
              <span>Positive CG (+CG high-energy flashes/hr)</span>
            </span>
            {showMovingAvg && (
              <span className="flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 bg-rose-400 inline-block" />
                <span>3h Moving Average Trend</span>
              </span>
            )}
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-amber-400 inline-block" />
              <span>CG Strike Density (CG/100km²/hr)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-0 border-t-2 border-dashed border-rose-400 inline-block" />
              <span>Severe Safety Threshold ({report.severeDensityThreshold.toFixed(1)} CG/100km²/h)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-0 border-t-2 border-dotted border-rose-300 inline-block" />
              <span>Critical Surge Level (5.0 CG/100km²/h)</span>
            </span>
          </>
        )}
      </div>

      {/* Recharts 24h Historical Trend Visualization */}
      <div className="w-full h-[270px] bg-[#060a14] border border-slate-800 rounded-lg p-3">
        <ResponsiveContainer width="100%" height="100%">
          {chartMode === 'frequency' ? (
            <ComposedChart data={report.bins} margin={{ top: 10, right: 16, left: 2, bottom: 4 }}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="hourLabel"
                stroke="#64748b"
                tick={{ fill: '#cbd5e1', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
                interval={2}
              />
              <YAxis
                stroke="#38bdf8"
                tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
                width={46}
              />
              <Tooltip content={<LightningHistoryTooltip />} />
              <Bar dataKey="negCgCount" stackId="cg" fill="#38bdf8" radius={[0, 0, 0, 0]} />
              <Bar dataKey="posCgCount" stackId="cg" fill="#f59e0b" radius={[3, 3, 0, 0]} />
              {showMovingAvg && (
                <Line
                  type="monotone"
                  dataKey="movingAvgCg"
                  stroke="#fb7185"
                  strokeWidth={2.2}
                  dot={false}
                  activeDot={{ r: 4, fill: '#fb7185', stroke: '#ffffff', strokeWidth: 1.5 }}
                />
              )}
            </ComposedChart>
          ) : (
            <ComposedChart data={report.bins} margin={{ top: 10, right: 16, left: 2, bottom: 4 }}>
              <defs>
                <linearGradient id="cgDensityGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.42} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="hourLabel"
                stroke="#64748b"
                tick={{ fill: '#cbd5e1', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
                interval={2}
              />
              <YAxis
                stroke="#fbbf24"
                tick={{ fill: '#fde68a', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
                width={46}
              />
              <Tooltip content={<LightningHistoryTooltip />} />
              <ReferenceLine
                y={report.severeDensityThreshold}
                stroke="#f43f5e"
                strokeDasharray="5 4"
                strokeWidth={1.6}
                label={{
                  value: 'SEVERE 3.5',
                  position: 'insideTopRight',
                  fill: '#fda4af',
                  fontSize: 10,
                  fontFamily: 'JetBrains Mono',
                }}
              />
              <ReferenceLine
                y={5.0}
                stroke="#fb7185"
                strokeDasharray="2 3"
                strokeWidth={1.3}
                label={{
                  value: 'CRITICAL 5.0',
                  position: 'insideTopLeft',
                  fill: '#fecdd3',
                  fontSize: 10,
                  fontFamily: 'JetBrains Mono',
                }}
              />
              <Area
                type="monotone"
                dataKey="cgDensityPer100Km2Hr"
                stroke="#f59e0b"
                strokeWidth={2.2}
                fill="url(#cgDensityGradient)"
                activeDot={{ r: 4, fill: '#f59e0b', stroke: '#ffffff', strokeWidth: 1.5 }}
              />
            </ComposedChart>
          )}
        </ResponsiveContainer>
      </div>
    </section>
  );
};
