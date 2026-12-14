import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Activity,
  AlertTriangle,
  Anchor,
  ArrowLeftRight,
  Bot,
  ChevronDown,
  Clock,
  Cloud,
  CloudRain,
  Crosshair,
  Database,
  FileText,
  Gauge,
  Globe,
  LayoutDashboard,
  MapPin,
  PanelRight,
  Plane,
  Radio,
  Satellite,
  Search,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Terminal,
  Thermometer,
  Wind,
  X,
  Zap,
  Flame,
  TrendingUp,
  Sun,
} from 'lucide-react';
import {
  UnitSystem,
  ViewMode,
  WeatherStation,
} from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { formatTemp } from '../utils/metCalculations';
import { escapeHtml } from '../utils/htmlEscape';
import { generateStationLightningStrikes, LightningStrike, safeFlyTo } from '../utils/spatialExport';
import {
  AiAssistantQuickCard,
  AtmosphericBlendMap,
  AtmosphericLayerBlender,
  BlendLayerKey,
  BlendLayerState,
  DEFAULT_ATMOSPHERIC_BLEND,
  ForecastAnalyticsDock,
  RadialKpiGaugeStrip,
  TimelinePlaybackDock,
} from './MeteoHudWidgets';
import { WindRoseChart } from './WindRoseChart';
import { AtmosphericDispersionPanel } from './AtmosphericDispersionPanel';
import { ClimateAnomalyChart } from './ClimateAnomalyChart';
import { SolarUvOzoneTracker } from './SolarUvOzoneTracker';
import { SkewTDiagram } from './SkewTDiagram';
import { MultiStationSkewTComparison } from './MultiStationSkewTComparison';
import {
  LightningDensityModule,
  LightningDensityWindow,
  LightningPolarityFilter,
} from './LightningDensityModule';

interface MeteoIntelligenceWorkspaceProps {
  station: WeatherStation;
  unit: UnitSystem;
  onSelectStation: (station: WeatherStation) => void;
  onSwitchView: (view: ViewMode) => void;
  onOpenSearchModal: (prefill?: string) => void;
}

function tileCoordToLatLon(x: number, y: number, z: number): { lat: number; lon: number } {
  const n = Math.pow(2, z);
  const lon = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lon };
}

function createMeteoCompositeGridLayer(
  blend: AtmosphericBlendMap,
  stormLat: number,
  stormLon: number,
  stationLat: number,
  stationLon: number,
  timelineOffsetHours: number,
  windDirDeg: number
): L.GridLayer {
  const timeShiftLon = timelineOffsetHours * 0.14;
  const timeShiftLat = timelineOffsetHours * 0.06;
  const windRad = ((windDirDeg + 45) * Math.PI) / 180;

  const rainAlphaScale = blend.rainfall.enabled ? blend.rainfall.opacity / 100 : 0;
  const tempAlphaScale = blend.temperature.enabled ? blend.temperature.opacity / 100 : 0;
  const cloudAlphaScale =
    Math.max(
      blend.clouds.enabled ? blend.clouds.opacity : 0,
      blend.satellite.enabled ? blend.satellite.opacity : 0
    ) / 100;
  const aqiAlphaScale = blend.airQuality.enabled ? blend.airQuality.opacity / 100 : 0;
  const wavesAlphaScale = blend.waves.enabled ? blend.waves.opacity / 100 : 0;

  const CompositeGrid = L.GridLayer.extend({
    createTile(coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      if (!ctx) return tile;

      if (
        rainAlphaScale === 0 &&
        tempAlphaScale === 0 &&
        cloudAlphaScale === 0 &&
        aqiAlphaScale === 0 &&
        wavesAlphaScale === 0
      ) {
        return tile;
      }

      const step = 4;
      const imgData = ctx.createImageData(size.x, size.y);
      const data = imgData.data;

      const sLat = stormLat + timeShiftLat;
      const sLon = stormLon + timeShiftLon;

      for (let py = 0; py < size.y; py += step) {
        const { lat } = tileCoordToLatLon(coords.x, coords.y + py / size.y, coords.z);
        for (let px = 0; px < size.x; px += step) {
          const { lon } = tileCoordToLatLon(coords.x + px / size.x, coords.y, coords.z);

          // Cyclone distance & spiral geometry
          const dxS = lon - sLon;
          const dyS = lat - sLat;
          const rStorm = Math.sqrt(dxS * dxS + dyS * dyS);
          const theta = Math.atan2(dyS, dxS);
          const spiralArm = Math.sin(theta * 2.0 - rStorm * 1.8 + timelineOffsetHours * 0.25);

          // Regional frontal band across station sector
          const dxA = lon - (stationLon + timeShiftLon * 0.5);
          const dyA = lat - (stationLat + timeShiftLat * 0.4);
          const rx = dxA * Math.cos(windRad) + dyA * Math.sin(windRad);
          const ry = -dxA * Math.sin(windRad) + dyA * Math.cos(windRad);

          const frontBand =
            Math.exp(-Math.pow(ry + 0.45 * Math.sin(rx * 0.55), 2) / 1.8) *
            (0.55 + 0.45 * Math.cos(rx * 0.9));

          const cycloneRain =
            rStorm < 6.5
              ? Math.exp(-Math.pow(rStorm - 0.55, 2) / 3.4) * (0.65 + 0.35 * spiralArm) * (rStorm < 0.22 ? 0.25 : 1)
              : 0;

          const rainSignal = Math.max(0, Math.min(1, cycloneRain * 1.15 + frontBand * 0.55));

          let outR = 0;
          let outG = 0;
          let outB = 0;
          let outA = 0;

          // 1. Thermal temperature tint (subtle background)
          if (tempAlphaScale > 0) {
            const tempIdx = Math.max(
              0,
              Math.min(1, 1 - Math.abs(lat) / 62 + 0.14 * Math.sin(lon * 0.22))
            );
            const tR = tempIdx > 0.5 ? 235 : 34;
            const tG = tempIdx > 0.5 ? Math.round(180 - (tempIdx - 0.5) * 180) : Math.round(110 + tempIdx * 170);
            const tB = tempIdx > 0.5 ? 50 : 230;
            const tA = tempAlphaScale * 0.26;
            outR = tR;
            outG = tG;
            outB = tB;
            outA = tA;
          }

          // 2. Cloud / Satellite deck
          if (cloudAlphaScale > 0) {
            const cloudNoise =
              0.45 +
              0.3 * Math.sin(lon * 0.55 + lat * 0.38 - timelineOffsetHours * 0.15) +
              0.25 * Math.cos(lon * 1.1 - lat * 0.85);
            const cloudVal = Math.max(0, Math.min(1, cloudNoise * 0.65 + cycloneRain * 0.95));
            if (cloudVal > 0.38) {
              const ca = (cloudVal - 0.38) * 0.62 * cloudAlphaScale;
              const cVal = blend.satellite.enabled ? 205 : 228;
              const cBlue = blend.satellite.enabled ? 245 : 238;
              outR = outR * (1 - ca) + (cVal - 20) * ca;
              outG = outG * (1 - ca) + cVal * ca;
              outB = outB * (1 - ca) + cBlue * ca;
              outA = Math.min(0.88, outA + ca * 0.72);
            }
          }

          // 3. Convective Rainfall Radar Reflectivity (Cyan -> Emerald -> Amber -> Magenta core)
          if (rainAlphaScale > 0 && rainSignal > 0.24) {
            let rR = 34;
            let rG = 211;
            let rB = 238;
            if (rainSignal > 0.8) {
              rR = 239;
              rG = 68;
              rB = 68;
            } else if (rainSignal > 0.64) {
              rR = 245;
              rG = 158;
              rB = 11;
            } else if (rainSignal > 0.46) {
              rR = 34;
              rG = 197;
              rB = 94;
            } else {
              rR = 14;
              rG = 165;
              rB = 233;
            }
            const ra = Math.min(0.85, (rainSignal - 0.22) * 1.12 * rainAlphaScale);
            outR = outR * (1 - ra) + rR * ra;
            outG = outG * (1 - ra) + rG * ra;
            outB = outB * (1 - ra) + rB * ra;
            outA = Math.min(0.92, outA + ra);
          }

          // 4. Air Quality plume halo near station
          if (aqiAlphaScale > 0) {
            const dStation = Math.sqrt(dxA * dxA + dyA * dyA);
            if (dStation < 2.2) {
              const aq = (1 - dStation / 2.2) * 0.35 * aqiAlphaScale;
              outR = outR * (1 - aq) + 16 * aq;
              outG = outG * (1 - aq) + 185 * aq;
              outB = outB * (1 - aq) + 129 * aq;
              outA = Math.min(0.85, outA + aq);
            }
          }

          // 5. Marine swell wave ripples around cyclone sector
          if (wavesAlphaScale > 0 && rStorm < 5.5 && rStorm > 0.35) {
            const swell = Math.max(0, Math.sin(rStorm * 7.5 - timelineOffsetHours * 0.4));
            if (swell > 0.55) {
              const wa = (swell - 0.55) * 0.42 * wavesAlphaScale;
              outR = outR * (1 - wa) + 56 * wa;
              outG = outG * (1 - wa) + 189 * wa;
              outB = outB * (1 - wa) + 248 * wa;
              outA = Math.min(0.82, outA + wa);
            }
          }

          const finalAlpha = Math.round(Math.max(0, Math.min(1, outA)) * 235);
          if (finalAlpha > 2) {
            for (let sy = 0; sy < step && py + sy < size.y; sy++) {
              for (let sx = 0; sx < step && px + sx < size.x; sx++) {
                const idx = ((py + sy) * size.x + (px + sx)) * 4;
                data[idx] = Math.round(outR);
                data[idx + 1] = Math.round(outG);
                data[idx + 2] = Math.round(outB);
                data[idx + 3] = finalAlpha;
              }
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      return tile;
    },
  });

  return new (CompositeGrid as any)({
    opacity: 0.92,
    zIndex: 250,
    tileSize: 256,
  });
}

function createLightningDensityGridLayer(
  strikes: LightningStrike[],
  stormCenter: [number, number],
  opacityFraction: number,
  windowMode: LightningDensityWindow
): L.GridLayer {
  const windowBoost = windowMode === '15m' ? 1.0 : windowMode === '1h' ? 1.35 : 1.7;
  const sigmaDegSq = 0.016; // ~14 km Gaussian kernel radius

  const DensityGrid = L.GridLayer.extend({
    createTile(coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      if (!ctx || opacityFraction <= 0.01 || strikes.length === 0) return tile;

      const step = 4;
      const imgData = ctx.createImageData(size.x, size.y);
      const data = imgData.data;

      // Bounding check for tile to skip empty ocean/land tiles rapidly
      const nw = tileCoordToLatLon(coords.x, coords.y, coords.z);
      const se = tileCoordToLatLon(coords.x + 1, coords.y + 1, coords.z);
      const minLat = Math.min(nw.lat, se.lat) - 0.8;
      const maxLat = Math.max(nw.lat, se.lat) + 0.8;
      const minLon = Math.min(nw.lon, se.lon) - 0.8;
      const maxLon = Math.max(nw.lon, se.lon) + 0.8;

      const nearbyStrikes = strikes.filter(
        (s) => s.lat >= minLat && s.lat <= maxLat && s.lon >= minLon && s.lon <= maxLon
      );
      const stormNearby =
        stormCenter[0] >= minLat - 1.4 &&
        stormCenter[0] <= maxLat + 1.4 &&
        stormCenter[1] >= minLon - 1.4 &&
        stormCenter[1] <= maxLon + 1.4;

      if (nearbyStrikes.length === 0 && !stormNearby) {
        return tile;
      }

      for (let py = 0; py < size.y; py += step) {
        const { lat } = tileCoordToLatLon(coords.x, coords.y + py / size.y, coords.z);
        for (let px = 0; px < size.x; px += step) {
          const { lon } = tileCoordToLatLon(coords.x + px / size.x, coords.y, coords.z);

          let field = 0;
          for (let i = 0; i < nearbyStrikes.length; i++) {
            const s = nearbyStrikes[i];
            const dLat = lat - s.lat;
            const dLon = lon - s.lon;
            const d2 = dLat * dLat + dLon * dLon;
            if (d2 < sigmaDegSq * 5) {
              const weight = s.polarity === 'CG+' ? 1.35 : s.polarity === 'CG-' ? 1.05 : 0.72;
              field += weight * Math.exp(-d2 / sigmaDegSq);
            }
          }

          if (stormNearby) {
            const sDLat = lat - stormCenter[0];
            const sDLon = lon - stormCenter[1];
            const r2 = sDLat * sDLat + sDLon * sDLon;
            if (r2 < 2.2) {
              const r = Math.sqrt(r2);
              const eyewallRing = Math.exp(-Math.pow(r - 0.42, 2) / 0.11) * 1.45;
              const outerBand = Math.exp(-Math.pow(r - 1.05, 2) / 0.25) * 0.85;
              field += eyewallRing + outerBand;
            }
          }

          const intensity = Math.min(1, (field * windowBoost) / 2.9);
          if (intensity < 0.08) continue;

          // Sky -> Emerald -> Amber -> Rose -> Magenta ramp
          let r = 56;
          let g = 189;
          let b = 248;
          if (intensity < 0.3) {
            const k = intensity / 0.3;
            r = Math.round(14 + k * (16 - 14));
            g = Math.round(165 + k * (185 - 165));
            b = Math.round(233 + k * (129 - 233));
          } else if (intensity < 0.58) {
            const k = (intensity - 0.3) / 0.28;
            r = Math.round(16 + k * (250 - 16));
            g = Math.round(185 + k * (204 - 185));
            b = Math.round(129 + k * (21 - 129));
          } else if (intensity < 0.82) {
            const k = (intensity - 0.58) / 0.24;
            r = Math.round(250 + k * (244 - 250));
            g = Math.round(204 + k * (63 - 204));
            b = Math.round(21 + k * (94 - 21));
          } else {
            const k = (intensity - 0.82) / 0.18;
            r = Math.round(244 + k * (232 - 244));
            g = Math.round(63 + k * (121 - 63));
            b = Math.round(94 + k * (249 - 94));
          }

          const alpha = Math.round(Math.min(0.84, opacityFraction * (0.18 + intensity * 0.72)) * 255);
          for (let sy = 0; sy < step && py + sy < size.y; sy++) {
            for (let sx = 0; sx < step && px + sx < size.x; sx++) {
              const idx = ((py + sy) * size.x + (px + sx)) * 4;
              data[idx] = r;
              data[idx + 1] = g;
              data[idx + 2] = b;
              data[idx + 3] = alpha;
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      return tile;
    },
  });

  return new (DensityGrid as any)({
    opacity: 0.92,
    zIndex: 265,
    tileSize: 256,
  });
}

export const MeteoIntelligenceWorkspace: React.FC<MeteoIntelligenceWorkspaceProps> = ({
  station,
  unit,
  onSelectStation,
  onSwitchView,
  onOpenSearchModal,
}) => {
  const obs = MeteorologicalApiService.getCurrentObservation(station.id);
  const hourly = MeteorologicalApiService.getHourlyForecast(station.id);
  const daily = MeteorologicalApiService.getDailyForecast(station.id);
  const alerts = MeteorologicalApiService.getAlerts();
  const allStations = MeteorologicalApiService.getStations();

  // HUD Panels State
  const [blendLayers, setBlendLayers] = useState<AtmosphericBlendMap>(DEFAULT_ATMOSPHERIC_BLEND);
  const [isLayerBlenderOpen, setIsLayerBlenderOpen] = useState(true);
  const [isAnalyticsDockOpen, setIsAnalyticsDockOpen] = useState(true);
  const [isAiQuickCardOpen, setIsAiQuickCardOpen] = useState(true);
  const [isWindRoseOpen, setIsWindRoseOpen] = useState(false);
  const [isDispersionOpen, setIsDispersionOpen] = useState(false);
  const [isClimateOpen, setIsClimateOpen] = useState(false);
  const [isUvOzoneOpen, setIsUvOzoneOpen] = useState(false);
  const [isLightningOpen, setIsLightningOpen] = useState(false);
  const [isSkewTOpen, setIsSkewTOpen] = useState(false);
  const [skewTMode, setSkewTMode] = useState<'single' | 'compare'>('single');
  const [showStormCard, setShowStormCard] = useState(true);
  const [showStormTrack, setShowStormTrack] = useState(true);
  const [isFavoriteLocation, setIsFavoriteLocation] = useState(false);

  // Real-time Lightning Stroke Density & Counter States
  const [isLightningStreaming, setIsLightningStreaming] = useState(true);
  const [showLightningDensityOverlay, setShowLightningDensityOverlay] = useState(true);
  const [lightningDensityOpacity, setLightningDensityOpacity] = useState(85);
  const [showLightningPerimeterRings, setShowLightningPerimeterRings] = useState(true);
  const [lightningPolarityFilter, setLightningPolarityFilter] = useState<LightningPolarityFilter>('ALL');
  const [lightningDensityWindow, setLightningDensityWindow] = useState<LightningDensityWindow>('15m');

  // Timeline State
  const [timelineOffsetHours, setTimelineOffsetHours] = useState(0);
  const [isTimelinePlaying, setIsTimelinePlaying] = useState(false);
  const [timelineMode, setTimelineMode] = useState<'Now' | 'Forecast' | 'History'>('Now');
  const [timelineSpeed, setTimelineSpeed] = useState(1);

  // Live Lightning Ticker + UTC Clock
  const [lightningTick, setLightningTick] = useState(0);
  const [utcNowStr, setUtcNowStr] = useState(() => new Date().toISOString().slice(11, 16) + ' UTC');

  // Active left rail item & Workspace theater selector
  const [activeRailKey, setActiveRailKey] = useState<string>('dashboard');
  const [workspaceSector, setWorkspaceSector] = useState<'Global Ops' | 'North Atlantic' | 'Horn of Africa' | 'Europe Sector' | 'Indo-Pacific'>('Global Ops');
  const [isWorkspaceMenuOpen, setIsWorkspaceMenuOpen] = useState(false);

  // Map refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const compositeGridRef = useRef<L.GridLayer | null>(null);
  const lightningDensityLayerRef = useRef<L.GridLayer | null>(null);
  const vectorGroupRef = useRef<L.LayerGroup | null>(null);
  const lightningGroupRef = useRef<L.LayerGroup | null>(null);
  const dispersionPolygonRef = useRef<L.LayerGroup | null>(null);
  const prevStationIdRef = useRef<string>(station.id);

  // Dynamic Tropical Storm EVELYN coordinates positioned ~480km ESE of active station
  const stormCenter = useMemo<[number, number]>(() => {
    const lat = Math.max(-52, Math.min(52, station.lat - 1.65 + timelineOffsetHours * 0.06));
    const lon = station.lon + 4.85 + timelineOffsetHours * 0.14;
    return [lat, lon];
  }, [station.lat, station.lon, timelineOffsetHours]);

  // Update live UTC clock
  useEffect(() => {
    const t = setInterval(() => {
      setUtcNowStr(new Date().toISOString().slice(11, 16) + ' UTC');
    }, 15000);
    return () => clearInterval(t);
  }, []);

  // Lightning live tick
  useEffect(() => {
    if (!blendLayers.lightning.enabled || !isLightningStreaming) return;
    const interval = setInterval(() => {
      setLightningTick((p) => (p + 1) % 10000);
    }, 2400);
    return () => clearInterval(interval);
  }, [blendLayers.lightning.enabled, isLightningStreaming]);

  // Timeline animation loop
  useEffect(() => {
    if (!isTimelinePlaying) return;
    const interval = setInterval(() => {
      setTimelineOffsetHours((prev) => {
        const next = prev >= 24 ? -12 : prev + 1;
        setTimelineMode(next === 0 ? 'Now' : next < 0 ? 'History' : 'Forecast');
        return next;
      });
    }, 1100 / timelineSpeed);
    return () => clearInterval(interval);
  }, [isTimelinePlaying, timelineSpeed]);

  const lightningStrikes = useMemo(
    () => generateStationLightningStrikes(station, obs, lightningTick),
    [station, obs, lightningTick]
  );

  // Initialize Leaflet dark map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [station.lat - 0.6, station.lon + 2.1],
      zoom: 6,
      zoomControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri &copy; OpenStreetMap',
      maxNativeZoom: 16,
      maxZoom: 19,
    }).addTo(map);

    const vectorGroup = L.layerGroup().addTo(map);
    const lightningGroup = L.layerGroup().addTo(map);
    const dispersionPolygon = L.layerGroup().addTo(map);

    mapRef.current = map;
    vectorGroupRef.current = vectorGroup;
    lightningGroupRef.current = lightningGroup;
    dispersionPolygonRef.current = dispersionPolygon;

    const handleResize = () => map.invalidateSize();
    window.addEventListener('resize', handleResize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && mapContainerRef.current
        ? new ResizeObserver(() => map.invalidateSize({ animate: false }))
        : null;
    if (resizeObserver && mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Fly to active station + cyclone sector whenever station switches
  useEffect(() => {
    if (prevStationIdRef.current === station.id) return;
    prevStationIdRef.current = station.id;
    safeFlyTo(mapRef.current, station.lat - 0.6, station.lon + 2.1, 6, { duration: 1.1 });
  }, [station.id, station.lat, station.lon]);

  // Invalidate map dimensions when right dock toggles
  useEffect(() => {
    const t = setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 140);
    return () => clearTimeout(t);
  }, [isAnalyticsDockOpen, isLayerBlenderOpen]);

  // Update composite Canvas GridLayer when blend sliders or timeline changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (compositeGridRef.current) {
      map.removeLayer(compositeGridRef.current);
      compositeGridRef.current = null;
    }

    const grid = createMeteoCompositeGridLayer(
      blendLayers,
      stormCenter[0],
      stormCenter[1],
      station.lat,
      station.lon,
      timelineOffsetHours,
      obs.windDirectionDeg
    );
    grid.addTo(map);
    compositeGridRef.current = grid;
  }, [blendLayers, stormCenter, station.lat, station.lon, timelineOffsetHours, obs.windDirectionDeg]);

  // Render vector overlays: Wind vectors, Pressure isobars, Visibility ring, Station pins, and Storm EVELYN track
  useEffect(() => {
    const group = vectorGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // 1. Isobaric Pressure Contours around Storm EVELYN
    if (blendLayers.pressure.enabled) {
      const pOpacity = (blendLayers.pressure.opacity / 100) * 0.72;
      [
        { radiusM: 120000, hpa: '985 hPa', color: '#a855f7' },
        { radiusM: 250000, hpa: '996 hPa', color: '#38bdf8' },
        { radiusM: 410000, hpa: '1008 hPa', color: '#22d3ee' },
      ].forEach((ring) => {
        L.circle(stormCenter, {
          radius: ring.radiusM,
          color: ring.color,
          weight: 1.4,
          dashArray: '5,5',
          fillOpacity: 0.03 * (blendLayers.pressure.opacity / 100),
          opacity: pOpacity,
        }).addTo(group);
      });
    }

    // 2. Visibility Range Ring around Active Station
    if (blendLayers.visibility.enabled) {
      L.circle([station.lat, station.lon], {
        radius: Math.max(15000, obs.visibilityKm * 8000),
        color: '#10b981',
        weight: 1.6,
        dashArray: '4,4',
        fillColor: '#10b981',
        fillOpacity: 0.08 * (blendLayers.visibility.opacity / 100),
        opacity: (blendLayers.visibility.opacity / 100) * 0.85,
      }).addTo(group);
    }

    // 3. Wind Vector Arrows across regional grid
    if (blendLayers.wind.enabled) {
      const windAlpha = Math.max(0.25, blendLayers.wind.opacity / 100);
      const offsets: [number, number][] = [
        [-2.2, -2.5],
        [-2.0, 0.2],
        [-1.8, 3.0],
        [0.4, -2.8],
        [0.5, 0.3],
        [0.8, 3.1],
        [2.6, -2.0],
        [2.4, 1.0],
        [2.2, 4.0],
      ];
      offsets.forEach(([dLat, dLon], idx) => {
        const ptLat = station.lat + dLat;
        const ptLon = station.lon + dLon;
        const rot = (obs.windDirectionDeg + idx * 18 + timelineOffsetHours * 5) % 360;
        const icon = L.divIcon({
          className: 'meteo-wind-arrow',
          html: `<div style="transform: rotate(${rot}deg); opacity: ${windAlpha}; color: #22d3ee; font-size: 15px; font-weight: 700; text-shadow: 0 0 6px rgba(34,211,238,0.8);">↑</div>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        });
        L.marker([ptLat, ptLon], { icon, interactive: false }).addTo(group);
      });
    }

    // 4. Tropical Storm EVELYN Vortex + Track & Uncertainty Cone
    if (showStormTrack) {
      const trackCoords: [number, number][] = [
        [stormCenter[0] - 2.4, stormCenter[1] - 2.6],
        [stormCenter[0] - 1.2, stormCenter[1] - 1.3],
        stormCenter,
        [stormCenter[0] + 1.5, stormCenter[1] + 1.7],
        [stormCenter[0] + 3.1, stormCenter[1] + 3.6],
        [stormCenter[0] + 4.8, stormCenter[1] + 5.7],
      ];

      // Forecast Uncertainty Cone Polygon
      const conePolygon: [number, number][] = [
        stormCenter,
        [stormCenter[0] + 1.9, stormCenter[1] + 1.1],
        [stormCenter[0] + 3.9, stormCenter[1] + 2.7],
        [stormCenter[0] + 5.8, stormCenter[1] + 4.7],
        [stormCenter[0] + 3.8, stormCenter[1] + 6.7],
        [stormCenter[0] + 2.3, stormCenter[1] + 4.4],
        [stormCenter[0] + 1.0, stormCenter[1] + 2.2],
      ];

      L.polygon(conePolygon, {
        color: '#a855f7',
        weight: 1.5,
        dashArray: '4,4',
        fillColor: '#a855f7',
        fillOpacity: 0.14,
      }).addTo(group);

      L.polyline(trackCoords, {
        color: '#e879f9',
        weight: 2.8,
        dashArray: '6,5',
      }).addTo(group);

      trackCoords.slice(3).forEach((pt, idx) => {
        L.circleMarker(pt, {
          radius: 4.5,
          color: '#ffffff',
          weight: 1.5,
          fillColor: '#a855f7',
          fillOpacity: 0.95,
        })
          .bindTooltip(`EVELYN +${(idx + 1) * 12}h Forecast`, { direction: 'top' })
          .addTo(group);
      });
    }

    // Cyclone Vortex Marker
    const cycloneIcon = L.divIcon({
      className: 'cyclone-vortex-icon',
      html: `<div style="width:42px;height:42px;border-radius:9999px;background:radial-gradient(circle, rgba(255,255,255,0.95) 0%, rgba(239,68,68,0.9) 28%, rgba(245,158,11,0.75) 55%, rgba(168,85,247,0.45) 85%, transparent 100%);display:flex;align-items:center;justify-content:center;border:2px solid rgba(255,255,255,0.75);box-shadow:0 0 22px rgba(244,63,94,0.8);">
        <div style="width:10px;height:10px;border-radius:9999px;background:#090f1e;border:2px solid #fff;"></div>
      </div>`,
      iconSize: [42, 42],
      iconAnchor: [21, 21],
    });

    L.marker(stormCenter, { icon: cycloneIcon })
      .on('click', () => setShowStormCard(true))
      .bindTooltip('Tropical Storm EVELYN (Cat 1 · 985 hPa)', { direction: 'top' })
      .addTo(group);

    // 5. Global Weather Stations Temperature Pins
    allStations.forEach((st) => {
      const stObs = MeteorologicalApiService.getCurrentObservation(st.id);
      const isActive = st.id === station.id;
      const pinIcon = L.divIcon({
        className: 'meteo-station-pin',
        html: `<div style="display:flex;align-items:center;gap:5px;padding:3px 7px;border-radius:8px;background:${
          isActive ? 'rgba(8,145,178,0.95)' : 'rgba(9,15,30,0.88)'
        };border:1px solid ${
          isActive ? '#67e8f9' : 'rgba(100,116,139,0.65)'
        };color:#f8fafc;font-family:monospace;font-size:10px;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.5);">
          <span style="font-weight:700;">${escapeHtml(st.city)}</span>
          <span style="color:${isActive ? '#ecfeff' : '#38bdf8'};font-weight:700;">${formatTemp(stObs.temperatureC, unit)}</span>
        </div>`,
        iconSize: [110, 24],
        iconAnchor: [55, 12],
      });

      L.marker([st.lat, st.lon], { icon: pinIcon })
        .on('click', () => onSelectStation(st))
        .addTo(group);
    });

    // 6. Offshore Marine Buoys & Wave Telemetry (when Waves / Marine active)
    if (blendLayers.waves.enabled) {
      const buoys = [
        { id: 'BUOY-41025', dLat: -0.9, dLon: 3.1, waveM: 4.8, periodS: 11, sstC: 26.4 },
        { id: 'BUOY-44017', dLat: -2.2, dLon: 4.2, waveM: 6.1, periodS: 13, sstC: 27.1 },
        { id: 'BUOY-41002', dLat: -0.2, dLon: 5.5, waveM: 3.9, periodS: 10, sstC: 25.8 },
      ];
      buoys.forEach((b) => {
        const bLat = station.lat + b.dLat;
        const bLon = station.lon + b.dLon;
        const buoyIcon = L.divIcon({
          className: 'meteo-marine-buoy',
          html: `<div style="display:flex;align-items:center;gap:4px;padding:2px 6px;border-radius:6px;background:rgba(15,23,42,0.92);border:1px solid rgba(56,189,248,0.75);color:#bae6fd;font-family:monospace;font-size:9px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.45);">
            <span style="color:#38bdf8;font-weight:700;">⚓ ${b.waveM}m</span>
            <span style="color:#94a3b8;">${b.periodS}s · ${b.sstC}°C</span>
          </div>`,
          iconSize: [115, 20],
          iconAnchor: [57, 10],
        });
        L.marker([bLat, bLon], { icon: buoyIcon })
          .bindTooltip(`${b.id} · Sig Wave ${b.waveM}m @ ${b.periodS}s · SST ${b.sstC}°C`, { direction: 'top' })
          .addTo(group);
      });
    }
  }, [
    blendLayers,
    stormCenter,
    showStormTrack,
    station,
    obs,
    allStations,
    unit,
    timelineOffsetHours,
    onSelectStation,
  ]);

  // Render real-time Lightning Stroke Density Heatmap GridLayer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (lightningDensityLayerRef.current) {
      map.removeLayer(lightningDensityLayerRef.current);
      lightningDensityLayerRef.current = null;
    }

    if (!blendLayers.lightning.enabled || !showLightningDensityOverlay) return;

    const combinedOpacity =
      (blendLayers.lightning.opacity / 100) * (lightningDensityOpacity / 100);
    const grid = createLightningDensityGridLayer(
      lightningStrikes,
      stormCenter,
      combinedOpacity,
      lightningDensityWindow
    );
    grid.addTo(map);
    lightningDensityLayerRef.current = grid;
  }, [
    blendLayers.lightning,
    showLightningDensityOverlay,
    lightningDensityOpacity,
    lightningDensityWindow,
    lightningStrikes,
    stormCenter,
  ]);

  // Render real-time GLM Lightning Strike Markers + 8/15/30 km Terminal Perimeter Rings
  useEffect(() => {
    const group = lightningGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (!blendLayers.lightning.enabled) return;

    if (showLightningPerimeterRings) {
      [
        { radiusM: 8000, color: '#f43f5e', label: '8 km Ramp Ground Stop Ring' },
        { radiusM: 15000, color: '#f59e0b', label: '15 km Terminal Lightning Alert Ring' },
        { radiusM: 30000, color: '#38bdf8', label: '30 km Vicinity Advisory Ring' },
      ].forEach((ring) => {
        L.circle([station.lat, station.lon], {
          radius: ring.radiusM,
          color: ring.color,
          weight: 1.2,
          dashArray: '4,4',
          fillOpacity: 0.02,
          opacity: 0.65,
        })
          .bindTooltip(ring.label, { direction: 'top' })
          .addTo(group);
      });
    }

    const lOpacity = Math.max(0.25, blendLayers.lightning.opacity / 100);
    const filteredStrikes =
      lightningPolarityFilter === 'ALL'
        ? lightningStrikes
        : lightningStrikes.filter((s) => s.polarity === lightningPolarityFilter);

    filteredStrikes.forEach((strike) => {
      const isCgPlus = strike.polarity === 'CG+';
      const isIc = strike.polarity === 'IC';
      const strokeHex = isCgPlus ? '#f43f5e' : isIc ? '#38bdf8' : '#facc15';
      const isFresh = strike.ageSeconds <= 25;

      if (isFresh) {
        L.circleMarker([strike.lat, strike.lon], {
          radius: isCgPlus ? 14 : 11,
          color: strokeHex,
          weight: 1,
          fillOpacity: 0,
          opacity: 0.55 * lOpacity,
          interactive: false,
        }).addTo(group);
      }

      L.circleMarker([strike.lat, strike.lon], {
        radius: isCgPlus ? 7.5 : 5.5,
        color: strokeHex,
        weight: 1.6,
        fillColor: strokeHex,
        fillOpacity: (isFresh ? 0.55 : 0.28) * lOpacity,
        opacity: 0.9 * lOpacity,
      })
        .bindTooltip(
          `${strike.id} · ${strike.polarity} · ${strike.peakCurrentKa > 0 ? `+${strike.peakCurrentKa}` : strike.peakCurrentKa} kA · ${strike.timestampUtc}`,
          { direction: 'top' }
        )
        .addTo(group);
    });
  }, [
    blendLayers.lightning,
    lightningStrikes,
    lightningPolarityFilter,
    showLightningPerimeterRings,
    station.lat,
    station.lon,
  ]);

  const handleBlendLayerChange = (key: BlendLayerKey, patch: Partial<BlendLayerState>) => {
    setBlendLayers((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  };

  const handleApplyLayerPreset = (preset: 'storm' | 'aviation' | 'marine' | 'reset') => {
    if (preset === 'reset') {
      setBlendLayers(DEFAULT_ATMOSPHERIC_BLEND);
      return;
    }
    if (preset === 'storm') {
      setBlendLayers({
        ...DEFAULT_ATMOSPHERIC_BLEND,
        wind: { enabled: true, opacity: 90 },
        rainfall: { enabled: true, opacity: 95 },
        clouds: { enabled: true, opacity: 80 },
        pressure: { enabled: true, opacity: 75 },
        satellite: { enabled: true, opacity: 85 },
        lightning: { enabled: true, opacity: 100 },
        temperature: { enabled: false, opacity: 50 },
        waves: { enabled: false, opacity: 60 },
      });
    } else if (preset === 'aviation') {
      setBlendLayers({
        ...DEFAULT_ATMOSPHERIC_BLEND,
        wind: { enabled: true, opacity: 95 },
        clouds: { enabled: true, opacity: 80 },
        visibility: { enabled: true, opacity: 90 },
        lightning: { enabled: true, opacity: 100 },
        pressure: { enabled: true, opacity: 65 },
        rainfall: { enabled: true, opacity: 60 },
        waves: { enabled: false, opacity: 40 },
      });
    } else if (preset === 'marine') {
      setBlendLayers({
        ...DEFAULT_ATMOSPHERIC_BLEND,
        waves: { enabled: true, opacity: 95 },
        wind: { enabled: true, opacity: 90 },
        pressure: { enabled: true, opacity: 80 },
        visibility: { enabled: true, opacity: 70 },
        rainfall: { enabled: true, opacity: 70 },
        airQuality: { enabled: false, opacity: 40 },
      });
    }
  };

  const handleSelectWorkspaceSector = (
    sector: 'Global Ops' | 'North Atlantic' | 'Horn of Africa' | 'Europe Sector' | 'Indo-Pacific'
  ) => {
    setWorkspaceSector(sector);
    setIsWorkspaceMenuOpen(false);
    const sectorStations: Record<typeof sector, string> = {
      'Global Ops': station.id,
      'North Atlantic': 'KJFK',
      'Horn of Africa': 'HAAA',
      'Europe Sector': 'EGLL',
      'Indo-Pacific': 'RJTT',
    };
    const match = allStations.find((s) => s.id === sectorStations[sector]);
    if (match && match.id !== station.id) {
      onSelectStation(match);
    } else if (sector === 'Global Ops') {
      safeFlyTo(mapRef.current, 20, 10, 2, { duration: 1.0 });
    }
  };

  const handleRailAction = (key: string, layerKey?: BlendLayerKey, targetView?: ViewMode) => {
    setActiveRailKey(key);
    if (layerKey) {
      setBlendLayers((prev) => ({
        ...prev,
        [layerKey]: { ...prev[layerKey], enabled: !prev[layerKey].enabled },
      }));
      setIsLayerBlenderOpen(true);
      if (layerKey === 'lightning') {
        setIsUvOzoneOpen(false);
        setIsClimateOpen(false);
        setIsDispersionOpen(false);
        setIsWindRoseOpen(false);
        setIsAiQuickCardOpen(false);
        setIsLightningOpen(true);
      }
      return;
    }
    if (targetView) {
      onSwitchView(targetView);
      return;
    }
    if (key === 'dashboard') {
      safeFlyTo(mapRef.current, station.lat - 0.6, station.lon + 2.1, 6, { duration: 0.9 });
    } else if (key === 'live') {
      safeFlyTo(mapRef.current, station.lat, station.lon, 8, { duration: 0.9 });
    } else if (key === 'skewtGenerator') {
      setSkewTMode('single');
      setIsSkewTOpen(true);
    } else if (key === 'skewtCompare') {
      setSkewTMode('compare');
      setIsSkewTOpen(true);
    } else if (key === 'solarUv') {
      setIsWindRoseOpen(false);
      setIsDispersionOpen(false);
      setIsClimateOpen(false);
      setIsAiQuickCardOpen(false);
      setIsLightningOpen(false);
      setIsUvOzoneOpen(true);
    }
  };

  const stationSounding = useMemo(
    () => MeteorologicalApiService.getSounding(station.id),
    [station.id, obs.timestamp]
  );

  const railItems: {
    key: string;
    label: string;
    icon: React.FC<{ className?: string }>;
    layerKey?: BlendLayerKey;
    targetView?: ViewMode;
    badge?: string;
  }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'live', label: 'Live Weather', icon: Activity },
    { key: 'radar', label: 'Radar', icon: Radio, targetView: 'imss' },
    { key: 'skewtDesk', label: 'Skew-T Desk', icon: Activity, targetView: 'sounding' },
    { key: 'skewtGenerator', label: 'Skew-T Modal', icon: Flame },
    { key: 'skewtCompare', label: 'Skew-T Compare', icon: ArrowLeftRight },
    { key: 'wind', label: 'Wind', icon: Wind, layerKey: 'wind' },
    { key: 'rainfall', label: 'Rainfall', icon: CloudRain, layerKey: 'rainfall' },
    { key: 'temperature', label: 'Temperature', icon: Thermometer, layerKey: 'temperature' },
    { key: 'clouds', label: 'Clouds', icon: Cloud, layerKey: 'clouds' },
    { key: 'satellite', label: 'Satellite', icon: Satellite, layerKey: 'satellite' },
    { key: 'lightning', label: 'Lightning', icon: Zap, layerKey: 'lightning' },
    { key: 'solarUv', label: 'Solar UV & Dose', icon: Sun },
    { key: 'airQuality', label: 'Air Quality', icon: Sparkles, layerKey: 'airQuality' },
    { key: 'marine', label: 'Marine & Swell', icon: Anchor, layerKey: 'waves' },
    { key: 'aviation', label: 'Aviation', icon: Plane, targetView: 'maps' },
    { key: 'alerts', label: 'Alerts', icon: AlertTriangle, targetView: 'alerts', badge: String(alerts.length) },
    { key: 'climate', label: 'Climate Analytics', icon: Database, targetView: 'analytics' },
    { key: 'reports', label: 'Reports', icon: FileText, targetView: 'reports' },
    { key: 'api', label: 'API Access', icon: Terminal, targetView: 'sql' },
    { key: 'settings', label: 'Settings', icon: Settings, targetView: 'settings' },
  ];

  const coordsFormatted = `${Math.abs(station.lat).toFixed(2)}°${station.lat >= 0 ? 'N' : 'S'}, ${Math.abs(station.lon).toFixed(2)}°${station.lon >= 0 ? 'E' : 'W'}`;

  return (
    <div className="flex-1 flex flex-col bg-[#060a14] text-slate-100 h-full min-h-0 overflow-hidden select-none">
      {/* ── 1. WORKSPACE COMMAND SUB-BAR ── */}
      <div className="bg-[#080f20] border-b border-slate-800/90 px-2 sm:px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 z-20 overflow-x-auto scrollbar-none">
        {/* Left: Search & Active Location Chip */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenSearchModal('')}
            className="flex items-center gap-1.5 sm:gap-2 bg-[#050914] hover:bg-slate-900 border border-slate-700/80 hover:border-cyan-500/70 rounded-lg px-2 sm:px-2.5 py-1.5 text-xs text-slate-300 transition-colors w-32 sm:w-48 shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="truncate text-slate-400">Search...</span>
            <kbd className="hidden sm:inline-block ml-auto text-[9px] font-mono bg-slate-800 text-slate-400 px-1 rounded border border-slate-700">
              ⌘K
            </kbd>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 bg-[#050914] border border-slate-800 rounded-lg px-2 sm:px-2.5 py-1 max-w-[170px] sm:max-w-xs shrink-0">
            <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-white truncate leading-tight">
                {station.city}, {station.country}
              </div>
              <div className="text-[9px] font-mono text-slate-400 tabular-nums leading-tight">
                {coordsFormatted} · {station.icao}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsFavoriteLocation((f) => !f)}
              className="p-0.5 text-slate-400 hover:text-amber-400 transition-colors"
              title="Bookmark Station Sector"
            >
              <Star className={`w-3.5 h-3.5 ${isFavoriteLocation ? 'fill-amber-400 text-amber-400' : ''}`} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => safeFlyTo(mapRef.current, stormCenter[0], stormCenter[1], 6, { duration: 0.9 })}
            className="hidden sm:flex items-center gap-1.5 bg-amber-950/50 hover:bg-amber-900/60 border border-amber-500/50 text-amber-200 px-2.5 py-1 rounded-lg text-[11px] font-mono transition-colors"
            title="Center map on Tropical Storm EVELYN vortex"
          >
            <Crosshair className="w-3 h-3 text-amber-400" />
            <span>Storm EVELYN</span>
          </button>
        </div>

        {/* Right: Quick Panel Toggles & Live Status */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSkewTMode('single');
              setIsSkewTOpen((v) => {
                const next = !(v && skewTMode === 'single');
                if (next) {
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsDispersionOpen(false);
                  setIsWindRoseOpen(false);
                  setIsAiQuickCardOpen(false);
                  setIsLightningOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isSkewTOpen && skewTMode === 'single'
                ? 'bg-cyan-600/25 border-cyan-400/70 text-cyan-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-cyan-500/60'
            }`}
            title="Interactive Skew-T Log-P Thermodynamic Diagram Generator (CAPE & Parcel Lift)"
          >
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>Skew-T Generator</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSkewTMode('compare');
              setIsSkewTOpen((v) => {
                const next = !(v && skewTMode === 'compare');
                if (next) {
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsDispersionOpen(false);
                  setIsWindRoseOpen(false);
                  setIsAiQuickCardOpen(false);
                  setIsLightningOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isSkewTOpen && skewTMode === 'compare'
                ? 'bg-cyan-600/25 border-cyan-400/70 text-cyan-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-cyan-500/60'
            }`}
            title="Multi-Station Skew-T Comparison & Regional Instability Gradients"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-cyan-400" />
            <span>Compare Skew-T</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsLightningOpen((v) => {
                const next = !v;
                if (next) {
                  setBlendLayers((prev) => ({
                    ...prev,
                    lightning: { ...prev.lightning, enabled: true },
                  }));
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsDispersionOpen(false);
                  setIsWindRoseOpen(false);
                  setIsAiQuickCardOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isLightningOpen
                ? 'bg-amber-600/25 border-amber-400/70 text-amber-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-amber-500/60'
            }`}
            title="Real-Time GLM Lightning Stroke Density Overlay & Strike Counter"
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>Lightning</span>
            <span className="text-[10px] font-bold text-amber-300 tabular-nums">
              {lightningStrikes.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsUvOzoneOpen((v) => {
                const next = !v;
                if (next) {
                  setIsLightningOpen(false);
                  setIsClimateOpen(false);
                  setIsDispersionOpen(false);
                  setIsWindRoseOpen(false);
                  setIsAiQuickCardOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isUvOzoneOpen
                ? 'bg-amber-600/25 border-amber-400/70 text-amber-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-amber-500/60'
            }`}
            title="Real-Time Solar UV Index & Atmospheric Ozone Telemetry"
          >
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            <span>Solar UV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsClimateOpen((v) => {
                const next = !v;
                if (next) {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsDispersionOpen(false);
                  setIsWindRoseOpen(false);
                  setIsAiQuickCardOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isClimateOpen
                ? 'bg-amber-600/25 border-amber-400/70 text-amber-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-amber-500/60'
            }`}
            title="Historical Climate Anomalies & ERA5 Trends"
          >
            <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
            <span>Climate</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsDispersionOpen((v) => {
                const next = !v;
                if (next) {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsWindRoseOpen(false);
                  setIsAiQuickCardOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isDispersionOpen
                ? 'bg-amber-600/25 border-amber-400/70 text-amber-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-amber-500/60'
            }`}
            title="Gaussian Plume Atmospheric Dispersion Model"
          >
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            <span>Dispersion</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsWindRoseOpen((v) => {
                const next = !v;
                if (next) {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsDispersionOpen(false);
                  setIsAiQuickCardOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isWindRoseOpen
                ? 'bg-cyan-600/25 border-cyan-400/70 text-cyan-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-cyan-500/60'
            }`}
            title="Analyze directional wind persistence & speed brackets"
          >
            <Wind className="w-3.5 h-3.5 text-cyan-400" />
            <span>Wind Rose</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsAiQuickCardOpen((v) => {
                const next = !v;
                if (next) {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsDispersionOpen(false);
                  setIsWindRoseOpen(false);
                }
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isAiQuickCardOpen
                ? 'bg-cyan-600/25 border-cyan-400/70 text-cyan-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-sky-500/60'
            }`}
          >
            <Bot className="w-3.5 h-3.5 text-sky-400" />
            <span>AI Assistant</span>
          </button>

          <button
            type="button"
            onClick={() => setIsLayerBlenderOpen((v) => !v)}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isLayerBlenderOpen
                ? 'bg-cyan-950/70 border-cyan-500/60 text-cyan-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-cyan-500/50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Layers</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAnalyticsDockOpen((v) => !v)}
            className={`flex px-2.5 py-1 rounded-lg text-xs font-mono border items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isAnalyticsDockOpen
                ? 'bg-cyan-950/70 border-cyan-500/60 text-cyan-200'
                : 'bg-[#050914] border-slate-700/80 text-slate-300 hover:border-cyan-500/50'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5 text-cyan-400" />
            <span>Analytics</span>
          </button>

          <div className="hidden xl:flex items-center gap-2 bg-[#050914] border border-slate-800 rounded-lg px-2.5 py-1 text-[10px] font-mono tabular-nums">
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 font-bold">
              LIVE
            </span>
            <span className="text-slate-300">{utcNowStr}</span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsWorkspaceMenuOpen((o) => !o)}
              className="flex items-center gap-1.5 bg-[#050914] hover:bg-slate-900 border border-slate-700/80 hover:border-cyan-500/60 rounded-lg px-2.5 py-1 text-[10px] font-mono text-slate-200 transition-colors"
              title="Switch Operational Theater"
            >
              <Globe className="w-3 h-3 text-cyan-400" />
              <span className="hidden sm:inline">{workspaceSector}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>
            {isWorkspaceMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-48 bg-[#0b1324] border border-slate-700 rounded-xl shadow-2xl p-1 z-[500] text-[11px] font-mono space-y-0.5">
                {(['Global Ops', 'North Atlantic', 'Horn of Africa', 'Europe Sector', 'Indo-Pacific'] as const).map(
                  (sector) => (
                    <button
                      key={sector}
                      type="button"
                      onClick={() => handleSelectWorkspaceSector(sector)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors ${
                        workspaceSector === sector
                          ? 'bg-cyan-600 text-white font-semibold'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {sector}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── 2. MAIN THREE-PANE WORKSTATION BODY ── */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* LEFT OPERATIONAL NAVIGATION RAIL */}
        <aside className="w-44 xl:w-48 bg-[#070d1b] border-r border-slate-800/90 hidden md:flex flex-col py-2 px-2 overflow-y-auto shrink-0 justify-between">
          <div className="space-y-0.5">
            <div className="px-2 py-1 text-[9px] font-mono uppercase tracking-widest text-slate-500">
              Operations & Layers
            </div>
            {railItems.map((item) => {
              const Icon = item.icon;
              const isLayerActive = item.layerKey ? blendLayers[item.layerKey].enabled : false;
              const isHighlighted = item.layerKey ? isLayerActive : activeRailKey === item.key;

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleRailAction(item.key, item.layerKey, item.targetView)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                    isHighlighted
                      ? 'bg-cyan-500/12 text-white border border-cyan-500/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isLayerActive
                          ? 'text-cyan-400'
                          : item.key === 'alerts'
                          ? 'text-rose-400'
                          : isHighlighted
                          ? 'text-cyan-400'
                          : 'text-slate-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.badge && (
                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 tabular-nums">
                      {item.badge}
                    </span>
                  )}
                  {item.layerKey && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isLayerActive ? 'bg-cyan-400' : 'bg-slate-700'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2 border-t border-slate-800/80 px-2 text-[9px] font-mono text-slate-500 space-y-1">
            <div className="flex justify-between">
              <span>Forecast Grid</span>
              <span className="text-cyan-400 tabular-nums">1.2M pts</span>
            </div>
            <div className="flex justify-between">
              <span>Uptime SLA</span>
              <span className="text-emerald-400 tabular-nums">99.9%</span>
            </div>
          </div>
        </aside>

        {/* CENTER INTERACTIVE WEATHER MAP + BOTTOM TELEMETRY DOCK */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0 relative bg-[#050914]">
          {/* Interactive Map Canvas */}
          <div className="flex-1 relative min-h-0">
            <div ref={mapContainerRef} className="w-full h-full z-0" />

            {/* Floating Layer Opacity Blender Card (Top-Left of Map) */}
            {isLayerBlenderOpen && (
              <div className="absolute top-3 left-3 z-[450] max-h-[calc(100%-24px)] overflow-y-auto">
                <AtmosphericLayerBlender
                  layers={blendLayers}
                  onChangeLayer={handleBlendLayerChange}
                  onApplyPreset={handleApplyLayerPreset}
                  onClose={() => setIsLayerBlenderOpen(false)}
                />
              </div>
            )}

            {/* Floating Tropical Storm EVELYN Telemetry Card (Bottom-Left or Next to Blender) */}
            {showStormCard && (
              <div
                className={`absolute bottom-3 z-[450] bg-[#080f20]/95 border border-amber-500/60 rounded-2xl p-3 shadow-2xl backdrop-blur-xl text-xs space-y-2 ${
                  isLayerBlenderOpen ? 'left-68 hidden sm:block w-64' : 'left-3 right-3 sm:right-auto w-auto sm:w-64'
                }`}
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-800/90 pb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-amber-600/20 border border-amber-400/60 flex items-center justify-center shrink-0">
                      <Gauge className="w-3.5 h-3.5 text-amber-300" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-white leading-tight truncate">
                        Tropical Storm EVELYN
                      </div>
                      <span className="inline-block mt-0.5 text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200">
                        Category 1
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowStormCard(false)}
                    className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-slate-800"
                    title="Dismiss Storm Card"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-y-1 text-[10px] font-mono tabular-nums">
                  <span className="text-slate-400">Pressure</span>
                  <span className="text-right text-white font-semibold">985 hPa</span>
                  <span className="text-slate-400">Wind Speed</span>
                  <span className="text-right text-cyan-300 font-semibold">85 mph</span>
                  <span className="text-slate-400">Gusts</span>
                  <span className="text-right text-amber-300 font-semibold">110 mph</span>
                  <span className="text-slate-400">Moving</span>
                  <span className="text-right text-slate-200">NE 14 mph</span>
                  <span className="text-slate-400">Updated</span>
                  <span className="text-right text-slate-400">{utcNowStr}</span>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowStormTrack((t) => !t);
                      safeFlyTo(mapRef.current, stormCenter[0], stormCenter[1], 6, { duration: 0.8 });
                    }}
                    className={`flex-1 py-1.5 rounded-lg text-[10px] font-mono font-semibold border transition-colors ${
                      showStormTrack
                        ? 'bg-amber-600/25 border-amber-400/70 text-amber-100'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {showStormTrack ? 'Hide Track' : 'View Track'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchView('alerts')}
                    className="flex-1 py-1.5 rounded-lg text-[10px] font-mono font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors"
                  >
                    Details
                  </button>
                </div>
              </div>
            )}

            {/* Toggleable AI Assistant Floating Card (Top-Right inside Map Canvas, clear of zoom controls) */}
            {isAiQuickCardOpen && (
              <div className="absolute top-3 right-3 sm:right-14 z-[450] max-w-[calc(100%-24px)] sm:max-w-md">
                <AiAssistantQuickCard
                  station={station}
                  obs={obs}
                  alerts={alerts}
                  unit={unit}
                  onClose={() => setIsAiQuickCardOpen(false)}
                  onOpenFullAi={() => onSwitchView('ai')}
                />
              </div>
            )}

            {/* Expanded Dynamic Recharts Wind Rose & Directional Frequency Distribution Overlay */}
            {isWindRoseOpen && (
              <div className="absolute top-3 right-3 sm:right-14 z-[455] w-[calc(100%-24px)] sm:w-[640px] lg:w-[720px] max-h-[calc(100%-24px)] overflow-y-auto">
                <WindRoseChart
                  station={station}
                  obs={obs}
                  hourly={hourly}
                  daily={daily}
                  unit={unit}
                  timelineOffsetHours={timelineOffsetHours}
                  variant="expanded"
                  onClose={() => setIsWindRoseOpen(false)}
                />
              </div>
            )}

            {/* Expanded Atmospheric Dispersion & Gaussian Plume Overlay */}
            {isDispersionOpen && (
              <div className="absolute top-3 right-3 sm:right-14 z-[455] w-[calc(100%-24px)] sm:w-[540px] max-h-[calc(100%-24px)] overflow-y-auto">
                <AtmosphericDispersionPanel
                  station={station}
                  obs={obs}
                  unit={unit}
                  variant="expanded"
                  onClose={() => setIsDispersionOpen(false)}
                  onUpdateDispersionLayer={(enabled, coords) => {
                    const group = dispersionPolygonRef.current;
                    if (!group) return;
                    group.clearLayers();
                    if (enabled && coords) {
                      coords.forEach((ring, idx) => {
                        L.polygon(ring, {
                          color: idx === 0 ? '#ef4444' : idx === 1 ? '#f59e0b' : '#38bdf8',
                          weight: idx === 0 ? 2 : 1.2,
                          dashArray: idx === 2 ? '4,4' : undefined,
                          fillColor: idx === 0 ? '#ef4444' : idx === 1 ? '#f59e0b' : '#38bdf8',
                          fillOpacity: 0.15 + idx * 0.05,
                        }).addTo(group);
                      });
                    }
                  }}
                />
              </div>
            )}

            {/* Expanded Real-Time Solar UV Index & Radiation Dosage Forecast Overlay */}
            {isUvOzoneOpen && (
              <div className="absolute top-3 right-3 sm:right-14 z-[455] w-[calc(100%-24px)] sm:w-[580px] max-h-[calc(100%-24px)] overflow-y-auto">
                <SolarUvOzoneTracker
                  station={station}
                  obs={obs}
                  hourly={hourly}
                  timelineOffsetHours={timelineOffsetHours}
                  variant="expanded"
                  onClose={() => setIsUvOzoneOpen(false)}
                />
              </div>
            )}

            {/* Expanded Climate Anomaly & ERA5 Trend Overlay */}
            {isClimateOpen && (
              <div className="absolute top-3 right-3 sm:right-14 z-[455] w-[calc(100%-24px)] sm:w-[560px] max-h-[calc(100%-24px)] overflow-y-auto">
                <ClimateAnomalyChart
                  station={station}
                  unit={unit}
                  variant="expanded"
                  onClose={() => setIsClimateOpen(false)}
                />
              </div>
            )}

            {/* Expanded Real-Time GLM Lightning Stroke Density & Strike Counter Overlay */}
            {isLightningOpen && (
              <div className="absolute top-3 right-3 sm:right-14 z-[455] w-[calc(100%-24px)] sm:w-[620px] lg:w-[660px] max-h-[calc(100%-24px)] overflow-y-auto">
                <LightningDensityModule
                  station={station}
                  obs={obs}
                  strikes={lightningStrikes}
                  stormCenter={stormCenter}
                  isStreaming={isLightningStreaming}
                  onToggleStreaming={() => setIsLightningStreaming((v) => !v)}
                  densityEnabled={showLightningDensityOverlay}
                  onToggleDensityOverlay={() => {
                    setShowLightningDensityOverlay((prev) => {
                      const next = !prev;
                      if (next) {
                        setBlendLayers((layers) => ({
                          ...layers,
                          lightning: { ...layers.lightning, enabled: true },
                        }));
                      }
                      return next;
                    });
                  }}
                  densityOpacity={lightningDensityOpacity}
                  onChangeDensityOpacity={setLightningDensityOpacity}
                  showPerimeterRings={showLightningPerimeterRings}
                  onTogglePerimeterRings={() => setShowLightningPerimeterRings((v) => !v)}
                  polarityFilter={lightningPolarityFilter}
                  onChangePolarityFilter={setLightningPolarityFilter}
                  densityWindow={lightningDensityWindow}
                  onChangeDensityWindow={setLightningDensityWindow}
                  onFocusCoordinate={(lat, lon, zoom = 8) =>
                    safeFlyTo(mapRef.current, lat, lon, zoom, { duration: 0.85 })
                  }
                  variant="expanded"
                  onClose={() => setIsLightningOpen(false)}
                />
              </div>
            )}

            {/* Restore Storm Card chip if closed */}
            {!showStormCard && (
              <button
                type="button"
                onClick={() => setShowStormCard(true)}
                className="absolute bottom-3 left-3 z-[450] px-2.5 py-1.5 rounded-xl bg-[#080f20]/95 border border-amber-500/60 text-amber-200 text-[10px] font-mono shadow-lg hover:bg-amber-950/70 flex items-center gap-1.5"
              >
                <Gauge className="w-3.5 h-3.5 text-amber-400" />
                <span>Storm EVELYN</span>
              </button>
            )}
          </div>

          {/* BOTTOM TELEMETRY DOCK: 6 RADIAL GAUGES + TIMELINE PLAYBACK CONTROLS */}
          <div className="shrink-0 bg-[#060a14]/98 border-t border-slate-800/90 px-2 sm:px-3 py-2 space-y-2 z-10">
            <RadialKpiGaugeStrip obs={obs} unit={unit} />
            <TimelinePlaybackDock
              timelineOffsetHours={timelineOffsetHours}
              onChangeOffset={setTimelineOffsetHours}
              isPlaying={isTimelinePlaying}
              onTogglePlay={() => setIsTimelinePlaying((p) => !p)}
              mode={timelineMode}
              onChangeMode={setTimelineMode}
              speed={timelineSpeed}
              onCycleSpeed={() => setTimelineSpeed((s) => (s >= 4 ? 1 : s * 2))}
            />
          </div>
        </section>

        {/* RIGHT FORECAST ANALYTICS SIDEBAR (Desktop inline + Mobile/Tablet Drawer) */}
        {isAnalyticsDockOpen && (
          <>
            <div className="hidden lg:flex shrink-0">
              <ForecastAnalyticsDock
                station={station}
                obs={obs}
                hourly={hourly}
                daily={daily}
                alerts={alerts}
                unit={unit}
                timelineOffsetHours={timelineOffsetHours}
                onSwitchView={onSwitchView}
                onOpenAiAssistant={() => {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsWindRoseOpen(false);
                  setIsDispersionOpen(false);
                  setIsAiQuickCardOpen(true);
                }}
                onOpenWindRose={() => {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsAiQuickCardOpen(false);
                  setIsDispersionOpen(false);
                  setIsWindRoseOpen(true);
                }}
                onOpenDispersion={() => {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsAiQuickCardOpen(false);
                  setIsWindRoseOpen(false);
                  setIsDispersionOpen(true);
                }}
                onOpenClimate={() => {
                  setIsLightningOpen(false);
                  setIsUvOzoneOpen(false);
                  setIsAiQuickCardOpen(false);
                  setIsWindRoseOpen(false);
                  setIsDispersionOpen(false);
                  setIsClimateOpen(true);
                }}
                onOpenUvOzone={() => {
                  setIsLightningOpen(false);
                  setIsClimateOpen(false);
                  setIsAiQuickCardOpen(false);
                  setIsWindRoseOpen(false);
                  setIsDispersionOpen(false);
                  setIsUvOzoneOpen(true);
                }}
                onOpenLightning={() => {
                  setBlendLayers((prev) => ({
                    ...prev,
                    lightning: { ...prev.lightning, enabled: true },
                  }));
                  setIsUvOzoneOpen(false);
                  setIsClimateOpen(false);
                  setIsAiQuickCardOpen(false);
                  setIsWindRoseOpen(false);
                  setIsDispersionOpen(false);
                  setIsLightningOpen(true);
                }}
                lightningStrikes={lightningStrikes}
                stormCenter={stormCenter}
                onOpenSkewTGenerator={() => {
                  setSkewTMode('single');
                  setIsSkewTOpen(true);
                }}
                capeJkg={stationSounding.capeJkg}
                cinJkg={stationSounding.cinJkg}
                liftedIndexC={stationSounding.liftedIndexC}
                lclM={stationSounding.lclM}
                onClose={() => setIsAnalyticsDockOpen(false)}
              />
            </div>

            <div className="lg:hidden fixed inset-0 z-[600] flex justify-end">
              <div
                className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
                onClick={() => setIsAnalyticsDockOpen(false)}
              />
              <div className="relative z-10 h-full flex shadow-2xl">
                <ForecastAnalyticsDock
                  station={station}
                  obs={obs}
                  hourly={hourly}
                  daily={daily}
                  alerts={alerts}
                  unit={unit}
                  timelineOffsetHours={timelineOffsetHours}
                  onSwitchView={onSwitchView}
                  onOpenAiAssistant={() => {
                    setIsLightningOpen(false);
                    setIsUvOzoneOpen(false);
                    setIsClimateOpen(false);
                    setIsWindRoseOpen(false);
                    setIsDispersionOpen(false);
                    setIsAiQuickCardOpen(true);
                  }}
                  onOpenWindRose={() => {
                    setIsLightningOpen(false);
                    setIsUvOzoneOpen(false);
                    setIsClimateOpen(false);
                    setIsAiQuickCardOpen(false);
                    setIsDispersionOpen(false);
                    setIsWindRoseOpen(true);
                  }}
                  onOpenDispersion={() => {
                    setIsLightningOpen(false);
                    setIsUvOzoneOpen(false);
                    setIsClimateOpen(false);
                    setIsAiQuickCardOpen(false);
                    setIsWindRoseOpen(false);
                    setIsDispersionOpen(true);
                  }}
                  onOpenClimate={() => {
                    setIsLightningOpen(false);
                    setIsUvOzoneOpen(false);
                    setIsAiQuickCardOpen(false);
                    setIsWindRoseOpen(false);
                    setIsDispersionOpen(false);
                    setIsClimateOpen(true);
                  }}
                  onOpenUvOzone={() => {
                    setIsLightningOpen(false);
                    setIsClimateOpen(false);
                    setIsAiQuickCardOpen(false);
                    setIsWindRoseOpen(false);
                    setIsDispersionOpen(false);
                    setIsUvOzoneOpen(true);
                  }}
                  onOpenLightning={() => {
                    setBlendLayers((prev) => ({
                      ...prev,
                      lightning: { ...prev.lightning, enabled: true },
                    }));
                    setIsUvOzoneOpen(false);
                    setIsClimateOpen(false);
                    setIsAiQuickCardOpen(false);
                    setIsWindRoseOpen(false);
                    setIsDispersionOpen(false);
                    setIsLightningOpen(true);
                  }}
                  lightningStrikes={lightningStrikes}
                  stormCenter={stormCenter}
                  onOpenSkewTGenerator={() => {
                    setSkewTMode('single');
                    setIsSkewTOpen(true);
                  }}
                  capeJkg={stationSounding.capeJkg}
                  cinJkg={stationSounding.cinJkg}
                  liftedIndexC={stationSounding.liftedIndexC}
                  lclM={stationSounding.lclM}
                  onClose={() => setIsAnalyticsDockOpen(false)}
                  isMobileDrawer={true}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* ── SKEW-T LOG-P THERMODYNAMIC SOUNDING & MULTI-STATION COMPARISON MODAL ── */}
      {isSkewTOpen && (
        <div className="fixed inset-0 z-[700] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2.5 sm:p-4">
          <div className="w-full max-w-7xl max-h-[92vh] bg-[#070b14] border border-slate-700 rounded-2xl shadow-2xl overflow-y-auto p-3.5 sm:p-5 relative space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Activity className="w-5 h-5 text-cyan-400 shrink-0" />
                  <h3 className="text-sm sm:text-base font-bold text-white uppercase tracking-wider font-mono">
                    {skewTMode === 'compare'
                      ? 'Multi-Station Skew-T Sounding Comparison & Regional Gradients'
                      : `Interactive Skew-T Log-P Diagram Generator (${station.icao} · ${station.city})`}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSkewTOpen(false)}
                  className="lg:hidden p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
                  aria-label="Close Skew-T Modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center gap-3 overflow-x-auto scrollbar-none max-w-full">
                <div className="flex items-center bg-[#0b1324] border border-slate-800 p-1 rounded-lg text-xs font-mono shrink-0">
                  <button
                    type="button"
                    onClick={() => setSkewTMode('single')}
                    className={`px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                      skewTMode === 'single'
                        ? 'bg-cyan-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Diagram Generator ({station.icao})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSkewTMode('compare')}
                    className={`px-3 py-1 rounded flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      skewTMode === 'compare'
                        ? 'bg-cyan-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Multi-Station Compare</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsSkewTOpen(false)}
                  className="hidden lg:inline-flex p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
                  aria-label="Close Skew-T Modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {skewTMode === 'single' ? (
              <SkewTDiagram
                sounding={stationSounding}
                stationName={station.name}
                stationIcao={station.icao}
                unit={unit}
              />
            ) : (
              <MultiStationSkewTComparison
                primaryStation={station}
                unit={unit}
              />
            )}
          </div>
        </div>
      )}

      {/* ── 3. OPERATIONAL BENCHMARK & SLA FOOTER STRIP ── */}
      <footer className="h-7 bg-[#050914] border-t border-slate-800/90 px-4 hidden sm:flex items-center justify-between text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <Database className="w-3 h-3 text-cyan-400" />
            <strong className="text-white">200+</strong> Data Sources
          </span>
          <span className="flex items-center gap-1.5">
            <Globe className="w-3 h-3 text-sky-400" />
            <strong className="text-white">98%</strong> Global Coverage
          </span>
          <span className="hidden md:flex items-center gap-1.5">
            <Server className="w-3 h-3 text-cyan-400" />
            <strong className="text-white">1.2M+</strong> Forecast Points
          </span>
        </div>
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3 h-3 text-emerald-400" />
            <strong className="text-emerald-300">99.9%</strong> Uptime SLA
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-purple-400" />
            <strong className="text-purple-300">24/7</strong> AI Monitoring
          </span>
        </div>
      </footer>
    </div>
  );
};
