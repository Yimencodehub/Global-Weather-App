import React, { useMemo, useState } from 'react';
import {
  Sun,
  ShieldAlert,
  Download,
  X,
  ChevronRight,
  Crosshair,
  Check,
  Maximize2,
} from 'lucide-react';
import { CurrentObservation, HourlyForecast, WeatherStation } from '../types/weather';
import { triggerTextDownload } from '../utils/spatialExport';
import {
  buildSolarForecastCsv,
  buildSolarRadiationForecast,
  FitzpatrickSkinDosage,
} from '../utils/solarRadiationModel';

interface SolarUvOzoneTrackerProps {
  station: WeatherStation;
  obs: CurrentObservation;
  hourly?: HourlyForecast[];
  timelineOffsetHours?: number;
  variant?: 'compact' | 'expanded';
  onExpand?: () => void;
  onClose?: () => void;
}

const UV_RISK_STYLE: Record<
  'Low' | 'Moderate' | 'High' | 'Very High' | 'Extreme',
  { text: string; bar: string }
> = {
  Low: { text: 'text-emerald-400', bar: '#10b981' },
  Moderate: { text: 'text-amber-300', bar: '#facc15' },
  High: { text: 'text-amber-400', bar: '#f97316' },
  'Very High': { text: 'text-rose-400', bar: '#f43f5e' },
  Extreme: { text: 'text-fuchsia-400', bar: '#d946ef' },
};

export const SolarUvOzoneTracker: React.FC<SolarUvOzoneTrackerProps> = ({
  station,
  obs,
  hourly = [],
  timelineOffsetHours = 0,
  variant = 'expanded',
  onExpand,
  onClose,
}) => {
  const [chartTab, setChartTab] = useState<'uv' | 'irradiance' | 'dosage'>('uv');
  const [skinType, setSkinType] = useState<FitzpatrickSkinDosage['type']>('II');
  const [spfFactor, setSpfFactor] = useState<'none' | 'spf30' | 'spf50'>('spf30');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [exportedFmt, setExportedFmt] = useState<'csv' | 'json' | null>(null);

  const report = useMemo(
    () => buildSolarRadiationForecast(station, obs, hourly, timelineOffsetHours),
    [station, obs, hourly, timelineOffsetHours]
  );

  const activeSkin = useMemo(
    () => report.skinDosages.find((s) => s.type === skinType) || report.skinDosages[1],
    [report.skinDosages, skinType]
  );

  const handleDownloadCsv = () => {
    const csv = buildSolarForecastCsv(station, report);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      `solar-uv-dosage-${station.icao.toLowerCase()}-${stamp}.csv`,
      csv,
      'text/csv;charset=utf-8;'
    );
    setExportedFmt('csv');
    setTimeout(() => setExportedFmt(null), 1800);
  };

  const handleDownloadJson = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      `solar-uv-dosage-${station.icao.toLowerCase()}-${stamp}.json`,
      JSON.stringify(report, null, 2),
      'application/json;charset=utf-8;'
    );
    setExportedFmt('json');
    setTimeout(() => setExportedFmt(null), 1800);
  };

  const isCompact = variant === 'compact';
  const riskStyle = UV_RISK_STYLE[report.uvRiskCategory];

  if (isCompact) {
    const peakBarPct = Math.min(100, (report.peakUvToday / 14) * 100);
    return (
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2 text-slate-200">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-amber-400 font-bold">
            <Sun className="w-3.5 h-3.5 shrink-0" />
            <span>Solar UV &amp; Dosage</span>
          </div>
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="text-[10px] font-mono text-amber-300 hover:text-amber-200 flex items-center gap-0.5 whitespace-nowrap shrink-0"
            >
              <span>Forecast</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center font-mono tabular-nums">
          <div className="bg-[#060c18] border border-slate-800/80 rounded-lg py-1.5 px-1">
            <div className="text-[9px] text-slate-400">UV Index</div>
            <div className={`text-sm font-bold ${riskStyle.text}`}>
              {report.currentUvIndex.toFixed(1)}
            </div>
            <div className="text-[8px] text-slate-400 truncate">{report.uvRiskCategory}</div>
          </div>
          <div className="bg-[#060c18] border border-slate-800/80 rounded-lg py-1.5 px-1">
            <div className="text-[9px] text-slate-400">GHI</div>
            <div className="text-sm font-bold text-white">{report.currentGhiWm2}</div>
            <div className="text-[8px] text-slate-400">W/m²</div>
          </div>
          <div className="bg-[#060c18] border border-slate-800/80 rounded-lg py-1.5 px-1">
            <div className="text-[9px] text-slate-400">24h Dose</div>
            <div className="text-sm font-bold text-cyan-300">{report.dailyCumulativeSed.toFixed(1)}</div>
            <div className="text-[8px] text-slate-400">SED</div>
          </div>
        </div>

        <div className="space-y-1 font-mono text-[9px] text-slate-400 tabular-nums">
          <div className="flex items-center justify-between">
            <span>Peak UV {report.peakUvToday.toFixed(1)} @ {report.peakUvLocalTime}</span>
            <span>{report.ozoneDobson} DU</span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${peakBarPct}%`, backgroundColor: riskStyle.bar }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Expanded Scientific Console View
  const svgW = 540;
  const svgH = 190;
  const padL = 38;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const series = report.hourlySeries;
  const xForIdx = (i: number) => padL + (i / Math.max(1, series.length - 1)) * plotW;

  const maxY =
    chartTab === 'uv'
      ? Math.max(12, Math.ceil(Math.max(...series.map((p) => p.clearSkyUv)) + 1))
      : chartTab === 'irradiance'
      ? Math.max(1000, Math.ceil(Math.max(...series.map((p) => p.ghiWm2)) / 200) * 200)
      : Math.max(40, Math.ceil(report.dailyCumulativeSed / 10) * 10);

  const yForVal = (val: number) => padT + plotH - (Math.max(0, val) / maxY) * plotH;

  const primaryLine = series
    .map((p, i) => {
      const val =
        chartTab === 'uv' ? p.uvIndex : chartTab === 'irradiance' ? p.ghiWm2 : p.cumulativeSed;
      return `${xForIdx(i).toFixed(1)},${yForVal(val).toFixed(1)}`;
    })
    .join(' ');

  const secondaryLine = series
    .map((p, i) => {
      const val =
        chartTab === 'uv' ? p.clearSkyUv : chartTab === 'irradiance' ? p.dniWm2 : p.sedPerHour * 4;
      return `${xForIdx(i).toFixed(1)},${yForVal(val).toFixed(1)}`;
    })
    .join(' ');

  const areaPath =
    series.length > 1
      ? `M ${xForIdx(0).toFixed(1)},${(padT + plotH).toFixed(1)} L ${primaryLine
          .split(' ')
          .join(' L ')} L ${xForIdx(series.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : '';

  // Active point is index 6 (hOffset === 0) unless hovering
  const inspectedIdx = hoverIdx !== null ? hoverIdx : 6;
  const inspectedPt = series[inspectedIdx] || series[0];

  const safeWindowMinutes =
    spfFactor === 'none'
      ? activeSkin.safeMinutesUnprotected
      : spfFactor === 'spf30'
      ? activeSkin.safeMinutesSpf30
      : activeSkin.safeMinutesSpf50;

  return (
    <div className="bg-[#080f20]/96 border border-amber-500/45 rounded-2xl p-4 shadow-2xl backdrop-blur-xl text-slate-100 space-y-3.5 w-full">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 pb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-400 font-bold">
            <Sun className="w-4 h-4 shrink-0" />
            <span className="truncate">Solar UV Index &amp; Radiation Dosage Forecast</span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate tabular-nums">
            {station.city} ({station.icao}) · Elev {station.elevationM}m · Solar Elev {report.solarElevationDeg}° · Ozone {report.ozoneDobson} DU
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="px-2.5 py-1 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-700/80 hover:border-amber-500/60 text-[10px] font-mono text-amber-300 flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            title="Download 24h UV & Dosage Forecast CSV"
          >
            {exportedFmt === 'csv' ? <Check className="w-3 h-3 text-emerald-400" /> : <Download className="w-3 h-3" />}
            <span>{exportedFmt === 'csv' ? 'Saved' : 'CSV'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadJson}
            className="px-2.5 py-1 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-700/80 hover:border-cyan-500/60 text-[10px] font-mono text-slate-300 flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            title="Download Telemetry JSON"
          >
            {exportedFmt === 'json' ? <Check className="w-3 h-3 text-emerald-400" /> : <Download className="w-3 h-3" />}
            <span>{exportedFmt === 'json' ? 'Saved' : 'JSON'}</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title="Close Solar UV Module"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 4-Column Telemetry KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
        <div className="bg-[#050914] border border-slate-800/90 rounded-lg p-2.5">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">Live UV Index</div>
          <div className="flex items-baseline gap-1.5 mt-0.5">
            <span className={`text-xl font-bold ${riskStyle.text}`}>
              {report.currentUvIndex.toFixed(1)}
            </span>
            <span className={`text-[10px] font-semibold ${riskStyle.text}`}>
              {report.uvRiskCategory}
            </span>
          </div>
          <div className="text-[9px] text-slate-500 mt-0.5">
            Clear-sky {report.currentClearSkyUv.toFixed(1)} · Cloud {report.cloudTransmissionPct}%
          </div>
        </div>

        <div className="bg-[#050914] border border-slate-800/90 rounded-lg p-2.5">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">Global Irradiance</div>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-xl font-bold text-white">{report.currentGhiWm2}</span>
            <span className="text-[10px] text-slate-400">W/m²</span>
          </div>
          <div className="text-[9px] text-slate-500 mt-0.5">
            UVA {report.currentUvaWm2} · UVB {report.currentUvbWm2}
          </div>
        </div>

        <div className="bg-[#050914] border border-slate-800/90 rounded-lg p-2.5">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">24h Erythemal Dose</div>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-xl font-bold text-cyan-300">
              {report.dailyCumulativeSed.toFixed(1)}
            </span>
            <span className="text-[10px] text-slate-400">SED</span>
          </div>
          <div className="text-[9px] text-slate-500 mt-0.5">
            {report.dailyCumulativeJm2.toLocaleString()} J/m² · {report.dailyInsolationKwhM2} kWh/m²
          </div>
        </div>

        <div className="bg-[#050914] border border-slate-800/90 rounded-lg p-2.5">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">Ozone &amp; Peak</div>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-xl font-bold text-sky-300">{report.ozoneDobson}</span>
            <span className="text-[10px] text-slate-400">DU</span>
          </div>
          <div className="text-[9px] text-slate-500 mt-0.5">
            Peak {report.peakUvToday.toFixed(1)} @ {report.peakUvLocalTime} · Alt +{report.altitudeGainPct}%
          </div>
        </div>
      </div>

      {/* Mode Tabs & Synchronized Crosshair Readout */}
      <div className="bg-[#050914] border border-slate-800 rounded-xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center bg-[#080f20] border border-slate-800 rounded-lg p-0.5 text-[10px] font-mono">
            {(
              [
                { id: 'uv', label: 'UV Forecast' },
                { id: 'irradiance', label: 'Irradiance (W/m²)' },
                { id: 'dosage', label: 'Cumulative Dose (SED)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChartTab(tab.id)}
                className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                  chartTab === tab.id
                    ? 'bg-amber-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[10px] font-mono text-slate-300 tabular-nums">
            <Crosshair className="w-3 h-3 text-amber-400 shrink-0" />
            <span>
              {inspectedPt.timeLabel} LT ({inspectedPt.hourOffset >= 0 ? `+${inspectedPt.hourOffset}` : inspectedPt.hourOffset}h):
            </span>
            <strong className="text-amber-300">UV {inspectedPt.uvIndex.toFixed(1)}</strong>
            <span className="text-slate-500">/</span>
            <strong className="text-white">{inspectedPt.ghiWm2} W/m²</strong>
            <span className="text-slate-500">/</span>
            <strong className="text-cyan-300">{inspectedPt.cumulativeSed.toFixed(1)} SED</strong>
          </div>
        </div>

        {/* Diurnal 24h Curve SVG */}
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-44 block cursor-crosshair select-none"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * svgW;
            const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
            setHoverIdx(Math.round(frac * (series.length - 1)));
          }}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="solarUvFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chartTab === 'dosage' ? '#22d3ee' : '#f59e0b'} stopOpacity="0.32" />
              <stop offset="100%" stopColor={chartTab === 'dosage' ? '#22d3ee' : '#f59e0b'} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const y = padT + plotH * (1 - f);
            const val = Math.round(maxY * f);
            return (
              <g key={f}>
                <line
                  x1={padL}
                  y1={y}
                  x2={svgW - padR}
                  y2={y}
                  stroke="rgba(148,163,184,0.14)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="9"
                  fontFamily="JetBrains Mono"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* WHO High / Very High UV threshold line when in UV tab */}
          {chartTab === 'uv' && (
            <>
              <line
                x1={padL}
                y1={yForVal(6)}
                x2={svgW - padR}
                y2={yForVal(6)}
                stroke="rgba(249,115,22,0.38)"
                strokeDasharray="4 3"
              />
              <line
                x1={padL}
                y1={yForVal(8)}
                x2={svgW - padR}
                y2={yForVal(8)}
                stroke="rgba(244,63,94,0.42)"
                strokeDasharray="4 3"
              />
            </>
          )}

          {/* Shaded primary area */}
          {areaPath && <path d={areaPath} fill="url(#solarUvFill)" />}

          {/* Secondary dashed line (Clear-Sky UV / DNI / Hourly SED rate) */}
          <polyline
            points={secondaryLine}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.4"
            strokeDasharray="4 3"
            opacity="0.8"
          />

          {/* Primary solid line */}
          <polyline
            points={primaryLine}
            fill="none"
            stroke={chartTab === 'dosage' ? '#22d3ee' : '#f59e0b'}
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Current simulation marker (index 6) */}
          <line
            x1={xForIdx(6)}
            y1={padT}
            x2={xForIdx(6)}
            y2={padT + plotH}
            stroke="rgba(34,211,238,0.55)"
            strokeWidth="1.2"
          />

          {/* Hover/Active crosshair line & dot */}
          <line
            x1={xForIdx(inspectedIdx)}
            y1={padT}
            x2={xForIdx(inspectedIdx)}
            y2={padT + plotH}
            stroke="rgba(251,191,36,0.75)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
          <circle
            cx={xForIdx(inspectedIdx)}
            cy={yForVal(
              chartTab === 'uv'
                ? inspectedPt.uvIndex
                : chartTab === 'irradiance'
                ? inspectedPt.ghiWm2
                : inspectedPt.cumulativeSed
            )}
            r="4"
            fill={chartTab === 'dosage' ? '#22d3ee' : '#f59e0b'}
            stroke="#ffffff"
            strokeWidth="1.5"
          />

          {/* X-axis local time labels every 4 hours */}
          {series.map((p, i) => {
            if (i % 4 !== 0 && i !== series.length - 1) return null;
            return (
              <text
                key={`tx-${i}`}
                x={xForIdx(i)}
                y={svgH - 7}
                textAnchor="middle"
                fill={i === 6 ? '#22d3ee' : '#64748b'}
                fontSize="8.5"
                fontFamily="JetBrains Mono"
                fontWeight={i === 6 ? 'bold' : 'normal'}
              >
                {p.timeLabel}
              </text>
            );
          })}
        </svg>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] font-mono text-slate-400 pt-1 border-t border-slate-800/80">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span
                className="w-3 h-0.5 inline-block"
                style={{ backgroundColor: chartTab === 'dosage' ? '#22d3ee' : '#f59e0b' }}
              />
              {chartTab === 'uv'
                ? 'Cloud-Adjusted UV'
                : chartTab === 'irradiance'
                ? 'Global Horizontal (GHI)'
                : 'Cumulative Erythemal Dose (SED)'}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 inline-block border-t border-dashed border-sky-400" />
              {chartTab === 'uv'
                ? 'Clear-Sky UV Envelope'
                : chartTab === 'irradiance'
                ? 'Direct Normal (DNI)'
                : 'Hourly Dose Rate (x4)'}
            </span>
          </div>
          <span>Protection Window: {report.peakProtectionWindow}</span>
        </div>
      </div>

      {/* Photobiology & Erythemal Exposure Risk Calculator */}
      <div className="bg-[#050914] border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-amber-300 font-bold">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            <span>Photobiology &amp; Erythemal Exposure Budget</span>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] font-mono">
            <div className="flex items-center bg-[#080f20] border border-slate-800 rounded-lg p-0.5">
              {report.skinDosages.map((s) => (
                <button
                  key={s.type}
                  type="button"
                  onClick={() => setSkinType(s.type)}
                  className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                    skinType === s.type
                      ? 'bg-amber-600 text-white font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={s.label}
                >
                  {s.type}
                </button>
              ))}
            </div>

            <div className="flex items-center bg-[#080f20] border border-slate-800 rounded-lg p-0.5">
              {(
                [
                  { id: 'none', label: 'No SPF' },
                  { id: 'spf30', label: 'SPF 30' },
                  { id: 'spf50', label: 'SPF 50+' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSpfFactor(opt.id)}
                  className={`px-2 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                    spfFactor === opt.id
                      ? 'bg-cyan-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-xs">
          <div className="bg-[#080f20] border border-slate-800/80 rounded-lg p-2">
            <div className="text-[9px] text-slate-400">Safe Exposure ({activeSkin.type})</div>
            <div className="text-sm font-bold text-white mt-0.5">
              {safeWindowMinutes !== null ? `${safeWindowMinutes} min` : 'No Erythema Risk'}
            </div>
            <div className="text-[9px] text-slate-500">1 MED = {activeSkin.medJm2} J/m²</div>
          </div>

          <div className="bg-[#080f20] border border-slate-800/80 rounded-lg p-2">
            <div className="text-[9px] text-slate-400">Optimal Vit-D3 Window</div>
            <div className="text-sm font-bold text-emerald-300 mt-0.5">
              {activeSkin.vitaminDMinutes !== null ? `${activeSkin.vitaminDMinutes} min` : 'Sub-threshold'}
            </div>
            <div className="text-[9px] text-slate-500">Dose rate {report.currentSedPerHour} SED/h</div>
          </div>

          <div className="bg-[#080f20] border border-slate-800/80 rounded-lg p-2">
            <div className="text-[9px] text-slate-400">Advisory Action</div>
            <div className={`text-xs font-bold mt-0.5 ${riskStyle.text}`}>
              {report.currentUvIndex >= 8
                ? 'Seek Shade 10–16h'
                : report.currentUvIndex >= 6
                ? 'SPF 50+ & UV Eyewear'
                : report.currentUvIndex >= 3
                ? 'Broad-Spectrum SPF 30'
                : 'Minimal UV Precaution'}
            </div>
            <div className="text-[9px] text-slate-500">Peak {report.peakProtectionWindow}</div>
          </div>
        </div>
      </div>

      {onExpand && (
        <button
          type="button"
          onClick={onExpand}
          className="w-full py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-xs font-mono text-amber-200 flex items-center justify-center gap-1.5 transition-colors"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>Full Solar Radiative Analysis</span>
        </button>
      )}
    </div>
  );
};
