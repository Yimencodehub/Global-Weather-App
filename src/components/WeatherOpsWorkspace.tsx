import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Anchor,
  ArrowUpDown,
  BookOpen,
  Briefcase,
  Building2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Copy,
  Crosshair,
  Download,
  Droplets,
  Eye,
  EyeOff,
  FileText,
  Gauge,
  GitBranch,
  Activity,
  Clock,
  HelpCircle,
  Home,
  Info,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Moon,
  Navigation,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Route,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Square,
  Sun,
  Thermometer,
  Trash2,
  Users,
  Waves,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import {
  UnitSystem,
  ViewMode,
  WeatherStation,
} from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { UniversalGeocodingService } from '../services/geocodingService';
import { formatTemp } from '../utils/metCalculations';
import { safeFlyTo, triggerTextDownload } from '../utils/spatialExport';
import { analyzeMarineBuoyNetwork, MarineBuoyStation } from '../utils/marineBuoyTelemetry';
import {
  analyzeRegionalEvacuationAndRouting,
  computeCorridorRadarCoverage,
  EvacuationCorridorRoute,
  EvacuationScenarioMode,
  EvacuationZoneRisk,
  RegionalCorridorRadarOverlay,
  exportEvacuationPlanToKml,
} from '../utils/evacuationRouting';
import { sampleContinuousProductColor, rgbaToCss } from '../utils/radarColorTransition';
import { escapeHtml } from '../utils/htmlEscape';

interface WeatherOpsWorkspaceProps {
  station: WeatherStation;
  unit: UnitSystem;
  onSelectStation: (station: WeatherStation) => void;
  onSwitchView: (view: ViewMode) => void;
  onOpenSearchModal: (prefill?: string) => void;
}

type OpsLayerType = 'Temperature' | 'Precipitation' | 'Pressure' | 'Wind speed' | 'Clouds';
type OpsSubSection = 'home' | 'dispatch' | 'evacuation' | 'marine' | 'cases' | 'triggers' | 'guide' | 'about';
type FeedCategory = 'All' | 'Alerts' | 'Cases' | 'Reports' | 'Trigger Events';

interface WeatherTriggerRule {
  id: string;
  name: string;
  metric: 'temperatureC' | 'windSpeedKmh' | 'precipRateMmH' | 'pressureHpa' | 'relativeHumidity';
  operator: '<' | '>';
  threshold: number;
  enabled: boolean;
  lastTriggeredAt?: string;
}

interface WeatherCaseItem {
  id: string;
  title: string;
  stationIcao: string;
  severity: 'High' | 'Medium' | 'Low';
  status: 'Open' | 'Investigating' | 'Resolved';
  createdAt: string;
  summary: string;
}

interface ActivityFeedItem {
  id: string;
  type: 'Trigger Event' | 'Alert' | 'Case' | 'Report';
  dateLabel: string;
  timeLabel: string;
  title: string;
  detail: string;
  stationIcao?: string;
}

interface ClickedInspection {
  label: string;
  lat: number;
  lon: number;
  tempC: number;
  feelsLikeC: number;
  precipMm: number;
  windMs: number;
  windDirDeg: number;
  humidityPct: number;
  cloudsPct: number;
  pressureHpa: number;
}

interface OpsChecklistItem {
  id: string;
  category: 'Radar' | 'Surface' | 'Marine' | 'Warnings';
  label: string;
  critical: boolean;
  completed: boolean;
  updatedAt?: string;
}

interface ShiftHandoverEntry {
  id: string;
  shiftWindow: string;
  officer: string;
  priority: 'Routine' | 'Advisory' | 'Priority';
  stationIcao: string;
  message: string;
  timestampUtc: string;
}

const TEN_MIN_SLOTS = [
  '10:10',
  '10:20',
  '10:30',
  '10:40',
  '10:50',
  '11:00',
  '11:10',
  '11:20',
  '11:30',
  '11:40',
  '11:50',
];

function tileCoordToLatLon(x: number, y: number, z: number): { lat: number; lon: number } {
  const n = Math.pow(2, z);
  const lon = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lon };
}

function createOpsShaderLayer(
  layer: OpsLayerType,
  slotIdx: number,
  stationLat: number,
  stationLon: number
): L.GridLayer {
  const shiftLon = (slotIdx - 5) * 0.12;
  const shiftLat = (slotIdx - 5) * 0.05;

  const ShaderGrid = L.GridLayer.extend({
    createTile(coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      if (!ctx) return tile;

      const step = 4;
      const imgData = ctx.createImageData(size.x, size.y);
      const data = imgData.data;

      for (let py = 0; py < size.y; py += step) {
        const { lat } = tileCoordToLatLon(coords.x, coords.y + py / size.y, coords.z);
        for (let px = 0; px < size.x; px += step) {
          const { lon } = tileCoordToLatLon(coords.x + px / size.x, coords.y, coords.z);
          const dx = lon - (stationLon + shiftLon);
          const dy = lat - (stationLat + shiftLat);
          const rDist = Math.sqrt(dx * dx + dy * dy);

          const wave =
            0.5 +
            0.3 * Math.sin(lon * 0.65 + lat * 0.45 - slotIdx * 0.3) +
            0.2 * Math.cos(lon * 1.3 - lat * 0.9);
          const core = Math.exp(-(dx * dx + dy * dy) / 6.5);
          const signal = Math.max(0, Math.min(1, wave * 0.55 + core * 0.62));

          let r = 0;
          let g = 0;
          let b = 0;
          let a = 0;

          if (layer === 'Precipitation') {
            if (signal > 0.38) {
              if (signal > 0.85) {
                r = 217; g = 70; b = 239; a = 190;
              } else if (signal > 0.72) {
                r = 239; g = 68; b = 68; a = 180;
              } else if (signal > 0.58) {
                r = 250; g = 204; b = 21; a = 165;
              } else {
                r = 34; g = 197; b = 94; a = 140;
              }
            }
          } else if (layer === 'Temperature') {
            const tNorm = Math.max(0, Math.min(1, 1 - Math.abs(lat) / 62 + 0.12 * Math.sin(lon * 0.3)));
            r = tNorm > 0.5 ? 234 : 56;
            g = tNorm > 0.5 ? Math.round(160 - (tNorm - 0.5) * 140) : Math.round(130 + tNorm * 160);
            b = tNorm > 0.5 ? 60 : 230;
            a = 105;
          } else if (layer === 'Pressure') {
            const iso = Math.abs(Math.sin(rDist * 2.8));
            if (iso > 0.86) {
              r = 245; g = 158; b = 11; a = 165;
            } else {
              r = 99; g = 102; b = 241; a = Math.round(signal * 75);
            }
          } else if (layer === 'Wind speed') {
            if (signal > 0.35) {
              r = signal > 0.72 ? 244 : 34;
              g = signal > 0.72 ? 114 : 211;
              b = signal > 0.72 ? 182 : 238;
              a = Math.round((signal - 0.3) * 185);
            }
          } else {
            // Clouds
            if (signal > 0.42) {
              r = 226; g = 232; b = 240;
              a = Math.round((signal - 0.38) * 200);
            }
          }

          if (a > 0) {
            for (let sy = 0; sy < step && py + sy < size.y; sy++) {
              for (let sx = 0; sx < step && px + sx < size.x; sx++) {
                const idx = ((py + sy) * size.x + (px + sx)) * 4;
                data[idx] = r;
                data[idx + 1] = g;
                data[idx + 2] = b;
                data[idx + 3] = a;
              }
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      return tile;
    },
  });

  return new (ShaderGrid as any)({ tileSize: 256, zIndex: 240 });
}

const DEFAULT_TRIGGERS: WeatherTriggerRule[] = [
  {
    id: 'TRG-101',
    name: 'Cold Front Threshold (< 15°C)',
    metric: 'temperatureC',
    operator: '<',
    threshold: 15,
    enabled: true,
  },
  {
    id: 'TRG-102',
    name: 'Surface Wind Advisory (> 20 km/h)',
    metric: 'windSpeedKmh',
    operator: '>',
    threshold: 20,
    enabled: true,
  },
  {
    id: 'TRG-103',
    name: 'Heavy Rain Rate (> 2.0 mm/h)',
    metric: 'precipRateMmH',
    operator: '>',
    threshold: 2.0,
    enabled: true,
  },
  {
    id: 'TRG-104',
    name: 'Low Barometric Dip (< 1012 hPa)',
    metric: 'pressureHpa',
    operator: '<',
    threshold: 1012,
    enabled: true,
  },
];

const DEFAULT_CASES: WeatherCaseItem[] = [
  {
    id: 'CASE-408',
    title: 'Convective Squall Corridor Inspection',
    stationIcao: 'HAAA',
    severity: 'High',
    status: 'Investigating',
    createdAt: 'Today · 10:40 UTC',
    summary: 'Sustained cumulonimbus inflow with 28 km/h gusts across terminal approach.',
  },
  {
    id: 'CASE-407',
    title: 'North Atlantic Gale & Swell Drift',
    stationIcao: 'KJFK',
    severity: 'Medium',
    status: 'Open',
    createdAt: 'Today · 08:15 UTC',
    summary: 'Cold NW pressure gradient bringing 39 km/h gusts along eastern shipping corridor.',
  },
  {
    id: 'CASE-406',
    title: 'Coastal Stratus Ceiling Restriction',
    stationIcao: 'EGLL',
    severity: 'Low',
    status: 'Resolved',
    createdAt: 'Yesterday · 19:20 UTC',
    summary: 'Morning fog lifted above 1,400 ft ceiling; visibility restored to 8+ km.',
  },
];

const DEFAULT_SOP_CHECKLIST: OpsChecklistItem[] = [
  {
    id: 'SOP-01',
    category: 'Radar',
    label: 'Verify C-Band Doppler sweep & radial velocity shear cores',
    critical: true,
    completed: true,
    updatedAt: '09:15 UTC',
  },
  {
    id: 'SOP-02',
    category: 'Surface',
    label: 'Audit active threshold trigger rules against live METAR/SYNOP QNH',
    critical: true,
    completed: false,
  },
  {
    id: 'SOP-03',
    category: 'Warnings',
    label: 'Synchronize CAP severe weather polygons & public advisory feeds',
    critical: true,
    completed: false,
  },
  {
    id: 'SOP-04',
    category: 'Marine',
    label: 'Cross-check offshore buoy Hs/Hmax spectra & small-craft thresholds',
    critical: false,
    completed: false,
  },
  {
    id: 'SOP-05',
    category: 'Surface',
    label: 'Confirm runway crosswind & convective squall case escalations',
    critical: false,
    completed: false,
  },
  {
    id: 'SOP-06',
    category: 'Warnings',
    label: 'Publish duty shift briefing & sign off handover summary log',
    critical: true,
    completed: false,
  },
];

const DEFAULT_SHIFT_LOG: ShiftHandoverEntry[] = [
  {
    id: 'LOG-204',
    shiftWindow: '06:00–14:00 UTC',
    officer: 'Senior Duty Forecaster',
    priority: 'Advisory',
    stationIcao: 'HAAA',
    message: 'Monitoring convective inflow corridor south of terminal sector; rain-rate trigger remains armed at 2.0 mm/h.',
    timestampUtc: 'Today · 10:15 UTC',
  },
  {
    id: 'LOG-203',
    shiftWindow: '22:00–06:00 UTC',
    officer: 'Night Watch Officer',
    priority: 'Routine',
    stationIcao: 'KJFK',
    message: 'Offshore Atlantic buoy array reporting steady NW swell decay; coastal wind advisory retained through 12:00 UTC.',
    timestampUtc: 'Today · 05:50 UTC',
  },
];

export const WeatherOpsWorkspace: React.FC<WeatherOpsWorkspaceProps> = ({
  station,
  unit,
  onSelectStation,
  onSwitchView,
  onOpenSearchModal,
}) => {
  const obs = MeteorologicalApiService.getCurrentObservation(station.id);
  const hourly = MeteorologicalApiService.getHourlyForecast(station.id);
  const alerts = MeteorologicalApiService.getAlerts();
  const allStations = MeteorologicalApiService.getStations();

  // Shell & Theme State
  const [darkMode, setDarkMode] = useState(true);
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false);
  const [isRightCollapsed, setIsRightCollapsed] = useState(false);
  const [activeSubSection, setActiveSubSection] = useState<OpsSubSection>('home');
  const [isStationDropOpen, setIsStationDropOpen] = useState(false);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isAskOpen, setIsAskOpen] = useState(false);
  const [askInput, setAskInput] = useState('');
  const [askReply, setAskReply] = useState<string | null>(null);

  // Map Layer & 10-Min Time Scrubber
  const [activeLayer, setActiveLayer] = useState<OpsLayerType>('Precipitation');
  const [slotIdx, setSlotIdx] = useState(5); // 11:00 default
  const [isTimelinePlaying, setIsTimelinePlaying] = useState(false);
  const [showHudCard, setShowHudCard] = useState(true);
  const [inlineSearch, setInlineSearch] = useState('');
  const [clickedCoordInfo, setClickedCoordInfo] = useState<ClickedInspection | null>(null);
  const [hudActionFeedback, setHudActionFeedback] = useState<string | null>(null);

  // Triggers, Cases, Duty SOP & Shift Handover Persistence (localStorage scoped cleanly)
  const [triggers, setTriggers] = useState<WeatherTriggerRule[]>(() => {
    try {
      const saved = localStorage.getItem('meteo_ops_triggers_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : DEFAULT_TRIGGERS;
    } catch {
      return DEFAULT_TRIGGERS;
    }
  });
  const [cases, setCases] = useState<WeatherCaseItem[]>(() => {
    try {
      const saved = localStorage.getItem('meteo_ops_cases_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : DEFAULT_CASES;
    } catch {
      return DEFAULT_CASES;
    }
  });
  const [sopChecklist, setSopChecklist] = useState<OpsChecklistItem[]>(() => {
    try {
      const saved = localStorage.getItem('meteo_ops_sop_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SOP_CHECKLIST;
    } catch {
      return DEFAULT_SOP_CHECKLIST;
    }
  });
  const [shiftLogs, setShiftLogs] = useState<ShiftHandoverEntry[]>(() => {
    try {
      const saved = localStorage.getItem('meteo_ops_shift_log_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SHIFT_LOG;
    } catch {
      return DEFAULT_SHIFT_LOG;
    }
  });

  // Shift Dispatch Composer State
  const [shiftOfficer, setShiftOfficer] = useState('Duty Forecaster');
  const [shiftWindow, setShiftWindow] = useState('06:00–14:00 UTC');
  const [dispatchPriority, setDispatchPriority] = useState<'Routine' | 'Advisory' | 'Priority'>('Advisory');
  const [dispatchNote, setDispatchNote] = useState('');
  const [dispatchCreateCase, setDispatchCreateCase] = useState(false);
  const [dispatchFeedback, setDispatchFeedback] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Right Activity Feed filter
  const [feedFilter, setFeedFilter] = useState<FeedCategory>('All');
  const [customEvents, setCustomEvents] = useState<ActivityFeedItem[]>([]);

  // New Trigger Form State
  const [newTrgName, setNewTrgName] = useState('');
  const [newTrgMetric, setNewTrgMetric] = useState<WeatherTriggerRule['metric']>('temperatureC');
  const [newTrgOp, setNewTrgOp] = useState<'<' | '>'>('>');
  const [newTrgVal, setNewTrgVal] = useState('25');

  // New Case Form State
  const [newCaseTitle, setNewCaseTitle] = useState('');
  const [newCaseSeverity, setNewCaseSeverity] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [newCaseSummary, setNewCaseSummary] = useState('');

  // Offshore Marine Buoy Telemetry State
  const [showBuoysOnMap, setShowBuoysOnMap] = useState(true);
  const [selectedBuoyId, setSelectedBuoyId] = useState<string | null>(null);
  const [buoyStatusFilter, setBuoyStatusFilter] = useState<'ALL' | 'ADVISORY'>('ALL');
  const [buoySearch, setBuoySearch] = useState('');
  const [buoyCaseLoggedId, setBuoyCaseLoggedId] = useState<string | null>(null);

  // Regional Evacuation Risk & Bottleneck Routing State
  const [evacScenario, setEvacScenario] = useState<EvacuationScenarioMode>('LIVE');
  const [closedCorridorIds, setClosedCorridorIds] = useState<string[]>([]);
  const [contraflowCorridorIds, setContraflowCorridorIds] = useState<string[]>([]);
  const [selectedEvacZoneId, setSelectedEvacZoneId] = useState<string | null>(null);
  const [selectedCorridorId, setSelectedCorridorId] = useState<string>('COR-NE');
  const [evacFeedback, setEvacFeedback] = useState<string | null>(null);
  const [trafficFlowEnabled, setTrafficFlowEnabled] = useState(true);
  const [corridorRadarEnabled, setCorridorRadarEnabled] = useState(true);
  const [corridorRadarScope, setCorridorRadarScope] = useState<'corridors' | 'basin'>('corridors');

  // Map Refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileRef = useRef<L.TileLayer | null>(null);
  const shaderLayerRef = useRef<L.GridLayer | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const prevStationIdRef = useRef<string>(station.id);

  // Evacuation Map Refs
  const evacMapContainerRef = useRef<HTMLDivElement | null>(null);
  const evacMapRef = useRef<L.Map | null>(null);
  const evacBaseTileRef = useRef<L.TileLayer | null>(null);
  const evacOverlayRef = useRef<L.LayerGroup | null>(null);
  const evacCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const evacRafRef = useRef<number | null>(null);
  const evacSweepDegRef = useRef<number>(0);
  const evacFlowPhaseRef = useRef<number>(0);
  const prevEvacStationRef = useRef<string>(station.id);

  useEffect(() => {
    try {
      localStorage.setItem('meteo_ops_triggers_v1', JSON.stringify(triggers));
    } catch {
      // ignore quota errors
    }
  }, [triggers]);

  useEffect(() => {
    try {
      localStorage.setItem('meteo_ops_cases_v1', JSON.stringify(cases));
    } catch {
      // ignore quota errors
    }
  }, [cases]);

  useEffect(() => {
    try {
      localStorage.setItem('meteo_ops_sop_v1', JSON.stringify(sopChecklist));
    } catch {
      // ignore quota errors
    }
  }, [sopChecklist]);

  useEffect(() => {
    try {
      localStorage.setItem('meteo_ops_shift_log_v1', JSON.stringify(shiftLogs));
    } catch {
      // ignore quota errors
    }
  }, [shiftLogs]);

  // Auto-step 10-minute shader scrubber when Play is toggled on Home map
  useEffect(() => {
    if (!isTimelinePlaying || activeSubSection !== 'home') return;
    const timer = window.setInterval(() => {
      setSlotIdx((prev) => (prev + 1) % TEN_MIN_SLOTS.length);
    }, 1100);
    return () => window.clearInterval(timer);
  }, [isTimelinePlaying, activeSubSection]);

  // Evaluate enabled trigger rules against active station observation
  const evaluatedTriggers = useMemo(() => {
    return triggers.map((rule) => {
      const curVal = obs[rule.metric];
      const fired = rule.enabled && (rule.operator === '<' ? curVal < rule.threshold : curVal > rule.threshold);
      return { ...rule, curVal, fired };
    });
  }, [triggers, obs]);

  // Multi-Station Network Readiness Watchboard across all observing stations
  const stationWatchboard = useMemo(() => {
    return allStations
      .map((st) => {
        const stObs = MeteorologicalApiService.getCurrentObservation(st.id);
        const firedRules = triggers.filter((rule) => {
          if (!rule.enabled) return false;
          const v = stObs[rule.metric];
          return rule.operator === '<' ? v < rule.threshold : v > rule.threshold;
        });
        const openCasesCount = cases.filter(
          (c) => c.stationIcao === st.icao && c.status !== 'Resolved'
        ).length;
        const highCasesCount = cases.filter(
          (c) => c.stationIcao === st.icao && c.status !== 'Resolved' && c.severity === 'High'
        ).length;

        const posture: 'HOLD' | 'CAUTION' | 'GO' =
          firedRules.length >= 2 || (highCasesCount > 0 && stObs.windSpeedKmh >= 28) || stObs.precipRateMmH >= 6
            ? 'HOLD'
            : firedRules.length >= 1 || openCasesCount > 0 || stObs.windSpeedKmh >= 22
            ? 'CAUTION'
            : 'GO';

        return {
          station: st,
          obs: stObs,
          firedCount: firedRules.length,
          firedNames: firedRules.map((r) => r.name),
          openCasesCount,
          posture,
        };
      })
      .sort((a, b) => {
        const rank = { HOLD: 0, CAUTION: 1, GO: 2 };
        return rank[a.posture] - rank[b.posture] || b.firedCount - a.firedCount;
      });
  }, [allStations, triggers, cases]);

  // Active inspection values (clicked coordinate OR current station)
  const inspected: ClickedInspection = useMemo(() => {
    if (clickedCoordInfo) return clickedCoordInfo;
    return {
      label: `${station.city} (${station.icao})`,
      lat: station.lat,
      lon: station.lon,
      tempC: obs.temperatureC,
      feelsLikeC: obs.feelsLikeC,
      precipMm: obs.precipRateMmH,
      windMs: Number((obs.windSpeedKmh / 3.6).toFixed(2)),
      windDirDeg: obs.windDirectionDeg,
      humidityPct: obs.relativeHumidity,
      cloudsPct: obs.cloudCoverPercent,
      pressureHpa: obs.pressureHpa,
    };
  }, [clickedCoordInfo, station, obs]);

  const marineReport = useMemo(
    () => analyzeMarineBuoyNetwork(station, obs, slotIdx),
    [station, obs, slotIdx]
  );

  const evacReport = useMemo(
    () =>
      analyzeRegionalEvacuationAndRouting({
        station,
        obs,
        alerts,
        scenario: evacScenario,
        closedCorridorIds,
        contraflowCorridorIds,
        extraDelaySeed: slotIdx,
      }),
    [station, obs, alerts, evacScenario, closedCorridorIds, contraflowCorridorIds, slotIdx]
  );

  const selectedCorridor = useMemo<EvacuationCorridorRoute>(() => {
    return (
      evacReport.corridors.find((c) => c.id === selectedCorridorId) ||
      evacReport.corridors[0]
    );
  }, [evacReport.corridors, selectedCorridorId]);

  const corridorRadarOverlay = useMemo<RegionalCorridorRadarOverlay>(() => {
    const frames = MeteorologicalApiService.getRadarFrames();
    const frame = frames[slotIdx % Math.max(1, frames.length)];
    return computeCorridorRadarCoverage({
      station,
      obs,
      report: evacReport,
      radarFrame: frame,
      slotIdx,
    });
  }, [station, obs, evacReport, slotIdx]);

  const selectedBuoy = useMemo<MarineBuoyStation>(() => {
    return marineReport.buoys.find((b) => b.id === selectedBuoyId) || marineReport.buoys[0];
  }, [marineReport.buoys, selectedBuoyId]);

  const filteredBuoys = useMemo(() => {
    const q = buoySearch.trim().toLowerCase();
    return marineReport.buoys.filter((b) => {
      if (buoyStatusFilter === 'ADVISORY' && b.status === 'NOMINAL') return false;
      if (q && !b.id.toLowerCase().includes(q) && !b.name.toLowerCase().includes(q) && !b.basin.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [marineReport.buoys, buoyStatusFilter, buoySearch]);

  const formatWaveHeight = (m: number) =>
    unit === 'metric' ? `${m.toFixed(2)} m` : `${(m * 3.28084).toFixed(1)} ft`;

  const opsReadiness = useMemo(() => {
    const firedCount = evaluatedTriggers.filter((t) => t.fired).length;
    const openCases = cases.filter((c) => c.status !== 'Resolved');
    const highOpenCases = openCases.filter((c) => c.severity === 'High').length;
    const completedSop = sopChecklist.filter((i) => i.completed).length;
    const checklistPct = Math.round((completedSop / Math.max(1, sopChecklist.length)) * 100);
    const holdStations = stationWatchboard.filter((s) => s.posture === 'HOLD').length;

    const posture: 'HOLD' | 'CAUTION' | 'GO' =
      firedCount >= 2 || (highOpenCases > 0 && marineReport.advisoryCount > 0) || holdStations > 0
        ? 'HOLD'
        : firedCount > 0 || openCases.length > 0 || marineReport.advisoryCount > 0
        ? 'CAUTION'
        : 'GO';

    return {
      posture,
      firedCount,
      openCasesCount: openCases.length,
      highOpenCases,
      completedSop,
      totalSop: sopChecklist.length,
      checklistPct,
      holdStations,
    };
  }, [evaluatedTriggers, cases, sopChecklist, stationWatchboard, marineReport.advisoryCount]);

  // Build unified Activity Feed combining fired Triggers + Marine Wave Alerts + Shift Dispatches + Alerts + Cases + Reports + User events
  const activityFeed = useMemo<ActivityFeedItem[]>(() => {
    const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const items: ActivityFeedItem[] = [...customEvents];

    shiftLogs.slice(0, 4).forEach((entry) => {
      items.push({
        id: `ACT-SHIFT-${entry.id}`,
        type: entry.priority === 'Priority' ? 'Alert' : 'Report',
        dateLabel: todayStr,
        timeLabel: entry.timestampUtc.split('·')[1]?.trim() || 'LIVE',
        title: `Shift ${entry.priority} · ${entry.stationIcao}`,
        detail: `${entry.officer}: ${entry.message}`,
        stationIcao: entry.stationIcao,
      });
    });

    evaluatedTriggers
      .filter((t) => t.fired)
      .forEach((t) => {
        items.push({
          id: `ACT-${t.id}-${station.icao}`,
          type: 'Trigger Event',
          dateLabel: todayStr,
          timeLabel: TEN_MIN_SLOTS[slotIdx],
          title: t.name,
          detail: `${station.city}: ${t.curVal} ${t.operator} ${t.threshold}`,
          stationIcao: station.icao,
        });
      });

    marineReport.buoys
      .filter((b) => b.status === 'GALE_WAVE' || b.status === 'HIGH_SURF')
      .forEach((b) => {
        items.push({
          id: `ACT-BUOY-${b.id}`,
          type: 'Alert',
          dateLabel: todayStr,
          timeLabel: TEN_MIN_SLOTS[slotIdx],
          title: `Marine Wave ${b.status === 'GALE_WAVE' ? 'Gale' : 'High Surf'} · ${b.id}`,
          detail: `${b.basin}: Hs ${b.significantWaveHeightM}m (Hmax ${b.maxWaveHeightM}m) @ ${b.dominantWavePeriodSec}s`,
        });
      });

    alerts.forEach((al, idx) => {
      items.push({
        id: `ACT-${al.id}`,
        type: 'Alert',
        dateLabel: todayStr,
        timeLabel: `0${Math.max(1, 9 - idx)}:00`,
        title: al.event,
        detail: al.areaDesc,
      });
    });

    cases.forEach((c) => {
      items.push({
        id: `ACT-${c.id}`,
        type: 'Case',
        dateLabel: todayStr,
        timeLabel: c.createdAt.split('·')[1]?.trim() || '10:30',
        title: `${c.id} · ${c.title}`,
        detail: `${c.stationIcao} (${c.status})`,
        stationIcao: c.stationIcao,
      });
    });

    items.push({
      id: `ACT-REP-${station.id}`,
      type: 'Report',
      dateLabel: todayStr,
      timeLabel: '11:52',
      title: `Weather Forecast For ${station.city}`,
      detail: `${obs.conditionText} · QNH ${obs.pressureHpa} hPa`,
      stationIcao: station.icao,
    });

    return items.filter((it) => {
      if (feedFilter === 'All') return true;
      if (feedFilter === 'Alerts') return it.type === 'Alert';
      if (feedFilter === 'Cases') return it.type === 'Case';
      if (feedFilter === 'Reports') return it.type === 'Report';
      return it.type === 'Trigger Event';
    });
  }, [customEvents, shiftLogs, evaluatedTriggers, marineReport.buoys, station, slotIdx, alerts, cases, obs, feedFilter]);

  // Initialize Leaflet Map
  useEffect(() => {
    if (activeSubSection !== 'home') return;
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [station.lat, station.lon],
      zoom: 6,
      zoomControl: false,
      attributionControl: false,
    });

    const tileUrl = darkMode
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';

    const baseLayer = L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
    const markers = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const latDiff = Math.abs(lat - station.lat);
      const localTemp = Math.round((obs.temperatureC - latDiff * 0.65 + Math.sin(lng) * 2.2) * 10) / 10;
      const localWind = Math.max(0.4, Number(((obs.windSpeedKmh + Math.abs(Math.cos(lat)) * 6) / 3.6).toFixed(2)));
      setClickedCoordInfo({
        label: `Pin (${lat.toFixed(2)}°, ${lng.toFixed(2)}°)`,
        lat,
        lon: lng,
        tempC: localTemp,
        feelsLikeC: Number((localTemp - 2.1).toFixed(1)),
        precipMm: Number(Math.max(0, obs.precipRateMmH + Math.sin(lat + lng) * 1.4).toFixed(1)),
        windMs: localWind,
        windDirDeg: Math.round((obs.windDirectionDeg + lng * 4 + 360) % 360),
        humidityPct: Math.min(99, Math.max(25, Math.round(obs.relativeHumidity + Math.cos(lat) * 8))),
        cloudsPct: Math.min(100, Math.max(5, Math.round(obs.cloudCoverPercent + Math.sin(lng) * 20))),
        pressureHpa: Math.round(obs.pressureHpa + Math.cos(lng * 0.4) * 4),
      });
      setShowHudCard(true);
    });

    mapRef.current = map;
    baseTileRef.current = baseLayer;
    markerLayerRef.current = markers;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && mapContainerRef.current
        ? new ResizeObserver(() => map.invalidateSize({ animate: false }))
        : null;
    if (resizeObserver && mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, [activeSubSection]);

  // Swap basemap when Dark/Light changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseTileRef.current) map.removeLayer(baseTileRef.current);
    const tileUrl = darkMode
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
    baseTileRef.current = L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
  }, [darkMode]);

  // Fly map when station changes
  useEffect(() => {
    setClickedCoordInfo(null);
    if (prevStationIdRef.current === station.id) return;
    prevStationIdRef.current = station.id;
    safeFlyTo(mapRef.current, station.lat, station.lon, 6, { duration: 0.9 });
  }, [station.id, station.lat, station.lon]);

  // Update shader layer when layer type, 10-min slot, or station changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (shaderLayerRef.current) {
      map.removeLayer(shaderLayerRef.current);
      shaderLayerRef.current = null;
    }
    const shader = createOpsShaderLayer(activeLayer, slotIdx, station.lat, station.lon);
    shader.addTo(map);
    shaderLayerRef.current = shader;
  }, [activeLayer, slotIdx, station.lat, station.lon]);

  // Initialize Evacuation & Bottleneck Routing Leaflet Map
  useEffect(() => {
    if (activeSubSection !== 'evacuation') return;
    if (!evacMapContainerRef.current || evacMapRef.current) return;

    const map = L.map(evacMapContainerRef.current, {
      center: [station.lat, station.lon],
      zoom: 11,
      zoomControl: false,
      attributionControl: false,
    });

    const tileUrl = darkMode
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';

    const baseLayer = L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
    const overlays = L.layerGroup().addTo(map);

    evacMapRef.current = map;
    evacBaseTileRef.current = baseLayer;
    evacOverlayRef.current = overlays;
    prevEvacStationRef.current = station.id;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && evacMapContainerRef.current
        ? new ResizeObserver(() => map.invalidateSize({ animate: false }))
        : null;
    if (resizeObserver && evacMapContainerRef.current) {
      resizeObserver.observe(evacMapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      evacMapRef.current = null;
      evacBaseTileRef.current = null;
      evacOverlayRef.current = null;
    };
  }, [activeSubSection]);

  // Swap Evacuation Map basemap when Dark/Light changes
  useEffect(() => {
    const map = evacMapRef.current;
    if (!map) return;
    if (evacBaseTileRef.current) map.removeLayer(evacBaseTileRef.current);
    const tileUrl = darkMode
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
    evacBaseTileRef.current = L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
  }, [darkMode]);

  // Fly Evacuation Map when station changes while Evacuation tab is active
  useEffect(() => {
    if (activeSubSection !== 'evacuation' || !evacMapRef.current) return;
    if (prevEvacStationRef.current === station.id) return;
    prevEvacStationRef.current = station.id;
    safeFlyTo(evacMapRef.current, station.lat, station.lon, 11, { duration: 0.9 });
  }, [activeSubSection, station.id, station.lat, station.lon]);

  // Render Evacuation Zones, Arterial Corridors, Bottleneck Nodes & Shelters on Evacuation Map
  useEffect(() => {
    const group = evacOverlayRef.current;
    if (!group || activeSubSection !== 'evacuation') return;
    group.clearLayers();

    // 1. Evacuation Zones (Risk Circles)
    evacReport.zones.forEach((zone) => {
      const color =
        zone.riskTier === 'CRITICAL'
          ? '#f43f5e'
          : zone.riskTier === 'HIGH'
          ? '#f59e0b'
          : zone.riskTier === 'MODERATE'
          ? '#eab308'
          : '#10b981';
      const isSelected = selectedEvacZoneId === zone.id;

      L.circle([zone.lat, zone.lon], {
        radius: 3400,
        color,
        weight: isSelected ? 2.6 : 1.5,
        fillColor: color,
        fillOpacity: isSelected ? 0.28 : 0.14,
        dashArray: zone.evacuationOrder === 'MANDATORY' ? undefined : '4 4',
      })
        .on('click', () => {
          setSelectedEvacZoneId(zone.id);
          setSelectedCorridorId(zone.recommendedCorridorId);
        })
        .addTo(group);

      const zoneIcon = L.divIcon({
        className: 'ops-evac-zone-tag',
        html: `<div style="padding:2px 6px;border-radius:4px;background:rgba(15,23,42,0.9);border:1px solid ${color};color:#f8fafc;font-family:monospace;font-size:10px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.45);">
          <strong style="color:${color};">${escapeHtml(zone.sectorCode)}</strong> · ${zone.riskScore}/100
        </div>`,
        iconSize: [110, 20],
        iconAnchor: [55, 10],
      });

      L.marker([zone.lat, zone.lon], { icon: zoneIcon })
        .on('click', () => {
          setSelectedEvacZoneId(zone.id);
          setSelectedCorridorId(zone.recommendedCorridorId);
        })
        .addTo(group);
    });

    // 2. Egress Arterial Corridors
    evacReport.corridors.forEach((cor) => {
      const isSelected = selectedCorridor.id === cor.id;
      const lineColor =
        cor.status === 'CLOSED'
          ? '#f43f5e'
          : cor.status === 'BOTTLENECK'
          ? '#fb923c'
          : cor.status === 'CONGESTED'
          ? '#eab308'
          : '#10b981';

      if (isSelected) {
        L.polyline(cor.waypoints, {
          color: '#ffffff',
          weight: 7,
          opacity: 0.35,
        }).addTo(group);
      }

      L.polyline(cor.waypoints, {
        color: lineColor,
        weight: isSelected ? 4.5 : 3,
        opacity: cor.status === 'CLOSED' ? 0.65 : 0.92,
        dashArray: cor.status === 'CLOSED' ? '6 6' : cor.status === 'BOTTLENECK' ? '8 5' : undefined,
      })
        .on('click', () => setSelectedCorridorId(cor.id))
        .addTo(group);
    });

    // 3. Bottleneck Choke Point Markers
    evacReport.bottlenecks.forEach((bn) => {
      const color =
        bn.severity === 'SEVERE' ? '#f43f5e' : bn.severity === 'ELEVATED' ? '#f59e0b' : '#38bdf8';
      const bnIcon = L.divIcon({
        className: 'ops-evac-bn-tag',
        html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:4px;background:rgba(20,21,24,0.94);border:1px solid ${color};color:#f8fafc;font-family:monospace;font-size:9px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.5);">
          <span style="color:${color};font-weight:700;">▲ ${escapeHtml(bn.id)}</span>
          <span>+${bn.delayMin}m</span>
        </div>`,
        iconSize: [78, 18],
        iconAnchor: [39, 9],
      });

      L.marker([bn.lat, bn.lon], { icon: bnIcon })
        .on('click', () => setSelectedCorridorId(bn.corridorId))
        .addTo(group);
    });

    // 4. Safe Assembly Shelters
    evacReport.shelters.forEach((sh) => {
      const shIcon = L.divIcon({
        className: 'ops-evac-shelter-tag',
        html: `<div style="padding:2px 6px;border-radius:4px;background:rgba(6,78,59,0.92);border:1px solid #34d399;color:#ecfdf5;font-family:monospace;font-size:9px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.45);">
          <strong>HUB</strong> ${escapeHtml(sh.name.split(' ')[0])} (${Math.round(sh.remaining / 1000)}k free)
        </div>`,
        iconSize: [122, 18],
        iconAnchor: [61, 9],
      });
      L.marker([sh.lat, sh.lon], { icon: shIcon }).addTo(group);
    });
  }, [activeSubSection, evacReport, selectedEvacZoneId, selectedCorridor.id]);

  // 60 FPS Canvas Overlay: Route-Focused Radar Coverage & Dynamic Traffic Flow Particles
  useEffect(() => {
    if (activeSubSection !== 'evacuation') return;
    const map = evacMapRef.current;
    const canvas = evacCanvasRef.current;
    if (!map || !canvas) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const syncCanvasSize = () => {
      const w = canvas.parentElement?.clientWidth || 640;
      const h = canvas.parentElement?.clientHeight || 420;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      return { w, h, dpr };
    };

    const samplePointAlongPolyline = (
      pts: L.Point[],
      u: number
    ): { x: number; y: number; dx: number; dy: number } => {
      if (pts.length < 2) return { x: 0, y: 0, dx: 1, dy: 0 };
      const segLens: number[] = [];
      let totalLen = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        segLens.push(len);
        totalLen += len;
      }
      if (totalLen <= 0.001) return { x: pts[0].x, y: pts[0].y, dx: 1, dy: 0 };

      const target = Math.max(0, Math.min(1, u)) * totalLen;
      let acc = 0;
      for (let i = 0; i < segLens.length; i++) {
        const len = segLens[i];
        if (acc + len >= target || i === segLens.length - 1) {
          const localT = len > 0 ? Math.max(0, Math.min(1, (target - acc) / len)) : 0;
          const x = pts[i].x + (pts[i + 1].x - pts[i].x) * localT;
          const y = pts[i].y + (pts[i + 1].y - pts[i].y) * localT;
          const dx = (pts[i + 1].x - pts[i].x) / Math.max(1, len);
          const dy = (pts[i + 1].y - pts[i].y) / Math.max(1, len);
          return { x, y, dx, dy };
        }
        acc += len;
      }
      return { x: pts[0].x, y: pts[0].y, dx: 1, dy: 0 };
    };

    let lastTs = performance.now();

    const drawOverlay = (now: number) => {
      const dtSec = Math.min(0.08, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      if (!prefersReducedMotion) {
        evacSweepDegRef.current = (evacSweepDegRef.current + dtSec * 42) % 360;
        evacFlowPhaseRef.current = (evacFlowPhaseRef.current + dtSec) % 1000;
      }

      const { w, h, dpr } = syncCanvasSize();
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const stationPt = map.latLngToContainerPoint([station.lat, station.lon]);
      const north10KmPt = map.latLngToContainerPoint([station.lat + 0.09, station.lon]);
      const pxPerKm = Math.max(2, Math.hypot(stationPt.x - north10KmPt.x, stationPt.y - north10KmPt.y) / 10);

      // ── LAYER 1: RADAR COVERAGE OVERLAY FOCUSED ON EVACUATION CORRIDORS ──
      if (corridorRadarEnabled) {
        const maxRangePx = corridorRadarOverlay.maxRangeKm * pxPerKm;

        // Range rings (10 km, 20 km, 30 km)
        ctx.save();
        ctx.strokeStyle = darkMode ? 'rgba(56, 189, 248, 0.20)' : 'rgba(14, 116, 144, 0.24)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 5]);
        ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = darkMode ? 'rgba(125, 211, 252, 0.72)' : 'rgba(14, 116, 144, 0.85)';

        [10, 20, 30].forEach((km) => {
          const rPx = km * pxPerKm;
          ctx.beginPath();
          ctx.arc(stationPt.x, stationPt.y, rPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillText(`${km} km`, stationPt.x + 4, stationPt.y - rPx + 10);
        });
        ctx.restore();

        // Corridor Radar Swath Envelope Outline (±5.2 km buffer around each evacuation route)
        if (corridorRadarScope === 'corridors') {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = darkMode ? 'rgba(34, 211, 238, 0.16)' : 'rgba(8, 145, 178, 0.22)';
          ctx.lineWidth = pxPerKm * 10.4;
          evacReport.corridors.forEach((cor) => {
            const pts = cor.waypoints.map(([lat, lon]) => map.latLngToContainerPoint([lat, lon]));
            if (pts.length < 2) return;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          });

          // Fine outer corridor boundary trace
          ctx.strokeStyle = darkMode ? 'rgba(34, 211, 238, 0.42)' : 'rgba(8, 145, 178, 0.48)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([5, 5]);
          evacReport.corridors.forEach((cor) => {
            const pts = cor.waypoints.map(([lat, lon]) => map.latLngToContainerPoint([lat, lon]));
            if (pts.length < 2) return;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          });
          ctx.restore();
        }

        // Clip radar echoes & sweep beam to route-focused corridors (or 32 km basin disc)
        ctx.save();
        ctx.beginPath();
        if (corridorRadarScope === 'corridors') {
          // Build crisp polygonal/circular swath masks along each corridor segment
          evacReport.corridors.forEach((cor) => {
            const pts = cor.waypoints.map(([lat, lon]) => map.latLngToContainerPoint([lat, lon]));
            const corridorBufferPx = Math.max(16, pxPerKm * 5.2);
            for (let i = 0; i < pts.length - 1; i++) {
              const a = pts[i];
              const b = pts[i + 1];
              const steps = 10;
              for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                const cx = a.x + (b.x - a.x) * t;
                const cy = a.y + (b.y - a.y) * t;
                ctx.moveTo(cx + corridorBufferPx, cy);
                ctx.arc(cx, cy, corridorBufferPx, 0, Math.PI * 2);
              }
            }
          });
        } else {
          ctx.arc(stationPt.x, stationPt.y, maxRangePx, 0, Math.PI * 2);
        }
        ctx.clip();

        // Render NEXRAD reflectivity cells intersecting evacuation routes (or full 32 km basin)
        const activeEchoes =
          corridorRadarScope === 'corridors'
            ? corridorRadarOverlay.echoField
            : corridorRadarOverlay.basinEchoField;
        activeEchoes.forEach((node) => {
          const pt = map.latLngToContainerPoint([node.lat, node.lon]);
          const radPx = Math.max(8, node.radiusKm * pxPerKm);
          const rgb = sampleContinuousProductColor(node.dbz, 'dBZ', 'nexrad', 'nexrad', 1);
          const grad = ctx.createRadialGradient(pt.x, pt.y, radPx * 0.12, pt.x, pt.y, radPx);
          grad.addColorStop(0, rgbaToCss(rgb, 0.72));
          grad.addColorStop(0.55, rgbaToCss(rgb, 0.42));
          grad.addColorStop(1, rgbaToCss(rgb, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, radPx, 0, Math.PI * 2);
          ctx.fill();
        });

        // Subtle rotating C-Band Doppler scan beam across route envelope
        const sweepRad = ((evacSweepDegRef.current - 90) * Math.PI) / 180;
        const trailRad = sweepRad - (32 * Math.PI) / 180;
        const beamGrad = ctx.createRadialGradient(
          stationPt.x,
          stationPt.y,
          4,
          stationPt.x,
          stationPt.y,
          maxRangePx * 1.15
        );
        beamGrad.addColorStop(0, 'rgba(34, 211, 238, 0.24)');
        beamGrad.addColorStop(0.7, 'rgba(34, 211, 238, 0.10)');
        beamGrad.addColorStop(1, 'rgba(34, 211, 238, 0.0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(stationPt.x, stationPt.y);
        ctx.arc(stationPt.x, stationPt.y, maxRangePx * 1.15, trailRad, sweepRad);
        ctx.closePath();
        ctx.fill();

        // Crisp leading beam ray
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(stationPt.x, stationPt.y);
        ctx.lineTo(
          stationPt.x + Math.cos(sweepRad) * maxRangePx * 1.15,
          stationPt.y + Math.sin(sweepRad) * maxRangePx * 1.15
        );
        ctx.stroke();

        ctx.restore();

        // Station Radar Site Beacon
        ctx.save();
        ctx.fillStyle = '#06b6d4';
        ctx.beginPath();
        ctx.arc(stationPt.x, stationPt.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(stationPt.x, stationPt.y, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // ── LAYER 2: DYNAMIC TRAFFIC FLOW PARTICLE ANIMATIONS ALONG CORRIDORS ──
      if (trafficFlowEnabled) {
        const phase = evacFlowPhaseRef.current;

        evacReport.corridors.forEach((cor, cIdx) => {
          const pts = cor.waypoints.map(([lat, lon]) => map.latLngToContainerPoint([lat, lon]));
          if (pts.length < 2) return;

          const isSelected = selectedCorridor.id === cor.id;
          const particleColor =
            cor.status === 'CLOSED'
              ? '#fda4af'
              : cor.status === 'BOTTLENECK'
              ? '#fb923c'
              : cor.status === 'CONGESTED'
              ? '#fde047'
              : cor.contraflowActive
              ? '#22d3ee'
              : '#34d399';

          if (cor.forcedClosed) {
            // Queue halted upstream before barricade + diversion flow toward alternate corridor
            const haltLimit = 0.40;
            const queuedCount = 7;
            for (let p = 0; p < queuedCount; p++) {
              const creep = prefersReducedMotion ? 0 : Math.sin(phase * 2.2 + p) * 0.008;
              const u = Math.max(0.05, Math.min(haltLimit, 0.08 + (p / queuedCount) * 0.30 + creep));
              const sample = samplePointAlongPolyline(pts, u);
              ctx.save();
              ctx.fillStyle = '#fb7185';
              ctx.beginPath();
              ctx.arc(sample.x, sample.y, isSelected ? 3.4 : 2.8, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }

            // Diversion flow stream arcing from zone toward alternate corridor entry
            const altCor = evacReport.corridors.find((c) => c.id === cor.alternateCorridorId);
            if (altCor && altCor.waypoints.length >= 2) {
              const divStart = pts[0];
              const divEnd = map.latLngToContainerPoint(altCor.waypoints[1]);
              const midX = (divStart.x + divEnd.x) / 2 + (divEnd.y - divStart.y) * 0.18;
              const midY = (divStart.y + divEnd.y) / 2 - (divEnd.x - divStart.x) * 0.18;

              ctx.save();
              ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.moveTo(divStart.x, divStart.y);
              ctx.quadraticCurveTo(midX, midY, divEnd.x, divEnd.y);
              ctx.stroke();
              ctx.restore();

              const divCount = 6;
              for (let d = 0; d < divCount; d++) {
                const t = ((d / divCount) + (prefersReducedMotion ? 0 : phase * 0.22)) % 1;
                const inv = 1 - t;
                const qx = inv * inv * divStart.x + 2 * inv * t * midX + t * t * divEnd.x;
                const qy = inv * inv * divStart.y + 2 * inv * t * midY + t * t * divEnd.y;
                const tx = 2 * inv * (midX - divStart.x) + 2 * t * (divEnd.x - midX);
                const ty = 2 * inv * (midY - divStart.y) + 2 * t * (divEnd.y - midY);
                const ang = Math.atan2(ty, tx);

                ctx.save();
                ctx.translate(qx, qy);
                ctx.rotate(ang);
                ctx.fillStyle = '#fbbf24';
                ctx.beginPath();
                ctx.moveTo(5, 0);
                ctx.lineTo(-3.5, 2.5);
                ctx.lineTo(-2, 0);
                ctx.lineTo(-3.5, -2.5);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
              }
            }
            return;
          }

          // Active moving traffic streams (1 lane standard, or 2 parallel outbound lanes for Contraflow)
          const lanes = cor.contraflowActive ? [-3.4, 3.4] : [0];
          const baseSpeed =
            cor.status === 'BOTTLENECK'
              ? 0.12
              : cor.status === 'CONGESTED'
              ? 0.18
              : cor.contraflowActive
              ? 0.34
              : 0.27;
          const particleCount = cor.status === 'BOTTLENECK' ? 14 : cor.contraflowActive ? 12 : 10;

          lanes.forEach((laneOffsetPx, laneIdx) => {
            for (let p = 0; p < particleCount; p++) {
              let rawU = ((p / particleCount) + (prefersReducedMotion ? 0 : phase * baseSpeed + cIdx * 0.13 + laneIdx * 0.05)) % 1;

              // Non-linear bottleneck compression warp: vehicles bunch up approaching t=0.48 choke point
              if (cor.status === 'BOTTLENECK') {
                if (rawU < 0.56) {
                  // Compress into upstream queue zone (0.20..0.52)
                  rawU = rawU * 0.86 + 0.04 * Math.sin(rawU * Math.PI * 2);
                } else {
                  // Accelerate past choke point toward shelter
                  rawU = 0.52 + ((rawU - 0.56) / 0.44) * 0.48;
                }
              }

              const sample = samplePointAlongPolyline(pts, rawU);
              const nx = -sample.dy;
              const ny = sample.dx;
              const px = sample.x + nx * laneOffsetPx;
              const py = sample.y + ny * laneOffsetPx;
              const ang = Math.atan2(sample.dy, sample.dx);

              const inChokeZone = cor.status === 'BOTTLENECK' && rawU >= 0.28 && rawU <= 0.54;
              const sizeScale = isSelected ? 1.22 : 1.0;

              ctx.save();
              ctx.translate(px, py);
              ctx.rotate(ang);

              // Subtle trailing motion streak
              const grad = ctx.createLinearGradient(-11 * sizeScale, 0, 5 * sizeScale, 0);
              grad.addColorStop(0, 'rgba(255,255,255,0)');
              grad.addColorStop(1, inChokeZone ? '#f97316' : particleColor);
              ctx.strokeStyle = grad;
              ctx.lineWidth = 2.1 * sizeScale;
              ctx.beginPath();
              ctx.moveTo(-10 * sizeScale, 0);
              ctx.lineTo(1.5 * sizeScale, 0);
              ctx.stroke();

              // Directional vehicle chevron head
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.moveTo(5.2 * sizeScale, 0);
              ctx.lineTo(-1.8 * sizeScale, 2.4 * sizeScale);
              ctx.lineTo(-0.6 * sizeScale, 0);
              ctx.lineTo(-1.8 * sizeScale, -2.4 * sizeScale);
              ctx.closePath();
              ctx.fill();

              ctx.restore();
            }
          });
        });
      }

      ctx.restore();
    };

    const handleRedrawNow = () => drawOverlay(performance.now());
    map.on('move', handleRedrawNow);
    map.on('zoom', handleRedrawNow);
    map.on('resize', handleRedrawNow);

    const shouldAnimate = (trafficFlowEnabled || corridorRadarEnabled) && !prefersReducedMotion;
    if (shouldAnimate) {
      const tick = (now: number) => {
        drawOverlay(now);
        evacRafRef.current = window.requestAnimationFrame(tick);
      };
      evacRafRef.current = window.requestAnimationFrame(tick);
    } else {
      drawOverlay(performance.now());
    }

    return () => {
      map.off('move', handleRedrawNow);
      map.off('zoom', handleRedrawNow);
      map.off('resize', handleRedrawNow);
      if (evacRafRef.current !== null) {
        window.cancelAnimationFrame(evacRafRef.current);
        evacRafRef.current = null;
      }
    };
  }, [
    activeSubSection,
    station.lat,
    station.lon,
    darkMode,
    evacReport,
    corridorRadarOverlay,
    trafficFlowEnabled,
    corridorRadarEnabled,
    corridorRadarScope,
    selectedCorridor.id,
  ]);

  // Render color-coded station temp tags, offshore marine buoy markers, & clicked coordinate pin
  useEffect(() => {
    const group = markerLayerRef.current;
    if (!group) return;
    group.clearLayers();

    allStations.forEach((st) => {
      const stObs = MeteorologicalApiService.getCurrentObservation(st.id);
      const tVal = Math.round(unit === 'metric' ? stObs.temperatureC : (stObs.temperatureC * 9) / 5 + 32);
      const badgeBg =
        stObs.temperatureC <= 10
          ? '#475569'
          : stObs.temperatureC <= 18
          ? '#0284c7'
          : stObs.temperatureC <= 24
          ? '#eab308'
          : '#f97316';
      const txtColor = stObs.temperatureC > 18 && stObs.temperatureC <= 24 ? '#0f172a' : '#ffffff';

      const icon = L.divIcon({
        className: 'ops-station-tag',
        html: `<div style="display:inline-flex;align-items:center;border-radius:4px;overflow:hidden;box-shadow:0 2px 6px rgba(0,0,0,0.45);font-family:sans-serif;font-size:10px;border:1px solid ${
          st.id === station.id ? '#fff' : 'rgba(255,255,255,0.25)'
        };">
          <span style="padding:2px 5px;background:${badgeBg};color:${txtColor};font-weight:700;">${tVal}</span>
          <span style="padding:2px 6px;background:rgba(15,23,42,0.88);color:#f8fafc;white-space:nowrap;">${escapeHtml(st.city)}</span>
        </div>`,
        iconSize: [110, 22],
        iconAnchor: [55, 11],
      });

      L.marker([st.lat, st.lon], { icon })
        .on('click', () => onSelectStation(st))
        .addTo(group);
    });

    if (showBuoysOnMap) {
      marineReport.buoys.forEach((buoy) => {
        const waveText = unit === 'metric' ? `${buoy.significantWaveHeightM.toFixed(1)}m` : `${(buoy.significantWaveHeightM * 3.28).toFixed(0)}ft`;
        const statusColor =
          buoy.status === 'GALE_WAVE'
            ? '#f43f5e'
            : buoy.status === 'HIGH_SURF'
            ? '#f59e0b'
            : buoy.status === 'SMALL_CRAFT'
            ? '#eab308'
            : '#06b6d4';

        const buoyIcon = L.divIcon({
          className: 'ops-buoy-tag',
          html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:4px;background:rgba(8,19,36,0.92);border:1px solid ${statusColor};color:#e2e8f0;font-family:monospace;font-size:10px;box-shadow:0 2px 6px rgba(0,0,0,0.5);white-space:nowrap;">
            <span style="color:${statusColor};font-weight:700;">▲ ${escapeHtml(buoy.id.split('-')[1] || buoy.id)}</span>
            <span style="color:#fff;font-weight:700;">${escapeHtml(waveText)}</span>
          </div>`,
          iconSize: [96, 20],
          iconAnchor: [48, 10],
        });

        L.marker([buoy.lat, buoy.lon], { icon: buoyIcon })
          .on('click', () => {
            setSelectedBuoyId(buoy.id);
            setClickedCoordInfo({
              label: `Buoy ${buoy.id} (${buoy.basin})`,
              lat: buoy.lat,
              lon: buoy.lon,
              tempC: buoy.seaSurfaceTempC,
              feelsLikeC: buoy.seaSurfaceTempC,
              precipMm: 0,
              windMs: Number((buoy.windSpeedKt * 0.5144).toFixed(2)),
              windDirDeg: buoy.windDirDeg,
              humidityPct: 84,
              cloudsPct: 40,
              pressureHpa: buoy.barometricPressureHpa,
            });
            setShowHudCard(true);
          })
          .addTo(group);
      });
    }

    if (clickedCoordInfo) {
      L.circleMarker([clickedCoordInfo.lat, clickedCoordInfo.lon], {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#f97316',
        fillOpacity: 1,
      }).addTo(group);
    }
  }, [allStations, station.id, unit, clickedCoordInfo, onSelectStation, showBuoysOnMap, marineReport.buoys]);

  // Trigger map size invalidation when sidebars/fullscreen change
  useEffect(() => {
    const t = setTimeout(() => mapRef.current?.invalidateSize(), 150);
    return () => clearTimeout(t);
  }, [isLeftCollapsed, isRightCollapsed, isMapExpanded, activeSubSection]);

  // Handlers
  const handleExportEvacuationKml = () => {
    const kml = exportEvacuationPlanToKml(evacReport, station.city);
    triggerTextDownload(
      `Evacuation_Routes_and_Bottlenecks_${station.icao}_${new Date().toISOString().slice(0, 10)}.kml`,
      kml,
      'application/vnd.google-earth.kml+xml;charset=utf-8'
    );
    setEvacFeedback(`Exported KML file for GPS units (${station.icao})`);
    setTimeout(() => setEvacFeedback(null), 3200);
  };

  const handleInlineMapSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = inlineSearch.trim();
    if (!q) {
      onOpenSearchModal('');
      return;
    }
    const matches = await UniversalGeocodingService.searchLocations(q);
    if (matches.length > 0 && mapRef.current) {
      const m = matches[0];
      safeFlyTo(mapRef.current, m.lat, m.lon, 8, { duration: 1 });
      setClickedCoordInfo({
        label: `${m.name}, ${m.country}`,
        lat: m.lat,
        lon: m.lon,
        tempC: Math.round((26 - Math.abs(m.lat) * 0.35) * 10) / 10,
        feelsLikeC: Math.round((24 - Math.abs(m.lat) * 0.35) * 10) / 10,
        precipMm: 0.4,
        windMs: 4.2,
        windDirDeg: 115,
        humidityPct: 62,
        cloudsPct: 38,
        pressureHpa: 1015,
      });
    } else {
      onOpenSearchModal(q);
    }
  };

  const handleAddTrigger = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(newTrgVal);
    if (Number.isNaN(val)) return;
    const rule: WeatherTriggerRule = {
      id: `TRG-${Math.floor(100 + Math.random() * 899)}`,
      name: newTrgName.trim() || `${newTrgMetric} ${newTrgOp} ${val}`,
      metric: newTrgMetric,
      operator: newTrgOp,
      threshold: val,
      enabled: true,
    };
    setTriggers((prev) => [rule, ...prev]);
    setNewTrgName('');
    setCustomEvents((prev) => [
      {
        id: `EVT-${Date.now()}`,
        type: 'Trigger Event',
        dateLabel: 'Today',
        timeLabel: new Date().toISOString().slice(11, 16),
        title: `Rule Armed: ${rule.name}`,
        detail: `${station.city} (${station.icao}) monitoring active`,
      },
      ...prev,
    ]);
  };

  const handleAddCase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCaseTitle.trim()) return;
    const c: WeatherCaseItem = {
      id: `CASE-${Math.floor(409 + Math.random() * 590)}`,
      title: newCaseTitle.trim(),
      stationIcao: station.icao,
      severity: newCaseSeverity,
      status: 'Open',
      createdAt: `Today · ${new Date().toISOString().slice(11, 16)} UTC`,
      summary: newCaseSummary.trim() || `Operational weather case logged for ${station.city}.`,
    };
    setCases((prev) => [c, ...prev]);
    setNewCaseTitle('');
    setNewCaseSummary('');
  };

  const handleCycleCaseStatus = (id: string) => {
    setCases((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              status:
                c.status === 'Open'
                  ? 'Investigating'
                  : c.status === 'Investigating'
                  ? 'Resolved'
                  : 'Open',
            }
          : c
      )
    );
  };

  const handleLogBuoyCase = (buoy: MarineBuoyStation) => {
    const newCase: WeatherCaseItem = {
      id: `CASE-${Math.floor(409 + Math.random() * 590)}`,
      title: `Marine Wave Advisory · ${buoy.id} (${buoy.basin})`,
      stationIcao: station.icao,
      severity: buoy.status === 'GALE_WAVE' ? 'High' : buoy.status === 'HIGH_SURF' ? 'Medium' : 'Low',
      status: 'Open',
      createdAt: `Today · ${new Date().toISOString().slice(11, 16)} UTC`,
      summary: `Hs ${buoy.significantWaveHeightM}m (Hmax ${buoy.maxWaveHeightM}m), Tp ${buoy.dominantWavePeriodSec}s @ ${buoy.meanWaveDirectionDeg}°, SST ${buoy.seaSurfaceTempC}°C, Wind ${buoy.windSpeedKt}G${buoy.windGustKt} kt.`,
    };
    setCases((prev) => [newCase, ...prev]);
    setCustomEvents((prev) => [
      {
        id: `EVT-BUOY-${Date.now()}`,
        type: 'Case',
        dateLabel: 'Today',
        timeLabel: new Date().toISOString().slice(11, 16),
        title: `Logged Marine Case: ${buoy.id}`,
        detail: `${buoy.basin} · Hs ${buoy.significantWaveHeightM}m @ ${buoy.dominantWavePeriodSec}s`,
        stationIcao: station.icao,
      },
      ...prev,
    ]);
    setBuoyCaseLoggedId(buoy.id);
    setTimeout(() => setBuoyCaseLoggedId((prev) => (prev === buoy.id ? null : prev)), 2500);
  };

  const handleToggleChecklist = (id: string) => {
    const utcNow = `${new Date().toISOString().slice(11, 16)} UTC`;
    setSopChecklist((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              completed: !item.completed,
              updatedAt: !item.completed ? utcNow : undefined,
            }
          : item
      )
    );
  };

  const handleResetChecklist = () => {
    setSopChecklist((prev) =>
      prev.map((item) => ({ ...item, completed: false, updatedAt: undefined }))
    );
  };

  const handleDispatchBulletin = (e: React.FormEvent) => {
    e.preventDefault();
    const note = dispatchNote.trim();
    if (!note) return;
    const utcNow = new Date().toISOString().slice(11, 16);
    const entry: ShiftHandoverEntry = {
      id: `LOG-${Math.floor(205 + Math.random() * 790)}`,
      shiftWindow,
      officer: shiftOfficer.trim() || 'Duty Forecaster',
      priority: dispatchPriority,
      stationIcao: station.icao,
      message: note,
      timestampUtc: `Today · ${utcNow} UTC`,
    };
    setShiftLogs((prev) => [entry, ...prev]);
    setCustomEvents((prev) => [
      {
        id: `EVT-DISP-${Date.now()}`,
        type: dispatchPriority === 'Priority' ? 'Alert' : 'Report',
        dateLabel: 'Today',
        timeLabel: utcNow,
        title: `Ops Dispatch (${dispatchPriority}) · ${station.icao}`,
        detail: `${entry.officer}: ${note}`,
        stationIcao: station.icao,
      },
      ...prev,
    ]);

    if (dispatchCreateCase) {
      const c: WeatherCaseItem = {
        id: `CASE-${Math.floor(409 + Math.random() * 590)}`,
        title: `Shift Dispatch · ${station.icao} (${dispatchPriority})`,
        stationIcao: station.icao,
        severity: dispatchPriority === 'Priority' ? 'High' : dispatchPriority === 'Advisory' ? 'Medium' : 'Low',
        status: 'Open',
        createdAt: `Today · ${utcNow} UTC`,
        summary: note,
      };
      setCases((prev) => [c, ...prev]);
    }

    setDispatchNote('');
    setDispatchCreateCase(false);
    setDispatchFeedback(`Dispatched ${dispatchPriority} advisory for ${station.icao} (${utcNow} UTC)`);
    window.setTimeout(() => setDispatchFeedback(null), 3200);
  };

  const buildShiftHandoverText = () => {
    const firedList = evaluatedTriggers.filter((t) => t.fired);
    const openCasesList = cases.filter((c) => c.status !== 'Resolved');
    const lines = [
      `WEATHER OPS DESK — SHIFT HANDOVER BRIEFING`,
      `Generated: ${new Date().toISOString()}`,
      `Active Station: ${station.city}, ${station.country} (${station.icao} / WMO ${station.wmoId})`,
      `Operational Posture: ${opsReadiness.posture} | SOP Readiness: ${opsReadiness.completedSop}/${opsReadiness.totalSop} (${opsReadiness.checklistPct}%)`,
      `Surface Telemetry: ${formatTemp(obs.temperatureC, unit)} | ${obs.conditionText} | Wind ${(obs.windSpeedKmh / 3.6).toFixed(1)} m/s @ ${obs.windDirectionDeg}° | Rain ${obs.precipRateMmH} mm/h | QNH ${obs.pressureHpa} hPa`,
      `Offshore Marine Network: Max Hs ${formatWaveHeight(marineReport.maxHsM)} | Peak Hmax ${formatWaveHeight(marineReport.peakHmaxM)} | ${marineReport.advisoryCount} Marine Advisory`,
      ``,
      `ACTIVE TRIGGER BREACHES (${firedList.length}):`,
      ...(firedList.length > 0
        ? firedList.map((t) => `- ${t.name} [Observed ${t.curVal} ${t.operator} ${t.threshold}]`)
        : [`- None active at ${station.icao}`]),
      ``,
      `OPEN INCIDENT CASES (${openCasesList.length}):`,
      ...(openCasesList.length > 0
        ? openCasesList.map((c) => `- ${c.id} [${c.severity} / ${c.status}] ${c.stationIcao}: ${c.title}`)
        : [`- No open incident cases`]),
      ``,
      `RECENT SHIFT DISPATCH LOG:`,
      ...shiftLogs.slice(0, 5).map((l) => `- [${l.timestampUtc} | ${l.shiftWindow}] ${l.officer} (${l.stationIcao} · ${l.priority}): ${l.message}`),
    ];
    return lines.join('\n');
  };

  const handleCopyShiftSummary = async () => {
    const txt = buildShiftHandoverText();
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2200);
    } catch {
      triggerTextDownload(`Ops_Shift_Handover_${station.icao}.txt`, txt, 'text/plain;charset=utf-8');
    }
  };

  const handleDownloadShiftSummary = () => {
    triggerTextDownload(
      `Ops_Shift_Handover_${station.icao}_${new Date().toISOString().slice(0, 10)}.txt`,
      buildShiftHandoverText(),
      'text/plain;charset=utf-8'
    );
  };

  const handleLogCaseFromInspection = () => {
    const utcNow = new Date().toISOString().slice(11, 16);
    const windKmh = Math.round(inspected.windMs * 3.6);
    const newCase: WeatherCaseItem = {
      id: `CASE-${Math.floor(409 + Math.random() * 590)}`,
      title: `Field Inspection · ${inspected.label}`,
      stationIcao: station.icao,
      severity: inspected.precipMm >= 4 || windKmh >= 35 ? 'High' : inspected.precipMm >= 1 || windKmh >= 22 ? 'Medium' : 'Low',
      status: 'Open',
      createdAt: `Today · ${utcNow} UTC`,
      summary: `${formatTemp(inspected.tempC, unit)}, Wind ${inspected.windMs} m/s @ ${inspected.windDirDeg}°, Precip ${inspected.precipMm} mm, QNH ${inspected.pressureHpa} hPa (${inspected.lat.toFixed(2)}°, ${inspected.lon.toFixed(2)}°).`,
    };
    setCases((prev) => [newCase, ...prev]);
    setCustomEvents((prev) => [
      {
        id: `EVT-HUD-${Date.now()}`,
        type: 'Case',
        dateLabel: 'Today',
        timeLabel: utcNow,
        title: `Case Logged: ${inspected.label}`,
        detail: `${newCase.id} · ${inspected.windMs} m/s, ${inspected.precipMm} mm`,
        stationIcao: station.icao,
      },
      ...prev,
    ]);
    setHudActionFeedback(`Logged ${newCase.id}`);
    window.setTimeout(() => setHudActionFeedback(null), 2200);
  };

  const handleArmTriggerFromInspection = () => {
    const utcNow = new Date().toISOString().slice(11, 16);
    const isRain = inspected.precipMm >= 0.5;
    const threshold = isRain
      ? Number(Math.max(0.5, inspected.precipMm).toFixed(1))
      : Math.max(15, Math.round(inspected.windMs * 3.6));
    const metric: WeatherTriggerRule['metric'] = isRain ? 'precipRateMmH' : 'windSpeedKmh';
    const rule: WeatherTriggerRule = {
      id: `TRG-${Math.floor(100 + Math.random() * 899)}`,
      name: isRain
        ? `Pin Rain Watch (> ${threshold} mm/h)`
        : `Pin Wind Watch (> ${threshold} km/h)`,
      metric,
      operator: '>',
      threshold,
      enabled: true,
    };
    setTriggers((prev) => [rule, ...prev]);
    setCustomEvents((prev) => [
      {
        id: `EVT-TRG-${Date.now()}`,
        type: 'Trigger Event',
        dateLabel: 'Today',
        timeLabel: utcNow,
        title: `Rule Armed: ${rule.name}`,
        detail: `Calibrated from ${inspected.label}`,
        stationIcao: station.icao,
      },
      ...prev,
    ]);
    setHudActionFeedback(`Armed ${rule.id}`);
    window.setTimeout(() => setHudActionFeedback(null), 2200);
  };

  const handleEscalateTriggerToCase = (rule: WeatherTriggerRule & { curVal: number }) => {
    const utcNow = new Date().toISOString().slice(11, 16);
    const newCase: WeatherCaseItem = {
      id: `CASE-${Math.floor(409 + Math.random() * 590)}`,
      title: `Trigger Escalation · ${rule.name}`,
      stationIcao: station.icao,
      severity: 'High',
      status: 'Investigating',
      createdAt: `Today · ${utcNow} UTC`,
      summary: `Automated rule ${rule.id} breached at ${station.city} (${station.icao}): observed ${rule.curVal} ${rule.operator} ${rule.threshold}.`,
    };
    setCases((prev) => [newCase, ...prev]);
    setCustomEvents((prev) => [
      {
        id: `EVT-ESC-${Date.now()}`,
        type: 'Case',
        dateLabel: 'Today',
        timeLabel: utcNow,
        title: `Escalated ${rule.id} → ${newCase.id}`,
        detail: `${station.icao}: ${rule.name}`,
        stationIcao: station.icao,
      },
      ...prev,
    ]);
    setActiveSubSection('cases');
  };

  const runOpsDeskQuery = (rawQuery: string) => {
    const q = rawQuery.trim().toLowerCase();
    const fired = evaluatedTriggers.filter((t) => t.fired);
    if (q.includes('status') || q.includes('readiness') || q.includes('go') || q.includes('hold')) {
      setAskReply(
        `Ops Posture: ${opsReadiness.posture} · ${opsReadiness.holdStations} station(s) on HOLD, ${opsReadiness.firedCount} trigger(s) fired at ${station.icao}, ${opsReadiness.openCasesCount} open incident case(s), SOP checklist ${opsReadiness.checklistPct}% complete.`
      );
    } else if (q.includes('buoy') || q.includes('wave') || q.includes('marine') || q.includes('sea')) {
      setAskReply(
        `Marine Array (${marineReport.buoys.length} buoys): Max Hs ${formatWaveHeight(marineReport.maxHsM)}, Peak Hmax ${formatWaveHeight(marineReport.peakHmaxM)}, ${marineReport.advisoryCount} sea-state advisory active. Nearest: ${selectedBuoy.id} (${selectedBuoy.basin}) @ ${selectedBuoy.dominantWavePeriodSec}s.`
      );
    } else if (q.includes('trigger') || q.includes('rule') || q.includes('threshold')) {
      setAskReply(
        fired.length > 0
          ? `${fired.length} rule(s) currently TRIGGERED at ${station.icao}: ${fired.map((r) => `${r.name} (${r.curVal})`).join(' · ')}.`
          : `All ${evaluatedTriggers.filter((t) => t.enabled).length} armed trigger rules at ${station.icao} are currently within nominal limits.`
      );
    } else {
      setAskReply(
        `${station.city} (${station.icao}) [${opsReadiness.posture}]: ${formatTemp(obs.temperatureC, unit)}, ${obs.conditionText}. Wind ${(obs.windSpeedKmh / 3.6).toFixed(1)} m/s @ ${obs.windDirectionDeg}°, Rain ${obs.precipRateMmH} mm/h, QNH ${obs.pressureHpa} hPa. ${fired.length} trigger(s) active; ${opsReadiness.openCasesCount} open case(s).`
      );
    }
  };

  const handleToggleCorridorClosed = (corridorId: string) => {
    setClosedCorridorIds((prev) =>
      prev.includes(corridorId) ? prev.filter((id) => id !== corridorId) : [...prev, corridorId]
    );
  };

  const handleToggleContraflow = (corridorId: string) => {
    setContraflowCorridorIds((prev) =>
      prev.includes(corridorId) ? prev.filter((id) => id !== corridorId) : [...prev, corridorId]
    );
  };

  const handleIssueEvacuationOrder = (zone: EvacuationZoneRisk) => {
    const utcNow = new Date().toISOString().slice(11, 16);
    const cor = evacReport.corridors.find((c) => c.id === zone.recommendedCorridorId);
    const newCase: WeatherCaseItem = {
      id: `CASE-${Math.floor(409 + Math.random() * 590)}`,
      title: `Evacuation Routing · ${zone.name} (${zone.evacuationOrder})`,
      stationIcao: station.icao,
      severity: zone.riskTier === 'CRITICAL' ? 'High' : zone.riskTier === 'HIGH' ? 'Medium' : 'Low',
      status: 'Open',
      createdAt: `Today · ${utcNow} UTC`,
      summary: `Pop ${zone.population.toLocaleString()} · Hazard: ${zone.primaryHazard} · Egress via ${cor?.name || zone.recommendedCorridorId} (${zone.clearanceTimeMin} min clearance).`,
    };
    setCases((prev) => [newCase, ...prev]);
    setCustomEvents((prev) => [
      {
        id: `EVT-EVAC-${Date.now()}`,
        type: 'Alert',
        dateLabel: 'Today',
        timeLabel: utcNow,
        title: `Evac ${zone.evacuationOrder} · ${zone.sectorCode} (${station.icao})`,
        detail: `${zone.name} → ${cor?.name || zone.recommendedCorridorId} (${zone.clearanceTimeMin} min)`,
        stationIcao: station.icao,
      },
      ...prev,
    ]);
    setEvacFeedback(`Issued ${zone.evacuationOrder} routing order for ${zone.name} (${newCase.id})`);
    window.setTimeout(() => setEvacFeedback(null), 3200);
  };

  const handleDispatchCorridorAdvisory = (cor: EvacuationCorridorRoute) => {
    const utcNow = new Date().toISOString().slice(11, 16);
    const bn = evacReport.bottlenecks.find((b) => b.corridorId === cor.id);
    const altCor = evacReport.corridors.find((c) => c.id === cor.alternateCorridorId);
    setCustomEvents((prev) => [
      {
        id: `EVT-COR-${Date.now()}`,
        type: cor.status === 'CLOSED' || cor.status === 'BOTTLENECK' ? 'Alert' : 'Report',
        dateLabel: 'Today',
        timeLabel: utcNow,
        title: `Corridor ${cor.status} · ${cor.name}`,
        detail: `${bn?.name || cor.id}: +${cor.delayMin}m delay (V/C ${cor.volumeToCapacityRatio}). ${
          cor.status === 'CLOSED' || cor.status === 'BOTTLENECK'
            ? `Reroute via ${altCor?.name || cor.alternateCorridorId}.`
            : cor.contraflowActive
            ? 'Contraflow active.'
            : 'Monitoring flow.'
        }`,
        stationIcao: station.icao,
      },
      ...prev,
    ]);
    setEvacFeedback(`Dispatched corridor advisory for ${cor.name} to Activity Feed`);
    window.setTimeout(() => setEvacFeedback(null), 3000);
  };

  const handleExportEvacuationPlan = () => {
    const lines = [
      `REGIONAL EVACUATION RISK & BOTTLENECK ROUTING PLAN`,
      `Station: ${station.city}, ${station.country} (${station.icao}) | Scenario: ${evacReport.scenario}`,
      `Generated: ${new Date().toISOString()}`,
      `Overall Risk: ${evacReport.overallRiskScore}/100 (${evacReport.overallRiskTier}) | Pop Exposed: ${evacReport.populationAtRisk.toLocaleString()} | Est Clearance: ${evacReport.estimatedNetworkClearanceMin} min`,
      ``,
      `EVACUATION SECTORS:`,
      ...evacReport.zones.map(
        (z) =>
          `- ${z.sectorCode} ${z.name}: Score ${z.riskScore}/100 [${z.evacuationOrder}] | Pop ${z.population.toLocaleString()} | Route ${z.recommendedCorridorId} (${z.clearanceTimeMin} min) | Hazard: ${z.primaryHazard}`
      ),
      ``,
      `CORRIDOR BOTTLENECKS, CAPACITIES & RADAR EXPOSURE:`,
      ...evacReport.corridors.map((c) => {
        const rad = corridorRadarOverlay.byCorridor[c.id];
        return `- ${c.id} ${c.name}: ${c.status} | V/C ${c.volumeToCapacityRatio} | Travel ${c.weatherAdjustedTravelMin}m (+${c.delayMin}m) | Cap ${c.effectiveCapacityVehHr} veh/hr | Radar ${rad?.peakDbz ?? 15} dBZ (${rad?.precipRateMmH ?? 0} mm/h, ${rad?.coveragePct ?? 95}% cov) | Factor: ${c.bottleneckFactor}${c.contraflowActive ? ' [CONTRAFLOW ACTIVE]' : ''}`;
      }),
      ``,
      `ASSEMBLY SHELTERS:`,
      ...evacReport.shelters.map(
        (s) => `- ${s.name} (+${s.elevationM}m): ${s.remaining.toLocaleString()} / ${s.capacity.toLocaleString()} spots remaining`
      ),
    ];
    triggerTextDownload(
      `Evacuation_Routing_Plan_${station.icao}_${new Date().toISOString().slice(0, 10)}.txt`,
      lines.join('\n'),
      'text/plain;charset=utf-8'
    );
  };

  const handleAskQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!askInput.trim()) return;
    runOpsDeskQuery(askInput);
    setAskInput('');
  };

  // Unified aerospace dark-slate + cyan palette in dark mode, clean slate in light mode
  const shellBg = darkMode ? 'bg-[#070b14] text-slate-100' : 'bg-[#f3f5f8] text-slate-900';
  const panelBg = darkMode ? 'bg-[#0b1324] border-slate-800/90' : 'bg-white border-slate-200';
  const subSurface = darkMode ? 'bg-[#060a14] border-slate-800' : 'bg-slate-50 border-slate-200';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-500';
  const accentBtn = 'bg-cyan-600 hover:bg-cyan-500 text-white font-semibold';

  const layerScaleLegend: Record<OpsLayerType, { unit: string; gradient: string; min: string; max: string }> = {
    Precipitation: {
      unit: 'mm/h',
      gradient: 'from-emerald-400 via-yellow-400 via-orange-500 to-fuchsia-500',
      min: '0.5',
      max: '60',
    },
    Temperature: {
      unit: unit === 'metric' ? '°C' : '°F',
      gradient: 'from-sky-500 via-emerald-400 via-amber-400 to-rose-500',
      min: unit === 'metric' ? '-20' : '-4',
      max: unit === 'metric' ? '40' : '104',
    },
    Pressure: {
      unit: 'hPa',
      gradient: 'from-sky-500 via-cyan-400 to-amber-400',
      min: '975',
      max: '1040',
    },
    'Wind speed': {
      unit: 'm/s',
      gradient: 'from-cyan-400 via-emerald-400 to-pink-500',
      min: '0',
      max: '35',
    },
    Clouds: {
      unit: '%',
      gradient: 'from-slate-600 via-slate-300 to-white',
      min: '0',
      max: '100',
    },
  };

  const activeScale = layerScaleLegend[activeLayer];

  return (
    <div className={`flex-1 flex h-full min-h-0 overflow-hidden select-none transition-colors ${shellBg}`}>
      {/* ── 1. LEFT OPERATIONS SIDEBAR (Home, Cases, Reports, Triggers, User Guide, Ask, Dark Mode) ── */}
      <aside
        className={`hidden md:flex border-r flex-col justify-between transition-all shrink-0 ${panelBg} ${
          isLeftCollapsed ? 'w-14' : 'w-52'
        }`}
      >
        <div className="p-2.5 space-y-3 overflow-y-auto">
          {/* Header + Collapse Button */}
          <div className="flex items-center justify-between px-1.5 pt-1">
            {!isLeftCollapsed && (
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-full bg-cyan-500 text-slate-950 font-bold text-xs flex items-center justify-center shrink-0">
                  M
                </div>
                <span className="text-xs font-bold tracking-wide truncate">Weather Ops</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setIsLeftCollapsed((c) => !c)}
              className={`p-1 rounded hover:bg-slate-800/60 ${muted}`}
              title={isLeftCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            >
              {isLeftCollapsed ? <ChevronsRight className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1 text-xs">
            {(
              [
                { id: 'home', label: 'Home', icon: Home },
                {
                  id: 'dispatch',
                  label: 'Duty Dispatch',
                  icon: ClipboardList,
                  count: sopChecklist.filter((i) => !i.completed).length,
                },
                {
                  id: 'evacuation',
                  label: 'Evacuation',
                  icon: Route,
                  count: evacReport.activeBottlenecksCount,
                },
                { id: 'marine', label: 'Marine Buoys', icon: Anchor, count: marineReport.advisoryCount },
                { id: 'cases', label: 'Cases', icon: Briefcase, count: cases.filter((c) => c.status !== 'Resolved').length },
                { id: 'reports', label: 'Reports', icon: FileText, view: 'reports' as ViewMode },
                { id: 'triggers', label: 'Triggers', icon: ArrowUpDown, count: evaluatedTriggers.filter((t) => t.fired).length },
                { id: 'guide', label: 'User Guide', icon: BookOpen },
                { id: 'about', label: 'About Ops', icon: Info },
                { id: 'settings', label: 'Settings', icon: Settings, view: 'settings' as ViewMode },
              ] as const
            ).map((nav) => {
              const Icon = nav.icon;
              const isActive = !('view' in nav) && activeSubSection === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => {
                    if ('view' in nav && nav.view) {
                      onSwitchView(nav.view);
                    } else {
                      setActiveSubSection(nav.id as OpsSubSection);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition-colors ${
                    isActive
                      ? darkMode
                        ? 'bg-cyan-950/60 text-cyan-300 border border-cyan-500/40 font-semibold'
                        : 'bg-cyan-50 text-cyan-800 border border-cyan-300 font-semibold'
                      : `${muted} hover:bg-slate-800/40`
                  }`}
                  title={nav.label}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!isLeftCollapsed && <span className="truncate">{nav.label}</span>}
                  </div>
                  {!isLeftCollapsed && 'count' in nav && typeof nav.count === 'number' && nav.count > 0 && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-cyan-500/20 text-cyan-300 tabular-nums">
                      {nav.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Ask a Question CTA */}
          {!isLeftCollapsed && (
            <button
              type="button"
              onClick={() => setIsAskOpen(true)}
              className={`w-full py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-2 transition-colors shadow-sm ${accentBtn}`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Ask a question</span>
            </button>
          )}
        </div>

        {/* Bottom Dark/Light Mode Switch */}
        <div className="p-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
          {!isLeftCollapsed && (
            <div className="flex items-center gap-2 text-xs">
              {darkMode ? <Moon className="w-3.5 h-3.5 text-cyan-400" /> : <Sun className="w-3.5 h-3.5 text-amber-500" />}
              <span>{darkMode ? 'Dark mode' : 'Light mode'}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle Dark Mode"
            className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center ${
              darkMode ? 'bg-cyan-600 justify-end' : 'bg-slate-300 justify-start'
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-white shadow" />
          </button>
        </div>
      </aside>

      {/* ── 2. CENTER WORKSPACE CANVAS ── */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Top Station Dashboard Bar */}
        <div className={`px-3 sm:px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2.5 shrink-0 ${panelBg}`}>
          <div className="flex items-center gap-2 relative">
            <span className={`text-sm font-semibold ${muted}`}>Dashboard:</span>
            <button
              type="button"
              onClick={() => setIsStationDropOpen((o) => !o)}
              className="text-sm font-bold text-cyan-400 hover:underline flex items-center gap-1 py-1"
            >
              <span>{station.city}</span>
              <ChevronDown className="w-4 h-4" />
            </button>
            <span className={`text-xs font-mono hidden sm:inline tabular-nums ${muted}`}>
              ({station.icao} · {station.lat.toFixed(2)}°, {station.lon.toFixed(2)}°)
            </span>

            {isStationDropOpen && (
              <div className={`absolute left-0 sm:left-20 top-full mt-1.5 w-60 rounded-xl border shadow-2xl p-1 z-[500] text-xs ${panelBg}`}>
                {allStations.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      onSelectStation(st);
                      setIsStationDropOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-2 sm:py-1.5 rounded-lg flex items-center justify-between transition-colors ${
                      st.id === station.id
                        ? 'bg-cyan-600 text-white font-semibold'
                        : 'hover:bg-slate-800/60'
                    }`}
                  >
                    <span>{st.city}, {st.country}</span>
                    <span className="font-mono text-[10px] opacity-80">{st.icao}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs font-mono overflow-x-auto scrollbar-none max-w-full">
            <button
              type="button"
              onClick={() => setActiveSubSection('dispatch')}
              className={`px-2.5 py-1.5 sm:py-1 rounded border text-[11px] font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                opsReadiness.posture === 'HOLD'
                  ? 'bg-rose-500/15 border-rose-500/50 text-rose-400'
                  : opsReadiness.posture === 'CAUTION'
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                  : 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400'
              }`}
              title="Open Duty Ops Readiness & Shift Dispatch"
            >
              {opsReadiness.posture === 'GO' ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              <span>OPS: {opsReadiness.posture}</span>
            </button>

            {evaluatedTriggers.some((t) => t.fired) && (
              <button
                type="button"
                onClick={() => setActiveSubSection('triggers')}
                className="px-2.5 py-1.5 sm:py-1 rounded bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center gap-1.5 tabular-nums whitespace-nowrap shrink-0"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{evaluatedTriggers.filter((t) => t.fired).length} Triggered</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSubSection('home')}
              className={`px-2.5 py-1.5 sm:py-1 rounded border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                activeSubSection === 'home'
                  ? 'border-cyan-500 text-cyan-400'
                  : `${subSurface} ${muted}`
              }`}
            >
              Map &amp; Matrix
            </button>
            <button
              type="button"
              onClick={() => setActiveSubSection('dispatch')}
              className={`px-2.5 py-1.5 sm:py-1 rounded border text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeSubSection === 'dispatch'
                  ? 'border-cyan-500 text-cyan-300 bg-cyan-950/50'
                  : `${subSurface} ${muted}`
              }`}
            >
              <ClipboardList className="w-3 h-3" />
              <span>Shift &amp; Dispatch</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubSection('evacuation')}
              className={`px-2.5 py-1.5 sm:py-1 rounded border text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeSubSection === 'evacuation'
                  ? 'border-rose-400 text-rose-300 bg-rose-950/40'
                  : `${subSurface} ${muted}`
              }`}
            >
              <Route className="w-3 h-3" />
              <span>Evacuation</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubSection('marine')}
              className={`px-2.5 py-1.5 sm:py-1 rounded border text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeSubSection === 'marine'
                  ? 'border-cyan-400 text-cyan-300 bg-cyan-950/40'
                  : `${subSurface} ${muted}`
              }`}
            >
              <Anchor className="w-3 h-3" />
              <span>Marine Buoys</span>
            </button>
          </div>
        </div>

        {/* Mobile Quick-Nav Bar (visible < md where left sidebar is hidden) */}
        <div className={`md:hidden px-3 py-1.5 border-b flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0 text-[11px] ${panelBg}`}>
          {(
            [
              { id: 'cases', label: 'Cases', icon: Briefcase },
              { id: 'triggers', label: 'Triggers', icon: ArrowUpDown },
              { id: 'reports', label: 'Reports', icon: FileText, view: 'reports' as ViewMode },
              { id: 'guide', label: 'Guide', icon: BookOpen },
            ] as const
          ).map((nav) => {
            const Icon = nav.icon;
            const isActive = !('view' in nav) && activeSubSection === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => {
                  if ('view' in nav && nav.view) {
                    onSwitchView(nav.view);
                  } else {
                    setActiveSubSection(nav.id as OpsSubSection);
                  }
                }}
                className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'border-cyan-500 text-cyan-300 bg-cyan-950/40 font-semibold'
                    : `${subSurface} ${muted}`
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{nav.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setIsAskOpen(true)}
            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 ${accentBtn}`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Ask</span>
          </button>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 whitespace-nowrap shrink-0 ${subSurface} ${muted}`}
            aria-label="Toggle Dark Mode"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-cyan-400" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>

        {/* SUB-VIEW: HOME (INTERACTIVE 10-MIN MAP + HOURLY MATRIX) */}
        {activeSubSection === 'home' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-3 gap-3">
            {/* Map Section */}
            <div
              className={`relative rounded-xl border overflow-hidden shrink-0 transition-all ${panelBg} ${
                isMapExpanded ? 'h-[calc(100%-12px)] flex-1' : 'h-[360px] xl:h-[400px]'
              }`}
            >
              <div ref={mapContainerRef} className="w-full h-full z-0" />

              {/* Top-Center Floating Layer Bar */}
              <div className="absolute top-3 left-3 right-3 z-[420] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                <div className="flex flex-wrap items-center gap-1 bg-[#0b1324]/95 border border-slate-700/80 rounded-lg p-1 shadow-xl backdrop-blur pointer-events-auto">
                  {(
                    [
                      { key: 'Temperature', icon: Thermometer },
                      { key: 'Precipitation', icon: Droplets },
                      { key: 'Pressure', icon: ArrowUpDown },
                      { key: 'Wind speed', icon: Wind },
                      { key: 'Clouds', icon: Cloud },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = activeLayer === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setActiveLayer(item.key)}
                        className={`px-2.5 py-1 rounded-md text-[11px] flex items-center gap-1.5 transition-colors ${
                          active
                            ? 'bg-cyan-600/25 text-cyan-200 border border-cyan-500/60 font-semibold'
                            : 'text-slate-300 hover:bg-slate-800/70'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{item.key}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Fullscreen, Buoy Layer & Toggle HUD Card Buttons */}
                <div className="flex items-center gap-1.5 pointer-events-auto">
                  <button
                    type="button"
                    onClick={() => setShowBuoysOnMap((b) => !b)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono flex items-center gap-1.5 shadow-lg transition-colors whitespace-nowrap ${
                      showBuoysOnMap
                        ? 'bg-[#0b1f2e]/95 border-cyan-500/70 text-cyan-300 font-semibold'
                        : 'bg-[#0b1324]/95 border-slate-700/80 text-slate-300 hover:text-white'
                    }`}
                    title="Toggle Offshore Marine Buoy Markers on Map"
                  >
                    <Anchor className="w-3.5 h-3.5" />
                    <span>Buoys</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMapExpanded((e) => !e)}
                    className="p-2 rounded-lg bg-[#0b1324]/95 border border-slate-700/80 text-slate-200 hover:text-cyan-400 shadow-lg"
                    title={isMapExpanded ? 'Exit Expanded Map' : 'Expand Map'}
                  >
                    {isMapExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHudCard((v) => !v)}
                    className="p-2 rounded-lg bg-[#0b1324]/95 border border-slate-700/80 text-slate-200 hover:text-cyan-400 shadow-lg"
                    title="Toggle Inspection Telemetry Overlay"
                  >
                    {showHudCard ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Left Floating Map Search & Zoom Buttons */}
              <div className="absolute top-16 left-3 z-[420] space-y-2">
                <form
                  onSubmit={handleInlineMapSearch}
                  className="flex items-center gap-2 bg-[#0b1324]/95 border border-slate-700/80 rounded-lg px-2.5 py-1.5 w-48 sm:w-56 shadow-xl backdrop-blur"
                >
                  <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={inlineSearch}
                    onChange={(e) => setInlineSearch(e.target.value)}
                    placeholder="Name or zip code..."
                    className="bg-transparent border-none text-xs text-slate-100 placeholder-slate-400 outline-none flex-1 min-w-0"
                  />
                </form>

                <div className="flex flex-col gap-1 w-8">
                  <button
                    type="button"
                    onClick={() => mapRef.current?.zoomIn()}
                    className="w-8 h-8 rounded-lg bg-[#0b1324]/95 border border-slate-700/80 text-slate-200 hover:text-white flex items-center justify-center shadow-lg"
                    title="Zoom In"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => mapRef.current?.zoomOut()}
                    className="w-8 h-8 rounded-lg bg-[#0b1324]/95 border border-slate-700/80 text-slate-200 hover:text-white flex items-center justify-center shadow-lg"
                    title="Zoom Out"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClickedCoordInfo(null);
                      safeFlyTo(mapRef.current, station.lat, station.lon, 6);
                    }}
                    className="w-8 h-8 rounded-lg bg-[#0b1324]/95 border border-slate-700/80 text-slate-200 hover:text-cyan-400 flex items-center justify-center shadow-lg"
                    title="Reset to Active Station"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Floating Click-Coordinate Inspection Card (Right Side inside Map) */}
              {showHudCard && (
                <div className="absolute top-16 right-3 z-[420] w-60 bg-[#0b1324]/95 border border-slate-700/90 rounded-xl p-3.5 shadow-2xl backdrop-blur text-slate-100 space-y-2.5 hidden sm:block">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div>
                      <div className="text-2xl font-bold font-mono tabular-nums">
                        {formatTemp(inspected.tempC, unit)}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate max-w-36">{inspected.label}</div>
                    </div>
                    <Cloud className="w-7 h-7 text-slate-200 shrink-0" />
                  </div>

                  <div className="space-y-1.5 text-[11px] font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Feels like</span>
                      <span className="font-semibold">{formatTemp(inspected.feelsLikeC, unit)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Precipitation</span>
                      <span className="font-semibold">{inspected.precipMm} mm</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Wind speed</span>
                      <span className="font-semibold">{inspected.windMs} m/s</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Wind Direction</span>
                      <span className="font-semibold">{inspected.windDirDeg} deg</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Humidity</span>
                      <span className="font-semibold">{inspected.humidityPct} %</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Clouds</span>
                      <span className="font-semibold">{inspected.cloudsPct} %</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Pressure</span>
                      <span className="font-semibold">{inspected.pressureHpa} hPa</span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800 space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={handleLogCaseFromInspection}
                        className="px-2 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                        title="Create Incident Case from inspected telemetry"
                      >
                        <Briefcase className="w-3 h-3" />
                        <span>Log Case</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleArmTriggerFromInspection}
                        className="px-2 py-1 rounded border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap"
                        title="Arm threshold trigger calibrated to inspected pin"
                      >
                        <Zap className="w-3 h-3 text-cyan-400" />
                        <span>Arm Rule</span>
                      </button>
                    </div>
                    {hudActionFeedback && (
                      <div className="text-[10px] font-mono text-emerald-400 text-center">
                        {hudActionFeedback}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Bottom Floating Legend + 10-Minute Interval Time Scrubber */}
              <div className="absolute bottom-3 left-3 right-3 z-[420] space-y-1.5">
                {/* Continuous Layer Legend */}
                <div className="inline-flex items-center gap-2 bg-[#0b1324]/95 border border-slate-700/80 rounded-lg px-2.5 py-1 text-[10px] font-mono text-slate-200 shadow-lg">
                  <span className="tabular-nums">{activeScale.min}</span>
                  <div className={`w-28 h-1.5 rounded bg-gradient-to-r ${activeScale.gradient}`} />
                  <span className="tabular-nums">{activeScale.max} {activeScale.unit}</span>
                </div>

                {/* 10-Minute Interval Strip */}
                <div className="bg-[#0b1324]/95 border border-slate-700/80 rounded-xl px-2.5 py-1.5 flex items-center gap-2 shadow-xl backdrop-blur">
                  <button
                    type="button"
                    onClick={() => setIsTimelinePlaying((p) => !p)}
                    className={`px-2 py-1 rounded text-[11px] font-mono font-semibold flex items-center gap-1 transition-colors shrink-0 ${
                      isTimelinePlaying
                        ? 'bg-cyan-600 text-white'
                        : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                    title={isTimelinePlaying ? 'Pause 10-Min Loop' : 'Play 10-Min Loop'}
                  >
                    {isTimelinePlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span className="hidden sm:inline">{isTimelinePlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsTimelinePlaying(false);
                      setSlotIdx((i) => Math.max(0, i - 1));
                    }}
                    className="p-1 rounded hover:bg-slate-800 text-slate-300"
                    title="Previous 10-Min Step"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <div className="flex-1 flex items-center justify-between gap-1 overflow-x-auto text-[11px] font-mono tabular-nums">
                    {TEN_MIN_SLOTS.map((slot, idx) => {
                      const active = idx === slotIdx;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => {
                            setIsTimelinePlaying(false);
                            setSlotIdx(idx);
                          }}
                          className={`px-2 py-0.5 rounded transition-colors shrink-0 ${
                            active
                              ? 'bg-cyan-600 text-white font-bold'
                              : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsTimelinePlaying(false);
                      setSlotIdx((i) => Math.min(TEN_MIN_SLOTS.length - 1, i + 1));
                    }}
                    className="p-1 rounded hover:bg-slate-800 text-slate-300"
                    title="Next 10-Min Step"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Hourly Telemetry Matrix Table */}
            {!isMapExpanded && (
              <div className={`rounded-xl border overflow-x-auto shrink-0 ${panelBg}`}>
                <table className="w-full text-xs font-mono border-collapse min-w-[680px]">
                  <thead>
                    <tr className={`border-b ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                      <th className="text-left py-2.5 px-3 font-sans font-semibold w-44">Hourly Parameter Matrix</th>
                      {hourly.slice(0, 8).map((h) => (
                        <th key={h.time} className="text-center py-2.5 px-2 tabular-nums font-semibold">
                          {h.time}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50 tabular-nums">
                    <tr>
                      <td className={`py-2.5 px-3 font-sans flex items-center gap-2 ${muted}`}>
                        <Cloud className="w-3.5 h-3.5" />
                        <span>Weather</span>
                      </td>
                      {hourly.slice(0, 8).map((h, i) => {
                        const c = h.condition.toLowerCase();
                        const Icon = c.includes('thunder') || c.includes('hail')
                          ? CloudLightning
                          : c.includes('rain') || c.includes('shower')
                          ? CloudRain
                          : c.includes('cloud') || c.includes('cumulus')
                          ? CloudSun
                          : Sun;
                        return (
                          <td key={h.time + i} className="text-center py-2 px-2">
                            <Icon className="w-4 h-4 mx-auto text-cyan-400" />
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className={`py-2.5 px-3 font-sans flex items-center gap-2 ${muted}`}>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Alert / Trigger</span>
                      </td>
                      {hourly.slice(0, 8).map((h, i) => {
                        const hasTrig = h.popPercent >= 70 || h.windSpeedKmh >= 28;
                        return (
                          <td key={h.time + i} className="text-center py-2 px-2">
                            {hasTrig ? (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 text-[10px] font-bold">
                                WARN
                              </span>
                            ) : (
                              <span className={muted}>-</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className={`py-2.5 px-3 font-sans flex items-center gap-2 ${muted}`}>
                        <Thermometer className="w-3.5 h-3.5" />
                        <span>Temp ({unit === 'metric' ? '°C' : '°F'})</span>
                      </td>
                      {hourly.slice(0, 8).map((h, i) => (
                        <td key={h.time + i} className="text-center py-2 px-2 font-semibold">
                          {Math.round(unit === 'metric' ? h.tempC : (h.tempC * 9) / 5 + 32)}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className={`py-2.5 px-3 font-sans flex items-center gap-2 ${muted}`}>
                        <Droplets className="w-3.5 h-3.5" />
                        <span>Relative Humidity %</span>
                      </td>
                      {hourly.slice(0, 8).map((h, i) => (
                        <td key={h.time + i} className="text-center py-2 px-2">
                          {h.humidity}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className={`py-2.5 px-3 font-sans flex items-center gap-2 ${muted}`}>
                        <Wind className="w-3.5 h-3.5" />
                        <span>Wind ({unit === 'metric' ? 'km/h' : 'mph'})</span>
                      </td>
                      {hourly.slice(0, 8).map((h, i) => (
                        <td key={h.time + i} className="text-center py-2 px-2">
                          {Math.round(unit === 'metric' ? h.windSpeedKmh : h.windSpeedKmh * 0.621)} {h.windDirection}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className={`py-2.5 px-3 font-sans flex items-center gap-2 ${muted}`}>
                        <Gauge className="w-3.5 h-3.5" />
                        <span>Pressure (hPa)</span>
                      </td>
                      {hourly.slice(0, 8).map((h, i) => (
                        <td key={h.time + i} className="text-center py-2 px-2">
                          {h.pressureHpa}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            {/* Offshore Marine Buoy & Ocean Wave Height Telemetry Quick Feed */}
            {!isMapExpanded && (
              <div className={`rounded-xl border p-3 shrink-0 space-y-2.5 ${panelBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Waves className="w-4 h-4 text-cyan-400" />
                    <span className="text-xs font-bold">Offshore Marine Buoy &amp; Wave Height Feed</span>
                    <span className={`text-[11px] font-mono tabular-nums ${muted}`}>
                      · Max Hs {formatWaveHeight(marineReport.maxHsM)} · Peak Hmax {formatWaveHeight(marineReport.peakHmaxM)} · {marineReport.advisoryCount} Advisory
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSubSection('marine')}
                    className="px-2.5 py-1 rounded border border-cyan-500/40 bg-cyan-950/40 hover:bg-cyan-900/50 text-cyan-300 text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    Open Buoy Telemetry →
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {marineReport.buoys.slice(0, 3).map((buoy) => {
                    const statusTone =
                      buoy.status === 'GALE_WAVE'
                        ? 'text-rose-400'
                        : buoy.status === 'HIGH_SURF'
                        ? 'text-amber-400'
                        : buoy.status === 'SMALL_CRAFT'
                        ? 'text-yellow-400'
                        : 'text-emerald-400';
                    return (
                      <button
                        key={buoy.id}
                        type="button"
                        onClick={() => {
                          setSelectedBuoyId(buoy.id);
                          setActiveSubSection('marine');
                        }}
                        className={`text-left p-2.5 rounded-lg border transition-colors hover:border-cyan-500/60 ${subSurface}`}
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className="font-bold text-cyan-300 truncate">{buoy.id}</span>
                          <span className={`font-semibold text-[10px] whitespace-nowrap ${statusTone}`}>
                            {buoy.seaStateLabel} (WMO {buoy.seaStateWmo})
                          </span>
                        </div>
                        <div className={`text-[11px] truncate mt-0.5 ${muted}`}>{buoy.basin}</div>
                        <div className="grid grid-cols-3 gap-2 mt-2 font-mono text-[11px] tabular-nums">
                          <div>
                            <span className={`text-[9px] block ${muted}`}>Hs / Hmax</span>
                            <span className="font-bold">{formatWaveHeight(buoy.significantWaveHeightM)}</span>
                          </div>
                          <div>
                            <span className={`text-[9px] block ${muted}`}>PERIOD</span>
                            <span className="font-semibold">{buoy.dominantWavePeriodSec}s · {buoy.meanWaveDirectionDeg}°</span>
                          </div>
                          <div>
                            <span className={`text-[9px] block ${muted}`}>SST / WIND</span>
                            <span className="font-semibold">{formatTemp(buoy.seaSurfaceTempC, unit)} · {buoy.windSpeedKt}kt</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-VIEW: DUTY SHIFT DISPATCH, SOP CHECKLIST & MULTI-STATION WATCHBOARD */}
        {activeSubSection === 'dispatch' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Header & Handover Export Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <ClipboardList className="w-5 h-5 text-cyan-400" />
                  Duty Ops Readiness &amp; Shift Dispatch Console
                </h2>
                <p className={`text-xs ${muted}`}>
                  Monitor multi-station threshold breaches, complete shift SOP verification, and dispatch operational handover briefings.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyShiftSummary}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold flex items-center gap-1.5 whitespace-nowrap ${subSurface}`}
                >
                  <Copy className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{copiedSummary ? 'Copied Briefing' : 'Copy Handover'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadShiftSummary}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono flex items-center gap-1.5 whitespace-nowrap ${accentBtn}`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export .TXT</span>
                </button>
              </div>
            </div>

            {/* 4-Column Ops Readiness KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>OPERATIONAL POSTURE</div>
                <div
                  className={`text-2xl font-bold mt-1 ${
                    opsReadiness.posture === 'HOLD'
                      ? 'text-rose-400'
                      : opsReadiness.posture === 'CAUTION'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {opsReadiness.posture}
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>
                  {opsReadiness.holdStations} station HOLD · {station.icao} focus
                </div>
              </div>
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>ACTIVE TRIGGER BREACHES</div>
                <div className={`text-2xl font-bold mt-1 ${opsReadiness.firedCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {opsReadiness.firedCount} / {evaluatedTriggers.filter((t) => t.enabled).length}
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>Evaluated live at {station.icao}</div>
              </div>
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>DUTY SOP COMPLETION</div>
                <div className="text-2xl font-bold text-cyan-400 mt-1">{opsReadiness.checklistPct}%</div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>
                  {opsReadiness.completedSop} of {opsReadiness.totalSop} steps signed
                </div>
              </div>
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>OPEN INCIDENT CASES</div>
                <div className={`text-2xl font-bold mt-1 ${opsReadiness.highOpenCases > 0 ? 'text-rose-400' : ''}`}>
                  {opsReadiness.openCasesCount} Open
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>{opsReadiness.highOpenCases} High priority</div>
              </div>
            </div>

            {/* 2-Column Interactive Ops Console */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Left Column: Multi-Station Watchboard + Duty SOP Checklist */}
              <div className="xl:col-span-7 space-y-4">
                {/* Multi-Station Network Readiness Watchboard */}
                <div className={`rounded-xl border overflow-x-auto ${panelBg}`}>
                  <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                    <div className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-cyan-400" />
                      <span className="text-xs font-bold">Multi-Station Ops Watchboard</span>
                    </div>
                    <span className={`text-[11px] font-mono ${muted}`}>
                      {stationWatchboard.length} stations monitored
                    </span>
                  </div>
                  <table className="w-full text-xs font-mono border-collapse min-w-[600px] tabular-nums">
                    <thead>
                      <tr className={`border-b text-[10px] ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                        <th className="text-left py-2 px-3 font-semibold">Station</th>
                        <th className="text-right py-2 px-3 font-semibold">Temp</th>
                        <th className="text-right py-2 px-3 font-semibold">Wind</th>
                        <th className="text-right py-2 px-3 font-semibold">Rain</th>
                        <th className="text-right py-2 px-3 font-semibold">QNH</th>
                        <th className="text-center py-2 px-3 font-semibold">Breaches</th>
                        <th className="text-right py-2 px-3 font-semibold">Posture</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {stationWatchboard.map((row) => {
                        const isActiveSt = row.station.id === station.id;
                        const postureStyle =
                          row.posture === 'HOLD'
                            ? 'text-rose-400 bg-rose-500/15 border-rose-500/40'
                            : row.posture === 'CAUTION'
                            ? 'text-amber-400 bg-amber-500/15 border-amber-500/40'
                            : 'text-emerald-400 bg-emerald-500/15 border-emerald-500/40';
                        return (
                          <tr
                            key={row.station.id}
                            onClick={() => onSelectStation(row.station)}
                            className={`cursor-pointer transition-colors ${
                              isActiveSt
                                ? darkMode
                                  ? 'bg-cyan-950/35'
                                  : 'bg-cyan-50'
                                : darkMode
                                ? 'hover:bg-slate-800/40'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-2 px-3 font-sans">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-cyan-400">{row.station.icao}</span>
                                <span className="font-semibold truncate">{row.station.city}</span>
                              </div>
                            </td>
                            <td className="text-right py-2 px-3">{formatTemp(row.obs.temperatureC, unit)}</td>
                            <td className="text-right py-2 px-3">{(row.obs.windSpeedKmh / 3.6).toFixed(1)} m/s</td>
                            <td className="text-right py-2 px-3">{row.obs.precipRateMmH.toFixed(1)} mm/h</td>
                            <td className="text-right py-2 px-3">{row.obs.pressureHpa}</td>
                            <td className="text-center py-2 px-3">
                              {row.firedCount > 0 ? (
                                <span className="text-amber-400 font-bold">{row.firedCount} fired</span>
                              ) : (
                                <span className={muted}>0</span>
                              )}
                            </td>
                            <td className="text-right py-2 px-3">
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${postureStyle}`}>
                                {row.posture}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Interactive Duty SOP Checklist */}
                <div className={`rounded-xl border p-4 space-y-3 ${panelBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold flex items-center gap-2">
                        <CheckSquare className="w-4 h-4 text-cyan-400" />
                        Duty Forecaster SOP Verification
                      </h3>
                      <p className={`text-[11px] ${muted}`}>
                        Signed off steps persist across shift sessions.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetChecklist}
                      className={`px-2.5 py-1 rounded border text-[11px] font-mono flex items-center gap-1 whitespace-nowrap ${subSurface}`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>New Shift</span>
                    </button>
                  </div>

                  {/* Progress Bar */}
                  <div className={`w-full h-2 rounded-full overflow-hidden ${darkMode ? 'bg-slate-900' : 'bg-slate-200'}`}>
                    <div
                      className="h-full bg-cyan-500 transition-all"
                      style={{ width: `${opsReadiness.checklistPct}%` }}
                    />
                  </div>

                  <div className="space-y-2">
                    {sopChecklist.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleToggleChecklist(item.id)}
                        className={`w-full text-left p-2.5 rounded-lg border flex items-start justify-between gap-3 transition-colors ${subSurface}`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          {item.completed ? (
                            <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <Square className={`w-4 h-4 shrink-0 mt-0.5 ${muted}`} />
                          )}
                          <div className="min-w-0">
                            <div
                              className={`text-xs font-medium ${
                                item.completed ? `line-through ${muted}` : ''
                              }`}
                            >
                              {item.label}
                            </div>
                            <div className={`text-[10px] font-mono mt-0.5 flex items-center gap-2 ${muted}`}>
                              <span>{item.category}</span>
                              {item.critical && (
                                <span className="text-amber-400 font-semibold">· CRITICAL</span>
                              )}
                              {item.updatedAt && (
                                <span className="text-emerald-400">· Signed {item.updatedAt}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Column: Operational Bulletin Composer & Shift Handover Log */}
              <div className="xl:col-span-5 space-y-4">
                <form onSubmit={handleDispatchBulletin} className={`rounded-xl border p-4 space-y-3 ${panelBg}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold flex items-center gap-2">
                      <Send className="w-4 h-4 text-cyan-400" />
                      Dispatch Operational Bulletin ({station.icao})
                    </h3>
                    <span className={`text-[10px] font-mono ${muted}`}>Streams to Activity Feed</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className={`block text-[10px] font-mono uppercase mb-1 ${muted}`}>Duty Officer</label>
                      <input
                        type="text"
                        value={shiftOfficer}
                        onChange={(e) => setShiftOfficer(e.target.value)}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none ${subSurface}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-[10px] font-mono uppercase mb-1 ${muted}`}>Shift Window</label>
                      <select
                        value={shiftWindow}
                        onChange={(e) => setShiftWindow(e.target.value)}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none ${subSurface}`}
                      >
                        <option value="06:00–14:00 UTC">06:00–14:00 UTC (Day)</option>
                        <option value="14:00–22:00 UTC">14:00–22:00 UTC (Swing)</option>
                        <option value="22:00–06:00 UTC">22:00–06:00 UTC (Night)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono">
                      {(['Routine', 'Advisory', 'Priority'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setDispatchPriority(lvl)}
                          className={`px-2.5 py-1 rounded border transition-colors whitespace-nowrap ${
                            dispatchPriority === lvl
                              ? lvl === 'Priority'
                                ? 'bg-rose-500/20 border-rose-500/50 text-rose-400 font-bold'
                                : lvl === 'Advisory'
                                ? 'bg-amber-500/20 border-amber-500/50 text-amber-400 font-bold'
                                : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400 font-bold'
                              : `${subSurface} ${muted}`
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                    <label className={`flex items-center gap-1.5 text-[11px] cursor-pointer ${muted}`}>
                      <input
                        type="checkbox"
                        checked={dispatchCreateCase}
                        onChange={(e) => setDispatchCreateCase(e.target.checked)}
                      />
                      <span>Also log Case</span>
                    </label>
                  </div>

                  <textarea
                    rows={3}
                    value={dispatchNote}
                    onChange={(e) => setDispatchNote(e.target.value)}
                    placeholder={`Enter briefing note for ${station.city} (${station.icao})...`}
                    className={`w-full px-3 py-2 rounded-lg border text-xs outline-none resize-none ${subSurface}`}
                  />

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-emerald-400 truncate">
                      {dispatchFeedback || ''}
                    </span>
                    <button
                      type="submit"
                      className={`px-3.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 ${accentBtn}`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Dispatch Bulletin</span>
                    </button>
                  </div>
                </form>

                {/* Shift Handover Log */}
                <div className={`rounded-xl border p-4 space-y-2.5 ${panelBg}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold">Shift Handover Log ({shiftLogs.length})</h3>
                    <span className={`text-[10px] font-mono ${muted}`}>Persisted locally</span>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {shiftLogs.map((entry) => (
                      <div key={entry.id} className={`rounded-lg border p-2.5 space-y-1 text-xs ${subSurface}`}>
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                          <span
                            className={`font-bold ${
                              entry.priority === 'Priority'
                                ? 'text-rose-400'
                                : entry.priority === 'Advisory'
                                ? 'text-amber-400'
                                : 'text-emerald-400'
                            }`}
                          >
                            {entry.priority.toUpperCase()} · {entry.stationIcao}
                          </span>
                          <span className={`tabular-nums ${muted}`}>{entry.timestampUtc}</span>
                        </div>
                        <p className="text-xs leading-relaxed">{entry.message}</p>
                        <div className={`text-[10px] font-mono ${muted}`}>
                          {entry.officer} · {entry.shiftWindow}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB-VIEW: REGIONAL EVACUATION RISK ASSESSMENT & BOTTLENECK ROUTING */}
        {activeSubSection === 'evacuation' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Header & Stress-Test Scenario Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <Route className="w-5 h-5 text-rose-400" />
                  Regional Evacuation Risk &amp; Bottleneck Routing
                </h2>
                <p className={`text-xs ${muted}`}>
                  Real-time sector hazard exposure, Bureau of Public Roads (BPR) corridor congestion modeling, and contraflow rerouting for {station.city} ({station.icao}).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className={`flex items-center p-0.5 rounded-lg border text-xs font-mono ${subSurface}`}>
                  {(
                    [
                      { id: 'LIVE', label: 'Live Weather' },
                      { id: 'FLASH_FLOOD', label: 'Flash Flood' },
                      { id: 'GALE_SURGE', label: 'Gale Surge' },
                      { id: 'BRIDGE_CLOSURE', label: 'Bridge Outage' },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setEvacScenario(sc.id)}
                      className={`px-2.5 py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                        evacScenario === sc.id
                          ? 'bg-cyan-600 text-white font-bold'
                          : muted
                      }`}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
                {(closedCorridorIds.length > 0 || contraflowCorridorIds.length > 0 || evacScenario !== 'LIVE') && (
                  <button
                    type="button"
                    onClick={() => {
                      setEvacScenario('LIVE');
                      setClosedCorridorIds([]);
                      setContraflowCorridorIds([]);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-1 whitespace-nowrap ${subSurface}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportEvacuationPlan}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono flex items-center gap-1.5 whitespace-nowrap ${accentBtn}`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Plan</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportEvacuationKml}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-1.5 whitespace-nowrap ${subSurface} text-cyan-300`}
                  title="Export KML file for emergency responder GPS units"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export KML</span>
                </button>
              </div>
            </div>

            {evacFeedback && (
              <div className={`rounded-lg border px-3 py-2 text-xs font-mono text-emerald-400 flex items-center justify-between ${subSurface}`}>
                <span>{evacFeedback}</span>
                <button type="button" onClick={() => setEvacFeedback(null)} className={muted}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* 4-Column Evacuation KPI Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>REGIONAL RISK INDEX</div>
                <div
                  className={`text-2xl font-bold mt-1 ${
                    evacReport.overallRiskTier === 'CRITICAL'
                      ? 'text-rose-400'
                      : evacReport.overallRiskTier === 'HIGH'
                      ? 'text-amber-400'
                      : evacReport.overallRiskTier === 'MODERATE'
                      ? 'text-yellow-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {evacReport.overallRiskScore}/100 · {evacReport.overallRiskTier}
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>
                  Rain {obs.precipRateMmH} mm/h · Wind {(obs.windSpeedKmh / 3.6).toFixed(1)} m/s
                </div>
              </div>

              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>POPULATION EXPOSED</div>
                <div className="text-2xl font-bold mt-1">{evacReport.populationAtRisk.toLocaleString()}</div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>
                  {evacReport.mandatoryCount} mandatory · {evacReport.zones.length} sectors
                </div>
              </div>

              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>BOTTLENECK CHOKE POINTS</div>
                <div className={`text-2xl font-bold mt-1 ${evacReport.activeBottlenecksCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {evacReport.activeBottlenecksCount} / {evacReport.bottlenecks.length} Active
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>Peak V/C Ratio {evacReport.peakVcRatio.toFixed(2)}</div>
              </div>

              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>EST. NETWORK CLEARANCE</div>
                <div className="text-2xl font-bold text-cyan-400 mt-1">
                  {evacReport.estimatedNetworkClearanceMin} min
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>
                  Fastest Egress: {evacReport.primaryRecommendedCorridorId}
                </div>
              </div>
            </div>

            {/* 2-Column Split: Live Evacuation Map + Bottleneck & Reroute Controller */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
              {/* Left: Interactive Evacuation & Bottleneck Map with Radar & Traffic Particle Canvas */}
              <div className={`xl:col-span-7 rounded-xl border overflow-hidden relative min-h-[380px] xl:min-h-[455px] ${panelBg}`}>
                <div ref={evacMapContainerRef} className="w-full h-full min-h-[380px] xl:min-h-[455px] z-0" />
                <canvas
                  ref={evacCanvasRef}
                  className="absolute inset-0 w-full h-full pointer-events-none z-[350]"
                />

                {/* Map Legend & Live Overlay Toggles */}
                <div className="absolute top-3 left-3 right-12 z-[420] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                  <div className="bg-[#0b1324]/92 border border-slate-700/80 rounded-lg px-3 py-1.5 text-[10px] font-mono text-slate-200 flex flex-wrap items-center gap-3 shadow-lg backdrop-blur pointer-events-auto">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                      <span>Critical / Closed</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                      <span>Bottleneck / Reroute</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                      <span>Clear / Contraflow</span>
                    </span>
                    <span className="hidden sm:flex items-center gap-1.5 text-cyan-300 tabular-nums">
                      <span className="inline-block w-8 h-2 rounded-sm" style={{ background: 'linear-gradient(90deg, #04e9e7, #02fd02, #fdf802, #fd0000, #f800fd)' }} />
                      <span>Radar {corridorRadarOverlay.networkCoveragePct}% Cov</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto font-mono text-[10px]">
                    <button
                      type="button"
                      onClick={() => setTrafficFlowEnabled((v) => !v)}
                      className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 shadow-lg backdrop-blur whitespace-nowrap shrink-0 transition-colors ${
                        trafficFlowEnabled
                          ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-300'
                          : 'bg-[#0b1324]/90 border-slate-700/80 text-slate-400 hover:text-slate-200'
                      }`}
                      title="Toggle live evacuation traffic flow particles"
                    >
                      <Activity className="w-3 h-3" />
                      <span>Traffic Flow: {trafficFlowEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <div className="flex items-center rounded-lg border border-slate-700/80 bg-[#0b1324]/92 shadow-lg backdrop-blur overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setCorridorRadarEnabled((v) => !v)}
                        className={`px-2.5 py-1.5 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                          corridorRadarEnabled
                            ? 'bg-cyan-950/90 text-cyan-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                        title="Toggle Doppler radar coverage overlay"
                      >
                        <Radio className="w-3 h-3" />
                        <span>Radar: {corridorRadarEnabled ? 'ON' : 'OFF'}</span>
                      </button>
                      {corridorRadarEnabled && (
                        <button
                          type="button"
                          onClick={() =>
                            setCorridorRadarScope((s) => (s === 'corridors' ? 'basin' : 'corridors'))
                          }
                          className="px-2 py-1.5 border-l border-slate-700/80 text-slate-200 hover:text-cyan-400 whitespace-nowrap shrink-0"
                          title="Switch between evacuation route swath mask and full 32 km basin radar"
                        >
                          {corridorRadarScope === 'corridors' ? 'Route Mask' : '32km Basin'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Reset View Map Button */}
                <button
                  type="button"
                  onClick={() => safeFlyTo(evacMapRef.current, station.lat, station.lon, 11)}
                  className="absolute top-3 right-3 z-[420] w-8 h-8 rounded-lg bg-[#0b1324]/92 border border-slate-700/80 text-slate-200 hover:text-cyan-400 flex items-center justify-center shadow-lg"
                  title="Center Evacuation Map"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                </button>

                {/* Bottom-left Corridor Radar Telemetry HUD */}
                {corridorRadarEnabled && (
                  <div className="absolute bottom-3 left-3 z-[420] bg-[#0b1324]/92 border border-slate-700/80 rounded-lg px-3 py-1.5 text-[10px] font-mono text-slate-200 flex flex-wrap items-center gap-2.5 shadow-lg backdrop-blur pointer-events-none tabular-nums">
                    <span className="text-cyan-300 font-semibold">
                      {station.icao} C-Band ({corridorRadarOverlay.beamElevationDeg}°)
                    </span>
                    <span className="text-slate-500">·</span>
                    <span>
                      Scope: {corridorRadarScope === 'corridors' ? 'Evacuation Corridor ±5.2 km Swath' : '32 km Regional Basin'}
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className={corridorRadarOverlay.corridorsImpactedCount > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                      {corridorRadarOverlay.corridorsImpactedCount} / {evacReport.corridors.length} Corridors w/ ≥36 dBZ Echo
                    </span>
                  </div>
                )}
              </div>

              {/* Right: Corridor Bottleneck & Contraflow Mitigation Console */}
              <div className={`xl:col-span-5 rounded-xl border p-4 flex flex-col justify-between space-y-3 ${panelBg}`}>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-cyan-400" />
                      Arterial Corridors &amp; Bottleneck Controls
                    </h3>
                    <span className={`text-[10px] font-mono ${muted}`}>Click corridor to inspect</span>
                  </div>

                  <div className="space-y-2">
                    {evacReport.corridors.map((cor) => {
                      const isSelected = selectedCorridor.id === cor.id;
                      const corRadar = corridorRadarOverlay.byCorridor[cor.id];
                      const statusColor =
                        cor.status === 'CLOSED'
                          ? 'text-rose-400'
                          : cor.status === 'BOTTLENECK'
                          ? 'text-orange-400'
                          : cor.status === 'CONGESTED'
                          ? 'text-amber-400'
                          : 'text-emerald-400';

                      return (
                        <div
                          key={cor.id}
                          onClick={() => setSelectedCorridorId(cor.id)}
                          className={`rounded-lg border p-2.5 cursor-pointer transition-colors space-y-1.5 ${
                            isSelected
                              ? darkMode
                                ? 'bg-cyan-950/35 border-cyan-500/60'
                                : 'bg-cyan-50 border-cyan-400'
                              : subSurface
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold truncate">
                              <span className="font-mono text-cyan-400 mr-1.5">{cor.id}</span>
                              {cor.name}
                            </span>
                            <span className={`font-mono text-[10px] font-bold whitespace-nowrap ${statusColor}`}>
                              {cor.status} · V/C {cor.volumeToCapacityRatio.toFixed(2)}
                            </span>
                          </div>

                          <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${muted}`}>
                            <span>
                              {cor.weatherAdjustedTravelMin}m (+{cor.delayMin}m) · {cor.effectiveCapacityVehHr} veh/h
                              {corRadar ? ` · ${corRadar.peakDbz} dBZ (${corRadar.coveragePct}%)` : ''}
                            </span>
                            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleToggleContraflow(cor.id)}
                                disabled={cor.forcedClosed}
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap transition-colors ${
                                  cor.contraflowActive
                                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                                    : `${panelBg} ${muted}`
                                } disabled:opacity-40`}
                                title="Enable reversible contraflow lane (+28% capacity)"
                              >
                                {cor.contraflowActive ? 'Contraflow ON' : 'Contraflow'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleCorridorClosed(cor.id)}
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap transition-colors ${
                                  cor.forcedClosed
                                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-400'
                                    : `${panelBg} ${muted}`
                                }`}
                                title="Simulate lane blockage or corridor closure"
                              >
                                {cor.forcedClosed ? 'Reopen' : 'Close'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Active Selected Bottleneck Mitigation Inspector */}
                {(() => {
                  const bn = evacReport.bottlenecks.find((b) => b.corridorId === selectedCorridor.id);
                  const altCor = evacReport.corridors.find((c) => c.id === selectedCorridor.alternateCorridorId);
                  const rad = corridorRadarOverlay.byCorridor[selectedCorridor.id];
                  return (
                    <div className={`rounded-lg border p-3 space-y-2 text-xs ${subSurface}`}>
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="font-bold text-cyan-400">
                          {bn?.name || selectedCorridor.id} · {selectedCorridor.destinationShelter}
                        </span>
                        <span className="tabular-nums">Queue {bn?.queueLengthKm ?? 0} km</span>
                      </div>
                      <p className={`text-[11px] leading-relaxed ${muted}`}>
                        Constraint: {selectedCorridor.bottleneckFactor}. Radar: {rad?.criticalSegmentLabel ?? 'Clear'} ({rad?.precipRateMmH ?? 0} mm/h · {rad?.coveragePct ?? 96}% LOS). Recommended Action: {bn?.mitigationAction}. Alternate bypass: {altCor?.name} ({altCor?.weatherAdjustedTravelMin} min).
                      </p>
                      <button
                        type="button"
                        onClick={() => handleDispatchCorridorAdvisory(selectedCorridor)}
                        className={`w-full py-1.5 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5 whitespace-nowrap ${accentBtn}`}
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Dispatch Corridor Advisory</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Bottom Split: Zone Risk Assessment Matrix + Safe Assembly Shelters */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Zone Risk Matrix Table */}
              <div className={`xl:col-span-8 rounded-xl border overflow-x-auto ${panelBg}`}>
                <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-cyan-400" />
                    <span className="text-xs font-bold">Evacuation Zone Risk &amp; Rerouting Matrix</span>
                  </div>
                  <span className={`text-[11px] font-mono ${muted}`}>Click row to focus sector</span>
                </div>
                <table className="w-full text-xs font-mono border-collapse min-w-[660px] tabular-nums">
                  <thead>
                    <tr className={`border-b text-[10px] ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                      <th className="text-left py-2.5 px-3 font-semibold">Sector · Hazard</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Pop</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Risk</th>
                      <th className="text-center py-2.5 px-3 font-semibold">Order</th>
                      <th className="text-left py-2.5 px-3 font-semibold">Assigned Egress</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Clearance</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {evacReport.zones.map((zone) => {
                      const orderColor =
                        zone.evacuationOrder === 'MANDATORY'
                          ? 'text-rose-400'
                          : zone.evacuationOrder === 'VOLUNTARY'
                          ? 'text-amber-400'
                          : zone.evacuationOrder === 'STANDBY'
                          ? 'text-yellow-400'
                          : 'text-emerald-400';
                      const assignedCor = evacReport.corridors.find((c) => c.id === zone.recommendedCorridorId);
                      return (
                        <tr
                          key={zone.id}
                          onClick={() => {
                            setSelectedEvacZoneId(zone.id);
                            setSelectedCorridorId(zone.recommendedCorridorId);
                            safeFlyTo(evacMapRef.current, zone.lat, zone.lon, 12);
                          }}
                          className={`cursor-pointer transition-colors ${
                            selectedEvacZoneId === zone.id
                              ? darkMode
                                ? 'bg-cyan-950/35'
                                : 'bg-cyan-50'
                              : darkMode
                              ? 'hover:bg-slate-800/40'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-sans">
                            <div className="font-semibold">
                              <span className="font-mono text-cyan-400 mr-1.5">{zone.sectorCode}</span>
                              {zone.name}
                            </div>
                            <div className={`text-[11px] ${muted}`}>{zone.primaryHazard}</div>
                          </td>
                          <td className="text-right py-2.5 px-3">{zone.population.toLocaleString()}</td>
                          <td className="text-right py-2.5 px-3 font-bold">{zone.riskScore}/100</td>
                          <td className={`text-center py-2.5 px-3 font-bold ${orderColor}`}>{zone.evacuationOrder}</td>
                          <td className="py-2.5 px-3 font-sans">
                            <span className="font-mono text-cyan-400 font-semibold mr-1">{zone.recommendedCorridorId}</span>
                            <span className={`text-[11px] ${muted}`}>{assignedCor?.name}</span>
                          </td>
                          <td className="text-right py-2.5 px-3 font-semibold">{zone.clearanceTimeMin} min</td>
                          <td className="text-right py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleIssueEvacuationOrder(zone)}
                              className={`px-2.5 py-1 rounded text-[10px] whitespace-nowrap ${accentBtn}`}
                            >
                              Issue Order
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Assembly Shelters Capacity Panel */}
              <div className={`xl:col-span-4 rounded-xl border p-4 space-y-3 ${panelBg}`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-emerald-400" />
                    High-Ground Assembly Shelters
                  </h3>
                  <span className={`text-[10px] font-mono ${muted}`}>Live capacity</span>
                </div>
                <div className="space-y-2.5 font-mono text-xs tabular-nums">
                  {evacReport.shelters.map((sh) => {
                    const pct = Math.round((sh.occupied / sh.capacity) * 100);
                    return (
                      <div key={sh.id} className={`rounded-lg border p-2.5 space-y-1.5 ${subSurface}`}>
                        <div className="flex items-center justify-between gap-2 font-sans text-xs">
                          <span className="font-semibold truncate">{sh.name}</span>
                          <span className="font-mono text-[10px] text-emerald-400 whitespace-nowrap">
                            {sh.elevationM} m elev
                          </span>
                        </div>
                        <div className={`w-full h-1.5 rounded-full overflow-hidden ${darkMode ? 'bg-slate-900' : 'bg-slate-200'}`}>
                          <div className="h-full bg-emerald-400" style={{ width: `${pct}%` }} />
                        </div>
                        <div className={`flex justify-between text-[10px] ${muted}`}>
                          <span>{sh.occupied.toLocaleString()} occupied ({pct}%)</span>
                          <span className="text-emerald-400 font-semibold">{sh.remaining.toLocaleString()} free</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Interactive Timeline Chart: Clearance Times & Traffic Congestion Peaks Across Sectors */}
            <div className={`rounded-xl border p-4 space-y-3 ${panelBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-xs font-bold">Evacuation Clearance &amp; Congestion Peak Timeline (T+0 to T+6h)</h3>
                </div>
                <span className={`text-[10px] font-mono ${muted}`}>
                  BPR Flow Curves · Max Clearance {evacReport.estimatedNetworkClearanceMin} min
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                {evacReport.zones.map((zone) => {
                  const assignedCor = evacReport.corridors.find((c) => c.id === zone.recommendedCorridorId);
                  const vc = assignedCor?.volumeToCapacityRatio ?? 0.85;
                  const peakHour = Math.min(5, Math.max(1, Math.round(zone.clearanceTimeMin / 55)));
                  const congestionWidthPct = Math.min(100, Math.round(vc * 52));
                  const tierColor =
                    zone.riskTier === 'CRITICAL'
                      ? 'bg-rose-500'
                      : zone.riskTier === 'HIGH'
                      ? 'bg-amber-500'
                      : 'bg-cyan-500';

                  return (
                    <div key={`timeline-${zone.id}`} className={`rounded-lg border p-3 space-y-2 ${subSurface}`}>
                      <div className="flex items-center justify-between font-mono text-xs">
                        <span className="font-bold text-cyan-400">{zone.sectorCode}</span>
                        <span className="text-slate-200">{zone.clearanceTimeMin} min ETA</span>
                      </div>
                      <div className="font-sans text-xs font-semibold truncate">{zone.name}</div>
                      
                      <div className="space-y-1 font-mono text-[10px]">
                        <div className="flex justify-between">
                          <span className={muted}>Congestion Peak</span>
                          <span className="text-amber-400 font-bold">T+{peakHour}.2h (V/C {vc.toFixed(2)})</span>
                        </div>
                        <div className={`w-full h-2 rounded-full overflow-hidden ${darkMode ? 'bg-slate-900' : 'bg-slate-200'}`}>
                          <div className={`h-full ${tierColor}`} style={{ width: `${congestionWidthPct}%` }} />
                        </div>
                        <div className={`flex justify-between text-[9px] ${muted}`}>
                          <span>Pop: {zone.population.toLocaleString()}</span>
                          <span>{assignedCor?.id ?? 'COR'}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SUB-VIEW: OFFSHORE MARINE BUOY & OCEAN WAVE HEIGHT TELEMETRY FEED */}
        {activeSubSection === 'marine' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Header & Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <Waves className="w-5 h-5 text-cyan-400" />
                  Offshore Marine Buoy &amp; Ocean Wave Height Feed
                </h2>
                <p className={`text-xs ${muted}`}>
                  Real-time WMO / NDBC moored buoy swell spectra, significant wave height (Hs), rogue peaks (Hmax), SST, and tidal currents around {station.city}.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${subSurface}`}>
                  <Search className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={buoySearch}
                    onChange={(e) => setBuoySearch(e.target.value)}
                    placeholder="Filter buoy or basin..."
                    className="bg-transparent outline-none text-xs w-40"
                  />
                </div>
                <div className={`flex items-center p-0.5 rounded-lg border text-xs ${subSurface}`}>
                  <button
                    type="button"
                    onClick={() => setBuoyStatusFilter('ALL')}
                    className={`px-2.5 py-1 rounded font-mono text-[11px] whitespace-nowrap ${
                      buoyStatusFilter === 'ALL' ? 'bg-cyan-600 text-white font-semibold' : muted
                    }`}
                  >
                    All ({marineReport.buoys.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBuoyStatusFilter('ADVISORY')}
                    className={`px-2.5 py-1 rounded font-mono text-[11px] whitespace-nowrap ${
                      buoyStatusFilter === 'ADVISORY' ? 'bg-amber-600 text-white font-semibold' : muted
                    }`}
                  >
                    Advisory+ ({marineReport.advisoryCount})
                  </button>
                </div>
              </div>
            </div>

            {/* 4-Column KPI Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>MAX SIGNIFICANT WAVE (Hs)</div>
                <div className="text-2xl font-bold text-cyan-400 mt-1">{formatWaveHeight(marineReport.maxHsM)}</div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>Regional moored array</div>
              </div>
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>PEAK INDIVIDUAL WAVE (Hmax)</div>
                <div className="text-2xl font-bold text-amber-400 mt-1">{formatWaveHeight(marineReport.peakHmaxM)}</div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>Max crest-to-trough</div>
              </div>
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>MEAN SWELL PERIOD (Tp)</div>
                <div className="text-2xl font-bold mt-1">{marineReport.dominantPeriodSec} s</div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>Avg SST {formatTemp(marineReport.avgSstC, unit)}</div>
              </div>
              <div className={`rounded-xl border p-3.5 ${panelBg}`}>
                <div className={`text-[10px] uppercase tracking-wider ${muted}`}>MARINE SEA-STATE ALERTS</div>
                <div className={`text-2xl font-bold mt-1 ${marineReport.advisoryCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {marineReport.advisoryCount} Active
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>Small Craft / Gale / High Surf</div>
              </div>
            </div>

            {/* Buoy Network Data Table */}
            <div className={`rounded-xl border overflow-x-auto ${panelBg}`}>
              <table className="w-full text-xs font-mono border-collapse min-w-[780px] tabular-nums">
                <thead>
                  <tr className={`border-b text-[11px] ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                    <th className="text-left py-2.5 px-3 font-semibold">Buoy ID · Basin</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Offshore</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Sea State (WMO)</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Hs</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Hmax</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Period / Dir</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Wind / Gust</th>
                    <th className="text-right py-2.5 px-3 font-semibold">SST</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40">
                  {filteredBuoys.length === 0 ? (
                    <tr>
                      <td colSpan={9} className={`py-8 text-center ${muted}`}>
                        No buoys match your current filter. Clear the search or switch to All Buoys.
                      </td>
                    </tr>
                  ) : (
                    filteredBuoys.map((buoy) => {
                      const isSelected = selectedBuoy.id === buoy.id;
                      const statusColor =
                        buoy.status === 'GALE_WAVE'
                          ? 'text-rose-400'
                          : buoy.status === 'HIGH_SURF'
                          ? 'text-amber-400'
                          : buoy.status === 'SMALL_CRAFT'
                          ? 'text-yellow-400'
                          : 'text-emerald-400';
                      const statusLabel =
                        buoy.status === 'GALE_WAVE'
                          ? 'GALE WAVE'
                          : buoy.status === 'HIGH_SURF'
                          ? 'HIGH SURF'
                          : buoy.status === 'SMALL_CRAFT'
                          ? 'SMALL CRAFT'
                          : 'NOMINAL';
                      return (
                        <tr
                          key={buoy.id}
                          onClick={() => setSelectedBuoyId(buoy.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? darkMode
                                ? 'bg-cyan-950/35'
                                : 'bg-cyan-50'
                              : darkMode
                              ? 'hover:bg-slate-800/40'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-sans">
                            <div className="font-mono font-bold text-cyan-400">{buoy.id}</div>
                            <div className={`text-[11px] ${muted}`}>{buoy.name} · {buoy.basin}</div>
                          </td>
                          <td className="text-right py-2.5 px-3">{buoy.distanceNm} NM</td>
                          <td className="py-2.5 px-3">Scale {buoy.seaStateWmo} · {buoy.seaStateLabel}</td>
                          <td className="text-right py-2.5 px-3 font-bold text-cyan-300">{formatWaveHeight(buoy.significantWaveHeightM)}</td>
                          <td className="text-right py-2.5 px-3 font-semibold text-amber-300">{formatWaveHeight(buoy.maxWaveHeightM)}</td>
                          <td className="text-right py-2.5 px-3">{buoy.dominantWavePeriodSec}s · {buoy.meanWaveDirectionDeg}°</td>
                          <td className="text-right py-2.5 px-3">{buoy.windSpeedKt}G{buoy.windGustKt} kt</td>
                          <td className="text-right py-2.5 px-3">{formatTemp(buoy.seaSurfaceTempC, unit)}</td>
                          <td className={`text-right py-2.5 px-3 font-bold ${statusColor}`}>{statusLabel}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Selected Buoy Oceanographic Telemetry Inspector */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
              {/* Left: 24-Hour Wave Height Profile (Hs & Hmax) SVG Chart */}
              <div className={`rounded-xl border p-4 flex flex-col justify-between space-y-3 ${panelBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono font-bold text-cyan-400">
                      {selectedBuoy.id} · 24-Hour Wave Height Trend
                    </div>
                    <div className={`text-xs ${muted}`}>
                      {selectedBuoy.name} ({selectedBuoy.lat.toFixed(2)}°, {selectedBuoy.lon.toFixed(2)}°) · Depth {selectedBuoy.depthM} m
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono">
                    <span className="flex items-center gap-1.5 text-cyan-400">
                      <span className="w-3 h-0.5 bg-cyan-400 inline-block" /> Hs (m)
                    </span>
                    <span className="flex items-center gap-1.5 text-amber-400">
                      <span className="w-3 h-0.5 border-t border-dashed border-amber-400 inline-block" /> Hmax (m)
                    </span>
                  </div>
                </div>

                {(() => {
                  const pts = selectedBuoy.history24h;
                  const maxVal = Math.max(4, Math.ceil(Math.max(...pts.map((p) => p.hmaxM)) * 1.15));
                  const w = 480;
                  const h = 165;
                  const padL = 34;
                  const padR = 12;
                  const padT = 12;
                  const padB = 24;
                  const plotW = w - padL - padR;
                  const plotH = h - padT - padB;

                  const mapX = (i: number) => padL + (i / (pts.length - 1)) * plotW;
                  const mapY = (v: number) => padT + plotH - (v / maxVal) * plotH;

                  const hsLine = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${mapX(i).toFixed(1)},${mapY(p.hsM).toFixed(1)}`).join(' ');
                  const hmaxLine = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${mapX(i).toFixed(1)},${mapY(p.hmaxM).toFixed(1)}`).join(' ');
                  const hsArea = `${hsLine} L${mapX(pts.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${padL},${(padT + plotH).toFixed(1)} Z`;

                  return (
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44 font-mono">
                      {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                        const yVal = padT + plotH * (1 - frac);
                        const labelVal = (maxVal * frac).toFixed(1);
                        return (
                          <g key={frac}>
                            <line x1={padL} y1={yVal} x2={w - padR} y2={yVal} stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
                            <text x={padL - 5} y={yVal + 3} textAnchor="end" fill="#94a3b8" fontSize="9">
                              {labelVal}m
                            </text>
                          </g>
                        );
                      })}
                      <path d={hsArea} fill="rgba(6, 182, 212, 0.16)" />
                      <path d={hmaxLine} fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeDasharray="4 3" />
                      <path d={hsLine} fill="none" stroke="#22d3ee" strokeWidth="2.2" />
                      {pts.map((p, i) => (
                        <g key={p.timeLabel}>
                          <circle cx={mapX(i)} cy={mapY(p.hsM)} r="2.6" fill="#22d3ee" />
                          {i % 2 === 0 || i === pts.length - 1 ? (
                            <text x={mapX(i)} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="9">
                              {p.timeLabel}
                            </text>
                          ) : null}
                        </g>
                      ))}
                    </svg>
                  );
                })()}

                <div className={`grid grid-cols-3 gap-2 pt-2 border-t text-[11px] font-mono tabular-nums ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                  <div>
                    <span className={`text-[10px] block ${muted}`}>PRIMARY SWELL</span>
                    <span className="font-bold">{formatWaveHeight(selectedBuoy.primarySwellM)} @ {selectedBuoy.primarySwellSec}s</span>
                  </div>
                  <div>
                    <span className={`text-[10px] block ${muted}`}>WIND CHOP</span>
                    <span className="font-bold">{formatWaveHeight(selectedBuoy.windWaveM)}</span>
                  </div>
                  <div>
                    <span className={`text-[10px] block ${muted}`}>BAROMETER</span>
                    <span className="font-bold">{selectedBuoy.barometricPressureHpa} hPa</span>
                  </div>
                </div>
              </div>

              {/* Right: Spectral Wave Energy & Tidal / Current Telemetry */}
              <div className={`rounded-xl border p-4 flex flex-col justify-between space-y-3 ${panelBg}`}>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold">Wave Energy Spectrum (m²/Hz)</span>
                    <span className={`text-[10px] font-mono ${muted}`}>Short Chop vs Long Swell</span>
                  </div>
                  <div className="space-y-1.5 font-mono text-[11px] tabular-nums">
                    {(() => {
                      const maxEnergy = Math.max(0.5, ...selectedBuoy.spectralBands.map((b) => b.energyM2Hz));
                      return selectedBuoy.spectralBands.map((band) => (
                        <div key={band.periodLabel} className="flex items-center gap-2">
                          <span className="w-8 text-right font-bold">{band.periodLabel}</span>
                          <div className={`flex-1 h-4 rounded overflow-hidden ${darkMode ? 'bg-slate-900' : 'bg-slate-200'}`}>
                            <div
                              className={`h-full ${
                                band.regime === 'Groundswell'
                                  ? 'bg-cyan-500'
                                  : band.regime === 'Intermediate'
                                  ? 'bg-sky-400'
                                  : 'bg-amber-400'
                              }`}
                              style={{ width: `${Math.max(6, Math.round((band.energyM2Hz / maxEnergy) * 100))}%` }}
                            />
                          </div>
                          <span className="w-16 text-right">{band.energyM2Hz.toFixed(2)}</span>
                          <span className={`w-24 text-[10px] truncate ${muted}`}>{band.regime}</span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>

                <div className={`grid grid-cols-3 gap-2 pt-2 border-t text-[11px] font-mono tabular-nums ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                  <div>
                    <span className={`text-[10px] block ${muted}`}>TIDE PHASE</span>
                    <span className="font-bold">{selectedBuoy.tidePhase} ({selectedBuoy.tideOffsetM >= 0 ? `+${selectedBuoy.tideOffsetM}` : selectedBuoy.tideOffsetM}m)</span>
                  </div>
                  <div>
                    <span className={`text-[10px] block ${muted}`}>SURFACE CURRENT</span>
                    <span className="font-bold">{selectedBuoy.currentSpeedKt} kt @ {selectedBuoy.currentDirDeg}°</span>
                  </div>
                  <div>
                    <span className={`text-[10px] block ${muted}`}>SEA TEMP</span>
                    <span className="font-bold">{formatTemp(selectedBuoy.seaSurfaceTempC, unit)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubSection('home');
                      setShowBuoysOnMap(true);
                      setTimeout(() => safeFlyTo(mapRef.current, selectedBuoy.lat, selectedBuoy.lon, 7, { duration: 0.9 }), 120);
                    }}
                    className={`flex-1 py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap ${subSurface}`}
                  >
                    <Navigation className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Locate on Ops Map</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLogBuoyCase(selectedBuoy)}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5 whitespace-nowrap ${accentBtn}`}
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>{buoyCaseLoggedId === selectedBuoy.id ? 'Marine Case Logged' : 'Log Marine Case'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB-VIEW: WEATHER TRIGGER RULES ENGINE */}
        {activeSubSection === 'triggers' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <Zap className="w-5 h-5 text-cyan-400" />
                  Automated Weather Triggers Engine
                </h2>
                <p className={`text-xs ${muted}`}>
                  Evaluates atmospheric observations for {station.city} ({station.icao}) in real time and logs Trigger Events.
                </p>
              </div>
            </div>

            {/* New Trigger Form */}
            <form onSubmit={handleAddTrigger} className={`rounded-xl border p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end ${panelBg}`}>
              <div className="sm:col-span-2">
                <label className={`block text-[10px] font-mono uppercase mb-1 ${muted}`}>Rule Label</label>
                <input
                  type="text"
                  value={newTrgName}
                  onChange={(e) => setNewTrgName(e.target.value)}
                  placeholder="e.g. Frost Alert (< 2°C)"
                  className={`w-full px-3 py-1.5 rounded-lg border text-xs outline-none ${subSurface}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-mono uppercase mb-1 ${muted}`}>Parameter</label>
                <select
                  value={newTrgMetric}
                  onChange={(e) => setNewTrgMetric(e.target.value as WeatherTriggerRule['metric'])}
                  className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none ${subSurface}`}
                >
                  <option value="temperatureC">Temperature (°C)</option>
                  <option value="windSpeedKmh">Wind Speed (km/h)</option>
                  <option value="precipRateMmH">Rain Rate (mm/h)</option>
                  <option value="pressureHpa">Pressure (hPa)</option>
                  <option value="relativeHumidity">Humidity (%)</option>
                </select>
              </div>
              <div className="flex gap-1.5">
                <select
                  value={newTrgOp}
                  onChange={(e) => setNewTrgOp(e.target.value as '<' | '>')}
                  className={`w-14 px-2 py-1.5 rounded-lg border text-xs font-mono outline-none ${subSurface}`}
                >
                  <option value=">">&gt;</option>
                  <option value="<">&lt;</option>
                </select>
                <input
                  type="number"
                  step="0.5"
                  value={newTrgVal}
                  onChange={(e) => setNewTrgVal(e.target.value)}
                  className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border text-xs font-mono outline-none ${subSurface}`}
                />
              </div>
              <button type="submit" className={`py-1.5 px-3 rounded-lg text-xs ${accentBtn}`}>
                Add Trigger Rule
              </button>
            </form>

            {/* Rules List */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {evaluatedTriggers.map((rule) => (
                <div key={rule.id} className={`rounded-xl border p-4 flex items-start justify-between gap-3 ${panelBg}`}>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                          !rule.enabled
                            ? 'bg-slate-700 text-slate-300'
                            : rule.fired
                            ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50'
                            : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
                        }`}
                      >
                        {!rule.enabled ? 'PAUSED' : rule.fired ? 'TRIGGERED' : 'ARMED'}
                      </span>
                      <span className="text-xs font-bold">{rule.name}</span>
                    </div>
                    <div className={`text-xs font-mono tabular-nums ${muted}`}>
                      Condition: {rule.metric} {rule.operator} {rule.threshold} · Observed: <strong className="text-cyan-400">{rule.curVal}</strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {rule.fired && (
                      <button
                        type="button"
                        onClick={() => handleEscalateTriggerToCase(rule)}
                        className="px-2.5 py-1 rounded text-[11px] bg-cyan-600 hover:bg-cyan-500 text-white font-semibold whitespace-nowrap"
                        title="Escalate fired trigger into a tracked incident case"
                      >
                        Escalate Case
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setTriggers((prev) =>
                          prev.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r))
                        )
                      }
                      className={`px-2.5 py-1 rounded text-[11px] border whitespace-nowrap ${subSurface}`}
                    >
                      {rule.enabled ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTriggers((prev) => prev.filter((r) => r.id !== rule.id))}
                      className="p-1.5 rounded text-rose-400 hover:bg-rose-500/15"
                      title="Delete Rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUB-VIEW: WEATHER INCIDENT CASES MANAGER */}
        {activeSubSection === 'cases' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-cyan-400" />
                Meteorological Incident Cases ({cases.length})
              </h2>
              <p className={`text-xs ${muted}`}>
                Track, escalate, and resolve operational weather impact cases synced to the live activity feed.
              </p>
            </div>

            <form onSubmit={handleAddCase} className={`rounded-xl border p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end ${panelBg}`}>
              <div className="sm:col-span-2">
                <label className={`block text-[10px] font-mono uppercase mb-1 ${muted}`}>Case Title</label>
                <input
                  type="text"
                  value={newCaseTitle}
                  onChange={(e) => setNewCaseTitle(e.target.value)}
                  placeholder="e.g. Runway Crosswind Advisory"
                  className={`w-full px-3 py-1.5 rounded-lg border text-xs outline-none ${subSurface}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-mono uppercase mb-1 ${muted}`}>Severity</label>
                <select
                  value={newCaseSeverity}
                  onChange={(e) => setNewCaseSeverity(e.target.value as 'High' | 'Medium' | 'Low')}
                  className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none ${subSurface}`}
                >
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
              <button type="submit" className={`py-1.5 px-3 rounded-lg text-xs ${accentBtn}`}>
                Log Case
              </button>
              <div className="sm:col-span-4">
                <input
                  type="text"
                  value={newCaseSummary}
                  onChange={(e) => setNewCaseSummary(e.target.value)}
                  placeholder="Operational notes or impact summary..."
                  className={`w-full px-3 py-1.5 rounded-lg border text-xs outline-none ${subSurface}`}
                />
              </div>
            </form>

            <div className="space-y-2.5">
              {cases.map((c) => (
                <div key={c.id} className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${panelBg}`}>
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-cyan-400">{c.id}</span>
                      <span className="text-sm font-bold">{c.title}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${subSurface}`}>
                        {c.stationIcao} · {c.severity}
                      </span>
                    </div>
                    <p className={`text-xs ${muted}`}>{c.summary}</p>
                    <div className={`text-[10px] font-mono ${muted}`}>{c.createdAt}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCycleCaseStatus(c.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                      c.status === 'Resolved'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                        : c.status === 'Investigating'
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                        : 'bg-sky-500/15 border-sky-500/40 text-sky-400'
                    }`}
                    title="Click to cycle case status"
                  >
                    {c.status}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUB-VIEW: USER GUIDE / ABOUT */}
        {(activeSubSection === 'guide' || activeSubSection === 'about') && (
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            <div className={`rounded-xl border p-5 space-y-3 max-w-3xl ${panelBg}`}>
              <h2 className="text-lg font-bold text-cyan-400">
                {activeSubSection === 'guide' ? 'Weather Ops Desk — Quick User Guide' : 'About Weather Ops Desk'}
              </h2>
              <ul className={`text-xs space-y-2 list-disc pl-5 leading-relaxed ${muted}`}>
                <li>
                  <strong className={darkMode ? 'text-slate-200' : 'text-slate-900'}>Click-Coordinate Inspector:</strong> Click any point on the interactive map to sample local temperature, precipitation rate, wind speed in m/s, bearing, cloud cover, humidity, and pressure.
                </li>
                <li>
                  <strong className={darkMode ? 'text-slate-200' : 'text-slate-900'}>10-Minute Radar Timeline:</strong> Use the 10:10–11:50 scrubber strip below the map to animate precipitation, thermal, pressure, wind, and cloud shaders.
                </li>
                <li>
                  <strong className={darkMode ? 'text-slate-200' : 'text-slate-900'}>Triggers &amp; Cases:</strong> Configure live atmospheric thresholds under <em>Triggers</em> and track weather impact workflows under <em>Cases</em> — all events stream automatically into the right-hand Activity Feed.
                </li>
              </ul>
            </div>
          </div>
        )}
      </main>

      {/* ── 3. RIGHT ACTIVITY & TRIGGER EVENT FEED SIDEBAR ── */}
      <aside
        className={`hidden lg:flex border-l flex-col shrink-0 transition-all ${panelBg} ${
          isRightCollapsed ? 'w-11' : 'w-72 xl:w-80'
        }`}
      >
        <div className="p-3 border-b border-slate-800/60 flex items-center justify-between">
          {!isRightCollapsed && (
            <span className="text-sm font-bold font-mono tabular-nums">
              {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsRightCollapsed((c) => !c)}
            className={`p-1 rounded hover:bg-slate-800/40 ${muted}`}
            title={isRightCollapsed ? 'Expand Activity Feed' : 'Collapse Activity Feed'}
          >
            {isRightCollapsed ? <ChevronsLeft className="w-4 h-4" /> : <ChevronsRight className="w-4 h-4" />}
          </button>
        </div>

        {!isRightCollapsed && (
          <>
            {/* Filter Tabs */}
            <div className="p-2.5 flex flex-wrap gap-1.5 border-b border-slate-800/60 text-[11px]">
              {(['All', 'Alerts', 'Cases', 'Reports', 'Trigger Events'] as FeedCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFeedFilter(cat)}
                  className={`px-2.5 py-1 rounded-full transition-colors ${
                    feedFilter === cat
                      ? 'bg-cyan-950/50 text-cyan-300 border border-cyan-500/40 font-semibold'
                      : `${subSurface} ${muted} ${darkMode ? 'hover:text-slate-200' : 'hover:text-slate-900'}`
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Feed Items List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
              {activityFeed.map((item) => {
                const typeColor =
                  item.type === 'Trigger Event'
                    ? 'text-cyan-400'
                    : item.type === 'Alert'
                    ? 'text-rose-400'
                    : item.type === 'Case'
                    ? 'text-sky-400'
                    : 'text-emerald-400';

                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-2.5 space-y-1 transition-colors ${subSurface}`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className={`font-bold ${typeColor}`}>{item.type}</span>
                      <span className={`tabular-nums ${muted}`}>{item.timeLabel}</span>
                    </div>
                    <div className="font-semibold leading-snug">{item.title}</div>
                    <div className={`text-[11px] ${muted}`}>{item.detail}</div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </aside>

      {/* Inline Ask a Question Quick Modal */}
      {isAskOpen && (
        <div className="fixed inset-0 z-[700] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-4 space-y-3 shadow-2xl ${panelBg}`}>
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2 font-bold text-sm text-cyan-400">
                <MessageSquare className="w-4 h-4" />
                <span>Ask Weather Ops Desk</span>
              </div>
              <button
                type="button"
                onClick={() => setIsAskOpen(false)}
                className={`p-1 rounded hover:bg-slate-800 ${muted}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className={`text-xs ${muted}`}>
              Query {station.city} readiness posture, fired triggers, marine sea state, or open cases.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Network Readiness', query: 'readiness status' },
                { label: 'Fired Triggers', query: 'trigger rules' },
                { label: 'Marine Sea State', query: 'marine buoy wave' },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => runOpsDeskQuery(chip.query)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors ${subSurface} hover:border-cyan-500`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            {askReply && (
              <div className={`rounded-lg border p-2.5 text-xs ${subSurface}`}>{askReply}</div>
            )}
            <form onSubmit={handleAskQuestion} className="flex gap-2">
              <input
                type="text"
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
                placeholder="Ask about readiness, triggers, or buoys..."
                className={`flex-1 px-3 py-2 rounded-lg border text-xs outline-none ${subSurface}`}
              />
              <button type="submit" className={`px-3 py-2 rounded-lg text-xs flex items-center gap-1 ${accentBtn}`}>
                <Send className="w-3.5 h-3.5" />
                <span>Ask</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
