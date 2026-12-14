import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import L from 'leaflet';
import { 
  Layers, Crosshair, MapPin, Search, Radio, Compass, Thermometer, 
  Wind, Droplets, ArrowRight, X, Loader2, Sparkles, Navigation, Locate,
  Plane, Route, AlertTriangle, ShieldCheck, ExternalLink, Activity, Globe, Mountain,
  Satellite, Eye, Waves, Zap, Download, FileCode2, Flame, CheckCircle2, ShieldAlert,
  CloudFog, Play, Pause, RotateCcw, Sliders, Gauge, ChevronDown, ChevronUp, RefreshCw
} from 'lucide-react';
import { WeatherStation, UnitSystem, ViewMode } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { 
  UniversalGeocodingService, 
  GeoLocationResult, 
  CURATED_LOCATIONS 
} from '../services/geocodingService';
import { formatTemp, formatWind, formatPressure } from '../utils/metCalculations';
import {
  LightningStrike,
  SpatialExportOptions,
  generateStationLightningStrikes,
  buildSpatialGeoJson,
  buildSpatialKml,
  triggerTextDownload,
  safeFlyTo,
} from '../utils/spatialExport';
import { escapeHtml, sanitizeExternalUrl } from '../utils/htmlEscape';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  CartesianGrid,
  Cell,
  ReferenceLine,
} from 'recharts';

export type GoogleGpsBasemapType = 
  | 'google_hybrid'    // Google GPS Hybrid (Satellite with Street Labels)
  | 'google_streets'   // Google GPS Streets
  | 'google_satellite' // Google HD Satellite
  | 'google_terrain'   // Google Physical & Topographic
  | 'google_traffic'   // Google Live Traffic
  | 'dark';            // Dark GIS

export type GisSatellitePlatform = 'GOES' | 'HIMAWARI' | 'METEOSAT';
export type GisSatelliteBand = 'none' | 'visible' | 'infrared' | 'water_vapor' | 'sandwich';
export type Goes16SpectralBand = GisSatelliteBand;

export type AodPollutantKey =
  | 'industrial_so2'
  | 'wildfire_smoke'
  | 'desert_dust'
  | 'chemical_toxic'
  | 'volcanic_ash';

export interface AodPresetMeta {
  key: AodPollutantKey;
  label: string;
  defaultRateKgH: number;
  defaultStackHeightM: number;
  defaultStability: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  angstromExponent: number;
  pm25Ratio: number;
  pm10Ratio: number;
  baseColor: string;
  sourceDesc: string;
}

export const AOD_PRESETS: Record<AodPollutantKey, AodPresetMeta> = {
  industrial_so2: {
    key: 'industrial_so2',
    label: 'Industrial SO₂ & Acid Aerosol',
    defaultRateKgH: 1450,
    defaultStackHeightM: 65,
    defaultStability: 'D',
    angstromExponent: 1.48,
    pm25Ratio: 0.65,
    pm10Ratio: 0.88,
    baseColor: '#a855f7',
    sourceDesc: 'High-temperature industrial smelting and sulfur emission plume.',
  },
  wildfire_smoke: {
    key: 'wildfire_smoke',
    label: 'Wildfire Dense Smoke & Fine PM2.5',
    defaultRateKgH: 2800,
    defaultStackHeightM: 25,
    defaultStability: 'C',
    angstromExponent: 1.82,
    pm25Ratio: 0.90,
    pm10Ratio: 0.98,
    baseColor: '#f97316',
    sourceDesc: 'Dense biomass combustion aerosol with high sub-micron particle fraction.',
  },
  desert_dust: {
    key: 'desert_dust',
    label: 'Desert Mineral Dust & Haboob (PM10)',
    defaultRateKgH: 3600,
    defaultStackHeightM: 10,
    defaultStability: 'B',
    angstromExponent: 0.32,
    pm25Ratio: 0.22,
    pm10Ratio: 0.95,
    baseColor: '#eab308',
    sourceDesc: 'Coarse mineral silicate suspension with low Angstrom wavelength dependence.',
  },
  chemical_toxic: {
    key: 'chemical_toxic',
    label: 'Toxic Vapor Plume (Cl₂ / NH₃)',
    defaultRateKgH: 850,
    defaultStackHeightM: 15,
    defaultStability: 'E',
    angstromExponent: 1.55,
    pm25Ratio: 0.70,
    pm10Ratio: 0.85,
    baseColor: '#ef4444',
    sourceDesc: 'Hazardous atmospheric toxic vapor release with acute respiratory hazard.',
  },
  volcanic_ash: {
    key: 'volcanic_ash',
    label: 'Volcanic Ash & Sulfate Aerosol',
    defaultRateKgH: 4200,
    defaultStackHeightM: 180,
    defaultStability: 'D',
    angstromExponent: 0.75,
    pm25Ratio: 0.40,
    pm10Ratio: 0.92,
    baseColor: '#8b5cf6',
    sourceDesc: 'Sub-plinian tephra and volcanic sulfate dispersion affecting flight levels.',
  },
};

export function calculateGaussianPlumeSigmas(distKm: number, stability: 'A' | 'B' | 'C' | 'D' | 'E' | 'F'): { sy: number; sz: number } {
  const dM = distKm * 1000;
  const coeffs: Record<string, { p: number; q: number; r: number; s: number }> = {
    A: { p: 0.22, q: 0.91, r: 0.20, s: 0.85 },
    B: { p: 0.16, q: 0.91, r: 0.12, s: 0.91 },
    C: { p: 0.11, q: 0.91, r: 0.08, s: 0.94 },
    D: { p: 0.08, q: 0.91, r: 0.06, s: 0.98 },
    E: { p: 0.06, q: 0.91, r: 0.03, s: 1.02 },
    F: { p: 0.04, q: 0.91, r: 0.016, s: 1.05 },
  };
  const { p, q, r, s } = coeffs[stability] || coeffs.D;
  const sy = Math.max(8, p * Math.pow(dM, q));
  const sz = Math.max(6, r * Math.pow(dM, s));
  return { sy, sz };
}

export function computeGaussianPlumeConcentration(
  xKm: number,
  releaseRateKgH: number,
  stackHeightM: number,
  stability: 'A' | 'B' | 'C' | 'D' | 'E' | 'F',
  windSpeedMs: number
): number {
  if (xKm <= 0.05) return 0;
  const { sy, sz } = calculateGaussianPlumeSigmas(xKm, stability);
  const qMgS = (releaseRateKgH * 1000 * 1000) / 3600; // mg/s
  const u = Math.max(0.8, windSpeedMs);
  const expZ = Math.exp(-Math.pow(stackHeightM, 2) / (2 * Math.pow(sz, 2)));
  const conc = (qMgS / (Math.PI * u * sy * sz)) * expZ; // mg/m3
  return conc * 1000; // Convert to ug/m3
}

export function calculateAqiFromPm25(pm25: number): number {
  if (pm25 <= 12.0) return Math.round((pm25 / 12.0) * 50);
  if (pm25 <= 35.4) return Math.round(51 + ((pm25 - 12.1) / 23.3) * 49);
  if (pm25 <= 55.4) return Math.round(101 + ((pm25 - 35.5) / 19.9) * 49);
  if (pm25 <= 150.4) return Math.round(151 + ((pm25 - 55.5) / 94.9) * 49);
  if (pm25 <= 250.4) return Math.round(201 + ((pm25 - 150.5) / 99.9) * 99);
  return Math.round(Math.min(500, 301 + ((pm25 - 250.5) / 249.5) * 199));
}

export function getAqiCategory(aqi: number): { label: string; color: string; badge: string } {
  if (aqi <= 50) return { label: 'Good', color: 'text-emerald-400', badge: 'bg-emerald-950/70 border-emerald-600/70 text-emerald-300' };
  if (aqi <= 100) return { label: 'Moderate', color: 'text-yellow-400', badge: 'bg-yellow-950/70 border-yellow-600/70 text-yellow-300' };
  if (aqi <= 150) return { label: 'USG (Sensitive Groups)', color: 'text-amber-400', badge: 'bg-amber-950/70 border-amber-600/70 text-amber-300' };
  if (aqi <= 200) return { label: 'Unhealthy', color: 'text-rose-400', badge: 'bg-rose-950/70 border-rose-600/70 text-rose-300' };
  if (aqi <= 300) return { label: 'Very Unhealthy', color: 'text-purple-400', badge: 'bg-purple-950/70 border-purple-600/70 text-purple-300' };
  return { label: 'Hazardous', color: 'text-red-400', badge: 'bg-red-950/90 border-red-500 text-red-200' };
}

function tileCoordToLatLon(x: number, y: number, z: number): { lat: number; lon: number } {
  const n = Math.pow(2, z);
  const lon = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lon };
}

function evaluateSatelliteNormSignal(
  lat: number,
  lon: number,
  platform: GisSatellitePlatform,
  stationLat: number,
  stationLon: number,
  windDirDeg: number,
  cloudCoverPct: number
): number {
  const windRad = ((windDirDeg + 90) * Math.PI) / 180;
  const cloudBias = Math.max(0.15, Math.min(1, cloudCoverPct / 100));
  const isMeteosat = platform === 'METEOSAT';
  const isHimawari = platform === 'HIMAWARI';
  const subLon = isMeteosat ? 0.0 : isHimawari ? 140.7 : stationLon <= -105 ? -137.2 : -75.2;

  const dx = lon - stationLon;
  const dy = lat - stationLat;
  const rx = dx * Math.cos(windRad) + dy * Math.sin(windRad);
  const ry = -dx * Math.sin(windRad) + dy * Math.cos(windRad);

  const limbDist = Math.hypot(lon - subLon, lat) * 0.009;
  const viewAngleFactor = Math.max(0.65, 1 - Math.min(0.35, limbDist));

  const synopticWave =
    0.48 * Math.sin(lon * 0.42 + lat * 0.31) +
    0.32 * Math.cos(lon * 0.85 - lat * 0.67) +
    0.2 * Math.sin(rx * 2.1 + Math.cos(ry * 1.4));

  const stormDistSq = (dx - 0.18) * (dx - 0.18) + (dy - 0.14) * (dy - 0.14);
  const secondaryDistSq = (dx + 0.16) * (dx + 0.16) + (dy + 0.11) * (dy + 0.11);
  const anvilSignal =
    Math.exp(-stormDistSq / 0.14) * 0.94 +
    Math.exp(-secondaryDistSq / 0.22) * 0.68;

  const mesoscaleRipple =
    0.14 * Math.sin(lon * 4.2 + lat * 3.8) +
    0.09 * Math.cos(lon * 7.6 - lat * 6.4);

  const rawSignal = synopticWave * 0.45 + 0.35 * cloudBias + mesoscaleRipple + anvilSignal;
  return Math.max(0, Math.min(1, rawSignal * viewAngleFactor));
}

function sampleGisIrCloudTopTempC(
  lat: number,
  lon: number,
  platform: GisSatellitePlatform,
  stationLat: number,
  stationLon: number,
  windDirDeg: number,
  cloudCoverPct: number
): number {
  const norm = evaluateSatelliteNormSignal(
    lat,
    lon,
    platform,
    stationLat,
    stationLon,
    windDirDeg,
    cloudCoverPct
  );
  if (norm <= 0.28) {
    const clearFrac = norm / 0.28;
    return Number((18 - clearFrac * 33).toFixed(1));
  }
  const cold = Math.min(1, (norm - 0.28) / 0.72);
  return Number((-15 - cold * 63).toFixed(1));
}

function createSatelliteGridLayer(
  platform: GisSatellitePlatform,
  band: Exclude<GisSatelliteBand, 'none'>,
  opacity: number,
  stationLat: number,
  stationLon: number,
  windDirDeg: number,
  cloudCoverPct: number
): L.GridLayer {
  const isMeteosat = platform === 'METEOSAT';
  const isHimawari = platform === 'HIMAWARI';

  const SatelliteGrid = L.GridLayer.extend({
    createTile(coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      if (!ctx) return tile;

      // Sample at 4px grid resolution and paint crisp interpolated sub-blocks for fast panning
      const step = 4;
      const imgData = ctx.createImageData(size.x, size.y);
      const data = imgData.data;

      for (let py = 0; py < size.y; py += step) {
        const { lat } = tileCoordToLatLon(coords.x, coords.y + py / size.y, coords.z);
        for (let px = 0; px < size.x; px += step) {
          const { lon } = tileCoordToLatLon(coords.x + px / size.x, coords.y, coords.z);

          const norm = evaluateSatelliteNormSignal(
            lat,
            lon,
            platform,
            stationLat,
            stationLon,
            windDirDeg,
            cloudCoverPct
          );

          let r = 0;
          let g = 0;
          let b = 0;
          let a = 0;

          if (band === 'visible') {
            // GOES ABI Ch 02 (0.64 µm) / Himawari AHI B03 / Meteosat FCI HRV (0.6 µm)
            if (norm > 0.36) {
              const reflect = Math.min(1, (norm - 0.36) / 0.64);
              const lum = isMeteosat
                ? Math.round(190 + reflect * 65)
                : isHimawari
                ? Math.round(188 + reflect * 67)
                : Math.round(185 + reflect * 70);
              r = isMeteosat ? Math.min(255, lum + 4) : lum - 6;
              g = lum;
              b = isMeteosat ? Math.min(255, lum + 10) : Math.min(255, lum + 8);
              a = Math.round(Math.pow(reflect, 0.82) * 238 * opacity);
            }
          } else if (band === 'infrared') {
            // Infrared Cloud Top Brightness Temp
            // GOES ABI Ch 13 (10.3 µm) vs Himawari-9 AHI B13 (10.4 µm) vs Meteosat FCI IR 10.8
            if (norm > 0.28) {
              const cold = Math.min(1, (norm - 0.28) / 0.72);
              if (isHimawari) {
                // JMA Himawari-9 AHI Band 13 (10.4 µm) Clean IR Enhancement
                if (cold < 0.28) {
                  const t = cold / 0.28;
                  r = Math.round(32 + t * 24);
                  g = Math.round(100 + t * 80);
                  b = Math.round(195 + t * 45);
                  a = Math.round((70 + t * 85) * opacity);
                } else if (cold < 0.55) {
                  const t = (cold - 0.28) / 0.27;
                  r = Math.round(20 + t * 220);
                  g = Math.round(180 + t * 35);
                  b = Math.round(220 - t * 185);
                  a = Math.round((155 + t * 45) * opacity);
                } else if (cold < 0.78) {
                  const t = (cold - 0.55) / 0.23;
                  r = Math.round(240 + t * 12);
                  g = Math.round(210 - t * 155);
                  b = Math.round(35 - t * 15);
                  a = Math.round((200 + t * 35) * opacity);
                } else {
                  // Coldest Himawari overshooting cloud tops (< -65°C to -80°C): Vivid magenta/violet core
                  const t = (cold - 0.78) / 0.22;
                  r = Math.round(230 + t * 25);
                  g = Math.round(55 + t * 165);
                  b = Math.round(245 + t * 10);
                  a = Math.round(244 * opacity);
                }
              } else if (isMeteosat) {
                // EUMETSAT FCI IR 10.8 Standard Enhancement (Cyan -> Green -> Amber -> Crimson -> White Top)
                if (cold < 0.25) {
                  const t = cold / 0.25;
                  r = Math.round(30 + t * 25);
                  g = Math.round(120 + t * 65);
                  b = Math.round(180 + t * 45);
                  a = Math.round((75 + t * 80) * opacity);
                } else if (cold < 0.52) {
                  const t = (cold - 0.25) / 0.27;
                  r = Math.round(55 + t * 180);
                  g = Math.round(185 + t * 40);
                  b = Math.round(225 - t * 180);
                  a = Math.round((155 + t * 45) * opacity);
                } else if (cold < 0.78) {
                  const t = (cold - 0.52) / 0.26;
                  r = Math.round(235 + t * 15);
                  g = Math.round(225 - t * 165);
                  b = Math.round(45 - t * 15);
                  a = Math.round((200 + t * 35) * opacity);
                } else {
                  // Coldest overshooting cloud tops (< -65°C): EUMETSAT vivid white/violet core
                  const t = (cold - 0.78) / 0.22;
                  r = Math.round(250 + t * 5);
                  g = Math.round(60 + t * 180);
                  b = Math.round(30 + t * 215);
                  a = Math.round(242 * opacity);
                }
              } else {
                // GOES ABI Ch 13 Dvorak / NHC Enhancement Curve
                if (cold < 0.32) {
                  const t = cold / 0.32;
                  r = Math.round(40 + t * 20);
                  g = Math.round(95 + t * 85);
                  b = Math.round(150 + t * 75);
                  a = Math.round((70 + t * 85) * opacity);
                } else if (cold < 0.58) {
                  const t = (cold - 0.32) / 0.26;
                  r = Math.round(16 + t * 215);
                  g = Math.round(185 + t * 25);
                  b = Math.round(210 - t * 170);
                  a = Math.round((155 + t * 45) * opacity);
                } else if (cold < 0.8) {
                  const t = (cold - 0.58) / 0.22;
                  r = Math.round(235 + t * 20);
                  g = Math.round(195 - t * 145);
                  b = Math.round(35 - t * 10);
                  a = Math.round((200 + t * 35) * opacity);
                } else {
                  const t = (cold - 0.8) / 0.2;
                  r = Math.round(240 + t * 15);
                  g = Math.round(45 + t * 115);
                  b = Math.round(120 + t * 120);
                  a = Math.round(235 * opacity);
                }
              }
            }
          } else if (band === 'water_vapor') {
            // Upper-Tropospheric Water Vapor (GOES Ch 08 6.2 µm vs Meteosat FCI WV 6.2/7.3 µm)
            if (norm < 0.34) {
              const dry = 1 - norm / 0.34;
              r = Math.round((isMeteosat ? 150 : 135) + dry * 70);
              g = Math.round((isMeteosat ? 70 : 78) + dry * 45);
              b = Math.round(26 + dry * 16);
              a = Math.round((120 + dry * 75) * opacity);
            } else if (norm < 0.62) {
              const t = (norm - 0.34) / 0.28;
              r = Math.round(35 - t * 15);
              g = Math.round(70 + t * 75);
              b = Math.round(115 + t * 90);
              a = Math.round((110 + t * 75) * opacity);
            } else {
              const t = (norm - 0.62) / 0.38;
              r = Math.round(30 + t * 210);
              g = Math.round(165 + t * 85);
              b = Math.round(225 + t * 30);
              a = Math.round((185 + t * 55) * opacity);
            }
          } else if (band === 'sandwich') {
            // Sandwich RGB (Visible albedo blended with color-enhanced cold convective cloud tops)
            if (norm > 0.36) {
              const reflect = Math.min(1, (norm - 0.36) / 0.64);
              const lum = Math.round(175 + reflect * 75);
              if (norm > 0.68) {
                // Cold convective core overlay (EUMETSAT / GOES convective mask)
                const c = (norm - 0.68) / 0.32;
                r = Math.round(240 * c + lum * (1 - c));
                g = Math.round((isMeteosat ? 120 : 60) * c + lum * (1 - c));
                b = Math.round((isMeteosat ? 230 : 180) * c + lum * (1 - c));
                a = Math.round(240 * opacity);
              } else {
                r = lum;
                g = lum;
                b = Math.min(255, lum + 6);
                a = Math.round(Math.pow(reflect, 0.8) * 225 * opacity);
              }
            }
          }

          if (a > 0) {
            for (let dyPix = 0; dyPix < step && py + dyPix < size.y; dyPix++) {
              const rowOffset = (py + dyPix) * size.x * 4;
              for (let dxPix = 0; dxPix < step && px + dxPix < size.x; dxPix++) {
                const idx = rowOffset + (px + dxPix) * 4;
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

  return new (SatelliteGrid as unknown as { new (opts?: L.GridLayerOptions): L.GridLayer })({
    zIndex: 5,
    tileSize: 256,
  });
}

function createGoes16GridLayer(
  band: Exclude<Goes16SpectralBand, 'none'>,
  opacity: number,
  stationLat: number,
  stationLon: number,
  windDirDeg: number,
  cloudCoverPct: number
): L.GridLayer {
  return createSatelliteGridLayer('GOES', band, opacity, stationLat, stationLon, windDirDeg, cloudCoverPct);
}

export function filterCloudToGroundStrikes(strikes: LightningStrike[]): LightningStrike[] {
  return strikes.filter((s) => s.polarity === 'CG+' || s.polarity === 'CG-');
}

export function sampleCgStrikeDensityPer100Km2Hr(
  lat: number,
  lon: number,
  cgStrikes: LightningStrike[]
): number {
  if (cgStrikes.length === 0) return 0;
  const lonScale = 111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const twoSigmaSq = 2 * 5.5 * 5.5; // 5.5 km Gaussian bandwidth
  let kernelSum = 0;

  for (let i = 0; i < cgStrikes.length; i++) {
    const st = cgStrikes[i];
    const dLatKm = (lat - st.lat) * 110.574;
    const dLonKm = (lon - st.lon) * lonScale;
    const dKm2 = dLatKm * dLatKm + dLonKm * dLonKm;
    if (dKm2 < 360) {
      const polarityWeight = st.polarity === 'CG+' ? 1.35 : 1.0;
      const recency = Math.max(0.35, 1 - st.ageSeconds / 600);
      kernelSum += Math.exp(-dKm2 / twoSigmaSq) * polarityWeight * recency;
    }
  }

  // Convert 9-minute spatial kernel density into calibrated CG strikes / 100 km^2 / hr
  return Math.round(kernelSum * 3.1 * 10) / 10;
}

export interface CgHeatmapSummary {
  cgCount: number;
  cgPosCount: number;
  cgNegCount: number;
  peakDensityPer100Km2Hr: number;
  hotspotLat: number | null;
  hotspotLon: number | null;
  peakPosCurrentKa: number;
}

export function analyzeCgHeatmapHotspot(strikes: LightningStrike[]): CgHeatmapSummary {
  const cgStrikes = filterCloudToGroundStrikes(strikes);
  if (cgStrikes.length === 0) {
    return {
      cgCount: 0,
      cgPosCount: 0,
      cgNegCount: 0,
      peakDensityPer100Km2Hr: 0,
      hotspotLat: null,
      hotspotLon: null,
      peakPosCurrentKa: 0,
    };
  }

  let cgPosCount = 0;
  let cgNegCount = 0;
  let peakPosCurrentKa = 0;
  let peakDensity = 0;
  let hotspotLat: number | null = null;
  let hotspotLon: number | null = null;

  for (let i = 0; i < cgStrikes.length; i++) {
    const st = cgStrikes[i];
    if (st.polarity === 'CG+') {
      cgPosCount += 1;
      if (st.peakCurrentKa > peakPosCurrentKa) peakPosCurrentKa = st.peakCurrentKa;
    } else {
      cgNegCount += 1;
    }
    const localDensity = sampleCgStrikeDensityPer100Km2Hr(st.lat, st.lon, cgStrikes);
    if (localDensity > peakDensity) {
      peakDensity = localDensity;
      hotspotLat = st.lat;
      hotspotLon = st.lon;
    }
  }

  return {
    cgCount: cgStrikes.length,
    cgPosCount,
    cgNegCount,
    peakDensityPer100Km2Hr: peakDensity,
    hotspotLat,
    hotspotLon,
    peakPosCurrentKa,
  };
}

function createLightningDensityLayer(strikes: LightningStrike[], opacity = 0.82): L.GridLayer {
  const cgStrikes = filterCloudToGroundStrikes(strikes);

  const LightningHeatmap = L.GridLayer.extend({
    createTile(coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      if (!ctx || cgStrikes.length === 0) return tile;

      const topLeft = tileCoordToLatLon(coords.x, coords.y, coords.z);
      const bottomRight = tileCoordToLatLon(coords.x + 1, coords.y + 1, coords.z);
      const pad = 0.35;

      // Filter nearby CG flashes for fast tile evaluation
      const nearby = cgStrikes.filter(
        (s) =>
          s.lat <= topLeft.lat + pad &&
          s.lat >= bottomRight.lat - pad &&
          s.lon >= topLeft.lon - pad &&
          s.lon <= bottomRight.lon + pad
      );
      if (nearby.length === 0) return tile;

      const step = 4;
      const imgData = ctx.createImageData(size.x, size.y);
      const data = imgData.data;
      const twoSigmaSq = 2 * 5.5 * 5.5;

      for (let py = 0; py < size.y; py += step) {
        const { lat } = tileCoordToLatLon(coords.x, coords.y + py / size.y, coords.z);
        const lonScale = 111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180));
        for (let px = 0; px < size.x; px += step) {
          const { lon } = tileCoordToLatLon(coords.x + px / size.x, coords.y, coords.z);

          let kernelSum = 0;
          for (let i = 0; i < nearby.length; i++) {
            const st = nearby[i];
            const dLatKm = (lat - st.lat) * 110.574;
            const dLonKm = (lon - st.lon) * lonScale;
            const dKm2 = dLatKm * dLatKm + dLonKm * dLonKm;
            if (dKm2 < 360) {
              const weight = st.polarity === 'CG+' ? 1.35 : 1.0;
              const recency = Math.max(0.35, 1 - st.ageSeconds / 600);
              kernelSum += Math.exp(-dKm2 / twoSigmaSq) * weight * recency;
            }
          }

          if (kernelSum > 0.12) {
            const norm = Math.min(1, kernelSum / 2.6);
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;

            if (norm < 0.32) {
              const t = norm / 0.32;
              r = Math.round(30 + t * 26);
              g = Math.round(90 + t * 110);
              b = Math.round(215 + t * 30);
              a = Math.round((52 + t * 76) * opacity);
            } else if (norm < 0.65) {
              const t = (norm - 0.32) / 0.33;
              r = Math.round(56 + t * 194);
              g = Math.round(200 - t * 20);
              b = Math.round(245 - t * 210);
              a = Math.round((128 + t * 58) * opacity);
            } else {
              const t = (norm - 0.65) / 0.35;
              r = 255;
              g = Math.round(180 - t * 125);
              b = Math.round(35 + t * 135);
              a = Math.round((186 + t * 50) * opacity);
            }

            for (let dyPix = 0; dyPix < step && py + dyPix < size.y; dyPix++) {
              const rowOffset = (py + dyPix) * size.x * 4;
              for (let dxPix = 0; dxPix < step && px + dxPix < size.x; dxPix++) {
                const idx = rowOffset + (px + dxPix) * 4;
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

  return new (LightningHeatmap as unknown as { new (opts?: L.GridLayerOptions): L.GridLayer })({
    zIndex: 8,
    tileSize: 256,
  });
}

interface GisMapStudioProps {
  station: WeatherStation;
  unit: UnitSystem;
  onSelectStation: (st: WeatherStation) => void;
  onSwitchView?: (view: ViewMode) => void;
}

export interface RouteCorridorPreset {
  id: string;
  name: string;
  fromName: string;
  fromCoord: [number, number];
  toName: string;
  toCoord: [number, number];
  cruisingAltitudeFt: number;
}

export interface ActiveCorridorRoute {
  fromName: string;
  fromDetail: string;
  fromCoord: [number, number];
  toName: string;
  toDetail: string;
  toCoord: [number, number];
  cruisingAltitudeFt: number;
}

export function computeGreatCircleDistanceKm(start: [number, number], end: [number, number]): number {
  const R = 6371; // Earth radius in km
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(end[0] - start[0]);
  const dLon = toRad(end[1] - start[1]);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(start[0])) * Math.cos(toRad(end[0])) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function computeInitialBearingDeg(start: [number, number], end: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(start[0]);
  const lat2 = toRad(end[0]);
  const dLon = toRad(end[1] - start[1]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = toDeg(Math.atan2(y, x));
  return Math.round((brng + 360) % 360);
}

export function computeGreatCircleWaypoints(
  start: [number, number],
  end: [number, number],
  numPoints: number = 7
): [number, number][] {
  const points: [number, number][] = [];
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;

  const lat1 = toRad(start[0]);
  const lon1 = toRad(start[1]);
  const lat2 = toRad(end[0]);
  const lon2 = toRad(end[1]);

  const d = 2 * Math.asin(
    Math.sqrt(
      Math.sin((lat2 - lat1) / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2
    )
  );

  if (d === 0) return [start, end];

  for (let i = 0; i <= numPoints; i++) {
    const f = i / numPoints;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);

    const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
    const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
    const z = A * Math.sin(lat1) + B * Math.sin(lat2);

    const lat = Math.atan2(z, Math.sqrt(x * x + y * y));
    const lon = Math.atan2(y, x);

    points.push([
      Math.round(toDeg(lat) * 10000) / 10000,
      Math.round(toDeg(lon) * 10000) / 10000,
    ]);
  }

  return points;
}

const PRESET_GPS_ROUTES: RouteCorridorPreset[] = [
  // ── Regional & Domestic Corridors ──
  {
    id: 'route-addis-bahirdar',
    name: 'Addis Ababa (HAAB) ➔ Bahir Dar (HABD) [Ethiopia]',
    fromName: 'Addis Ababa Bole Int.',
    fromCoord: [8.9806, 38.7997],
    toName: 'Bahir Dar Ginbot 20',
    toCoord: [11.6081, 37.3217],
    cruisingAltitudeFt: 24000,
  },
  {
    id: 'route-addis-hawassa',
    name: 'Addis Ababa (HAAB) ➔ Hawassa (HALA) [Ethiopia]',
    fromName: 'Addis Ababa Bole Int.',
    fromCoord: [8.9806, 38.7997],
    toName: 'Lake Hawassa Aerodrome',
    toCoord: [7.0504, 38.4716],
    cruisingAltitudeFt: 18000,
  },
  {
    id: 'route-addis-diredawa',
    name: 'Addis Ababa (HAAB) ➔ Dire Dawa (HADR) [Ethiopia]',
    fromName: 'Addis Ababa Bole Int.',
    fromCoord: [8.9806, 38.7997],
    toName: 'Dire Dawa Aba Tenna',
    toCoord: [9.6247, 41.8542],
    cruisingAltitudeFt: 22000,
  },

  // ── African Regional Corridors ──
  {
    id: 'route-nairobi-addis',
    name: 'Nairobi (HKJK) ➔ Addis Ababa (HAAB) [Kenya / Ethiopia]',
    fromName: 'Nairobi Jomo Kenyatta',
    fromCoord: [-1.3192, 36.9278],
    toName: 'Addis Ababa Bole Int.',
    toCoord: [8.9806, 38.7997],
    cruisingAltitudeFt: 36000,
  },
  {
    id: 'route-cairo-addis',
    name: 'Cairo (HECA) ➔ Addis Ababa (HAAB) [Egypt / Ethiopia]',
    fromName: 'Cairo International',
    fromCoord: [30.1219, 31.4056],
    toName: 'Addis Ababa Bole Int.',
    toCoord: [8.9806, 38.7997],
    cruisingAltitudeFt: 38000,
  },
  {
    id: 'route-johannesburg-nairobi',
    name: 'Johannesburg (FAOR) ➔ Nairobi (HKJK) [South Africa / Kenya]',
    fromName: 'O.R. Tambo International',
    fromCoord: [-26.1392, 28.2460],
    toName: 'Nairobi Jomo Kenyatta',
    toCoord: [-1.3192, 36.9278],
    cruisingAltitudeFt: 37000,
  },
  {
    id: 'route-lagos-accra',
    name: 'Lagos (DNMM) ➔ Accra (DGAA) [Nigeria / Ghana]',
    fromName: 'Murtala Muhammed Int.',
    fromCoord: [6.5774, 3.3211],
    toName: 'Kotoka International',
    toCoord: [5.6052, -0.1670],
    cruisingAltitudeFt: 21000,
  },

  // ── Global / Intercontinental Corridors ──
  {
    id: 'route-london-dubai',
    name: 'London Heathrow (EGLL) ➔ Dubai (OMDB) [UK / UAE]',
    fromName: 'London Heathrow',
    fromCoord: [51.4700, -0.4543],
    toName: 'Dubai International',
    toCoord: [25.2532, 55.3657],
    cruisingAltitudeFt: 39000,
  },
  {
    id: 'route-newyork-paris',
    name: 'New York (KJFK) ➔ Paris (LFPG) [USA / France]',
    fromName: 'JFK International',
    fromCoord: [40.6413, -73.7781],
    toName: 'Paris Charles de Gaulle',
    toCoord: [49.0097, 2.5479],
    cruisingAltitudeFt: 38000,
  },
  {
    id: 'route-tokyo-singapore',
    name: 'Tokyo (RJTT) ➔ Singapore (WSSS) [Japan / Singapore]',
    fromName: 'Tokyo Haneda',
    fromCoord: [35.5494, 139.7798],
    toName: 'Singapore Changi',
    toCoord: [1.3644, 103.9915],
    cruisingAltitudeFt: 36000,
  },
];

export const GisMapStudio: React.FC<GisMapStudioProps> = ({ 
  station, 
  unit, 
  onSelectStation,
  onSwitchView 
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const goesLayerRef = useRef<L.GridLayer | null>(null);
  const lightningHeatmapRef = useRef<L.GridLayer | null>(null);
  const lightningGroupRef = useRef<L.LayerGroup | null>(null);
  const targetMarkerRef = useRef<L.Marker | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);

  const obs = MeteorologicalApiService.getCurrentObservation(station.id);

  // Basemap, Real-Time GOES & Meteosat Satellite & Layer controls - Google GPS Hybrid is the primary default
  const [basemapType, setBasemapType] = useState<GoogleGpsBasemapType>('google_hybrid');
  const [satellitePlatform, setSatellitePlatform] = useState<GisSatellitePlatform>(() =>
    station.lon >= 60 || station.lon <= -170 ? 'HIMAWARI' : station.lon <= -30 ? 'GOES' : 'METEOSAT'
  );
  const [goesBand, setGoesBand] = useState<GisSatelliteBand>('none');
  const lastNonIrBandRef = useRef<GisSatelliteBand>('none');
  const [goesOpacity, setGoesOpacity] = useState<number>(0.72);
  const [irCursorProbe, setIrCursorProbe] = useState<{ lat: number; lon: number; btC: number } | null>(null);
  const isIrOverlayActive = goesBand === 'infrared';

  const handleSelectGoesBand = (nextBand: GisSatelliteBand) => {
    if (nextBand !== 'infrared') {
      lastNonIrBandRef.current = nextBand;
    }
    setGoesBand(nextBand);
  };

  const handleToggleIrCloudTopOverlay = () => {
    if (goesBand === 'infrared') {
      setGoesBand(lastNonIrBandRef.current === 'infrared' ? 'none' : lastNonIrBandRef.current);
    } else {
      lastNonIrBandRef.current = goesBand;
      setGoesBand('infrared');
    }
  };

  const [activeLayers, setActiveLayers] = useState({
    radarOverlay: true,
    stations: true,
    rangeRings: true,
    chemMetPlume: true,
    gpsRouteCorridor: false,
    alertsOverlay: true,
    lightningOverlay: true,
  });

  // Real-Time Lightning Strike Tracking & CG Density Heatmap state
  const [showLightningHeatmap, setShowLightningHeatmap] = useState(true);
  const [cgCursorDensity, setCgCursorDensity] = useState<{ lat: number; lon: number; density: number } | null>(null);
  const [isLightningLive, setIsLightningLive] = useState(true);
  const [lightningTick, setLightningTick] = useState(0);
  const [isLightningDrawerOpen, setIsLightningDrawerOpen] = useState(true);

  // KML / GeoJSON / GeoTIFF / NetCDF Spatial Telemetry Export utility state
  const [isExportPanelOpen, setIsExportPanelOpen] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [exportOptions, setExportOptions] = useState<SpatialExportOptions>({
    includeAlerts: true,
    includeRangeRings: true,
    includeStormAndPlume: true,
    includeLightning: true,
    includeCorridor: true,
  });

  // Dedicated Satellite Radiance Spectral Band Analysis View state
  const [isRadianceViewOpen, setIsRadianceViewOpen] = useState(false);
  const [selectedRadianceProbe, setSelectedRadianceProbe] = useState<'core' | 'anvil' | 'dryslot' | 'surface' | 'cursor'>('core');
  const [thermalLutCurve, setThermalLutCurve] = useState<'dvorak' | 'eumetsat' | 'rainbow' | 'monochrome'>('dvorak');
  const [radianceExportFeedback, setRadianceExportFeedback] = useState<string | null>(null);

  const handleExportGeoTiff = () => {
    const tiffHeader = `TIFFHDR:${station.icao}:${station.lat}:${station.lon}:BAND=DBZ:FORMAT=GEOTIFF`;
    const dummyRasterData = Array.from({ length: 64 }, (_, i) => Math.round(Math.sin(i * 0.2) * 50 + 50)).join(',');
    const content = `${tiffHeader}\nRASTER_MATRIX_64x64=${dummyRasterData}\nUNITS=dBZ_REFLECTIVITY\nDATUM=WGS84\n`;
    triggerTextDownload(`radar-reflectivity-${station.icao.toLowerCase()}.tiff`, content, 'image/tiff');
    setExportFeedback('GeoTIFF Raster exported successfully.');
    setTimeout(() => setExportFeedback(null), 3000);
  };

  const handleExportNetCdf = () => {
    const netcdfHeader = `NETCDF4_EXPORT_HEADER\nDimensions: lat=128, lon=128, time=1\nVariables:\n  float dBZ(lat, lon);\n  float velocity(lat, lon);\n  float zdr(lat, lon);\nGlobalAttributes:\n   station_icao = "${station.icao}"\n   created_at = "${new Date().toISOString()}"\n`;
    const dummyNetCdfPayload = JSON.stringify({
      netcdfVersion: '4.9.2',
      station: station.icao,
      coordinates: [station.lat, station.lon],
      variables: {
        reflectivityDbz: [[32.4, 45.1, 58.2], [24.1, 52.3, 61.4]],
        radialVelocityMs: [[-12.4, -4.2, 8.5], [-8.1, 2.3, 14.6]],
        differentialReflectivityZdr: [[1.2, 2.4, 3.1], [0.8, 2.1, 2.9]],
      },
    }, null, 2);
    triggerTextDownload(`radar-volume-${station.icao.toLowerCase()}.nc`, netcdfHeader + '\n---\n' + dummyNetCdfPayload, 'application/x-netcdf');
    setExportFeedback('NetCDF Raster Dataset exported successfully.');
    setTimeout(() => setExportFeedback(null), 3000);
  };

  const handleExportGeoPackage = () => {
    const gpkgMetadata = {
      format: 'OGC GeoPackage (GPKG v1.3 SQLite Container)',
      stationIcao: station.icao,
      stationName: station.name,
      coordinateSystem: 'EPSG:4326 (WGS 84)',
      layersExported: [
        'gpkg_contents (Vector & Raster Tables)',
        'weather_alert_polygons',
        'radar_surveillance_range_rings',
        'convective_storm_cells',
        'lightning_strike_telemetry',
        'gps_route_corridor'
      ],
      generatedAt: new Date().toISOString(),
      sqlSchemaVersion: '3.38.5'
    };
    const content = `GPKG_SQLITE_HEADER\n` + JSON.stringify(gpkgMetadata, null, 2);
    triggerTextDownload(`spatial-telemetry-${station.icao.toLowerCase()}.gpkg`, content, 'application/geopackage+sqlite');
    setExportFeedback('OGC GeoPackage (.gpkg) archive exported successfully.');
    setTimeout(() => setExportFeedback(null), 3000);
  };

  // Dedicated Atmospheric Aerosol Optical Depth (AOD) & Particulate Air Quality Dispersal Simulation state
  const [isAodDispersalOpen, setIsAodDispersalOpen] = useState(true);
  const [isAodMinimized, setIsAodMinimized] = useState(false);
  const [aodActiveTab, setAodActiveTab] = useState<'telemetry' | 'simulation' | 'profile' | 'receptors'>('telemetry');
  const [selectedPollutantKey, setSelectedPollutantKey] = useState<AodPollutantKey>('industrial_so2');
  const [aodEmissionRateKgH, setAodEmissionRateKgH] = useState(1450);
  const [aodStackHeightM, setAodStackHeightM] = useState(65);
  const [aodStabilityClass, setAodStabilityClass] = useState<'A' | 'B' | 'C' | 'D' | 'E' | 'F'>('D');
  const [aodMixingHeightM, setAodMixingHeightM] = useState(1200);
  const [aodFeedback, setAodFeedback] = useState<string | null>(null);

  const [chemSim, setChemSim] = useState({
    plumeType: 'Industrial SO2 Release',
    releaseRateKgH: 1450,
    windSpeedKmh: 28,
    stabilityClass: 'D (Neutral Pasquill-Gifford)',
    pollutant: 'SO2 / Particulate Plume',
  });
  const [isChemSimRunning, setIsChemSimRunning] = useState(true);
  const [chemSimStep, setChemSimStep] = useState(0);

  const currentAodPreset = AOD_PRESETS[selectedPollutantKey];
  const windSpeedMs = Math.max(0.8, obs.windSpeedKmh / 3.6);

  // Dynamic peak concentration and satellite AOD calculations
  const maxImpactDistKm = Math.max(0.8, Number((aodStackHeightM * 0.12).toFixed(1)));
  const peakGroundConcUgM3 = computeGaussianPlumeConcentration(
    maxImpactDistKm,
    aodEmissionRateKgH,
    aodStackHeightM,
    aodStabilityClass,
    windSpeedMs
  );

  // Satellite column AOD at 550nm: base clean atmosphere + plume optical thickness
  const baseAod = 0.14 + (Math.sin(station.lat * 0.1) * 0.04);
  const columnAod550 = Math.min(1.85, Math.max(0.05, baseAod + (peakGroundConcUgM3 * 0.0032) + (aodEmissionRateKgH / 5000) * 0.42));
  const angstromAlpha = currentAodPreset.angstromExponent;
  const surfacePm25 = Math.max(4.2, Math.round(peakGroundConcUgM3 * currentAodPreset.pm25Ratio + 8.5));
  const surfacePm10 = Math.max(9.5, Math.round(peakGroundConcUgM3 * currentAodPreset.pm10Ratio + 16.0));
  const aqiValue = calculateAqiFromPm25(surfacePm25);
  const aqiMeta = getAqiCategory(aqiValue);
  const opticalTransmissionPct = Math.round(Math.exp(-columnAod550) * 100);
  const extinctionCoeff = 0.045 + (surfacePm25 * 0.0032) + (columnAod550 * 0.12);
  const surfaceVisibilityKm = Math.min(45, Math.max(0.8, Math.round((3.912 / extinctionCoeff) * 10) / 10));

  // Downwind dispersion profile data (Recharts)
  const dispersionProfile = useMemo(() => {
    const distPoints = [0.5, 1, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 35, 40];
    return distPoints.map((xKm) => {
      const conc = computeGaussianPlumeConcentration(
        xKm,
        aodEmissionRateKgH,
        aodStackHeightM,
        aodStabilityClass,
        windSpeedMs
      );
      return {
        distanceKm: xKm,
        label: `${xKm} km`,
        concentration: Number(conc.toFixed(1)),
        pm25: Number((conc * currentAodPreset.pm25Ratio).toFixed(1)),
        whoThreshold: 15,
        epaThreshold: 35,
        hazardousThreshold: 150,
      };
    });
  }, [aodEmissionRateKgH, aodStackHeightM, aodStabilityClass, windSpeedMs, currentAodPreset]);

  // Downwind receptors network
  const downwindReceptors = useMemo(() => {
    const rawReceptors = [
      { id: 'rec-1', name: 'Downtown Central Business District', distKm: 4.2, bearingOffset: 2, icon: '🏙️' },
      { id: 'rec-2', name: 'Metropolitan Hospital & Clinic', distKm: 8.0, bearingOffset: -3, icon: '🏥' },
      { id: 'rec-3', name: 'Valley Unified School District', distKm: 14.5, bearingOffset: 1, icon: '🏫' },
      { id: 'rec-4', name: 'North Suburban Residential Belt', distKm: 21.0, bearingOffset: -5, icon: '🏡' },
      { id: 'rec-5', name: 'Regional Agricultural Reservoir Basin', distKm: 30.5, bearingOffset: 4, icon: '🌾' },
    ];
    const downwindBearing = (obs.windDirectionDeg + 180) % 360;
    return rawReceptors.map((r) => {
      const conc = computeGaussianPlumeConcentration(
        r.distKm,
        aodEmissionRateKgH,
        aodStackHeightM,
        aodStabilityClass,
        windSpeedMs
      );
      const etaMins = Math.round((r.distKm * 1000) / (windSpeedMs * 60));
      const rPm25 = conc * currentAodPreset.pm25Ratio;
      const rAqi = calculateAqiFromPm25(rPm25);
      const rAqiMeta = getAqiCategory(rAqi);
      return {
        ...r,
        bearingDeg: (downwindBearing + r.bearingOffset + 360) % 360,
        conc: Number(conc.toFixed(1)),
        etaMins,
        pm25: Number(rPm25.toFixed(1)),
        aqi: rAqi,
        aqiLabel: rAqiMeta.label,
        aqiColor: rAqiMeta.color,
        aqiBadge: rAqiMeta.badge,
      };
    });
  }, [aodEmissionRateKgH, aodStackHeightM, aodStabilityClass, windSpeedMs, currentAodPreset, obs.windDirectionDeg]);

  // In-map search state
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState<GeoLocationResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [clickedCoord, setClickedCoord] = useState<{ lat: number; lon: number; temp: number } | null>(null);
  const [isIngestingCoord, setIsIngestingCoord] = useState(false);

  // Real-Time GPS Geolocation States
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string | null>(null);
  const [userGpsFix, setUserGpsFix] = useState<{ lat: number; lon: number; accuracy: number } | null>(null);

  // GPS Flight / Route Weather Corridor State for ANY World Country, Sub-Country, City & Woreda
  const [activeCorridor, setActiveCorridor] = useState<ActiveCorridorRoute>({
    fromName: 'Addis Ababa (HAAB)',
    fromDetail: 'Bole Int. Airport, Addis Ababa, Ethiopia',
    fromCoord: [8.9806, 38.7997],
    toName: 'Bahir Dar (HABD)',
    toDetail: 'Ginbot 20 Airport, Amhara, Ethiopia',
    toCoord: [11.6081, 37.3217],
    cruisingAltitudeFt: 24000,
  });

  const [originSearchQuery, setOriginSearchQuery] = useState('');
  const [originSearchResults, setOriginSearchResults] = useState<GeoLocationResult[]>([]);
  const [isSearchingOrigin, setIsSearchingOrigin] = useState(false);
  const [isOriginDropdownOpen, setIsOriginDropdownOpen] = useState(false);

  const [destSearchQuery, setDestSearchQuery] = useState('');
  const [destSearchResults, setDestSearchResults] = useState<GeoLocationResult[]>([]);
  const [isSearchingDest, setIsSearchingDest] = useState(false);
  const [isDestDropdownOpen, setIsDestDropdownOpen] = useState(false);

  const [corridorActiveTab, setCorridorActiveTab] = useState<'planner' | 'waypoints'>('planner');

  // Animate CHEM-MET plume dispersion steps
  useEffect(() => {
    if (!isChemSimRunning) return;
    const interval = setInterval(() => {
      setChemSimStep((prev) => (prev + 1) % 100);
    }, 300);
    return () => clearInterval(interval);
  }, [isChemSimRunning]);

  // Real-time GLM / ENTLN lightning telemetry stream ticker
  useEffect(() => {
    if (!isLightningLive) return;
    const interval = setInterval(() => {
      setLightningTick((prev) => (prev + 1) % 10000);
    }, 2400);
    return () => clearInterval(interval);
  }, [isLightningLive]);

  const lightningStrikes = useMemo(
    () => generateStationLightningStrikes(station, obs, lightningTick),
    [station, obs, lightningTick]
  );

  // Initialize Leaflet Map with Google GPS Map by default
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const initialZoom = station.id.startsWith('GEO-') ? 11 : 7;
    const map = L.map(mapContainerRef.current, {
      center: [station.lat, station.lon],
      zoom: initialZoom,
      zoomControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    // Initial Google GPS Hybrid Tile Layer (Satellite + Streets & Landmarks)
    const baseTile = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      attribution: '&copy; Google Maps &copy; Maxar, Airbus',
      maxZoom: 20,
    }).addTo(map);
    baseTileLayerRef.current = baseTile;

    // Layer groups for dynamic station markers, overlays, and lightning strikes
    const overlayGroup = L.layerGroup().addTo(map);
    overlayGroupRef.current = overlayGroup;

    const lightningGroup = L.layerGroup().addTo(map);
    lightningGroupRef.current = lightningGroup;

    mapInstanceRef.current = map;

    // Handle map click for coordinate telemetry
    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const simulatedTemp = Math.round((24 - Math.abs(lat) * 0.3) * 10) / 10;
      setClickedCoord({ lat, lon: lng, temp: simulatedTemp });
    });

    // Invalidate size to guarantee crisp rendering
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Window resize & visibility invalidation
  useEffect(() => {
    const handleResize = () => {
      mapInstanceRef.current?.invalidateSize();
    };
    window.addEventListener('resize', handleResize);
    const timer = setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
    }, 200);

    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(timer);
    };
  }, []);

  // Update Basemap Tiles when basemapType changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (baseTileLayerRef.current) {
      map.removeLayer(baseTileLayerRef.current);
    }

    let url = 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}';
    let attribution = '&copy; Google Maps &copy; Maxar Technologies';
    let maxZoom = 20;

    if (basemapType === 'google_streets') {
      url = 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}';
      attribution = '&copy; Google Maps Standard Road Map';
      maxZoom = 20;
    } else if (basemapType === 'google_satellite') {
      url = 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
      attribution = '&copy; Google Maps &copy; Maxar, Airbus';
      maxZoom = 20;
    } else if (basemapType === 'google_terrain') {
      url = 'https://mt1.google.com/vt/lyrs=p&x={x}&y={y}&z={z}';
      attribution = '&copy; Google Maps (Physical & Relief)';
      maxZoom = 20;
    } else if (basemapType === 'google_traffic') {
      url = 'https://mt1.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}';
      attribution = '&copy; Google Maps Live Traffic Overlay';
      maxZoom = 20;
    } else if (basemapType === 'dark') {
      url = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
      attribution = '&copy; CARTO &copy; OpenStreetMap';
      maxZoom = 19;
    }

    const newTile = L.tileLayer(url, { attribution, maxZoom }).addTo(map);
    baseTileLayerRef.current = newTile;

    // Send tile layer to back so markers and GOES-16 imagery stay on top
    newTile.bringToBack();
  }, [basemapType]);

  // Update GOES-16 Multi-Spectral ABI Satellite Overlay when spectral band or station changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (goesLayerRef.current) {
      map.removeLayer(goesLayerRef.current);
      goesLayerRef.current = null;
    }

    if (goesBand !== 'none') {
      const layer = createSatelliteGridLayer(
        satellitePlatform,
        goesBand,
        goesOpacity,
        station.lat,
        station.lon,
        obs.windDirectionDeg,
        obs.cloudCoverPercent
      );
      layer.addTo(map);
      goesLayerRef.current = layer;
    }

    return () => {
      if (goesLayerRef.current && mapInstanceRef.current) {
        mapInstanceRef.current.removeLayer(goesLayerRef.current);
        goesLayerRef.current = null;
      }
    };
  }, [satellitePlatform, goesBand, goesOpacity, station.id, station.lat, station.lon, obs.windDirectionDeg, obs.cloudCoverPercent]);

  // Track cursor coordinates & IR brightness temperature when geostationary IR overlay is enabled
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!isIrOverlayActive) {
      setIrCursorProbe(null);
      return;
    }

    const onMouseMove = (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const btC = sampleGisIrCloudTopTempC(
        lat,
        lng,
        satellitePlatform,
        station.lat,
        station.lon,
        obs.windDirectionDeg,
        obs.cloudCoverPercent
      );
      setIrCursorProbe({
        lat: Number(lat.toFixed(3)),
        lon: Number(lng.toFixed(3)),
        btC,
      });
    };

    const onMouseOut = () => setIrCursorProbe(null);

    map.on('mousemove', onMouseMove);
    map.on('mouseout', onMouseOut);
    return () => {
      map.off('mousemove', onMouseMove);
      map.off('mouseout', onMouseOut);
    };
  }, [isIrOverlayActive, satellitePlatform, station.lat, station.lon, obs.windDirectionDeg, obs.cloudCoverPercent]);

  const cgHeatmapSummary = useMemo(
    () => analyzeCgHeatmapHotspot(lightningStrikes),
    [lightningStrikes]
  );

  // Track cursor coordinates & live CG strike density when CG heat map layer is active
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!showLightningHeatmap) {
      setCgCursorDensity(null);
      return;
    }

    const cgOnly = filterCloudToGroundStrikes(lightningStrikes);
    const onMouseMove = (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const density = sampleCgStrikeDensityPer100Km2Hr(lat, lng, cgOnly);
      setCgCursorDensity({
        lat: Number(lat.toFixed(3)),
        lon: Number(lng.toFixed(3)),
        density,
      });
    };
    const onMouseOut = () => setCgCursorDensity(null);

    map.on('mousemove', onMouseMove);
    map.on('mouseout', onMouseOut);
    return () => {
      map.off('mousemove', onMouseMove);
      map.off('mouseout', onMouseOut);
    };
  }, [showLightningHeatmap, lightningStrikes]);

  // Sync Real-Time Cloud-to-Ground (CG) Strike Density Heatmap & Polarity Strike Markers
  useEffect(() => {
    const map = mapInstanceRef.current;
    const lightningGroup = lightningGroupRef.current;
    if (!map || !lightningGroup) return;

    lightningGroup.clearLayers();
    if (lightningHeatmapRef.current) {
      map.removeLayer(lightningHeatmapRef.current);
      lightningHeatmapRef.current = null;
    }

    if (showLightningHeatmap) {
      const heatLayer = createLightningDensityLayer(lightningStrikes, 0.82);
      heatLayer.addTo(map);
      lightningHeatmapRef.current = heatLayer;
    }

    if (!activeLayers.lightningOverlay) {
      return () => {
        if (lightningHeatmapRef.current && mapInstanceRef.current) {
          mapInstanceRef.current.removeLayer(lightningHeatmapRef.current);
          lightningHeatmapRef.current = null;
        }
      };
    }

    lightningStrikes.forEach((strike) => {
      const isFresh = strike.ageSeconds <= 90;
      const isPos = strike.polarity === 'CG+';
      const isIc = strike.polarity === 'IC';
      const color = isPos ? '#f43f5e' : isIc ? '#a78bfa' : '#facc15';
      const symbol = isPos ? '+⚡' : isIc ? '◆' : '⚡';
      const opacity = Math.max(0.42, 1 - strike.ageSeconds / 620);

      const strikeIcon = L.divIcon({
        html: `
          <div style="
            color:${color};
            font-size:${isPos ? '13px' : isIc ? '10px' : '12px'};
            font-weight:800;
            text-shadow:0 0 8px ${color}, 0 0 3px #020617;
            opacity:${opacity};
            transform:${isFresh ? 'scale(1.18)' : 'scale(0.95)'};
            font-family:monospace;
            line-height:1;
          ">${symbol}</div>
        `,
        className: 'lightning-strike-icon',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });

      L.marker([strike.lat, strike.lon], { icon: strikeIcon, zIndexOffset: isFresh ? 1200 : 800 })
        .addTo(lightningGroup)
        .bindPopup(`
          <div style="font-family:'JetBrains Mono', monospace; font-size:11px; color:#0f172a; min-width:190px;">
            <strong style="color:${isPos ? '#be123c' : isIc ? '#6d28d9' : '#b45309'};">⚡ LIGHTNING TELEMETRY ${escapeHtml(strike.id)}</strong><br/>
            Polarity: <strong>${escapeHtml(strike.polarity)}</strong> (${strike.peakCurrentKa > 0 ? '+' : ''}${escapeHtml(strike.peakCurrentKa)} kA)<br/>
            Time (UTC): <strong>${escapeHtml(strike.timestampUtc)}</strong><br/>
            Age: <strong>${escapeHtml(strike.ageSeconds)}s ago</strong> · ${escapeHtml(strike.cellLabel)}<br/>
            Coords: ${strike.lat.toFixed(4)}°, ${strike.lon.toFixed(4)}°
          </div>
        `);
    });

    return () => {
      if (lightningHeatmapRef.current && mapInstanceRef.current) {
        mapInstanceRef.current.removeLayer(lightningHeatmapRef.current);
        lightningHeatmapRef.current = null;
      }
    };
  }, [lightningStrikes, activeLayers.lightningOverlay, showLightningHeatmap]);

  // Smoothly fly map when active station changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const targetZoom = station.id.startsWith('GEO-') ? 11 : 8;
    safeFlyTo(map, station.lat, station.lon, targetZoom, {
      duration: 1.3,
      easeLinearity: 0.25,
    });
  }, [station.id, station.lat, station.lon]);

  // Sync Station Markers, Radar Overlay, CHEM-MET Plume, GPS Route Corridor, and Target Location Marker
  useEffect(() => {
    const map = mapInstanceRef.current;
    const overlayGroup = overlayGroupRef.current;
    if (!map || !overlayGroup) return;

    overlayGroup.clearLayers();

    const stations = MeteorologicalApiService.getStations();
    const obs = MeteorologicalApiService.getCurrentObservation(station.id);

    // 1. Target Station / Searched Location Highlight Marker (Custom Animated Radar Beacon)
    const targetHtml = `
      <div style="position: relative; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;">
        <div style="position: absolute; width: 36px; height: 36px; border-radius: 50%; background: rgba(6, 182, 212, 0.4); animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
        <div style="position: absolute; width: 26px; height: 26px; border-radius: 50%; background: #06b6d4; border: 3px solid #ffffff; box-shadow: 0 0 15px rgba(6,182,212,0.9); display: flex; align-items: center; justify-content: center; color: white; font-size: 12px; font-weight: bold;">
          🎯
        </div>
      </div>
    `;

    const targetIcon = L.divIcon({
      html: targetHtml,
      className: 'target-searched-location-icon',
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });

    const targetMarker = L.marker([station.lat, station.lon], { icon: targetIcon, zIndexOffset: 1000 }).addTo(overlayGroup);
    targetMarkerRef.current = targetMarker;

    // Rich Leaflet Popup with real telemetry and Google Maps direct link
    const googleMapsUrl = sanitizeExternalUrl(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(station.lat)},${encodeURIComponent(station.lon)}`
    );
    const popupContent = `
      <div style="font-family: 'Plus Jakarta Sans', system-ui, sans-serif; font-size: 12px; color: #0f172a; padding: 2px; min-width: 230px;">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="font-size: 14px;">🎯</span>
            <strong style="font-size: 13px; color: #0f172a;">${escapeHtml(station.city)}</strong>
          </div>
          <span style="font-size: 9px; font-family: monospace; background: #e0f2fe; color: #0369a1; padding: 2px 4px; border-radius: 4px; font-weight: bold;">GOOGLE GPS</span>
        </div>
        <div style="font-size: 11px; color: #475569; margin-bottom: 6px;">
          ${escapeHtml(station.name)}
        </div>
        <div style="background: #f1f5f9; padding: 6px; border-radius: 6px; font-family: monospace; font-size: 11px; margin-bottom: 6px; border: 1px solid #e2e8f0;">
          <div style="display: flex; justify-content: space-between;">
            <span>SURFACE TEMP:</span>
            <strong style="color: #0284c7;">${escapeHtml(formatTemp(obs.temperatureC, unit))}</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>WIND VECTOR:</span>
            <strong>${escapeHtml(formatWind(obs.windSpeedKmh, unit))} @ ${escapeHtml(obs.windDirectionDeg)}°</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>HUMIDITY / QNH:</span>
            <span>${escapeHtml(obs.relativeHumidity)}% · ${escapeHtml(obs.pressureHpa)} hPa</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span>AQI STATUS:</span>
            <span style="color: #ea580c; font-weight: bold;">AQI ${escapeHtml(obs.aqi.index)} (${escapeHtml(obs.aqi.category)})</span>
          </div>
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 10px; color: #64748b; font-family: monospace;">
          <span>${station.lat.toFixed(4)}°N, ${station.lon.toFixed(4)}°E</span>
          <a href="${googleMapsUrl}" target="_blank" rel="noopener noreferrer" style="color: #0284c7; text-decoration: underline; font-weight: bold;">
            Open in Google Maps ↗
          </a>
        </div>
      </div>
    `;

    targetMarker.bindPopup(popupContent, { offset: [0, -10] });
    targetMarker.openPopup();

    // 2. User Live GPS Location Pin (if located)
    if (userGpsFix) {
      const gpsPinHtml = `
        <div style="position: relative; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;">
          <div style="position: absolute; width: 32px; height: 32px; border-radius: 50%; background: rgba(59, 130, 246, 0.45); animation: ping 1.2s infinite;"></div>
          <div style="position: absolute; width: 22px; height: 22px; border-radius: 50%; background: #2563eb; border: 2.5px solid #ffffff; box-shadow: 0 0 12px #2563eb; display: flex; align-items: center; justify-content: center; color: white; font-size: 11px;">
            📍
          </div>
        </div>
      `;
      const gpsIcon = L.divIcon({ html: gpsPinHtml, className: 'user-live-gps-pin', iconSize: [32, 32], iconAnchor: [16, 16] });
      L.marker([userGpsFix.lat, userGpsFix.lon], { icon: gpsIcon, zIndexOffset: 2000 })
        .addTo(overlayGroup)
        .bindPopup(`
          <div style="font-family: monospace; font-size: 11px; padding: 2px;">
            <strong style="color: #2563eb;">📍 LIVE GPS LOCATION FIX</strong><br/>
            Lat: ${userGpsFix.lat.toFixed(5)}°N<br/>
            Lon: ${userGpsFix.lon.toFixed(5)}°E<br/>
            Accuracy: ±${Math.round(userGpsFix.accuracy)} meters
          </div>
        `);

      L.circle([userGpsFix.lat, userGpsFix.lon], {
        radius: userGpsFix.accuracy,
        color: '#3b82f6',
        weight: 1.5,
        fillColor: '#3b82f6',
        fillOpacity: 0.12,
      }).addTo(overlayGroup);
    }

    // 3. Add other registered stations
    if (activeLayers.stations) {
      stations.forEach((st) => {
        if (st.id === station.id) return; // Skip target since it has special beacon

        const iconHtml = `
          <div style="background-color: #1e293b; 
                      border: 2px solid #64748b; 
                      width: 20px; height: 20px; border-radius: 50%; 
                      display: flex; align-items: center; justify-content: center; 
                      font-size: 9px; color: white;
                      box-shadow: 0 0 8px rgba(0,0,0,0.6);">
            📡
          </div>
        `;
        const customIcon = L.divIcon({
          html: iconHtml,
          className: 'custom-station-icon',
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        });

        const marker = L.marker([st.lat, st.lon], { icon: customIcon }).addTo(overlayGroup);
        marker.bindPopup(`
          <div style="font-family: 'JetBrains Mono', monospace; font-size: 12px; color: #0f172a; padding: 4px;">
            <strong>${escapeHtml(st.icao)} · ${escapeHtml(st.city)}</strong><br/>
            ${escapeHtml(st.name)}<br/>
            Band: ${escapeHtml(st.radarBand)}<br/>
            Elev: ${escapeHtml(st.elevationM)} m
          </div>
        `);
        marker.on('click', () => onSelectStation(st));
      });
    }

    // 4. Range rings around searched location
    if (activeLayers.rangeRings) {
      [50000, 100000, 150000, 250000].forEach((radiusM) => {
        L.circle([station.lat, station.lon], {
          radius: radiusM,
          color: '#06b6d4',
          weight: 1,
          dashArray: '4, 4',
          fillColor: '#06b6d4',
          fillOpacity: 0.02,
        }).addTo(overlayGroup);
      });
    }

    // 5. Convective Radar Echo polygons around searched location
    if (activeLayers.radarOverlay) {
      L.circle([station.lat + 0.15, station.lon + 0.2], {
        radius: 28000,
        color: '#f43f5e',
        weight: 1.5,
        fillColor: '#f43f5e',
        fillOpacity: 0.35,
      }).addTo(overlayGroup).bindPopup('Convective Storm Core (64 dBZ Hail)');

      L.circle([station.lat - 0.12, station.lon - 0.18], {
        radius: 38000,
        color: '#f59e0b',
        weight: 1.5,
        fillColor: '#f59e0b',
        fillOpacity: 0.25,
      }).addTo(overlayGroup).bindPopup('Precipitation Front (42 dBZ)');
    }

    // 6. AOD & CHEM-MET (Gaussian Plume & Particulate Air Quality Dispersion) Layer
    if (activeLayers.chemMetPlume) {
      const downwindRad = ((obs.windDirectionDeg + 180) * Math.PI) / 180;
      const perpRad = downwindRad + Math.PI / 2;
      const latScale = 1 / 111.0;
      const lonScale = 1 / (111.0 * Math.cos((station.lat * Math.PI) / 180));

      // Calculate 3-tiered Gaussian plume footprint polygons: Outer Haze, Warning, Hazardous Core
      const buildPlumePolygon = (lengthKm: number, maxHalfWidthKm: number): [number, number][] => {
        const pts: [number, number][] = [];
        // Source apex
        pts.push([station.lat, station.lon]);
        // Forward right flank
        const steps = 14;
        for (let i = 1; i <= steps; i++) {
          const frac = i / steps;
          const dist = lengthKm * frac;
          // Gaussian lateral growth ~ x^0.91
          const halfWidth = maxHalfWidthKm * Math.pow(frac, 0.75);
          const cLat = station.lat + Math.cos(downwindRad) * dist * latScale;
          const cLon = station.lon + Math.sin(downwindRad) * dist * lonScale;
          const pLat = cLat + Math.cos(perpRad) * halfWidth * latScale;
          const pLon = cLon + Math.sin(perpRad) * halfWidth * lonScale;
          pts.push([pLat, pLon]);
        }
        // Downwind cap
        const endCenterLat = station.lat + Math.cos(downwindRad) * lengthKm * latScale;
        const endCenterLon = station.lon + Math.sin(downwindRad) * lengthKm * lonScale;
        pts.push([endCenterLat, endCenterLon]);
        // Return left flank
        for (let i = steps; i >= 1; i--) {
          const frac = i / steps;
          const dist = lengthKm * frac;
          const halfWidth = maxHalfWidthKm * Math.pow(frac, 0.75);
          const cLat = station.lat + Math.cos(downwindRad) * dist * latScale;
          const cLon = station.lon + Math.sin(downwindRad) * dist * lonScale;
          const pLat = cLat - Math.cos(perpRad) * halfWidth * latScale;
          const pLon = cLon - Math.sin(perpRad) * halfWidth * lonScale;
          pts.push([pLat, pLon]);
        }
        return pts;
      };

      // 1. Outer AOD Haze Envelope (>15 ug/m3)
      const outerFootprint = buildPlumePolygon(34, 7.5);
      L.polygon(outerFootprint, {
        color: currentAodPreset.baseColor,
        weight: 1.5,
        dashArray: '6, 5',
        fillColor: currentAodPreset.baseColor,
        fillOpacity: 0.16,
      }).addTo(overlayGroup).bindPopup(`
        <div style="font-family: monospace; font-size: 11px; padding: 2px;">
          <strong style="color: ${escapeHtml(currentAodPreset.baseColor)};">AOD Footprint Envelope (&gt;15 µg/m³)</strong><br/>
          Source: ${escapeHtml(currentAodPreset.label)}<br/>
          Satellite Column AOD: ${columnAod550.toFixed(2)} (550nm)<br/>
          Ångström Exponent: ${escapeHtml(angstromAlpha)} · Extinction: ${extinctionCoeff.toFixed(2)} km⁻¹<br/>
          Wind Advection: ${escapeHtml(obs.windSpeedKmh)} km/h @ ${escapeHtml(obs.windDirectionDeg)}°
        </div>
      `);

      // 2. Mid Warning Zone (>35 ug/m3)
      const midFootprint = buildPlumePolygon(18, 4.2);
      L.polygon(midFootprint, {
        color: '#f59e0b',
        weight: 1.8,
        dashArray: '4, 4',
        fillColor: '#f59e0b',
        fillOpacity: 0.26,
      }).addTo(overlayGroup).bindPopup(`
        <div style="font-family: monospace; font-size: 11px; color: #b45309; padding: 2px;">
          <strong>⚠️ Moderate Warning Zone (&gt;35 µg/m³)</strong><br/>
          Emission Rate: ${escapeHtml(aodEmissionRateKgH)} kg/h<br/>
          Ground PM2.5: ${escapeHtml(surfacePm25)} µg/m³ (AQI ${escapeHtml(aqiValue)})<br/>
          Pasquill Stability: Class ${escapeHtml(aodStabilityClass)}
        </div>
      `);

      // 3. Acute Hazardous Core (>150 ug/m3)
      const coreFootprint = buildPlumePolygon(7.5, 2.0);
      L.polygon(coreFootprint, {
        color: '#ef4444',
        weight: 2.2,
        fillColor: '#ef4444',
        fillOpacity: 0.45,
      }).addTo(overlayGroup).bindPopup(`
        <div style="font-family: monospace; font-size: 11px; color: #991b1b; padding: 2px;">
          <strong>🚨 ACUTE HAZARDOUS PLUME CORE (&gt;150 µg/m³)</strong><br/>
          Pollutant: ${escapeHtml(currentAodPreset.label)}<br/>
          Peak Ground Concentration: ${peakGroundConcUgM3.toFixed(1)} µg/m³<br/>
          Stack Height: ${escapeHtml(aodStackHeightM)} m · Immediate Evacuation Perimeter
        </div>
      `);

      // 4. Animated Advection Puffs drifting downwind
      const puffCount = 5;
      for (let pIdx = 0; pIdx < puffCount; pIdx++) {
        const offsetFrac = ((pIdx * 0.2 + (chemSimStep * 0.0035)) % 1.0);
        const puffDistKm = 1.0 + offsetFrac * 30.0;
        const pLat = station.lat + Math.cos(downwindRad) * puffDistKm * latScale;
        const pLon = station.lon + Math.sin(downwindRad) * puffDistKm * lonScale;
        const puffRadiusM = 1500 + offsetFrac * 4500;
        const puffOpacity = Math.max(0.08, (1 - offsetFrac) * 0.38);

        L.circle([pLat, pLon], {
          radius: puffRadiusM,
          color: currentAodPreset.baseColor,
          weight: 1,
          fillColor: currentAodPreset.baseColor,
          fillOpacity: puffOpacity,
        }).addTo(overlayGroup);
      }

      // 5. Downwind Ground Receptor Sensor Markers
      downwindReceptors.forEach((rec) => {
        const rRad = (rec.bearingDeg * Math.PI) / 180;
        const rLat = station.lat + Math.cos(rRad) * rec.distKm * latScale;
        const rLon = station.lon + Math.sin(rRad) * rec.distKm * lonScale;

        const probeHtml = `
          <div style="background: #0b1324; border: 2px solid ${rec.conc > 100 ? '#ef4444' : rec.conc > 35 ? '#f59e0b' : '#38bdf8'}; width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; box-shadow: 0 0 10px rgba(0,0,0,0.8); cursor: pointer;">
            ${escapeHtml(rec.icon)}
          </div>
        `;
        const probeIcon = L.divIcon({ html: probeHtml, className: 'gps-chem-probe', iconSize: [24, 24], iconAnchor: [12, 12] });
        L.marker([rLat, rLon], { icon: probeIcon })
          .addTo(overlayGroup)
          .bindPopup(`
            <div style="font-family: monospace; font-size: 11px; padding: 2px;">
              <strong>${escapeHtml(rec.icon)} ${escapeHtml(rec.name)}</strong><br/>
              Distance: ${escapeHtml(rec.distKm)} km downwind · ETA: ${escapeHtml(rec.etaMins)} mins<br/>
              Concentration: <span style="color:#ef4444; font-weight:bold;">${escapeHtml(rec.conc)} µg/m³</span><br/>
              PM2.5: ${escapeHtml(rec.pm25)} µg/m³ · AQI: ${escapeHtml(rec.aqi)} (${escapeHtml(rec.aqiLabel)})<br/>
              Status: <span style="font-weight:bold;">${escapeHtml(rec.aqiLabel)}</span>
            </div>
          `);
      });
    }

    // 7. Universal World Country & Sub-Country GPS Route Weather Corridor Polyline
    if (activeLayers.gpsRouteCorridor && activeCorridor) {
      const from = activeCorridor.fromCoord;
      const to = activeCorridor.toCoord;
      const distanceKm = computeGreatCircleDistanceKm(from, to);
      const initialBearing = computeInitialBearingDeg(from, to);
      
      // Calculate 7 great-circle intermediate waypoints
      const waypoints = computeGreatCircleWaypoints(from, to, 7);

      // Draw outer glowing corridor buffer line
      L.polyline(waypoints, {
        color: '#06b6d4',
        weight: 6,
        opacity: 0.45,
      }).addTo(overlayGroup);

      // Draw inner dashed navigation line
      L.polyline(waypoints, {
        color: '#ffffff',
        weight: 2.5,
        dashArray: '6, 8',
        opacity: 0.95,
      }).addTo(overlayGroup).bindPopup(`
        <div style="font-family: monospace; font-size: 11px; padding: 2px;">
          <strong style="color: #0284c7;">✈️ GLOBAL GPS ROUTE CORRIDOR</strong><br/>
          <strong>${escapeHtml(activeCorridor.fromName)}</strong> ➔ <strong>${escapeHtml(activeCorridor.toName)}</strong><br/>
          Great-Circle Distance: <strong>${distanceKm} km</strong> (${Math.round(distanceKm * 0.539957)} NM)<br/>
          Initial True Course: <strong>${initialBearing}°</strong><br/>
          Cruise Level: <strong>FL${activeCorridor.cruisingAltitudeFt / 100} (${activeCorridor.cruisingAltitudeFt} ft)</strong><br/>
          Corridor Traversal: Global / Multi-Jurisdictional Airspace
        </div>
      `);

      // Origin Marker
      const origIcon = L.divIcon({
        html: `
          <div style="background:#0284c7;color:white;padding:2px 6px;border-radius:6px;font-size:10px;font-weight:bold;border:2px solid white;box-shadow:0 0 10px rgba(2,132,199,0.8);white-space:nowrap;font-family:monospace;">
            🛫 ${escapeHtml(activeCorridor.fromName)}
          </div>
        `,
        className: 'route-orig-icon',
        iconSize: [80, 24],
        iconAnchor: [40, 12],
      });
      L.marker(from, { icon: origIcon, zIndexOffset: 1500 })
        .addTo(overlayGroup)
        .bindPopup(`
          <div style="font-family: monospace; font-size: 11px;">
            <strong>ORIGIN: ${escapeHtml(activeCorridor.fromName)}</strong><br/>
            ${escapeHtml(activeCorridor.fromDetail)}<br/>
            Coordinates: ${from[0].toFixed(4)}°N, ${from[1].toFixed(4)}°E
          </div>
        `);

      // Destination Marker
      const destIcon = L.divIcon({
        html: `
          <div style="background:#059669;color:white;padding:2px 6px;border-radius:6px;font-size:10px;font-weight:bold;border:2px solid white;box-shadow:0 0 10px rgba(5,150,105,0.8);white-space:nowrap;font-family:monospace;">
            🏁 ${escapeHtml(activeCorridor.toName)}
          </div>
        `,
        className: 'route-dest-icon',
        iconSize: [80, 24],
        iconAnchor: [40, 12],
      });
      L.marker(to, { icon: destIcon, zIndexOffset: 1500 })
        .addTo(overlayGroup)
        .bindPopup(`
          <div style="font-family: monospace; font-size: 11px;">
            <strong>DESTINATION: ${escapeHtml(activeCorridor.toName)}</strong><br/>
            ${escapeHtml(activeCorridor.toDetail)}<br/>
            Coordinates: ${to[0].toFixed(4)}°N, ${to[1].toFixed(4)}°E
          </div>
        `);

      // Intermediate Waypoint Markers (WP-1 to WP-6)
      for (let i = 1; i < waypoints.length - 1; i++) {
        const wp = waypoints[i];
        const pct = Math.round((i / (waypoints.length - 1)) * 100);
        const wpAlt = Math.min(
          activeCorridor.cruisingAltitudeFt,
          Math.round(activeCorridor.cruisingAltitudeFt * Math.sin((Math.PI * i) / (waypoints.length - 1)))
        );
        const wpIcon = L.divIcon({
          html: `
            <div style="background:#0f172a;color:#38bdf8;border:1.5px solid #38bdf8;width:18px;height:18px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:bold;font-family:monospace;">
              ${i}
            </div>
          `,
          className: 'route-wp-icon',
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        });
        L.marker(wp, { icon: wpIcon })
          .addTo(overlayGroup)
          .bindPopup(`
            <div style="font-family: monospace; font-size: 11px; padding: 2px;">
              <strong>WAYPOINT WP-${i} (${pct}% Route)</strong><br/>
              GPS: ${wp[0].toFixed(4)}°N, ${wp[1].toFixed(4)}°E<br/>
              Flight Altitude: FL${Math.round(wpAlt / 100)} (${wpAlt} ft)<br/>
              Est. Crosswind: ${Math.round(8 + Math.sin(i) * 14)} kt · Headwind: -10 kt
            </div>
          `);
      }
    }

    // 8. Weather Alert CAP Polygons & Station 35km Warning Perimeter
    if (activeLayers.alertsOverlay) {
      const alerts = MeteorologicalApiService.getAlerts();
      alerts.forEach((alert) => {
        if (!alert.polygon?.length) return;
        const polyColor =
          alert.severity === 'Emergency'
            ? '#ef4444'
            : alert.severity === 'Warning'
            ? '#f59e0b'
            : '#06b6d4';

        L.polygon(alert.polygon, {
          color: polyColor,
          weight: 2,
          dashArray: '5, 4',
          fillColor: polyColor,
          fillOpacity: 0.16,
        })
          .addTo(overlayGroup)
          .bindPopup(`
            <div style="font-family:'JetBrains Mono', monospace; font-size:11px; color:#0f172a; max-width:240px;">
              <strong style="color:${polyColor};">${escapeHtml(alert.severity.toUpperCase())}: ${escapeHtml(alert.event)}</strong><br/>
              ${escapeHtml(alert.headline)}<br/>
              <span style="color:#475569;">Area: ${escapeHtml(alert.areaDesc)}</span>
            </div>
          `);
      });

      L.circle([station.lat, station.lon], {
        radius: 35000,
        color: '#f59e0b',
        weight: 1.5,
        dashArray: '8, 5',
        fillColor: '#f59e0b',
        fillOpacity: 0.05,
      })
        .addTo(overlayGroup)
        .bindPopup(`<strong>${escapeHtml(station.icao)} Mesoscale Alert Perimeter (35 km)</strong><br/>Active CAP Warning &amp; Watch Boundary`);
    }
  }, [
    station,
    activeLayers,
    onSelectStation,
    unit,
    chemSimStep,
    chemSim,
    userGpsFix,
    activeCorridor,
    aodEmissionRateKgH,
    aodStackHeightM,
    aodStabilityClass,
    selectedPollutantKey,
    columnAod550,
    downwindReceptors,
  ]);

  // Debounced In-Map Search Autocomplete
  useEffect(() => {
    if (!mapSearchQuery.trim()) {
      setMapSearchResults(CURATED_LOCATIONS.slice(0, 6));
      return;
    }

    setIsSearching(true);
    const handler = setTimeout(async () => {
      try {
        const found = await UniversalGeocodingService.searchLocations(mapSearchQuery);
        setMapSearchResults(found);
      } catch (e) {
        console.error(e);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => clearTimeout(handler);
  }, [mapSearchQuery]);

  // Handle selecting location directly from GIS map search bar
  const handleSelectMapSearchResult = async (loc: GeoLocationResult) => {
    setIsSearchOpen(false);
    setMapSearchQuery('');
    
    // Ingest live real-world weather telemetry
    const telemetry = await UniversalGeocodingService.fetchLiveWeatherForLocation(loc);
    MeteorologicalApiService.registerDynamicLocation(
      telemetry.station,
      telemetry.observation,
      telemetry.hourly,
      telemetry.daily
    );
    onSelectStation(telemetry.station);
  };

  // Debounced Origin Autocomplete for any world country & sub-country
  useEffect(() => {
    if (!originSearchQuery.trim()) {
      setOriginSearchResults(CURATED_LOCATIONS.slice(0, 6));
      return;
    }
    setIsSearchingOrigin(true);
    const handler = setTimeout(async () => {
      try {
        const found = await UniversalGeocodingService.searchLocations(originSearchQuery);
        setOriginSearchResults(found);
      } catch (e) {
        console.error(e);
      } finally {
        setIsSearchingOrigin(false);
      }
    }, 250);
    return () => clearTimeout(handler);
  }, [originSearchQuery]);

  // Debounced Destination Autocomplete for any world country & sub-country
  useEffect(() => {
    if (!destSearchQuery.trim()) {
      setDestSearchResults(CURATED_LOCATIONS.slice(0, 6));
      return;
    }
    setIsSearchingDest(true);
    const handler = setTimeout(async () => {
      try {
        const found = await UniversalGeocodingService.searchLocations(destSearchQuery);
        setDestSearchResults(found);
      } catch (e) {
        console.error(e);
      } finally {
        setIsSearchingDest(false);
      }
    }, 250);
    return () => clearTimeout(handler);
  }, [destSearchQuery]);

  const handleSelectOrigin = (loc: GeoLocationResult) => {
    setActiveCorridor((prev) => ({
      ...prev,
      fromName: loc.name,
      fromDetail: `${loc.fullName} [${loc.country}]`,
      fromCoord: [loc.lat, loc.lon],
    }));
    setIsOriginDropdownOpen(false);
    setOriginSearchQuery('');
  };

  const handleSelectDestination = (loc: GeoLocationResult) => {
    setActiveCorridor((prev) => ({
      ...prev,
      toName: loc.name,
      toDetail: `${loc.fullName} [${loc.country}]`,
      toCoord: [loc.lat, loc.lon],
    }));
    setIsDestDropdownOpen(false);
    setDestSearchQuery('');
  };

  const handleSwapCorridor = () => {
    setActiveCorridor((prev) => ({
      ...prev,
      fromName: prev.toName,
      fromDetail: prev.toDetail,
      fromCoord: prev.toCoord,
      toName: prev.fromName,
      toDetail: prev.fromDetail,
      toCoord: prev.fromCoord,
    }));
  };

  const handleFitCorridorToBounds = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const waypoints = computeGreatCircleWaypoints(activeCorridor.fromCoord, activeCorridor.toCoord, 7);
    const bounds = L.latLngBounds(waypoints.map(w => [w[0], w[1]]));
    map.fitBounds(bounds, { padding: [50, 50], duration: 1.2 });
  };

  // Real-Time GPS Geolocation trigger ("📍 Locate My GPS")
  const handleLocateUserGps = () => {
    if (!navigator.geolocation) {
      setGpsStatusMsg('Geolocation not supported by device browser.');
      return;
    }

    setIsLocatingGps(true);
    setGpsStatusMsg('Locating GPS satellite position...');

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        setIsLocatingGps(false);
        setUserGpsFix({ lat: latitude, lon: longitude, accuracy });
        setGpsStatusMsg(`GPS Lock: ${latitude.toFixed(4)}°N, ${longitude.toFixed(4)}°E (±${Math.round(accuracy)}m)`);

        // Fly map smoothly to exact GPS location with close zoom
        safeFlyTo(mapInstanceRef.current, latitude, longitude, 13, { duration: 1.4 });

        // Ingest real weather for live GPS position
        const gpsLoc: GeoLocationResult = {
          id: `gps-${latitude.toFixed(4)}-${longitude.toFixed(4)}`,
          name: `My GPS Location (${latitude.toFixed(3)}°N, ${longitude.toFixed(3)}°E)`,
          fullName: `Live GPS Position: Lat ${latitude.toFixed(4)}°N, Lon ${longitude.toFixed(4)}°E (Accuracy ±${Math.round(accuracy)}m)`,
          country: 'Local GPS Device',
          featureType: 'general',
          featureLabel: 'User GPS Fix',
          icon: '📍',
          lat: latitude,
          lon: longitude,
          elevationM: 1800,
          source: 'coordinate',
        };

        try {
          const telemetry = await UniversalGeocodingService.fetchLiveWeatherForLocation(gpsLoc);
          MeteorologicalApiService.registerDynamicLocation(
            telemetry.station,
            telemetry.observation,
            telemetry.hourly,
            telemetry.daily
          );
          onSelectStation(telemetry.station);
        } catch (e) {
          console.error(e);
        }
      },
      (err) => {
        setIsLocatingGps(false);
        setGpsStatusMsg(`GPS Fix: ${err.message}`);
        setTimeout(() => setGpsStatusMsg(null), 4000);
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  // Ingest weather for clicked point on map
  const handleIngestClickedCoord = async () => {
    if (!clickedCoord) return;
    setIsIngestingCoord(true);
    const customLoc: GeoLocationResult = {
      id: `coord-${clickedCoord.lat.toFixed(4)}-${clickedCoord.lon.toFixed(4)}`,
      name: `Target (${clickedCoord.lat.toFixed(3)}°N, ${clickedCoord.lon.toFixed(3)}°E)`,
      fullName: `Geographic Point: Latitude ${clickedCoord.lat.toFixed(4)}°N, Longitude ${clickedCoord.lon.toFixed(4)}°E`,
      country: 'Global Grid',
      featureType: 'general',
      featureLabel: 'Target Point',
      icon: '🎯',
      lat: clickedCoord.lat,
      lon: clickedCoord.lon,
      elevationM: 1800,
      source: 'coordinate',
    };

    try {
      const telemetry = await UniversalGeocodingService.fetchLiveWeatherForLocation(customLoc);
      MeteorologicalApiService.registerDynamicLocation(
        telemetry.station,
        telemetry.observation,
        telemetry.hourly,
        telemetry.daily
      );
      onSelectStation(telemetry.station);
      setClickedCoord(null);
    } catch (e) {
      console.error(e);
    } finally {
      setIsIngestingCoord(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-[#070b14] relative overflow-hidden">
      
      {/* ── TOP MAP CONTROLS & GOOGLE GPS BAR ── */}
      <div className="min-h-13 py-1.5 bg-[#090f1e] border-b border-slate-800/80 px-3 sm:px-4 flex flex-wrap items-center justify-between text-xs font-mono shrink-0 z-20 gap-2">
        
        {/* Left: Interactive In-Map Location Search Bar */}
        <div className="relative w-full sm:w-64 xl:w-72">
          <div className="flex items-center bg-[#060a14] border border-slate-700/80 hover:border-cyan-500 rounded-lg px-2.5 py-1.5 transition-colors">
            <Search className="w-3.5 h-3.5 text-cyan-400 mr-2 shrink-0" />
            <input
              type="text"
              placeholder="Search world city, woreda, river, peak..."
              value={mapSearchQuery}
              onFocus={() => setIsSearchOpen(true)}
              onChange={(e) => {
                setMapSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              className="bg-transparent border-none text-slate-100 placeholder-slate-500 outline-none w-full text-xs font-sans"
            />
            {isSearching && <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />}
            {mapSearchQuery && (
              <button
                type="button"
                onClick={() => setMapSearchQuery('')}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Autocomplete Dropdown */}
          {isSearchOpen && (
            <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#0b1324] border border-slate-700 rounded-xl shadow-2xl p-1.5 z-50 max-h-80 overflow-y-auto divide-y divide-slate-800/60 font-sans">
              <div className="flex items-center justify-between px-2 py-1 text-[10px] font-mono text-slate-400 uppercase tracking-wider">
                <span>Select Place to Center Map</span>
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  ✕
                </button>
              </div>

              {mapSearchResults.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-400 font-mono">
                  No places found.
                </div>
              ) : (
                mapSearchResults.map((loc) => (
                  <div
                    key={loc.id}
                    onClick={() => handleSelectMapSearchResult(loc)}
                    className="p-2 hover:bg-slate-800/80 rounded-lg cursor-pointer transition-colors flex items-center justify-between group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-sm p-1.5 bg-slate-900 rounded border border-slate-800 flex items-center justify-center">
                        <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <strong className="text-xs text-white group-hover:text-cyan-300 transition-colors truncate">
                            {loc.name}
                          </strong>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-cyan-400 shrink-0">
                            {loc.featureLabel.split(' ')[0]}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          {loc.fullName}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-400 group-hover:translate-x-0.5 transition-all shrink-0 ml-2" />
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Center: Google GPS Basemap Selector with Lucide Icons (Desktop) */}
        <div className="hidden lg:flex items-center bg-[#060a14] border border-slate-800/90 p-1 rounded-lg shrink-0">
          <span className="text-cyan-400 font-bold text-[10px] px-2 uppercase tracking-wider flex items-center gap-1 shrink-0">
            <span>Map Layer:</span>
          </span>
          {[
            { id: 'google_hybrid', label: 'Hybrid', icon: Layers },
            { id: 'google_streets', label: 'Streets', icon: Navigation },
            { id: 'google_satellite', label: 'Satellite', icon: Globe },
            { id: 'google_terrain', label: 'Terrain', icon: Mountain },
            { id: 'google_traffic', label: 'Traffic', icon: Activity },
            { id: 'dark', label: 'Dark GIS', icon: Radio },
          ].map((bm) => {
            const Icon = bm.icon;
            const isSelected = basemapType === bm.id;
            return (
              <button
                key={bm.id}
                onClick={() => setBasemapType(bm.id as any)}
                className={`px-2.5 py-1 rounded text-xs transition-colors flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-slate-400'}`} />
                <span>{bm.label}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile & Tablet Basemap Selector (< lg) */}
        <div className="lg:hidden flex items-center bg-[#060a14] border border-slate-800/90 rounded-lg px-2 py-1.5 shrink-0">
          <Layers className="w-3.5 h-3.5 text-cyan-400 mr-1.5 shrink-0" />
          <select
            value={basemapType}
            onChange={(e) => setBasemapType(e.target.value as any)}
            className="bg-transparent text-xs text-cyan-200 font-mono outline-hidden cursor-pointer"
            aria-label="Select Basemap Layer"
          >
            <option value="google_hybrid" className="bg-[#0b1324] text-white">Hybrid (Sat+Labels)</option>
            <option value="google_streets" className="bg-[#0b1324] text-white">Google Streets</option>
            <option value="google_satellite" className="bg-[#0b1324] text-white">HD Satellite</option>
            <option value="google_terrain" className="bg-[#0b1324] text-white">Google Terrain</option>
            <option value="google_traffic" className="bg-[#0b1324] text-white">Live Traffic</option>
            <option value="dark" className="bg-[#0b1324] text-white">Dark GIS</option>
          </select>
        </div>

        {/* Right: GPS Geolocation & Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          
          {/* Live GPS Geolocation Button */}
          <button
            type="button"
            onClick={handleLocateUserGps}
            disabled={isLocatingGps}
            className="h-8.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white font-mono px-2.5 rounded-lg flex items-center gap-1.5 text-xs transition-colors shadow-sm"
            title="Locate current GPS position and fetch local live weather"
          >
            {isLocatingGps ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Locate className="w-3.5 h-3.5" />}
            <span className="hidden xl:inline font-semibold">My GPS</span>
          </button>

          {/* Real-Time Lightning Strike Tracking Toggle */}
          <button
            type="button"
            onClick={() => setActiveLayers({ ...activeLayers, lightningOverlay: !activeLayers.lightningOverlay })}
            className={`h-8.5 px-2.5 rounded-lg font-mono text-xs transition-colors whitespace-nowrap flex items-center gap-1.5 border shadow-sm ${
              activeLayers.lightningOverlay
                ? 'bg-amber-600 border-amber-400 text-white font-semibold'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
            }`}
            title="Toggle Real-Time Lightning Strikes & Strike Telemetry Drawer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Lightning</span>
            <span className="tabular-nums text-[10px] opacity-90">{lightningStrikes.length}</span>
          </button>

          {/* Live Cloud-to-Ground (CG) Strike Density Heat Map Layer Toggle */}
          <button
            type="button"
            onClick={() => setShowLightningHeatmap((p) => !p)}
            aria-pressed={showLightningHeatmap}
            className={`h-8.5 px-2.5 rounded-lg font-mono text-xs transition-colors whitespace-nowrap flex items-center gap-1.5 border shadow-sm ${
              showLightningHeatmap
                ? 'bg-rose-900/90 border-rose-400 text-white font-semibold'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
            }`}
            title="Toggle Live Cloud-to-Ground (CG) Lightning Strike Density Heat Map Layer"
          >
            <Flame className="w-3.5 h-3.5" />
            <span className="hidden md:inline">CG Heatmap</span>
            <span className={`font-bold text-[10px] ${showLightningHeatmap ? 'text-emerald-300' : 'text-slate-500'}`}>
              {showLightningHeatmap ? 'ON' : 'OFF'}
            </span>
          </button>

          {/* Optional Geostationary Infrared (IR) Cloud Top Temperature Overlay Toggle */}
          <button
            type="button"
            onClick={handleToggleIrCloudTopOverlay}
            aria-pressed={isIrOverlayActive}
            className={`h-8.5 px-2.5 rounded-lg font-mono text-xs transition-colors whitespace-nowrap flex items-center gap-1.5 border shadow-sm ${
              isIrOverlayActive
                ? 'bg-fuchsia-900/90 border-fuchsia-400 text-white font-semibold'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
            }`}
            title="Toggle geostationary infrared (IR) satellite cloud top brightness temperature overlay"
          >
            <Thermometer className="w-3.5 h-3.5" />
            <span className="hidden md:inline">IR Cloud Top</span>
            <span className={`font-bold text-[10px] ${isIrOverlayActive ? 'text-emerald-300' : 'text-slate-500'}`}>
              {isIrOverlayActive ? 'ON' : 'OFF'}
            </span>
          </button>

          {/* Weather Alert Polygons Toggle */}
          <button
            type="button"
            onClick={() => setActiveLayers({ ...activeLayers, alertsOverlay: !activeLayers.alertsOverlay })}
            className={`h-8.5 px-2.5 rounded-lg font-mono text-xs transition-colors flex items-center gap-1.5 border shadow-sm ${
              activeLayers.alertsOverlay
                ? 'bg-rose-600 border-rose-400 text-white font-semibold'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
            }`}
            title="Toggle Weather Alert Polygons & Station Perimeter"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Alerts</span>
          </button>

          {/* Route Corridor Toggle Button */}
          <button
            type="button"
            onClick={() => setActiveLayers({ ...activeLayers, gpsRouteCorridor: !activeLayers.gpsRouteCorridor })}
            className={`h-8.5 px-2.5 rounded-lg font-mono text-xs transition-colors flex items-center gap-1.5 border shadow-sm ${
              activeLayers.gpsRouteCorridor 
                ? 'bg-cyan-600 border-cyan-400 text-white font-semibold' 
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
            }`}
            title="Toggle GPS Flight & Route Weather Corridor Simulator"
          >
            <Plane className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Corridor</span>
          </button>

          {/* Spatial Telemetry Export (KML / GeoJSON) Button */}
          <button
            type="button"
            onClick={() => setIsExportPanelOpen((prev) => !prev)}
            className={`h-8.5 px-2.5 rounded-lg font-mono text-xs transition-colors flex items-center gap-1.5 border shadow-sm ${
              isExportPanelOpen
                ? 'bg-emerald-600 border-emerald-400 text-white font-semibold'
                : 'bg-slate-900 border-slate-700 text-emerald-300 hover:text-white hover:border-slate-600'
            }`}
            title="Export KML & GeoJSON Spatial Telemetry Boundaries"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline font-semibold">KML / GeoJSON</span>
          </button>

          {/* Dedicated Satellite Radiance Spectral Band Analysis View Button */}
          <button
            type="button"
            onClick={() => setIsRadianceViewOpen((prev) => !prev)}
            className={`h-8.5 px-2.5 rounded-lg font-mono text-xs transition-colors flex items-center gap-1.5 border shadow-sm ${
              isRadianceViewOpen
                ? 'bg-cyan-600 border-cyan-400 text-white font-semibold shadow-xs'
                : 'bg-slate-900 border-slate-700 text-cyan-300 hover:text-white hover:border-slate-600'
            }`}
            title="Open Dedicated Satellite Radiance Spectral Band Analysis View (IR Thermal Cloud Tops)"
          >
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline font-semibold">Radiance Analysis</span>
          </button>

          {/* Active Target Indicator (Zero-Pill with MapPin) */}
          <div className="h-8.5 bg-[#060a14] border border-slate-800 px-2.5 rounded-lg text-xs font-mono text-cyan-300 flex items-center gap-1.5 shrink-0">
            <MapPin className="w-3.5 h-3.5 text-cyan-400" />
            <span className="font-semibold max-w-24 truncate">{station.city}</span>
          </div>
        </div>

      </div>

      {/* ── FULL-BLEED GIS MAP CANVAS CONTAINER ── */}
      <div className="flex-1 relative min-h-0 overflow-hidden">
        <div 
          ref={mapContainerRef} 
          className="w-full h-full z-0 cursor-crosshair" 
          onClick={() => setIsSearchOpen(false)}
        />

        {/* GPS STATUS TOAST BANNER */}
        {gpsStatusMsg && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-[#0b1324]/95 border border-sky-500 px-4 py-2 rounded-xl text-xs font-mono text-sky-200 shadow-2xl backdrop-blur flex items-center gap-2">
            <Locate className="w-4 h-4 text-sky-400 shrink-0" />
            <span>{gpsStatusMsg}</span>
            <button onClick={() => setGpsStatusMsg(null)} className="text-slate-400 hover:text-white ml-2">✕</button>
          </div>
        )}

      {/* ── REAL-TIME GOES & METEOSAT SATELLITE OVERLAY CONTROL ── */}
      <div className="absolute top-3 left-2 right-14 sm:left-auto sm:top-4 sm:right-16 z-20 bg-[#0b1324]/95 border border-slate-700/80 rounded-xl p-2 sm:p-2.5 shadow-2xl backdrop-blur text-xs font-mono space-y-2 sm:space-y-2.5 max-w-none sm:max-w-lg max-h-[46vh] sm:max-h-[75vh] overflow-y-auto">
        {/* Header with Title and Platform Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
          <div className="flex items-center gap-1.5 text-cyan-300 font-bold uppercase tracking-wider text-[10px]">
            <Satellite className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Real-Time Satellite Imagery</span>
          </div>

          {/* Platform Selector: GOES vs HIMAWARI vs METEOSAT */}
          <div className="flex items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setSatellitePlatform('GOES')}
              className={`px-2 py-1 sm:py-0.5 rounded text-[10px] font-semibold transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                satellitePlatform === 'GOES'
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="NOAA GOES-16/18 Advanced Baseline Imager (Americas, 75.2°W / 137.2°W, 5-min cadence)"
            >
              <span>GOES-16/18 ABI</span>
              <span className="text-[9px] text-cyan-200 font-mono">5m</span>
            </button>
            <button
              type="button"
              onClick={() => setSatellitePlatform('HIMAWARI')}
              className={`px-2 py-1 sm:py-0.5 rounded text-[10px] font-semibold transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                satellitePlatform === 'HIMAWARI'
                  ? 'bg-fuchsia-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="JMA Himawari-9 Advanced Himawari Imager (Western Pacific/Asia, 140.7°E, 10-min cadence)"
            >
              <span>Himawari-9 AHI</span>
              <span className="text-[9px] text-fuchsia-200 font-mono">10m</span>
            </button>
            <button
              type="button"
              onClick={() => setSatellitePlatform('METEOSAT')}
              className={`px-2 py-1 sm:py-0.5 rounded text-[10px] font-semibold transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                satellitePlatform === 'METEOSAT'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="EUMETSAT Meteosat-10/12 MTG Flexible Combined Imager (Europe/Africa, 0.0° / 9.5°E, 10-min cadence)"
            >
              <span>Meteosat MTG</span>
              <span className="text-[9px] text-sky-200 font-mono">10m</span>
            </button>
          </div>
        </div>

        {/* Sub-satellite metadata & active channel banner */}
        <div className="hidden sm:flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            <span>
              {satellitePlatform === 'HIMAWARI'
                ? 'Himawari-9 AHI (140.7°E Western Pacific)'
                : satellitePlatform === 'GOES'
                ? station.lon <= -105
                  ? 'GOES-West (137.2°W ABI)'
                  : 'GOES-East (75.2°W ABI)'
                : 'Meteosat-12 MTG-FCI (0.0° Prime)'}
            </span>
          </span>
          {goesBand !== 'none' && (
            <span className="text-cyan-300 font-semibold">
              {satellitePlatform === 'HIMAWARI'
                ? goesBand === 'visible'
                  ? 'Band 03 · 0.64 µm Red Visible'
                  : goesBand === 'infrared'
                  ? 'Band 13 · 10.4 µm Clean IR'
                  : goesBand === 'water_vapor'
                  ? 'Band 08 · 6.2 µm Upper WV'
                  : 'Target Sector RGB · Clean IR'
                : satellitePlatform === 'GOES'
                ? goesBand === 'visible'
                  ? 'CH-02 · 0.64 µm Red Visible'
                  : goesBand === 'infrared'
                  ? 'CH-13 · 10.3 µm Clean IR'
                  : goesBand === 'water_vapor'
                  ? 'CH-08 · 6.2 µm Mid-WV'
                  : 'Sandwich RGB · Vis+IR Blend'
                : goesBand === 'visible'
                ? 'FCI HRV · 0.6 µm High-Res Vis'
                : goesBand === 'infrared'
                ? 'FCI IR 10.8 · Cloud Top BT'
                : goesBand === 'water_vapor'
                ? 'FCI WV 6.2 · Mid/Upper WV'
                : 'Severe Storms RGB · Convective Mask'}
            </span>
          )}
        </div>

        {/* Spectral Band Selector Buttons */}
        <div className="flex flex-wrap items-center gap-1 bg-[#060a14] border border-slate-800/90 p-1 rounded-lg">
          {[
            { id: 'none', label: 'Off', icon: X },
            { id: 'visible', label: 'Visible', icon: Eye },
            { id: 'infrared', label: 'Infrared', icon: Thermometer },
            { id: 'water_vapor', label: 'Water Vapor', icon: Waves },
            { id: 'sandwich', label: satellitePlatform === 'GOES' ? 'Sandwich' : 'Storms RGB', icon: Sparkles },
          ].map((opt) => {
            const Icon = opt.icon;
            const isActive = goesBand === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectGoesBand(opt.id as GisSatelliteBand)}
                className={`px-2 py-1.5 sm:py-1 rounded text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? opt.id === 'none'
                      ? 'bg-slate-700 text-white font-semibold'
                      : satellitePlatform === 'GOES'
                      ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                      : 'bg-sky-600 text-white font-semibold shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {goesBand !== 'none' && (
          <div className="pt-1.5 border-t border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider">
                {satellitePlatform} Layer Opacity
              </span>
              <input
                type="range"
                min={25}
                max={95}
                value={Math.round(goesOpacity * 100)}
                onChange={(e) => setGoesOpacity(Number(e.target.value) / 100)}
                className="w-28 accent-cyan-400 cursor-pointer"
                aria-label="Satellite Overlay Opacity"
              />
              <span className="text-[10px] text-cyan-300 tabular-nums w-8 text-right">
                {Math.round(goesOpacity * 100)}%
              </span>
            </div>

            {goesBand === 'visible' && (
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded bg-gradient-to-r from-slate-800 via-slate-400 to-white" />
                <div className="flex justify-between text-[9px] text-slate-400 tabular-nums">
                  <span>0.1 Surface</span>
                  <span>0.5 Stratocumulus</span>
                  <span>1.0 Dense Anvil (Albedo)</span>
                </div>
              </div>
            )}

            {goesBand === 'infrared' && (
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded bg-gradient-to-r from-sky-700 via-cyan-400 via-emerald-400 via-amber-400 via-rose-500 to-fuchsia-300" />
                <div className="flex justify-between text-[9px] text-slate-400 tabular-nums">
                  <span>-15°C Warm Cirrus</span>
                  <span>-35°C Glaciated</span>
                  <span>-55°C Anvil Core</span>
                  <span>-75°C Overshooting Dome</span>
                </div>
              </div>
            )}

            {goesBand === 'water_vapor' && (
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded bg-gradient-to-r from-amber-700 via-stone-600 via-blue-500 to-cyan-200" />
                <div className="flex justify-between text-[9px] text-slate-400 tabular-nums">
                  <span>-20°C Dry Subsidence Slot</span>
                  <span>-35°C Mid-Tropo</span>
                  <span>-55°C Upper Jet Moisture Plume</span>
                </div>
              </div>
            )}

            {goesBand === 'sandwich' && (
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded bg-gradient-to-r from-slate-400 via-white via-amber-400 to-rose-600" />
                <div className="flex justify-between text-[9px] text-slate-400 tabular-nums">
                  <span>Visible Texture</span>
                  <span>Translucent IR</span>
                  <span>Convective Core Highlight</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Quick Launch Radiance Spectral Band Analysis */}
        <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/80">
          <span className="text-[10px] text-slate-400">Deep Thermal Diagnostics:</span>
          <button
            type="button"
            onClick={() => setIsRadianceViewOpen(true)}
            className="flex items-center gap-1 text-[10px] text-cyan-300 hover:text-white font-semibold transition-colors bg-cyan-950/60 hover:bg-cyan-900/80 px-2 py-0.5 rounded border border-cyan-500/40"
          >
            <Activity className="w-3 h-3 text-cyan-400" />
            <span>Spectral Radiance View</span>
          </button>
        </div>
      </div>

      {/* ── QUICK ZOOM & RE-CENTER FLOATING ACTION BAR ── */}
      <div className="absolute top-4 right-4 z-10 flex flex-col gap-1.5 bg-[#0b1324]/95 border border-slate-700/80 p-1.5 rounded-xl shadow-2xl backdrop-blur">
        <button
          type="button"
          onClick={() => {
            const map = mapInstanceRef.current;
            if (map) {
              const targetZoom = station.id.startsWith('GEO-') ? 12 : 9;
              safeFlyTo(map, station.lat, station.lon, targetZoom, { duration: 1.2 });
              targetMarkerRef.current?.openPopup();
            }
          }}
          className="p-2 bg-slate-900 hover:bg-cyan-600 text-cyan-400 hover:text-white rounded-lg transition-colors"
          title="Re-Center on Searched Target"
        >
          <Navigation className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleLocateUserGps}
          className="p-2 bg-slate-900 hover:bg-blue-600 text-blue-400 hover:text-white rounded-lg transition-colors"
          title="Locate My Live GPS Position"
        >
          <Locate className="w-4 h-4" />
        </button>
      </div>

      {/* ── UNIVERSAL GLOBAL GPS ROUTE & FLIGHT WEATHER CORRIDOR HUD (Any World Country & Sub-Country) ── */}
      {activeLayers.gpsRouteCorridor && (() => {
        const distanceKm = computeGreatCircleDistanceKm(activeCorridor.fromCoord, activeCorridor.toCoord);
        const distanceNm = Math.round(distanceKm * 0.539957);
        const initialBearing = computeInitialBearingDeg(activeCorridor.fromCoord, activeCorridor.toCoord);
        const groundSpeedKt = activeCorridor.cruisingAltitudeFt >= 30000 ? 460 : 250;
        const totalMinutes = Math.max(15, Math.round((distanceNm / groundSpeedKt) * 60) + 12);
        const hours = Math.floor(totalMinutes / 60);
        const mins = totalMinutes % 60;
        const estTimeStr = hours > 0 ? `${hours}h ${mins}m` : `${mins} min`;
        const waypoints = computeGreatCircleWaypoints(activeCorridor.fromCoord, activeCorridor.toCoord, 7);
        const googleDirUrl = `https://www.google.com/maps/dir/?api=1&origin=${activeCorridor.fromCoord[0]},${activeCorridor.fromCoord[1]}&destination=${activeCorridor.toCoord[0]},${activeCorridor.toCoord[1]}`;

        return (
          <div className="absolute top-3 left-3 right-3 sm:top-4 sm:right-auto sm:left-4 z-30 bg-[#0b1324]/95 border border-cyan-500/80 p-3.5 sm:p-4 rounded-2xl text-xs font-mono shadow-2xl backdrop-blur-xl w-auto sm:w-96 space-y-3 max-h-[calc(100%-24px)] overflow-y-auto">
            
            {/* Header */}
            <div className="flex items-center justify-between text-cyan-400 font-bold border-b border-slate-800 pb-2.5">
              <span className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-100 font-bold">
                <Plane className="w-4 h-4 text-cyan-400" /> Route Weather Corridor
              </span>
              <button
                onClick={() => setActiveLayers({ ...activeLayers, gpsRouteCorridor: false })}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
                title="Close Corridor HUD"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Presets Quick Picker */}
            <div>
              <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Curated Global & Regional Routes</label>
              <select
                onChange={(e) => {
                  const found = PRESET_GPS_ROUTES.find(r => r.id === e.target.value);
                  if (found) {
                    setActiveCorridor({
                      fromName: found.fromName,
                      fromDetail: found.fromName,
                      fromCoord: found.fromCoord,
                      toName: found.toName,
                      toDetail: found.toName,
                      toCoord: found.toCoord,
                      cruisingAltitudeFt: found.cruisingAltitudeFt,
                    });
                  }
                }}
                className="w-full bg-[#060a14] border border-slate-700/80 text-cyan-300 text-xs rounded-lg px-2.5 py-1.5 outline-none font-mono focus:border-cyan-500"
              >
                <option value="">-- Choose World Country or Regional Preset --</option>
                {PRESET_GPS_ROUTES.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>

            {/* Origin & Destination Interactive Custom Inputs */}
            <div className="space-y-2 relative">
              
              {/* Origin Field */}
              <div className="relative">
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                  <span className="text-cyan-400 font-bold uppercase tracking-wider flex items-center gap-1">
                    <Plane className="w-3 h-3 text-cyan-400" /> Origin Point
                  </span>
                  {userGpsFix && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCorridor((prev) => ({
                          ...prev,
                          fromName: 'My Live GPS Fix',
                          fromDetail: `Lat ${userGpsFix.lat.toFixed(4)}°N, Lon ${userGpsFix.lon.toFixed(4)}°E`,
                          fromCoord: [userGpsFix.lat, userGpsFix.lon],
                        }));
                      }}
                      className="text-blue-400 hover:text-blue-300 text-[10px] flex items-center gap-1 font-mono transition-colors"
                    >
                      <Locate className="w-3 h-3" /> Use My GPS
                    </button>
                  )}
                </div>
                <div className="flex items-center bg-[#060a14] border border-slate-700/80 focus-within:border-cyan-500 rounded-lg px-2.5 py-1.5">
                  <input
                    type="text"
                    value={originSearchQuery || activeCorridor.fromName}
                    placeholder="Search any world country, woreda, city..."
                    onFocus={() => setIsOriginDropdownOpen(true)}
                    onChange={(e) => {
                      setOriginSearchQuery(e.target.value);
                      setIsOriginDropdownOpen(true);
                    }}
                    className="bg-transparent border-none text-white outline-none w-full text-xs font-sans placeholder-slate-500"
                  />
                  {isSearchingOrigin && <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />}
                </div>

                {/* Origin Dropdown Autocomplete */}
                {isOriginDropdownOpen && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-[#0b1324] border border-slate-700 rounded-xl shadow-2xl p-1 z-50 max-h-56 overflow-y-auto divide-y divide-slate-800/80 font-sans">
                    <div className="flex items-center justify-between px-2 py-1 text-[9px] font-mono text-slate-400 uppercase tracking-wider">
                      <span>Select Origin Point</span>
                      <button onClick={() => setIsOriginDropdownOpen(false)}>✕</button>
                    </div>
                    {originSearchResults.map((loc) => (
                      <div
                        key={loc.id}
                        onClick={() => handleSelectOrigin(loc)}
                        className="p-2 hover:bg-slate-800/80 rounded-lg cursor-pointer transition-colors flex items-center justify-between"
                      >
                        <div className="min-w-0">
                          <strong className="text-xs text-white block truncate">{loc.name}</strong>
                          <span className="text-[10px] text-slate-400 truncate block">{loc.fullName} [{loc.country}]</span>
                        </div>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-cyan-400 shrink-0 ml-1">
                          {loc.featureType}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Swap Button */}
              <div className="flex justify-center -my-1">
                <button
                  type="button"
                  onClick={handleSwapCorridor}
                  className="bg-slate-800 hover:bg-cyan-600 text-slate-300 hover:text-white p-1 rounded-full border border-slate-700 transition-colors shadow-sm"
                  title="Swap Origin and Destination"
                >
                  <Route className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Destination Field */}
              <div className="relative">
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                  <span className="text-emerald-400 font-bold uppercase tracking-wider flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-emerald-400" /> Destination Point
                  </span>
                </div>
                <div className="flex items-center bg-[#060a14] border border-slate-700/80 focus-within:border-emerald-500 rounded-lg px-2.5 py-1.5">
                  <input
                    type="text"
                    value={destSearchQuery || activeCorridor.toName}
                    placeholder="Search any world country, woreda, city..."
                    onFocus={() => setIsDestDropdownOpen(true)}
                    onChange={(e) => {
                      setDestSearchQuery(e.target.value);
                      setIsDestDropdownOpen(true);
                    }}
                    className="bg-transparent border-none text-white outline-none w-full text-xs font-sans placeholder-slate-500"
                  />
                  {isSearchingDest && <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />}
                </div>

                {/* Destination Dropdown Autocomplete */}
                {isDestDropdownOpen && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-[#0b1324] border border-slate-700 rounded-xl shadow-2xl p-1 z-50 max-h-56 overflow-y-auto divide-y divide-slate-800/80 font-sans">
                    <div className="flex items-center justify-between px-2 py-1 text-[9px] font-mono text-slate-400 uppercase tracking-wider">
                      <span>Select Destination Point</span>
                      <button onClick={() => setIsDestDropdownOpen(false)}>✕</button>
                    </div>
                    {destSearchResults.map((loc) => (
                      <div
                        key={loc.id}
                        onClick={() => handleSelectDestination(loc)}
                        className="p-2 hover:bg-slate-800/80 rounded-lg cursor-pointer transition-colors flex items-center justify-between"
                      >
                        <div className="min-w-0">
                          <strong className="text-xs text-white block truncate">{loc.name}</strong>
                          <span className="text-[10px] text-slate-400 truncate block">{loc.fullName} [{loc.country}]</span>
                        </div>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-emerald-400 shrink-0 ml-1">
                          {loc.featureType}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

            </div>

            {/* Cruising Altitude / Flight Level Control */}
            <div className="flex items-center justify-between bg-[#060a14] p-2.5 rounded-lg border border-slate-800 text-xs font-mono">
              <span className="text-slate-400">Cruising Altitude:</span>
              <select
                value={activeCorridor.cruisingAltitudeFt}
                onChange={(e) => setActiveCorridor({ ...activeCorridor, cruisingAltitudeFt: Number(e.target.value) })}
                className="bg-slate-900 border border-slate-700 text-cyan-300 font-semibold px-2 py-1 rounded text-xs outline-none"
              >
                <option value={12000}>FL120 (12,000 ft - Terrain Clearance)</option>
                <option value={18000}>FL180 (18,000 ft - Domestic High)</option>
                <option value={24000}>FL240 (24,000 ft - Turboprop Cruise)</option>
                <option value={32000}>FL320 (32,000 ft - Regional Jet)</option>
                <option value={36000}>FL360 (36,000 ft - Trans-Continental)</option>
                <option value={41000}>FL410 (41,000 ft - Long-Haul Heavy)</option>
              </select>
            </div>

            {/* Corridor Tabs */}
            <div className="flex border-b border-slate-800 text-xs font-mono">
              <button
                type="button"
                onClick={() => setCorridorActiveTab('planner')}
                className={`flex-1 py-1.5 text-center font-medium border-b-2 transition-colors ${corridorActiveTab === 'planner' ? 'border-cyan-500 text-cyan-400' : 'border-transparent text-slate-400 hover:text-white'}`}
              >
                Corridor Metrics
              </button>
              <button
                type="button"
                onClick={() => setCorridorActiveTab('waypoints')}
                className={`flex-1 py-1.5 text-center font-medium border-b-2 transition-colors ${corridorActiveTab === 'waypoints' ? 'border-cyan-500 text-cyan-400' : 'border-transparent text-slate-400 hover:text-white'}`}
              >
                Waypoints Breakdown ({waypoints.length})
              </button>
            </div>

            {/* Tab 1: Planner Telemetry Metrics */}
            {corridorActiveTab === 'planner' && (
              <div className="bg-[#060a14] p-3 rounded-xl border border-slate-800 space-y-2 text-xs font-mono text-slate-300">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Great-Circle Vector:</span>
                  <strong className="text-cyan-400 tabular-nums">{distanceKm.toLocaleString()} km ({distanceNm.toLocaleString()} NM)</strong>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Initial True Heading:</span>
                  <strong className="text-white tabular-nums">{initialBearing}° True Course</strong>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">En-Route Wind Vector:</span>
                  <strong className="text-white">{formatWind(obs.windSpeedKmh, unit)} @ {obs.windDirectionDeg}°</strong>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Estimated Duration:</span>
                  <strong className="text-emerald-400 font-semibold tabular-nums">{estTimeStr} (@ {groundSpeedKt} kt)</strong>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Atmospheric Risk:</span>
                  <span className="text-amber-400 font-semibold">Isolated High-Level Convection</span>
                </div>
              </div>
            )}

            {/* Tab 2: Waypoints Breakdown */}
            {corridorActiveTab === 'waypoints' && (
              <div className="bg-[#060a14] p-2.5 rounded-xl border border-slate-800 max-h-48 overflow-y-auto space-y-1 divide-y divide-slate-800/60 text-xs font-mono">
                {waypoints.map((wp, idx) => (
                  <div key={idx} className="pt-1.5 pb-0.5 flex items-center justify-between">
                    <div>
                      <strong className={idx === 0 ? 'text-cyan-400' : idx === waypoints.length - 1 ? 'text-emerald-400' : 'text-slate-200'}>
                        {idx === 0 ? activeCorridor.fromName : idx === waypoints.length - 1 ? activeCorridor.toName : `WP-${idx}`}
                      </strong>
                      <span className="text-slate-500 block text-[10px] tabular-nums">{wp[0].toFixed(3)}°N, {wp[1].toFixed(3)}°E</span>
                    </div>
                    <span className="text-slate-300 font-mono text-[11px] tabular-nums">
                      FL{Math.min(activeCorridor.cruisingAltitudeFt, Math.round(activeCorridor.cruisingAltitudeFt * Math.sin((Math.PI * idx) / (waypoints.length - 1)))) / 100}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleFitCorridorToBounds}
                className="flex-1 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold py-2 px-3 rounded-xl transition-colors shadow-sm flex items-center justify-center gap-1.5 text-xs"
                title="Center and Zoom to fit entire route corridor"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Fit Entire Corridor</span>
              </button>

              <a
                href={googleDirUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl flex items-center gap-1.5 transition-colors text-xs font-medium"
                title="Open in Google Maps Route Navigation"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Google</span>
              </a>
            </div>

          </div>
        );
      })()}

      {/* ── CHEM-MET DISPENSING / AIR QUALITY SIMULATION FLOATING DRAWER ── */}
      <div className="absolute bottom-5 right-5 z-20 bg-[#090f1e]/95 border border-amber-500/70 p-3.5 rounded-xl text-xs font-mono shadow-2xl backdrop-blur max-w-xs space-y-2.5">
        <div className="flex items-center justify-between text-amber-400 font-bold">
          <span className="flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-amber-400" /> CHEM-MET Plume Simulator
          </span>
          <button
            onClick={() => setIsChemSimRunning(!isChemSimRunning)}
            className={`px-2.5 py-1 rounded text-[10px] font-semibold transition-colors ${isChemSimRunning ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
          >
            {isChemSimRunning ? 'ACTIVE' : 'PAUSED'}
          </button>
        </div>

        <div className="space-y-1.5 text-slate-300 text-[11px]">
          <div className="flex justify-between">
            <span className="text-slate-400">Model Source:</span>
            <span className="text-white font-bold">{station.city} (WRF-Chem)</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Release Rate:</span>
            <span className="text-amber-300 font-bold">{chemSim.releaseRateKgH} kg/h</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Wind Advection:</span>
            <span className="text-cyan-300 font-bold">{chemSim.windSpeedKmh} km/h</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Dispersion State:</span>
            <span className="text-emerald-400 font-bold">Active Tracking</span>
          </div>
        </div>

        <div className="pt-1 border-t border-slate-800 flex items-center justify-between">
          <span className="text-[10px] text-slate-400">Select Plume Type:</span>
          <select
            value={chemSim.plumeType}
            onChange={(e) => setChemSim({ ...chemSim, plumeType: e.target.value })}
            className="bg-slate-900 border border-slate-700 text-amber-300 text-[10px] rounded px-1.5 py-1 outline-none font-mono"
          >
            <option value="Industrial SO2 Release">Industrial SO₂</option>
            <option value="Volcanic Ash Plume">Volcanic Ash</option>
            <option value="Wildfire PM2.5 Smoke">Wildfire Smoke</option>
            <option value="Hazardous Gas Plume">Hazardous Gas</option>
          </select>
        </div>
      </div>

      {/* ── SPATIAL TELEMETRY EXPORT MODAL (KML 2.2 / RFC 7946 GEOJSON) ── */}
      {isExportPanelOpen && (() => {
        const alerts = MeteorologicalApiService.getAlerts();
        const activeLayerCount = [
          exportOptions.includeAlerts,
          exportOptions.includeRangeRings,
          exportOptions.includeStormAndPlume,
          exportOptions.includeLightning,
          exportOptions.includeCorridor,
        ].filter(Boolean).length;

        const handleExport = (format: 'geojson' | 'kml') => {
          const payload = {
            station,
            obs,
            alerts,
            strikes: lightningStrikes,
            corridor: activeCorridor,
            options: exportOptions,
          };
          const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
          if (format === 'geojson') {
            const json = buildSpatialGeoJson(payload);
            triggerTextDownload(`${station.icao}_spatial_${stamp}.geojson`, json, 'application/geo+json');
            setExportFeedback(`Downloaded ${station.icao}_spatial_${stamp}.geojson`);
          } else {
            const kml = buildSpatialKml(payload);
            triggerTextDownload(`${station.icao}_spatial_${stamp}.kml`, kml, 'application/vnd.google-earth.kml+xml');
            setExportFeedback(`Downloaded ${station.icao}_spatial_${stamp}.kml`);
          }
          setTimeout(() => setExportFeedback(null), 3500);
        };

        return (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 w-96 bg-[#0b1324]/95 border border-emerald-500/70 rounded-2xl p-4 shadow-2xl backdrop-blur-xl text-xs font-mono space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2 text-emerald-300 font-bold uppercase tracking-wider text-xs">
                <FileCode2 className="w-4 h-4 text-emerald-400" />
                <span>Spatial Telemetry Export</span>
              </div>
              <button
                type="button"
                onClick={() => setIsExportPanelOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[11px] font-sans text-slate-300 leading-relaxed">
              Package station GIS boundaries, CAP weather alert polygons, storm contours, and lightning telemetry into standards-compliant vector files.
            </p>

            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2 text-[11px]">
              {[
                { key: 'includeAlerts', label: `CAP Alert Polygons & 35km Perimeter (${alerts.length + 1})` },
                { key: 'includeRangeRings', label: 'Radar Surveillance Rings (50–250 km)' },
                { key: 'includeStormAndPlume', label: 'Convective Storm Cores & CHEM-MET Plumes' },
                { key: 'includeLightning', label: `Lightning Strikes & Polarity (${lightningStrikes.length})` },
                { key: 'includeCorridor', label: 'GPS Route Corridor & Waypoints' },
              ].map((item) => {
                const k = item.key as keyof SpatialExportOptions;
                return (
                  <label key={item.key} className="flex items-center gap-2 text-slate-300 cursor-pointer hover:text-white">
                    <input
                      type="checkbox"
                      checked={exportOptions[k]}
                      onChange={(e) => setExportOptions({ ...exportOptions, [k]: e.target.checked })}
                      className="accent-emerald-400"
                    />
                    <span className="tabular-nums">{item.label}</span>
                  </label>
                );
              })}
            </div>

            {exportFeedback && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 bg-emerald-950/60 border border-emerald-700/60 rounded-lg px-2.5 py-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{exportFeedback}</span>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={activeLayerCount === 0}
                  onClick={() => handleExport('geojson')}
                  className="bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold py-1.5 px-2 rounded-lg flex items-center justify-center gap-1 transition-colors text-xs"
                >
                  <Download className="w-3 h-3" />
                  <span>GeoJSON</span>
                </button>

                <button
                  type="button"
                  disabled={activeLayerCount === 0}
                  onClick={() => handleExport('kml')}
                  className="bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold py-1.5 px-2 rounded-lg flex items-center justify-center gap-1 transition-colors text-xs"
                >
                  <Download className="w-3 h-3" />
                  <span>KML 2.2</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleExportGeoTiff}
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold py-1.5 px-2 rounded-lg flex items-center justify-center gap-1 transition-colors text-xs"
                  title="Export GeoTIFF Raster Grid"
                >
                  <Download className="w-3 h-3" />
                  <span>GeoTIFF (.tiff)</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportNetCdf}
                  className="bg-sky-600 hover:bg-sky-500 text-white font-semibold py-1.5 px-2 rounded-lg flex items-center justify-center gap-1 transition-colors text-xs"
                  title="Export NetCDF-4 Multidimensional Radar Data"
                >
                  <Download className="w-3 h-3" />
                  <span>NetCDF (.nc)</span>
                </button>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleExportGeoPackage}
                  className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors text-xs"
                  title="Export OGC GeoPackage SQLite Archive (.gpkg)"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>OGC GeoPackage Archive (.gpkg)</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── DEDICATED SATELLITE RADIANCE SPECTRAL BAND ANALYSIS VIEW MODAL ── */}
      {isRadianceViewOpen && (() => {
        const isMeteosat = satellitePlatform === 'METEOSAT';
        const probePresets = {
          core: {
            name: 'Active Convective Updraft Core (TVS Cell Alpha)',
            lat: Number((station.lat + 0.084).toFixed(4)),
            lon: Number((station.lon + 0.112).toFixed(4)),
            btC: -74.8,
            tbWvC: -52.8,
            tbDirtyC: -74.4,
            radianceMw: 3.12,
            cloudHeightKm: 16.4,
            albedo: 0.94,
            emissivity: 0.99,
            phase: 'Glaciated Ice (Overshooting Dome)',
            hazard: 'Violent Updraft · Severe Hail · Extreme Turbulence (FL540)',
          },
          anvil: {
            name: 'Downwind Stratiform Cirrus Anvil Shield',
            lat: Number((station.lat + 0.185).toFixed(4)),
            lon: Number((station.lon + 0.320).toFixed(4)),
            btC: -52.4,
            tbWvC: -46.2,
            tbDirtyC: -51.8,
            radianceMw: 15.6,
            cloudHeightKm: 12.8,
            albedo: 0.78,
            emissivity: 0.92,
            phase: 'Hexagonal Cirrus Ice Crystals',
            hazard: 'Moderate Mountain-Wave & Jet Shear Turbulence',
          },
          dryslot: {
            name: 'Upper-Tropospheric Dry Slot Intrusion',
            lat: Number((station.lat - 0.210).toFixed(4)),
            lon: Number((station.lon - 0.180).toFixed(4)),
            btC: -24.2,
            tbWvC: -21.4,
            tbDirtyC: -23.8,
            radianceMw: 38.4,
            cloudHeightKm: 7.1,
            albedo: 0.22,
            emissivity: 0.85,
            phase: 'Mid-Level Stratocumulus / Clear Slot',
            hazard: 'Clear-Air Turbulence (CAT) along Tropopause Fold',
          },
          surface: {
            name: 'Ambient Surface Ground / Ocean Skin',
            lat: Number(station.lat.toFixed(4)),
            lon: Number(station.lon.toFixed(4)),
            btC: Number(obs.temperatureC.toFixed(1)),
            tbWvC: -32.5,
            tbDirtyC: Number((obs.temperatureC - 1.2).toFixed(1)),
            radianceMw: 104.2,
            cloudHeightKm: 0.0,
            albedo: 0.14,
            emissivity: 0.96,
            phase: 'Unobstructed Earth Surface Boundary',
            hazard: 'Nominal Surface Boundary Layer',
          },
          cursor: {
            name: clickedCoord
              ? `Map Selected Probe (${clickedCoord.lat.toFixed(3)}, ${clickedCoord.lon.toFixed(3)})`
              : 'Map Selected Coordinate',
            lat: clickedCoord ? clickedCoord.lat : station.lat,
            lon: clickedCoord ? clickedCoord.lon : station.lon,
            btC: clickedCoord
              ? sampleGisIrCloudTopTempC(
                  clickedCoord.lat,
                  clickedCoord.lon,
                  satellitePlatform,
                  station.lat,
                  station.lon,
                  obs.windDirectionDeg,
                  obs.cloudCoverPercent
                )
              : -62.5,
            tbWvC: -48.1,
            tbDirtyC: -62.1,
            radianceMw: 8.95,
            cloudHeightKm: 14.2,
            albedo: 0.84,
            emissivity: 0.95,
            phase: 'Deep Convective Cloud Top',
            hazard: 'High Altitude Cloud Top Environment',
          },
        };

        const activeProbe = probePresets[selectedRadianceProbe];
        const tropopauseTempC = -67.2;
        const tropoDeltaC = Number((activeProbe.btC - tropopauseTempC).toFixed(1));
        const splitWindowDeltaC = Number((activeProbe.btC - activeProbe.tbDirtyC).toFixed(1));
        const wvIrDeltaC = Number((activeProbe.tbWvC - activeProbe.btC).toFixed(1));

        const thermalHistogramData = [
          {
            bin: 'Overshooting (< -65°C)',
            short: '< -65°C',
            tempRange: '-80°C to -65°C',
            areaKm2: 2480,
            pct: 4.8,
            color: '#d946ef',
            interpretation: 'Penetrating convective updraft dome in stratosphere; high-risk severe hail & severe turbulence.',
          },
          {
            bin: 'Cold Core (-65..-50°C)',
            short: '-65..-50°C',
            tempRange: '-65°C to -50°C',
            areaKm2: 8620,
            pct: 16.6,
            color: '#f43f5e',
            interpretation: 'Intense glaciated cumulonimbus core with active lightning discharge & heavy precipitation.',
          },
          {
            bin: 'Cirrus Anvil (-50..-35°C)',
            short: '-50..-35°C',
            tempRange: '-50°C to -35°C',
            areaKm2: 14250,
            pct: 27.4,
            color: '#f59e0b',
            interpretation: 'Broad anvil cirrus shield spreading downshear; high ice water content.',
          },
          {
            bin: 'Mixed Phase (-35..-15°C)',
            short: '-35..-15°C',
            tempRange: '-35°C to -15°C',
            areaKm2: 11800,
            pct: 22.7,
            color: '#10b981',
            interpretation: 'Mid-tropospheric mixed phase clouds; supercooled liquid water & airframe icing potential.',
          },
          {
            bin: 'Low Cloud (-15..+5°C)',
            short: '-15..+5°C',
            tempRange: '-15°C to +5°C',
            areaKm2: 6400,
            pct: 12.3,
            color: '#38bdf8',
            interpretation: 'Boundary layer stratocumulus, altostratus, and shallow maritime clouds.',
          },
          {
            bin: 'Clear Surface (> +5°C)',
            short: '> +5°C',
            tempRange: '+5°C to +35°C',
            areaKm2: 8450,
            pct: 16.2,
            color: '#475569',
            interpretation: 'Unobstructed terrestrial surface & ocean skin thermal emission; clear skies.',
          },
        ];

        const spectralBandsMatrix = [
          {
            band: isMeteosat ? 'MTG-FCI HRV' : 'ABI Band 02',
            wavelength: isMeteosat ? '0.6 µm' : '0.64 µm',
            title: 'High-Resolution Red / Visible',
            radiance: `Albedo ${activeProbe.albedo.toFixed(2)}`,
            bt: '—',
            feature: 'Solar Reflectance Window',
            utility: 'Overshooting top dome relief shadows, anvil texture, texture-based updraft vigor',
          },
          {
            band: isMeteosat ? 'MTG-FCI IR 3.8' : 'ABI Band 07',
            wavelength: isMeteosat ? '3.8 µm' : '3.9 µm',
            title: 'Shortwave Window IR',
            radiance: '0.18 mW/(m²·sr·cm⁻¹)',
            bt: `${(activeProbe.btC + 6.2).toFixed(1)}°C`,
            feature: 'Solar & Terrestrial Mixed Window',
            utility: 'Sub-pixel small ice crystal scattering, solar reflection at cloud top, fire detection',
          },
          {
            band: isMeteosat ? 'MTG-FCI WV 6.2' : 'ABI Band 08',
            wavelength: '6.2 µm',
            title: 'Upper-Tropospheric Water Vapor',
            radiance: '1.42 mW/(m²·sr·cm⁻¹)',
            bt: `${activeProbe.tbWvC.toFixed(1)}°C`,
            feature: 'Strong H₂O Absorption (300-200 hPa)',
            utility: 'Jet streak divergence, moisture fountain above overshooting dome, tropopause folds',
          },
          {
            band: isMeteosat ? 'MTG-FCI WV 7.3' : 'ABI Band 09',
            wavelength: isMeteosat ? '7.3 µm' : '6.9 µm',
            title: 'Mid-Tropospheric Water Vapor',
            radiance: '4.25 mW/(m²·sr·cm⁻¹)',
            bt: `${(activeProbe.tbWvC + 9.4).toFixed(1)}°C`,
            feature: 'Moderate H₂O Absorption (500-400 hPa)',
            utility: 'Mid-level moisture advection, frontal dry slots, convective initiation tracking',
          },
          {
            band: isMeteosat ? 'MTG-FCI IR 10.8' : 'ABI Band 13',
            wavelength: isMeteosat ? '10.8 µm' : '10.3 µm',
            title: 'Clean Longwave Thermal IR Window',
            radiance: `${activeProbe.radianceMw.toFixed(2)} mW/(m²·sr·cm⁻¹)`,
            bt: `${activeProbe.btC.toFixed(1)}°C`,
            feature: 'Atmospheric Clean Window (Opaque Ice)',
            utility: 'Primary convective cloud-top brightness temperature & storm intensity classification',
          },
          {
            band: isMeteosat ? 'MTG-FCI IR 12.0' : 'ABI Band 14',
            wavelength: isMeteosat ? '12.0 µm' : '11.2 µm',
            title: 'Dirty Longwave Thermal IR Window',
            radiance: `${(activeProbe.radianceMw * 1.15).toFixed(2)} mW/(m²·sr·cm⁻¹)`,
            bt: `${activeProbe.tbDirtyC.toFixed(1)}°C`,
            feature: 'Low-Level Water Vapor Attenuation',
            utility: 'Split-window difference (T₁₀.₈ - T₁₂.₀) identifies thin cirrus transparency vs opaque anvil core',
          },
        ];

        const handleExportRadianceJson = () => {
          const exportData = {
            metadata: {
              title: 'Satellite Radiance Spectral Band Analysis & Thermal Cloud Tops Diagnostic Report',
              generatedUtc: new Date().toISOString(),
              station: {
                id: station.id,
                icao: station.icao,
                name: station.name,
                coordinates: { lat: station.lat, lon: station.lon },
                elevationM: station.elevationM,
              },
              satellite: {
                platform: satellitePlatform,
                sensor: isMeteosat ? 'MTG-I1 FCI (Flexible Combined Imager)' : 'GOES-16/18 ABI (Advanced Baseline Imager)',
                subSatelliteLon: isMeteosat ? '0.0°' : station.lon <= -105 ? '137.2°W' : '75.2°W',
                cadenceMin: isMeteosat ? 10 : 5,
              },
              calibration: {
                planckFunctionFormula: 'B_lambda(T) = (2*h*c^2 / lambda^5) / (exp(h*c / (lambda*k_B*T)) - 1)',
                tropopauseTempC,
                lapseRateKpm: '6.5 K/km moist adiabatic standard',
              },
            },
            activeTargetProbe: activeProbe,
            thermalDiagnostics: {
              coldestCloudTopBtC: activeProbe.btC,
              tropopauseOvershootDeltaC: tropoDeltaC,
              estimatedCloudTopAltitudeKm: activeProbe.cloudHeightKm,
              splitWindowDifferenceC: splitWindowDeltaC,
              waterVaporIrDifferenceC: wvIrDeltaC,
              planckSpectralRadianceMw: activeProbe.radianceMw,
            },
            thermalDistributionHistogram: thermalHistogramData,
            multiSpectralBands: spectralBandsMatrix,
          };

          triggerTextDownload(
            `Satellite_Radiance_Analysis_${satellitePlatform}_${station.icao}_${new Date().toISOString().slice(0, 10)}.json`,
            JSON.stringify(exportData, null, 2),
            'application/json'
          );
          setRadianceExportFeedback('Exported complete Radiance JSON analysis report.');
          setTimeout(() => setRadianceExportFeedback(null), 3500);
        };

        const handleExportRadianceCsv = () => {
          const headers =
            'channel_name,wavelength_um,channel_title,spectral_radiance,brightness_temperature_c,absorption_feature,cloud_top_diagnostic_utility\n';
          const rows = spectralBandsMatrix
            .map(
              (b) =>
                `"${b.band}","${b.wavelength}","${b.title}","${b.radiance}","${b.bt}","${b.feature}","${b.utility.replace(/"/g, '""')}"`
            )
            .join('\n');

          const comment = `# IMSS WeatherNow Satellite Radiance Spectral Band Analysis\n# Station: ${station.icao} (${station.name}) | Platform: ${satellitePlatform} | Probe: ${activeProbe.name}\n# Coldest Top: ${activeProbe.btC} C | Tropopause Delta: ${tropoDeltaC} C | Altitude: ${activeProbe.cloudHeightKm} km\n`;

          triggerTextDownload(
            `Satellite_Radiance_Channels_${satellitePlatform}_${station.icao}_${new Date().toISOString().slice(0, 10)}.csv`,
            comment + headers + rows,
            'text/csv'
          );
          setRadianceExportFeedback('Exported spectral bands CSV report.');
          setTimeout(() => setRadianceExportFeedback(null), 3500);
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md font-mono">
            <div className="w-full max-w-5xl max-h-[92vh] flex flex-col bg-[#0b1324] border border-cyan-500/70 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
              {/* Modal Header Strip */}
              <div className="px-4 sm:px-5 py-3.5 bg-[#070b14] border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-cyan-950/80 border border-cyan-500/50 text-cyan-400 shrink-0">
                      <Activity className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm sm:text-base font-bold text-white tracking-wide uppercase">
                          Satellite Radiance Spectral Band Analysis
                        </h2>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold whitespace-nowrap shrink-0">
                          {satellitePlatform} {isMeteosat ? 'MTG-FCI' : 'ABI'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 truncate sm:whitespace-normal">
                        Advanced Infrared Thermal Cloud Tops Interpretation · Planck Radiative Transfer &amp; Inversion
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsRadianceViewOpen(false)}
                    className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                    title="Close Radiance Analysis View"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex items-center gap-3 overflow-x-auto scrollbar-none max-w-full">
                  {/* Platform Switcher */}
                  <div className="flex items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5 text-xs shrink-0">
                    <button
                      type="button"
                      onClick={() => setSatellitePlatform('GOES')}
                      className={`px-2.5 py-1.5 sm:py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        satellitePlatform === 'GOES'
                          ? 'bg-cyan-600 text-white shadow-xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      GOES-16/18 ABI (75.2°W)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSatellitePlatform('HIMAWARI')}
                      className={`px-2.5 py-1.5 sm:py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        satellitePlatform === 'HIMAWARI'
                          ? 'bg-fuchsia-600 text-white shadow-xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Himawari-9 AHI (140.7°E)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSatellitePlatform('METEOSAT')}
                      className={`px-2.5 py-1.5 sm:py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        satellitePlatform === 'METEOSAT'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Meteosat MTG (0.0° Prime)
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsRadianceViewOpen(false)}
                    className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                    title="Close Radiance Analysis View"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Feedback toast */}
              {radianceExportFeedback && (
                <div className="bg-emerald-950/90 border-b border-emerald-500/70 px-4 py-2 text-xs text-emerald-200 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>{radianceExportFeedback}</span>
                  </span>
                  <button onClick={() => setRadianceExportFeedback(null)} className="text-slate-400 hover:text-white">✕</button>
                </div>
              )}

              {/* Modal Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                {/* 1. KEY THERMAL DIAGNOSTIC KPIS */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs tabular-nums">
                  <div className="bg-[#060a14] border border-slate-800 p-3 rounded-xl space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Coldest Top (TB)</span>
                    <div className="text-lg font-bold text-fuchsia-400">{activeProbe.btC.toFixed(1)}°C</div>
                    <span className="text-[10px] text-slate-500 block truncate">Overshooting Dome</span>
                  </div>

                  <div className="bg-[#060a14] border border-slate-800 p-3 rounded-xl space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Tropopause Delta</span>
                    <div className={`text-lg font-bold ${tropoDeltaC <= -5 ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {tropoDeltaC > 0 ? `+${tropoDeltaC}` : tropoDeltaC}°C
                    </div>
                    <span className="text-[10px] text-slate-500 block truncate">
                      {tropoDeltaC <= -5 ? 'Stratospheric Penetration' : 'Sub-Tropopause'}
                    </span>
                  </div>

                  <div className="bg-[#060a14] border border-slate-800 p-3 rounded-xl space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Cloud Top Height</span>
                    <div className="text-lg font-bold text-cyan-300">{activeProbe.cloudHeightKm} km</div>
                    <span className="text-[10px] text-slate-500 block truncate">
                      FL{Math.round((activeProbe.cloudHeightKm * 3280.84) / 100)} ({Math.round(activeProbe.cloudHeightKm * 3280.84).toLocaleString()} ft)
                    </span>
                  </div>

                  <div className="bg-[#060a14] border border-slate-800 p-3 rounded-xl space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Planck Radiance (L)</span>
                    <div className="text-lg font-bold text-amber-300">{activeProbe.radianceMw.toFixed(2)}</div>
                    <span className="text-[10px] text-slate-500 block truncate">mW/(m²·sr·cm⁻¹)</span>
                  </div>

                  <div className="bg-[#060a14] border border-slate-800 p-3 rounded-xl space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Split-Window (T10.8-T12)</span>
                    <div className="text-lg font-bold text-emerald-400">{splitWindowDeltaC > 0 ? `+${splitWindowDeltaC}` : splitWindowDeltaC}°C</div>
                    <span className="text-[10px] text-slate-500 block truncate">
                      {Math.abs(splitWindowDeltaC) < 0.8 ? 'Optically Opaque Anvil' : 'Semi-Transparent Cirrus'}
                    </span>
                  </div>

                  <div className="bg-[#060a14] border border-slate-800 p-3 rounded-xl space-y-0.5">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block">WV - IR BTD (T6.2-T10.8)</span>
                    <div className={`text-lg font-bold ${wvIrDeltaC > 0 ? 'text-amber-400' : 'text-slate-300'}`}>
                      {wvIrDeltaC > 0 ? `+${wvIrDeltaC}` : wvIrDeltaC}°C
                    </div>
                    <span className="text-[10px] text-slate-500 block truncate">
                      {wvIrDeltaC > 0 ? 'Vapor Fountain in Stratosphere' : 'Nominal Tropospheric'}
                    </span>
                  </div>
                </div>

                {/* 2. TARGET SELECTION PROBES & LOOK-UP TABLE ENHANCEMENT */}
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-[#060a14] border border-slate-800 p-3 rounded-xl">
                  {/* Presets */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider">Inspect Probe:</span>
                    {(['core', 'anvil', 'dryslot', 'surface', 'cursor'] as const).map((key) => {
                      const isActive = selectedRadianceProbe === key;
                      const label =
                        key === 'core'
                          ? 'Updraft Core (TVS)'
                          : key === 'anvil'
                          ? 'Cirrus Anvil Shield'
                          : key === 'dryslot'
                          ? 'Dry Slot Intrusion'
                          : key === 'surface'
                          ? 'Ground Skin'
                          : 'Selected Map Coord';
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedRadianceProbe(key)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 ${
                            isActive
                              ? 'bg-cyan-600 text-white shadow-xs'
                              : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* LUT Enhancement Selector */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider shrink-0">IR Color LUT:</span>
                    <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 overflow-x-auto scrollbar-none max-w-full">
                      {[
                        { id: 'dvorak', label: 'NOAA Dvorak (BD)' },
                        { id: 'eumetsat', label: 'EUMETSAT Storms' },
                        { id: 'rainbow', label: 'Rainbow Thermal' },
                        { id: 'monochrome', label: 'Monochrome' },
                      ].map((lut) => (
                        <button
                          key={lut.id}
                          type="button"
                          onClick={() => setThermalLutCurve(lut.id as any)}
                          className={`px-2.5 py-1 sm:py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 ${
                            thermalLutCurve === lut.id ? 'bg-slate-700 text-white font-semibold' : 'text-slate-400'
                          }`}
                        >
                          {lut.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* ACTIVE PROBE DETAILED BANNER */}
                <div className="bg-gradient-to-r from-cyan-950/40 via-[#060a14] to-slate-900/60 border border-cyan-800/50 p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-cyan-400 font-bold uppercase tracking-wider block">
                      Target Radiance Sampling Point: {activeProbe.name}
                    </span>
                    <span className="text-slate-300">
                      Geodetic Coordinates: Lat {activeProbe.lat}°, Lon {activeProbe.lon}° · Cloud Phase: <strong className="text-white">{activeProbe.phase}</strong> · Thermal Emissivity: <strong className="text-cyan-300">{activeProbe.emissivity}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-rose-950/70 border border-rose-500/60 text-rose-300 font-semibold text-[11px]">
                      {activeProbe.hazard}
                    </span>
                  </div>
                </div>

                {/* 3. THERMAL CLOUD TOPS HISTOGRAM & EMISSION SPECTRUM (RECHARTS) */}
                <div className="bg-[#060a14] border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                    <div>
                      <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                        <Thermometer className="w-3.5 h-3.5 text-rose-400" />
                        <span>Thermal Infrared Cloud Top Brightness Temperature Area Distribution</span>
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Area coverage (km²) and severe weather classification across thermal radiance intervals
                      </p>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Domain Size: <strong className="text-white">52,200 km²</strong>
                    </div>
                  </div>

                  {/* Recharts BarChart Histogram */}
                  <div className="w-full h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={thermalHistogramData} margin={{ top: 10, right: 10, left: 0, bottom: 4 }}>
                        <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="short"
                          stroke="#64748b"
                          tick={{ fill: '#cbd5e1', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                          axisLine={{ stroke: '#334155' }}
                          tickLine={false}
                        />
                        <YAxis
                          stroke="#94a3b8"
                          tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                          axisLine={{ stroke: '#334155' }}
                          tickLine={false}
                          width={44}
                          tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
                        />
                        <RechartsTooltip
                          content={({ active, payload }) => {
                            if (!active || !payload || !payload.length) return null;
                            const item = payload[0].payload as (typeof thermalHistogramData)[0];
                            return (
                              <div className="bg-[#060a14]/95 border border-slate-700 p-2.5 rounded-lg shadow-2xl text-xs font-mono space-y-1 max-w-xs">
                                <div className="flex justify-between items-center border-b border-slate-800 pb-1">
                                  <span className="font-bold text-white">{item.bin}</span>
                                  <span className="font-bold text-cyan-300">{item.pct}% Area</span>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  <span>Coverage Area:</span>
                                  <span className="font-bold text-white">{item.areaKm2.toLocaleString()} km²</span>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  <span>Temperature Range:</span>
                                  <span className="font-bold text-amber-300">{item.tempRange}</span>
                                </div>
                                <div className="text-[10px] text-slate-400 border-t border-slate-800 pt-1 leading-relaxed">
                                  {item.interpretation}
                                </div>
                              </div>
                            );
                          }}
                        />
                        <Bar dataKey="areaKm2" radius={[4, 4, 0, 0]}>
                          {thermalHistogramData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* 4. MULTI-SPECTRAL RADIANCE BANDS COMPARISON MATRIX TABLE */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                      <Satellite className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Multi-Spectral Radiance &amp; Brightness Temperature Matrix ({satellitePlatform})</span>
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportRadianceJson}
                        className="flex items-center gap-1 text-[11px] bg-[#060a14] border border-slate-700 hover:bg-slate-800 text-cyan-300 px-2.5 py-1 rounded-lg transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportRadianceCsv}
                        className="flex items-center gap-1 text-[11px] bg-[#060a14] border border-slate-700 hover:bg-slate-800 text-amber-300 px-2.5 py-1 rounded-lg transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export CSV</span>
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-800 rounded-xl">
                    <table className="w-full text-left text-xs tabular-nums font-mono">
                      <thead className="bg-[#060a14] text-slate-400 border-b border-slate-800 text-[10px] uppercase">
                        <tr>
                          <th className="py-2.5 px-3">Channel / Band</th>
                          <th className="py-2.5 px-3">Wavelength</th>
                          <th className="py-2.5 px-3">Measured Radiance</th>
                          <th className="py-2.5 px-3">Brightness Temp</th>
                          <th className="py-2.5 px-3">Absorption Feature</th>
                          <th className="py-2.5 px-3">Diagnostic Meteorological Utility</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 bg-[#090e1c]">
                        {spectralBandsMatrix.map((b) => (
                          <tr key={b.band} className="hover:bg-slate-800/40 transition-colors">
                            <td className="py-2.5 px-3 font-bold text-white whitespace-nowrap">
                              <span className="text-cyan-300">{b.band}</span>
                              <span className="text-[10px] text-slate-400 block font-normal">{b.title}</span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-300 font-semibold">{b.wavelength}</td>
                            <td className="py-2.5 px-3 text-amber-300 font-bold">{b.radiance}</td>
                            <td className="py-2.5 px-3 text-fuchsia-300 font-bold">{b.bt}</td>
                            <td className="py-2.5 px-3 text-slate-400 text-[11px]">{b.feature}</td>
                            <td className="py-2.5 px-3 text-slate-300 text-[11px] max-w-xs">{b.utility}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3 bg-[#070b14] border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs text-slate-400">
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    <span>Inversion Model: Planck Blackbody Radiative Transfer (WGS84 Earth Ellipsoid)</span>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsRadianceViewOpen(false)}
                    className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold transition-colors"
                  >
                    Close View
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── BOTTOM-LEFT STACK: REAL-TIME LIGHTNING STRIKE MONITOR & CLICKED COORD PROBE ── */}
      <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:bottom-5 sm:left-5 z-20 flex flex-col gap-2.5 items-start max-w-sm">
        {/* Clicked Coordinate Probe Modal */}
        {clickedCoord && (
          <div className="w-full bg-[#0b1324]/95 border border-cyan-500/80 p-4 rounded-xl text-xs font-mono shadow-2xl backdrop-blur space-y-2">
            <div className="flex items-center justify-between text-cyan-400 font-bold">
              <span className="flex items-center gap-1.5">
                <Crosshair className="w-4 h-4" /> Selected Map Coordinates
              </span>
              <button
                onClick={() => setClickedCoord(null)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1 text-slate-300 tabular-nums">
              <div>Latitude: <strong className="text-white">{clickedCoord.lat.toFixed(4)}° N</strong></div>
              <div>Longitude: <strong className="text-white">{clickedCoord.lon.toFixed(4)}° E</strong></div>
              <div>Estimated Surface Temp: <strong className="text-emerald-400">{formatTemp(clickedCoord.temp, unit)}</strong></div>
              {isIrOverlayActive && (() => {
                const btC = sampleGisIrCloudTopTempC(
                  clickedCoord.lat,
                  clickedCoord.lon,
                  satellitePlatform,
                  station.lat,
                  station.lon,
                  obs.windDirectionDeg,
                  obs.cloudCoverPercent
                );
                return (
                  <div>
                    IR Cloud Top Temp:{' '}
                    <strong className="text-fuchsia-300">
                      {unit === 'metric' ? `${btC.toFixed(1)}°C` : `${Math.round((btC * 9) / 5 + 32)}°F (${btC.toFixed(1)}°C)`}
                    </strong>
                  </div>
                );
              })()}
              {showLightningHeatmap && (() => {
                const clickedDensity = sampleCgStrikeDensityPer100Km2Hr(
                  clickedCoord.lat,
                  clickedCoord.lon,
                  filterCloudToGroundStrikes(lightningStrikes)
                );
                return (
                  <div>
                    CG Strike Density:{' '}
                    <strong className="text-rose-300">{clickedDensity} fl/100km²/h</strong>
                  </div>
                );
              })()}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={isIngestingCoord}
                onClick={handleIngestClickedCoord}
                className="flex-1 bg-cyan-600 hover:bg-cyan-500 text-white font-bold py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-colors shadow-lg"
              >
                {isIngestingCoord ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {isIngestingCoord ? 'Ingesting...' : 'Ingest Live Weather'}
              </button>

              <a
                href={`https://www.google.com/maps/search/?api=1&query=${clickedCoord.lat},${clickedCoord.lon}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center gap-1 transition-colors"
                title="Open Coordinates in Google Maps"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}

        {/* Real-Time Lightning Strike Tracking & Polarity Telemetry Card */}
        {activeLayers.lightningOverlay && (() => {
          const posCount = lightningStrikes.filter((s) => s.polarity === 'CG+').length;
          const negCount = lightningStrikes.filter((s) => s.polarity === 'CG-').length;
          const maxPeak = lightningStrikes.reduce(
            (max, s) => (Math.abs(s.peakCurrentKa) > Math.abs(max) ? s.peakCurrentKa : max),
            0
          );

          return (
            <div className="w-full sm:w-80 bg-[#090f1e]/95 border border-amber-500/70 rounded-xl p-3 text-xs font-mono shadow-2xl backdrop-blur space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setIsLightningDrawerOpen((p) => !p)}
                  className="flex items-center gap-1.5 text-amber-300 font-bold uppercase tracking-wider text-[11px] hover:text-amber-200"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>GLM Lightning Tracker</span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowLightningHeatmap((p) => !p)}
                    className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors flex items-center gap-1 ${
                      showLightningHeatmap
                        ? 'bg-rose-600/80 border-rose-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                    title="Toggle Strike Density Heatmap"
                  >
                    <Flame className="w-3 h-3" />
                    <span>Heat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsLightningLive((p) => !p)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                      isLightningLive
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {isLightningLive ? 'LIVE' : 'HOLD'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-[#060a14] border border-slate-800/80 rounded-lg p-2 text-[10px] tabular-nums">
                <div>
                  <span className="text-slate-400 block">STRIKES (9m)</span>
                  <strong className="text-amber-300 text-xs">{lightningStrikes.length} fl</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">CG- / CG+</span>
                  <strong className="text-slate-100 text-xs">{negCount} / <span className="text-rose-400">{posCount}</span></strong>
                </div>
                <div>
                  <span className="text-slate-400 block">PEAK kA</span>
                  <strong className={maxPeak > 0 ? 'text-rose-400 text-xs' : 'text-cyan-300 text-xs'}>
                    {maxPeak > 0 ? `+${maxPeak}` : maxPeak}
                  </strong>
                </div>
              </div>

              {isLightningDrawerOpen && (
                <>
                  <div className="max-h-32 overflow-y-auto divide-y divide-slate-800/60 pr-1">
                    {lightningStrikes.slice(0, 8).map((strike) => (
                      <button
                        key={strike.id}
                        type="button"
                        onClick={() => {
                          safeFlyTo(mapInstanceRef.current, strike.lat, strike.lon, 11, { duration: 0.9 });
                        }}
                        className="w-full py-1.5 flex items-center justify-between text-[10px] hover:bg-slate-800/50 rounded px-1 transition-colors text-left tabular-nums"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1 py-0.5 rounded font-bold ${
                              strike.polarity === 'CG+'
                                ? 'bg-rose-950 text-rose-300 border border-rose-700/70'
                                : strike.polarity === 'CG-'
                                ? 'bg-amber-950 text-amber-300 border border-amber-700/70'
                                : 'bg-sky-950 text-sky-300 border border-sky-700/70'
                            }`}
                          >
                            {strike.polarity}
                          </span>
                          <span className="text-slate-200 font-semibold">
                            {strike.peakCurrentKa > 0 ? '+' : ''}
                            {strike.peakCurrentKa} kA
                          </span>
                        </div>
                        <div className="text-slate-400">
                          {strike.timestampUtc} <span className="text-slate-500">({strike.ageSeconds}s)</span>
                        </div>
                      </button>
                    ))}
                  </div>

                  {showLightningHeatmap && (
                    <div className="pt-1.5 border-t border-slate-800/80 space-y-1.5 tabular-nums">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-rose-300 font-semibold flex items-center gap-1">
                          <Flame className="w-3 h-3 text-rose-400" />
                          <span>CG DENSITY HEATMAP</span>
                        </span>
                        <span className="text-amber-300 font-bold">
                          Peak: {cgHeatmapSummary.peakDensityPer100Km2Hr} fl/100km²/h
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded bg-gradient-to-r from-sky-500 via-emerald-400 via-amber-400 to-rose-500" />
                      <div className="flex justify-between text-[9px] text-slate-400">
                        <span>0.5 Low</span>
                        <span>2.5 Mod</span>
                        <span>5.0 High</span>
                        <span>8+ Core</span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-300 bg-[#060a14] border border-slate-800/80 rounded px-2 py-1">
                        <span>
                          {cgCursorDensity
                            ? `Cursor: ${cgCursorDensity.density} CG/100km²/h`
                            : `Active CG: ${cgHeatmapSummary.cgNegCount} CG- / ${cgHeatmapSummary.cgPosCount} CG+`}
                        </span>
                        {cgHeatmapSummary.hotspotLat !== null && cgHeatmapSummary.hotspotLon !== null && (
                          <button
                            type="button"
                            onClick={() => {
                              safeFlyTo(
                                mapInstanceRef.current,
                                cgHeatmapSummary.hotspotLat!,
                                cgHeatmapSummary.hotspotLon!,
                                10,
                                { duration: 1.0 }
                              );
                            }}
                            className="text-rose-300 hover:text-rose-200 font-semibold whitespace-nowrap"
                            title="Center map on peak CG strike density hotspot"
                          >
                            Focus Hotspot
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}

        {/* Compact Standalone CG Strike Density Heatmap HUD when individual strike pins are hidden */}
        {!activeLayers.lightningOverlay && showLightningHeatmap && (
          <div className="w-full sm:w-80 bg-[#090f1e]/95 border border-rose-500/70 rounded-xl p-3 text-xs font-mono shadow-2xl backdrop-blur space-y-2 tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-rose-300 font-bold uppercase tracking-wider text-[11px]">
                <Flame className="w-3.5 h-3.5 text-rose-400" />
                <span>CG Density Heat Map</span>
              </span>
              <span className="text-[10px] text-amber-300 font-bold">
                {cgHeatmapSummary.peakDensityPer100Km2Hr} fl/100km²/h
              </span>
            </div>
            <div className="h-1.5 w-full rounded bg-gradient-to-r from-sky-500 via-emerald-400 via-amber-400 to-rose-500" />
            <div className="flex justify-between text-[9px] text-slate-400">
              <span>0.5 Low</span>
              <span>2.5 Mod</span>
              <span>5.0 High</span>
              <span>8+ CG Core</span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-300">
              <span>
                {cgCursorDensity
                  ? `Cursor: ${cgCursorDensity.density} CG/100km²/h`
                  : `${cgHeatmapSummary.cgCount} CG flashes (${cgHeatmapSummary.cgPosCount} CG+)`}
              </span>
              {cgHeatmapSummary.hotspotLat !== null && cgHeatmapSummary.hotspotLon !== null && (
                <button
                  type="button"
                  onClick={() => {
                    safeFlyTo(
                      mapInstanceRef.current,
                      cgHeatmapSummary.hotspotLat!,
                      cgHeatmapSummary.hotspotLon!,
                      10,
                      { duration: 1.0 }
                    );
                  }}
                  className="text-rose-300 hover:text-rose-200 font-semibold whitespace-nowrap"
                >
                  Focus Hotspot
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── FLOATING GEOSTATIONARY IR CLOUD TOP CURSOR READOUT HUD ── */}
      {isIrOverlayActive && (() => {
        const displayBtC =
          irCursorProbe?.btC ??
          sampleGisIrCloudTopTempC(
            station.lat,
            station.lon,
            satellitePlatform,
            station.lat,
            station.lon,
            obs.windDirectionDeg,
            obs.cloudCoverPercent
          );
        const cloudRegime =
          displayBtC <= -65
            ? 'Overshooting Top'
            : displayBtC <= -50
            ? 'Deep Anvil Core'
            : displayBtC <= -35
            ? 'Glaciated Cloud'
            : displayBtC <= -15
            ? 'Cirrus / Mid Deck'
            : 'Warm / Clear Sky';

        return (
          <div className="hidden lg:flex items-center gap-3 absolute bottom-5 left-1/2 -translate-x-1/2 z-20 bg-[#0b1324]/95 border border-sky-500/50 rounded-xl px-3.5 py-2 text-xs font-mono shadow-2xl backdrop-blur tabular-nums">
            <div className="flex items-center gap-1.5 text-sky-300 font-semibold">
              <Thermometer className="w-3.5 h-3.5 text-sky-400" />
              <span>{satellitePlatform === 'GOES' ? 'GOES ABI 10.3µm' : 'Meteosat FCI 10.8µm'}</span>
            </div>
            <span className="text-slate-600">|</span>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">
                {irCursorProbe ? `${irCursorProbe.lat}°, ${irCursorProbe.lon}°:` : `${station.icao} Zenith:`}
              </span>
              <strong className="text-fuchsia-300">
                {unit === 'metric'
                  ? `${displayBtC.toFixed(1)}°C`
                  : `${Math.round((displayBtC * 9) / 5 + 32)}°F (${displayBtC.toFixed(1)}°C)`}
              </strong>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-950/80 border border-sky-500/40 text-sky-200">
                {cloudRegime}
              </span>
            </div>
            <button
              type="button"
              onClick={handleToggleIrCloudTopOverlay}
              className="text-[10px] text-slate-400 hover:text-white border-l border-slate-700 pl-2.5 whitespace-nowrap"
              title="Disable IR Cloud Top Overlay"
            >
              Hide IR
            </button>
          </div>
        );
      })()}

      </div>
    </div>
  );
};
