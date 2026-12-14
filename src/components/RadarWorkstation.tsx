import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Satellite,
  Zap,
  AlertTriangle,
  ShieldAlert,
  Search,
  Download,
  Crosshair,
  Eye,
  Waves,
  Thermometer,
  Sparkles,
  Clock,
  Filter,
  CheckCircle2,
  Copy,
  SlidersHorizontal,
  Radio,
  ChevronDown,
  Info,
  Maximize2,
  Minimize2,
  ExternalLink,
  Target,
  Wind,
  Activity,
  Repeat,
  ArrowLeftRight,
  Gauge,
  X,
} from 'lucide-react';
import {
  WeatherStation,
  UnitSystem,
  RadarSweepFrame,
  CurrentObservation,
  StormCell,
} from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import {
  generateSatelliteSnapshot,
  buildSatelliteCanvas,
  sampleSatelliteBrightnessTempC,
  SatellitePlatform,
  SatelliteBand,
  SatelliteSnapshot,
} from '../utils/satelliteImagery';
import {
  analyzeLightningTelemetry,
  LightningStrike,
  AirportLightningStatus,
} from '../utils/lightningTelemetry';
import {
  sampleContinuousProductColor,
  RadarPaletteMode,
  VelocityPaletteMode,
  RadarColorTableOptions,
  RADAR_PALETTE_OPTIONS,
  VELOCITY_PALETTE_OPTIONS,
  rgbaToCss,
  computeBeamAltitudeKm,
  computeBeamSpreadKm,
  adjustReflectivityForBeamTilt,
  adjustVelocityForBeamTilt,
  buildPaletteLegendGradientCss,
  buildVelocityLegendGradientCss,
  easeInOutCubic,
} from '../utils/radarColorTransition';
import {
  generateRadarWindField,
  getWindVectorColor,
  sampleWindVectorAtPoint,
  analyzeRadialVelocityShear,
  sampleRadialShearAtPoint,
  getRadialShearColor,
  detectHookEchoPolygons,
  HookEchoPolygon,
} from '../utils/dopplerKinematics';
import { triggerTextDownload } from '../utils/spatialExport';
import { copyTextToClipboard } from '../utils/clipboard';
import { playSevereLightningAlertTone } from '../utils/audioAlert';
import { RadarRhiInspector } from './RadarRhiInspector';

export interface RadarWorkstationProps {
  station: WeatherStation;
  unit: UnitSystem;
  onSelectStation: (station: WeatherStation) => void;
  onOpenAlerts: () => void;
}

export type RadarProductType = 'dBZ' | 'Velocity' | 'SpectrumWidth';

const VCP_TILT_PRESETS = [0.5, 1.5, 2.4, 3.5, 6.0, 12.0] as const;

const MULTI_TILT_SEQUENCES = [
  { id: 'full_vcp', label: 'VCP-215 Full Volume', shortLabel: 'Full 6', tilts: [0.5, 1.5, 2.4, 3.5, 6.0, 12.0] },
  { id: 'severe_low', label: 'Severe Storm Slices', shortLabel: 'Severe 4', tilts: [0.5, 1.5, 2.4, 3.5] },
  { id: 'upper_core', label: 'Mid/Upper Core Cuts', shortLabel: 'Upper 4', tilts: [2.4, 3.5, 6.0, 12.0] },
  { id: 'dual_slice', label: 'Dual-Tilt Low/Mid', shortLabel: 'Dual 2', tilts: [0.5, 2.4] },
] as const;

type MultiTiltSequenceId = (typeof MULTI_TILT_SEQUENCES)[number]['id'];

export interface ArchivedSevereLightningAlert {
  id: string;
  strikeId: string;
  timestampUtc: string;
  isoTime: string;
  lat: number;
  lon: number;
  rangeKm: number;
  azimuthDeg: number;
  polarity: '+' | '-' | 'IC';
  type: string;
  peakCurrentKa: number;
  multiplicity: number;
  cellId: string;
  triggerReason: string;
  severity: 'CRITICAL' | 'SEVERE' | 'WARNING';
}

interface DensityTimePoint {
  timeLabel: string;
  relativeMin: number;
  cgDensity: number;
  totalCg: number;
  negCg: number;
  posCg: number;
  peakCurrentKa: number;
  isBreach: boolean;
}

export const RadarWorkstation: React.FC<RadarWorkstationProps> = ({
  station,
  unit,
  onSelectStation,
  onOpenAlerts,
}) => {
  const radarFrames = MeteorologicalApiService.getRadarFrames();
  const observation = MeteorologicalApiService.getCurrentObservation(station.id);

  // Radar Timeline & Scan State
  const [scanProgress, setScanProgress] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [loopMode, setLoopMode] = useState<'loop' | 'bounce' | 'once'>('loop');
  const [smoothMorphEnabled, setSmoothMorphEnabled] = useState<boolean>(true);
  const playbackDirectionRef = useRef<1 | -1>(1);

  const [elevationDeg, setElevationDeg] = useState<number>(0.5);
  const [autoVcpCycle, setAutoVcpCycle] = useState<boolean>(false);
  const [multiTiltSequence, setMultiTiltSequence] = useState<MultiTiltSequenceId>('severe_low');
  const [vcpSweepRevCount, setVcpSweepRevCount] = useState<number>(1);
  const [rhiAzimuthDeg, setRhiAzimuthDeg] = useState<number>(() => {
    const firstCell = radarFrames[0]?.stormCells?.[0];
    if (!firstCell) return 48;
    let az = Math.round((Math.atan2(firstCell.xKm, -firstCell.yKm) * 180) / Math.PI);
    if (az < 0) az += 360;
    return az;
  });
  const [showRhiRadialOnPpi, setShowRhiRadialOnPpi] = useState<boolean>(true);
  const [productType, setProductType] = useState<RadarProductType>('dBZ');
  const [radarPalette, setRadarPalette] = useState<RadarPaletteMode>('nexrad');
  const [velocityPalette, setVelocityPalette] = useState<VelocityPaletteMode>('nws_classic');
  const [nyquistMaxMs, setNyquistMaxMs] = useState<20 | 30 | 45>(30);
  const [zeroIsodopHighlight, setZeroIsodopHighlight] = useState<boolean>(false);
  const prevPaletteRef = useRef<RadarPaletteMode>('nexrad');
  const paletteAnimRafRef = useRef<number | null>(null);
  const [paletteMorphT, setPaletteMorphT] = useState<number>(1);
  const [minDbzCutoff, setMinDbzCutoff] = useState<number>(4);
  const [dbzGainOffset, setDbzGainOffset] = useState<number>(0);
  const [discreteColorBins, setDiscreteColorBins] = useState<boolean>(false);
  const [severeCoreHighlight, setSevereCoreHighlight] = useState<boolean>(true);
  const [severeCoreThresholdDbz, setSevereCoreThresholdDbz] = useState<number>(50);

  const activeMultiTiltSequence = useMemo(
    () => MULTI_TILT_SEQUENCES.find((s) => s.id === multiTiltSequence) ?? MULTI_TILT_SEQUENCES[1],
    [multiTiltSequence]
  );

  const colorTableOptions = useMemo<RadarColorTableOptions>(
    () => ({
      minDbzCutoff,
      dbzGainOffset,
      discreteSteps: discreteColorBins,
      severeCoreThresholdDbz,
      severeCoreHighlight,
      velocityPalette,
      nyquistMaxMs,
      zeroIsodopHighlight,
    }),
    [
      minDbzCutoff,
      dbzGainOffset,
      discreteColorBins,
      severeCoreThresholdDbz,
      severeCoreHighlight,
      velocityPalette,
      nyquistMaxMs,
      zeroIsodopHighlight,
    ]
  );

  const handleSelectPalette = useCallback(
    (nextPalette: RadarPaletteMode) => {
      if (nextPalette === radarPalette) return;
      if (paletteAnimRafRef.current !== null) {
        window.cancelAnimationFrame(paletteAnimRafRef.current);
        paletteAnimRafRef.current = null;
      }
      prevPaletteRef.current = radarPalette;
      setRadarPalette(nextPalette);
      setPaletteMorphT(0);

      const startTs = performance.now();
      const durationMs = 360;
      const tick = (now: number) => {
        const progress = Math.min(1, (now - startTs) / durationMs);
        setPaletteMorphT(progress);
        if (progress < 1) {
          paletteAnimRafRef.current = window.requestAnimationFrame(tick);
        } else {
          prevPaletteRef.current = nextPalette;
          paletteAnimRafRef.current = null;
        }
      };
      paletteAnimRafRef.current = window.requestAnimationFrame(tick);
    },
    [radarPalette]
  );

  useEffect(() => {
    return () => {
      if (paletteAnimRafRef.current !== null) {
        window.cancelAnimationFrame(paletteAnimRafRef.current);
      }
    };
  }, []);

  const maxScanIdx = Math.max(0, radarFrames.length - 1);
  const baseFrameIdx = Math.min(maxScanIdx, Math.max(0, Math.floor(scanProgress)));
  const nextFrameIdx = Math.min(maxScanIdx, baseFrameIdx + 1);
  const blendAlpha = smoothMorphEnabled && nextFrameIdx > baseFrameIdx ? Math.max(0, Math.min(1, scanProgress - baseFrameIdx)) : 0;
  const currentFrameIdx = Math.min(maxScanIdx, Math.max(0, Math.round(scanProgress)));

  // Real-Time Satellite Layer Options (GOES & Meteosat) — IR Cloud Top overlay optional by default
  const [isSatelliteEnabled, setIsSatelliteEnabled] = useState<boolean>(false);
  const [satellitePlatform, setSatellitePlatform] = useState<SatellitePlatform>(() =>
    station.lon >= 60 || station.lon <= -170 ? 'HIMAWARI' : station.lon <= -30 ? 'GOES' : 'METEOSAT'
  );
  const [satelliteBand, setSatelliteBand] = useState<SatelliteBand>('IR_108');
  const [satelliteOpacity, setSatelliteOpacity] = useState<number>(0.75);
  const [satelliteBlendMode, setSatelliteBlendMode] = useState<'underlay' | 'overlay'>('underlay');
  const isIrCloudTopActive = isSatelliteEnabled && satelliteBand === 'IR_108';

  const handleToggleIrCloudTop = () => {
    if (isIrCloudTopActive) {
      setIsSatelliteEnabled(false);
    } else {
      setSatelliteBand('IR_108');
      setIsSatelliteEnabled(true);
    }
  };

  // Lightning Telemetry & Threshold Configuration
  const [liveTickSec, setLiveTickSec] = useState<number>(0);
  const [severeDensityThreshold, setSevereDensityThreshold] = useState<number>(3.5);
  const [showRampSafetyRings, setShowRampSafetyRings] = useState<boolean>(true);
  const [showRangeRings, setShowRangeRings] = useState<boolean>(true);
  const [showAzimuthRadials, setShowAzimuthRadials] = useState<boolean>(true);
  const [showBeamHeightMarkers, setShowBeamHeightMarkers] = useState<boolean>(true);
  const [isCalibrationOpen, setIsCalibrationOpen] = useState<boolean>(false);
  const [sectorScanMode, setSectorScanMode] = useState<'360' | '90' | '45_wedge'>('360');
  const [isSpectrumWidthOpen, setIsSpectrumWidthOpen] = useState<boolean>(false);
  const [showWindVectors, setShowWindVectors] = useState<boolean>(false);
  const [showVelocityShear, setShowVelocityShear] = useState<boolean>(false);
  const [showHookEchoPolygons, setShowHookEchoPolygons] = useState<boolean>(true);
  const [sweepPulseEnabled, setSweepPulseEnabled] = useState<boolean>(true);
  const [showTotalLightningMapper, setShowTotalLightningMapper] = useState<boolean>(true);
  const [selectedStrikeReticle, setSelectedStrikeReticle] = useState<{
    lat: number;
    lon: number;
    xKm: number;
    yKm: number;
    id: string;
  } | null>(null);

  // Searchable Historical Severe Alerts Archive State
  const [alertSearchQuery, setAlertSearchQuery] = useState<string>('');
  const [alertSeverityFilter, setAlertSeverityFilter] = useState<'ALL' | 'CRITICAL' | 'SEVERE' | 'POS_CG' | 'TERMINAL'>('ALL');
  const [alertSortBy, setAlertSortBy] = useState<'time' | 'current' | 'range'>('time');
  const [historicalAlerts, setHistoricalAlerts] = useState<ArchivedSevereLightningAlert[]>([]);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [exportAlertsFeedback, setExportAlertsFeedback] = useState<string | null>(null);

  // Configurable Rotation Speed, Persistence Fade Trails & Notification Toggles
  const [radarRotationSpeed, setRadarRotationSpeed] = useState<number>(1.0);
  const [persistenceFadeTrail, setPersistenceFadeTrail] = useState<number>(1.0);
  const [showLightningDensityOverlay, setShowLightningDensityOverlay] = useState<boolean>(true);
  const [showCgLightningOverlay, setShowCgLightningOverlay] = useState<boolean>(true);
  const [showPosCgLayer, setShowPosCgLayer] = useState<boolean>(true);
  const [showNegCgLayer, setShowNegCgLayer] = useState<boolean>(true);
  const [showIcLightningLayer, setShowIcLightningLayer] = useState<boolean>(true);
  const [showCgPeakCurrentLabels, setShowCgPeakCurrentLabels] = useState<boolean>(true);
  const [audioChimeEnabled, setAudioChimeEnabled] = useState<boolean>(true);
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState<boolean>(false);
  const [lastNotifiedAlertId, setLastNotifiedAlertId] = useState<string | null>(null);

  // Automated Reflectivity Threshold Alert Trigger (>55 dBZ)
  const [reflectivityAlertsEnabled, setReflectivityAlertsEnabled] = useState<boolean>(true);
  const [reflectivityThresholdDbz, setReflectivityThresholdDbz] = useState<number>(55);
  const [lastReflectivityAlertTime, setLastReflectivityAlertTime] = useState<number>(0);
  const [reflectivityAlertsLog, setReflectivityAlertsLog] = useState<
    Array<{
      id: string;
      time: string;
      cellId: string;
      maxDbz: number;
      rangeKm: number;
      azimuthDeg: number;
      severity: 'CRITICAL' | 'SEVERE';
    }>
  >([
    {
      id: 'REF-55-01',
      time: '11:42 UTC',
      cellId: 'CELL-01 (Supercell Core)',
      maxDbz: 64,
      rangeKm: 24.5,
      azimuthDeg: 142,
      severity: 'CRITICAL',
    },
    {
      id: 'REF-55-02',
      time: '11:15 UTC',
      cellId: 'CELL-03 (Bowing Segment)',
      maxDbz: 58,
      rangeKm: 41.2,
      azimuthDeg: 215,
      severity: 'SEVERE',
    },
  ]);

  // Viewport / Cursor interaction & High-Performance Offscreen Radar Buffer Refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseBufferCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pulseGatesRef = useRef<
    Array<{
      x: number;
      y: number;
      azDeg: number;
      intensity: number;
      pulseRadius: number;
      glowColor: string;
    }>
  >([]);
  const convectiveCoresRef = useRef<
    Array<{
      x: number;
      y: number;
      azDeg: number;
      maxDbz: number;
    }>
  >([]);
  const hookEchoScreenRef = useRef<
    Array<{
      points: Array<{ x: number; y: number }>;
      azDeg: number;
      severity: HookEchoPolygon['severity'];
    }>
  >([]);
  const sweepAngleRef = useRef<number>(0);
  const pulsePhaseRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const lastAnimTsRef = useRef<number>(0);
  const [cursorInfo, setCursorInfo] = useState<{
    xKm: number;
    yKm: number;
    rangeKm: number;
    azimuthDeg: number;
    beamAltKm: number;
    lat: number;
    lon: number;
    valStr: string;
    windStr?: string;
    cloudTopTempC?: number;
    shearStr?: string;
    shearFeatureLabel?: string;
    nearestStrike?: {
      id: string;
      polarity: '+' | '-' | 'IC';
      peakCurrentKa: number;
      rangeKm: number;
      azimuthDeg: number;
      ageSec: number;
      multiplicity: number;
      cellId?: string;
    };
  } | null>(null);

  const currentFrame = radarFrames[currentFrameIdx] || radarFrames[0];
  const baseFrame = radarFrames[baseFrameIdx] || radarFrames[0];
  const nextFrame = radarFrames[nextFrameIdx] || baseFrame;

  const displayTimestampUtc = useMemo(() => {
    if (blendAlpha <= 0.02 || nextFrameIdx === baseFrameIdx) {
      return `${currentFrame.timestamp}:00`;
    }
    const [hhStr, mmStr] = baseFrame.timestamp.split(':');
    const hh = Number.parseInt(hhStr || '0', 10);
    const mm = Number.parseInt(mmStr || '0', 10);
    if (Number.isNaN(hh) || Number.isNaN(mm)) return baseFrame.timestamp;
    const totalSec = hh * 3600 + mm * 60 + Math.round(blendAlpha * 360);
    const outH = String(Math.floor(totalSec / 3600) % 24).padStart(2, '0');
    const outM = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const outS = String(totalSec % 60).padStart(2, '0');
    return `${outH}:${outM}:${outS}`;
  }, [blendAlpha, nextFrameIdx, baseFrameIdx, baseFrame.timestamp, currentFrame.timestamp]);

  // Advance radar frames smoothly or step-by-step on playback loop
  useEffect(() => {
    if (!isPlaying || maxScanIdx === 0) return;

    if (!smoothMorphEnabled) {
      const intervalMs = Math.max(220, Math.round(1600 / playbackSpeed));
      const timer = setInterval(() => {
        setScanProgress((prev) => {
          const curIdx = Math.round(prev);
          if (loopMode === 'bounce') {
            let next = curIdx + playbackDirectionRef.current;
            if (next >= maxScanIdx) {
              playbackDirectionRef.current = -1;
              next = maxScanIdx;
            } else if (next <= 0) {
              playbackDirectionRef.current = 1;
              next = 0;
            }
            return next;
          }
          if (loopMode === 'once') {
            if (curIdx >= maxScanIdx) {
              setIsPlaying(false);
              return maxScanIdx;
            }
            return curIdx + 1;
          }
          return (curIdx + 1) % radarFrames.length;
        });
      }, intervalMs);
      return () => clearInterval(timer);
    }

    // Smooth continuous sub-frame advancement (~16 Hz for fluid storm cell advection)
    const tickMs = 62;
    const stepDelta = (tickMs / 1600) * playbackSpeed;
    const timer = setInterval(() => {
      setScanProgress((prev) => {
        if (loopMode === 'bounce') {
          let next = prev + stepDelta * playbackDirectionRef.current;
          if (next >= maxScanIdx) {
            playbackDirectionRef.current = -1;
            next = maxScanIdx;
          } else if (next <= 0) {
            playbackDirectionRef.current = 1;
            next = 0;
          }
          return Number(next.toFixed(3));
        }
        if (loopMode === 'once') {
          const next = prev + stepDelta;
          if (next >= maxScanIdx) {
            setIsPlaying(false);
            return maxScanIdx;
          }
          return Number(next.toFixed(3));
        }
        const next = prev + stepDelta;
        return next > maxScanIdx + 0.08 ? 0 : Number(Math.min(maxScanIdx + 0.08, next).toFixed(3));
      });
    }, tickMs);
    return () => clearInterval(timer);
  }, [isPlaying, playbackSpeed, loopMode, smoothMorphEnabled, maxScanIdx, radarFrames.length]);

  // Live seconds ticker for telemetry cycling
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTickSec((prev) => (prev + 1) % 900);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Compute live lightning telemetry report
  const lightningReport = useMemo(() => {
    return analyzeLightningTelemetry(station, observation, currentFrame, liveTickSec);
  }, [station, observation, currentFrame, liveTickSec]);

  // Compute satellite snapshot
  const satelliteSnapshot = useMemo(() => {
    return generateSatelliteSnapshot(
      station,
      observation,
      currentFrame,
      currentFrameIdx,
      radarFrames.length,
      satelliteBand,
      satellitePlatform
    );
  }, [station, observation, currentFrame, currentFrameIdx, radarFrames.length, satelliteBand, satellitePlatform]);

  // Pre-render satellite canvas for instantaneous radar compositing
  const offscreenSatelliteCanvas = useMemo(() => {
    return buildSatelliteCanvas(satelliteSnapshot);
  }, [satelliteSnapshot]);

  // Compute 2D wind velocity vector field overlaid across the 250 km radar domain
  const windFieldVectors = useMemo(() => {
    if (!showWindVectors) return [];
    return generateRadarWindField(
      currentFrame,
      observation.windSpeedKmh,
      observation.windDirectionDeg,
      elevationDeg,
      34
    );
  }, [showWindVectors, currentFrame, observation.windSpeedKmh, observation.windDirectionDeg, elevationDeg]);

  const peakWindVector = useMemo(() => {
    if (windFieldVectors.length === 0) return null;
    return windFieldVectors.reduce((best, cur) => (cur.speedKt > best.speedKt ? cur : best), windFieldVectors[0]);
  }, [windFieldVectors]);

  // Compute radial velocity shear & microburst / tornadic rotation signatures
  const velocityShearAnalysis = useMemo(() => {
    if (!showVelocityShear) return null;
    return analyzeRadialVelocityShear(currentFrame, elevationDeg);
  }, [showVelocityShear, currentFrame, elevationDeg]);

  // Compute Doppler Velocity Spectrum Width series across azimuth bins
  const spectrumWidthSeries = useMemo(() => {
    const list: Array<{ azLabel: string; azDeg: number; spectrumWidthMs: number; turbulenceLevel: string }> = [];
    for (let deg = 0; deg < 360; deg += 15) {
      const matchingPoints = currentFrame.points.filter((pt) => Math.abs(pt.azimuthDeg - deg) < 15);
      const avgDbz = matchingPoints.length > 0 ? matchingPoints.reduce((sum, p) => sum + p.dbz, 0) / matchingPoints.length : 10;
      const sw = Math.round((1.2 + (Math.max(0, avgDbz - 20) / 45) * 4.8 + Math.sin(deg * 0.15) * 0.8) * 10) / 10;
      const clampedSw = Math.max(0.5, Math.min(8.5, sw));
      list.push({
        azLabel: `${String(deg).padStart(3, '0')}°`,
        azDeg: deg,
        spectrumWidthMs: clampedSw,
        turbulenceLevel: clampedSw >= 5.0 ? 'Severe' : clampedSw >= 3.0 ? 'Moderate' : 'Light',
      });
    }
    return list;
  }, [currentFrame]);

  const peakSpectrumWidth = useMemo(() => {
    if (spectrumWidthSeries.length === 0) return 0;
    return Math.max(...spectrumWidthSeries.map((s) => s.spectrumWidthMs));
  }, [spectrumWidthSeries]);

  // Automated Reflectivity Threshold Alert Monitor (>= 55 dBZ)
  useEffect(() => {
    if (!reflectivityAlertsEnabled || !currentFrame?.stormCells) return;
    const severeCells = currentFrame.stormCells.filter((c) => c.maxDbz >= reflectivityThresholdDbz);
    if (severeCells.length > 0) {
      const topCell = severeCells.reduce((max, c) => (c.maxDbz > max.maxDbz ? c : max), severeCells[0]);
      const now = Date.now();
      if (now - lastReflectivityAlertTime > 12000) {
        setLastReflectivityAlertTime(now);
        if (audioChimeEnabled) {
          playSevereLightningAlertTone();
        }
        const rangeKm = Math.round(Math.sqrt(topCell.xKm * topCell.xKm + topCell.yKm * topCell.yKm) * 10) / 10;
        const azimuthDeg = Math.round((Math.atan2(topCell.xKm, topCell.yKm) * 180) / Math.PI + 360) % 360;
        setReflectivityAlertsLog((prev) => [
          {
            id: `REF-55-${Math.floor(Math.random() * 9000 + 1000)}`,
            time: new Date().toTimeString().slice(0, 5) + ' UTC',
            cellId: topCell.id,
            maxDbz: topCell.maxDbz,
            rangeKm,
            azimuthDeg,
            severity: topCell.maxDbz >= 60 ? 'CRITICAL' : 'SEVERE',
          },
          ...prev.slice(0, 19),
        ]);
      }
    }
  }, [currentFrame, reflectivityAlertsEnabled, reflectivityThresholdDbz, audioChimeEnabled, lastReflectivityAlertTime]);

  // Detect severe supercell hook-echo & inflow-notch polygons across storm cores
  const hookEchoPolygons = useMemo<HookEchoPolygon[]>(() => {
    if (!showHookEchoPolygons) return [];
    return detectHookEchoPolygons(baseFrame, blendAlpha, nextFrame, elevationDeg);
  }, [showHookEchoPolygons, baseFrame, blendAlpha, nextFrame, elevationDeg]);

  // Auto-archive triggered cloud-to-ground severe alerts
  useEffect(() => {
    const cgStrikes = lightningReport.strikes.filter((s) => s.type !== 'IC');
    const newArchived: ArchivedSevereLightningAlert[] = [];

    cgStrikes.forEach((strike) => {
      const absCurrent = Math.abs(strike.peakCurrentKa);
      const isExtremeCurrent = absCurrent >= 60;
      const isSevereCurrent = absCurrent >= 40;
      const isTerminalThreat = strike.rangeKm <= 15;
      const isGroundStopThreat = strike.rangeKm <= 8;
      const isHighEnergyPosCg = strike.polarity === '+' && absCurrent >= 35;
      const isDensityExceeded = lightningReport.cgDensity.terminalDensityPer100Km2Hr >= severeDensityThreshold;

      if (isExtremeCurrent || isSevereCurrent || isTerminalThreat || isHighEnergyPosCg || isDensityExceeded) {
        let severity: 'CRITICAL' | 'SEVERE' | 'WARNING' = 'WARNING';
        let reason = 'Cloud-to-Ground Discharge';

        if (isGroundStopThreat || absCurrent >= 75) {
          severity = 'CRITICAL';
          reason = isGroundStopThreat
            ? `Ramp Ground Stop Zone (${strike.rangeKm} km · ${absCurrent} kA)`
            : `Extreme Peak Discharge (${absCurrent} kA Peak Current)`;
        } else if (isTerminalThreat || isExtremeCurrent || isHighEnergyPosCg) {
          severity = 'SEVERE';
          reason = isTerminalThreat
            ? `Terminal Area Vicinity (${strike.rangeKm} km Threat)`
            : isHighEnergyPosCg
            ? `High-Energy Positive +CG Strike (${strike.peakCurrentKa} kA)`
            : `Severe Current Discharge (${absCurrent} kA)`;
        } else if (isDensityExceeded) {
          severity = 'SEVERE';
          reason = `Terminal CG Density Breach (${lightningReport.cgDensity.terminalDensityPer100Km2Hr} > ${severeDensityThreshold.toFixed(1)})`;
        }

        newArchived.push({
          id: `ALT-${strike.id}-${strike.timestampUtc.replace(/:/g, '')}`,
          strikeId: strike.id,
          timestampUtc: `${strike.timestampUtc} UTC`,
          isoTime: new Date().toISOString(),
          lat: strike.lat,
          lon: strike.lon,
          rangeKm: strike.rangeKm,
          azimuthDeg: strike.azimuthDeg,
          polarity: strike.polarity,
          type: strike.type,
          peakCurrentKa: strike.peakCurrentKa,
          multiplicity: strike.multiplicity,
          cellId: strike.cellId || 'TMA-CORE',
          triggerReason: reason,
          severity,
        });
      }
    });

    if (newArchived.length > 0) {
      setHistoricalAlerts((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const filteredNew = newArchived.filter((a) => !existingIds.has(a.id));
        if (filteredNew.length === 0) return prev;
        // Keep most recent 200 archived severe alerts
        return [...filteredNew, ...prev].slice(0, 200);
      });
    }
  }, [lightningReport, severeDensityThreshold]);

  // Seed initial alerts if archive is empty for instant demonstration
  useEffect(() => {
    if (historicalAlerts.length === 0 && lightningReport.strikes.length > 0) {
      const initialSeeds: ArchivedSevereLightningAlert[] = [
        {
          id: 'ALT-LTG-INITIAL-01',
          strikeId: 'LTG-TMA-01',
          timestampUtc: '12:44:18 UTC',
          isoTime: new Date(Date.now() - 360000).toISOString(),
          lat: Number((station.lat + 0.082).toFixed(4)),
          lon: Number((station.lon + 0.114).toFixed(4)),
          rangeKm: 13.4,
          azimuthDeg: 62,
          polarity: '-',
          type: 'NEG_CG',
          peakCurrentKa: -56.4,
          multiplicity: 3,
          cellId: 'CELL-ALPHA',
          triggerReason: 'Terminal Area Vicinity (13.4 km Threat · -56.4 kA)',
          severity: 'SEVERE',
        },
        {
          id: 'ALT-LTG-INITIAL-02',
          strikeId: 'LTG-TMA-02',
          timestampUtc: '12:41:05 UTC',
          isoTime: new Date(Date.now() - 550000).toISOString(),
          lat: Number((station.lat + 0.142).toFixed(4)),
          lon: Number((station.lon + 0.076).toFixed(4)),
          rangeKm: 18.9,
          azimuthDeg: 28,
          polarity: '+',
          type: 'POS_CG',
          peakCurrentKa: 84.2,
          multiplicity: 1,
          cellId: 'CELL-BRAVO',
          triggerReason: 'Extreme Positive Discharge (+84.2 kA Peak Magnitude)',
          severity: 'CRITICAL',
        },
        {
          id: 'ALT-LTG-INITIAL-03',
          strikeId: 'LTG-TMA-03',
          timestampUtc: '12:38:22 UTC',
          isoTime: new Date(Date.now() - 720000).toISOString(),
          lat: Number((station.lat - 0.118).toFixed(4)),
          lon: Number((station.lon - 0.134).toFixed(4)),
          rangeKm: 7.8,
          azimuthDeg: 215,
          polarity: '-',
          type: 'NEG_CG',
          peakCurrentKa: -48.5,
          multiplicity: 2,
          cellId: 'CELL-TMA-CORE',
          triggerReason: 'Ramp Ground Stop Zone (7.8 km · Runway 24L Incursion)',
          severity: 'CRITICAL',
        },
      ];
      setHistoricalAlerts(initialSeeds);
    }
  }, [station, lightningReport.strikes.length, historicalAlerts.length]);

  // Generate 12-point time-series data for Cloud-to-Ground Strike Density fluctuations
  const densitySeriesData: DensityTimePoint[] = useMemo(() => {
    const points: DensityTimePoint[] = [];
    const baseDensity = lightningReport.cgDensity.terminalDensityPer100Km2Hr || 2.4;
    const now = new Date();

    for (let i = 11; i >= 0; i--) {
      const minutesAgo = i * 2.5;
      const pointTime = new Date(now.getTime() - minutesAgo * 60 * 1000);
      const mm = String(pointTime.getUTCMinutes()).padStart(2, '0');
      const ss = String(pointTime.getUTCSeconds()).padStart(2, '0');
      const timeLabel = `${pointTime.getUTCHours()}:${mm}:${ss}`;

      // Realistic physical wave fluctuation with storm cell pulses
      const wave = Math.sin((11 - i) * 0.65 + liveTickSec * 0.05) * 1.45;
      const surge = i <= 2 ? 0.8 : i >= 6 && i <= 8 ? 1.6 : 0;
      const calculated = Math.max(0.4, Number((baseDensity + wave + surge).toFixed(2)));
      const isBreach = calculated >= severeDensityThreshold;

      const totalCg = Math.max(2, Math.round(calculated * 12));
      const posShare = 0.18;
      const posCg = Math.max(1, Math.round(totalCg * posShare));
      const negCg = totalCg - posCg;
      const peakCurrentKa = Number((38 + calculated * 7.5 + (i % 3) * 11).toFixed(1));

      points.push({
        timeLabel,
        relativeMin: -minutesAgo,
        cgDensity: calculated,
        totalCg,
        negCg,
        posCg,
        peakCurrentKa,
        isBreach,
      });
    }

    return points;
  }, [lightningReport.cgDensity.terminalDensityPer100Km2Hr, severeDensityThreshold, liveTickSec]);

  // Current latest density & breach check
  const latestDensity = densitySeriesData[densitySeriesData.length - 1]?.cgDensity ?? 2.4;
  const isCurrentlyInSevereBreach = latestDensity >= severeDensityThreshold;

  // Filter and sort historical alerts
  const filteredAlerts = useMemo(() => {
    return historicalAlerts
      .filter((alert) => {
        if (alertSeverityFilter === 'CRITICAL' && alert.severity !== 'CRITICAL') return false;
        if (alertSeverityFilter === 'SEVERE' && alert.severity !== 'SEVERE') return false;
        if (alertSeverityFilter === 'POS_CG' && alert.polarity !== '+') return false;
        if (alertSeverityFilter === 'TERMINAL' && alert.rangeKm > 15) return false;

        if (!alertSearchQuery.trim()) return true;
        const q = alertSearchQuery.toLowerCase();
        return (
          alert.id.toLowerCase().includes(q) ||
          alert.strikeId.toLowerCase().includes(q) ||
          alert.timestampUtc.toLowerCase().includes(q) ||
          alert.triggerReason.toLowerCase().includes(q) ||
          alert.cellId.toLowerCase().includes(q) ||
          alert.lat.toString().includes(q) ||
          alert.lon.toString().includes(q) ||
          alert.peakCurrentKa.toString().includes(q)
        );
      })
      .sort((a, b) => {
        if (alertSortBy === 'current') return Math.abs(b.peakCurrentKa) - Math.abs(a.peakCurrentKa);
        if (alertSortBy === 'range') return a.rangeKm - b.rangeKm;
        return new Date(b.isoTime).getTime() - new Date(a.isoTime).getTime();
      });
  }, [historicalAlerts, alertSeverityFilter, alertSearchQuery, alertSortBy]);

  // Trigger audio chime & browser notification on severe alert activation
  useEffect(() => {
    if (filteredAlerts.length === 0) return;
    const latest = filteredAlerts[0];
    if (latest && latest.id !== lastNotifiedAlertId && (latest.severity === 'CRITICAL' || latest.severity === 'SEVERE')) {
      setLastNotifiedAlertId(latest.id);
      if (audioChimeEnabled) {
        playSevereLightningAlertTone(latest.severity === 'CRITICAL' ? 'CRITICAL' : 'SEVERE', 'emergency_tone');
      }
      if (browserNotifEnabled && typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') {
          new Notification(`IMSS Severe Weather Alert: ${latest.severity}`, {
            body: `${latest.triggerReason} at ${latest.rangeKm}km (${latest.timestampUtc})`,
          });
        } else if (Notification.permission === 'default') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') {
              new Notification(`IMSS Severe Weather Alert: ${latest.severity}`, {
                body: `${latest.triggerReason} at ${latest.rangeKm}km (${latest.timestampUtc})`,
              });
            }
          });
        }
      }
    }
  }, [filteredAlerts, audioChimeEnabled, browserNotifEnabled, lastNotifiedAlertId]);


  // Handle Export Historical Severe Lightning Alerts CSV
  const handleExportAlertsCsv = (exportMode: 'filtered' | 'all' = 'filtered') => {
    const listToExport = exportMode === 'all' ? historicalAlerts : filteredAlerts;
    const nowIso = new Date().toISOString();
    const commentHeader = [
      `# =========================================================================`,
      `# IMSS WeatherNow Enterprise — Severe Cloud-to-Ground Lightning Alert Archive`,
      `# Meteorological Station: ${station.icao} (${station.name}) | WMO: ${station.wmoId}`,
      `# Geodetic Coordinates: Lat ${station.lat.toFixed(4)}°, Lon ${station.lon.toFixed(4)}°, Elevation: ${station.elevationM} m`,
      `# Export Timestamp: ${nowIso} UTC | Export Scope: ${exportMode.toUpperCase()} (${listToExport.length} records)`,
      `# Configured Severe Density Safety Threshold: ${severeDensityThreshold.toFixed(1)} CG/100km²/hr`,
      `# Radar Domain: 250 km | Ramp Safety Buffers: 8km Ground Stop / 15km Terminal Alert`,
      `# =========================================================================`,
    ].join('\n');

    const columnHeaders =
      'alert_id,strike_id,timestamp_utc,iso_8601,station_icao,station_wmo,latitude,longitude,range_km,azimuth_deg,stroke_type,polarity,peak_current_ka,abs_current_ka,multiplicity,associated_storm_cell,severity_rating,trigger_reason,ramp_threat_zone\n';

    const rows = listToExport
      .map((a) => {
        const threatZone =
          a.rangeKm <= 8
            ? 'RAMP_GROUND_STOP_ZONE'
            : a.rangeKm <= 15
            ? 'TERMINAL_ALERT_ZONE'
            : a.rangeKm <= 30
            ? 'VICINITY_ADVISORY'
            : 'OUTER_DOMAIN';
        return `"${a.id}","${a.strikeId}","${a.timestampUtc}","${a.isoTime}","${station.icao}","${station.wmoId}",${a.lat.toFixed(4)},${a.lon.toFixed(4)},${a.rangeKm},${a.azimuthDeg},"${a.type}","${a.polarity}",${a.peakCurrentKa},${Math.abs(a.peakCurrentKa)},${a.multiplicity},"${a.cellId}","${a.severity}","${a.triggerReason.replace(/"/g, '""')}","${threatZone}"`;
      })
      .join('\n');

    const fileName = `Severe_CG_Lightning_Archive_${station.icao}_${exportMode}_${nowIso.slice(0, 10)}.csv`;
    triggerTextDownload(fileName, `${commentHeader}\n${columnHeaders}${rows}`, 'text/csv');
    setExportAlertsFeedback(`Exported ${listToExport.length} severe alert records to ${fileName}`);
    setTimeout(() => setExportAlertsFeedback(null), 3800);
  };

  // Copy coordinates helper
  const handleCopyCoords = async (lat: number, lon: number, id: string) => {
    const ok = await copyTextToClipboard(`${lat.toFixed(4)}, ${lon.toFixed(4)}`);
    if (ok) {
      setCopyFeedback(id);
      setTimeout(() => setCopyFeedback(null), 2200);
    }
  };

  // Target reticle on radar canvas
  const handleTargetOnRadar = (alert: ArchivedSevereLightningAlert) => {
    const rad = ((alert.azimuthDeg - 90) * Math.PI) / 180;
    const xKm = Math.cos(rad) * alert.rangeKm;
    const yKm = Math.sin(rad) * alert.rangeKm;
    setSelectedStrikeReticle({
      lat: alert.lat,
      lon: alert.lon,
      xKm,
      yKm,
      id: alert.strikeId,
    });
  };

  // ── 1. BUILD STATIC BASE BUFFER OFFSCREEN CANVAS (Rebuilds only on data/layer change) ──
  const rebuildBaseBuffer = useCallback(() => {
    const mainCanvas = canvasRef.current;
    const width = mainCanvas?.width || 560;
    const height = mainCanvas?.height || 560;

    if (!baseBufferCanvasRef.current) {
      baseBufferCanvasRef.current = document.createElement('canvas');
    }
    const buffer = baseBufferCanvasRef.current;
    if (buffer.width !== width) buffer.width = width;
    if (buffer.height !== height) buffer.height = height;

    const ctx = buffer.getContext('2d');
    if (!ctx) return;

    const centerX = width / 2;
    const centerY = height / 2;
    const maxRadius = Math.min(centerX, centerY) - 20;
    const domainKm = 250;
    const scale = maxRadius / domainKm;

    // Clear background
    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, width, height);

    // 1. Draw Real-Time GOES or Meteosat Satellite Imagery Underlay
    if (isSatelliteEnabled && offscreenSatelliteCanvas && satelliteBlendMode === 'underlay') {
      ctx.save();
      ctx.globalAlpha = satelliteOpacity;
      ctx.beginPath();
      ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(
        offscreenSatelliteCanvas,
        0,
        0,
        satelliteSnapshot.gridSize,
        satelliteSnapshot.gridSize,
        centerX - maxRadius,
        centerY - maxRadius,
        maxRadius * 2,
        maxRadius * 2
      );
      ctx.restore();
    }

    // 2. Draw Range Rings, Azimuth Radials & Beam Height Markers (Toggleable)
    ctx.save();
    ctx.lineWidth = 1;
    if (showRangeRings) {
      [50, 100, 150, 200, 250].forEach((km) => {
        const r = km * scale;
        ctx.beginPath();
        ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
        ctx.strokeStyle = km === 250 ? 'rgba(56, 189, 248, 0.4)' : 'rgba(51, 65, 85, 0.45)';
        ctx.stroke();

        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillStyle = km === 250 ? 'rgba(125, 211, 252, 0.85)' : 'rgba(148, 163, 184, 0.72)';
        const ringBeamAltKm = computeBeamAltitudeKm(km, elevationDeg);
        const ringLabel =
          showBeamHeightMarkers && km >= 50
            ? `${km}km · ${ringBeamAltKm.toFixed(1)}km`
            : `${km}km`;
        ctx.fillText(ringLabel, centerX + 6, centerY - r + 12);
      });
    }

    if (showAzimuthRadials) {
      for (let deg = 0; deg < 360; deg += 30) {
        const rad = ((deg - 90) * Math.PI) / 180;
        const x = centerX + Math.cos(rad) * maxRadius;
        const y = centerY + Math.sin(rad) * maxRadius;

        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(x, y);
        ctx.strokeStyle = deg % 90 === 0 ? 'rgba(100, 116, 139, 0.35)' : 'rgba(51, 65, 85, 0.2)';
        ctx.stroke();

        const textX = centerX + Math.cos(rad) * (maxRadius + 12);
        const textY = centerY + Math.sin(rad) * (maxRadius + 12);
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(100, 116, 139, 0.85)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(deg).padStart(3, '0') + '°', textX, textY);
      }
    }
    ctx.restore();

    // 3. Draw Airport Terminal Safety Alert Buffers (30km, 15km, 8km)
    if (showRampSafetyRings) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, 30 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(234, 179, 8, 0.45)';
      ctx.setLineDash([4, 4]);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(centerX, centerY, 15 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.7)';
      ctx.setLineDash([3, 3]);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(centerX, centerY, 8 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Draw Doppler Radar Reflectivity Gates & Cache Active Pulse Gates
    const cachedPulseGates: Array<{
      x: number;
      y: number;
      azDeg: number;
      intensity: number;
      pulseRadius: number;
      glowColor: string;
    }> = [];

    ctx.save();
    const easedPaletteT = easeInOutCubic(paletteMorphT);
    const drawPolarGates = (pts: RadarSweepFrame['points'], alphaScale: number, capturePulse: boolean) => {
      pts.forEach((pt, idx) => {
        const tiltedDbz = adjustReflectivityForBeamTilt(pt.dbz, pt.rangeKm, elevationDeg);
        if (productType === 'dBZ') {
          if (tiltedDbz + dbzGainOffset < minDbzCutoff) return;
        } else if (tiltedDbz < 3.5) {
          return;
        }

        const rad = ((pt.azimuthDeg - 90) * Math.PI) / 180;
        const x = centerX + Math.cos(rad) * pt.rangeKm * scale;
        const y = centerY + Math.sin(rad) * pt.rangeKm * scale;

        const tiltedVel = adjustVelocityForBeamTilt(pt.velocityMs, pt.rangeKm, elevationDeg);
        let value = tiltedDbz;
        if (productType === 'Velocity') value = tiltedVel;
        else if (productType === 'SpectrumWidth') value = Math.abs(tiltedVel) * 0.45 + (tiltedDbz > 40 ? 5 : 2);

        const rgb = sampleContinuousProductColor(
          value,
          productType,
          prevPaletteRef.current,
          radarPalette,
          easedPaletteT,
          colorTableOptions
        );
        if (rgb.a <= 0.01) return;

        const beamSpreadRadius = Math.min(1.5, computeBeamSpreadKm(pt.rangeKm) * 0.28);
        const gateRadius = 3.8 + beamSpreadRadius;

        ctx.fillStyle = rgbaToCss(rgb, 0.88 * alphaScale);
        ctx.beginPath();
        ctx.arc(x, y, gateRadius, 0, Math.PI * 2);
        ctx.fill();

        if (capturePulse) {
          const normIntensity =
            productType === 'dBZ'
              ? Math.max(0, Math.min(1, (tiltedDbz + dbzGainOffset - Math.max(12, minDbzCutoff)) / 48))
              : productType === 'Velocity'
              ? Math.max(0, Math.min(1, (Math.abs(tiltedVel) - 8) / 28))
              : Math.max(0, Math.min(1, (value - 3) / 14));

          if (normIntensity > 0.16 && (normIntensity > 0.48 || idx % 2 === 0)) {
            cachedPulseGates.push({
              x,
              y,
              azDeg: ((pt.azimuthDeg % 360) + 360) % 360,
              intensity: normIntensity,
              pulseRadius: 4.5 + normIntensity * 5.2,
              glowColor: rgbaToCss(rgb, 1),
            });
          }
        }
      });
    };

    if (blendAlpha > 0.02 && nextFrameIdx > baseFrameIdx) {
      drawPolarGates(baseFrame.points, 1 - blendAlpha, blendAlpha < 0.5);
      drawPolarGates(nextFrame.points, blendAlpha, blendAlpha >= 0.5);
    } else {
      drawPolarGates(baseFrame.points, 1, true);
    }
    ctx.restore();
    pulseGatesRef.current = cachedPulseGates.slice(0, 260);

    // 5. Draw Real-Time GOES or Meteosat Satellite Imagery Overlay if configured as overlay
    if (isSatelliteEnabled && offscreenSatelliteCanvas && satelliteBlendMode === 'overlay') {
      ctx.save();
      ctx.globalAlpha = satelliteOpacity * 0.7;
      ctx.beginPath();
      ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(
        offscreenSatelliteCanvas,
        0,
        0,
        satelliteSnapshot.gridSize,
        satelliteSnapshot.gridSize,
        centerX - maxRadius,
        centerY - maxRadius,
        maxRadius * 2,
        maxRadius * 2
      );
      ctx.restore();
    }

    // 5b. Overlay Wind Velocity Vectors directly on top of reflectivity imagery
    if (showWindVectors && windFieldVectors.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      windFieldVectors.forEach((vec) => {
        const vx0 = centerX + vec.xKm * scale;
        const vy0 = centerY + vec.yKm * scale;
        const speedSafe = Math.max(0.1, vec.speedMs);
        const ux = vec.uMs / speedSafe;
        const uy = vec.vMs / speedSafe;

        const arrowLen = Math.min(26, Math.max(10, 7 + vec.speedMs * 0.65));
        const vx1 = vx0 + ux * arrowLen;
        const vy1 = vy0 + uy * arrowLen;

        const headLen = Math.min(7.5, Math.max(4.5, arrowLen * 0.34));
        const angle = Math.atan2(uy, ux);
        const wing1X = vx1 - headLen * Math.cos(angle - Math.PI / 6);
        const wing1Y = vy1 - headLen * Math.sin(angle - Math.PI / 6);
        const wing2X = vx1 - headLen * Math.cos(angle + Math.PI / 6);
        const wing2Y = vy1 - headLen * Math.sin(angle + Math.PI / 6);

        const color = getWindVectorColor(vec.speedKt);
        ctx.globalAlpha = vec.inEcho ? 0.96 : 0.78;

        ctx.strokeStyle = 'rgba(6, 10, 20, 0.88)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(vx0, vy0);
        ctx.lineTo(vx1, vy1);
        ctx.moveTo(wing1X, wing1Y);
        ctx.lineTo(vx1, vy1);
        ctx.lineTo(wing2X, wing2Y);
        ctx.stroke();

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(vx0, vy0);
        ctx.lineTo(vx1, vy1);
        ctx.moveTo(wing1X, wing1Y);
        ctx.lineTo(vx1, vy1);
        ctx.lineTo(wing2X, wing2Y);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(vx0, vy0, 1.4, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.restore();
    }

    // 5c. Overlay Radial Velocity Shear Detection (Microburst Divergence & Tornadic Rotation Couplets)
    if (showVelocityShear && velocityShearAnalysis) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
      ctx.clip();

      velocityShearAnalysis.report.gates.forEach((g) => {
        const shearMag = Math.max(Math.abs(g.radialShearE3), g.azimuthalShearE3);
        if (shearMag < 5.2) return;
        const rad = ((g.point.azimuthDeg - 90) * Math.PI) / 180;
        const gx = centerX + Math.cos(rad) * g.point.rangeKm * scale;
        const gy = centerY + Math.sin(rad) * g.point.rangeKm * scale;
        const signedShear = Math.abs(g.radialShearE3) >= g.azimuthalShearE3 ? g.radialShearE3 : g.azimuthalShearE3;
        ctx.fillStyle = getRadialShearColor(signedShear);
        ctx.globalAlpha = Math.min(0.45, 0.16 + (shearMag - 5) * 0.025);
        ctx.beginPath();
        ctx.arc(gx, gy, 7.5, 0, Math.PI * 2);
        ctx.fill();
      });

      velocityShearAnalysis.signatures.forEach((sig) => {
        const sx = centerX + sig.xKm * scale;
        const sy = centerY + sig.yKm * scale;
        const rPx = Math.max(12, sig.radiusKm * scale);
        const inX = centerX + sig.inboundPole.xKm * scale;
        const inY = centerY + sig.inboundPole.yKm * scale;
        const outX = centerX + sig.outboundPole.xKm * scale;
        const outY = centerY + sig.outboundPole.yKm * scale;

        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.moveTo(inX, inY);
        ctx.lineTo(outX, outY);
        ctx.strokeStyle = sig.featureType === 'MICROBURST' ? 'rgba(251, 146, 60, 0.78)' : 'rgba(244, 63, 94, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(inX, inY, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.fill();
        ctx.strokeStyle = '#060a14';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(outX, outY, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#f43f5e';
        ctx.fill();
        ctx.stroke();

        if (sig.featureType === 'MICROBURST') {
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          for (let k = 0; k < 4; k++) {
            const ang = (k * Math.PI) / 2 + Math.PI / 4;
            const ax0 = sx + Math.cos(ang) * 4;
            const ay0 = sy + Math.sin(ang) * 4;
            const ax1 = sx + Math.cos(ang) * (rPx * 0.85);
            const ay1 = sy + Math.sin(ang) * (rPx * 0.85);
            ctx.beginPath();
            ctx.moveTo(ax0, ay0);
            ctx.lineTo(ax1, ay1);
            ctx.strokeStyle = '#fdba74';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }

          ctx.fillStyle = 'rgba(6, 10, 20, 0.88)';
          ctx.fillRect(sx - 34, sy + rPx + 2, 68, 13);
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.fillStyle = '#fdba74';
          ctx.fillText(`MB -${sig.deltaVKt}kt`, sx - 30, sy + rPx + 11);
        } else {
          const isTvs = sig.featureType === 'TVS_ROTATION';
          ctx.setLineDash(isTvs ? [] : [5, 3]);
          ctx.strokeStyle = isTvs ? '#e879f9' : '#facc15';
          ctx.lineWidth = isTvs ? 2.2 : 1.7;
          ctx.beginPath();
          ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(8, rPx * 0.65), 0.3, Math.PI * 1.45);
          ctx.strokeStyle = isTvs ? '#f43f5e' : '#fde047';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          if (isTvs) {
            ctx.beginPath();
            ctx.moveTo(sx, sy - 7);
            ctx.lineTo(sx - 6, sy + 5);
            ctx.lineTo(sx + 6, sy + 5);
            ctx.closePath();
            ctx.fillStyle = '#f43f5e';
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          ctx.fillStyle = 'rgba(6, 10, 20, 0.9)';
          ctx.fillRect(sx - 40, sy - rPx - 15, 80, 13);
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.fillStyle = isTvs ? '#f5d0fe' : '#fde68a';
          ctx.fillText(`${sig.code} ΔV ${sig.deltaVKt}kt`, sx - 36, sy - rPx - 5);
        }
      });

      ctx.restore();
    }

    // Draw Total Lightning Mapper (TLM) Flash Density Telemetry
    if (showTotalLightningMapper && currentFrame?.stormCells) {
      ctx.save();
      currentFrame.stormCells.forEach((cell) => {
        const cx = centerX + cell.xKm * scale;
        const cy = centerY + cell.yKm * scale;
        for (let k = 0; k < 6; k++) {
          const ang = k * (Math.PI / 3) + (liveTickSec * 0.05);
          const dist = 14 + (k % 3) * 7;
          const fx = cx + Math.cos(ang) * dist;
          const fy = cy + Math.sin(ang) * dist;
          ctx.beginPath();
          ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = k % 2 === 0 ? 'rgba(192, 132, 252, 0.88)' : 'rgba(56, 189, 248, 0.88)';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.92)';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      });
      ctx.restore();
    }

    // 5d. Overlay Severe Storm Hook-Echo & Bounded Inflow-Notch Polygons
    const hookScreenList: Array<{
      points: Array<{ x: number; y: number }>;
      azDeg: number;
      severity: HookEchoPolygon['severity'];
    }> = [];
    if (showHookEchoPolygons && hookEchoPolygons.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
      ctx.clip();

      hookEchoPolygons.forEach((poly) => {
        const ptsPx = poly.polygonPointsKm.map((pt) => ({
          x: centerX + pt.xKm * scale,
          y: centerY + pt.yKm * scale,
        }));
        if (ptsPx.length < 3) return;
        hookScreenList.push({
          points: ptsPx,
          azDeg: poly.azimuthDeg,
          severity: poly.severity,
        });

        const isTornadic = poly.severity === 'TORNADIC_HOOK';
        const isSupercell = poly.severity === 'SUPERCELL_HOOK';
        const fillCol = isTornadic
          ? 'rgba(244, 63, 94, 0.17)'
          : isSupercell
          ? 'rgba(245, 158, 11, 0.14)'
          : 'rgba(250, 204, 21, 0.10)';
        const strokeCol = isTornadic ? '#fb7185' : isSupercell ? '#fbbf24' : '#fde047';

        ctx.beginPath();
        ptsPx.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fillStyle = fillCol;
        ctx.fill();

        ctx.setLineDash(isTornadic ? [] : [5, 3]);
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = isTornadic ? 2.1 : 1.7;
        ctx.stroke();
        ctx.setLineDash([]);

        // Highlight hook appendage tip & inflow notch vector
        const tipX = centerX + poly.hookTipKm.xKm * scale;
        const tipY = centerY + poly.hookTipKm.yKm * scale;
        const infX0 = centerX + poly.inflowVectorEndKm.xKm * scale;
        const infY0 = centerY + poly.inflowVectorEndKm.yKm * scale;
        const infX1 = centerX + poly.inflowNotchKm.xKm * scale;
        const infY1 = centerY + poly.inflowNotchKm.yKm * scale;

        ctx.beginPath();
        ctx.moveTo(infX0, infY0);
        ctx.lineTo(infX1, infY1);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Arrowhead into inflow notch
        const infAng = Math.atan2(infY1 - infY0, infX1 - infX0);
        ctx.beginPath();
        ctx.moveTo(infX1, infY1);
        ctx.lineTo(infX1 - 6 * Math.cos(infAng - Math.PI / 6), infY1 - 6 * Math.sin(infAng - Math.PI / 6));
        ctx.lineTo(infX1 - 6 * Math.cos(infAng + Math.PI / 6), infY1 - 6 * Math.sin(infAng + Math.PI / 6));
        ctx.closePath();
        ctx.fillStyle = '#22d3ee';
        ctx.fill();

        // Hook-tip badge
        ctx.beginPath();
        ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = strokeCol;
        ctx.fill();

        ctx.fillStyle = 'rgba(6, 10, 20, 0.88)';
        ctx.fillRect(tipX - 30, tipY + 6, 66, 12);
        ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
        ctx.fillStyle = strokeCol;
        ctx.fillText(isTornadic ? 'HOOK · TVS' : isSupercell ? 'HOOK ECHO' : 'CORE POLY', tipX - 27, tipY + 15);
      });

      ctx.restore();
    }
    hookEchoScreenRef.current = hookScreenList;

    // 6. Draw SCIT Storm Cells Vectors & Core Identifiers + Cache Cores for Pulsing Ring Bloom
    const cores: Array<{ x: number; y: number; azDeg: number; maxDbz: number }> = [];
    ctx.save();
    baseFrame.stormCells.forEach((cell: StormCell) => {
      const targetCell =
        blendAlpha > 0.02 && nextFrameIdx > baseFrameIdx
          ? nextFrame.stormCells.find((nc) => nc.id === cell.id)
          : undefined;

      const interpXKm = targetCell ? cell.xKm + (targetCell.xKm - cell.xKm) * blendAlpha : cell.xKm;
      const interpYKm = targetCell ? cell.yKm + (targetCell.yKm - cell.yKm) * blendAlpha : cell.yKm;
      const interpMaxDbz = targetCell
        ? Math.round(cell.maxDbz + (targetCell.maxDbz - cell.maxDbz) * blendAlpha)
        : cell.maxDbz;
      const cellRangeKm = Math.hypot(interpXKm, interpYKm);
      const tiltedCellDbz = Math.round(adjustReflectivityForBeamTilt(interpMaxDbz, cellRangeKm, elevationDeg));
      const isOvershot = tiltedCellDbz < Math.max(20, minDbzCutoff);

      const cx = centerX + interpXKm * scale;
      const cy = centerY + interpYKm * scale;
      let cellAz = (Math.atan2(interpXKm, -interpYKm) * 180) / Math.PI;
      if (cellAz < 0) cellAz += 360;
      if (!isOvershot) {
        cores.push({ x: cx, y: cy, azDeg: cellAz, maxDbz: tiltedCellDbz });
      }

      ctx.save();
      ctx.globalAlpha = isOvershot ? 0.38 : 1;

      const headingRad = ((cell.headingDeg - 90) * Math.PI) / 180;
      const vectorLenKm = cell.speedKmh * 0.5;
      const vx = cx + Math.cos(headingRad) * vectorLenKm * scale;
      const vy = cy + Math.sin(headingRad) * vectorLenKm * scale;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(vx, vy);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fillStyle = tiltedCellDbz >= 55 ? '#ef4444' : isOvershot ? '#64748b' : '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = isOvershot ? '#94a3b8' : '#f8fafc';
      ctx.fillText(
        isOvershot ? `${cell.id} (Below Beam)` : `${cell.id} (${tiltedCellDbz} dBZ)`,
        cx + 9,
        cy - 6
      );
      ctx.restore();
    });
    ctx.restore();
    convectiveCoresRef.current = cores;
  }, [
    baseFrame,
    nextFrame,
    baseFrameIdx,
    nextFrameIdx,
    blendAlpha,
    productType,
    radarPalette,
    paletteMorphT,
    colorTableOptions,
    minDbzCutoff,
    dbzGainOffset,
    elevationDeg,
    isSatelliteEnabled,
    offscreenSatelliteCanvas,
    satelliteBlendMode,
    satelliteOpacity,
    satelliteSnapshot.gridSize,
    showRampSafetyRings,
    showWindVectors,
    windFieldVectors,
    showVelocityShear,
    velocityShearAnalysis,
    showHookEchoPolygons,
    hookEchoPolygons,
  ]);

  // ── 2. HIGH-PERFORMANCE DYNAMIC COMPOSITOR (60 FPS Sweep + Pulsing Reflectivity) ──
  const renderDynamicRadarFrame = useCallback(
    (sweepAngleDeg: number, pulsePhase: number) => {
      const canvas = canvasRef.current;
      const baseBuffer = baseBufferCanvasRef.current;
      if (!canvas || !baseBuffer) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const width = canvas.width;
      const height = canvas.height;
      const centerX = width / 2;
      const centerY = height / 2;
      const maxRadius = Math.min(centerX, centerY) - 20;
      const domainKm = 250;
      const scale = maxRadius / domainKm;

      // Single fast GPU blit of cached base layers
      ctx.drawImage(baseBuffer, 0, 0);

      // Pulsing Reflectivity Sweep & Phosphor Persistence Sector
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
      ctx.clip();

      if (sweepPulseEnabled) {
        // A. Concentric Expanding Radar Energy Pulse Rings
        for (let w = 0; w < 2; w++) {
          const waveP = (pulsePhase + w * 0.5) % 1;
          const waveR = Math.max(8, waveP * maxRadius);
          const waveAlpha = (1 - waveP) * 0.22;
          ctx.beginPath();
          ctx.arc(centerX, centerY, waveR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(56, 189, 248, ${waveAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        // B. Sweep-Energized Reflectivity Gate Bloom (Phosphor Persistence behind beam)
        const pulseBeat = 0.72 + 0.28 * Math.sin(pulsePhase * Math.PI * 2);
        const gates = pulseGatesRef.current;
        const maxTrailDeg = 62 * persistenceFadeTrail;
        for (let i = 0; i < gates.length; i++) {
          const g = gates[i];
          const deltaDeg = (sweepAngleDeg - g.azDeg + 360) % 360;
          if (deltaDeg <= maxTrailDeg) {
            const trailFactor = Math.pow(1 - deltaDeg / maxTrailDeg, 1.85);
            const alpha = Math.min(0.85, trailFactor * (0.28 + g.intensity * 0.48) * pulseBeat * persistenceFadeTrail);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = g.glowColor;
            ctx.beginPath();
            ctx.arc(g.x, g.y, g.pulseRadius * (0.78 + trailFactor * 0.45), 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // C. Convective Core Pulsing Halos (45+ dBZ / SCIT Cores)
        const cores = convectiveCoresRef.current;
        for (let i = 0; i < cores.length; i++) {
          const core = cores[i];
          const deltaDeg = (sweepAngleDeg - core.azDeg + 360) % 360;
          const beamBoost = deltaDeg <= 70 ? 1 - deltaDeg / 70 : 0.15;
          const ringP = (pulsePhase + i * 0.31) % 1;
          const haloR = 7 + ringP * 15;
          ctx.globalAlpha = (1 - ringP) * (0.35 + beamBoost * 0.45);
          ctx.strokeStyle = core.maxDbz >= 55 ? '#fb7185' : '#fbbf24';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(core.x, core.y, haloR, 0, Math.PI * 2);
          ctx.stroke();
        }

        // C2. Sweep-Energized Severe Hook-Echo Polygon Perimeter Highlight
        if (showHookEchoPolygons && hookEchoScreenRef.current.length > 0) {
          const hookList = hookEchoScreenRef.current;
          for (let h = 0; h < hookList.length; h++) {
            const hp = hookList[h];
            const deltaDeg = (sweepAngleDeg - hp.azDeg + 360) % 360;
            if (deltaDeg <= 68 || hp.severity === 'TORNADIC_HOOK') {
              const glowStrength = deltaDeg <= 68 ? (1 - deltaDeg / 68) * 0.78 : 0.25;
              ctx.globalAlpha = glowStrength;
              ctx.strokeStyle = hp.severity === 'TORNADIC_HOOK' ? '#f43f5e' : '#fbbf24';
              ctx.lineWidth = hp.severity === 'TORNADIC_HOOK' ? 3.2 : 2.4;
              ctx.beginPath();
              hp.points.forEach((pt, idx) => {
                if (idx === 0) ctx.moveTo(pt.x, pt.y);
                else ctx.lineTo(pt.x, pt.y);
              });
              ctx.closePath();
              ctx.stroke();
            }
          }
          ctx.globalAlpha = 1;
        }

        // D. Trailing Phosphor Sweep Wedge (beam tilt & palette adaptive tint)
        const sweepTint =
          radarPalette === 'monochrome'
            ? '#cbd5e1'
            : radarPalette === 'hail_highlight' && elevationDeg >= 3.5
            ? '#fb7185'
            : elevationDeg >= 6.0
            ? '#a78bfa'
            : '#38bdf8';
        const wedgeSpanDeg = 48 * persistenceFadeTrail;
        const steps = 12;
        for (let s = 0; s < steps; s++) {
          const a0Deg = sweepAngleDeg - (s / steps) * wedgeSpanDeg;
          const a1Deg = sweepAngleDeg - ((s + 1) / steps) * wedgeSpanDeg;
          const a0 = ((a0Deg - 90) * Math.PI) / 180;
          const a1 = ((a1Deg - 90) * Math.PI) / 180;
          const frac = 1 - s / steps;
          ctx.globalAlpha = frac * frac * 0.19 * persistenceFadeTrail;
          ctx.fillStyle = sweepTint;
          ctx.beginPath();
          ctx.moveTo(centerX, centerY);
          ctx.arc(centerX, centerY, maxRadius, a1, a0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // E. Lightning Strike Density Overlay Region
      if (showLightningDensityOverlay) {
        ctx.save();
        const densityVal = lightningReport.cgDensity.terminalDensityPer100Km2Hr || 2.4;
        ctx.beginPath();
        ctx.arc(centerX, centerY, 38 * scale, 0, Math.PI * 2);
        ctx.fillStyle = densityVal >= severeDensityThreshold ? 'rgba(244, 63, 94, 0.12)' : 'rgba(245, 158, 11, 0.07)';
        ctx.fill();
        ctx.strokeStyle = densityVal >= severeDensityThreshold ? 'rgba(244, 63, 94, 0.65)' : 'rgba(245, 158, 11, 0.4)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // E2. RHI Cross-Section Radial Slice Indicator Line
      if (showRhiRadialOnPpi) {
        const rhiRad = ((rhiAzimuthDeg - 90) * Math.PI) / 180;
        const rhiX = centerX + Math.cos(rhiRad) * maxRadius;
        const rhiY = centerY + Math.sin(rhiRad) * maxRadius;
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(rhiX, rhiY);
        ctx.stroke();
        ctx.setLineDash([]);

        const tagDist = maxRadius * 0.88;
        const tx = centerX + Math.cos(rhiRad) * tagDist;
        const ty = centerY + Math.sin(rhiRad) * tagDist;
        ctx.fillStyle = 'rgba(6, 10, 20, 0.88)';
        ctx.fillRect(tx - 18, ty - 7, 36, 13);
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.fillStyle = '#fcd34d';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`RHI ${rhiAzimuthDeg}°`, tx, ty);
        ctx.restore();
      }

      // F. Leading Radar Sweep Beam
      const sweepRad = ((sweepAngleDeg - 90) * Math.PI) / 180;
      const sweepX = centerX + Math.cos(sweepRad) * maxRadius;
      const sweepY = centerY + Math.sin(sweepRad) * maxRadius;
      const leadBeamRgba =
        radarPalette === 'monochrome'
          ? '226, 232, 240'
          : elevationDeg >= 6.0
          ? '167, 139, 250'
          : '56, 189, 248';

      if (sweepPulseEnabled) {
        const glowGrad = ctx.createLinearGradient(centerX, centerY, sweepX, sweepY);
        glowGrad.addColorStop(0, `rgba(${leadBeamRgba}, 0.45)`);
        glowGrad.addColorStop(1, `rgba(${leadBeamRgba}, 0.08)`);
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(sweepX, sweepY);
        ctx.strokeStyle = glowGrad;
        ctx.lineWidth = 5;
        ctx.stroke();
      }

      const grad = ctx.createLinearGradient(centerX, centerY, sweepX, sweepY);
      grad.addColorStop(0, `rgba(${leadBeamRgba}, 0.96)`);
      grad.addColorStop(1, `rgba(${leadBeamRgba}, 0.25)`);
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.lineTo(sweepX, sweepY);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.9;
      ctx.stroke();

      ctx.restore();


      // 7. Draw Real-Time Cloud-to-Ground (CG) & IC Lightning Polarity Mapping Overlay
      if (showCgLightningOverlay) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
        ctx.clip();

        const strikePulse = sweepPulseEnabled ? 0.5 + 0.5 * Math.sin(pulsePhase * Math.PI * 4) : 0.6;
        const hoveredStrikeId = cursorInfo?.nearestStrike?.id;

        // Draw in Z-order: IC first -> -CG -> +CG on top
        const orderedStrikes = [...lightningReport.strikes].sort((a, b) => {
          const rank = (p: '+' | '-' | 'IC') => (p === 'IC' ? 0 : p === '-' ? 1 : 2);
          return rank(a.polarity) - rank(b.polarity);
        });

        orderedStrikes.forEach((strike) => {
          const isPos = strike.polarity === '+';
          const isNeg = strike.polarity === '-';
          const isIc = strike.polarity === 'IC';

          if (isPos && !showPosCgLayer) return;
          if (isNeg && !showNegCgLayer) return;
          if (isIc && !showIcLightningLayer) return;

          const sx = centerX + strike.xKm * scale;
          const sy = centerY + strike.yKm * scale;
          const ageAlpha = Math.max(0.42, 1 - (strike.ageSec / 900) * 0.55);
          const isFresh = strike.ageSec <= 140;
          const isHighKa = Math.abs(strike.peakCurrentKa) >= 48;
          const isHovered = hoveredStrikeId === strike.id;

          ctx.globalAlpha = isHovered ? 1 : ageAlpha;

          if (isIc) {
            ctx.beginPath();
            ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
            ctx.fillStyle = '#c084fc';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.65)';
            ctx.lineWidth = 0.6;
            ctx.stroke();
          } else if (isNeg) {
            // -CG Negative Polarity Marker: Cyan circle with crisp minus bar
            if (isFresh || isHovered) {
              ctx.beginPath();
              ctx.arc(sx, sy, 6 + strikePulse * 2.6, 0, Math.PI * 2);
              ctx.fillStyle = `rgba(56, 189, 248, ${(0.18 + strikePulse * 0.18).toFixed(2)})`;
              ctx.fill();
            }

            ctx.beginPath();
            ctx.arc(sx, sy, isHovered ? 6.2 : 4.8, 0, Math.PI * 2);
            ctx.fillStyle = '#0284c7';
            ctx.fill();
            ctx.strokeStyle = isHovered ? '#ffffff' : '#7dd3fc';
            ctx.lineWidth = isHovered ? 1.8 : 1.1;
            ctx.stroke();

            // Minus symbol inside marker
            ctx.beginPath();
            ctx.moveTo(sx - 2.6, sy);
            ctx.lineTo(sx + 2.6, sy);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.6;
            ctx.stroke();

            if (showCgPeakCurrentLabels && (isFresh || isHighKa || isHovered)) {
              ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
              ctx.fillStyle = 'rgba(6, 10, 20, 0.84)';
              ctx.fillRect(sx + 6, sy - 6, 33, 11);
              ctx.fillStyle = '#7dd3fc';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText(`${Math.round(strike.peakCurrentKa)}kA`, sx + 7, sy);
            }
          } else {
            // +CG Positive Polarity Marker: Amber/Rose diamond with crisp plus crosshair
            if (isFresh || isHighKa || isHovered) {
              ctx.beginPath();
              ctx.arc(sx, sy, 7.5 + strikePulse * 4.2, 0, Math.PI * 2);
              ctx.fillStyle = `rgba(245, 158, 11, ${(0.22 + strikePulse * 0.24).toFixed(2)})`;
              ctx.fill();
              ctx.strokeStyle = `rgba(251, 113, 133, ${(0.4 + strikePulse * 0.35).toFixed(2)})`;
              ctx.lineWidth = 1;
              ctx.stroke();
            }

            const r = isHovered ? 7.2 : 5.8;
            ctx.beginPath();
            ctx.moveTo(sx, sy - r);
            ctx.lineTo(sx + r, sy);
            ctx.lineTo(sx, sy + r);
            ctx.lineTo(sx - r, sy);
            ctx.closePath();
            ctx.fillStyle = Math.abs(strike.peakCurrentKa) >= 65 ? '#f43f5e' : '#f59e0b';
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = isHovered ? 1.8 : 1.1;
            ctx.stroke();

            // Plus (+) symbol inside diamond
            ctx.beginPath();
            ctx.moveTo(sx - 3, sy);
            ctx.lineTo(sx + 3, sy);
            ctx.moveTo(sx, sy - 3);
            ctx.lineTo(sx, sy + 3);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.6;
            ctx.stroke();

            if (showCgPeakCurrentLabels && (isFresh || isHighKa || isHovered)) {
              ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
              ctx.fillStyle = 'rgba(6, 10, 20, 0.9)';
              ctx.fillRect(sx + 7, sy - 6, 36, 11);
              ctx.fillStyle = Math.abs(strike.peakCurrentKa) >= 65 ? '#fda4af' : '#fcd34d';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText(`+${Math.round(strike.peakCurrentKa)}kA`, sx + 8, sy);
            }
          }

          if (isHovered) {
            ctx.beginPath();
            ctx.arc(sx, sy, 11.5, 0, Math.PI * 2);
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
        });

        ctx.globalAlpha = 1;
        ctx.restore();
      }

      // 8. Draw Targeted Alert Reticle if user selected one
      if (selectedStrikeReticle) {
        const rx = centerX + selectedStrikeReticle.xKm * scale;
        const ry = centerY + selectedStrikeReticle.yKm * scale;

        ctx.save();
        if (sweepPulseEnabled) {
          const lockPulseR = 14 + ((pulsePhase * 1.5) % 1) * 10;
          ctx.strokeStyle = `rgba(244, 63, 94, ${(1 - ((pulsePhase * 1.5) % 1)) * 0.7})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(rx, ry, lockPulseR, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rx, ry, 14, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(rx - 20, ry);
        ctx.lineTo(rx + 20, ry);
        ctx.moveTo(rx, ry - 20);
        ctx.lineTo(rx, ry + 20);
        ctx.stroke();

        ctx.fillStyle = '#f43f5e';
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.fillText(`TARGET: ${selectedStrikeReticle.id}`, rx + 16, ry - 16);
        ctx.restore();
      }

      // 9. Center Station Glyph & Pulse Beacon + Active Beam Elevation Stamp
      if (sweepPulseEnabled) {
        const centerWave = 5 + pulsePhase * 10;
        ctx.beginPath();
        ctx.arc(centerX, centerY, centerWave, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - pulsePhase) * 0.55})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(centerX, centerY, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Corner HUD Tilt & Range Ceiling Stamp
      ctx.save();
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.88)';
      ctx.textAlign = 'left';
      ctx.fillText(
        `EL ${elevationDeg.toFixed(1)}° · TOP ${computeBeamAltitudeKm(250, elevationDeg).toFixed(1)}km`,
        10,
        height - 10
      );
      ctx.restore();
    },
    [
      sweepPulseEnabled,
      lightningReport.strikes,
      selectedStrikeReticle,
      persistenceFadeTrail,
      showLightningDensityOverlay,
      showCgLightningOverlay,
      showPosCgLayer,
      showNegCgLayer,
      showIcLightningLayer,
      showCgPeakCurrentLabels,
      cursorInfo?.nearestStrike?.id,
      lightningReport.cgDensity.terminalDensityPer100Km2Hr,
      severeDensityThreshold,
      elevationDeg,
      radarPalette,
      showRhiRadialOnPpi,
      rhiAzimuthDeg,
      showHookEchoPolygons,
    ]
  );

  // Rebuild static offscreen buffer whenever radar data or layer toggles change
  useEffect(() => {
    rebuildBaseBuffer();
    renderDynamicRadarFrame(sweepAngleRef.current, pulsePhaseRef.current);
  }, [rebuildBaseBuffer, renderDynamicRadarFrame]);

  // Run smooth 60 FPS requestAnimationFrame sweep & multi-tilt VCP elevation cycle loop
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!sweepPulseEnabled || prefersReducedMotion) {
      sweepAngleRef.current = (liveTickSec * 45) % 360;
      renderDynamicRadarFrame(sweepAngleRef.current, 0.35);
      return;
    }

    lastAnimTsRef.current = performance.now();
    const seqTilts = activeMultiTiltSequence.tilts;

    const step = (now: number) => {
      const dtSec = Math.min(0.08, Math.max(0.001, (now - lastAnimTsRef.current) / 1000));
      lastAnimTsRef.current = now;

      // Rotate sweep at 52 deg/sec * playbackSpeed * radarRotationSpeed when playing; gently hold pulse when paused
      if (isPlaying) {
        const prevAngle = sweepAngleRef.current;
        const nextAngle = (prevAngle + dtSec * 52 * playbackSpeed * radarRotationSpeed) % 360;
        sweepAngleRef.current = nextAngle;
        if (autoVcpCycle && nextAngle < prevAngle) {
          setVcpSweepRevCount((r) => r + 1);
          setElevationDeg((prevEl) => {
            const idx = seqTilts.findIndex((t) => Math.abs(t - prevEl) < 0.25);
            const nextIdx = idx >= 0 ? (idx + 1) % seqTilts.length : 0;
            return seqTilts[nextIdx];
          });
        }
      }
      pulsePhaseRef.current = (pulsePhaseRef.current + dtSec * 0.72) % 1;

      renderDynamicRadarFrame(sweepAngleRef.current, pulsePhaseRef.current);
      rafIdRef.current = window.requestAnimationFrame(step);
    };

    rafIdRef.current = window.requestAnimationFrame(step);
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [
    sweepPulseEnabled,
    isPlaying,
    playbackSpeed,
    radarRotationSpeed,
    autoVcpCycle,
    activeMultiTiltSequence,
    liveTickSec,
    renderDynamicRadarFrame,
  ]);

  // Handle canvas mouse and touch interaction for polar cursor telemetry
  const processPointerCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) * canvas.width) / rect.width;
    const py = ((clientY - rect.top) * canvas.height) / rect.height;

    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const maxRadius = Math.min(centerX, centerY) - 20;
    const domainKm = 250;
    const scale = maxRadius / domainKm;

    const dx = (px - centerX) / scale;
    const dy = (py - centerY) / scale;
    const rangeKm = Math.round(Math.hypot(dx, dy) * 10) / 10;

    if (rangeKm > 260) {
      setCursorInfo(null);
      return;
    }

    let az = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
    if (az < 0) az += 360;

    const latDelta = -dy / 110.574;
    const lonScale = Math.max(0.2, Math.cos((station.lat * Math.PI) / 180)) * 111.32;
    const lonDelta = dx / lonScale;

    let windStr: string | undefined;
    if (showWindVectors) {
      const sampledWind = sampleWindVectorAtPoint(
        dx,
        dy,
        currentFrame,
        Math.max(4.5, observation.windSpeedKmh / 3.6),
        observation.windDirectionDeg,
        elevationDeg
      );
      const speedLabel =
        unit === 'metric'
          ? `${sampledWind.speedKmh} km/h`
          : `${sampledWind.speedKt} kt`;
      windStr = `${String(sampledWind.fromDeg).padStart(3, '0')}° @ ${speedLabel}`;
    }

    let cloudTopTempC: number | undefined;
    if (isIrCloudTopActive && rangeKm <= 250) {
      cloudTopTempC = sampleSatelliteBrightnessTempC(satelliteSnapshot, dx, dy);
    }

    let shearStr: string | undefined;
    let shearFeatureLabel: string | undefined;
    if (showVelocityShear && velocityShearAnalysis && rangeKm <= 250) {
      const shearSample = sampleRadialShearAtPoint(dx, dy, velocityShearAnalysis);
      shearStr = `${shearSample.shearE3 >= 0 ? '+' : ''}${shearSample.shearE3}×10⁻³s⁻¹`;
      if (shearSample.nearbySignature) {
        shearFeatureLabel = `${shearSample.nearbySignature.code} ΔV ${shearSample.nearbySignature.deltaVKt} kt`;
      }
    }

    const beamAltKm = computeBeamAltitudeKm(rangeKm, elevationDeg);

    let nearestStrike:
      | {
          id: string;
          polarity: '+' | '-' | 'IC';
          peakCurrentKa: number;
          rangeKm: number;
          azimuthDeg: number;
          ageSec: number;
          multiplicity: number;
          cellId?: string;
        }
      | undefined;

    if (showCgLightningOverlay) {
      let bestDistKm = 9.0;
      lightningReport.strikes.forEach((st) => {
        if (st.polarity === '+' && !showPosCgLayer) return;
        if (st.polarity === '-' && !showNegCgLayer) return;
        if (st.polarity === 'IC' && !showIcLightningLayer) return;
        const distKm = Math.hypot(st.xKm - dx, st.yKm - dy);
        if (distKm <= bestDistKm) {
          bestDistKm = distKm;
          nearestStrike = {
            id: st.id,
            polarity: st.polarity,
            peakCurrentKa: st.peakCurrentKa,
            rangeKm: st.rangeKm,
            azimuthDeg: st.azimuthDeg,
            ageSec: st.ageSec,
            multiplicity: st.multiplicity,
            cellId: st.cellId,
          };
        }
      });
    }

    setCursorInfo({
      xKm: Number(dx.toFixed(1)),
      yKm: Number(dy.toFixed(1)),
      rangeKm,
      azimuthDeg: az,
      beamAltKm: Number(beamAltKm.toFixed(2)),
      lat: Number((station.lat + latDelta).toFixed(4)),
      lon: Number((station.lon + lonDelta).toFixed(4)),
      valStr: `${rangeKm} km · ${az}° AZ`,
      windStr,
      cloudTopTempC,
      shearStr,
      shearFeatureLabel,
      nearestStrike,
    });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    processPointerCoords(e.clientX, e.clientY);
  };

  const handleTouch = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches && e.touches[0]) {
      processPointerCoords(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleMouseLeave = () => setCursorInfo(null);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) * canvas.width) / rect.width;
    const py = ((e.clientY - rect.top) * canvas.height) / rect.height;
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const maxRadius = Math.min(centerX, centerY) - 20;
    const dx = px - centerX;
    const dy = py - centerY;
    if (Math.hypot(dx, dy) > maxRadius + 8) return;

    const scale = maxRadius / 250;
    const dxKm = dx / scale;
    const dyKm = dy / scale;

    if (showCgLightningOverlay) {
      let clickedStrike: (typeof lightningReport.strikes)[number] | null = null;
      let bestDistKm = 8.0;
      lightningReport.strikes.forEach((st) => {
        if (st.type === 'IC') return;
        if (st.polarity === '+' && !showPosCgLayer) return;
        if (st.polarity === '-' && !showNegCgLayer) return;
        const dist = Math.hypot(st.xKm - dxKm, st.yKm - dyKm);
        if (dist <= bestDistKm) {
          bestDistKm = dist;
          clickedStrike = st;
        }
      });

      if (clickedStrike) {
        const hit = clickedStrike as (typeof lightningReport.strikes)[number];
        setSelectedStrikeReticle({
          id: hit.id,
          lat: hit.lat,
          lon: hit.lon,
          xKm: hit.xKm,
          yKm: hit.yKm,
        });
      }
    }

    let az = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
    if (az < 0) az += 360;
    setRhiAzimuthDeg(az);
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-[#070b14] text-slate-100 font-sans p-3 sm:p-5 space-y-4">
      {/* ── TOP WORKSTATION CONTROL STRIP ── */}
      <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-cyan-950/80 border border-cyan-500/40 text-cyan-400">
            <Radio className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h1 className="text-base font-bold text-white tracking-wide uppercase font-mono">
                Doppler Radar &amp; Multi-Satellite Workstation
              </h1>
              <span className="text-xs font-mono text-cyan-400">
                {station.radarModel} · {station.radarBand}-Band
              </span>
            </div>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              {station.icao} ({station.city}, {station.country}) · Scan Cadence: 6 min · Active Volume: {displayTimestampUtc} UTC
            </p>
          </div>
        </div>

        {/* Workstation Controls: Beam Elevation, Products & Palettes */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Elevation Tilt Selector */}
          <div className="flex flex-wrap items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5 font-mono text-xs" title="Radar Beam Elevation Angle">
            <span className="px-2 text-[10px] text-slate-400 uppercase hidden sm:inline">Tilt</span>
            {VCP_TILT_PRESETS.map((tilt) => (
              <button
                key={tilt}
                type="button"
                onClick={() => {
                  setAutoVcpCycle(false);
                  setElevationDeg(tilt);
                }}
                className={`px-2 py-1 rounded text-[11px] tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                  Math.abs(elevationDeg - tilt) < 0.05
                    ? 'bg-slate-700 text-cyan-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tilt.toFixed(1)}°
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAutoVcpCycle((v) => !v)}
              aria-pressed={autoVcpCycle}
              className={`ml-0.5 px-2 py-1 rounded text-[10px] uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                autoVcpCycle
                  ? 'bg-cyan-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-cyan-300'
              }`}
              title="Enable Multi-Tilt PPI sweep animation across selected VCP elevation slices"
            >
              Multi-Tilt
            </button>
          </div>

          {/* Product Selector */}
          <div className="flex items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5 text-xs font-mono">
            {(['dBZ', 'Velocity', 'SpectrumWidth'] as RadarProductType[]).map((prod) => (
              <button
                key={prod}
                type="button"
                onClick={() => setProductType(prod)}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  productType === prod
                    ? 'bg-cyan-700 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {prod === 'dBZ' ? 'Reflectivity' : prod === 'Velocity' ? 'Doppler Velocity' : 'Turbulence (SW)'}
              </button>
            ))}
          </div>

          {/* Radar Palette Selector (Reflectivity or Radial Velocity Table) */}
          <div className="flex flex-wrap items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5 text-xs font-mono">
            {productType === 'Velocity'
              ? VELOCITY_PALETTE_OPTIONS.map((vpal) => (
                  <button
                    key={vpal.id}
                    type="button"
                    onClick={() => setVelocityPalette(vpal.id)}
                    className={`px-2 py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                      velocityPalette === vpal.id
                        ? 'bg-slate-700 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title={vpal.label}
                  >
                    {vpal.shortLabel}
                  </button>
                ))
              : RADAR_PALETTE_OPTIONS.map((pal) => (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() => handleSelectPalette(pal.id)}
                    className={`px-2 py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                      radarPalette === pal.id
                        ? 'bg-slate-700 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title={pal.label}
                  >
                    {pal.shortLabel}
                  </button>
                ))}
          </div>
        </div>
      </div>

      {/* ── MAIN WORKSPACE GRID: RADAR VIEWPORT + SATELLITE/LIGHTNING DOCKS ── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* LEFT / CENTER VIEWPORT (7 Cols) */}
        <div className="xl:col-span-7 flex flex-col gap-3">
          {/* Radar Canvas Card */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3 shadow-xl relative flex flex-col items-center">
            {/* Top Toolbar Overlay on Radar Viewport */}
            <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs font-mono mb-2 px-1">
              <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <span className="text-slate-300 font-semibold uppercase tabular-nums">
                  Sweep 250 km · Tilt {elevationDeg.toFixed(1)}°
                  <span className="text-cyan-400 ml-1.5 font-normal">
                    (250km Alt: {computeBeamAltitudeKm(250, elevationDeg).toFixed(1)}km)
                  </span>
                </span>
                {cursorInfo && (
                  <div className="text-cyan-400 bg-[#060a14] px-2 py-0.5 rounded border border-slate-800 text-[11px] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 max-w-full">
                    <span>
                      {cursorInfo.rangeKm} km · {cursorInfo.azimuthDeg}° · Beam Alt: {cursorInfo.beamAltKm.toFixed(1)} km · Lat: {cursorInfo.lat}, Lon: {cursorInfo.lon}
                    </span>
                    {cursorInfo.windStr && (
                      <span className="text-emerald-300 sm:pl-2 sm:border-l border-slate-700">
                        Wind: {cursorInfo.windStr}
                      </span>
                    )}
                    {cursorInfo.cloudTopTempC !== undefined && (
                      <span className="text-fuchsia-300 sm:pl-2 sm:border-l border-slate-700">
                        IR Cloud Top:{' '}
                        {unit === 'metric'
                          ? `${cursorInfo.cloudTopTempC.toFixed(1)}°C`
                          : `${Math.round((cursorInfo.cloudTopTempC * 9) / 5 + 32)}°F (${cursorInfo.cloudTopTempC.toFixed(1)}°C)`}
                      </span>
                    )}
                    {cursorInfo.shearStr && (
                      <span className="text-rose-300 sm:pl-2 sm:border-l border-slate-700">
                        Shear: {cursorInfo.shearStr}
                        {cursorInfo.shearFeatureLabel ? ` (${cursorInfo.shearFeatureLabel})` : ''}
                      </span>
                    )}
                    {cursorInfo.nearestStrike && (
                      <span
                        className={`sm:pl-2 sm:border-l border-slate-700 font-semibold ${
                          cursorInfo.nearestStrike.polarity === '+'
                            ? 'text-amber-300'
                            : cursorInfo.nearestStrike.polarity === '-'
                            ? 'text-sky-300'
                            : 'text-purple-300'
                        }`}
                      >
                        ⚡ {cursorInfo.nearestStrike.id} ({cursorInfo.nearestStrike.polarity === '+' ? '+CG' : cursorInfo.nearestStrike.polarity === '-' ? '-CG' : 'IC'}{' '}
                        {cursorInfo.nearestStrike.peakCurrentKa > 0
                          ? `+${cursorInfo.nearestStrike.peakCurrentKa}`
                          : cursorInfo.nearestStrike.peakCurrentKa}{' '}
                        kA · {cursorInfo.nearestStrike.ageSec}s ago)
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSweepPulseEnabled((prev) => !prev)}
                  aria-pressed={sweepPulseEnabled}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                    sweepPulseEnabled
                      ? 'bg-sky-950/80 border-sky-400/70 text-sky-100 shadow-xs'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle 60 FPS pulsing reflectivity sweep and phosphor afterglow animation"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Sweep Pulse</span>
                  <span className={`font-bold ${sweepPulseEnabled ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {sweepPulseEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowVelocityShear((prev) => !prev)}
                  aria-pressed={showVelocityShear}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                    showVelocityShear
                      ? 'bg-rose-950/80 border-rose-400/75 text-rose-100 shadow-xs'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle radial velocity shear detection overlay for microburst divergence and tornadic rotation couplets"
                >
                  <Activity className="w-3 h-3" />
                  <span>Velocity Shear</span>
                  <span className={`font-bold ${showVelocityShear ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {showVelocityShear ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleIrCloudTop}
                  aria-pressed={isIrCloudTopActive}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                    isIrCloudTopActive
                      ? 'bg-fuchsia-950/75 border-fuchsia-400/70 text-fuchsia-200 shadow-xs'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle geostationary infrared (IR) satellite cloud top brightness temperature overlay"
                >
                  <Thermometer className="w-3 h-3" />
                  <span>IR Cloud Top</span>
                  <span className={`font-bold ${isIrCloudTopActive ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {isIrCloudTopActive ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowWindVectors((prev) => !prev)}
                  aria-pressed={showWindVectors}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                    showWindVectors
                      ? 'bg-cyan-950/80 border-cyan-400/70 text-cyan-200 shadow-xs'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Overlay wind velocity vectors directly on top of radar reflectivity imagery"
                >
                  <Wind className="w-3 h-3" />
                  <span>Wind Vectors</span>
                  <span className={`font-bold ${showWindVectors ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {showWindVectors ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHookEchoPolygons((prev) => !prev)}
                  aria-pressed={showHookEchoPolygons}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                    showHookEchoPolygons
                      ? 'bg-rose-950/70 border-rose-500/60 text-rose-100 shadow-xs'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Highlight severe supercell hook-echo appendages and bounded weak-echo inflow notches"
                >
                  <ShieldAlert className="w-3 h-3" />
                  <span>Hook Echo ({hookEchoPolygons.length})</span>
                  <span className={`font-bold ${showHookEchoPolygons ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {showHookEchoPolygons ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRampSafetyRings((prev) => !prev)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap ${
                    showRampSafetyRings
                      ? 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                      : 'bg-[#060a14] border-slate-800 text-slate-500 hover:text-slate-300'
                  }`}
                >
                  Ramp Safety Rings (8/15/30km)
                </button>
                <button
                  type="button"
                  onClick={() => setShowRangeRings((prev) => !prev)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap ${
                    showRangeRings ? 'bg-cyan-950/70 border-cyan-500 text-cyan-200' : 'bg-[#060a14] border-slate-800 text-slate-500'
                  }`}
                  title="Toggle range rings"
                >
                  Rings: {showRangeRings ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAzimuthRadials((prev) => !prev)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap ${
                    showAzimuthRadials ? 'bg-cyan-950/70 border-cyan-500 text-cyan-200' : 'bg-[#060a14] border-slate-800 text-slate-500'
                  }`}
                  title="Toggle azimuth radial lines"
                >
                  Radials: {showAzimuthRadials ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBeamHeightMarkers((prev) => !prev)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap ${
                    showBeamHeightMarkers ? 'bg-cyan-950/70 border-cyan-500 text-cyan-200' : 'bg-[#060a14] border-slate-800 text-slate-500'
                  }`}
                  title="Toggle beam height altimetry markers on range rings"
                >
                  Beam Alt: {showBeamHeightMarkers ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsCalibrationOpen((prev) => !prev)}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1 ${
                    isCalibrationOpen ? 'bg-amber-950/80 border-amber-500 text-amber-200 font-bold' : 'bg-[#060a14] border-slate-800 text-amber-400 hover:border-amber-500/60'
                  }`}
                  title="Open real-time radar calibration status monitor"
                >
                  <Gauge className="w-3 h-3" />
                  <span>Calibration Monitor</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSectorScanMode((cur) => (cur === '360' ? '90' : cur === '90' ? '45_wedge' : '360'))}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1 ${
                    sectorScanMode !== '360' ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200 font-bold' : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle sectoral sector-scan azimuth wedge zoom"
                >
                  <span>Sector: {sectorScanMode === '360' ? 'Full 360°' : sectorScanMode === '90' ? '90° Sector' : '45° Wedge'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsSpectrumWidthOpen((prev) => !prev)}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1 ${
                    isSpectrumWidthOpen ? 'bg-purple-950/80 border-purple-400 text-purple-200 font-bold' : 'bg-[#060a14] border-slate-800 text-purple-300 hover:border-purple-500/60'
                  }`}
                  title="Open Doppler velocity spectrum width turbulence graph panel"
                >
                  <Activity className="w-3 h-3" />
                  <span>Spectrum Width</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTotalLightningMapper((prev) => !prev)}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1 ${
                    showTotalLightningMapper ? 'bg-amber-950/80 border-amber-400 text-amber-200 font-bold' : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle Total Lightning Mapper overlay (IC + CG flash density)"
                >
                  <Zap className="w-3 h-3 text-amber-400" />
                  <span>TLM: {showTotalLightningMapper ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCgLightningOverlay((prev) => !prev)}
                  aria-pressed={showCgLightningOverlay}
                  className={`px-2.5 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap flex items-center gap-1 ${
                    showCgLightningOverlay
                      ? 'bg-amber-950/80 border-amber-400/75 text-amber-100 font-bold'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle Real-Time Cloud-to-Ground (CG) Lightning Polarity Mapping Overlay"
                >
                  <Zap className="w-3 h-3 text-amber-400" />
                  <span>CG Polarity</span>
                  <span className={`font-bold ${showCgLightningOverlay ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {showCgLightningOverlay ? 'ON' : 'OFF'}
                  </span>
                </button>
                {selectedStrikeReticle && (
                  <button
                    type="button"
                    onClick={() => setSelectedStrikeReticle(null)}
                    className="text-[10px] text-rose-400 hover:text-rose-200 bg-rose-950/40 px-1.5 py-0.5 rounded border border-rose-800"
                  >
                    Clear Target Reticle
                  </button>
                )}
              </div>
            </div>

            {/* Real-Time CG Lightning Strike Polarity Filter & Legend Strip */}
            <div className="w-full mb-2 bg-[#060a14] border border-slate-800/90 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-400 uppercase tracking-wider mr-1">CG Polarity Map:</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowCgLightningOverlay(true);
                    setShowPosCgLayer((v) => !v);
                  }}
                  aria-pressed={showCgLightningOverlay && showPosCgLayer}
                  className={`px-2 py-0.5 rounded border transition-colors flex items-center gap-1 whitespace-nowrap ${
                    showCgLightningOverlay && showPosCgLayer
                      ? 'bg-amber-950/75 border-amber-500/65 text-amber-200 font-semibold'
                      : 'bg-slate-900/70 border-slate-800 text-slate-500'
                  }`}
                  title="Toggle Positive Cloud-to-Ground (+CG) supercell/anvil strikes"
                >
                  <span className="text-amber-300 font-bold">◆ +CG</span>
                  <span>({lightningReport.airportStatus.posCgCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowCgLightningOverlay(true);
                    setShowNegCgLayer((v) => !v);
                  }}
                  aria-pressed={showCgLightningOverlay && showNegCgLayer}
                  className={`px-2 py-0.5 rounded border transition-colors flex items-center gap-1 whitespace-nowrap ${
                    showCgLightningOverlay && showNegCgLayer
                      ? 'bg-sky-950/75 border-sky-500/65 text-sky-200 font-semibold'
                      : 'bg-slate-900/70 border-slate-800 text-slate-500'
                  }`}
                  title="Toggle Negative Cloud-to-Ground (-CG) core strikes"
                >
                  <span className="text-sky-300 font-bold">⊖ -CG</span>
                  <span>({lightningReport.airportStatus.negCgCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowCgLightningOverlay(true);
                    setShowIcLightningLayer((v) => !v);
                  }}
                  aria-pressed={showCgLightningOverlay && showIcLightningLayer}
                  className={`px-2 py-0.5 rounded border transition-colors flex items-center gap-1 whitespace-nowrap ${
                    showCgLightningOverlay && showIcLightningLayer
                      ? 'bg-purple-950/75 border-purple-500/65 text-purple-200 font-semibold'
                      : 'bg-slate-900/70 border-slate-800 text-slate-500'
                  }`}
                  title="Toggle Intracloud (IC) flashes"
                >
                  <span className="text-purple-300 font-bold">● IC</span>
                  <span>({lightningReport.airportStatus.icCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCgPeakCurrentLabels((v) => !v)}
                  className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap ${
                    showCgPeakCurrentLabels
                      ? 'bg-slate-800 border-slate-600 text-slate-200'
                      : 'bg-slate-900/70 border-slate-800 text-slate-500'
                  }`}
                  title="Toggle kA peak current annotations on fresh/extreme CG strokes"
                >
                  kA Tags: {showCgPeakCurrentLabels ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowLightningDensityOverlay((v) => !v)}
                  className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap ${
                    showLightningDensityOverlay
                      ? 'bg-rose-950/70 border-rose-500/60 text-rose-200'
                      : 'bg-slate-900/70 border-slate-800 text-slate-500'
                  }`}
                  title="Toggle TMA CG Stroke Density Zone Circle"
                >
                  CG Ring
                </button>
              </div>

              <div className="flex items-center gap-3 text-slate-300">
                <span>
                  +CG Share:{' '}
                  <strong className="text-amber-300">
                    {lightningReport.airportStatus.posCgCount + lightningReport.airportStatus.negCgCount > 0
                      ? Math.round(
                          (lightningReport.airportStatus.posCgCount /
                            (lightningReport.airportStatus.posCgCount + lightningReport.airportStatus.negCgCount)) *
                            100
                        )
                      : 0}
                    %
                  </strong>
                </span>
                <span>
                  Peak:{' '}
                  <strong className="text-rose-300">
                    {lightningReport.airportStatus.peakCurrentKa > 0
                      ? `+${lightningReport.airportStatus.peakCurrentKa}`
                      : lightningReport.airportStatus.peakCurrentKa}{' '}
                    kA
                  </strong>
                </span>
              </div>
            </div>

            {/* Radar HTML5 Canvas */}
            <div className="relative border border-slate-800/80 rounded-lg overflow-hidden bg-[#060a14] shadow-inner max-w-full flex items-center justify-center p-0.5 sm:p-1">
              <canvas
                ref={canvasRef}
                width={560}
                height={560}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                onClick={handleCanvasClick}
                onTouchStart={handleTouch}
                onTouchMove={handleTouch}
                onTouchEnd={handleMouseLeave}
                className="cursor-crosshair w-full max-w-[340px] sm:max-w-[460px] md:max-w-[540px] aspect-square touch-none select-none"
                title="Hover for polar cursor telemetry · Click anywhere to slice RHI beam cross-section along azimuth"
              />

              {/* Floating Multi-Tilt VCP Scan HUD (when Multi-Tilt enabled) */}
              {autoVcpCycle && (
                <div
                  className={`hidden sm:flex absolute ${isSatelliteEnabled ? 'top-10' : 'top-2'} left-2 bg-[#0b1324]/92 border border-cyan-500/50 rounded px-2.5 py-1 text-[10px] font-mono backdrop-blur items-center gap-2 shadow-lg tabular-nums`}
                >
                  <span className="text-cyan-300 font-bold uppercase">Multi-Tilt VCP</span>
                  <span className="text-slate-300">
                    Cut{' '}
                    {Math.max(
                      1,
                      activeMultiTiltSequence.tilts.findIndex((t) => Math.abs(t - elevationDeg) < 0.25) + 1
                    )}
                    /{activeMultiTiltSequence.tilts.length}
                  </span>
                  <span className="text-amber-300 font-bold">{elevationDeg.toFixed(1)}°</span>
                  <span className="text-slate-400">Rev #{vcpSweepRevCount}</span>
                </div>
              )}

              {/* Floating Active Satellite Badge on Radar (sm+ to prevent phone canvas occlusion) */}
              {isSatelliteEnabled && (
                <div className="hidden sm:flex absolute top-2 left-2 bg-[#0b1324]/90 border border-slate-700/80 rounded px-2 py-1 text-[10px] font-mono backdrop-blur items-center gap-1.5 shadow-lg">
                  <Satellite className="w-3 h-3 text-cyan-400" />
                  <span className="font-semibold text-cyan-200">
                    {satelliteSnapshot.platform} ({satelliteSnapshot.subSatelliteLon})
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-300">{satelliteSnapshot.wavelengthUm}</span>
                  <span className="text-emerald-400 font-semibold tabular-nums">
                    {satelliteSnapshot.scanAgeMin}m ago
                  </span>
                </div>
              )}

              {/* Floating Radial Velocity Shear Legend Badge when active (sm+) */}
              {showVelocityShear && velocityShearAnalysis && (
                <div className="hidden sm:block absolute top-2 right-2 bg-[#0b1324]/92 border border-rose-500/45 rounded px-2.5 py-1.5 text-[10px] font-mono backdrop-blur space-y-1 shadow-lg tabular-nums">
                  <div className="flex items-center justify-between gap-3 text-rose-200 font-semibold">
                    <span className="flex items-center gap-1">
                      <Activity className="w-3 h-3 text-rose-400" />
                      <span>RADIAL SHEAR</span>
                    </span>
                    <span className="text-amber-300">Peak ΔV: {velocityShearAnalysis.peakDeltaVKt} kt</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[9px] text-slate-300">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-fuchsia-400 inline-block" />
                      <span>TVS ({velocityShearAnalysis.tvsCount})</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" />
                      <span>Meso ({velocityShearAnalysis.mesoCount})</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-orange-400 inline-block" />
                      <span>Microburst ({velocityShearAnalysis.microburstCount})</span>
                    </span>
                  </div>
                </div>
              )}

              {/* Floating Wind Velocity Vector Legend Badge when active (sm+) */}
              {showWindVectors && (
                <div className="hidden sm:flex absolute bottom-2 left-2 bg-[#0b1324]/90 border border-cyan-500/40 rounded px-2.5 py-1.5 text-[10px] font-mono backdrop-blur flex-wrap items-center gap-2.5 shadow-lg tabular-nums">
                  <div className="flex items-center gap-1 text-cyan-200 font-semibold">
                    <Wind className="w-3 h-3 text-cyan-400" />
                    <span>WIND VECTORS</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-300">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-0.5 bg-slate-200 inline-block" />
                      <span>{unit === 'metric' ? '<37' : '<20'}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-0.5 bg-cyan-400 inline-block" />
                      <span>{unit === 'metric' ? '37-65' : '20-35'}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-0.5 bg-amber-400 inline-block" />
                      <span>{unit === 'metric' ? '65-93' : '35-50'}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-0.5 bg-rose-400 inline-block" />
                      <span>{unit === 'metric' ? '93+ km/h' : '50+ kt'}</span>
                    </span>
                  </div>
                  {peakWindVector && (
                    <span className="text-amber-300 font-semibold border-l border-slate-700 pl-2">
                      Peak: {unit === 'metric' ? `${peakWindVector.speedKmh} km/h` : `${peakWindVector.speedKt} kt`}
                    </span>
                  )}
                </div>
              )}

              {/* Floating Geostationary IR Cloud Top Temp Scale Badge when active (sm+) */}
              {isIrCloudTopActive && (
                <div className="hidden sm:block absolute bottom-2 right-2 bg-[#0b1324]/92 border border-fuchsia-500/45 rounded px-2.5 py-1.5 text-[10px] font-mono backdrop-blur space-y-1 shadow-lg tabular-nums max-w-[240px]">
                  <div className="flex items-center justify-between gap-2 text-fuchsia-200 font-semibold">
                    <span className="flex items-center gap-1">
                      <Thermometer className="w-3 h-3 text-fuchsia-400" />
                      <span>IR CLOUD TOP BT</span>
                    </span>
                    <span className="text-fuchsia-300">Min: {satelliteSnapshot.coldestTopC}°C</span>
                  </div>
                  <div className="h-1.5 w-full rounded bg-gradient-to-r from-sky-500 via-emerald-400 via-amber-400 via-rose-500 to-fuchsia-300" />
                  <div className="flex justify-between text-[9px] text-slate-400">
                    <span>-15°C</span>
                    <span>-35°C</span>
                    <span>-55°C</span>
                    <span>-75°C+</span>
                  </div>
                </div>
              )}
            </div>

            {/* Compact Mobile Overlay Telemetry Bar (visible < sm instead of covering radar canvas) */}
            {(isSatelliteEnabled || (showVelocityShear && velocityShearAnalysis) || showWindVectors || isIrCloudTopActive) && (
              <div className="sm:hidden w-full mt-2 bg-[#060a14] border border-slate-800 rounded-lg p-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono tabular-nums text-slate-300">
                {isSatelliteEnabled && (
                  <span className="text-cyan-300">
                    SAT: {satelliteSnapshot.platform} {satelliteSnapshot.wavelengthUm}
                  </span>
                )}
                {showVelocityShear && velocityShearAnalysis && (
                  <span className="text-rose-300">
                    SHEAR Peak ΔV: {velocityShearAnalysis.peakDeltaVKt} kt
                  </span>
                )}
                {showWindVectors && peakWindVector && (
                  <span className="text-emerald-300">
                    WIND Peak: {unit === 'metric' ? `${peakWindVector.speedKmh} km/h` : `${peakWindVector.speedKt} kt`}
                  </span>
                )}
                {isIrCloudTopActive && (
                  <span className="text-fuchsia-300">
                    IR Min: {satelliteSnapshot.coldestTopC}°C
                  </span>
                )}
              </div>
            )}

            {/* ── SMOOTH DOPPLER PRECIPITATION SCAN PLAYBACK CONTROL BAR ── */}
            <div className="w-full mt-3 bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2.5 font-mono">
              {/* Top Row: Live Scan Readout + Relative Offset + Max dBZ */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-cyan-300">
                    Scan {currentFrameIdx + 1}/{radarFrames.length}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-white font-semibold">{displayTimestampUtc} UTC</span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-slate-400">
                    {currentFrameIdx === maxScanIdx
                      ? 'Latest Scan (T-0m)'
                      : `T-${(maxScanIdx - currentFrameIdx) * 6}m`}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-slate-400">
                    Peak Echo:{' '}
                    <strong className="text-amber-300">
                      {Math.max(...currentFrame.stormCells.map((c) => c.maxDbz), 0)} dBZ
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSmoothMorphEnabled((v) => !v)}
                    aria-pressed={smoothMorphEnabled}
                    className={`px-2 py-1 rounded border text-[10px] transition-colors whitespace-nowrap shrink-0 ${
                      smoothMorphEnabled
                        ? 'bg-cyan-950/70 border-cyan-500/50 text-cyan-200 font-semibold'
                        : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                    title="Interpolate storm cell motion and reflectivity smoothly between 6-minute volume scans"
                  >
                    Smooth Morph: {smoothMorphEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Interactive Time-Step Slider with Clickable Volume Scan Ticks */}
              <div className="space-y-1.5">
                <div className="relative flex items-center">
                  <input
                    type="range"
                    min={0}
                    max={maxScanIdx}
                    step={smoothMorphEnabled ? 0.04 : 1}
                    value={Math.min(maxScanIdx, scanProgress)}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setScanProgress(Number(e.target.value));
                    }}
                    aria-label="Doppler Radar Precipitation Time-Step Slider"
                    className="w-full h-2 rounded-lg appearance-none cursor-pointer accent-cyan-400 bg-slate-800/90"
                    style={{
                      background: `linear-gradient(to right, #06b6d4 0%, #06b6d4 ${
                        maxScanIdx > 0 ? (Math.min(maxScanIdx, scanProgress) / maxScanIdx) * 100 : 0
                      }%, #1e293b ${
                        maxScanIdx > 0 ? (Math.min(maxScanIdx, scanProgress) / maxScanIdx) * 100 : 0
                      }%, #1e293b 100%)`,
                    }}
                  />
                </div>

                {/* Clickable Frame Timestamp Step Markers */}
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-1 text-[10px] tabular-nums">
                  {radarFrames.map((frame, idx) => {
                    const isActiveStep = currentFrameIdx === idx;
                    return (
                      <button
                        key={frame.id}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setScanProgress(idx);
                        }}
                        className={`py-1 px-1 rounded text-center transition-colors border whitespace-nowrap ${
                          isActiveStep
                            ? 'bg-cyan-950/75 border-cyan-500/60 text-cyan-200 font-bold'
                            : 'bg-[#0b1324]/70 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                        }`}
                        title={`Jump to scan ${idx + 1} (${frame.timestamp} UTC)`}
                      >
                        {frame.timestamp}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Row: Transport Buttons + Loop Mode + Loop Speed Presets & Fine Slider */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1.5 border-t border-slate-800/90 text-xs">
                {/* Transport Controls */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setScanProgress(0);
                    }}
                    className="min-h-[36px] min-w-[36px] p-2 rounded-lg bg-[#0b1324] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors flex items-center justify-center"
                    title="Jump to First Scan"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setScanProgress((prev) => (Math.round(prev) - 1 + radarFrames.length) % radarFrames.length);
                    }}
                    className="min-h-[36px] min-w-[36px] p-2 rounded-lg bg-[#0b1324] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors flex items-center justify-center"
                    title="Step Back One Scan (-6 min)"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPlaying && loopMode === 'once' && scanProgress >= maxScanIdx - 0.05) {
                        setScanProgress(0);
                      }
                      setIsPlaying((p) => !p);
                    }}
                    className="min-h-[36px] px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play Loop'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setScanProgress((prev) => (Math.round(prev) + 1) % radarFrames.length);
                    }}
                    className="min-h-[36px] min-w-[36px] p-2 rounded-lg bg-[#0b1324] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors flex items-center justify-center"
                    title="Step Forward One Scan (+6 min)"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Loop Mode Selector */}
                <div className="flex items-center bg-[#0b1324] border border-slate-800 rounded-lg p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'loop', label: 'Loop', icon: Repeat },
                      { id: 'bounce', label: 'Bounce', icon: ArrowLeftRight },
                      { id: 'once', label: 'Once', icon: Play },
                    ] as const
                  ).map((mode) => {
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setLoopMode(mode.id)}
                        className={`px-2.5 py-1.5 rounded flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                          loopMode === mode.id
                            ? 'bg-slate-700 text-cyan-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Icon className="w-3 h-3 shrink-0" />
                        <span>{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Loop Speed Adjustments */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-slate-400 uppercase">Speed</span>
                  <div className="flex items-center bg-[#0b1324] border border-slate-800 rounded-lg p-0.5 text-[11px] tabular-nums">
                    {[0.25, 0.5, 1, 2, 4].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPlaybackSpeed(spd)}
                        className={`px-2 py-1.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                          playbackSpeed === spd
                            ? 'bg-cyan-700 text-white font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={4}
                    step={0.25}
                    value={playbackSpeed}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    aria-label="Radar Loop Playback Speed"
                    className="w-16 sm:w-20 accent-cyan-400 cursor-pointer"
                  />
                  <span className="text-[11px] text-cyan-300 font-bold tabular-nums w-10 text-right">
                    {playbackSpeed.toFixed(2).replace(/\.00$/, '')}x
                  </span>
                </div>
              </div>
            </div>

            {/* ── CUSTOMIZABLE BEAM TILT GEOMETRY & REFLECTIVITY COLOR TABLE CONTROLS ── */}
            <div className="w-full mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3 font-mono">
              {/* Beam Elevation Tilt & 4/3 Earth Refraction Slice */}
              <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                      Custom Beam Tilt Angle (VCP)
                    </span>
                    <span className="text-xs font-bold text-cyan-300 tabular-nums">
                      {elevationDeg.toFixed(1)}° Elevation · Max Range Alt{' '}
                      {computeBeamAltitudeKm(250, elevationDeg).toFixed(1)} km (
                      {Math.round((computeBeamAltitudeKm(250, elevationDeg) * 3280.84) / 100) / 10} kft)
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAutoVcpCycle(false);
                        setElevationDeg((v) => Math.max(0.3, Number((v - 0.1).toFixed(1))));
                      }}
                      className="px-2 py-1 rounded bg-[#0b1324] border border-slate-800 text-slate-300 hover:text-white text-[11px] tabular-nums"
                      title="Decrease Tilt by 0.1°"
                    >
                      -0.1°
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAutoVcpCycle(false);
                        setElevationDeg((v) => Math.min(19.5, Number((v + 0.1).toFixed(1))));
                      }}
                      className="px-2 py-1 rounded bg-[#0b1324] border border-slate-800 text-slate-300 hover:text-white text-[11px] tabular-nums"
                      title="Increase Tilt by 0.1°"
                    >
                      +0.1°
                    </button>
                  </div>
                </div>

                {/* Continuous Fine Tilt Slider (0.3° to 19.5°) */}
                <div className="flex items-center gap-2.5">
                  <span className="text-[10px] text-slate-400 tabular-nums">0.3°</span>
                  <input
                    type="range"
                    min={0.3}
                    max={19.5}
                    step={0.1}
                    value={elevationDeg}
                    onChange={(e) => {
                      setAutoVcpCycle(false);
                      setElevationDeg(Number(e.target.value));
                    }}
                    aria-label="Custom Radar Beam Tilt Angle"
                    className="flex-1 accent-cyan-400 cursor-pointer"
                  />
                  <span className="text-[10px] text-slate-400 tabular-nums">19.5°</span>
                </div>

                {/* Multi-Tilt VCP Sweep Sequence Controls */}
                <div className="bg-[#0b1324]/80 border border-slate-800/90 rounded-lg p-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span className="text-slate-300 font-semibold uppercase tracking-wider">
                      Multi-Tilt Sweep Sequence
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAutoVcpCycle((v) => !v)}
                        aria-pressed={autoVcpCycle}
                        className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
                          autoVcpCycle
                            ? 'bg-cyan-700 border-cyan-500 text-white font-semibold'
                            : 'bg-[#060a14] border-slate-700 text-slate-300 hover:border-cyan-500/60'
                        }`}
                      >
                        {autoVcpCycle ? 'Sweeping VCP: ON' : 'Start Multi-Tilt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const seq = activeMultiTiltSequence.tilts;
                          const idx = seq.findIndex((t) => Math.abs(t - elevationDeg) < 0.25);
                          const nextIdx = idx >= 0 ? (idx + 1) % seq.length : 0;
                          setElevationDeg(seq[nextIdx]);
                        }}
                        className="px-2 py-0.5 rounded bg-[#060a14] border border-slate-700 text-cyan-300 hover:border-cyan-400 transition-colors whitespace-nowrap shrink-0"
                        title="Step immediately to next tilt cut in active VCP sequence"
                      >
                        Next Cut
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 text-[9px]">
                    {MULTI_TILT_SEQUENCES.map((seq) => {
                      const activeSeq = multiTiltSequence === seq.id;
                      return (
                        <button
                          key={seq.id}
                          type="button"
                          onClick={() => {
                            setMultiTiltSequence(seq.id);
                            setElevationDeg(seq.tilts[0]);
                            setAutoVcpCycle(true);
                          }}
                          className={`px-1.5 py-1 rounded border text-center transition-colors whitespace-nowrap ${
                            activeSeq
                              ? 'bg-cyan-950/75 border-cyan-500/70 text-cyan-200 font-bold'
                              : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                          title={seq.label}
                        >
                          {seq.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[9px] tabular-nums">
                    {activeMultiTiltSequence.tilts.map((t) => {
                      const isActiveCut = Math.abs(elevationDeg - t) < 0.2;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setElevationDeg(t)}
                          className={`px-1.5 py-0.5 rounded border transition-colors ${
                            isActiveCut
                              ? 'bg-cyan-600 border-cyan-400 text-white font-bold'
                              : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {t.toFixed(1)}°
                        </button>
                      );
                    })}
                    <span className="ml-auto text-slate-400">
                      Rev #{vcpSweepRevCount}
                    </span>
                  </div>
                </div>

                {/* Live 4/3 Earth-Radius Beam Cross-Section Mini Profile */}
                <div className="bg-[#0b1324]/70 border border-slate-800/80 rounded-lg p-2 space-y-1.5">
                  <svg
                    viewBox="0 0 260 54"
                    className="w-full h-12 overflow-visible"
                    aria-label="Radar beam elevation vertical profile"
                  >
                    {/* Altitude grid lines */}
                    {[5, 10, 15].map((altKm) => {
                      const y = 48 - (altKm / 18) * 42;
                      return (
                        <g key={altKm}>
                          <line x1={16} y1={y} x2={252} y2={y} stroke="#1e293b" strokeDasharray="2 2" strokeWidth={0.8} />
                          <text x={0} y={y + 3} fill="#64748b" fontSize="7" fontFamily="JetBrains Mono, monospace">
                            {altKm}k
                          </text>
                        </g>
                      );
                    })}
                    {/* Idealized convective storm profile across 80-165km */}
                    <path
                      d="M 70 48 Q 92 24 114 14 Q 134 6 152 18 Q 176 28 198 48 Z"
                      fill="rgba(245, 158, 11, 0.18)"
                      stroke="rgba(245, 158, 11, 0.45)"
                      strokeWidth={0.9}
                    />
                    {/* Radar 0.95° Beam Cone following 4/3 Earth geometry */}
                    {(() => {
                      const ptsUpper: string[] = [];
                      const ptsLower: string[] = [];
                      for (let km = 0; km <= 250; km += 25) {
                        const x = 16 + (km / 250) * 236;
                        const altUpper = computeBeamAltitudeKm(km, Math.min(20, elevationDeg + 0.48));
                        const altLower = computeBeamAltitudeKm(km, Math.max(0, elevationDeg - 0.48));
                        const yU = Math.max(2, 48 - (Math.min(18, altUpper) / 18) * 42);
                        const yL = Math.max(2, 48 - (Math.min(18, altLower) / 18) * 42);
                        ptsUpper.push(`${x.toFixed(1)},${yU.toFixed(1)}`);
                        ptsLower.unshift(`${x.toFixed(1)},${yL.toFixed(1)}`);
                      }
                      const poly = [...ptsUpper, ...ptsLower].join(' ');
                      const centerLinePts = [0, 50, 100, 150, 200, 250]
                        .map((km) => {
                          const x = 16 + (km / 250) * 236;
                          const alt = computeBeamAltitudeKm(km, elevationDeg);
                          const y = Math.max(2, 48 - (Math.min(18, alt) / 18) * 42);
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                      return (
                        <>
                          <polygon points={poly} fill="rgba(56, 189, 248, 0.24)" />
                          <polyline points={centerLinePts} fill="none" stroke="#38bdf8" strokeWidth={1.6} />
                        </>
                      );
                    })()}
                    {/* Curved Earth Horizon baseline */}
                    <path d="M 16 48 Q 134 50 252 48" fill="none" stroke="#334155" strokeWidth={1.2} />
                  </svg>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
                    <span>50km: {computeBeamAltitudeKm(50, elevationDeg).toFixed(1)}km</span>
                    <span>150km: {computeBeamAltitudeKm(150, elevationDeg).toFixed(1)}km</span>
                    <span>Width @250km: {computeBeamSpreadKm(250).toFixed(1)}km</span>
                  </div>
                </div>
              </div>

              {/* Reflectivity & Radial Velocity Color Table Customizer */}
              <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                      {productType === 'Velocity' ? 'Radial Velocity Color Table' : 'Reflectivity Color Table'}
                    </span>
                    <span className="text-xs font-bold text-white">
                      {productType === 'Velocity'
                        ? VELOCITY_PALETTE_OPTIONS.find((p) => p.id === velocityPalette)?.label
                        : RADAR_PALETTE_OPTIONS.find((p) => p.id === radarPalette)?.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center bg-[#0b1324] border border-slate-800 rounded-lg p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setProductType('dBZ')}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          productType !== 'Velocity'
                            ? 'bg-slate-700 text-cyan-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        dBZ
                      </button>
                      <button
                        type="button"
                        onClick={() => setProductType('Velocity')}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          productType === 'Velocity'
                            ? 'bg-cyan-700 text-white font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Velocity
                      </button>
                    </div>

                    <div className="flex items-center bg-[#0b1324] border border-slate-800 rounded-lg p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setDiscreteColorBins(false)}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          !discreteColorBins ? 'bg-cyan-700 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Smooth
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscreteColorBins(true)}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          discreteColorBins ? 'bg-cyan-700 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Bins
                      </button>
                    </div>
                  </div>
                </div>

                {productType === 'Velocity' ? (
                  <>
                    {/* Velocity Palette Swatch Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1">
                      {VELOCITY_PALETTE_OPTIONS.map((vpal) => {
                        const active = velocityPalette === vpal.id;
                        return (
                          <button
                            key={vpal.id}
                            type="button"
                            onClick={() => setVelocityPalette(vpal.id)}
                            className={`p-1 rounded border text-left transition-colors ${
                              active
                                ? 'bg-slate-800/90 border-cyan-400 text-white'
                                : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                            }`}
                            title={vpal.description}
                          >
                            <div
                              className="h-1.5 w-full rounded-sm mb-1"
                              style={{ background: vpal.gradientCss }}
                            />
                            <span className="text-[9px] font-semibold block truncate">{vpal.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Nyquist Velocity Scale & Zero-Isodop Emphasis */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                      <div className="flex items-center justify-between gap-2 bg-[#0b1324]/70 border border-slate-800/80 rounded-lg px-2 py-1.5">
                        <span className="text-slate-400 whitespace-nowrap">Nyquist Scale</span>
                        <div className="flex items-center gap-1 tabular-nums">
                          {([20, 30, 45] as const).map((nyq) => (
                            <button
                              key={nyq}
                              type="button"
                              onClick={() => setNyquistMaxMs(nyq)}
                              className={`px-1.5 py-0.5 rounded border transition-colors ${
                                nyquistMaxMs === nyq
                                  ? 'bg-cyan-700 border-cyan-500 text-white font-semibold'
                                  : 'bg-[#060a14] border-slate-700 text-slate-300'
                              }`}
                            >
                              ±{nyq}
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="flex items-center justify-between gap-2 bg-[#0b1324]/70 border border-slate-800/80 rounded-lg px-2 py-1.5 cursor-pointer text-slate-300">
                        <span>Zero-Isodop Band</span>
                        <input
                          type="checkbox"
                          checked={zeroIsodopHighlight}
                          onChange={(e) => setZeroIsodopHighlight(e.target.checked)}
                          className="accent-cyan-400 cursor-pointer rounded"
                        />
                      </label>
                    </div>

                    {/* Live Velocity Color Scale Ramp */}
                    <div className="space-y-1 pt-0.5">
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>Inbound (&minus;) · Toward Radar</span>
                        <span>Outbound (+) · Away</span>
                      </div>
                      <div className="relative h-2.5 w-full rounded overflow-hidden border border-slate-800">
                        <div
                          className="h-full w-full"
                          style={{
                            background: buildVelocityLegendGradientCss(velocityPalette, colorTableOptions),
                          }}
                        />
                        <div
                          className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-white/80"
                          title="0 m/s Zero-Isodop"
                        />
                      </div>
                      <div className="flex justify-between text-[9px] text-slate-400 tabular-nums">
                        <span>-{nyquistMaxMs} m/s</span>
                        <span>-{Math.round(nyquistMaxMs / 2)}</span>
                        <span className="text-slate-200 font-semibold">0</span>
                        <span>+{Math.round(nyquistMaxMs / 2)}</span>
                        <span>+{nyquistMaxMs} m/s</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Palette Swatch Grid */}
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
                      {RADAR_PALETTE_OPTIONS.map((pal) => {
                        const active = radarPalette === pal.id;
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            onClick={() => handleSelectPalette(pal.id)}
                            className={`p-1 rounded border text-left transition-colors ${
                              active
                                ? 'bg-slate-800/90 border-cyan-400 text-white'
                                : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                            }`}
                            title={pal.description}
                          >
                            <div
                              className="h-1.5 w-full rounded-sm mb-1"
                              style={{ background: pal.gradientCss }}
                            />
                            <span className="text-[9px] font-semibold block truncate">{pal.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Clutter Floor Cutoff, Gain & Severe Core Emphasis */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                      <div className="flex items-center justify-between gap-2 bg-[#0b1324]/70 border border-slate-800/80 rounded-lg px-2 py-1.5">
                        <span className="text-slate-400 whitespace-nowrap">Cutoff</span>
                        <input
                          type="range"
                          min={0}
                          max={25}
                          step={1}
                          value={minDbzCutoff}
                          onChange={(e) => setMinDbzCutoff(Number(e.target.value))}
                          aria-label="Minimum dBZ Clutter Cutoff"
                          className="w-20 accent-cyan-400 cursor-pointer"
                        />
                        <span className="text-cyan-300 font-bold tabular-nums w-11 text-right">
                          {minDbzCutoff} dBZ
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 bg-[#0b1324]/70 border border-slate-800/80 rounded-lg px-2 py-1.5">
                        <span className="text-slate-400 whitespace-nowrap">Gain</span>
                        <input
                          type="range"
                          min={-8}
                          max={8}
                          step={1}
                          value={dbzGainOffset}
                          onChange={(e) => setDbzGainOffset(Number(e.target.value))}
                          aria-label="Reflectivity Calibration Gain Offset"
                          className="w-20 accent-amber-400 cursor-pointer"
                        />
                        <span className="text-amber-300 font-bold tabular-nums w-11 text-right">
                          {dbzGainOffset > 0 ? `+${dbzGainOffset}` : dbzGainOffset} dBZ
                        </span>
                      </div>
                    </div>

                    {/* Live Radar Color Scale Ramp */}
                    <div className="space-y-1 pt-0.5">
                      <div className="flex items-center justify-between text-[10px]">
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                            <input
                              type="checkbox"
                              checked={severeCoreHighlight}
                              onChange={(e) => setSevereCoreHighlight(e.target.checked)}
                              className="accent-rose-500 cursor-pointer rounded"
                            />
                            <span>Core Focus &ge;{severeCoreThresholdDbz} dBZ</span>
                          </label>
                          {severeCoreHighlight && (
                            <button
                              type="button"
                              onClick={() =>
                                setSevereCoreThresholdDbz((cur) =>
                                  cur === 45 ? 50 : cur === 50 ? 55 : cur === 55 ? 60 : 45
                                )
                              }
                              className="px-1.5 py-0.5 rounded bg-[#0b1324] border border-slate-700 text-rose-300 hover:border-rose-400 tabular-nums"
                              title="Cycle Severe Core Highlight Threshold"
                            >
                              {severeCoreThresholdDbz}
                            </button>
                          )}
                        </div>
                        {(minDbzCutoff !== 4 || dbzGainOffset !== 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              setMinDbzCutoff(4);
                              setDbzGainOffset(0);
                            }}
                            className="text-cyan-400 hover:text-cyan-200 underline"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                      <div className="relative h-2.5 w-full rounded overflow-hidden border border-slate-800">
                        <div
                          className="h-full w-full"
                          style={{
                            background: buildPaletteLegendGradientCss(radarPalette, colorTableOptions),
                          }}
                        />
                        {minDbzCutoff > 0 && (
                          <div
                            className="absolute top-0 bottom-0 w-0.5 bg-white/90"
                            style={{ left: `${Math.min(100, (minDbzCutoff / 75) * 100)}%` }}
                            title={`Noise Floor Cutoff: ${minDbzCutoff} dBZ`}
                          />
                        )}
                      </div>
                      <div className="flex justify-between text-[9px] text-slate-400 tabular-nums">
                        <span>0 dBZ</span>
                        <span>15</span>
                        <span>30</span>
                        <span>45</span>
                        <span>60</span>
                        <span>75+ dBZ</span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Real-Time Radar Calibration Status Monitor Overlay */}
            {isCalibrationOpen && (
              <div className="w-full mt-3 p-4 bg-[#080f20]/96 border border-amber-500/50 rounded-2xl shadow-2xl backdrop-blur-xl text-slate-100 space-y-3 font-mono">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <div className="flex items-center gap-2 text-amber-400 font-bold uppercase tracking-wider text-xs">
                    <Gauge className="w-4 h-4 text-amber-400" />
                    <span>Real-Time Radar Calibration &amp; Receiver Sensitivity Monitor</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                      CALIBRATED · NOMINAL
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsCalibrationOpen(false)}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                      title="Close Calibration Monitor"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center tabular-nums">
                  <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
                    <div className="text-[9px] text-slate-400 uppercase">Transmitter Power</div>
                    <div className="text-lg font-bold text-white mt-0.5">750 kW</div>
                    <div className="text-[9px] text-emerald-400 mt-0.5">Ratio 1.02 (Nominal)</div>
                  </div>
                  <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
                    <div className="text-[9px] text-slate-400 uppercase">Receiver Noise Floor</div>
                    <div className="text-lg font-bold text-cyan-300 mt-0.5">-5.4 dBZ</div>
                    <div className="text-[9px] text-slate-500 mt-0.5">NF: 2.1 dB @ 50km</div>
                  </div>
                  <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
                    <div className="text-[9px] text-slate-400 uppercase">VSWR Impedance</div>
                    <div className="text-lg font-bold text-emerald-400 mt-0.5">1.04</div>
                    <div className="text-[9px] text-slate-500 mt-0.5">Refl Coeff &lt;0.02</div>
                  </div>
                  <div className="bg-[#050914] border border-slate-800 rounded-xl p-2.5">
                    <div className="text-[9px] text-slate-400 uppercase">Beam Attenuation</div>
                    <div className="text-lg font-bold text-amber-300 mt-0.5">1.25 dB</div>
                    <div className="text-[9px] text-slate-500 mt-0.5">Ka: 0.018 dB/km (Tilt {elevationDeg}°)</div>
                  </div>
                </div>

                <div className="bg-[#050914] border border-slate-800 rounded-xl p-3 space-y-2 text-[11px]">
                  <div className="flex justify-between text-slate-400">
                    <span>System Frequency: <strong className="text-white">2.880 GHz (S-Band Doppler)</strong></span>
                    <span>STC Curve: <strong className="text-emerald-400">Active &amp; Linearized</strong></span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Phase Noise: <strong className="text-cyan-300">-96.4 dBc/Hz</strong></span>
                    <span>Last Calibration: <strong className="text-white">2026-12-01 04:00 UTC</strong></span>
                  </div>
                </div>
              </div>
            )}

            {/* Doppler Velocity Spectrum Width Turbulence Graph Panel */}
            {isSpectrumWidthOpen && (
              <div className="w-full mt-3 p-4 bg-[#080f20]/96 border border-purple-500/50 rounded-2xl shadow-2xl backdrop-blur-xl text-slate-100 space-y-3 font-mono">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <div className="flex items-center gap-2 text-purple-400 font-bold uppercase tracking-wider text-xs">
                    <Activity className="w-4 h-4 text-purple-400" />
                    <span>Doppler Velocity Spectrum Width (&sigma;&#x209a;) Turbulence &amp; Shear Monitor</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-300 text-[10px] font-bold">
                      Peak &sigma;&#x209a;: {peakSpectrumWidth.toFixed(1)} m/s
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSpectrumWidthOpen(false)}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                      title="Close Spectrum Width Panel"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-[10px]">
                  <div className="bg-[#050914] border border-slate-800 rounded-xl p-2">
                    <div className="text-slate-400 uppercase text-[9px]">Turbulence Threshold</div>
                    <div className="font-bold text-amber-300 text-sm mt-0.5">&ge; 3.0 m/s</div>
                  </div>
                  <div className="bg-[#050914] border border-slate-800 rounded-xl p-2">
                    <div className="text-slate-400 uppercase text-[9px]">Severe Shear Cutoff</div>
                    <div className="font-bold text-rose-400 text-sm mt-0.5">&ge; 5.0 m/s</div>
                  </div>
                  <div className="bg-[#050914] border border-slate-800 rounded-xl p-2">
                    <div className="text-slate-400 uppercase text-[9px]">Elevation Scan Tilt</div>
                    <div className="font-bold text-cyan-300 text-sm mt-0.5">{elevationDeg}&deg; VCP</div>
                  </div>
                </div>

                <div className="bg-[#050914] border border-slate-800 rounded-xl p-3">
                  <div className="flex justify-between text-[10px] text-slate-400 mb-2">
                    <span>Spectrum Width Variance (&sigma;&#x209a; m/s) across Azimuth Sectors (0&deg; &ndash; 360&deg;)</span>
                    <span className="text-purple-300">Recharts Azimuthal Profile</span>
                  </div>
                  <div className="w-full h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={spectrumWidthSeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="azLabel" stroke="#94a3b8" fontSize={9} tickLine={false} />
                        <YAxis stroke="#94a3b8" fontSize={9} domain={[0, 9]} tickLine={false} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#0b1324', borderColor: '#334155', borderRadius: '8px', fontSize: '10px' }}
                          formatter={(val: any) => [`${val} m/s`, 'Spectrum Width']}
                        />
                        <ReferenceLine y={3.0} stroke="#f59e0b" strokeDasharray="3 3" label={{ value: 'Moderate (3.0)', fill: '#f59e0b', fontSize: 8 }} />
                        <ReferenceLine y={5.0} stroke="#ef4444" strokeDasharray="3_3" label={{ value: 'Severe (5.0)', fill: '#ef4444', fontSize: 8 }} />
                        <Area type="monotone" dataKey="spectrumWidthMs" fill="rgba(168, 85, 247, 0.25)" stroke="#c084fc" strokeWidth={2} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {/* ── RANGE-HEIGHT INDICATOR (RHI) BEAM CROSS-SECTION PROFILE INSPECTOR ── */}
            <div className="w-full mt-3">
              <RadarRhiInspector
                station={station}
                observation={observation}
                unit={unit}
                baseFrame={baseFrame}
                nextFrame={nextFrame}
                blendAlpha={blendAlpha}
                elevationDeg={elevationDeg}
                onSelectElevationDeg={(nextTilt) => {
                  setAutoVcpCycle(false);
                  setElevationDeg(nextTilt);
                }}
                rhiAzimuthDeg={rhiAzimuthDeg}
                onChangeRhiAzimuthDeg={setRhiAzimuthDeg}
                showRhiRadialOnPpi={showRhiRadialOnPpi}
                onToggleShowRhiRadialOnPpi={() => setShowRhiRadialOnPpi((v) => !v)}
                productType={productType}
                radarPalette={radarPalette}
                prevPalette={prevPaletteRef.current}
                paletteMorphT={paletteMorphT}
                colorTableOptions={colorTableOptions}
              />
            </div>

            {/* Severe Storm Hook-Echo Polygons Strip (visible when Hook-Echo polygons active) */}
            {showHookEchoPolygons && hookEchoPolygons.length > 0 && (
              <div className="w-full mt-3 pt-2.5 border-t border-slate-800/80 space-y-2 font-mono">
                <div className="flex items-center justify-between text-[11px] px-1">
                  <span className="text-rose-300 font-semibold uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                    <span>Severe Supercell Hook-Echo Polygons ({hookEchoPolygons.length})</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Click polygon to slice RHI &amp; lock scope reticle
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {hookEchoPolygons.map((poly) => {
                    const isTornadic = poly.severity === 'TORNADIC_HOOK';
                    const latDelta = -poly.centerYKm / 110.574;
                    const lonScale = Math.max(0.2, Math.cos((station.lat * Math.PI) / 180)) * 111.32;
                    const polyLat = Number((station.lat + latDelta).toFixed(4));
                    const polyLon = Number((station.lon + poly.centerXKm / lonScale).toFixed(4));

                    return (
                      <button
                        key={poly.id}
                        type="button"
                        onClick={() => {
                          setRhiAzimuthDeg(poly.azimuthDeg);
                          setSelectedStrikeReticle({
                            lat: polyLat,
                            lon: polyLon,
                            xKm: poly.centerXKm,
                            yKm: poly.centerYKm,
                            id: poly.id,
                          });
                        }}
                        className={`text-left p-2 rounded-lg border transition-colors tabular-nums ${
                          isTornadic
                            ? 'bg-rose-950/35 border-rose-500/55 hover:border-rose-400'
                            : 'bg-amber-950/25 border-amber-500/45 hover:border-amber-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className={`font-bold ${isTornadic ? 'text-rose-300' : 'text-amber-300'}`}>
                            {poly.label}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#060a14] border border-slate-700 text-slate-200">
                            {poly.maxDbz} dBZ
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                          <span>
                            {poly.rangeKm} km @ {String(poly.azimuthDeg).padStart(3, '0')}° · Meso: {poly.mesoStatus}
                          </span>
                          <span className="text-cyan-300">RHI Slice</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Detected Radial Velocity Shear Signatures Strip (visible when overlay active) */}
            {showVelocityShear && velocityShearAnalysis && velocityShearAnalysis.signatures.length > 0 && (
              <div className="w-full mt-3 pt-2.5 border-t border-slate-800/80 space-y-2 font-mono">
                <div className="flex items-center justify-between text-[11px] px-1">
                  <span className="text-rose-300 font-semibold uppercase tracking-wider flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-rose-400" />
                    <span>Detected Radial Shear &amp; Rotation Signatures ({velocityShearAnalysis.signatures.length})</span>
                  </span>
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    Max Shear: <strong className="text-amber-300">{velocityShearAnalysis.peakShearE3}×10⁻³ s⁻¹</strong>
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {velocityShearAnalysis.signatures.map((sig) => {
                    const isTvs = sig.featureType === 'TVS_ROTATION';
                    const isMb = sig.featureType === 'MICROBURST';
                    const latDelta = -sig.yKm / 110.574;
                    const lonScale = Math.max(0.2, Math.cos((station.lat * Math.PI) / 180)) * 111.32;
                    const sigLat = Number((station.lat + latDelta).toFixed(4));
                    const sigLon = Number((station.lon + sig.xKm / lonScale).toFixed(4));

                    return (
                      <button
                        key={sig.id}
                        type="button"
                        onClick={() =>
                          setSelectedStrikeReticle({
                            lat: sigLat,
                            lon: sigLon,
                            xKm: sig.xKm,
                            yKm: sig.yKm,
                            id: sig.id,
                          })
                        }
                        className={`text-left p-2 rounded-lg border transition-colors tabular-nums ${
                          isTvs
                            ? 'bg-rose-950/35 border-rose-500/50 hover:border-rose-400'
                            : isMb
                            ? 'bg-amber-950/30 border-amber-500/45 hover:border-amber-400'
                            : 'bg-[#060a14] border-slate-700 hover:border-cyan-500/60'
                        }`}
                        title="Click to target this shear signature on the radar scope"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`font-bold ${
                              isTvs ? 'text-fuchsia-300' : isMb ? 'text-amber-300' : 'text-yellow-300'
                            }`}
                          >
                            {sig.label}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#060a14] border border-slate-700 text-slate-200">
                            {sig.code} · ΔV {sig.deltaVKt} kt
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                          <span>
                            {sig.rangeKm} km @ {sig.azimuthDeg}° · {sig.shearMagnitudeE3}×10⁻³s⁻¹
                          </span>
                          <span className="text-emerald-400">{sig.confidencePct}% conf</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Automated Reflectivity Threshold Alert Trigger (>= 55 dBZ) */}
            <div className="w-full mt-3 pt-2.5 border-t border-slate-800/80 space-y-2.5 font-mono">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <span className="text-rose-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-xs">
                    <AlertTriangle className="w-4 h-4 animate-pulse text-rose-400" />
                    <span>Automated Reflectivity Alert Trigger (&ge;{reflectivityThresholdDbz} dBZ)</span>
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 font-bold">
                    {reflectivityAlertsEnabled ? 'ARMED & ACTIVE' : 'MUTED'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReflectivityAlertsEnabled((v) => !v)}
                    className={`px-2.5 py-1 rounded text-[10px] font-bold border transition-colors ${
                      reflectivityAlertsEnabled
                        ? 'bg-rose-600/30 border-rose-500 text-rose-200'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    {reflectivityAlertsEnabled ? 'Alerts Enabled' : 'Alerts Muted'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudioChimeEnabled((v) => !v)}
                    className={`px-2 py-1 rounded text-[10px] border transition-colors ${
                      audioChimeEnabled ? 'bg-cyan-950 border-cyan-500 text-cyan-200' : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                    title="Toggle audio alert tone on 55+ dBZ breach"
                  >
                    Audio {audioChimeEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Reflectivity Alert Log Table / Cards */}
              <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Recent 55+ dBZ Reflectivity Breach Events ({reflectivityAlertsLog.length})</span>
                  <span>Audio Chime: {audioChimeEnabled ? 'Armed' : 'Muted'}</span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {reflectivityAlertsLog.map((alert) => (
                    <div
                      key={alert.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-[#0b1324] border border-slate-800 text-[11px] tabular-nums"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold">
                          {alert.maxDbz} dBZ
                        </span>
                        <div>
                          <div className="font-semibold text-white truncate">{alert.cellId}</div>
                          <div className="text-[10px] text-slate-400">
                            {alert.rangeKm} km @ {alert.azimuthDeg}° · {alert.time}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                            alert.severity === 'CRITICAL'
                              ? 'bg-rose-500/25 text-rose-300 border border-rose-500/50'
                              : 'bg-amber-500/25 text-amber-300 border border-amber-500/50'
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setRhiAzimuthDeg(alert.azimuthDeg);
                            setSelectedStrikeReticle({
                              lat: station.lat - (alert.rangeKm * Math.sin((alert.azimuthDeg * Math.PI) / 180)) / 111,
                              lon: station.lon + (alert.rangeKm * Math.cos((alert.azimuthDeg * Math.PI) / 180)) / (111 * Math.cos(station.lat * Math.PI / 180)),
                              xKm: alert.rangeKm * Math.cos(((alert.azimuthDeg - 90) * Math.PI) / 180),
                              yKm: alert.rangeKm * Math.sin(((alert.azimuthDeg - 90) * Math.PI) / 180),
                              id: alert.id,
                            });
                          }}
                          className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-semibold transition-colors"
                        >
                          Inspect RHI
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: SATELLITE CONTROLS & LIGHTNING METRICS (5 Cols) */}
        <div className="xl:col-span-5 flex flex-col gap-3">
          {/* ── REAL-TIME GOES & METEOSAT SATELLITE LAYER OPTIONS DOCK ── */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3.5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Satellite className="w-4 h-4 text-cyan-400" />
                <h2 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  Real-Time Satellite Imagery Options
                </h2>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer text-xs font-mono">
                <input
                  type="checkbox"
                  checked={isSatelliteEnabled}
                  onChange={(e) => setIsSatelliteEnabled(e.target.checked)}
                  className="accent-cyan-500 cursor-pointer rounded"
                />
                <span className={isSatelliteEnabled ? 'text-cyan-300 font-semibold' : 'text-slate-500'}>
                  {isSatelliteEnabled ? 'ENABLED' : 'MUTED'}
                </span>
              </label>
            </div>

            {/* Platform Selector: GOES vs HIMAWARI vs METEOSAT */}
            <div className="space-y-1.5 font-mono text-xs">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                Geostationary Platform Selection
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSatellitePlatform('GOES')}
                  className={`p-2 rounded-lg border flex flex-col gap-1 transition-all text-left ${
                    satellitePlatform === 'GOES'
                      ? 'bg-cyan-950/60 border-cyan-500 text-white shadow-sm ring-1 ring-cyan-500/50'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs">GOES-16/18 ABI</span>
                    <span className="text-[9px] px-1 py-0.2 rounded bg-cyan-900/60 text-cyan-300">5m CADENCE</span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    NOAA Americas (75.2°W / 137.2°W)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSatellitePlatform('HIMAWARI')}
                  className={`p-2 rounded-lg border flex flex-col gap-1 transition-all text-left ${
                    satellitePlatform === 'HIMAWARI'
                      ? 'bg-fuchsia-950/60 border-fuchsia-500 text-white shadow-sm ring-1 ring-fuchsia-500/50'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs">Himawari-9 AHI</span>
                    <span className="text-[9px] px-1 py-0.2 rounded bg-fuchsia-900/60 text-fuchsia-300">10m CADENCE</span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    JMA Western Pacific &amp; Asia (140.7°E)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSatellitePlatform('METEOSAT')}
                  className={`p-2 rounded-lg border flex flex-col gap-1 transition-all text-left ${
                    satellitePlatform === 'METEOSAT'
                      ? 'bg-indigo-950/60 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500/50'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs">Meteosat MTG-FCI</span>
                    <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-900/60 text-indigo-300">10m CADENCE</span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    EUMETSAT Europe/Africa (0.0° Prime)
                  </span>
                </button>
              </div>
            </div>

            {/* Spectral Channels / Bands */}
            <div className="space-y-1.5 font-mono text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">
                  Spectral Channel / Band
                </span>
                <span className="text-[10px] text-cyan-300">
                  {satelliteSnapshot.bandLabel}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                {[
                  {
                    band: 'IR_108' as SatelliteBand,
                    label:
                      satellitePlatform === 'GOES'
                        ? 'Clean IR (10.3µm)'
                        : satellitePlatform === 'HIMAWARI'
                        ? 'Clean IR (10.4µm)'
                        : 'IR 10.8 Cloud Top',
                    icon: Thermometer,
                  },
                  {
                    band: 'WV_062' as SatelliteBand,
                    label:
                      satellitePlatform === 'GOES'
                        ? 'Upper WV (6.2µm)'
                        : satellitePlatform === 'HIMAWARI'
                        ? 'Upper WV (6.2µm)'
                        : 'Mid-WV 6.2µm',
                    icon: Waves,
                  },
                  {
                    band: 'VIS_064' as SatelliteBand,
                    label:
                      satellitePlatform === 'GOES'
                        ? 'Visible (0.64µm)'
                        : satellitePlatform === 'HIMAWARI'
                        ? 'Visible (0.64µm)'
                        : 'HRV (0.6µm Visible)',
                    icon: Eye,
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = satelliteBand === item.band;
                  return (
                    <button
                      key={item.band}
                      type="button"
                      onClick={() => setSatelliteBand(item.band)}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] flex items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? satellitePlatform === 'GOES'
                            ? 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                            : satellitePlatform === 'HIMAWARI'
                            ? 'bg-fuchsia-600 border-fuchsia-400 text-white font-semibold'
                            : 'bg-indigo-600 border-indigo-400 text-white font-semibold'
                          : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Satellite Opacity & Blend Mode Slider */}
            <div className="pt-2 border-t border-slate-800 space-y-2 font-mono text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">Satellite Opacity</span>
                <input
                  type="range"
                  min={15}
                  max={95}
                  value={Math.round(satelliteOpacity * 100)}
                  onChange={(e) => setSatelliteOpacity(Number(e.target.value) / 100)}
                  className="w-32 accent-cyan-400 cursor-pointer"
                  aria-label="Satellite Opacity"
                />
                <span className="text-[10px] text-cyan-300 font-bold tabular-nums w-8 text-right">
                  {Math.round(satelliteOpacity * 100)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">Radar Blend Layer</span>
                <div className="flex items-center bg-[#060a14] border border-slate-800 rounded p-0.5">
                  <button
                    type="button"
                    onClick={() => setSatelliteBlendMode('underlay')}
                    className={`px-2 py-0.5 rounded text-[10px] ${
                      satelliteBlendMode === 'underlay' ? 'bg-slate-700 text-white font-semibold' : 'text-slate-400'
                    }`}
                  >
                    Underlay (Below Echoes)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSatelliteBlendMode('overlay')}
                    className={`px-2 py-0.5 rounded text-[10px] ${
                      satelliteBlendMode === 'overlay' ? 'bg-slate-700 text-white font-semibold' : 'text-slate-400'
                    }`}
                  >
                    Overlay (Translucent)
                  </button>
                </div>
              </div>
            </div>

            {/* Real-Time Cloud Top Telemetry Readouts */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs pt-1">
              <div className="bg-[#060a14] border border-slate-800 p-2 rounded-lg">
                <span className="text-[9px] text-slate-400 uppercase block">Coldest Top</span>
                <span className="text-sm font-bold text-fuchsia-300">{satelliteSnapshot.coldestTopC}°C</span>
              </div>
              <div className="bg-[#060a14] border border-slate-800 p-2 rounded-lg">
                <span className="text-[9px] text-slate-400 uppercase block">Overshoot Area</span>
                <span className="text-sm font-bold text-rose-300">{satelliteSnapshot.overshootingAreaKm2} km²</span>
              </div>
              <div className="bg-[#060a14] border border-slate-800 p-2 rounded-lg">
                <span className="text-[9px] text-slate-400 uppercase block">Anvil Shield</span>
                <span className="text-sm font-bold text-cyan-300">{satelliteSnapshot.anvilShieldAreaKm2} km²</span>
              </div>
              <div className="bg-[#060a14] border border-slate-800 p-2 rounded-lg">
                <span className="text-[9px] text-slate-400 uppercase block">Sub-Sat Longitude</span>
                <span className="text-sm font-bold text-emerald-300">{satelliteSnapshot.subSatelliteLon}</span>
              </div>
            </div>
          </div>

          {/* ── AIRPORT LIGHTNING SAFETY STATUS BANNER ── */}
          <div
            className={`border rounded-xl p-3 font-mono transition-all ${
              lightningReport.airportStatus.level === 'GROUND_STOP_8KM'
                ? 'bg-rose-950/60 border-rose-500 animate-critical-lightning-glow'
                : lightningReport.airportStatus.level === 'RAMP_STOP_15KM'
                ? 'bg-amber-950/60 border-amber-500 animate-severe-lightning-glow'
                : lightningReport.airportStatus.level === 'ADVISORY_30KM'
                ? 'bg-yellow-950/50 border-yellow-600'
                : 'bg-emerald-950/40 border-emerald-600/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 shrink-0 text-amber-300" />
                <div>
                  <span className="text-xs font-bold text-white uppercase tracking-wider block">
                    {lightningReport.airportStatus.label}
                  </span>
                  <span className="text-[11px] text-slate-300 tabular-nums">
                    Nearest CG Strike:{' '}
                    <strong className="text-white">
                      {lightningReport.airportStatus.closestCgKm !== null
                        ? `${lightningReport.airportStatus.closestCgKm} km`
                        : 'None in Domain'}
                    </strong>
                  </span>
                </div>
              </div>

              {lightningReport.airportStatus.allClearWaitSec > 0 && (
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 uppercase block">All-Clear Countdown</span>
                  <span className="text-xs font-bold text-amber-300 tabular-nums">
                    {Math.floor(lightningReport.airportStatus.allClearWaitSec / 60)}m{' '}
                    {lightningReport.airportStatus.allClearWaitSec % 60}s
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* ── RADAR SCOPE CONFIGURATION & NOTIFICATION CONTROLS ── */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3.5 space-y-3 shadow-xl font-mono text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
                <h3 className="font-bold text-white uppercase tracking-wider">
                  Radar Sweep &amp; Alert Controls
                </h3>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800">
                PRO CONFIG
              </span>
            </div>

            {/* Rotation Speed Slider / Presets */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-400 uppercase">PPI Sweep Rotation Speed</span>
                <span className="text-cyan-300 font-bold tabular-nums">{radarRotationSpeed.toFixed(2)}x</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[0.5, 1.0, 2.0, 3.5].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setRadarRotationSpeed(spd)}
                    className={`py-2 sm:py-1 rounded border text-[10px] transition-colors ${
                      radarRotationSpeed === spd
                        ? 'bg-cyan-700 border-cyan-400 text-white font-semibold'
                        : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {/* Persistence Fade Trail Slider / Presets */}
            <div className="space-y-1.5 pt-1 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-400 uppercase">Phosphor Persistence Fade Trail</span>
                <span className="text-amber-300 font-bold tabular-nums">{persistenceFadeTrail.toFixed(1)}x</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[0.5, 1.0, 1.5, 2.2].map((trail) => (
                  <button
                    key={trail}
                    type="button"
                    onClick={() => setPersistenceFadeTrail(trail)}
                    className={`py-2 sm:py-1 rounded border text-[10px] transition-colors ${
                      persistenceFadeTrail === trail
                        ? 'bg-amber-700 border-amber-400 text-white font-semibold'
                        : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {trail}x
                  </button>
                ))}
              </div>
            </div>

            {/* Toggles: CG Polarity Overlay, Lightning Density Overlay & Notifications */}
            <div className="pt-2 border-t border-slate-800 space-y-1">
              <label className="flex items-center justify-between cursor-pointer min-h-[36px]">
                <span className="text-[11px] text-slate-300">CG Lightning Polarity Map (+CG / -CG)</span>
                <input
                  type="checkbox"
                  checked={showCgLightningOverlay}
                  onChange={(e) => setShowCgLightningOverlay(e.target.checked)}
                  className="w-4 h-4 accent-amber-500 cursor-pointer rounded"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer min-h-[36px]">
                <span className="text-[11px] text-slate-300">Peak Current (kA) Strike Callouts</span>
                <input
                  type="checkbox"
                  checked={showCgPeakCurrentLabels}
                  onChange={(e) => setShowCgPeakCurrentLabels(e.target.checked)}
                  className="w-4 h-4 accent-amber-500 cursor-pointer rounded"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer min-h-[36px]">
                <span className="text-[11px] text-slate-300">Lightning Stroke Density Overlay</span>
                <input
                  type="checkbox"
                  checked={showLightningDensityOverlay}
                  onChange={(e) => setShowLightningDensityOverlay(e.target.checked)}
                  className="w-4 h-4 accent-cyan-500 cursor-pointer rounded"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer min-h-[36px]">
                <span className="text-[11px] text-slate-300">Severe Alert Audio Chime</span>
                <input
                  type="checkbox"
                  checked={audioChimeEnabled}
                  onChange={(e) => setAudioChimeEnabled(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer rounded"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer min-h-[36px]">
                <span className="text-[11px] text-slate-300">Browser Push Notification</span>
                <input
                  type="checkbox"
                  checked={browserNotifEnabled}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setBrowserNotifEnabled(val);
                    if (val && typeof window !== 'undefined' && 'Notification' in window) {
                      Notification.requestPermission();
                    }
                  }}
                  className="w-4 h-4 accent-cyan-500 cursor-pointer rounded"
                />
              </label>
            </div>
          </div>

          {/* ── REAL-TIME STRIKE NOTIFICATION LOG ── */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3.5 space-y-2.5 shadow-xl font-mono text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400" />
                <h3 className="font-bold text-white uppercase tracking-wider">
                  Live Strike Notification Log
                </h3>
              </div>
              <span className="text-[10px] text-slate-400 tabular-nums">
                {lightningReport.strikes.length} Active
              </span>
            </div>

            <div className="max-h-[190px] overflow-y-auto space-y-1.5 pr-1">
              {lightningReport.strikes.map((st) => (
                <div
                  key={st.id}
                  className="bg-[#060a14] border border-slate-800 p-2 rounded-lg flex items-center justify-between gap-2 tabular-nums"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        st.polarity === '+' ? 'bg-amber-400' : 'bg-cyan-400'
                      }`}
                    />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-white">{st.id}</span>
                        <span className="text-[10px] text-slate-400">({st.timestampUtc})</span>
                      </div>
                      <span className="text-[10px] text-slate-400">
                        Range: {st.rangeKm}km · Az: {st.azimuthDeg}°
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`font-bold ${
                        Math.abs(st.peakCurrentKa) >= 60 ? 'text-rose-400' : 'text-amber-300'
                      }`}
                    >
                      {st.peakCurrentKa > 0 ? `+${st.peakCurrentKa}` : st.peakCurrentKa} kA
                    </span>
                    <span className="text-[9px] text-slate-400 block">{st.type}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── RECHARTS TIME-SERIES LINE GRAPH: CG STRIKE DENSITY VS CONFIGURED THRESHOLD ── */}
      <section className="bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-3 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                Cloud-to-Ground (CG) Lightning Strike Density Telemetry
              </h2>
            </div>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              Fluctuations across Terminal Sensor Domain alongside Configured Severe Safety Thresholds
            </p>
          </div>

          {/* Configurable Threshold Slider & Input Control */}
          <div className="flex items-center gap-3 bg-[#060a14] border border-slate-800 rounded-lg p-2 font-mono text-xs">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider">
              Safety Threshold:
            </span>
            <input
              type="range"
              min={1.0}
              max={8.0}
              step={0.5}
              value={severeDensityThreshold}
              onChange={(e) => setSevereDensityThreshold(Number(e.target.value))}
              className="w-24 accent-rose-500 cursor-pointer"
              aria-label="Severe CG Density Safety Threshold"
            />
            <span className="text-xs font-bold text-rose-300 tabular-nums min-w-[50px] text-right">
              {severeDensityThreshold.toFixed(1)} CG
            </span>
          </div>
        </div>

        {/* Current Density Readout Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono bg-[#060a14] p-2.5 rounded-lg border border-slate-800">
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <div>
              <span className="text-[10px] text-slate-400 uppercase block">Current Terminal Density</span>
              <span className="text-sm font-bold text-amber-300 tabular-nums">
                {latestDensity.toFixed(2)} CG/100km²/h
              </span>
            </div>
            <div className="hidden sm:block h-6 w-px bg-slate-800" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase block">Severe Threshold</span>
              <span className="text-sm font-bold text-rose-300 tabular-nums">
                {severeDensityThreshold.toFixed(1)} CG/100km²/h
              </span>
            </div>
            <div className="hidden sm:block h-6 w-px bg-slate-800" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase block">Status Assessment</span>
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded inline-block ${
                  isCurrentlyInSevereBreach
                    ? 'bg-rose-950/90 text-rose-200 border border-rose-500'
                    : 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/50'
                }`}
              >
                {isCurrentlyInSevereBreach ? '▲ SEVERE THRESHOLD BREACH' : '● NOMINAL SAFETY LEVEL'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-[11px] text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-amber-400 inline-block" />
              <span>CG Density (CG/100km²/h)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-0 border-t-2 border-dashed border-rose-400 inline-block" />
              <span>Severe Threshold ({severeDensityThreshold.toFixed(1)})</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-0 border-t-2 border-dotted border-red-500 inline-block" />
              <span>Critical (5.0)</span>
            </span>
          </div>
        </div>

        {/* Recharts High-Precision Time-Series Line Graph */}
        <div className="w-full h-[240px] bg-[#060a14] border border-slate-800/90 rounded-lg p-2.5">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={densitySeriesData} margin={{ top: 12, right: 18, left: 4, bottom: 4 }}>
              <defs>
                <linearGradient id="cgDensityFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="timeLabel"
                stroke="#64748b"
                tick={{ fill: '#cbd5e1', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
              />
              <YAxis
                stroke="#fbbf24"
                tick={{ fill: '#fde68a', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
                domain={[0, (dataMax: number) => Math.max(7, Math.ceil(dataMax + 1))]}
                width={44}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const item = payload[0].payload as DensityTimePoint;
                  return (
                    <div className="bg-[#060a14]/95 border border-slate-700 rounded-lg p-2.5 shadow-2xl text-xs font-mono tabular-nums space-y-1 min-w-[200px]">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                        <span className="font-bold text-white">{item.timeLabel} UTC</span>
                        <span className={item.isBreach ? 'text-rose-400 font-bold' : 'text-emerald-400 font-semibold'}>
                          {item.isBreach ? '▲ SEVERE' : '● NOMINAL'}
                        </span>
                      </div>
                      <div className="flex justify-between text-amber-300">
                        <span>CG Strike Density:</span>
                        <span className="font-bold">{item.cgDensity} CG/100km²/h</span>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>Flashes in window:</span>
                        <span>{item.totalCg} ({item.negCg} -CG / {item.posCg} +CG)</span>
                      </div>
                      <div className="flex justify-between text-cyan-300">
                        <span>Max Current:</span>
                        <span>{item.peakCurrentKa} kA</span>
                      </div>
                    </div>
                  );
                }}
              />
              {/* Dynamic Configured Severe Safety Threshold Reference Line */}
              <ReferenceLine
                y={severeDensityThreshold}
                stroke="#f43f5e"
                strokeDasharray="5 4"
                strokeWidth={1.8}
                label={{
                  value: `CONFIGURED SEVERE (${severeDensityThreshold.toFixed(1)})`,
                  position: 'insideTopRight',
                  fill: '#fda4af',
                  fontSize: 10,
                  fontFamily: 'JetBrains Mono',
                }}
              />
              {/* Static Critical 5.0 Line */}
              <ReferenceLine
                y={5.0}
                stroke="#ef4444"
                strokeDasharray="2 3"
                strokeWidth={1.4}
                label={{
                  value: 'CRITICAL (5.0)',
                  position: 'insideTopLeft',
                  fill: '#fca5a5',
                  fontSize: 10,
                  fontFamily: 'JetBrains Mono',
                }}
              />
              {/* Area & Line */}
              <Area
                type="monotone"
                dataKey="cgDensity"
                stroke="#f59e0b"
                strokeWidth={2.4}
                fill="url(#cgDensityFill)"
                activeDot={{ r: 5, fill: '#f59e0b', stroke: '#ffffff', strokeWidth: 1.8 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* ── SEARCHABLE HISTORICAL CLOUD-TO-GROUND SEVERE ALERTS ARCHIVE TABLE ── */}
      <section className="bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-3.5 shadow-xl">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                Archived Severe Cloud-to-Ground Lightning Alerts
              </h2>
            </div>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              Historical archive of triggered CG strikes exceeding peak current magnitudes or severe safety thresholds
            </p>
          </div>

          {/* Action Toolbar: Search + Filter Chips + Export CSV */}
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs w-full xl:w-auto">
            {/* Search Input Box */}
            <div className="relative w-full sm:w-auto sm:min-w-[210px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={alertSearchQuery}
                onChange={(e) => setAlertSearchQuery(e.target.value)}
                placeholder="Search alert, coords, kA..."
                className="w-full min-h-[38px] sm:min-h-[32px] bg-[#060a14] border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Filter Buttons */}
            <div className="flex flex-wrap items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5 max-w-full">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'CRITICAL', label: 'Critical' },
                { id: 'SEVERE', label: 'Severe' },
                { id: 'POS_CG', label: '+CG High Ka' },
                { id: 'TERMINAL', label: 'Ramp <15km' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAlertSeverityFilter(opt.id as any)}
                  className={`px-2 py-1.5 sm:py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    alertSeverityFilter === opt.id
                      ? 'bg-rose-950/80 border border-rose-500/60 text-rose-200 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Sort Selector */}
            <div className="flex items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setAlertSortBy('time')}
                className={`px-2 py-1.5 sm:py-1 rounded text-[11px] ${alertSortBy === 'time' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
              >
                Time
              </button>
              <button
                type="button"
                onClick={() => setAlertSortBy('current')}
                className={`px-2 py-1.5 sm:py-1 rounded text-[11px] ${alertSortBy === 'current' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
              >
                Max kA
              </button>
              <button
                type="button"
                onClick={() => setAlertSortBy('range')}
                className={`px-2 py-1.5 sm:py-1 rounded text-[11px] ${alertSortBy === 'range' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
              >
                Range
              </button>
            </div>

            {/* Export CSV Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleExportAlertsCsv('filtered')}
                className="flex items-center gap-1.5 bg-[#060a14] border border-amber-600/70 hover:bg-amber-950/40 text-amber-300 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-colors shadow-xs whitespace-nowrap shrink-0"
                title="Download CSV of current filtered search results"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Download Filtered CSV ({filteredAlerts.length})</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportAlertsCsv('all')}
                className="flex items-center gap-1.5 bg-[#060a14] border border-slate-700 hover:bg-slate-800 text-slate-300 hover:text-white px-2.5 py-2 sm:py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                title="Download complete severe alert historical database"
              >
                <span>Full Archive ({historicalAlerts.length})</span>
              </button>
            </div>
          </div>
        </div>

        {/* CSV Export Success Toast */}
        {exportAlertsFeedback && (
          <div className="bg-emerald-950/90 border border-emerald-500/80 px-3 py-2 rounded-lg text-xs font-mono text-emerald-200 flex items-center justify-between shadow-lg">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{exportAlertsFeedback}</span>
            </div>
            <button
              type="button"
              onClick={() => setExportAlertsFeedback(null)}
              className="text-slate-400 hover:text-white text-xs"
            >
              ✕
            </button>
          </div>
        )}

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs tabular-nums">
          <div className="bg-[#060a14] border border-slate-800 p-2.5 rounded-lg">
            <span className="text-[10px] text-slate-400 uppercase block">Total Archived Alerts</span>
            <span className="text-base font-bold text-white">{filteredAlerts.length} Recorded</span>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-2.5 rounded-lg">
            <span className="text-[10px] text-slate-400 uppercase block">Critical Breaches</span>
            <span className="text-base font-bold text-rose-400">
              {filteredAlerts.filter((a) => a.severity === 'CRITICAL').length} High-Threat
            </span>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-2.5 rounded-lg">
            <span className="text-[10px] text-slate-400 uppercase block">Max Peak Current</span>
            <span className="text-base font-bold text-cyan-300">
              {filteredAlerts.length > 0
                ? `${Math.max(...filteredAlerts.map((a) => Math.abs(a.peakCurrentKa)))} kA`
                : '0 kA'}
            </span>
          </div>
          <div className="bg-[#060a14] border border-slate-800 p-2.5 rounded-lg">
            <span className="text-[10px] text-slate-400 uppercase block">Terminal Zone &lt;15 km</span>
            <span className="text-base font-bold text-amber-300">
              {filteredAlerts.filter((a) => a.rangeKm <= 15).length} Strikes
            </span>
          </div>
        </div>

        {/* Historical Alert Log Table */}
        <div className="overflow-x-auto border border-slate-800 rounded-lg">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead className="bg-[#060a14] text-slate-400 border-b border-slate-800 uppercase text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Alert ID / Strike ID</th>
                <th className="py-2.5 px-3">Timestamp (UTC)</th>
                <th className="py-2.5 px-3">Polarity & Type</th>
                <th className="py-2.5 px-3">Peak Current Magnitude</th>
                <th className="py-2.5 px-3">Range & Azimuth</th>
                <th className="py-2.5 px-3">Coordinates (Lat, Lon)</th>
                <th className="py-2.5 px-3">Trigger Alert Cause</th>
                <th className="py-2.5 px-3">Severity</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-[#090e1c]">
              {filteredAlerts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No severe lightning alerts matching the active search query or filter.
                  </td>
                </tr>
              ) : (
                filteredAlerts.map((alert) => (
                  <tr key={alert.id} className="hover:bg-slate-800/40 transition-colors">
                    {/* Alert ID & Strike ID */}
                    <td className="py-2.5 px-3 font-semibold text-white">
                      <div className="flex flex-col">
                        <span>{alert.id}</span>
                        <span className="text-[10px] text-slate-500">{alert.strikeId}</span>
                      </div>
                    </td>

                    {/* Timestamp UTC */}
                    <td className="py-2.5 px-3 text-slate-300">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{alert.timestampUtc}</span>
                      </div>
                    </td>

                    {/* Polarity & Type */}
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                          alert.polarity === '+'
                            ? 'bg-amber-950/80 text-amber-300 border border-amber-600/60'
                            : 'bg-sky-950/80 text-sky-300 border border-sky-600/60'
                        }`}
                      >
                        {alert.polarity === '+' ? '+CG Positive' : '-CG Negative'}
                        {alert.multiplicity > 1 && ` · ${alert.multiplicity}x`}
                      </span>
                    </td>

                    {/* Peak Current Magnitude (kA) */}
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-bold text-sm ${
                          Math.abs(alert.peakCurrentKa) >= 60
                            ? 'text-rose-400'
                            : alert.polarity === '+'
                            ? 'text-amber-300'
                            : 'text-cyan-300'
                        }`}
                      >
                        {alert.peakCurrentKa > 0 ? `+${alert.peakCurrentKa}` : alert.peakCurrentKa} kA
                      </span>
                    </td>

                    {/* Range & Azimuth */}
                    <td className="py-2.5 px-3 text-slate-300">
                      <span className={alert.rangeKm <= 15 ? 'text-amber-300 font-bold' : ''}>
                        {alert.rangeKm} km · {alert.azimuthDeg}°
                      </span>
                    </td>

                    {/* Coordinates */}
                    <td className="py-2.5 px-3 text-slate-400 text-[11px]">
                      <span>
                        {alert.lat.toFixed(4)}, {alert.lon.toFixed(4)}
                      </span>
                    </td>

                    {/* Trigger Cause */}
                    <td className="py-2.5 px-3 text-slate-300 max-w-[220px] truncate" title={alert.triggerReason}>
                      {alert.triggerReason}
                    </td>

                    {/* Severity Badge */}
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          alert.severity === 'CRITICAL'
                            ? 'bg-rose-950/80 text-rose-300 border border-rose-500'
                            : alert.severity === 'SEVERE'
                            ? 'bg-amber-950/80 text-amber-300 border border-amber-500'
                            : 'bg-yellow-950/60 text-yellow-300 border border-yellow-600'
                        }`}
                      >
                        {alert.severity}
                      </span>
                    </td>

                    {/* Quick Action Buttons */}
                    <td className="py-2.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTargetOnRadar(alert)}
                          className="p-1 rounded bg-[#060a14] border border-slate-700 text-cyan-300 hover:text-white hover:border-cyan-400 transition-colors"
                          title="Target on Radar Canvas"
                        >
                          <Target className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyCoords(alert.lat, alert.lon, alert.id)}
                          className="p-1 rounded bg-[#060a14] border border-slate-700 text-slate-300 hover:text-white transition-colors"
                          title="Copy Coordinates"
                        >
                          {copyFeedback === alert.id ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
export default RadarWorkstation;