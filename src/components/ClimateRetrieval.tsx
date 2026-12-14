import React, { useState, useEffect, useMemo } from 'react';
import { 
  Download, TrendingUp, Zap, Server, SlidersHorizontal, RotateCcw
} from 'lucide-react';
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
import { WeatherStation, UnitSystem } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { triggerTextDownload } from '../utils/spatialExport';
import { buildDecadalClimateSeries, DecadalClimatePoint } from '../utils/climateAnalytics';
import { ClimateAnomalyCalculator } from './ClimateAnomalyCalculator';
import { ClimateAudioAlertPanel } from './ClimateAudioAlertPanel';
import { ClimatologyComparisonModule } from './ClimatologyComparisonModule';

interface ClimateRetrievalProps {
  station: WeatherStation;
  unit: UnitSystem;
}

interface TelemetryStreamRecord {
  id: string;
  timestamp: string;
  station: string;
  sensorType: string;
  tps: number;
  latencyMs: number;
  status: 'ONLINE' | 'SYNCED' | 'WARNING';
}

interface LightningStrikeRecord {
  strikeId: string;
  timestamp: string;
  latLon: string;
  dischargeType: 'Cloud-to-Ground (CG)' | 'Intra-Cloud (IC)' | 'Positive CG (+CG)';
  strikeDensityKm2: number;
  flashRatePerMin: number;
  peakCurrentKa: number;
  severity: 'EXTREME' | 'HIGH' | 'MODERATE';
}

export const ClimateRetrieval: React.FC<ClimateRetrievalProps> = ({ station, unit }) => {
  const stations = MeteorologicalApiService.getStations();
  const [selectedStationId, setSelectedStationId] = useState(station.id);
  const [startDate, setStartDate] = useState('2017-01-01');
  const [endDate, setEndDate] = useState('2026-12-31');
  const [appliedRange, setAppliedRange] = useState<{ stationId: string; startYear: number; endYear: number }>({
    stationId: station.id,
    startYear: 2017,
    endYear: 2026,
  });
  const [chartViewMode, setChartViewMode] = useState<'combined' | 'temp' | 'precip'>('combined');
  const [showTrendline, setShowTrendline] = useState<boolean>(true);
  const [usePrecipPct, setUsePrecipPct] = useState<boolean>(false);
  const [isStreamActive, setIsStreamActive] = useState(true);
  const [currentTps, setCurrentTps] = useState(2450);
  const [currentLatency, setCurrentLatency] = useState(12.4);
  const [streamRecords, setStreamRecords] = useState<TelemetryStreamRecord[]>([
    { id: 'TX-9901', timestamp: '23:39:50 UTC', station: 'HAAA (Addis Ababa)', sensorType: 'SYNOP / METAR', tps: 2450, latencyMs: 12.1, status: 'ONLINE' },
    { id: 'TX-9902', timestamp: '23:39:52 UTC', station: 'KJFK (New York)', sensorType: 'NEXRAD Level II', tps: 2480, latencyMs: 13.5, status: 'SYNCED' },
    { id: 'TX-9903', timestamp: '23:39:54 UTC', station: 'EGLL (London Heathrow)', sensorType: 'WMO GTS Radiosonde', tps: 2435, latencyMs: 11.9, status: 'ONLINE' },
    { id: 'TX-9904', timestamp: '23:39:56 UTC', station: 'HAAB (Bole Int)', sensorType: 'ERA5 Reanalysis Grid', tps: 2510, latencyMs: 14.2, status: 'ONLINE' },
  ]);

  const [lightningRecords, setLightningRecords] = useState<LightningStrikeRecord[]>([
    { strikeId: 'LT-8810', timestamp: '23:44:02 UTC', latLon: '9.03°N, 38.74°E', dischargeType: 'Cloud-to-Ground (CG)', strikeDensityKm2: 14.8, flashRatePerMin: 124, peakCurrentKa: -54.2, severity: 'EXTREME' },
    { strikeId: 'LT-8811', timestamp: '23:44:05 UTC', latLon: '9.08°N, 38.81°E', dischargeType: 'Positive CG (+CG)', strikeDensityKm2: 18.2, flashRatePerMin: 156, peakCurrentKa: +82.5, severity: 'EXTREME' },
    { strikeId: 'LT-8812', timestamp: '23:44:09 UTC', latLon: '8.95°N, 38.65°E', dischargeType: 'Intra-Cloud (IC)', strikeDensityKm2: 8.4, flashRatePerMin: 88, peakCurrentKa: -28.1, severity: 'HIGH' },
    { strikeId: 'LT-8813', timestamp: '23:44:12 UTC', latLon: '9.12°N, 38.90°E', dischargeType: 'Cloud-to-Ground (CG)', strikeDensityKm2: 11.5, flashRatePerMin: 95, peakCurrentKa: -42.0, severity: 'HIGH' },
  ]);

  // Keep local station query synced when top-bar active station changes
  useEffect(() => {
    setSelectedStationId(station.id);
    setAppliedRange((prev) => ({ ...prev, stationId: station.id }));
  }, [station.id]);

  const queriedStation = useMemo(
    () => MeteorologicalApiService.getStationById(appliedRange.stationId) || station,
    [appliedRange.stationId, station]
  );

  const queriedObs = MeteorologicalApiService.getCurrentObservation(queriedStation.id);

  const decadalSummary = useMemo(
    () =>
      buildDecadalClimateSeries(
        queriedStation,
        queriedObs,
        appliedRange.startYear,
        appliedRange.endYear,
        unit
      ),
    [queriedStation, queriedObs, appliedRange.startYear, appliedRange.endYear, unit]
  );

  const trends = decadalSummary.series;
  const tempUnitLabel = unit === 'imperial' ? '°F' : '°C';
  const precipUnitLabel = unit === 'imperial' ? 'in' : 'mm';

  const handleApplyQuery = () => {
    const sy = Number.parseInt(startDate.slice(0, 4), 10) || 2017;
    const ey = Number.parseInt(endDate.slice(0, 4), 10) || 2026;
    setAppliedRange({
      stationId: selectedStationId,
      startYear: Math.max(2017, Math.min(2026, sy)),
      endYear: Math.max(2017, Math.min(2026, ey)),
    });
  };

  const handleResetDecade = () => {
    setStartDate('2017-01-01');
    setEndDate('2026-12-31');
    setAppliedRange({
      stationId: selectedStationId,
      startYear: 2017,
      endYear: 2026,
    });
  };

  // Real-time PostgreSQL stream & lightning strike telemetry simulation
  useEffect(() => {
    if (!isStreamActive) return;
    const interval = setInterval(() => {
      const randomTps = Math.floor(2350 + Math.random() * 350);
      const randomLat = Number((11.0 + Math.random() * 4.5).toFixed(1));
      setCurrentTps(randomTps);
      setCurrentLatency(randomLat);

      const nowStr = new Date().toISOString().slice(11, 19) + ' UTC';
      const newRec: TelemetryStreamRecord = {
        id: `TX-${Math.floor(1000 + Math.random() * 9000)}`,
        timestamp: nowStr,
        station: station.icao + ' · ' + station.city,
        sensorType: Math.random() > 0.5 ? 'PostgreSQL Timescale Ingest' : 'PostGIS Spatial Tile Sync',
        tps: randomTps,
        latencyMs: randomLat,
        status: randomLat > 14 ? 'WARNING' : 'ONLINE',
      };

      const strikeTypes: ('Cloud-to-Ground (CG)' | 'Intra-Cloud (IC)' | 'Positive CG (+CG)')[] = [
        'Cloud-to-Ground (CG)', 'Intra-Cloud (IC)', 'Positive CG (+CG)'
      ];
      const selectedType = strikeTypes[Math.floor(Math.random() * strikeTypes.length)];
      const density = Number((5.0 + Math.random() * 18.0).toFixed(1));
      const flashRate = Math.floor(40 + Math.random() * 130);
      const current = Number(((selectedType === 'Positive CG (+CG)' ? 1 : -1) * (20 + Math.random() * 70)).toFixed(1));

      const newLightning: LightningStrikeRecord = {
        strikeId: `LT-${Math.floor(8000 + Math.random() * 1000)}`,
        timestamp: nowStr,
        latLon: `${(station.lat + (Math.random() - 0.5) * 0.2).toFixed(2)}°N, ${(station.lon + (Math.random() - 0.5) * 0.2).toFixed(2)}°E`,
        dischargeType: selectedType,
        strikeDensityKm2: density,
        flashRatePerMin: flashRate,
        peakCurrentKa: current,
        severity: density > 14 ? 'EXTREME' : density > 9 ? 'HIGH' : 'MODERATE',
      };

      setStreamRecords((prev) => [newRec, ...prev.slice(0, 7)]);
      setLightningRecords((prev) => [newLightning, ...prev.slice(0, 7)]);
    }, 2500);

    return () => clearInterval(interval);
  }, [isStreamActive, station]);

  const handleExportCsv = () => {
    const header =
      'StationICAO,Year,Month,MeanTempC,BaselineTempC,TempAnomalyC,PrecipMm,BaselinePrecipMm,PrecipAnomalyMm,PrecipPctDeparture,SPI,DroughtCategory\n';
    const rows = trends
      .map(
        (t) =>
          `${queriedStation.icao},${t.year},${t.month},${t.meanTempC},${t.baselineTempC},${t.tempAnomalyC},${t.precipMm},${t.baselinePrecipMm},${t.precipAnomalyMm},${t.precipPctDeparture},${t.spi},"${t.droughtCategory}"`
      )
      .join('\n');
    triggerTextDownload(`ERA5_Decadal_Climate_Trends_${queriedStation.icao}.csv`, header + rows, 'text/csv');
  };

  const handleExportLightningCsv = () => {
    const header = 'StrikeID,Timestamp,LatLon,DischargeType,StrikeDensityKm2,FlashRatePerMin,PeakCurrentKa,Severity\n';
    const rows = lightningRecords.map(l => 
      `${l.strikeId},"${l.timestamp}","${l.latLon}","${l.dischargeType}",${l.strikeDensityKm2},${l.flashRatePerMin},${l.peakCurrentKa},${l.severity}`
    ).join('\n');
    triggerTextDownload(`Lightning_Discharge_Telemetry_${station.icao}.csv`, header + rows, 'text/csv');
  };

  const handleExportJson = () => {
    const payload = {
      stationId: queriedStation.id,
      icao: queriedStation.icao,
      city: queriedStation.city,
      retrievedAt: new Date().toISOString(),
      climatologicalBaseline: '1991-2020',
      warmingSlopePerDecade: decadalSummary.warmingSlopePerDecadeDisplay,
      unitSystem: unit,
      trends,
    };
    triggerTextDownload(
      `ERA5_Decadal_Climate_Trends_${queriedStation.icao}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  };

  return (
    <div className="flex-1 bg-[#070b14] overflow-y-auto p-3 sm:p-5 text-slate-200 space-y-5 sm:space-y-6">
      
      {/* ── TOP HEADER ── */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-cyan-400" />
              <span>Climate Telemetry Analytics &amp; ERA5 Trends</span>
            </h2>
            <span className="text-xs font-mono text-cyan-400 font-semibold">
              ERA5 1991–2020 Baseline · {queriedStation.icao}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 font-sans">
            ECMWF ERA5 Reanalysis &amp; Station Synoptic Archive — Historical Temperature Anomaly Charts, Decadal Precipitation Trends &amp; SPI Analysis
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 hover:bg-slate-800 text-cyan-400 px-3 py-1.5 rounded-lg text-xs font-mono transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 hover:bg-slate-800 text-sky-400 px-3 py-1.5 rounded-lg text-xs font-mono transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      {/* ── 1. QUERY & BASELINE FILTER BAR ── */}
      <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 sm:p-4 rounded-xl flex flex-wrap items-center gap-3 sm:gap-4 text-xs font-mono">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <span className="text-slate-400 shrink-0">STATION:</span>
          <select
            value={selectedStationId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedStationId(nextId);
              setAppliedRange((prev) => ({ ...prev, stationId: nextId }));
            }}
            className="flex-1 sm:flex-none min-w-0 min-h-[38px] bg-slate-900 border border-slate-700 text-white rounded px-2.5 py-1.5 focus:border-cyan-500 outline-none"
          >
            {stations.map((st) => (
              <option key={st.id} value={st.id}>
                {st.icao} · {st.city} ({st.country})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <span className="text-slate-400 shrink-0">RANGE FROM:</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="flex-1 sm:flex-none min-h-[38px] bg-slate-900 border border-slate-700 text-white rounded px-2 py-1.5 focus:border-cyan-500 outline-none"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <span className="text-slate-400 shrink-0">TO:</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="flex-1 sm:flex-none min-h-[38px] bg-slate-900 border border-slate-700 text-white rounded px-2 py-1.5 focus:border-cyan-500 outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto shrink-0">
          <button
            type="button"
            onClick={handleResetDecade}
            className="flex-1 sm:flex-none min-h-[38px] bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 px-3 py-1.5 rounded flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Full Decade</span>
          </button>
          <button
            type="button"
            onClick={handleApplyQuery}
            className="flex-1 sm:flex-none min-h-[38px] bg-cyan-600 hover:bg-cyan-500 text-white px-4 py-1.5 rounded font-bold transition-colors whitespace-nowrap shrink-0"
          >
            Query ERA5 Dataset
          </button>
        </div>
      </div>

      {/* ── 2. KPI TILES (STATION & DECADE-CALIBRATED) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
        <div className="bg-[#0b1324] border border-slate-800/80 p-4 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">
            Latest Thermal Anomaly ({trends[trends.length - 1]?.year})
          </span>
          <div className={`text-2xl font-bold font-mono mt-1 ${decadalSummary.latestTempAnomalyDisplay >= 0 ? 'text-rose-400' : 'text-sky-400'}`}>
            {decadalSummary.latestTempAnomalyDisplay >= 0 ? '+' : ''}
            {decadalSummary.latestTempAnomalyDisplay.toFixed(2)}{tempUnitLabel}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block font-mono">
            Linear rate: {decadalSummary.warmingSlopePerDecadeDisplay >= 0 ? '+' : ''}
            {decadalSummary.warmingSlopePerDecadeDisplay.toFixed(2)}{tempUnitLabel}/decade
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-4 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Standardized Precip Index (SPI)</span>
          <div className={`text-2xl font-bold font-mono mt-1 ${decadalSummary.latestSpi >= 0 ? 'text-cyan-400' : 'text-amber-400'}`}>
            {decadalSummary.latestSpi >= 0 ? '+' : ''}
            {decadalSummary.latestSpi.toFixed(2)}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block">
            {decadalSummary.latestDroughtCategory} · {decadalSummary.wetYearsCount} wet / {decadalSummary.dryYearsCount} dry yrs
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-4 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Precipitation Deviation</span>
          <div className={`text-2xl font-bold font-mono mt-1 ${decadalSummary.latestPrecipAnomalyDisplay >= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
            {decadalSummary.latestPrecipAnomalyDisplay >= 0 ? '+' : ''}
            {decadalSummary.latestPrecipAnomalyDisplay.toFixed(unit === 'imperial' ? 2 : 0)} {precipUnitLabel}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block font-mono">
            {decadalSummary.latestPrecipDisplay} {precipUnitLabel} vs {decadalSummary.latestBaselinePrecipDisplay} {precipUnitLabel} normal
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/80 p-4 rounded-xl">
          <span className="text-[11px] font-mono text-slate-400 block uppercase">Archive Synoptic Records</span>
          <div className="text-2xl font-bold font-mono text-white mt-1">
            {decadalSummary.recordCount.toLocaleString()}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block">
            {queriedStation.icao} · {trends[0]?.year}–{trends[trends.length - 1]?.year} ERA5 Series
          </span>
        </div>
      </div>

      {/* ── 3. DECADAL TEMPERATURE & PRECIPITATION ANOMALY TREND CHART (RECHARTS) ── */}
      <div className="bg-[#0b1324] border border-slate-800/80 p-3.5 sm:p-5 rounded-xl space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>
                Decadal Temperature &amp; Precipitation Anomaly Trend ({trends[0]?.year}–{trends[trends.length - 1]?.year})
              </span>
            </h3>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
              {queriedStation.icao} ({queriedStation.city}) · Departure from 1991–2020 Climatological Normal · Linear Slope:{' '}
              <span className="text-rose-300 font-semibold">
                {decadalSummary.warmingSlopePerDecadeDisplay >= 0 ? '+' : ''}
                {decadalSummary.warmingSlopePerDecadeDisplay.toFixed(2)}{tempUnitLabel}/dec
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            {/* Series Switcher */}
            <div className="flex items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5 max-w-full overflow-x-auto scrollbar-none">
              {(
                [
                  { id: 'combined', label: 'Combined ΔT + ΔP' },
                  { id: 'temp', label: 'Temp Anomaly' },
                  { id: 'precip', label: 'Precip & SPI' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChartViewMode(tab.id)}
                  className={`px-2.5 py-1.5 sm:py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    chartViewMode === tab.id
                      ? 'bg-cyan-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Linear Trendline Toggle */}
            <button
              type="button"
              onClick={() => setShowTrendline((v) => !v)}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                showTrendline
                  ? 'bg-rose-950/60 border-rose-500/60 text-rose-200 font-semibold'
                  : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Linear Trend</span>
            </button>

            {/* Precipitation % vs Absolute Deviation Toggle */}
            <button
              type="button"
              onClick={() => setUsePrecipPct((v) => !v)}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                usePrecipPct
                  ? 'bg-cyan-950/70 border-cyan-500/60 text-cyan-200 font-semibold'
                  : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {usePrecipPct ? 'Precip: % Departure' : `Precip: Δ${precipUnitLabel}`}
            </button>
          </div>
        </div>

        {/* Custom Inline Legend Row */}
        <div className="flex flex-wrap items-center gap-5 text-[11px] font-mono text-slate-300">
          {chartViewMode !== 'precip' && (
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-rose-500 inline-block" />
              <span>Temp Deviation (ΔT {tempUnitLabel})</span>
            </span>
          )}
          {chartViewMode !== 'precip' && showTrendline && (
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0 border-t-2 border-dashed border-amber-300 inline-block" />
              <span>OLS Warming Trendline</span>
            </span>
          )}
          {chartViewMode !== 'temp' && (
            <>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-cyan-500/80 inline-block rounded-xs" />
                <span>Wet Anomaly ({usePrecipPct ? '+%' : `+${precipUnitLabel}`})</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-amber-500/80 inline-block rounded-xs" />
                <span>Dry Deficit ({usePrecipPct ? '-%' : `-${precipUnitLabel}`})</span>
              </span>
            </>
          )}
          {chartViewMode === 'precip' && (
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-400 inline-block" />
              <span>Drought SPI Index</span>
            </span>
          )}
        </div>

        {/* Recharts Responsive ComposedChart */}
        <div className="w-full h-[250px] sm:h-[320px] bg-[#060a14] border border-slate-800 rounded-lg p-2 sm:p-3">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={trends} margin={{ top: 14, right: 18, left: 4, bottom: 6 }}>
              <defs>
                <linearGradient id="tempAnomalyGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.38} />
                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="yearLabel"
                stroke="#64748b"
                tick={{ fill: '#cbd5e1', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
              />

              {/* Left Y-Axis: Temp Anomaly (Combined / Temp mode) OR Precip Deviation (Precip mode) */}
              {chartViewMode !== 'precip' ? (
                <YAxis
                  yAxisId="left"
                  stroke="#fb7185"
                  tick={{ fill: '#fda4af', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}${tempUnitLabel}`}
                  axisLine={{ stroke: '#334155' }}
                  tickLine={false}
                  width={56}
                />
              ) : (
                <YAxis
                  yAxisId="left"
                  stroke="#38bdf8"
                  tick={{ fill: '#7dd3fc', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickFormatter={(v: number) =>
                    usePrecipPct ? `${v >= 0 ? '+' : ''}${v}%` : `${v >= 0 ? '+' : ''}${v}${precipUnitLabel}`
                  }
                  axisLine={{ stroke: '#334155' }}
                  tickLine={false}
                  width={58}
                />
              )}

              {/* Right Y-Axis: Precip Deviation (Combined) OR SPI (Precip mode) */}
              {chartViewMode === 'combined' && (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  stroke="#38bdf8"
                  tick={{ fill: '#7dd3fc', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickFormatter={(v: number) =>
                    usePrecipPct ? `${v >= 0 ? '+' : ''}${v}%` : `${v >= 0 ? '+' : ''}${v}${precipUnitLabel}`
                  }
                  axisLine={{ stroke: '#334155' }}
                  tickLine={false}
                  width={58}
                />
              )}
              {chartViewMode === 'precip' && (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[-2.5, 2.5]}
                  stroke="#34d399"
                  tick={{ fill: '#6ee7b7', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
                  axisLine={{ stroke: '#334155' }}
                  tickLine={false}
                  width={48}
                />
              )}

              <ReferenceLine
                y={0}
                yAxisId="left"
                stroke="#94a3b8"
                strokeDasharray="4 4"
                strokeOpacity={0.65}
              />

              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0]?.payload as DecadalClimatePoint | undefined;
                  if (!pt) return null;
                  return (
                    <div className="bg-[#091022] border border-slate-700 rounded-lg p-3 shadow-xl text-xs font-mono tabular-nums space-y-1.5 min-w-[230px]">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                        <span className="font-bold text-white">{queriedStation.icao} · {pt.year}</span>
                        <span className="text-[10px] text-cyan-300">{pt.droughtCategory}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-400">Mean / Normal:</span>
                        <span className="text-slate-100 font-semibold">
                          {pt.meanTempDisplay.toFixed(1)}{tempUnitLabel} / {pt.baselineTempDisplay.toFixed(1)}{tempUnitLabel}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-400">Temp Anomaly (ΔT):</span>
                        <span className={pt.tempAnomalyDisplay >= 0 ? 'text-rose-400 font-bold' : 'text-sky-400 font-bold'}>
                          {pt.tempAnomalyDisplay >= 0 ? '+' : ''}{pt.tempAnomalyDisplay.toFixed(2)}{tempUnitLabel}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-400">Precip / Normal:</span>
                        <span className="text-slate-100">
                          {pt.precipDisplay} / {pt.baselinePrecipDisplay} {precipUnitLabel}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-400">Precip Departure:</span>
                        <span className={pt.precipAnomalyDisplay >= 0 ? 'text-cyan-300 font-bold' : 'text-amber-300 font-bold'}>
                          {pt.precipAnomalyDisplay >= 0 ? '+' : ''}{pt.precipAnomalyDisplay} {precipUnitLabel} ({pt.precipPctDeparture >= 0 ? '+' : ''}{pt.precipPctDeparture}%)
                        </span>
                      </div>
                      <div className="flex justify-between gap-4 pt-0.5 border-t border-slate-800/80">
                        <span className="text-slate-400">Drought SPI:</span>
                        <span className={pt.spi >= 0 ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                          {pt.spi >= 0 ? '+' : ''}{pt.spi.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />

              {/* Precipitation Departure Bars */}
              {chartViewMode !== 'temp' && (
                <Bar
                  yAxisId={chartViewMode === 'combined' ? 'right' : 'left'}
                  dataKey={usePrecipPct ? 'precipPctDeparture' : 'precipAnomalyDisplay'}
                  name="Precip Anomaly"
                  barSize={26}
                  radius={[3, 3, 0, 0]}
                >
                  {trends.map((entry) => (
                    <Cell
                      key={`cell-${entry.year}`}
                      fill={entry.precipAnomalyMm >= 0 ? 'rgba(6, 182, 212, 0.72)' : 'rgba(245, 158, 11, 0.75)'}
                    />
                  ))}
                </Bar>
              )}

              {/* Temperature Anomaly Area (Temp focus view) or Line (Combined view) */}
              {chartViewMode === 'temp' && (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="tempAnomalyDisplay"
                  stroke="#f43f5e"
                  strokeWidth={2.5}
                  fill="url(#tempAnomalyGradient)"
                  dot={{ r: 4, fill: '#f43f5e', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 6, fill: '#fb7185', stroke: '#ffffff', strokeWidth: 2 }}
                />
              )}
              {chartViewMode === 'combined' && (
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="tempAnomalyDisplay"
                  stroke="#f43f5e"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#f43f5e', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 6, fill: '#fb7185', stroke: '#ffffff', strokeWidth: 2 }}
                />
              )}

              {/* OLS Linear Warming Trendline */}
              {chartViewMode !== 'precip' && showTrendline && (
                <Line
                  yAxisId="left"
                  type="linear"
                  dataKey="tempTrendLineDisplay"
                  stroke="#fcd34d"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  dot={false}
                  activeDot={false}
                />
              )}

              {/* SPI Line in Precip & SPI Mode */}
              {chartViewMode === 'precip' && (
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="spi"
                  stroke="#34d399"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#34d399', stroke: '#060a14', strokeWidth: 1.5 }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── 4. DEDICATED 30-YEAR BASELINE VS LIVE TELEMETRY ANOMALY TREND CALCULATOR ── */}
      <ClimateAnomalyCalculator
        station={queriedStation}
        observation={queriedObs}
        decadalSummary={decadalSummary}
        unit={unit}
      />

      {/* ── 5. HISTORICAL CLIMATE CLIMATOLOGY COMPARISON MODULE ── */}
      <ClimatologyComparisonModule
        station={queriedStation}
        observation={queriedObs}
        unit={unit}
      />

      {/* ── CLIMATE DATA TABLE ── */}
      <div className="bg-[#0b1324] border border-slate-800/80 p-5 rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
            Historical Telemetry Records &amp; SPI Drought Indices ({queriedStation.icao})
          </h3>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            Showing {trends.length} annual cycles ({trends[0]?.year}–{trends[trends.length - 1]?.year})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono border-collapse tabular-nums">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-3">YEAR</th>
                <th className="py-2.5 px-3">RECORDED MEAN ({tempUnitLabel})</th>
                <th className="py-2.5 px-3">1991–2020 NORMAL ({tempUnitLabel})</th>
                <th className="py-2.5 px-3">ANOMALY (ΔT)</th>
                <th className="py-2.5 px-3">PRECIPITATION ({precipUnitLabel})</th>
                <th className="py-2.5 px-3">PRECIP Δ ({precipUnitLabel} / %)</th>
                <th className="py-2.5 px-3">SPI INDEX</th>
                <th className="py-2.5 px-3">DROUGHT CLASSIFICATION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {trends.map((row) => (
                <tr key={row.year} className="hover:bg-slate-900/60 transition-colors">
                  <td className="py-2 px-3 font-bold text-white">{row.year}</td>
                  <td className="py-2 px-3">{row.meanTempDisplay.toFixed(1)}{tempUnitLabel}</td>
                  <td className="py-2 px-3 text-slate-400">{row.baselineTempDisplay.toFixed(1)}{tempUnitLabel}</td>
                  <td className={`py-2 px-3 font-semibold ${row.tempAnomalyDisplay >= 0 ? 'text-rose-400' : 'text-sky-400'}`}>
                    {row.tempAnomalyDisplay >= 0 ? '+' : ''}{row.tempAnomalyDisplay.toFixed(2)}{tempUnitLabel}
                  </td>
                  <td className="py-2 px-3">{row.precipDisplay} {precipUnitLabel}</td>
                  <td className={`py-2 px-3 font-semibold ${row.precipAnomalyDisplay >= 0 ? 'text-cyan-300' : 'text-amber-300'}`}>
                    {row.precipAnomalyDisplay >= 0 ? '+' : ''}{row.precipAnomalyDisplay} ({row.precipPctDeparture >= 0 ? '+' : ''}{row.precipPctDeparture}%)
                  </td>
                  <td className={`py-2 px-3 font-bold ${row.spi >= 0 ? 'text-cyan-400' : 'text-amber-400'}`}>
                    {row.spi >= 0 ? `+${row.spi.toFixed(2)}` : row.spi.toFixed(2)}
                  </td>
                  <td className={`py-2 px-3 font-semibold ${
                    row.droughtCategory.includes('Drought')
                      ? 'text-amber-300'
                      : row.droughtCategory.includes('Wet')
                      ? 'text-cyan-300'
                      : 'text-slate-300'
                  }`}>
                    {row.droughtCategory}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── 7. AUDIO THRESHOLD BREACH NOTIFICATION SYSTEM ── */}
      <ClimateAudioAlertPanel
        station={queriedStation}
        observation={queriedObs}
        decadalSummary={decadalSummary}
        latestLightningDensityKm2={lightningRecords[0]?.strikeDensityKm2 ?? null}
        unit={unit}
      />

      {/* ── 8. REAL-TIME LIGHTNING STRIKE DENSITY & FLASH RATE TELEMETRY TABLE ── */}
      <div className="bg-[#0b1324] border border-amber-500/40 p-3.5 sm:p-5 rounded-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <Zap className="w-5 h-5 text-amber-400 shrink-0" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
              Real-Time Atmospheric Electrical Discharge &amp; Lightning Strike Telemetry
            </h3>
            <span className="text-[11px] font-mono text-amber-300">
              ● GLM &amp; LDN Active
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono">
            <button
              type="button"
              onClick={handleExportLightningCsv}
              className="flex items-center gap-1 bg-slate-900 border border-slate-700 hover:bg-slate-800 text-amber-400 px-3 py-1.5 sm:py-1 rounded text-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3" /> Export Lightning CSV
            </button>
          </div>
        </div>

        {/* Lightning KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">Mean Strike Density</span>
            <div className="text-xl font-bold font-mono text-amber-400 mt-1 flex items-baseline gap-1">
              14.2 <span className="text-xs text-slate-400 font-normal">strikes/km²</span>
            </div>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">Peak Flash Rate</span>
            <div className="text-xl font-bold font-mono text-rose-400 mt-1 flex items-baseline gap-1">
              156 <span className="text-xs text-slate-400 font-normal">flashes/min</span>
            </div>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">Max Discharge Current</span>
            <div className="text-xl font-bold font-mono text-cyan-400 mt-1 flex items-baseline gap-1">
              +82.5 <span className="text-xs text-slate-400 font-normal">kA</span>
            </div>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">Active Storm Cells</span>
            <div className="text-xl font-bold font-mono text-white mt-1">
              4 <span className="text-xs text-amber-400 font-normal">Severe Cores</span>
            </div>
          </div>
        </div>

        {/* Lightning Telemetry Log Table */}
        <div className="space-y-2 pt-1">
          <span className="text-xs font-mono text-slate-400 uppercase tracking-wider block">
            Atmospheric Electrical Discharge Log (Geostationary Lightning Mapper &amp; Ground Sensors)
          </span>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 text-[11px]">
                  <th className="py-2 px-3">STRIKE ID</th>
                  <th className="py-2 px-3">TIMESTAMP</th>
                  <th className="py-2 px-3">COORDINATES</th>
                  <th className="py-2 px-3">DISCHARGE TYPE</th>
                  <th className="py-2 px-3">STRIKE DENSITY</th>
                  <th className="py-2 px-3">FLASH RATE</th>
                  <th className="py-2 px-3">PEAK CURRENT</th>
                  <th className="py-2 px-3">SEVERITY</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {lightningRecords.map((l) => (
                  <tr key={l.strikeId} className="hover:bg-slate-900/60 transition-colors">
                    <td className="py-2 px-3 font-bold text-amber-300">{l.strikeId}</td>
                    <td className="py-2 px-3 text-slate-300">{l.timestamp}</td>
                    <td className="py-2 px-3 text-white font-medium">{l.latLon}</td>
                    <td className="py-2 px-3 text-slate-300">{l.dischargeType}</td>
                    <td className="py-2 px-3 text-amber-400 font-bold">{l.strikeDensityKm2} /km²</td>
                    <td className="py-2 px-3 text-rose-400 font-bold">{l.flashRatePerMin} fl/min</td>
                    <td className="py-2 px-3 text-cyan-400 font-bold">{l.peakCurrentKa > 0 ? `+${l.peakCurrentKa}` : l.peakCurrentKa} kA</td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        l.severity === 'EXTREME'
                          ? 'bg-rose-950 text-rose-300 border border-rose-800'
                          : l.severity === 'HIGH'
                          ? 'bg-amber-950 text-amber-300 border border-amber-800'
                          : 'bg-cyan-950 text-cyan-300 border border-cyan-800'
                      }`}>
                        {l.severity}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── 9. REAL-TIME POSTGRESQL TELEMETRY STREAM MONITOR ── */}
      <div className="bg-[#0b1324] border border-cyan-500/40 p-3.5 sm:p-5 rounded-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <Server className="w-5 h-5 text-cyan-400 shrink-0" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
              Real-Time PostgreSQL TimescaleDB Sensor Telemetry Ingestion Stream
            </h3>
            <span className="text-[11px] font-mono text-emerald-300">
              {isStreamActive ? '● Live Pool Active' : 'Paused'}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono">
            <button
              type="button"
              onClick={() => setIsStreamActive(!isStreamActive)}
              className={`px-3 py-1.5 sm:py-1 rounded font-bold transition-colors whitespace-nowrap shrink-0 ${
                isStreamActive ? 'bg-amber-600/80 hover:bg-amber-500 text-white' : 'bg-cyan-600 hover:bg-cyan-500 text-white'
              }`}
            >
              {isStreamActive ? 'Pause Ingestion Stream' : 'Resume Ingestion Stream'}
            </button>
          </div>
        </div>

        {/* Stream Metrics Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">Ingestion Frequency</span>
            <div className="text-xl font-bold font-mono text-cyan-400 mt-1 flex items-baseline gap-1">
              {currentTps} <span className="text-xs text-slate-400 font-normal">msgs/sec</span>
            </div>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">Query / Insert Latency</span>
            <div className="text-xl font-bold font-mono text-emerald-400 mt-1 flex items-baseline gap-1">
              {currentLatency} <span className="text-xs text-slate-400 font-normal">ms</span>
            </div>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">PostgreSQL Connection Pool</span>
            <div className="text-xl font-bold font-mono text-white mt-1">
              12 / 12 <span className="text-xs text-emerald-400 font-normal">Active</span>
            </div>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-3.5 rounded-lg">
            <span className="text-[10px] font-mono text-slate-400 uppercase block">Database Engine</span>
            <div className="text-sm font-bold font-mono text-cyan-300 mt-1.5 truncate">
              PostgreSQL 17.2 + PostGIS
            </div>
          </div>
        </div>

        {/* Live Ingested Packets Feed Table */}
        <div className="space-y-2 pt-1">
          <span className="text-xs font-mono text-slate-400 uppercase tracking-wider block">
            Live Stream Ingested Packets Buffer (TimescaleDB Hypertables)
          </span>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 text-[11px]">
                  <th className="py-2 px-3">TRANSACTION ID</th>
                  <th className="py-2 px-3">TIMESTAMP</th>
                  <th className="py-2 px-3">STATION NODE</th>
                  <th className="py-2 px-3">STREAM PIPELINE</th>
                  <th className="py-2 px-3">RATE (TPS)</th>
                  <th className="py-2 px-3">LATENCY</th>
                  <th className="py-2 px-3">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {streamRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-900/60 transition-colors">
                    <td className="py-2 px-3 font-bold text-cyan-300">{rec.id}</td>
                    <td className="py-2 px-3 text-slate-300">{rec.timestamp}</td>
                    <td className="py-2 px-3 text-white font-medium">{rec.station}</td>
                    <td className="py-2 px-3 text-slate-300">{rec.sensorType}</td>
                    <td className="py-2 px-3 text-cyan-400 font-bold">{rec.tps} TPS</td>
                    <td className="py-2 px-3 text-emerald-400 font-bold">{rec.latencyMs} ms</td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                        {rec.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
