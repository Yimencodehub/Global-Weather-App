import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Check,
  Compass,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flame,
  Layers,
  Plus,
  RotateCcw,
  Sliders,
  Thermometer,
  Droplets,
  X,
} from 'lucide-react';
import { UnitSystem, WeatherStation } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { formatTemp } from '../utils/metCalculations';
import { triggerTextDownload } from '../utils/spatialExport';
import {
  buildSkewTBackgroundLines,
  buildSkewTProfileCsvReport,
  computeHodographAndAdvection,
  computeInstabilityGradient,
  computeSoundingMetrics,
  ComputedSoundingMetrics,
  HodographAdvectionAnalysis,
  interpolateAtPressure,
  ParcelLiftMode,
  pressureToY,
  saturationMixingRatioGkg,
  saturationVaporPressureHpa,
  SkewTProfileCsvMode,
  SKEWT_P_MAX,
  SKEWT_P_MIN,
  SKEWT_PLOT_BOTTOM,
  SKEWT_PLOT_H,
  SKEWT_PLOT_LEFT,
  SKEWT_PLOT_RIGHT,
  SKEWT_PLOT_TOP,
  SKEWT_PLOT_W,
  SKEWT_SVG_H,
  SKEWT_SVG_W,
  tempPressureToX,
  yToPressure,
  KAPPA,
} from '../utils/thermodynamics';

interface MultiStationSkewTComparisonProps {
  primaryStation: WeatherStation;
  unit: UnitSystem;
}

interface StationSlotData {
  station: WeatherStation;
  metrics: ComputedSoundingMetrics;
  hodograph: HodographAdvectionAnalysis;
  timestamp: string;
  tempLine: string;
  dewLine: string;
  parcelLine: string;
  capePolygon: string;
  cinPolygon: string;
}

const STATION_PALETTE = [
  {
    name: 'Primary',
    tempStroke: '#f43f5e',
    dewStroke: '#10b981',
    parcelStroke: '#06b6d4',
    capeFill: 'rgba(244, 63, 94, 0.22)',
    capeStroke: 'rgba(244, 63, 94, 0.45)',
    badgeText: 'text-rose-300',
    accentBorder: 'border-cyan-500/50',
    tempDotClass: 'bg-rose-500',
    dewDotClass: 'bg-emerald-500',
    parcelDotClass: 'bg-cyan-400',
  },
  {
    name: 'Comparison',
    tempStroke: '#f59e0b',
    dewStroke: '#38bdf8',
    parcelStroke: '#a855f7',
    capeFill: 'rgba(245, 158, 11, 0.20)',
    capeStroke: 'rgba(245, 158, 11, 0.45)',
    badgeText: 'text-amber-300',
    accentBorder: 'border-amber-500/50',
    tempDotClass: 'bg-amber-500',
    dewDotClass: 'bg-sky-400',
    parcelDotClass: 'bg-purple-500',
  },
  {
    name: 'Transect 3',
    tempStroke: '#c084fc',
    dewStroke: '#2dd4bf',
    parcelStroke: '#fb7185',
    capeFill: 'rgba(192, 132, 252, 0.18)',
    capeStroke: 'rgba(192, 132, 252, 0.45)',
    badgeText: 'text-purple-300',
    accentBorder: 'border-purple-500/50',
    tempDotClass: 'bg-purple-400',
    dewDotClass: 'bg-teal-400',
    parcelDotClass: 'bg-rose-400',
  },
];

function buildPolylinesForMetrics(
  metrics: ComputedSoundingMetrics,
  surfaceTempDelta: number,
  surfaceDewDelta: number
) {
  const { sortedLevels, parcelPoints, lfcP } = metrics;

  const tempLine = sortedLevels
    .map((lvl, idx) => {
      const tVal = idx === 0 ? lvl.tempC + surfaceTempDelta : lvl.tempC;
      return `${tempPressureToX(tVal, lvl.pressureHpa).toFixed(1)},${pressureToY(lvl.pressureHpa).toFixed(1)}`;
    })
    .join(' ');

  const dewLine = sortedLevels
    .map((lvl, idx) => {
      const tdVal =
        idx === 0
          ? Math.min(lvl.tempC + surfaceTempDelta, lvl.dewPointC + surfaceDewDelta)
          : lvl.dewPointC;
      return `${tempPressureToX(tdVal, lvl.pressureHpa).toFixed(1)},${pressureToY(lvl.pressureHpa).toFixed(1)}`;
    })
    .join(' ');

  const parcelLine = parcelPoints
    .map((pt) => `${tempPressureToX(pt.tParcel, pt.p).toFixed(1)},${pressureToY(pt.p).toFixed(1)}`)
    .join(' ');

  const capeEnvSide: string[] = [];
  const capeParcelSide: string[] = [];
  parcelPoints.forEach((pt) => {
    if (pt.tParcel > pt.tEnv) {
      const y = pressureToY(pt.p).toFixed(1);
      capeParcelSide.push(`${tempPressureToX(pt.tParcel, pt.p).toFixed(1)},${y}`);
      capeEnvSide.unshift(`${tempPressureToX(pt.tEnv, pt.p).toFixed(1)},${y}`);
    }
  });

  const cinEnvSide: string[] = [];
  const cinParcelSide: string[] = [];
  parcelPoints.forEach((pt) => {
    if (pt.tParcel < pt.tEnv && (!lfcP || pt.p >= lfcP)) {
      const y = pressureToY(pt.p).toFixed(1);
      cinParcelSide.push(`${tempPressureToX(pt.tParcel, pt.p).toFixed(1)},${y}`);
      cinEnvSide.unshift(`${tempPressureToX(pt.tEnv, pt.p).toFixed(1)},${y}`);
    }
  });

  return {
    tempLine,
    dewLine,
    parcelLine,
    capePolygon: capeParcelSide.length > 1 ? [...capeParcelSide, ...capeEnvSide].join(' ') : '',
    cinPolygon: cinParcelSide.length > 1 ? [...cinParcelSide, ...cinEnvSide].join(' ') : '',
  };
}

function getDefaultComparisonId(primaryId: string, allStations: WeatherStation[]): string {
  const pairHints: Record<string, string> = {
    HAAA: 'HKJK',
    HKJK: 'HAAA',
    KJFK: 'EGLL',
    EGLL: 'EDDF',
    EDDF: 'EGLL',
    RJTT: 'HAAA',
  };
  const hint = pairHints[primaryId];
  if (hint && allStations.some((s) => s.id === hint)) return hint;
  const fallback = allStations.find((s) => s.id !== primaryId);
  return fallback ? fallback.id : primaryId;
}

export const MultiStationSkewTComparison: React.FC<MultiStationSkewTComparisonProps> = ({
  primaryStation,
  unit,
}) => {
  const allStations = MeteorologicalApiService.getStations();

  const [stationIds, setStationIds] = useState<string[]>(() => [
    primaryStation.id,
    getDefaultComparisonId(primaryStation.id, allStations),
  ]);
  const [displayMode, setDisplayMode] = useState<'side-by-side' | 'overlay'>('overlay');
  const [parcelLiftMode, setParcelLiftMode] = useState<ParcelLiftMode>('SB');
  const [showLevelMarkers, setShowLevelMarkers] = useState<boolean>(true);
  const [layers, setLayers] = useState({
    dryAdiabats: true,
    moistAdiabats: true,
    mixingRatios: true,
    parcelPath: true,
    windBarbs: true,
  });
  const [surfaceTempDelta, setSurfaceTempDelta] = useState<number>(0);
  const [surfaceDewDelta, setSurfaceDewDelta] = useState<number>(0);
  const [syncPressureHpa, setSyncPressureHpa] = useState<number | null>(null);
  const [exportSaved, setExportSaved] = useState<'csv' | 'json' | null>(null);
  const [isExportPanelOpen, setIsExportPanelOpen] = useState(false);
  const [showHodographAdvection, setShowHodographAdvection] = useState(false);
  const [colorByAdvection, setColorByAdvection] = useState(true);
  const [showSrhBunkers, setShowSrhBunkers] = useState(true);
  const [csvExportMode, setCsvExportMode] = useState<SkewTProfileCsvMode>('vertical-profile');
  const [includeMetaComments, setIncludeMetaComments] = useState(true);
  const [includeDerivedFields, setIncludeDerivedFields] = useState(true);
  const [csvCopied, setCsvCopied] = useState(false);

  const gridLines = useMemo(() => buildSkewTBackgroundLines(), []);
  const overlaySvgRef = useRef<SVGSVGElement | null>(null);

  const resolvedSlots: StationSlotData[] = useMemo(() => {
    return stationIds.map((id) => {
      const st = allStations.find((s) => s.id === id) || primaryStation;
      const sounding = MeteorologicalApiService.getSounding(st.id);
      const metrics = computeSoundingMetrics(sounding, surfaceTempDelta, surfaceDewDelta, parcelLiftMode);
      const hodograph = computeHodographAndAdvection(metrics.sortedLevels, st.lat);
      const lines = buildPolylinesForMetrics(metrics, surfaceTempDelta, surfaceDewDelta);
      return {
        station: st,
        metrics,
        hodograph,
        timestamp: sounding.timestamp,
        ...lines,
      };
    });
  }, [stationIds, allStations, primaryStation, surfaceTempDelta, surfaceDewDelta, parcelLiftMode]);

  // Compute inter-station regional instability gradient between Slot 0 and Slot 1
  const primaryGradient = useMemo(() => {
    if (resolvedSlots.length < 2) return null;
    return computeInstabilityGradient(
      resolvedSlots[0].station,
      resolvedSlots[0].metrics,
      resolvedSlots[1].station,
      resolvedSlots[1].metrics
    );
  }, [resolvedSlots]);

  // Optional 3rd station gradient against Primary
  const secondaryGradient = useMemo(() => {
    if (resolvedSlots.length < 3) return null;
    return computeInstabilityGradient(
      resolvedSlots[0].station,
      resolvedSlots[0].metrics,
      resolvedSlots[2].station,
      resolvedSlots[2].metrics
    );
  }, [resolvedSlots]);

  // Synchronized pressure probe readout across all selected stations
  const syncReadout = useMemo(() => {
    if (syncPressureHpa === null) return null;
    const p = syncPressureHpa;
    const items = resolvedSlots.map((slot) => {
      const tEnv = interpolateAtPressure(slot.metrics.sortedLevels, p, 'tempC');
      const tdEnv = interpolateAtPressure(slot.metrics.sortedLevels, p, 'dewPointC');
      const altM = Math.round(interpolateAtPressure(slot.metrics.sortedLevels, p, 'heightM'));
      const rh = Math.min(
        100,
        Math.max(2, Math.round((saturationVaporPressureHpa(tdEnv) / saturationVaporPressureHpa(tEnv)) * 100))
      );
      const mixingGkg = Math.round(saturationMixingRatioGkg(tdEnv, p) * 10) / 10;
      const thetaK = Math.round((tEnv + 273.15) * Math.pow(1000 / p, KAPPA));
      const nearestWind = slot.metrics.sortedLevels.reduce((prev, curr) =>
        Math.abs(curr.pressureHpa - p) < Math.abs(prev.pressureHpa - p) ? curr : prev
      );
      return {
        icao: slot.station.icao,
        city: slot.station.city,
        altM,
        tEnv: Math.round(tEnv * 10) / 10,
        tdEnv: Math.round(tdEnv * 10) / 10,
        rh,
        mixingGkg,
        thetaK,
        windKt: nearestWind.windSpeedKt,
        windDir: nearestWind.windDirectionDeg,
      };
    });
    return {
      pressureHpa: Math.round(p),
      items,
    };
  }, [syncPressureHpa, resolvedSlots]);

  const handleStationChange = (slotIndex: number, newId: string) => {
    setStationIds((prev) => prev.map((id, i) => (i === slotIndex ? newId : id)));
  };

  const handleAddThirdStation = () => {
    if (stationIds.length >= 3) return;
    const unused = allStations.find((s) => !stationIds.includes(s.id)) || allStations[2] || primaryStation;
    setStationIds((prev) => [...prev, unused.id]);
  };

  const handleRemoveThirdStation = () => {
    setStationIds((prev) => prev.slice(0, 2));
  };

  const handleSwapPrimary = () => {
    if (stationIds.length < 2) return;
    setStationIds((prev) => [prev[1], prev[0], ...prev.slice(2)]);
  };

  const applyCorridorPreset = (ids: string[]) => {
    const valid = ids.filter((id) => allStations.some((s) => s.id === id));
    if (valid.length >= 2) {
      setStationIds(valid);
    }
  };

  const handlePointerProbe = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const scaleY = SKEWT_SVG_H / rect.height;
    const scaleX = SKEWT_SVG_W / rect.width;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    if (x < SKEWT_PLOT_LEFT || x > SKEWT_PLOT_RIGHT || y < SKEWT_PLOT_TOP || y > SKEWT_PLOT_BOTTOM) {
      setSyncPressureHpa(null);
      return;
    }
    setSyncPressureHpa(yToPressure(y));
  };

  const csvReport = useMemo(
    () =>
      buildSkewTProfileCsvReport(
        resolvedSlots.map((slot) => ({
          station: slot.station,
          metrics: slot.metrics,
          timestamp: slot.timestamp,
        })),
        {
          mode: csvExportMode,
          includeMetadataComments: includeMetaComments,
          includeDerivedThermodynamics: includeDerivedFields,
          surfaceTempDeltaC: surfaceTempDelta,
          surfaceDewDeltaC: surfaceDewDelta,
          primaryGradient,
        }
      ),
    [
      resolvedSlots,
      csvExportMode,
      includeMetaComments,
      includeDerivedFields,
      surfaceTempDelta,
      surfaceDewDelta,
      primaryGradient,
    ]
  );

  const handleExportComparison = (format: 'csv' | 'json') => {
    const stamp = new Date().toISOString().slice(0, 10);
    const icaos = resolvedSlots.map((s) => s.station.icao).join('-vs-');

    if (format === 'json') {
      const summaryRows = resolvedSlots.map((slot) => ({
        icao: slot.station.icao,
        city: slot.station.city,
        country: slot.station.country,
        lat: slot.station.lat,
        lon: slot.station.lon,
        elevationM: slot.station.elevationM,
        capeJkg: slot.metrics.capeJkg,
        cinJkg: slot.metrics.cinJkg,
        liftedIndexC: slot.metrics.liftedIndexC,
        kIndexC: slot.metrics.kIndexC,
        totalTotals: slot.metrics.totalTotals,
        lapseRate700500Ckm: slot.metrics.lapseRate700500Ckm,
        thetaE850K: slot.metrics.thetaE850K,
        precipitableWaterMm: slot.metrics.precipitableWaterMm,
        bulkShear03Kt: slot.metrics.bulkShear03Kt,
        bulkShear06Kt: slot.metrics.bulkShear06Kt,
        lclHpa: slot.metrics.lclP,
        lclM: slot.metrics.lclM,
        lfcHpa: slot.metrics.lfcP,
        freezingLevelM: slot.metrics.freezingLevelM,
        levels: slot.metrics.sortedLevels,
      }));
      const content = JSON.stringify(
        {
          exportedAtUtc: new Date().toISOString(),
          parcelPerturbation: { surfaceTempDeltaC: surfaceTempDelta, surfaceDewDeltaC: surfaceDewDelta },
          stations: summaryRows,
          primaryGradient,
          secondaryGradient,
        },
        null,
        2
      );
      triggerTextDownload(
        `skewt-profile-${icaos}-${stamp}.json`,
        content,
        'application/json;charset=utf-8;'
      );
    } else {
      triggerTextDownload(
        `skewt-atmospheric-profile-${csvExportMode}-${icaos}-${stamp}.csv`,
        csvReport.csv,
        'text/csv;charset=utf-8;'
      );
    }

    setExportSaved(format);
    setTimeout(() => setExportSaved(null), 2000);
  };

  const handleCopyCsv = () => {
    navigator.clipboard?.writeText(csvReport.csv).catch(() => {});
    setCsvCopied(true);
    setTimeout(() => setCsvCopied(false), 1800);
  };

  const renderSkewTGrid = (clipId: string) => (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect x={SKEWT_PLOT_LEFT} y={SKEWT_PLOT_TOP} width={SKEWT_PLOT_W} height={SKEWT_PLOT_H} />
        </clipPath>
      </defs>
      <rect
        x={SKEWT_PLOT_LEFT}
        y={SKEWT_PLOT_TOP}
        width={SKEWT_PLOT_W}
        height={SKEWT_PLOT_H}
        fill="#050912"
        stroke="#1e293b"
        strokeWidth="1"
      />
      <g clipPath={`url(#${clipId})`}>
        {layers.dryAdiabats &&
          gridLines.dryAdiabats.map((da) => (
            <polyline
              key={`da-${da.thetaC}`}
              points={da.points}
              fill="none"
              stroke="rgba(245, 158, 11, 0.15)"
              strokeWidth="1"
            />
          ))}
        {layers.moistAdiabats &&
          gridLines.moistAdiabats.map((ma) => (
            <polyline
              key={`ma-${ma.tStart}`}
              points={ma.points}
              fill="none"
              stroke="rgba(16, 185, 129, 0.17)"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
          ))}
        {layers.mixingRatios &&
          gridLines.mixingLines.map((ml) => (
            <line
              key={`mix-${ml.w}`}
              x1={ml.x1}
              y1={ml.y1}
              x2={ml.x2}
              y2={ml.y2}
              stroke="rgba(45, 212, 191, 0.20)"
              strokeWidth="1"
              strokeDasharray="2 4"
            />
          ))}
        {gridLines.isotherms.map((t) => {
          const isZero = t === 0;
          return (
            <line
              key={`iso-${t}`}
              x1={tempPressureToX(t, SKEWT_P_MAX)}
              y1={pressureToY(SKEWT_P_MAX)}
              x2={tempPressureToX(t, SKEWT_P_MIN)}
              y2={pressureToY(SKEWT_P_MIN)}
              stroke={isZero ? 'rgba(56, 189, 248, 0.55)' : 'rgba(148, 163, 184, 0.14)'}
              strokeWidth={isZero ? 1.5 : 1}
              strokeDasharray={isZero ? '5 3' : undefined}
            />
          );
        })}
        {gridLines.pressures.map((p) => {
          const y = pressureToY(p);
          return (
            <line
              key={`p-${p}`}
              x1={SKEWT_PLOT_LEFT}
              y1={y}
              x2={SKEWT_PLOT_RIGHT}
              y2={y}
              stroke="rgba(148, 163, 184, 0.16)"
              strokeWidth="1"
            />
          );
        })}
      </g>
      {gridLines.pressures.map((p) => (
        <text
          key={`plbl-${p}`}
          x={SKEWT_PLOT_LEFT - 7}
          y={pressureToY(p) + 3}
          fill="#94a3b8"
          fontSize="9.5"
          fontFamily="JetBrains Mono"
          textAnchor="end"
        >
          {p}
        </text>
      ))}
      {[-40, -30, -20, -10, 0, 10, 20, 30, 40].map((t) => {
        const x = tempPressureToX(t, SKEWT_P_MAX);
        if (x < SKEWT_PLOT_LEFT || x > SKEWT_PLOT_RIGHT) return null;
        return (
          <text
            key={`tlbl-${t}`}
            x={x}
            y={SKEWT_PLOT_BOTTOM + 16}
            fill={t === 0 ? '#38bdf8' : '#94a3b8'}
            fontSize="9.5"
            fontWeight={t === 0 ? 'bold' : 'normal'}
            fontFamily="JetBrains Mono"
            textAnchor="middle"
          >
            {t}°
          </text>
        );
      })}
    </>
  );

  return (
    <div className="space-y-4">
      {/* ── 1. STATION SELECTION, CORRIDOR PRESETS & VIEW MODE BAR ── */}
      <div className="bg-[#0b1324] border border-slate-800/90 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div>
            <h4 className="text-sm font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
              Multi-Station Skew-T Instability Gradient Analyzer
            </h4>
            <div className="text-xs text-slate-400 font-mono mt-0.5 tabular-nums">
              {resolvedSlots.map((s) => s.station.icao).join(' · ')}
              {primaryGradient && (
                <>
                  <span className="mx-1.5 text-slate-600">/</span>
                  <span>
                    {primaryGradient.distanceKm.toLocaleString()} km {primaryGradient.bearing} Transect
                  </span>
                  <span className="mx-1.5 text-slate-600">·</span>
                  <span className="text-cyan-300">{primaryGradient.regimeClassification}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Parcel Lift Regime Segmented Control (SB / ML / MU) */}
            <div
              role="group"
              aria-label="Parcel lift origin"
              className="flex items-center bg-[#060a14] border border-slate-800 p-1 rounded-lg text-[11px] font-mono"
            >
              {(
                [
                  { id: 'SB', label: 'SB Sfc' },
                  { id: 'ML', label: 'ML 100hPa' },
                  { id: 'MU', label: 'MU Peak' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setParcelLiftMode(mode.id)}
                  className={`px-2.5 py-1.5 sm:py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                    parcelLiftMode === mode.id
                      ? 'bg-emerald-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title={
                    mode.id === 'SB'
                      ? 'Surface-Based Parcel Lift'
                      : mode.id === 'ML'
                      ? 'Lowest 100 hPa Mixed-Layer Parcel Lift'
                      : 'Most-Unstable Lowest 300 hPa Parcel Lift'
                  }
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {/* Side-by-Side vs Overlay Segmented Switch */}
            <div className="flex items-center bg-[#060a14] border border-slate-800 p-1 rounded-lg text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setDisplayMode('side-by-side')}
                className={`px-3 py-1.5 sm:py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                  displayMode === 'side-by-side'
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Side-by-Side
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('overlay')}
                className={`px-3 py-1.5 sm:py-1 rounded flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  displayMode === 'overlay'
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Composite Overlay</span>
              </button>
            </div>

            {/* Hodograph & Thermal Advection Layer Analysis Toggle */}
            <button
              type="button"
              onClick={() => setShowHodographAdvection((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-[11px] font-mono flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                showHodographAdvection
                  ? 'bg-amber-600/25 border-amber-400/70 text-amber-200 font-semibold'
                  : 'bg-[#060a14] border-slate-800 text-slate-300 hover:border-amber-500/60 hover:text-amber-200'
              }`}
              title="Toggle comparative Polar Hodographs, Bunkers Storm Motion, SRH & Thermal Advection Layers"
            >
              <Compass className="w-3.5 h-3.5 text-amber-400" />
              <span>Hodograph &amp; Advection</span>
            </button>

            {/* Export Atmospheric Profile CSV Studio & Quick Downloads */}
            <div className="flex items-center gap-1 bg-[#060a14] border border-slate-800 p-1 rounded-lg text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setIsExportPanelOpen((v) => !v)}
                className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  isExportPanelOpen
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'bg-slate-900 hover:bg-slate-800 text-cyan-300 hover:text-white'
                }`}
                title="Configure and preview atmospheric sounding CSV reports"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>CSV Report Options</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportComparison('csv')}
                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-cyan-600 text-cyan-300 hover:text-white transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
                title="Download atmospheric sounding profile CSV"
              >
                {exportSaved === 'csv' ? <Check className="w-3 h-3 text-emerald-300" /> : <Download className="w-3 h-3" />}
                <span>{exportSaved === 'csv' ? 'Saved' : 'Download CSV'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportComparison('json')}
                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-cyan-600 text-slate-200 hover:text-white transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                {exportSaved === 'json' ? <Check className="w-3 h-3 text-emerald-300" /> : <Download className="w-3 h-3" />}
                <span>{exportSaved === 'json' ? 'Saved' : 'JSON'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Atmospheric Profile CSV Report Exporter */}
        {isExportPanelOpen && (
          <div className="bg-[#060a14] border border-cyan-500/40 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-cyan-300">
                <FileSpreadsheet className="w-4 h-4" />
                <span>Atmospheric Profile CSV Report Exporter</span>
                <span className="text-slate-500 font-normal">
                  · {csvReport.rowCount} rows · {csvReport.columnCount} columns
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsExportPanelOpen(false)}
                className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center bg-[#0b1324] border border-slate-800 p-1 rounded-lg text-[11px] font-mono">
                {(
                  [
                    { id: 'vertical-profile', label: 'Vertical Profile Levels (Long)' },
                    { id: 'isobaric-matrix', label: 'Isobaric Transect Matrix (Wide)' },
                    { id: 'thermodynamic-summary', label: 'Indices Summary' },
                  ] as const
                ).map((modeOpt) => (
                  <button
                    key={modeOpt.id}
                    type="button"
                    onClick={() => setCsvExportMode(modeOpt.id)}
                    className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                      csvExportMode === modeOpt.id
                        ? 'bg-cyan-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {modeOpt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-300">
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeMetaComments}
                    onChange={(e) => setIncludeMetaComments(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>Metadata Header (#)</span>
                </label>
                {csvExportMode !== 'thermodynamic-summary' && (
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeDerivedFields}
                      onChange={(e) => setIncludeDerivedFields(e.target.checked)}
                      className="accent-cyan-500"
                    />
                    <span>Derived RH / w / θ / θe / Parcel T</span>
                  </label>
                )}
              </div>
            </div>

            <div className="bg-[#04070e] border border-slate-800 rounded-lg p-2.5 overflow-x-auto">
              <pre className="text-[10px] font-mono text-slate-300 leading-relaxed whitespace-pre tabular-nums">
                {csvReport.csv.split('\n').slice(0, 11).join('\n')}
                {csvReport.csv.split('\n').length > 11
                  ? `\n... (${csvReport.csv.split('\n').length - 11} additional lines)`
                  : ''}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <span className="text-slate-400">
                Reflects active boundary-layer perturbation (ΔT {surfaceTempDelta >= 0 ? `+${surfaceTempDelta}` : surfaceTempDelta}°C, ΔTd {surfaceDewDelta >= 0 ? `+${surfaceDewDelta}` : surfaceDewDelta}°C)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCsv}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  {csvCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{csvCopied ? 'Copied CSV' : 'Copy CSV'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportComparison('csv')}
                  className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download CSV Report</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Station Selectors Row */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          {resolvedSlots.map((slot, idx) => {
            const palette = STATION_PALETTE[idx] || STATION_PALETTE[0];
            return (
              <div
                key={`slot-${idx}`}
                className={`${
                  resolvedSlots.length === 3 ? 'md:col-span-4' : 'md:col-span-5'
                } bg-[#060a14] border ${palette.accentBorder} rounded-lg p-2.5 space-y-1.5`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider">
                  <span className={`font-bold ${palette.badgeText}`}>
                    Station {String.fromCharCode(65 + idx)} · {palette.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 tabular-nums">
                      CAPE {slot.metrics.capeJkg} J/kg
                    </span>
                    {idx === 2 && (
                      <button
                        type="button"
                        onClick={handleRemoveThirdStation}
                        className="text-slate-400 hover:text-rose-400 p-0.5"
                        title="Remove 3rd comparison station"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <select
                  value={slot.station.id}
                  onChange={(e) => handleStationChange(idx, e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700/80 rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-cyan-500"
                >
                  {allStations.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.icao} — {st.city}, {st.country} ({st.elevationM}m)
                    </option>
                  ))}
                </select>
              </div>
            );
          })}

          {resolvedSlots.length < 3 && (
            <div className="md:col-span-2 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={handleSwapPrimary}
                className="w-full py-2 px-3 rounded-lg bg-[#060a14] hover:bg-slate-800 border border-slate-700/80 text-xs font-mono text-slate-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                title="Swap Station A and Station B"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-cyan-400" />
                <span>Swap A/B</span>
              </button>
              <button
                type="button"
                onClick={handleAddThirdStation}
                className="w-full py-2 px-3 rounded-lg bg-cyan-950/60 hover:bg-cyan-900/70 border border-cyan-500/50 text-xs font-mono text-cyan-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Station C</span>
              </button>
            </div>
          )}
        </div>

        {/* Regional Transect Presets + Layer Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-400 mr-1">Regional Transects:</span>
            {[
              { label: 'East Africa Rift (HAAA ↔ HKJK)', ids: ['HAAA', 'HKJK'] },
              { label: 'North Atlantic (KJFK ↔ EGLL)', ids: ['KJFK', 'EGLL'] },
              { label: 'Europe Gradient (EGLL ↔ EDDF)', ids: ['EGLL', 'EDDF'] },
              { label: '3-Station Global (HAAA ↔ RJTT ↔ KJFK)', ids: ['HAAA', 'RJTT', 'KJFK'] },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyCorridorPreset(preset.ids)}
                className="px-2.5 py-1 rounded bg-[#060a14] hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/60 text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-[#060a14] border border-slate-800 p-1 rounded-lg">
            {[
              { id: 'dryAdiabats', label: 'Dry θ', color: 'text-amber-400' },
              { id: 'moistAdiabats', label: 'Moist θe', color: 'text-emerald-400' },
              { id: 'mixingRatios', label: 'Mix w', color: 'text-teal-300' },
              { id: 'parcelPath', label: 'Parcel', color: 'text-cyan-400' },
              { id: 'windBarbs', label: 'Barbs', color: 'text-slate-200' },
            ].map((lyr) => {
              const active = layers[lyr.id as keyof typeof layers];
              return (
                <button
                  key={lyr.id}
                  type="button"
                  onClick={() =>
                    setLayers((prev) => ({
                      ...prev,
                      [lyr.id]: !prev[lyr.id as keyof typeof layers],
                    }))
                  }
                  className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-slate-800 text-white font-semibold' : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {active ? <Eye className={`w-3 h-3 ${lyr.color}`} /> : <EyeOff className="w-3 h-3 text-slate-600" />}
                  <span>{lyr.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowLevelMarkers((v) => !v)}
              className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                showLevelMarkers ? 'bg-slate-800 text-cyan-300 font-semibold' : 'text-slate-500 hover:text-slate-300'
              }`}
              title="Toggle LCL, LFC, and EL altitude level markers"
            >
              {showLevelMarkers ? <Eye className="w-3 h-3 text-cyan-400" /> : <EyeOff className="w-3 h-3 text-slate-600" />}
              <span>LCL/LFC/EL</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── 2. SYNCHRONIZED LEVEL PROBE HUD (LIVE CROSSHAIR) ── */}
      <div className="bg-[#080f20] border border-slate-800/90 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono">
        {syncReadout ? (
          <>
            <div className="flex items-center gap-2 text-cyan-400 font-bold tabular-nums shrink-0">
              <Crosshair className="w-3.5 h-3.5" />
              <span>Synchronized Isobar: {syncReadout.pressureHpa} hPa</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              {syncReadout.items.map((item, idx) => {
                const pal = STATION_PALETTE[idx] || STATION_PALETTE[0];
                return (
                  <div key={`${item.icao}-${idx}`} className="flex items-center gap-2">
                    <span className={`font-bold ${pal.badgeText}`}>{item.icao}:</span>
                    <span className="text-slate-200">
                      T {formatTemp(item.tEnv, unit)} / Td {formatTemp(item.tdEnv, unit)}
                    </span>
                    <span className="text-slate-400">
                      RH {item.rh}% · θ {item.thetaK}K · {item.windKt}kt@{item.windDir}°
                    </span>
                  </div>
                );
              })}
              {syncReadout.items.length >= 2 && (
                <div className="text-amber-300 font-semibold border-l border-slate-700 pl-3">
                  ΔT {(syncReadout.items[1].tEnv - syncReadout.items[0].tEnv).toFixed(1)}°C · ΔTd{' '}
                  {(syncReadout.items[1].tdEnv - syncReadout.items[0].tdEnv).toFixed(1)}°C
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="text-slate-400 flex items-center gap-2">
            <Crosshair className="w-3.5 h-3.5 text-slate-500" />
            <span>
              Hover any Skew-T profile to synchronize isobar inspection and compute level-by-level ΔT / ΔTd gradients.
            </span>
          </div>
        )}
      </div>

      {/* ── 3. SKEW-T COMPARISON VIEWPORT (SIDE-BY-SIDE OR COMPOSITE OVERLAY) ── */}
      {displayMode === 'side-by-side' ? (
        <div
          className={`grid grid-cols-1 ${
            resolvedSlots.length === 3 ? 'xl:grid-cols-3' : 'lg:grid-cols-2'
          } gap-4`}
        >
          {resolvedSlots.map((slot, idx) => {
            const palette = STATION_PALETTE[idx] || STATION_PALETTE[0];
            const clipId = `skewt-cmp-clip-${idx}-${slot.station.id}`;
            return (
              <div
                key={`panel-${idx}-${slot.station.id}`}
                className="bg-[#0b1324] border border-slate-800/90 rounded-xl p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className={`font-bold ${palette.badgeText}`}>
                        {slot.station.icao}
                      </span>
                      <span className="text-white font-semibold truncate">
                        {slot.station.city}, {slot.station.country}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                      Elev {slot.station.elevationM}m · {slot.timestamp}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div
                      className={`text-xs font-bold ${
                        slot.metrics.capeJkg > 1500
                          ? 'text-rose-400'
                          : slot.metrics.capeJkg > 500
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      CAPE {slot.metrics.capeJkg} J/kg
                    </div>
                    <div className="text-[10px] text-slate-400">
                      LI {slot.metrics.liftedIndexC}°C · Shear {slot.metrics.bulkShear06Kt}kt
                    </div>
                  </div>
                </div>

                <div className="bg-[#060a14] border border-slate-800 rounded-lg overflow-hidden">
                  <svg
                    viewBox={`0 0 ${SKEWT_SVG_W} ${SKEWT_SVG_H}`}
                    onPointerDown={handlePointerProbe}
                    onPointerMove={handlePointerProbe}
                    onPointerLeave={() => setSyncPressureHpa(null)}
                    className="w-full h-auto block cursor-crosshair select-none touch-none"
                  >
                    {renderSkewTGrid(clipId)}
                    <g clipPath={`url(#${clipId})`}>
                      {layers.parcelPath && slot.capePolygon && (
                        <polygon
                          points={slot.capePolygon}
                          fill={palette.capeFill}
                          stroke={palette.capeStroke}
                          strokeWidth="0.75"
                        />
                      )}
                      {layers.parcelPath && slot.cinPolygon && (
                        <polygon
                          points={slot.cinPolygon}
                          fill="rgba(59, 130, 246, 0.20)"
                          stroke="rgba(59, 130, 246, 0.4)"
                          strokeWidth="0.75"
                        />
                      )}
                      {layers.parcelPath && slot.parcelLine && (
                        <polyline
                          points={slot.parcelLine}
                          fill="none"
                          stroke={palette.parcelStroke}
                          strokeWidth="2"
                          strokeDasharray="6 3"
                        />
                      )}
                      {layers.parcelPath && showLevelMarkers && (
                        <>
                          <circle
                            cx={tempPressureToX(slot.metrics.launchT, slot.metrics.launchP)}
                            cy={pressureToY(slot.metrics.launchP)}
                            r={3.5}
                            fill={palette.parcelStroke}
                            stroke="#060a14"
                            strokeWidth="1"
                          />
                          {slot.metrics.lclP && (
                            <text
                              x={tempPressureToX(slot.metrics.lclT, slot.metrics.lclP) + 8}
                              y={pressureToY(slot.metrics.lclP) + 3}
                              fill="#22d3ee"
                              fontSize="9"
                              fontFamily="JetBrains Mono"
                              fontWeight="bold"
                            >
                              LCL {slot.metrics.lclP}hPa
                            </text>
                          )}
                          {slot.metrics.lfcP && (
                            <line
                              x1={SKEWT_PLOT_LEFT}
                              y1={pressureToY(slot.metrics.lfcP)}
                              x2={SKEWT_PLOT_RIGHT}
                              y2={pressureToY(slot.metrics.lfcP)}
                              stroke="rgba(251, 191, 36, 0.45)"
                              strokeWidth="1"
                              strokeDasharray="3 4"
                            />
                          )}
                          {slot.metrics.elP && (
                            <line
                              x1={SKEWT_PLOT_LEFT}
                              y1={pressureToY(slot.metrics.elP)}
                              x2={SKEWT_PLOT_RIGHT}
                              y2={pressureToY(slot.metrics.elP)}
                              stroke="rgba(244, 63, 94, 0.45)"
                              strokeWidth="1"
                              strokeDasharray="3 4"
                            />
                          )}
                        </>
                      )}
                      <polyline
                        points={slot.dewLine}
                        fill="none"
                        stroke={palette.dewStroke}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <polyline
                        points={slot.tempLine}
                        fill="none"
                        stroke={palette.tempStroke}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      {syncPressureHpa !== null && (
                        <line
                          x1={SKEWT_PLOT_LEFT}
                          y1={pressureToY(syncPressureHpa)}
                          x2={SKEWT_PLOT_RIGHT}
                          y2={pressureToY(syncPressureHpa)}
                          stroke="#22d3ee"
                          strokeWidth="1.2"
                          strokeDasharray="4 3"
                        />
                      )}
                    </g>

                    {/* Wind Barbs */}
                    {layers.windBarbs && (
                      <g>
                        <line
                          x1={SKEWT_PLOT_RIGHT + 36}
                          y1={SKEWT_PLOT_TOP}
                          x2={SKEWT_PLOT_RIGHT + 36}
                          y2={SKEWT_PLOT_BOTTOM}
                          stroke="rgba(51, 65, 85, 0.8)"
                          strokeWidth="1"
                        />
                        {slot.metrics.sortedLevels.map((lvl) => {
                          const y = pressureToY(lvl.pressureHpa);
                          const spd = lvl.windSpeedKt;
                          const pennants = Math.floor(spd / 50);
                          const fullBarbs = Math.floor((spd % 50) / 10);
                          const halfBarb = spd % 10 >= 5 ? 1 : 0;
                          return (
                            <g key={`wb-${idx}-${lvl.pressureHpa}`} transform={`translate(${SKEWT_PLOT_RIGHT + 36}, ${y})`}>
                              <circle cx={0} cy={0} r={2} fill={palette.parcelStroke} />
                              <g transform={`rotate(${lvl.windDirectionDeg})`}>
                                <line x1={0} y1={0} x2={0} y2={-20} stroke="#cbd5e1" strokeWidth="1.2" />
                                {Array.from({ length: pennants }).map((_, i) => (
                                  <polygon
                                    key={`p-${i}`}
                                    points={`0,${-20 + i * 5} 7,${-17 + i * 5} 0,${-15 + i * 5}`}
                                    fill={palette.parcelStroke}
                                  />
                                ))}
                                {Array.from({ length: fullBarbs }).map((_, i) => {
                                  const yPos = -20 + pennants * 6 + i * 3.5;
                                  return (
                                    <line
                                      key={`f-${i}`}
                                      x1={0}
                                      y1={yPos}
                                      x2={7}
                                      y2={yPos - 2}
                                      stroke="#cbd5e1"
                                      strokeWidth="1.2"
                                    />
                                  );
                                })}
                                {halfBarb === 1 && (
                                  <line
                                    x1={0}
                                    y1={-20 + pennants * 6 + fullBarbs * 3.5}
                                    x2={4}
                                    y2={-21 + pennants * 6 + fullBarbs * 3.5}
                                    stroke="#cbd5e1"
                                    strokeWidth="1.2"
                                  />
                                )}
                              </g>
                              <text x={22} y={3} fill="#94a3b8" fontSize="8" fontFamily="JetBrains Mono">
                                {spd}kt
                              </text>
                            </g>
                          );
                        })}
                      </g>
                    )}
                  </svg>
                </div>

                {/* Compact Legend & Indices Footer */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono tabular-nums bg-[#060a14] border border-slate-800/80 rounded-lg p-2">
                  <div>
                    <span className="text-slate-400 block">CIN / 3CAPE</span>
                    <strong className="text-cyan-300">{slot.metrics.cinJkg} / {slot.metrics.cape03KmJkg} J/kg</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">PWAT / DCAPE</span>
                    <strong className="text-white">{slot.metrics.precipitableWaterMm}mm · {slot.metrics.dcapeJkg}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">850 θe / LFC</span>
                    <strong className="text-amber-300">{slot.metrics.thetaE850K}K · {slot.metrics.lfcP ? `${slot.metrics.lfcP}hPa` : 'None'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">700–500 LR</span>
                    <strong className="text-emerald-300">{slot.metrics.lapseRate700500Ckm} °C/km</strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ── COMPOSITE OVERLAY SKEW-T CANVAS & SIDE-BY-SIDE PARCEL SCORECARD ── */
        <div className="bg-[#0b1324] border border-slate-800/90 rounded-xl p-3 sm:p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              {resolvedSlots.map((slot, idx) => {
                const pal = STATION_PALETTE[idx] || STATION_PALETTE[0];
                return (
                  <div key={`ov-leg-${idx}`} className="flex items-center gap-2">
                    <span className={`w-4 h-0.5 inline-block ${pal.tempDotClass}`} />
                    <span className={`font-bold ${pal.badgeText}`}>{slot.station.icao} T</span>
                    <span className={`w-4 h-0.5 inline-block ${pal.dewDotClass}`} />
                    <span className="text-slate-300">Td</span>
                    <span className={`w-3.5 h-0.5 inline-block border-t-2 border-dashed border-current ${pal.badgeText}`} />
                    <span className="text-slate-400">{parcelLiftMode} Parcel</span>
                  </div>
                );
              })}
            </div>
            <span className="text-[10px] text-slate-400">
              Solid: {resolvedSlots[0]?.station.icao} · Dashed: {resolvedSlots.slice(1).map((s) => s.station.icao).join(', ')} · Parcel Mode: {parcelLiftMode}
            </span>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-7 bg-[#060a14] border border-slate-800 rounded-xl overflow-hidden w-full">
              <svg
                ref={overlaySvgRef}
                viewBox={`0 0 ${SKEWT_SVG_W} ${SKEWT_SVG_H}`}
                onPointerDown={handlePointerProbe}
                onPointerMove={handlePointerProbe}
                onPointerLeave={() => setSyncPressureHpa(null)}
                className="w-full h-auto block cursor-crosshair select-none touch-none"
              >
                {renderSkewTGrid('skewt-overlay-clip')}
                <g clipPath={`url(#skewt-overlay-clip)`}>
                  {resolvedSlots.map((slot, idx) => {
                    const pal = STATION_PALETTE[idx] || STATION_PALETTE[0];
                    const isPrimary = idx === 0;
                    const lclY = pressureToY(slot.metrics.lclP);
                    const lclX = tempPressureToX(slot.metrics.lclT, slot.metrics.lclP);
                    return (
                      <g key={`ov-trace-${idx}-${slot.station.id}`}>
                        {layers.parcelPath && slot.capePolygon && (
                          <polygon
                            points={slot.capePolygon}
                            fill={pal.capeFill}
                            opacity={isPrimary ? 1 : 0.72}
                          />
                        )}
                        {layers.parcelPath && isPrimary && slot.cinPolygon && (
                          <polygon points={slot.cinPolygon} fill="rgba(59, 130, 246, 0.18)" />
                        )}
                        {layers.parcelPath && slot.parcelLine && (
                          <polyline
                            points={slot.parcelLine}
                            fill="none"
                            stroke={pal.parcelStroke}
                            strokeWidth={isPrimary ? 2.1 : 1.7}
                            strokeDasharray="6 3"
                            opacity={isPrimary ? 0.95 : 0.78}
                          />
                        )}
                        {layers.parcelPath && showLevelMarkers && (
                          <>
                            <circle
                              cx={tempPressureToX(slot.metrics.launchT, slot.metrics.launchP)}
                              cy={pressureToY(slot.metrics.launchP)}
                              r={3.5}
                              fill={pal.parcelStroke}
                              stroke="#060a14"
                              strokeWidth="1"
                            />
                            <circle
                              cx={lclX}
                              cy={lclY}
                              r={3}
                              fill="#22d3ee"
                              stroke="#060a14"
                              strokeWidth="1"
                            />
                            <text
                              x={Math.min(SKEWT_PLOT_RIGHT - 72, lclX + 6)}
                              y={lclY + (idx * 10 - 2)}
                              fill={pal.parcelStroke}
                              fontSize="8.5"
                              fontFamily="JetBrains Mono"
                              fontWeight="bold"
                            >
                              {slot.station.icao} LCL {slot.metrics.lclP}
                            </text>
                            {slot.metrics.lfcP && (
                              <line
                                x1={SKEWT_PLOT_LEFT}
                                y1={pressureToY(slot.metrics.lfcP)}
                                x2={SKEWT_PLOT_LEFT + 34}
                                y2={pressureToY(slot.metrics.lfcP)}
                                stroke={pal.parcelStroke}
                                strokeWidth="1.5"
                              />
                            )}
                            {slot.metrics.elP && (
                              <line
                                x1={SKEWT_PLOT_RIGHT - 34}
                                y1={pressureToY(slot.metrics.elP)}
                                x2={SKEWT_PLOT_RIGHT}
                                y2={pressureToY(slot.metrics.elP)}
                                stroke={pal.tempStroke}
                                strokeWidth="1.5"
                                strokeDasharray="3 2"
                              />
                            )}
                          </>
                        )}
                        <polyline
                          points={slot.dewLine}
                          fill="none"
                          stroke={pal.dewStroke}
                          strokeWidth={isPrimary ? 2.5 : 2}
                          strokeDasharray={isPrimary ? undefined : '5 3'}
                          strokeLinecap="round"
                        />
                        <polyline
                          points={slot.tempLine}
                          fill="none"
                          stroke={pal.tempStroke}
                          strokeWidth={isPrimary ? 2.8 : 2.2}
                          strokeDasharray={isPrimary ? undefined : '7 3'}
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}

                  {syncPressureHpa !== null && (
                    <line
                      x1={SKEWT_PLOT_LEFT}
                      y1={pressureToY(syncPressureHpa)}
                      x2={SKEWT_PLOT_RIGHT}
                      y2={pressureToY(syncPressureHpa)}
                      stroke="#22d3ee"
                      strokeWidth="1.3"
                      strokeDasharray="4 3"
                    />
                  )}
                </g>
              </svg>
            </div>

            {/* Side-by-Side Parcel Lift & Instability Indices Scorecard */}
            <div className="xl:col-span-5 space-y-3">
              <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                    Side-by-Side Parcel Lift &amp; Instability ({parcelLiftMode})
                  </div>
                  <span className="text-[10px] font-mono text-cyan-400">
                    {parcelLiftMode === 'SB'
                      ? 'Surface-Based'
                      : parcelLiftMode === 'ML'
                      ? '100 hPa Mixed Layer'
                      : 'Most Unstable ≤300 hPa'}
                  </span>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    resolvedSlots.length === 3 ? 'sm:grid-cols-3 xl:grid-cols-1' : 'sm:grid-cols-2 xl:grid-cols-2'
                  } gap-2.5`}
                >
                  {resolvedSlots.map((slot, idx) => {
                    const pal = STATION_PALETTE[idx] || STATION_PALETTE[0];
                    const m = slot.metrics;
                    return (
                      <div
                        key={`sc-${slot.station.id}-${idx}`}
                        className={`bg-[#0b1324] border ${pal.accentBorder} rounded-lg p-2.5 space-y-2 text-[11px] font-mono tabular-nums`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-1.5">
                          <div className="min-w-0">
                            <span className={`font-bold ${pal.badgeText}`}>{slot.station.icao}</span>
                            <span className="text-slate-300 ml-1.5 truncate">{slot.station.city}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            @{m.launchP} hPa
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="bg-[#060a14] border border-slate-800/80 rounded px-2 py-1">
                            <span className="text-[9px] text-slate-400 block">{parcelLiftMode} CAPE</span>
                            <strong
                              className={`text-xs ${
                                m.capeJkg > 1500
                                  ? 'text-rose-400'
                                  : m.capeJkg > 500
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {m.capeJkg.toLocaleString()} J/kg
                            </strong>
                          </div>
                          <div className="bg-[#060a14] border border-slate-800/80 rounded px-2 py-1">
                            <span className="text-[9px] text-slate-400 block">0–3 km CAPE</span>
                            <strong className="text-xs text-orange-300">{m.cape03KmJkg} J/kg</strong>
                          </div>
                          <div className="bg-[#060a14] border border-slate-800/80 rounded px-2 py-1">
                            <span className="text-[9px] text-slate-400 block">CIN / DCAPE</span>
                            <strong className="text-xs text-cyan-300">
                              {m.cinJkg} / {m.dcapeJkg}
                            </strong>
                          </div>
                          <div className="bg-[#060a14] border border-slate-800/80 rounded px-2 py-1">
                            <span className="text-[9px] text-slate-400 block">LI · K-Index</span>
                            <strong className="text-xs text-white">
                              {m.liftedIndexC}° · {m.kIndexC}°
                            </strong>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1 pt-0.5 text-[10px] text-slate-300">
                          <div>
                            <span className="text-slate-500 block text-[9px]">LCL</span>
                            <span>{m.lclP}hPa ({m.lclM}m)</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[9px]">LFC</span>
                            <span>{m.lfcP ? `${m.lfcP}hPa` : 'None'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[9px]">EL</span>
                            <span>{m.elP ? `${m.elP}hPa` : 'None'}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between border-t border-slate-800/80 pt-1.5 text-[10px] text-slate-400">
                          <span>0–6km Shear: <strong className="text-slate-200">{m.bulkShear06Kt} kt</strong></span>
                          <span>PWAT: <strong className="text-sky-300">{m.precipitableWaterMm} mm</strong></span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {resolvedSlots.length >= 2 && (
                  <div className="bg-[#0b1324] border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono tabular-nums space-y-1">
                    <div className="text-[10px] text-cyan-300 font-bold uppercase tracking-wider">
                      Pairwise Differential ({resolvedSlots[1].station.icao} − {resolvedSlots[0].station.icao})
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-slate-300">
                      <div>
                        ΔCAPE:{' '}
                        <strong className="text-white">
                          {resolvedSlots[1].metrics.capeJkg - resolvedSlots[0].metrics.capeJkg >= 0 ? '+' : ''}
                          {(resolvedSlots[1].metrics.capeJkg - resolvedSlots[0].metrics.capeJkg).toLocaleString()} J/kg
                        </strong>
                      </div>
                      <div>
                        Δ3CAPE:{' '}
                        <strong className="text-orange-300">
                          {resolvedSlots[1].metrics.cape03KmJkg - resolvedSlots[0].metrics.cape03KmJkg >= 0 ? '+' : ''}
                          {resolvedSlots[1].metrics.cape03KmJkg - resolvedSlots[0].metrics.cape03KmJkg} J/kg
                        </strong>
                      </div>
                      <div>
                        ΔDCAPE:{' '}
                        <strong className="text-cyan-300">
                          {resolvedSlots[1].metrics.dcapeJkg - resolvedSlots[0].metrics.dcapeJkg >= 0 ? '+' : ''}
                          {resolvedSlots[1].metrics.dcapeJkg - resolvedSlots[0].metrics.dcapeJkg} J/kg
                        </strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. NETWORK-WIDE DIURNAL PARCEL PERTURBATION CONTROLS ── */}
      <div className="bg-[#0b1324] border border-slate-800/90 p-3.5 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2 shrink-0">
          <Sliders className="w-4 h-4 text-cyan-400" />
          <div>
            <div className="text-xs font-mono font-bold text-white uppercase tracking-wider">
              Regional Boundary-Layer Perturbation
            </div>
            <div className="text-[11px] text-slate-400">
              Simulate uniform diurnal heating or moisture advection across all stations
            </div>
          </div>
        </div>

        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-mono">
              <span className="text-slate-400 flex items-center gap-1">
                <Thermometer className="w-3 h-3 text-rose-400" /> Network ΔT
              </span>
              <span className="text-rose-400 font-bold tabular-nums">
                {surfaceTempDelta >= 0 ? `+${surfaceTempDelta}` : surfaceTempDelta}°C
              </span>
            </div>
            <input
              type="range"
              min={-4}
              max={6}
              step={0.5}
              value={surfaceTempDelta}
              onChange={(e) => setSurfaceTempDelta(parseFloat(e.target.value))}
              className="w-full accent-rose-500 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-mono">
              <span className="text-slate-400 flex items-center gap-1">
                <Droplets className="w-3 h-3 text-emerald-400" /> Network ΔTd
              </span>
              <span className="text-emerald-400 font-bold tabular-nums">
                {surfaceDewDelta >= 0 ? `+${surfaceDewDelta}` : surfaceDewDelta}°C
              </span>
            </div>
            <input
              type="range"
              min={-4}
              max={4}
              step={0.5}
              value={surfaceDewDelta}
              onChange={(e) => setSurfaceDewDelta(parseFloat(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setSurfaceTempDelta(0);
            setSurfaceDewDelta(0);
          }}
          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-mono flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
          <span>Reset</span>
        </button>
      </div>

      {/* ── 4B. COMPARATIVE HODOGRAPH & THERMAL ADVECTION LAYER ANALYSIS ── */}
      {showHodographAdvection && (
        <div className="bg-[#0b1324] border border-amber-500/40 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div>
              <h4 className="text-xs font-mono font-bold text-amber-300 uppercase tracking-wider flex items-center gap-2">
                <Compass className="w-4 h-4 text-amber-400" />
                <span>Hodograph Kinematics &amp; Thermal Advection Layer Analysis</span>
              </h4>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                Geostrophic wind veering/backing thermal advection (°C/hr), Bunkers Right-Mover storm motion &amp; 0–3 km SRH
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setColorByAdvection((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  colorByAdvection
                    ? 'bg-amber-600/20 border-amber-500/60 text-amber-200 font-semibold'
                    : 'bg-[#060a14] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>{colorByAdvection ? 'Color: Thermal Advection' : 'Color: Altitude Layers'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSrhBunkers((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  showSrhBunkers
                    ? 'bg-cyan-600/20 border-cyan-500/60 text-cyan-200 font-semibold'
                    : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {showSrhBunkers ? 'SRH & Bunkers RM: On' : 'SRH & Bunkers RM: Off'}
              </button>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 ${
              resolvedSlots.length === 3 ? 'xl:grid-cols-3' : 'lg:grid-cols-2'
            } gap-4`}
          >
            {resolvedSlots.map((slot, idx) => {
              const palette = STATION_PALETTE[idx] || STATION_PALETTE[0];
              const hodo = slot.hodograph;
              const maxKt = Math.max(85, ...hodo.vectors.map((v) => Math.hypot(v.uKt, v.vKt) + 10));
              const scaleR = (val: number) => (val / maxKt) * 104;
              const cx = 125;
              const cy = 125;

              const rmX = cx + scaleR(hodo.bunkersRight.uKt);
              const rmY = cy - scaleR(hodo.bunkersRight.vKt);

              // 0-3 km SRH polygon points connecting Bunkers RM to 0-3km wind trace
              const lowVectors = hodo.vectors.filter((v) => v.heightM <= 3500);
              const srhPolyPts =
                showSrhBunkers && lowVectors.length >= 2
                  ? [
                      `${rmX.toFixed(1)},${rmY.toFixed(1)}`,
                      ...lowVectors.map(
                        (v) => `${(cx + scaleR(v.uKt)).toFixed(1)},${(cy - scaleR(v.vKt)).toFixed(1)}`
                      ),
                    ].join(' ')
                  : '';

              // Closest vector node when synchronized Skew-T probe is active
              const probedVec =
                syncPressureHpa !== null
                  ? hodo.vectors.reduce((prev, curr) =>
                      Math.abs(curr.pressureHpa - syncPressureHpa) < Math.abs(prev.pressureHpa - syncPressureHpa)
                        ? curr
                        : prev
                    )
                  : null;

              const getSegmentColor = (pBot: number, heightM: number) => {
                if (colorByAdvection) {
                  const matchedLayer = hodo.advectionLayers.find(
                    (l) => pBot <= l.pBottomHpa + 40 && pBot >= l.pTopHpa - 40
                  );
                  if (matchedLayer?.regime === 'Warm Advection') return '#f97316';
                  if (matchedLayer?.regime === 'Cold Advection') return '#38bdf8';
                  return '#94a3b8';
                }
                if (heightM < 3000) return '#f43f5e';
                if (heightM < 6000) return '#f59e0b';
                if (heightM < 10000) return '#10b981';
                return '#38bdf8';
              };

              return (
                <div
                  key={`hodo-card-${slot.station.id}-${idx}`}
                  className="bg-[#060a14] border border-slate-800 rounded-xl p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-mono">
                        <span className={`font-bold ${palette.badgeText}`}>{slot.station.icao}</span>
                        <span className="text-white font-semibold truncate">{slot.station.city}</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                        {hodo.dominantRegime}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums text-[10px] shrink-0">
                      <div className="text-amber-300 font-bold">
                        0–3km SRH {hodo.srh03KmM2s2} m²/s²
                      </div>
                      <div className="text-slate-400">0–1km {hodo.srh01KmM2s2} m²/s²</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                    {/* Polar Hodograph SVG */}
                    <div className="sm:col-span-6 flex flex-col items-center">
                      <svg viewBox="0 0 250 250" className="w-full max-w-[225px] h-auto">
                        {[20, 40, 60, 80].map((kt) => {
                          const r = scaleR(kt);
                          return (
                            <g key={`hr-${kt}`}>
                              <circle
                                cx={cx}
                                cy={cy}
                                r={r}
                                fill="none"
                                stroke="rgba(51, 65, 85, 0.55)"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                              />
                              <text
                                x={cx + 3}
                                y={cy - r + 9}
                                fill="#64748b"
                                fontSize="7.5"
                                fontFamily="JetBrains Mono"
                              >
                                {kt}
                              </text>
                            </g>
                          );
                        })}
                        <line x1={12} y1={cy} x2={238} y2={cy} stroke="rgba(51,65,85,0.6)" strokeWidth="1" />
                        <line x1={cx} y1={12} x2={cx} y2={238} stroke="rgba(51,65,85,0.6)" strokeWidth="1" />

                        {/* 0-3 km SRH Shaded Sector */}
                        {srhPolyPts && (
                          <polygon
                            points={srhPolyPts}
                            fill="rgba(245, 158, 11, 0.16)"
                            stroke="rgba(245, 158, 11, 0.4)"
                            strokeWidth="1"
                          />
                        )}

                        {/* Wind Shear Vector Segments Colored by Thermal Advection or Altitude */}
                        {hodo.vectors.slice(0, -1).map((vec, vIdx) => {
                          const next = hodo.vectors[vIdx + 1];
                          const x1 = cx + scaleR(vec.uKt);
                          const y1 = cy - scaleR(vec.vKt);
                          const x2 = cx + scaleR(next.uKt);
                          const y2 = cy - scaleR(next.vKt);
                          const stroke = getSegmentColor(vec.pressureHpa, vec.heightM);
                          return (
                            <line
                              key={`seg-${vIdx}`}
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke={stroke}
                              strokeWidth="2.4"
                              strokeLinecap="round"
                            />
                          );
                        })}

                        {/* Level Nodes */}
                        {hodo.vectors.map((vec, vIdx) => {
                          const x = cx + scaleR(vec.uKt);
                          const y = cy - scaleR(vec.vKt);
                          const isProbed = probedVec?.pressureHpa === vec.pressureHpa;
                          return (
                            <g key={`hn-${vec.pressureHpa}`}>
                              <circle
                                cx={x}
                                cy={y}
                                r={isProbed ? 4.5 : 2.8}
                                fill={isProbed ? '#22d3ee' : getSegmentColor(vec.pressureHpa, vec.heightM)}
                                stroke="#060a14"
                                strokeWidth="1"
                              />
                              {vIdx % 3 === 0 && (
                                <text
                                  x={x + 4}
                                  y={y - 3}
                                  fill="#94a3b8"
                                  fontSize="7"
                                  fontFamily="JetBrains Mono"
                                >
                                  {vec.pressureHpa}
                                </text>
                              )}
                            </g>
                          );
                        })}

                        {/* Bunkers Right-Mover (RM) Storm Motion Marker */}
                        {showSrhBunkers && (
                          <g>
                            <circle
                              cx={rmX}
                              cy={rmY}
                              r={4.5}
                              fill="#060a14"
                              stroke="#22d3ee"
                              strokeWidth="1.8"
                            />
                            <text
                              x={rmX + 6}
                              y={rmY + 3}
                              fill="#22d3ee"
                              fontSize="8"
                              fontWeight="bold"
                              fontFamily="JetBrains Mono"
                            >
                              RM
                            </text>
                          </g>
                        )}
                      </svg>

                      <div className="flex flex-wrap items-center justify-center gap-2.5 text-[9px] font-mono text-slate-400 mt-1">
                        {colorByAdvection ? (
                          <>
                            <span className="flex items-center gap-1 text-orange-400">
                              <span className="w-2 h-0.5 bg-orange-500 inline-block" /> WAA (Veer)
                            </span>
                            <span className="flex items-center gap-1 text-sky-400">
                              <span className="w-2 h-0.5 bg-sky-400 inline-block" /> CAA (Back)
                            </span>
                            <span className="flex items-center gap-1 text-slate-400">
                              <span className="w-2 h-0.5 bg-slate-400 inline-block" /> Neutral
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-rose-400">0–3km</span>
                            <span className="text-amber-400">3–6km</span>
                            <span className="text-emerald-400">6–10km</span>
                            <span className="text-sky-400">Jet</span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Thermal Advection Layer Ladder & Kinematics */}
                    <div className="sm:col-span-6 space-y-2 text-[10px] font-mono tabular-nums">
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="bg-[#0b1324] border border-slate-800 rounded p-2">
                          <span className="text-slate-400 block text-[9px]">BUNKERS RM VECTOR</span>
                          <strong className="text-cyan-300 text-xs">
                            {String(hodo.bunkersRight.dirDeg).padStart(3, '0')}° / {hodo.bunkersRight.spdKt} kt
                          </strong>
                        </div>
                        <div className="bg-[#0b1324] border border-slate-800 rounded p-2">
                          <span className="text-slate-400 block text-[9px]">0–1 / 0–6 KM SHEAR</span>
                          <strong className="text-white text-xs">
                            {hodo.bulkShear01Kt} / {hodo.bulkShear06Kt} kt
                          </strong>
                        </div>
                      </div>

                      <div className="bg-[#0b1324] border border-slate-800 rounded-lg divide-y divide-slate-800/70">
                        {hodo.advectionLayers.map((layer) => {
                          const isWaa = layer.regime === 'Warm Advection';
                          const isCaa = layer.regime === 'Cold Advection';
                          return (
                            <div
                              key={layer.layerId}
                              className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="text-slate-200 font-semibold">{layer.layerLabel}</div>
                                <div className="text-[9px] text-slate-400">
                                  {layer.veeringDeg >= 0 ? `+${layer.veeringDeg}° Veer` : `${layer.veeringDeg}° Back`} · Sh {layer.layerShearKt}kt
                                </div>
                              </div>
                              <div className="text-right">
                                <div
                                  className={`font-bold ${
                                    isWaa ? 'text-orange-400' : isCaa ? 'text-sky-400' : 'text-slate-400'
                                  }`}
                                >
                                  {layer.advectionRateCPerHr >= 0
                                    ? `+${layer.advectionRateCPerHr.toFixed(2)}`
                                    : layer.advectionRateCPerHr.toFixed(2)}{' '}
                                  °C/h
                                </div>
                                <div
                                  className={`text-[9px] ${
                                    isWaa ? 'text-orange-300' : isCaa ? 'text-sky-300' : 'text-slate-500'
                                  }`}
                                >
                                  {isWaa ? 'WAA' : isCaa ? 'CAA' : 'Neutral'}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 5. REGIONAL INSTABILITY GRADIENT MATRIX & SYNOPTIC DIAGNOSTICS ── */}
      <div className="bg-[#0b1324] border border-slate-800/90 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-white uppercase tracking-wider">
            <Activity className="w-4 h-4 text-cyan-400" />
            <span>Regional Atmospheric Instability Gradient Matrix</span>
          </div>
          {primaryGradient && (
            <div className="text-xs font-mono text-slate-400 tabular-nums">
              {resolvedSlots[0].station.icao} → {resolvedSlots[1].station.icao}
              <span className="mx-1.5 text-slate-600">·</span>
              <span className="text-slate-200">{primaryGradient.distanceKm.toLocaleString()} km ({primaryGradient.bearing})</span>
            </div>
          )}
        </div>

        {primaryGradient && (
          <div className="bg-[#060a14] border border-slate-800 rounded-lg p-3 text-xs text-slate-300 leading-relaxed">
            <span className="font-mono font-bold text-cyan-300 mr-2">
              {primaryGradient.regimeClassification}:
            </span>
            {primaryGradient.analyticalSummary}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-[#060a14] text-slate-400 border-b border-slate-800 text-[11px]">
              <tr>
                <th className="px-3 py-2">Thermodynamic Parameter</th>
                {resolvedSlots.map((slot, idx) => (
                  <th key={`hdr-${idx}`} className={`px-3 py-2 text-right ${STATION_PALETTE[idx]?.badgeText || 'text-white'}`}>
                    {slot.station.icao} ({slot.station.city})
                  </th>
                ))}
                {primaryGradient && (
                  <>
                    <th className="px-3 py-2 text-right text-cyan-300">Δ (B − A)</th>
                    <th className="px-3 py-2 text-right text-slate-300">Gradient / 100 km</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-200">
              {[
                {
                  label: `${parcelLiftMode} Parcel CAPE (J/kg)`,
                  values: resolvedSlots.map((s) => `${s.metrics.capeJkg.toLocaleString()}`),
                  delta: primaryGradient
                    ? `${primaryGradient.deltaCapeJkg >= 0 ? '+' : ''}${primaryGradient.deltaCapeJkg.toLocaleString()} J/kg`
                    : '—',
                  grad: primaryGradient
                    ? `${primaryGradient.capeGradientPer100Km >= 0 ? '+' : ''}${primaryGradient.capeGradientPer100Km}`
                    : '—',
                },
                {
                  label: '0–3 km Low-Level CAPE (J/kg)',
                  values: resolvedSlots.map((s) => `${s.metrics.cape03KmJkg.toLocaleString()}`),
                  delta:
                    resolvedSlots.length >= 2
                      ? `${resolvedSlots[1].metrics.cape03KmJkg - resolvedSlots[0].metrics.cape03KmJkg >= 0 ? '+' : ''}${resolvedSlots[1].metrics.cape03KmJkg - resolvedSlots[0].metrics.cape03KmJkg} J/kg`
                      : '—',
                  grad: '—',
                },
                {
                  label: 'Downdraft CAPE / DCAPE (J/kg)',
                  values: resolvedSlots.map((s) => `${s.metrics.dcapeJkg.toLocaleString()}`),
                  delta:
                    resolvedSlots.length >= 2
                      ? `${resolvedSlots[1].metrics.dcapeJkg - resolvedSlots[0].metrics.dcapeJkg >= 0 ? '+' : ''}${resolvedSlots[1].metrics.dcapeJkg - resolvedSlots[0].metrics.dcapeJkg} J/kg`
                      : '—',
                  grad: '—',
                },
                {
                  label: 'Convective Inhibition CIN (J/kg)',
                  values: resolvedSlots.map((s) => `${s.metrics.cinJkg}`),
                  delta:
                    resolvedSlots.length >= 2
                      ? `${resolvedSlots[1].metrics.cinJkg - resolvedSlots[0].metrics.cinJkg >= 0 ? '+' : ''}${resolvedSlots[1].metrics.cinJkg - resolvedSlots[0].metrics.cinJkg} J/kg`
                      : '—',
                  grad: '—',
                },
                {
                  label: 'Lifted Index (500 hPa °C)',
                  values: resolvedSlots.map((s) => `${s.metrics.liftedIndexC}°C`),
                  delta: primaryGradient
                    ? `${primaryGradient.deltaLiC >= 0 ? '+' : ''}${primaryGradient.deltaLiC}°C`
                    : '—',
                  grad:
                    primaryGradient
                      ? `${((primaryGradient.deltaLiC / Math.max(1, primaryGradient.distanceKm / 100))).toFixed(2)} °C`
                      : '—',
                },
                {
                  label: '850 hPa Equivalent Potential Temp (θe)',
                  values: resolvedSlots.map((s) => `${s.metrics.thetaE850K} K`),
                  delta: primaryGradient
                    ? `${primaryGradient.deltaThetaE850K >= 0 ? '+' : ''}${primaryGradient.deltaThetaE850K} K`
                    : '—',
                  grad: primaryGradient
                    ? `${primaryGradient.thetaEGradientPer100Km >= 0 ? '+' : ''}${primaryGradient.thetaEGradientPer100Km} K`
                    : '—',
                },
                {
                  label: '700–500 hPa Mid-Level Lapse Rate',
                  values: resolvedSlots.map((s) => `${s.metrics.lapseRate700500Ckm} °C/km`),
                  delta: primaryGradient
                    ? `${primaryGradient.deltaLapseRateCkm >= 0 ? '+' : ''}${primaryGradient.deltaLapseRateCkm} °C/km`
                    : '—',
                  grad: '—',
                },
                {
                  label: 'K-Index / Total Totals',
                  values: resolvedSlots.map((s) => `${s.metrics.kIndexC}° / ${s.metrics.totalTotals}`),
                  delta:
                    resolvedSlots.length >= 2
                      ? `${(resolvedSlots[1].metrics.kIndexC - resolvedSlots[0].metrics.kIndexC).toFixed(1)}°`
                      : '—',
                  grad: '—',
                },
                {
                  label: 'Precipitable Water (PWAT)',
                  values: resolvedSlots.map((s) => `${s.metrics.precipitableWaterMm} mm`),
                  delta: primaryGradient
                    ? `${primaryGradient.deltaPwatMm >= 0 ? '+' : ''}${primaryGradient.deltaPwatMm} mm`
                    : '—',
                  grad:
                    primaryGradient
                      ? `${(primaryGradient.deltaPwatMm / Math.max(1, primaryGradient.distanceKm / 100)).toFixed(2)} mm`
                      : '—',
                },
                {
                  label: '0–6 km Deep Bulk Wind Shear',
                  values: resolvedSlots.map((s) => `${s.metrics.bulkShear06Kt} kt`),
                  delta: primaryGradient
                    ? `${primaryGradient.deltaShear06Kt >= 0 ? '+' : ''}${primaryGradient.deltaShear06Kt} kt`
                    : '—',
                  grad: '—',
                },
                {
                  label: 'LCL / 0°C Freezing Level',
                  values: resolvedSlots.map((s) => `${s.metrics.lclM}m / ${s.metrics.freezingLevelM.toLocaleString()}m`),
                  delta:
                    resolvedSlots.length >= 2
                      ? `${resolvedSlots[1].metrics.freezingLevelM - resolvedSlots[0].metrics.freezingLevelM >= 0 ? '+' : ''}${(resolvedSlots[1].metrics.freezingLevelM - resolvedSlots[0].metrics.freezingLevelM).toLocaleString()} m`
                      : '—',
                  grad: '—',
                },
              ].map((row) => (
                <tr key={row.label} className="hover:bg-slate-800/40 transition-colors">
                  <td className="px-3 py-2 text-slate-300">{row.label}</td>
                  {row.values.map((val, idx) => (
                    <td key={`val-${idx}`} className="px-3 py-2 text-right font-semibold text-white">
                      {val}
                    </td>
                  ))}
                  {primaryGradient && (
                    <>
                      <td className="px-3 py-2 text-right text-cyan-300 font-semibold">{row.delta}</td>
                      <td className="px-3 py-2 text-right text-slate-400">{row.grad}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
