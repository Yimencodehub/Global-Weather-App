import React, { useState, useMemo } from 'react';
import {
  Wind,
  CloudRain,
  Thermometer,
  Cloud,
  Gauge,
  Satellite,
  Zap,
  Sparkles,
  Waves,
  Eye,
  Sun,
  CloudSun,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  AlertTriangle,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Send,
  Bot,
  X,
  SlidersHorizontal,
  Activity,
  Database,
  Copy,
  Check,
} from 'lucide-react';
import {
  WeatherStation,
  UnitSystem,
  CurrentObservation,
  HourlyForecast,
  DailyForecast,
  EarlyWarningAlert,
  ViewMode,
} from '../types/weather';
import { formatTemp, formatWind, formatPressure } from '../utils/metCalculations';
import { WindRoseChart } from './WindRoseChart';
import { AtmosphericDispersionPanel } from './AtmosphericDispersionPanel';
import { ClimateAnomalyChart } from './ClimateAnomalyChart';
import { SolarUvOzoneTracker } from './SolarUvOzoneTracker';
import { LightningDensityModule } from './LightningDensityModule';
import type { LightningStrike } from '../utils/spatialExport';

export type BlendLayerKey =
  | 'wind'
  | 'rainfall'
  | 'temperature'
  | 'clouds'
  | 'pressure'
  | 'satellite'
  | 'lightning'
  | 'airQuality'
  | 'waves'
  | 'visibility';

export interface BlendLayerState {
  enabled: boolean;
  opacity: number; // 0 to 100
}

export type AtmosphericBlendMap = Record<BlendLayerKey, BlendLayerState>;

export const DEFAULT_ATMOSPHERIC_BLEND: AtmosphericBlendMap = {
  wind: { enabled: true, opacity: 85 },
  rainfall: { enabled: true, opacity: 80 },
  temperature: { enabled: false, opacity: 60 },
  clouds: { enabled: true, opacity: 75 },
  pressure: { enabled: false, opacity: 60 },
  satellite: { enabled: false, opacity: 72 },
  lightning: { enabled: true, opacity: 100 },
  airQuality: { enabled: true, opacity: 70 },
  waves: { enabled: false, opacity: 60 },
  visibility: { enabled: false, opacity: 50 },
};

const LAYER_META: {
  key: BlendLayerKey;
  label: string;
  icon: React.FC<{ className?: string }>;
  accent: string;
}[] = [
  { key: 'wind', label: 'Wind', icon: Wind, accent: 'text-cyan-400' },
  { key: 'rainfall', label: 'Rainfall', icon: CloudRain, accent: 'text-sky-400' },
  { key: 'temperature', label: 'Temperature', icon: Thermometer, accent: 'text-amber-400' },
  { key: 'clouds', label: 'Clouds', icon: Cloud, accent: 'text-slate-200' },
  { key: 'pressure', label: 'Pressure', icon: Gauge, accent: 'text-indigo-400' },
  { key: 'satellite', label: 'Satellite', icon: Satellite, accent: 'text-teal-400' },
  { key: 'lightning', label: 'Lightning', icon: Zap, accent: 'text-yellow-400' },
  { key: 'airQuality', label: 'Air Quality', icon: Activity, accent: 'text-purple-400' },
  { key: 'waves', label: 'Waves', icon: Waves, accent: 'text-blue-400' },
  { key: 'visibility', label: 'Visibility', icon: Eye, accent: 'text-emerald-400' },
];

export const AtmosphericLayerBlender: React.FC<{
  layers: AtmosphericBlendMap;
  onChangeLayer: (key: BlendLayerKey, patch: Partial<BlendLayerState>) => void;
  onApplyPreset?: (preset: 'storm' | 'aviation' | 'marine' | 'reset') => void;
  onClose?: () => void;
}> = ({ layers, onChangeLayer, onApplyPreset, onClose }) => {
  return (
    <div className="w-60 bg-[#080f20]/95 border border-slate-700/80 rounded-2xl p-3 shadow-2xl backdrop-blur-xl text-xs font-sans space-y-2">
      <div className="flex items-center justify-between border-b border-slate-800/90 pb-2">
        <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-slate-200">
          <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
          <span>Layers</span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-slate-800"
            title="Collapse Layers"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {LAYER_META.map((item) => {
          const Icon = item.icon;
          const st = layers[item.key];
          return (
            <div key={item.key} className="space-y-1 py-0.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onChangeLayer(item.key, { enabled: !st.enabled })}
                  className="flex items-center gap-2 text-left min-w-0 flex-1 group"
                >
                  <span
                    className={`w-2 h-2 rounded-full transition-colors ${
                      st.enabled ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.8)]' : 'bg-slate-700'
                    }`}
                  />
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${st.enabled ? item.accent : 'text-slate-500'}`} />
                  <span className={`truncate text-[11px] ${st.enabled ? 'text-slate-100 font-medium' : 'text-slate-500'}`}>
                    {item.label}
                  </span>
                </button>
                <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0 w-8 text-right">
                  {st.opacity}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={st.opacity}
                onChange={(e) =>
                  onChangeLayer(item.key, { opacity: Number(e.target.value), enabled: true })
                }
                aria-label={`${item.label} opacity`}
                className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>
          );
        })}
      </div>

      {onApplyPreset && (
        <div className="pt-2 border-t border-slate-800/90 space-y-1">
          <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
            Ops Layer Presets
          </div>
          <div className="grid grid-cols-4 gap-1 font-mono text-[9px]">
            {(
              [
                { id: 'storm', label: 'Storm' },
                { id: 'aviation', label: 'Flight' },
                { id: 'marine', label: 'Marine' },
                { id: 'reset', label: 'Reset' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onApplyPreset(p.id)}
                className="py-1 rounded bg-[#050914] hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/60 text-slate-300 hover:text-cyan-300 transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface RadialGaugeItem {
  label: string;
  valueText: string;
  unitText: string;
  subText: string;
  pct: number;
  strokeColor: string;
}

export const RadialKpiGaugeStrip: React.FC<{
  obs: CurrentObservation;
  unit: UnitSystem;
}> = ({ obs, unit }) => {
  const windVal = unit === 'metric' ? Math.round(obs.windSpeedKmh) : Math.round(obs.windSpeedKmh * 0.621371);
  const gustVal = unit === 'metric' ? Math.round(obs.windGustKmh) : Math.round(obs.windGustKmh * 0.621371);
  const windUnit = unit === 'metric' ? 'km/h' : 'mph';

  const gauges: RadialGaugeItem[] = [
    {
      label: 'WIND',
      valueText: String(windVal),
      unitText: windUnit,
      subText: `${obs.windCardinal} · Gusts ${gustVal}`,
      pct: Math.min(100, (obs.windSpeedKmh / 100) * 100),
      strokeColor: '#22d3ee',
    },
    {
      label: 'RAINFALL',
      valueText: obs.precipRateMmH.toFixed(1),
      unitText: 'mm/h',
      subText: `24h: ${obs.precipAccum24hMm.toFixed(1)} mm`,
      pct: Math.min(100, Math.max(8, (obs.precipRateMmH / 30) * 100)),
      strokeColor: '#38bdf8',
    },
    {
      label: 'PRESSURE',
      valueText: Math.round(obs.pressureHpa).toString(),
      unitText: 'hPa',
      subText: obs.pressureTendency.charAt(0).toUpperCase() + obs.pressureTendency.slice(1),
      pct: Math.min(100, Math.max(10, ((obs.pressureHpa - 960) / 85) * 100)),
      strokeColor: '#2dd4bf',
    },
    {
      label: 'HUMIDITY',
      valueText: `${Math.round(obs.relativeHumidity)}%`,
      unitText: 'RH',
      subText: `Dew ${formatTemp(obs.dewPointC, unit)}`,
      pct: Math.min(100, obs.relativeHumidity),
      strokeColor: '#3b82f6',
    },
    {
      label: 'UV INDEX',
      valueText: String(obs.uvIndex),
      unitText: obs.uvIndex >= 8 ? 'Very High' : obs.uvIndex >= 6 ? 'High' : obs.uvIndex >= 3 ? 'Moderate' : 'Low',
      subText: `${obs.solarRadiationWm2} W/m²`,
      pct: Math.min(100, (obs.uvIndex / 12) * 100),
      strokeColor: '#a855f7',
    },
    {
      label: 'VISIBILITY',
      valueText: obs.visibilityKm.toFixed(0),
      unitText: 'km',
      subText: obs.visibilityKm >= 10 ? 'Excellent' : obs.visibilityKm >= 5 ? 'Moderate' : 'Restricted',
      pct: Math.min(100, (obs.visibilityKm / 20) * 100),
      strokeColor: '#10b981',
    },
  ];

  const radius = 23;
  const circumference = 2 * Math.PI * radius;
  const arcLen = circumference * 0.75; // 270 deg gauge sweep

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
      {gauges.map((g) => {
        const dashOffset = arcLen * (1 - g.pct / 100);
        return (
          <div
            key={g.label}
            className="bg-[#080f20]/95 border border-slate-800/90 hover:border-slate-700 rounded-xl px-2.5 py-1.5 flex items-center gap-2.5 shadow-lg backdrop-blur"
          >
            <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 60 60" className="w-12 h-12 -rotate-[225deg]">
                <circle
                  cx="30"
                  cy="30"
                  r={radius}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="4.5"
                  strokeDasharray={`${arcLen} ${circumference}`}
                  strokeLinecap="round"
                />
                <circle
                  cx="30"
                  cy="30"
                  r={radius}
                  fill="none"
                  stroke={g.strokeColor}
                  strokeWidth="4.5"
                  strokeDasharray={`${arcLen} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-xs font-bold font-mono text-white tabular-nums leading-none">
                  {g.valueText}
                </span>
                <span className="text-[8px] font-mono text-slate-400 mt-0.5 leading-none">
                  {g.unitText}
                </span>
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400">
                {g.label}
              </div>
              <div className="text-[10px] font-mono text-slate-200 truncate tabular-nums mt-0.5">
                {g.subText}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const TimelinePlaybackDock: React.FC<{
  timelineOffsetHours: number;
  onChangeOffset: (hrs: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  mode: 'Now' | 'Forecast' | 'History';
  onChangeMode: (m: 'Now' | 'Forecast' | 'History') => void;
  speed: number;
  onCycleSpeed: () => void;
}> = ({
  timelineOffsetHours,
  onChangeOffset,
  isPlaying,
  onTogglePlay,
  mode,
  onChangeMode,
  speed,
  onCycleSpeed,
}) => {
  const { targetTime, ticks } = useMemo(() => {
    const baseMs = Date.now();
    const d = new Date(baseMs + timelineOffsetHours * 3600 * 1000);
    const axisOffsets = [-12, -6, 0, 6, 12, 18, 24];
    const axisLabels = axisOffsets.map((h) => ({
      offset: h,
      label: new Date(baseMs + h * 3600 * 1000).toISOString().slice(11, 16),
    }));
    return {
      targetTime: d.toISOString().slice(11, 16) + ' UTC',
      ticks: axisLabels,
    };
  }, [timelineOffsetHours]);

  return (
    <div className="bg-[#080f20]/95 border border-slate-800/90 rounded-xl px-3 py-2 shadow-xl backdrop-blur space-y-2">
      {/* Row 1: Playback Controls + Synoptic Time Axis Scrubber */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mr-1 hidden sm:inline">
            Time Control
          </span>
          <button
            type="button"
            onClick={() => onChangeOffset(Math.max(-12, timelineOffsetHours - 1))}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800"
            title="Step Back 1h"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="p-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white shadow-sm"
            title={isPlaying ? 'Pause Timeline Simulation' : 'Play Timeline Simulation'}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onChangeOffset(Math.min(24, timelineOffsetHours + 1))}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800"
            title="Step Forward 1h"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onCycleSpeed}
            className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-mono text-cyan-300 tabular-nums"
          >
            {speed}x
          </button>

          <div className="hidden sm:flex items-center bg-[#050914] border border-slate-800 rounded-lg p-0.5 ml-1 text-[10px] font-mono">
            {(['History', 'Now', 'Forecast'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  onChangeMode(m);
                  if (m === 'Now') onChangeOffset(0);
                  if (m === 'History') onChangeOffset(-6);
                  if (m === 'Forecast') onChangeOffset(6);
                }}
                className={`px-2 py-0.5 rounded transition-colors ${
                  mode === m
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Scrubber + Synoptic Hour Ticks */}
        <div className="flex-1 min-w-[200px] flex flex-col gap-0.5">
          <div className="flex items-center gap-2.5">
            <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">-12h</span>
            <input
              type="range"
              min={-12}
              max={24}
              step={1}
              value={timelineOffsetHours}
              onChange={(e) => {
                const v = Number(e.target.value);
                onChangeOffset(v);
                onChangeMode(v === 0 ? 'Now' : v < 0 ? 'History' : 'Forecast');
              }}
              aria-label="Timeline Scrubber"
              className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
            />
            <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">+24h</span>
            <span className="px-2 py-0.5 rounded bg-cyan-950 border border-cyan-500/60 text-cyan-300 font-mono text-[10px] font-bold tabular-nums shrink-0">
              {timelineOffsetHours === 0
                ? `LIVE · ${targetTime}`
                : `${timelineOffsetHours > 0 ? `+${timelineOffsetHours}` : timelineOffsetHours}h · ${targetTime}`}
            </span>
          </div>
          <div className="hidden md:flex items-center justify-between px-7 pr-28 text-[9px] font-mono text-slate-500 tabular-nums">
            {ticks.map((tk) => (
              <button
                key={tk.offset}
                type="button"
                onClick={() => {
                  onChangeOffset(tk.offset);
                  onChangeMode(tk.offset === 0 ? 'Now' : tk.offset < 0 ? 'History' : 'Forecast');
                }}
                className={`hover:text-cyan-300 transition-colors ${
                  timelineOffsetHours === tk.offset ? 'text-cyan-400 font-bold' : ''
                }`}
              >
                {tk.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: Always-Visible 4-Scale Meteorological Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pt-1.5 border-t border-slate-800/70 text-[9px] font-mono text-slate-400">
        <div className="flex items-center gap-2">
          <span className="text-slate-300 font-semibold">Wind (km/h)</span>
          <div className="w-20 sm:w-24 h-1.5 rounded bg-gradient-to-r from-sky-400 via-emerald-400 via-amber-400 to-rose-500" />
          <span className="tabular-nums">0 · 20 · 55 · 100</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-slate-300 font-semibold">Rain (mm/h)</span>
          <div className="w-20 sm:w-24 h-1.5 rounded bg-gradient-to-r from-cyan-400 via-lime-400 via-amber-500 to-fuchsia-500" />
          <span className="tabular-nums">0 · 4 · 16 · 32</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-slate-300 font-semibold">Temp (°C)</span>
          <div className="w-20 sm:w-24 h-1.5 rounded bg-gradient-to-r from-indigo-500 via-cyan-400 via-amber-300 to-red-500" />
          <span className="tabular-nums">-30 · 0 · 20 · 40</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-slate-300 font-semibold">Pressure (hPa)</span>
          <div className="w-20 sm:w-24 h-1.5 rounded bg-gradient-to-r from-indigo-500 via-cyan-400 to-amber-400" />
          <span className="tabular-nums">970 · 1005 · 1045</span>
        </div>
      </div>
    </div>
  );
};

export const ForecastAnalyticsDock: React.FC<{
  station: WeatherStation;
  obs: CurrentObservation;
  hourly: HourlyForecast[];
  daily: DailyForecast[];
  alerts: EarlyWarningAlert[];
  unit: UnitSystem;
  timelineOffsetHours?: number;
  onSwitchView?: (view: ViewMode) => void;
  onOpenAiAssistant?: () => void;
  onOpenWindRose?: () => void;
  onOpenDispersion?: () => void;
  onOpenClimate?: () => void;
  onOpenUvOzone?: () => void;
  onOpenSkewTGenerator?: () => void;
  onOpenLightning?: () => void;
  lightningStrikes?: LightningStrike[];
  stormCenter?: [number, number];
  capeJkg?: number;
  cinJkg?: number;
  liftedIndexC?: number;
  lclM?: number;
  onClose?: () => void;
  isMobileDrawer?: boolean;
}> = ({
  station,
  obs,
  hourly,
  daily,
  alerts,
  unit,
  timelineOffsetHours = 0,
  onSwitchView,
  onOpenAiAssistant,
  onOpenWindRose,
  onOpenDispersion,
  onOpenClimate,
  onOpenUvOzone,
  onOpenSkewTGenerator,
  onOpenLightning,
  lightningStrikes = [],
  stormCenter = [station.lat - 1.65, station.lon + 4.85],
  capeJkg = 1420,
  cinJkg = -28,
  liftedIndexC = -4.2,
  lclM = 950,
  onClose,
  isMobileDrawer = false,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const toggleSection = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const tenDays = daily.slice(0, 10);
  const minGlobal = Math.min(...tenDays.map((d) => d.tempMinC), 5);
  const maxGlobal = Math.max(...tenDays.map((d) => d.tempMaxC), 32);
  const spanGlobal = Math.max(1, maxGlobal - minGlobal);

  // Build SVG Pressure Trend polyline from hourly data
  const pressSlice = hourly.slice(0, 12);
  const pVals = pressSlice.map((h) => h.pressureHpa || obs.pressureHpa);
  const pMin = Math.min(...pVals, 980);
  const pMax = Math.max(...pVals, 1040);
  const pSpan = Math.max(1, pMax - pMin);
  const pressurePoints = pVals
    .map((p, idx) => {
      const x = 28 + (idx / Math.max(1, pVals.length - 1)) * 190;
      const y = 44 - ((p - pMin) / pSpan) * 36;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const CurCondIcon = obs.conditionText.toLowerCase().includes('rain') || obs.conditionText.toLowerCase().includes('storm')
    ? CloudRain
    : obs.conditionText.toLowerCase().includes('cloud')
    ? CloudSun
    : Sun;

  return (
    <aside
      className={
        isMobileDrawer
          ? 'w-80 max-w-[88vw] bg-[#080f20] border-l border-slate-700 h-full overflow-y-auto p-3 space-y-3 text-slate-200 shrink-0 shadow-2xl'
          : 'w-76 xl:w-80 bg-[#080f20] border-l border-slate-800/90 h-full overflow-y-auto p-3 space-y-3 text-slate-200 shrink-0 hidden lg:block'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-cyan-400 font-bold">
            Forecast Analytics
          </div>
          <div className="text-xs font-semibold text-white truncate max-w-44">
            {station.city}, {station.country}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {onOpenAiAssistant && (
            <button
              type="button"
              onClick={onOpenAiAssistant}
              className="px-2 py-1 rounded-lg bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-500/50 text-cyan-300 text-[10px] font-mono flex items-center gap-1 transition-colors"
            >
              <Sparkles className="w-3 h-3" />
              <span>AI Brief</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title="Close Analytics"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 1. Current Conditions */}
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2">
        <button
          type="button"
          onClick={() => toggleSection('current')}
          className="w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400 hover:text-slate-200"
        >
          <span>Current Conditions</span>
          {collapsed.current ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
        {!collapsed.current && (
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CurCondIcon className="w-6 h-6 text-sky-400 shrink-0" />
                <span className="text-3xl font-bold font-mono text-white tabular-nums">
                  {formatTemp(obs.temperatureC, unit)}
                </span>
              </div>
              <div className="text-[11px] text-cyan-300 mt-1 truncate max-w-36">{obs.conditionText}</div>
              <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                Feels like {formatTemp(obs.feelsLikeC, unit)}
              </div>
            </div>
            <div className="text-right text-[10px] font-mono space-y-1 tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Humidity</span>
                <span className="text-white font-semibold">{obs.relativeHumidity}%</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Wind</span>
                <span className="text-white font-semibold">{formatWind(obs.windSpeedKmh, unit)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Pressure</span>
                <span className="text-white font-semibold">{formatPressure(obs.pressureHpa, unit)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Visibility</span>
                <span className="text-white font-semibold">{obs.visibilityKm.toFixed(0)} km</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Hourly Forecast Strip */}
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2">
        <button
          type="button"
          onClick={() => toggleSection('hourly')}
          className="w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400 hover:text-slate-200"
        >
          <span>Hourly Forecast</span>
          <div className="flex items-center gap-1.5">
            <span className="text-cyan-400">Next 6h</span>
            {collapsed.hourly ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </div>
        </button>
        {!collapsed.hourly && (
          <div className="grid grid-cols-6 gap-1 text-center font-mono">
            {hourly.slice(0, 6).map((h, i) => {
              const cond = h.condition.toLowerCase();
              const WeatherIcon = cond.includes('rain') || cond.includes('storm')
                ? CloudRain
                : cond.includes('cloud')
                ? CloudSun
                : Sun;
              return (
                <div
                  key={h.time + i}
                  className="bg-[#060c18] border border-slate-800/70 rounded-lg py-1.5 px-1 flex flex-col items-center gap-1"
                >
                  <span className="text-[9px] text-slate-400 tabular-nums">
                    {i === 0 ? 'Now' : h.time.slice(0, 5)}
                  </span>
                  <WeatherIcon
                    className={`w-3.5 h-3.5 ${
                      WeatherIcon === CloudRain
                        ? 'text-sky-400'
                        : WeatherIcon === CloudSun
                        ? 'text-amber-300'
                        : 'text-amber-400'
                    }`}
                  />
                  <span className="text-[11px] font-bold text-white tabular-nums">
                    {Math.round(unit === 'metric' ? h.tempC : (h.tempC * 9) / 5 + 32)}°
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2B. Dynamic Wind Rose Frequency Distribution */}
      <WindRoseChart
        station={station}
        obs={obs}
        hourly={hourly}
        daily={daily}
        unit={unit}
        timelineOffsetHours={timelineOffsetHours}
        variant="compact"
        onExpand={onOpenWindRose}
      />

      {/* 2C. Atmospheric Dispersion & Gaussian Plume Model */}
      <AtmosphericDispersionPanel
        station={station}
        obs={obs}
        unit={unit}
        variant="compact"
        onExpand={onOpenDispersion}
      />

      {/* 2D. Climate Anomalies & ERA5 Trends */}
      <ClimateAnomalyChart
        station={station}
        unit={unit}
        variant="compact"
        onExpand={onOpenClimate}
      />

      {/* 2E. Solar UV Index & Radiation Dosage Forecast */}
      <SolarUvOzoneTracker
        station={station}
        obs={obs}
        hourly={hourly}
        timelineOffsetHours={timelineOffsetHours}
        variant="compact"
        onExpand={onOpenUvOzone}
      />

      {/* 2E-B. Real-Time GLM Lightning Strike Counter */}
      <LightningDensityModule
        station={station}
        obs={obs}
        strikes={lightningStrikes}
        stormCenter={stormCenter}
        isStreaming={true}
        onToggleStreaming={() => {}}
        densityEnabled={true}
        onToggleDensityOverlay={() => {}}
        densityOpacity={85}
        onChangeDensityOpacity={() => {}}
        showPerimeterRings={false}
        onTogglePerimeterRings={() => {}}
        polarityFilter="ALL"
        onChangePolarityFilter={() => {}}
        densityWindow="15m"
        onChangeDensityWindow={() => {}}
        onFocusCoordinate={() => {}}
        variant="compact"
        onExpand={onOpenLightning}
      />

      {/* 2F. Skew-T Log-P Thermodynamic Diagram & CAPE Launcher */}
      {onOpenSkewTGenerator && (
        <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
            <span className="flex items-center gap-1.5 text-cyan-300 font-semibold">
              <Activity className="w-3.5 h-3.5 text-cyan-400" />
              Upper-Air CAPE &amp; Parcel
            </span>
            <span
              className={`font-bold tabular-nums ${
                capeJkg >= 1500 ? 'text-rose-400' : capeJkg >= 500 ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              {capeJkg} J/kg
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums text-center">
            <div className="bg-[#060c18] border border-slate-800/80 rounded py-1 px-1">
              <span className="text-slate-500 block text-[9px]">CIN</span>
              <span className="text-cyan-300 font-semibold">{cinJkg}</span>
            </div>
            <div className="bg-[#060c18] border border-slate-800/80 rounded py-1 px-1">
              <span className="text-slate-500 block text-[9px]">LI</span>
              <span className="text-amber-300 font-semibold">{liftedIndexC}°C</span>
            </div>
            <div className="bg-[#060c18] border border-slate-800/80 rounded py-1 px-1">
              <span className="text-slate-500 block text-[9px]">LCL</span>
              <span className="text-slate-200 font-semibold">{lclM} m</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSkewTGenerator}
            className="w-full py-1.5 rounded-lg bg-cyan-950/70 hover:bg-cyan-600 border border-cyan-500/60 text-[10px] font-mono font-semibold text-cyan-200 hover:text-white transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Open Skew-T Generator</span>
          </button>
        </div>
      )}

      {/* 3. 10-Day Forecast Range Bars */}
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
          <button
            type="button"
            onClick={() => toggleSection('tenDay')}
            className="flex items-center gap-1.5 hover:text-slate-200"
          >
            <span>10-Day Forecast</span>
            {collapsed.tenDay ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
          {(onOpenSkewTGenerator || onSwitchView) && (
            <button
              type="button"
              onClick={() =>
                onOpenSkewTGenerator ? onOpenSkewTGenerator() : onSwitchView?.('forecast')
              }
              className="text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5"
            >
              <span>Skew-T</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          )}
        </div>
        {!collapsed.tenDay && (
          <div className="space-y-1.5 text-[11px] font-mono tabular-nums">
            {tenDays.map((d, idx) => {
              const leftPct = ((d.tempMinC - minGlobal) / spanGlobal) * 100;
              const widthPct = Math.max(12, ((d.tempMaxC - d.tempMinC) / spanGlobal) * 100);
              const lo = Math.round(unit === 'metric' ? d.tempMinC : (d.tempMinC * 9) / 5 + 32);
              const hi = Math.round(unit === 'metric' ? d.tempMaxC : (d.tempMaxC * 9) / 5 + 32);
              const cLower = d.condition.toLowerCase();
              const DayIcon = cLower.includes('rain') || cLower.includes('storm') || cLower.includes('shower')
                ? CloudRain
                : cLower.includes('cloud')
                ? CloudSun
                : Sun;
              return (
                <div key={d.date} className="flex items-center gap-1.5">
                  <span className="w-9 text-slate-300 shrink-0 text-[10px]">
                    {idx === 0 ? 'Today' : d.dayName.slice(0, 3)}
                  </span>
                  <DayIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      DayIcon === CloudRain
                        ? 'text-sky-400'
                        : DayIcon === CloudSun
                        ? 'text-amber-300'
                        : 'text-amber-400'
                    }`}
                  />
                  <span className="w-6 text-right text-slate-400 shrink-0 text-[10px]">{lo}°</span>
                  <div className="flex-1 h-1.5 bg-slate-800 rounded-full relative overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-amber-400"
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    />
                  </div>
                  <span className="w-6 text-slate-100 font-semibold shrink-0 text-[10px] text-right">{hi}°</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Air Quality Index & Sparkline */}
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Air Quality Index
          </span>
          <span className="text-[10px] font-mono text-slate-400 tabular-nums">
            PM2.5 · {obs.aqi.pm25} µg/m³
          </span>
        </div>
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-2xl font-bold font-mono text-emerald-400 tabular-nums leading-none">
              {obs.aqi.index}
            </div>
            <div className="text-[11px] font-semibold text-emerald-300 mt-1">{obs.aqi.category}</div>
          </div>
          <svg viewBox="0 0 120 34" className="w-28 h-8">
            <polyline
              fill="none"
              stroke="#10b981"
              strokeWidth="2"
              points="0,24 18,20 36,22 54,14 72,18 90,10 108,16 120,12"
            />
          </svg>
        </div>
      </div>

      {/* 5. Pressure Trend Chart with Axis Ticks */}
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
          <span>Pressure Trend (hPa)</span>
          <span className="text-cyan-300 tabular-nums">{obs.pressureHpa.toFixed(1)} hPa</span>
        </div>
        <svg viewBox="0 0 225 60" className="w-full h-14">
          {/* Y-axis scale ticks */}
          <text x="2" y="12" fill="#64748b" fontSize="7" fontFamily="monospace">1040</text>
          <text x="2" y="28" fill="#64748b" fontSize="7" fontFamily="monospace">1010</text>
          <text x="5" y="44" fill="#64748b" fontSize="7" fontFamily="monospace">980</text>
          <line x1="28" y1="10" x2="220" y2="10" stroke="#1e293b" strokeDasharray="3,3" />
          <line x1="28" y1="26" x2="220" y2="26" stroke="#1e293b" strokeDasharray="3,3" />
          <line x1="28" y1="42" x2="220" y2="42" stroke="#1e293b" strokeDasharray="3,3" />
          <polyline
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
            points={pressurePoints || '28,24 220,24'}
          />
          {/* X-axis time ticks */}
          <text x="28" y="56" fill="#64748b" fontSize="7" fontFamily="monospace">00:00</text>
          <text x="76" y="56" fill="#64748b" fontSize="7" fontFamily="monospace">06:00</text>
          <text x="124" y="56" fill="#64748b" fontSize="7" fontFamily="monospace">12:00</text>
          <text x="172" y="56" fill="#64748b" fontSize="7" fontFamily="monospace">18:00</text>
        </svg>
      </div>

      {/* 6. Active Storm Alerts */}
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
          <span>Storm Alerts</span>
          <span className="text-rose-400 font-bold tabular-nums">{alerts.length} Active</span>
        </div>
        <div className="space-y-1.5">
          {alerts.slice(0, 3).map((al) => (
            <button
              key={al.id}
              type="button"
              onClick={() => onSwitchView?.('alerts')}
              className="w-full text-left bg-[#060c18] hover:bg-slate-900 border border-slate-800/80 rounded-lg p-2 flex items-center justify-between gap-2 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 ${
                    al.severity === 'Emergency'
                      ? 'text-rose-400'
                      : al.severity === 'Warning'
                      ? 'text-amber-400'
                      : 'text-cyan-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-white truncate">{al.event}</div>
                  <div className="text-[10px] text-slate-400 truncate">{al.areaDesc}</div>
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </button>
          ))}
        </div>
        {onSwitchView && (
          <button
            type="button"
            onClick={() => onSwitchView('alerts')}
            className="w-full py-1.5 rounded-lg bg-[#060c18] hover:bg-slate-800 border border-slate-800 hover:border-rose-500/50 text-[10px] font-mono text-slate-300 hover:text-white transition-colors"
          >
            View All Alerts ({alerts.length})
          </button>
        )}
      </div>
    </aside>
  );
};

export const AiAssistantQuickCard: React.FC<{
  station: WeatherStation;
  obs: CurrentObservation;
  alerts: EarlyWarningAlert[];
  unit: UnitSystem;
  onClose: () => void;
  onOpenFullAi: () => void;
}> = ({ station, obs, alerts, unit, onClose, onOpenFullAi }) => {
  const [prompt, setPrompt] = useState('');
  const [reply, setReply] = useState<string | null>(null);
  const [showSources, setShowSources] = useState(false);
  const [copied, setCopied] = useState(false);

  const hour = new Date().getUTCHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const answerQuestion = (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    const lower = q.toLowerCase();
    if (lower.includes('wind') || lower.includes('flight') || lower.includes('aviation')) {
      setReply(
        `${station.icao} surface flow is ${formatWind(obs.windSpeedKmh, unit)} from ${obs.windDirectionDeg}° (${obs.windCardinal}) with gusts to ${formatWind(obs.windGustKmh, unit)}. Cloud base ${obs.cloudBaseMeters}m; check terminal wind-shear bulletins.`
      );
    } else if (lower.includes('rain') || lower.includes('flood')) {
      setReply(
        `Observed rain rate at ${station.city}: ${obs.precipRateMmH.toFixed(1)} mm/h (24h accum ${obs.precipAccum24hMm.toFixed(1)} mm). Monitor low-lying drainage basins during peak storm bands.`
      );
    } else if (lower.includes('marine') || lower.includes('wave') || lower.includes('swell')) {
      setReply(
        `Offshore Sector under Storm EVELYN influence: significant wave height 4.8m–6.2m, swell period 11s ESE, steep wind-wave hazards across coastal shipping corridors.`
      );
    } else if (lower.includes('storm') || lower.includes('evelyn') || lower.includes('cyclone')) {
      setReply(
        `Tropical Storm EVELYN (Cat 1, 985 hPa, 85 mph sustained / 110 mph gusts) moving NE at 14 mph. ${alerts.length} regional CAP alert(s) active for outer rainbands.`
      );
    } else {
      setReply(
        `${station.city} outlook: ${obs.conditionText}, ${formatTemp(obs.temperatureC, unit)}, QNH ${formatPressure(obs.pressureHpa, unit)} (${obs.pressureTendency}), AQI ${obs.aqi.index} (${obs.aqi.category}).`
      );
    }
  };

  const handleAsk = (e: React.FormEvent) => {
    e.preventDefault();
    answerQuestion(prompt);
    setPrompt('');
  };

  const handleCopyBrief = () => {
    const brief = `${station.city} (${station.icao}): ${obs.conditionText}, ${formatTemp(obs.temperatureC, unit)}, Wind ${formatWind(obs.windSpeedKmh, unit)}, QNH ${formatPressure(obs.pressureHpa, unit)}, AQI ${obs.aqi.index} (${obs.aqi.category}).`;
    navigator.clipboard?.writeText(brief).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="w-80 bg-[#080f20]/95 border border-cyan-500/60 rounded-2xl p-3.5 shadow-2xl backdrop-blur-xl text-xs space-y-2.5">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2 text-sky-300 font-semibold">
          <Bot className="w-4 h-4 text-cyan-400" />
          <span>AI Assistant</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenFullAi}
            className="text-[10px] font-mono text-cyan-300 hover:text-white px-1.5 py-0.5 rounded bg-cyan-950/70 border border-cyan-700/50"
          >
            Full Console
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-slate-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div>
        <div className="text-sm font-semibold text-white">{greeting}, Ops Commander</div>
        <p className="text-slate-300 text-[11px] mt-0.5">
          Here's your operational weather summary for {station.city}:
        </p>
      </div>

      <ul className="space-y-1.5 text-[11px] text-slate-300 list-disc pl-4">
        <li>
          Elevated storm risk around Storm EVELYN sector &amp; {station.icao} ({obs.conditionText}).
        </li>
        <li>
          Surface wind {formatWind(obs.windSpeedKmh, unit)} @ {obs.windDirectionDeg}° · {alerts.length} CAP alert(s) active.
        </li>
        <li>
          Air quality is <strong className="text-emerald-400">{obs.aqi.category}</strong> (AQI {obs.aqi.index}, PM2.5 {obs.aqi.pm25} µg/m³).
        </li>
      </ul>

      {/* Quick Operational Chips */}
      <div className="flex flex-wrap gap-1">
        {['Storm Impact', 'Aviation Wind', 'Rain Risk', 'Marine Swell'].map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => answerQuestion(chip)}
            className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#050914] hover:bg-cyan-950/60 border border-slate-700/80 hover:border-cyan-500/60 text-slate-300 hover:text-cyan-200 transition-colors"
          >
            {chip}
          </button>
        ))}
      </div>

      {reply && (
        <div className="bg-cyan-950/50 border border-cyan-700/50 rounded-lg p-2 text-[11px] text-cyan-100 leading-relaxed">
          {reply}
        </div>
      )}

      <form onSubmit={handleAsk} className="flex items-center gap-1.5 bg-[#050914] border border-slate-700/80 rounded-lg px-2.5 py-1.5">
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask anything about weather..."
          className="bg-transparent border-none text-slate-100 placeholder-slate-500 outline-none text-[11px] flex-1 min-w-0"
        />
        <button
          type="submit"
          className="text-cyan-400 hover:text-cyan-300 p-1 rounded"
          title="Ask AI Assistant"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* Bottom Sources & Quick Action Strip */}
      <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-[10px] font-mono text-slate-400">
        <button
          type="button"
          onClick={() => setShowSources((s) => !s)}
          className="flex items-center gap-1 hover:text-cyan-300 transition-colors"
        >
          <Database className="w-3 h-3 text-cyan-400" />
          <span>Sources (4)</span>
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyBrief}
            className="flex items-center gap-1 hover:text-cyan-300 transition-colors"
            title="Copy operational weather briefing"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy Brief'}</span>
          </button>
        </div>
      </div>

      {showSources && (
        <div className="bg-[#050914] border border-slate-800 rounded-lg p-2 text-[10px] font-mono text-slate-400 space-y-0.5">
          <div className="text-cyan-300 font-semibold">Telemetry Ingestion Feeds:</div>
          <div>• WMO GTS FM-12 SYNOP / METAR ({station.icao})</div>
          <div>• GOES-16 ABI Multi-Spectral + GLM Lightning</div>
          <div>• NHC Tropical Cyclone Best Track + Cone</div>
          <div>• Open-Meteo / ERA5 Global Reanalysis</div>
        </div>
      )}
    </div>
  );
};
