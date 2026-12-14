import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  Zap,
  Maximize2,
  X,
  Download,
  Pause,
  Play,
  Crosshair,
  ShieldAlert,
  Layers,
  Filter,
  BarChart3,
  Clock,
} from 'lucide-react';
import { CurrentObservation, WeatherStation } from '../types/weather';
import { LightningPolarity, LightningStrike, triggerTextDownload } from '../utils/spatialExport';

export type LightningDensityWindow = '15m' | '1h' | '3h';
export type LightningPolarityFilter = 'ALL' | LightningPolarity;

interface LightningDensityModuleProps {
  station: WeatherStation;
  obs: CurrentObservation;
  strikes: LightningStrike[];
  stormCenter: [number, number];
  isStreaming: boolean;
  onToggleStreaming: () => void;
  densityEnabled: boolean;
  onToggleDensityOverlay: () => void;
  densityOpacity: number;
  onChangeDensityOpacity: (val: number) => void;
  showPerimeterRings: boolean;
  onTogglePerimeterRings: () => void;
  polarityFilter: LightningPolarityFilter;
  onChangePolarityFilter: (f: LightningPolarityFilter) => void;
  densityWindow: LightningDensityWindow;
  onChangeDensityWindow: (w: LightningDensityWindow) => void;
  onFocusCoordinate: (lat: number, lon: number, zoom?: number) => void;
  variant: 'compact' | 'expanded';
  onExpand?: () => void;
  onClose?: () => void;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeLightningMetrics(
  station: WeatherStation,
  strikes: LightningStrike[],
  densityWindow: LightningDensityWindow
) {
  const windowMultiplier = densityWindow === '15m' ? 1 : densityWindow === '1h' ? 3.4 : 8.6;
  const windowHours = densityWindow === '15m' ? 0.25 : densityWindow === '1h' ? 1 : 3;

  let cgNeg = 0;
  let cgPos = 0;
  let ic = 0;
  let maxPeakKa = 0;
  let closestCgKm: number | null = null;
  let closestCgStrike: LightningStrike | null = null;
  let recent60s = 0;

  const enriched: Array<LightningStrike & { distKm: number }> = [];
  for (const s of strikes) {
    const distKm = Number(haversineKm(station.lat, station.lon, s.lat, s.lon).toFixed(1));
    if (s.polarity === 'CG-') cgNeg++;
    else if (s.polarity === 'CG+') cgPos++;
    else ic++;

    if (Math.abs(s.peakCurrentKa) > Math.abs(maxPeakKa)) {
      maxPeakKa = s.peakCurrentKa;
    }
    if (s.polarity !== 'IC' && (closestCgKm === null || distKm < closestCgKm)) {
      closestCgKm = distKm;
      closestCgStrike = s;
    }
    if (s.ageSeconds <= 60) {
      recent60s++;
    }
    enriched.push({ ...s, distKm });
  }

  const totalCount = Math.round(strikes.length * windowMultiplier);
  const scaledCgNeg = Math.round(cgNeg * windowMultiplier);
  const scaledCgPos = Math.round(cgPos * windowMultiplier);
  const scaledIc = Math.round(ic * windowMultiplier);
  const cgTotal = scaledCgNeg + scaledCgPos;

  const flashRatePerMin = Number((strikes.length / 9).toFixed(1));
  const cgRatePerMin = Number(((cgNeg + cgPos) / 9).toFixed(1));

  // Terminal domain ~50km radius (~7854 km2 = 78.54 x 100 km2); core storm density is concentrated in ~650 km2
  const effectiveHotspotArea100Km2 = 6.5;
  const peakDensityPer100Km2Hr = Number(
    ((cgTotal * 0.58) / (effectiveHotspotArea100Km2 * windowHours)).toFixed(1)
  );
  const terminalDensityPer100Km2Hr = Number(
    (cgTotal / (28.2 * windowHours)).toFixed(1)
  );

  // Build 6 two-and-a-half-minute time bins (from -15m -> Now)
  const binLabels = ['-15m', '-12.5m', '-10m', '-7.5m', '-5m', 'Now'];
  const timelineBins = binLabels.map((label, idx) => {
    const minAge = (5 - idx) * 90;
    const maxAge = minAge + 90;
    const inBin = strikes.filter((s) => s.ageSeconds >= minAge && s.ageSeconds < maxAge);
    const binNeg = inBin.filter((s) => s.polarity === 'CG-').length;
    const binPos = inBin.filter((s) => s.polarity === 'CG+').length;
    const binIc = inBin.filter((s) => s.polarity === 'IC').length;
    const binTotal = binNeg + binPos + binIc;
    return {
      label,
      cgNeg: binNeg,
      cgPos: binPos,
      ic: binIc,
      ratePerMin: Number((binTotal / 1.5).toFixed(1)),
    };
  });

  // Cluster density summary by cellLabel
  const clusterMap = new Map<string, { label: string; count: number; posCount: number; maxKa: number; lat: number; lon: number }>();
  enriched.forEach((s) => {
    const existing = clusterMap.get(s.cellLabel) || {
      label: s.cellLabel,
      count: 0,
      posCount: 0,
      maxKa: 0,
      lat: s.lat,
      lon: s.lon,
    };
    existing.count += 1;
    if (s.polarity === 'CG+') existing.posCount += 1;
    if (Math.abs(s.peakCurrentKa) > Math.abs(existing.maxKa)) existing.maxKa = s.peakCurrentKa;
    clusterMap.set(s.cellLabel, existing);
  });

  const cellHotspots = Array.from(clusterMap.values())
    .map((c) => ({
      ...c,
      scaledCount: Math.round(c.count * windowMultiplier),
      densityPer100Km2Hr: Number(((c.count * windowMultiplier) / (3.8 * windowHours)).toFixed(1)),
    }))
    .sort((a, b) => b.densityPer100Km2Hr - a.densityPer100Km2Hr);

  let threatLevel: 'ALL CLEAR' | 'VICINITY ADVISORY' | 'TERMINAL ALERT' | 'RAMP GROUND STOP' = 'ALL CLEAR';
  let threatClass = 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300';
  if (closestCgKm !== null) {
    if (closestCgKm <= 8) {
      threatLevel = 'RAMP GROUND STOP';
      threatClass = 'bg-rose-500/20 border-rose-500/60 text-rose-200';
    } else if (closestCgKm <= 15) {
      threatLevel = 'TERMINAL ALERT';
      threatClass = 'bg-amber-500/20 border-amber-500/60 text-amber-200';
    } else if (closestCgKm <= 30) {
      threatLevel = 'VICINITY ADVISORY';
      threatClass = 'bg-sky-500/20 border-sky-500/50 text-sky-200';
    }
  }

  return {
    enriched,
    totalCount,
    scaledCgNeg,
    scaledCgPos,
    scaledIc,
    cgTotal,
    recent60s,
    flashRatePerMin,
    cgRatePerMin,
    maxPeakKa,
    closestCgKm,
    closestCgStrike,
    peakDensityPer100Km2Hr,
    terminalDensityPer100Km2Hr,
    timelineBins,
    cellHotspots,
    threatLevel,
    threatClass,
  };
}

export interface HourlyStrikeBin {
  hourUtc: number;
  hourLabel: string;
  fullRangeLabel: string;
  cgNeg: number;
  cgPos: number;
  ic: number;
  total: number;
  filteredTotal: number;
  frequencyPerMin: number;
  peakCurrentKa: number;
  isCurrentHour: boolean;
}

export interface CurrentAmplitudeBin {
  bandLabel: string;
  rangeDesc: string;
  cgNeg: number;
  cgPos: number;
  ic: number;
  total: number;
  sharePct: number;
}

export function computeHourlyStrikeDistribution(
  station: WeatherStation,
  obs: CurrentObservation,
  strikes: LightningStrike[],
  polarityFilter: LightningPolarityFilter,
  densityWindow: LightningDensityWindow
) {
  const currentUtcHour = new Date().getUTCHours();
  const solarOffsetHours = station.lon / 15;
  const stationSeed = station.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  let liveNeg = 0;
  let livePos = 0;
  let liveIc = 0;
  let liveMaxKa = 0;
  for (const s of strikes) {
    if (s.polarity === 'CG-') liveNeg++;
    else if (s.polarity === 'CG+') livePos++;
    else liveIc++;
    if (Math.abs(s.peakCurrentKa) > Math.abs(liveMaxKa)) {
      liveMaxKa = s.peakCurrentKa;
    }
  }

  // Scale current 9-15m operational sample to current 1-hour volume baseline
  const curHourScale = 3.4;
  const curNeg = Math.max(1, Math.round(liveNeg * curHourScale));
  const curPos = Math.round(livePos * curHourScale);
  const curIc = Math.round(liveIc * curHourScale);
  const curTotal = Math.max(12, curNeg + curPos + curIc);

  const obsIntensity = Math.max(
    0.55,
    Math.min(1.65, 0.7 + obs.precipRateMmH * 0.04 + (obs.cloudCoverPercent / 100) * 0.45)
  );

  const hourlyBins: HourlyStrikeBin[] = [];

  for (let idx = 0; idx < 24; idx++) {
    const hoursAgo = 23 - idx;
    const hourUtc = (currentUtcHour - hoursAgo + 24) % 24;
    const localHour = (hourUtc + solarOffsetHours + 24) % 24;
    const isCurrentHour = hoursAgo === 0;

    let cgNeg: number;
    let cgPos: number;
    let ic: number;

    if (isCurrentHour) {
      cgNeg = curNeg;
      cgPos = curPos;
      ic = curIc;
    } else {
      const hRaw = Math.sin((stationSeed + hourUtc * 17) * 12.9898) * 43758.5453;
      const variance = 0.8 + (hRaw - Math.floor(hRaw)) * 0.42;

      // Late-afternoon convective maximum (~16:30 LT) + nocturnal MCS secondary wave (~22:00 LT)
      const diurnal =
        0.24 +
        0.74 * Math.exp(-Math.pow((localHour - 16.5) / 4.1, 2)) +
        0.22 * Math.exp(-Math.pow((localHour - 22.0) / 3.1, 2));

      // Incoming mesoscale storm ramp over past 4 hours leading into current active sector
      const stormBlend = hoursAgo <= 4 ? Math.exp(-hoursAgo * 0.46) : 0;
      const hourlyTotal = Math.max(
        4,
        Math.round((curTotal * 0.72 * diurnal * obsIntensity + curTotal * 0.55 * stormBlend) * variance)
      );

      const posShare = Math.min(0.22, 0.08 + stormBlend * 0.06 + (diurnal < 0.5 ? 0.04 : 0));
      const negShare = 0.34 + stormBlend * 0.05;
      cgPos = Math.max(0, Math.round(hourlyTotal * posShare));
      cgNeg = Math.max(1, Math.round(hourlyTotal * negShare));
      ic = Math.max(1, hourlyTotal - cgPos - cgNeg);
    }

    const total = cgNeg + cgPos + ic;
    const filteredTotal =
      polarityFilter === 'CG-'
        ? cgNeg
        : polarityFilter === 'CG+'
        ? cgPos
        : polarityFilter === 'IC'
        ? ic
        : total;

    const hourStr = String(hourUtc).padStart(2, '0');
    // Peak sustained frequency (/min) during active convective core bursts within that hour
    const burstFactor = isCurrentHour ? 1.45 : 1.28;
    const frequencyPerMin = Number(((filteredTotal / 60) * burstFactor).toFixed(2));
    const peakCurrentKa = isCurrentHour
      ? Number(Math.abs(liveMaxKa).toFixed(1))
      : Number((34 + Math.min(68, total * 0.48)).toFixed(1));

    hourlyBins.push({
      hourUtc,
      hourLabel: isCurrentHour ? `${hourStr}Z*` : `${hourStr}Z`,
      fullRangeLabel: isCurrentHour ? `${hourStr}:00 UTC (Current)` : `${hourStr}:00–${hourStr}:59 UTC`,
      cgNeg: polarityFilter === 'ALL' || polarityFilter === 'CG-' ? cgNeg : 0,
      cgPos: polarityFilter === 'ALL' || polarityFilter === 'CG+' ? cgPos : 0,
      ic: polarityFilter === 'ALL' || polarityFilter === 'IC' ? ic : 0,
      total,
      filteredTotal,
      frequencyPerMin,
      peakCurrentKa,
      isCurrentHour,
    });
  }

  const total24h = hourlyBins.reduce((acc, b) => acc + b.filteredTotal, 0);
  const meanFrequencyPerMin = Number(
    (hourlyBins.reduce((acc, b) => acc + b.frequencyPerMin, 0) / Math.max(1, hourlyBins.length)).toFixed(2)
  );
  const peakHourBin = hourlyBins.reduce(
    (best, cur) => (cur.filteredTotal > best.filteredTotal ? cur : best),
    hourlyBins[0]
  );

  // Peak-current (|kA|) frequency distribution brackets across active strikes
  const windowMult = densityWindow === '15m' ? 1 : densityWindow === '1h' ? 3.4 : 8.6;
  const kABuckets = [
    { bandLabel: '<15 kA', rangeDesc: 'Weak / IC', min: 0, max: 15 },
    { bandLabel: '15–30 kA', rangeDesc: 'Moderate CG', min: 15, max: 30 },
    { bandLabel: '30–50 kA', rangeDesc: 'Strong CG', min: 30, max: 50 },
    { bandLabel: '50–75 kA', rangeDesc: 'Severe CG', min: 50, max: 75 },
    { bandLabel: '75+ kA', rangeDesc: 'Extreme +CG', min: 75, max: 999 },
  ];

  const relevantStrikes =
    polarityFilter === 'ALL' ? strikes : strikes.filter((s) => s.polarity === polarityFilter);
  const relevantTotalScaled = Math.max(1, Math.round(relevantStrikes.length * windowMult));

  const amplitudeBins: CurrentAmplitudeBin[] = kABuckets.map((b) => {
    const inBand = relevantStrikes.filter((s) => {
      const absKa = Math.abs(s.peakCurrentKa);
      return absKa >= b.min && absKa < b.max;
    });
    const cgNeg = Math.round(inBand.filter((s) => s.polarity === 'CG-').length * windowMult);
    const cgPos = Math.round(inBand.filter((s) => s.polarity === 'CG+').length * windowMult);
    const ic = Math.round(inBand.filter((s) => s.polarity === 'IC').length * windowMult);
    const total = cgNeg + cgPos + ic;
    return {
      bandLabel: b.bandLabel,
      rangeDesc: b.rangeDesc,
      cgNeg,
      cgPos,
      ic,
      total,
      sharePct: Math.round((total / relevantTotalScaled) * 100),
    };
  });

  return {
    hourlyBins,
    total24h,
    meanFrequencyPerMin,
    peakHourBin,
    amplitudeBins,
  };
}

export const LightningDensityModule: React.FC<LightningDensityModuleProps> = ({
  station,
  obs,
  strikes,
  stormCenter,
  isStreaming,
  onToggleStreaming,
  densityEnabled,
  onToggleDensityOverlay,
  densityOpacity,
  onChangeDensityOpacity,
  showPerimeterRings,
  onTogglePerimeterRings,
  polarityFilter,
  onChangePolarityFilter,
  densityWindow,
  onChangeDensityWindow,
  onFocusCoordinate,
  variant,
  onExpand,
  onClose,
}) => {
  const [sortBy, setSortBy] = useState<'recent' | 'current' | 'distance'>('recent');
  const [distributionView, setDistributionView] = useState<'24h' | '12h' | 'ka'>('24h');

  const metrics = useMemo(
    () => computeLightningMetrics(station, strikes, densityWindow),
    [station, strikes, densityWindow]
  );

  const distribution = useMemo(
    () =>
      computeHourlyStrikeDistribution(
        station,
        obs,
        strikes,
        polarityFilter,
        densityWindow
      ),
    [station, obs, strikes, polarityFilter, densityWindow]
  );

  const visibleHourlyBins = useMemo(
    () => (distributionView === '12h' ? distribution.hourlyBins.slice(12) : distribution.hourlyBins),
    [distribution.hourlyBins, distributionView]
  );

  const visibleStrikes = useMemo(() => {
    const filtered =
      polarityFilter === 'ALL'
        ? metrics.enriched
        : metrics.enriched.filter((s) => s.polarity === polarityFilter);

    const copy = [...filtered];
    if (sortBy === 'current') {
      copy.sort((a, b) => Math.abs(b.peakCurrentKa) - Math.abs(a.peakCurrentKa));
    } else if (sortBy === 'distance') {
      copy.sort((a, b) => a.distKm - b.distKm);
    } else {
      copy.sort((a, b) => a.ageSeconds - b.ageSeconds);
    }
    return copy;
  }, [metrics.enriched, polarityFilter, sortBy]);

  const handleExportStrikesCsv = () => {
    const header = 'strike_id,timestamp_utc,polarity,peak_current_ka,distance_km,lat,lon,altitude_km,age_sec,cell_label';
    const rows = visibleStrikes.map(
      (s) =>
        `${s.id},${s.timestampUtc},${s.polarity},${s.peakCurrentKa},${s.distKm},${s.lat},${s.lon},${s.altitudeKm},${s.ageSeconds},"${s.cellLabel}"`
    );
    triggerTextDownload(
      `${station.icao}_lightning_strikes_${densityWindow}.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
  };

  if (variant === 'compact') {
    const totalRaw = Math.max(1, metrics.scaledCgNeg + metrics.scaledCgPos + metrics.scaledIc);
    const negPct = Math.round((metrics.scaledCgNeg / totalRaw) * 100);
    const posPct = Math.round((metrics.scaledCgPos / totalRaw) * 100);
    const icPct = Math.max(0, 100 - negPct - posPct);

    return (
      <div className="bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-amber-300 font-semibold">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>GLM Lightning Counter</span>
          </div>
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 flex items-center gap-1 whitespace-nowrap"
            >
              <span>Density HUD</span>
              <Maximize2 className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-baseline justify-between gap-2 tabular-nums">
          <div>
            <span className="text-2xl font-bold font-mono text-white">{metrics.totalCount}</span>
            <span className="text-[10px] font-mono text-slate-400 ml-1.5">
              strokes ({densityWindow})
            </span>
          </div>
          <span className="text-[11px] font-mono font-bold text-amber-300">
            {metrics.flashRatePerMin} / min
          </span>
        </div>

        {/* Polarity distribution bar */}
        <div className="space-y-1">
          <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-slate-900">
            <div style={{ width: `${negPct}%` }} className="bg-amber-400" title={`-CG: ${negPct}%`} />
            <div style={{ width: `${posPct}%` }} className="bg-rose-500" title={`+CG: ${posPct}%`} />
            <div style={{ width: `${icPct}%` }} className="bg-sky-400" title={`IC: ${icPct}%`} />
          </div>
          <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 tabular-nums">
            <span>-CG {metrics.scaledCgNeg}</span>
            <span className="text-rose-300">+CG {metrics.scaledCgPos}</span>
            <span className="text-sky-300">IC {metrics.scaledIc}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono tabular-nums">
          <div className="bg-[#060c18] border border-slate-800/80 rounded px-2 py-1">
            <span className="text-slate-500 block text-[9px]">Peak Density</span>
            <span className="text-cyan-300 font-semibold">
              {metrics.peakDensityPer100Km2Hr} /100km²h
            </span>
          </div>
          <div className="bg-[#060c18] border border-slate-800/80 rounded px-2 py-1">
            <span className="text-slate-500 block text-[9px]">Closest CG</span>
            <span className="text-amber-300 font-semibold">
              {metrics.closestCgKm !== null ? `${metrics.closestCgKm} km` : '>50 km'}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 tabular-nums pt-0.5">
          <span>24h Peak: {distribution.peakHourBin?.hourLabel.replace('*', '')}</span>
          <span className="text-cyan-300 font-semibold">{distribution.peakHourBin?.frequencyPerMin} /min peak</span>
        </div>

        <div className={`px-2 py-1 rounded border text-[9px] font-mono font-bold text-center ${metrics.threatClass}`}>
          {metrics.threatLevel}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#080f20]/96 border border-slate-700/80 rounded-2xl p-4 shadow-2xl backdrop-blur-xl text-xs space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Zap className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-white font-mono uppercase tracking-wider truncate">
              Lightning Stroke Density &amp; Counter
            </h3>
            <p className="text-[10px] font-mono text-slate-400 truncate tabular-nums">
              {station.icao} · {station.city} · {obs.conditionText} · Storm EVELYN Sector
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleStreaming}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
              isStreaming
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title={isStreaming ? 'Pause Live GLM Stream' : 'Resume Live GLM Stream'}
          >
            {isStreaming ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{isStreaming ? 'Live Pulse' : 'Paused'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportStrikesCsv}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 transition-colors"
            title="Export Filtered Strikes CSV"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-white transition-colors"
              title="Close Lightning HUD"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Threat Alert Status + Overlay Controls Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center bg-[#060a14] border border-slate-800/80 rounded-xl p-2.5">
        <div className="sm:col-span-5 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className={`inline-block px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${metrics.threatClass}`}>
              {metrics.threatLevel}
            </div>
            <div className="text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
              Nearest CG: {metrics.closestCgKm !== null ? `${metrics.closestCgKm} km (${metrics.closestCgStrike?.peakCurrentKa} kA)` : 'None within 50 km'}
            </div>
          </div>
        </div>

        <div className="sm:col-span-7 flex flex-wrap items-center justify-start sm:justify-end gap-1.5">
          {/* Density Window Tabs */}
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[10px] font-mono">
            {(['15m', '1h', '3h'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onChangeDensityWindow(w)}
                className={`px-2 py-0.5 rounded transition-colors ${
                  densityWindow === w
                    ? 'bg-amber-500/25 text-amber-200 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {w}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleDensityOverlay}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
              densityEnabled
                ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Density Map: {densityEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={onTogglePerimeterRings}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-semibold transition-colors whitespace-nowrap ${
              showPerimeterRings
                ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            8/15/30km Rings
          </button>
        </div>

        {/* Opacity Slider + Quick Focus Buttons */}
        <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-800/70">
          <div className="flex items-center gap-2 flex-1 min-w-[180px]">
            <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
              Heatmap Intensity
            </span>
            <input
              type="range"
              min={20}
              max={100}
              value={densityOpacity}
              onChange={(e) => onChangeDensityOpacity(Number(e.target.value))}
              aria-label="Lightning density heatmap opacity"
              className="flex-1 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
            />
            <span className="text-[10px] font-mono text-amber-300 tabular-nums w-8 text-right">
              {densityOpacity}%
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] font-mono">
            <span className="w-20 h-2 rounded bg-gradient-to-r from-sky-500 via-amber-400 via-rose-500 to-fuchsia-400 inline-block" />
            <span className="text-slate-400">Low → Extreme /100km²</span>
            <button
              type="button"
              onClick={() => onFocusCoordinate(stormCenter[0], stormCenter[1], 7)}
              className="ml-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-300 flex items-center gap-1 whitespace-nowrap"
              title="Focus Storm Core Density Hotspot"
            >
              <Crosshair className="w-3 h-3" />
              <span>Storm Core</span>
            </button>
          </div>
        </div>
      </div>

      {/* Real-Time Strike Counter KPI Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-2.5 space-y-0.5">
          <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
            Total Strokes ({densityWindow})
          </div>
          <div className="text-xl font-bold font-mono text-white tabular-nums">
            {metrics.totalCount}
          </div>
          <div className="text-[10px] font-mono text-emerald-400 tabular-nums">
            +{metrics.recent60s} in last 60s
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-2.5 space-y-0.5">
          <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
            Live Flash Rate
          </div>
          <div className="text-xl font-bold font-mono text-amber-300 tabular-nums">
            {metrics.flashRatePerMin} <span className="text-[10px] text-slate-400 font-normal">/min</span>
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            CG Rate: {metrics.cgRatePerMin}/min
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-2.5 space-y-0.5">
          <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
            Peak Stroke Density
          </div>
          <div className="text-xl font-bold font-mono text-rose-400 tabular-nums">
            {metrics.peakDensityPer100Km2Hr}
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            strokes / 100 km²·hr
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-2.5 space-y-0.5">
          <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
            Polarity Split &amp; Max kA
          </div>
          <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums">
            {metrics.maxPeakKa > 0 ? `+${metrics.maxPeakKa}` : metrics.maxPeakKa} <span className="text-[10px] text-slate-400 font-normal">kA</span>
          </div>
          <div className="text-[10px] font-mono text-slate-300 tabular-nums">
            -{metrics.scaledCgNeg} · +{metrics.scaledCgPos} · IC {metrics.scaledIc}
          </div>
        </div>
      </div>

      {/* 15-Minute Stroke Rate & Polarity Chart + Cell Hotspots */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-7 bg-[#060a14] border border-slate-800/80 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-300">
            <span className="font-bold uppercase tracking-wider">Stroke Rate Timeline (Last 15m)</span>
            <div className="flex items-center gap-2 text-[9px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-amber-400 inline-block" />-CG
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" />+CG
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-sky-400 inline-block" />IC
              </span>
            </div>
          </div>

          <div className="h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={metrics.timelineBins} margin={{ top: 6, right: 6, left: -22, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#060a14',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontFamily: 'JetBrains Mono',
                  }}
                />
                <Bar dataKey="cgNeg" stackId="a" fill="#facc15" name="-CG Strokes" />
                <Bar dataKey="cgPos" stackId="a" fill="#f43f5e" name="+CG Strokes" />
                <Bar dataKey="ic" stackId="a" fill="#38bdf8" radius={[3, 3, 0, 0]} name="IC Flashes" />
                <Line
                  type="monotone"
                  dataKey="ratePerMin"
                  stroke="#22d3ee"
                  strokeWidth={2}
                  dot={{ r: 2.5, fill: '#22d3ee' }}
                  name="Rate (/min)"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Convective Hotspot Density Breakdown */}
        <div className="md:col-span-5 bg-[#060a14] border border-slate-800/80 rounded-xl p-3 space-y-2">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-300">
            Sector Density Hotspots
          </div>
          <div className="space-y-1.5">
            {metrics.cellHotspots.map((cell) => (
              <button
                key={cell.label}
                type="button"
                onClick={() => onFocusCoordinate(cell.lat, cell.lon, 8)}
                className="w-full text-left bg-[#0b1324] hover:bg-slate-900 border border-slate-800/80 hover:border-amber-500/50 rounded-lg p-2 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="font-bold text-white truncate">{cell.label}</span>
                  <span className="text-amber-300 font-bold tabular-nums shrink-0">
                    {cell.densityPer100Km2Hr} /100km²h
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 tabular-nums">
                  <span>{cell.scaledCount} strokes ({cell.posCount} +CG)</span>
                  <span>Peak {cell.maxKa > 0 ? `+${cell.maxKa}` : cell.maxKa} kA</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Dedicated Strike Frequency & Hourly Distribution Chart */}
      <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
          <div className="flex items-center gap-2 min-w-0">
            {distributionView === 'ka' ? (
              <BarChart3 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            ) : (
              <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-white truncate">
                {distributionView === 'ka'
                  ? 'Strike Frequency by Peak Current (kA)'
                  : `Strike Frequency & ${distributionView === '12h' ? '12-Hour' : '24-Hour'} Hourly Distribution`}
              </div>
              <div className="text-[9px] font-mono text-slate-400 tabular-nums truncate">
                24h Total: {distribution.total24h} · Peak Hour: {distribution.peakHourBin?.hourLabel.replace('*', '')} ({distribution.peakHourBin?.filteredTotal}/hr · {distribution.peakHourBin?.frequencyPerMin}/min) · Mean: {distribution.meanFrequencyPerMin}/min
              </div>
            </div>
          </div>

          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[10px] font-mono shrink-0">
            {(
              [
                { id: '24h', label: '24h Hourly' },
                { id: '12h', label: '12h Focus' },
                { id: 'ka', label: 'kA Frequency' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDistributionView(tab.id)}
                className={`px-2 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                  distributionView === tab.id
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary Metrics & Legend Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] font-mono text-slate-400 tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-amber-400 inline-block" />
              <span>-CG</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" />
              <span>+CG</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-sky-400 inline-block" />
              <span>IC</span>
            </span>
            {distributionView !== 'ka' && (
              <span className="flex items-center gap-1 text-cyan-300">
                <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
                <span>Strike Freq (/min)</span>
              </span>
            )}
          </div>
          <span className="text-slate-400">
            Filter: <strong className="text-slate-200">{polarityFilter}</strong>
            {distributionView !== 'ka' && ' · * Current UTC Hour'}
          </span>
        </div>

        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {distributionView === 'ka' ? (
              <ComposedChart
                data={distribution.amplitudeBins}
                margin={{ top: 8, right: 10, left: -18, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="bandLabel"
                  stroke="#64748b"
                  tick={{ fill: '#cbd5e1', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="count"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="pct"
                  orientation="right"
                  stroke="#22d3ee"
                  tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  domain={[0, 100]}
                  unit="%"
                  width={36}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const item = payload[0].payload as CurrentAmplitudeBin;
                    return (
                      <div className="bg-[#060a14]/95 border border-slate-700 rounded-lg p-2 shadow-xl text-[10px] font-mono tabular-nums space-y-1">
                        <div className="font-bold text-white border-b border-slate-800 pb-0.5">
                          {item.bandLabel} · {item.rangeDesc}
                        </div>
                        <div className="flex justify-between gap-4 text-amber-300">
                          <span>-CG Strokes:</span>
                          <span>{item.cgNeg}</span>
                        </div>
                        <div className="flex justify-between gap-4 text-rose-300">
                          <span>+CG Strokes:</span>
                          <span>{item.cgPos}</span>
                        </div>
                        <div className="flex justify-between gap-4 text-sky-300">
                          <span>IC Flashes:</span>
                          <span>{item.ic}</span>
                        </div>
                        <div className="flex justify-between gap-4 text-cyan-300 border-t border-slate-800 pt-0.5 font-bold">
                          <span>Total ({densityWindow}):</span>
                          <span>{item.total} ({item.sharePct}%)</span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar yAxisId="count" dataKey="cgNeg" stackId="ka" fill="#facc15" name="-CG" />
                <Bar yAxisId="count" dataKey="cgPos" stackId="ka" fill="#f43f5e" name="+CG" />
                <Bar yAxisId="count" dataKey="ic" stackId="ka" fill="#38bdf8" radius={[3, 3, 0, 0]} name="IC" />
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="sharePct"
                  stroke="#22d3ee"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#22d3ee' }}
                  name="Share (%)"
                />
              </ComposedChart>
            ) : (
              <ComposedChart
                data={visibleHourlyBins}
                margin={{ top: 8, right: 6, left: -20, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="hourLabel"
                  stroke="#64748b"
                  interval={distributionView === '24h' ? 2 : 1}
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="strokes"
                  stroke="#64748b"
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="freq"
                  orientation="right"
                  stroke="#22d3ee"
                  tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  width={36}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const item = payload[0].payload as HourlyStrikeBin;
                    const posPct = item.total > 0 ? Math.round((item.cgPos / item.total) * 100) : 0;
                    return (
                      <div className="bg-[#060a14]/95 border border-slate-700 rounded-lg p-2 shadow-xl text-[10px] font-mono tabular-nums space-y-1 min-w-[180px]">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-0.5">
                          <span className="font-bold text-white">{item.fullRangeLabel}</span>
                        </div>
                        <div className="flex justify-between text-cyan-300 font-bold">
                          <span>Strike Frequency:</span>
                          <span>{item.frequencyPerMin} /min</span>
                        </div>
                        <div className="flex justify-between text-slate-200">
                          <span>Hourly Strokes:</span>
                          <span>{item.filteredTotal} /hr</span>
                        </div>
                        <div className="flex justify-between text-amber-300">
                          <span>-CG / +CG / IC:</span>
                          <span>{item.cgNeg} / {item.cgPos} / {item.ic}</span>
                        </div>
                        <div className="flex justify-between text-slate-400">
                          <span>+CG Share · Max kA:</span>
                          <span>{posPct}% · {item.peakCurrentKa} kA</span>
                        </div>
                      </div>
                    );
                  }}
                />
                <ReferenceLine
                  yAxisId="freq"
                  y={distribution.meanFrequencyPerMin}
                  stroke="#06b6d4"
                  strokeDasharray="4 4"
                  strokeOpacity={0.6}
                />
                <Bar yAxisId="strokes" dataKey="cgNeg" stackId="hr" fill="#facc15" name="-CG Strokes" />
                <Bar yAxisId="strokes" dataKey="cgPos" stackId="hr" fill="#f43f5e" name="+CG Strokes" />
                <Bar yAxisId="strokes" dataKey="ic" stackId="hr" fill="#38bdf8" radius={[2, 2, 0, 0]} name="IC Flashes" />
                <Line
                  yAxisId="freq"
                  type="monotone"
                  dataKey="frequencyPerMin"
                  stroke="#22d3ee"
                  strokeWidth={2}
                  dot={{ r: 2, fill: '#22d3ee' }}
                  activeDot={{ r: 4, fill: '#22d3ee', stroke: '#ffffff', strokeWidth: 1.5 }}
                  name="Frequency (/min)"
                />
              </ComposedChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      {/* Filterable Live Strike Log */}
      <div className="bg-[#060a14] border border-slate-800/80 rounded-xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold">
            <Filter className="w-3 h-3 text-cyan-400" />
            <span>Live Strike Telemetry Log ({visibleStrikes.length})</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
            {(['ALL', 'CG-', 'CG+', 'IC'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onChangePolarityFilter(f)}
                className={`px-2 py-0.5 rounded border transition-colors ${
                  polarityFilter === f
                    ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-200 font-bold'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {f}
              </button>
            ))}

            <select
              aria-label="Sort lightning strikes"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'current' | 'distance')}
              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-200 focus:outline-none"
            >
              <option value="recent">Sort: Most Recent</option>
              <option value="current">Sort: Peak kA</option>
              <option value="distance">Sort: Nearest km</option>
            </select>
          </div>
        </div>

        <div className="max-h-36 overflow-y-auto overflow-x-auto">
          <table className="w-full text-left text-[10px] font-mono border-collapse tabular-nums">
            <thead className="sticky top-0 bg-[#060a14] text-slate-500 border-b border-slate-800">
              <tr>
                <th className="py-1.5 px-2">ID</th>
                <th className="py-1.5 px-2">UTC</th>
                <th className="py-1.5 px-2">TYPE</th>
                <th className="py-1.5 px-2">PEAK kA</th>
                <th className="py-1.5 px-2">DIST</th>
                <th className="py-1.5 px-2">SECTOR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {visibleStrikes.slice(0, 14).map((strike) => (
                <tr
                  key={strike.id}
                  onClick={() => onFocusCoordinate(strike.lat, strike.lon, 9)}
                  className="hover:bg-slate-900/80 cursor-pointer transition-colors"
                  title="Click to center map on strike coordinates"
                >
                  <td className="py-1.5 px-2 font-bold text-slate-200">{strike.id}</td>
                  <td className="py-1.5 px-2 text-slate-400">{strike.timestampUtc}</td>
                  <td className="py-1.5 px-2">
                    <span
                      className={`font-bold ${
                        strike.polarity === 'CG+'
                          ? 'text-rose-400'
                          : strike.polarity === 'CG-'
                          ? 'text-amber-300'
                          : 'text-sky-300'
                      }`}
                    >
                      {strike.polarity}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 font-semibold text-white">
                    {strike.peakCurrentKa > 0 ? `+${strike.peakCurrentKa}` : strike.peakCurrentKa} kA
                  </td>
                  <td className="py-1.5 px-2 text-cyan-300">{strike.distKm} km</td>
                  <td className="py-1.5 px-2 text-slate-400 truncate max-w-[110px]">{strike.cellLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
