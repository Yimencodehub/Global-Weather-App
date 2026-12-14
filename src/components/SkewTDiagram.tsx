import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Crosshair, RotateCcw, Sliders, Compass,
  Thermometer, Droplets, Activity, Eye, EyeOff, Download, Check,
  Sparkles, Layers, ArrowUpCircle
} from 'lucide-react';
import { AtmosphericSounding, SoundingLevel, UnitSystem } from '../types/weather';
import { formatTemp } from '../utils/metCalculations';
import { computeHodographAndAdvection } from '../utils/thermodynamics';

export type ParcelLiftMode = 'SB' | 'ML' | 'MU' | 'CUSTOM';
export type SoundingRegimePreset = 'observed' | 'supercell' | 'tropical' | 'microburst' | 'capped';

export interface LiveSkewTMetrics {
  capeJkg: number;
  cape03KmJkg: number;
  dcapeJkg: number;
  cinJkg: number;
  liftedIndexC: number;
  lclP: number;
  lclM: number;
  lfcP: number | null;
  lfcM: number;
  elP: number | null;
  elM: number;
  parcelLiftMode: ParcelLiftMode;
  regimePreset: SoundingRegimePreset;
  surfaceTempDelta: number;
  surfaceDewDelta: number;
  midLapseDelta: number;
  capStrengthDelta: number;
  bulkShear01Kt: number;
  bulkShear03Kt: number;
  bulkShear06Kt: number;
  srh01M2s2: number;
  srh03M2s2: number;
  scp: number;
  stp: number;
  bunkersRight: { dirDeg: number; spdKt: number };
  bunkersLeft: { dirDeg: number; spdKt: number };
  levels: SoundingLevel[];
}

interface SkewTDiagramProps {
  sounding: AtmosphericSounding;
  stationName: string;
  stationIcao: string;
  stationLat?: number;
  unit: UnitSystem;
  onLiveMetricsChange?: (metrics: LiveSkewTMetrics) => void;
}

const REGIME_PRESETS: { id: SoundingRegimePreset; label: string; desc: string }[] = [
  { id: 'observed', label: 'Observed', desc: 'Live station radiosonde profile' },
  { id: 'supercell', label: 'Loaded-Gun', desc: 'Steep EML lapse + moist BL + sharp cap' },
  { id: 'tropical', label: 'High-CAPE', desc: 'Deep tropical moisture, low LCL/CIN' },
  { id: 'microburst', label: 'Inverted-V', desc: 'Dry sub-cloud layer, high DCAPE' },
  { id: 'capped', label: 'Thermal Cap', desc: 'Strong 800 hPa inversion lid' },
];

// ── THERMODYNAMIC PHYSICS CONSTANTS ──
const RD = 287.058;     // Specific gas constant for dry air (J/(kg·K))
const RV = 461.5;       // Specific gas constant for water vapor (J/(kg·K))
const CP = 1004.0;      // Specific heat at constant pressure (J/(kg·K))
const LV = 2.501e6;     // Latent heat of vaporization (J/kg)
const EPS = 0.62197;    // Rd / Rv
const KAPPA = RD / CP;  // ~0.2859

// Saturation vapor pressure (hPa) via Bolton (1980)
function saturationVaporPressureHpa(tempC: number): number {
  return 6.112 * Math.exp((17.67 * tempC) / (tempC + 243.5));
}

// Saturation mixing ratio (g/kg)
function saturationMixingRatioGkg(tempC: number, pressureHpa: number): number {
  const es = saturationVaporPressureHpa(tempC);
  const denom = Math.max(1, pressureHpa - es);
  return 1000 * EPS * (es / denom);
}

// Temperature (°C) for a given mixing ratio (g/kg) and pressure (hPa)
function tempFromMixingRatio(wGkg: number, pressureHpa: number): number {
  const w = wGkg / 1000;
  const e = (w * pressureHpa) / (EPS + w);
  const lnRatio = Math.log(Math.max(0.01, e) / 6.112);
  return (243.5 * lnRatio) / (17.67 - lnRatio);
}

// Moist adiabatic lapse rate dT/dp (K/hPa)
function moistAdiabaticDerivative(tempC: number, pressureHpa: number): number {
  const T = tempC + 273.15;
  const es = saturationVaporPressureHpa(tempC);
  const rs = EPS * (es / Math.max(1, pressureHpa - es));
  const num = (RD * T + LV * rs) / (CP + (LV * LV * rs * EPS) / (RD * T * T));
  return num / pressureHpa;
}

// Interpolate environmental value at arbitrary pressure (linear in ln(p))
function interpolateAtPressure(
  levels: SoundingLevel[],
  pressureHpa: number,
  field: 'tempC' | 'dewPointC' | 'heightM'
): number {
  if (levels.length === 0) return 0;
  const sorted = [...levels].sort((a, b) => b.pressureHpa - a.pressureHpa);
  if (pressureHpa >= sorted[0].pressureHpa) return sorted[0][field];
  if (pressureHpa <= sorted[sorted.length - 1].pressureHpa) {
    return sorted[sorted.length - 1][field];
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const low = sorted[i];
    const high = sorted[i + 1];
    if (pressureHpa <= low.pressureHpa && pressureHpa >= high.pressureHpa) {
      const f =
        (Math.log(low.pressureHpa) - Math.log(pressureHpa)) /
        (Math.log(low.pressureHpa) - Math.log(high.pressureHpa));
      return low[field] + f * (high[field] - low[field]);
    }
  }
  return sorted[0][field];
}

// Approximate standard pressure -> altitude (m) when outside sounding bounds
function pressureToApproxAltM(pHpa: number): number {
  return Math.round(44330 * (1 - Math.pow(pHpa / 1013.25, 0.1903)));
}

// Approximate wet-bulb temperature (°C) using Stull (2011) empirical formula
function approxWetBulbC(tempC: number, dewPointC: number): number {
  const rh = Math.min(
    100,
    Math.max(5, (saturationVaporPressureHpa(dewPointC) / saturationVaporPressureHpa(tempC)) * 100)
  );
  return (
    tempC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(tempC + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035
  );
}

interface ParcelAscentResult {
  parcelPoints: { p: number; tParcel: number; tEnv: number }[];
  launchP: number;
  launchT: number;
  launchTd: number;
  lclP: number;
  lclT: number;
  lclM: number;
  lfcP: number | null;
  lfcT: number | null;
  lfcM: number;
  elP: number | null;
  elT: number | null;
  elM: number;
  capeJkg: number;
  cape03KmJkg: number;
  cinJkg: number;
  liftedIndexC: number;
}

function integrateParcelAscent(
  levels: SoundingLevel[],
  launchP: number,
  launchT: number,
  launchTd: number,
  fallbackLi: number
): ParcelAscentResult {
  const w0 = saturationMixingRatioGkg(Math.min(launchT, launchTd), launchP);
  const parcelPoints: { p: number; tParcel: number; tEnv: number }[] = [];
  let currentT = launchT;
  let foundLcl = launchTd >= launchT - 0.1;
  let lclP = launchP;
  let lclT = launchT;

  let cape = 0;
  let cape03Km = 0;
  let cin = 0;
  let lfcP: number | null = null;
  let lfcT: number | null = null;
  let elP: number | null = null;
  let elT: number | null = null;

  const sfcHeightM = levels[0]?.heightM ?? 0;
  const dp = 5;

  for (let p = launchP; p >= 100; p -= dp) {
    const tEnv = interpolateAtPressure(levels, p, 'tempC');
    parcelPoints.push({ p, tParcel: currentT, tEnv });

    if (p < launchP) {
      const prev = parcelPoints[parcelPoints.length - 2];
      const avgDiffK = (currentT - tEnv + (prev.tParcel - prev.tEnv)) / 2;
      const dLnP = Math.log(prev.p / p);
      const dEnergy = RD * avgDiffK * dLnP;
      const altAgl = interpolateAtPressure(levels, p, 'heightM') - sfcHeightM;

      if (avgDiffK > 0) {
        cape += dEnergy;
        if (altAgl <= 3000) {
          cape03Km += dEnergy;
        }
        if (lfcP === null) {
          lfcP = p;
          lfcT = currentT;
        }
        elP = p;
        elT = currentT;
      } else if (lfcP === null) {
        cin += dEnergy;
      }
    }

    if (!foundLcl) {
      const nextP = p - dp;
      const tDryNext = (currentT + 273.15) * Math.pow(nextP / p, KAPPA) - 273.15;
      const tSatNext = tempFromMixingRatio(w0, nextP);
      if (tDryNext <= tSatNext) {
        foundLcl = true;
        lclP = nextP;
        lclT = tSatNext;
        currentT = tSatNext;
      } else {
        currentT = tDryNext;
      }
    } else {
      const dTdp = moistAdiabaticDerivative(currentT, p - dp / 2);
      currentT = currentT - dTdp * dp;
    }
  }

  const t500Env = interpolateAtPressure(levels, 500, 'tempC');
  const pt500 = parcelPoints.find((pt) => Math.abs(pt.p - 500) <= 3);
  const liftedIndexC = pt500 ? Math.round((t500Env - pt500.tParcel) * 10) / 10 : fallbackLi;
  const lclM = Math.round(interpolateAtPressure(levels, lclP, 'heightM'));
  const lfcM = lfcP ? Math.round(interpolateAtPressure(levels, lfcP, 'heightM')) : 0;
  const elM = elP ? Math.round(interpolateAtPressure(levels, elP, 'heightM')) : 0;

  return {
    parcelPoints,
    launchP: Math.round(launchP),
    launchT: Math.round(launchT * 10) / 10,
    launchTd: Math.round(launchTd * 10) / 10,
    lclP: Math.round(lclP),
    lclT: Math.round(lclT * 10) / 10,
    lclM,
    lfcP: lfcP ? Math.round(lfcP) : null,
    lfcT: lfcT !== null ? Math.round(lfcT * 10) / 10 : null,
    lfcM,
    elP: elP ? Math.round(elP) : null,
    elT: elT !== null ? Math.round(elT * 10) / 10 : null,
    elM,
    capeJkg: Math.round(cape),
    cape03KmJkg: Math.round(cape03Km),
    cinJkg: Math.round(cin),
    liftedIndexC,
  };
}

// ── SVG GEOMETRY CONSTANTS ──
const SVG_W = 680;
const SVG_H = 480;
const PLOT_LEFT = 58;
const PLOT_RIGHT = 585;
const PLOT_TOP = 20;
const PLOT_BOTTOM = 440;
const PLOT_W = PLOT_RIGHT - PLOT_LEFT;
const PLOT_H = PLOT_BOTTOM - PLOT_TOP;

const P_MAX = 1050;
const P_MIN = 100;
const T_MIN_BASE = -42;
const T_MAX_BASE = 42;
const SKEW_PIXELS = 250; // 45-deg visual skew across vertical span

function pressureToY(pHpa: number): number {
  const clamped = Math.max(P_MIN, Math.min(P_MAX, pHpa));
  const frac = (Math.log(clamped) - Math.log(P_MIN)) / (Math.log(P_MAX) - Math.log(P_MIN));
  return PLOT_TOP + frac * PLOT_H;
}

function yToPressure(y: number): number {
  const frac = Math.max(0, Math.min(1, (y - PLOT_TOP) / PLOT_H));
  const lnP = Math.log(P_MIN) + frac * (Math.log(P_MAX) - Math.log(P_MIN));
  return Math.exp(lnP);
}

function tempPressureToX(tempC: number, pHpa: number): number {
  const y = pressureToY(pHpa);
  const yFracFromBottom = (PLOT_BOTTOM - y) / PLOT_H;
  const xBase = PLOT_LEFT + ((tempC - T_MIN_BASE) / (T_MAX_BASE - T_MIN_BASE)) * PLOT_W;
  return xBase + yFracFromBottom * SKEW_PIXELS;
}

function xyToTemp(x: number, y: number): number {
  const yFracFromBottom = (PLOT_BOTTOM - y) / PLOT_H;
  const xBase = x - yFracFromBottom * SKEW_PIXELS;
  return T_MIN_BASE + ((xBase - PLOT_LEFT) / PLOT_W) * (T_MAX_BASE - T_MIN_BASE);
}

export const SkewTDiagram: React.FC<SkewTDiagramProps> = ({
  sounding,
  stationName,
  stationIcao,
  stationLat = 35,
  unit,
  onLiveMetricsChange,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Interactive Layer Visibility Controls
  const [layers, setLayers] = useState({
    dryAdiabats: true,
    moistAdiabats: true,
    mixingRatios: true,
    parcelPath: true,
    windBarbs: true,
    capeOverlay: true,
    compareMlPath: false,
  });

  // Interactive Thermodynamic Generator Controls
  const [regimePreset, setRegimePreset] = useState<SoundingRegimePreset>('observed');
  const [parcelLiftMode, setParcelLiftMode] = useState<ParcelLiftMode>('SB');
  const [customLaunchP, setCustomLaunchP] = useState<number>(850);
  const [surfaceTempDelta, setSurfaceTempDelta] = useState<number>(0);
  const [surfaceDewDelta, setSurfaceDewDelta] = useState<number>(0);
  const [midLapseDelta, setMidLapseDelta] = useState<number>(0); // °C/km steepening above 700 hPa
  const [capStrengthDelta, setCapStrengthDelta] = useState<number>(0); // °C cap around 825-725 hPa
  const [diurnalHour, setDiurnalHour] = useState<number>(12);
  const [isDiurnalPlaying, setIsDiurnalPlaying] = useState<boolean>(false);

  // Diurnal time-series animation effect
  useEffect(() => {
    if (!isDiurnalPlaying) return;
    const hours = [6, 9, 12, 15, 18];
    const interval = setInterval(() => {
      setDiurnalHour((prev) => {
        const nextIdx = (hours.indexOf(prev) + 1) % hours.length;
        const h = hours[nextIdx];
        const deltas: Record<number, { t: number; td: number }> = {
          6: { t: -2.0, td: 0.5 },
          9: { t: 0.0, td: 0.0 },
          12: { t: 2.2, td: -0.5 },
          15: { t: 4.5, td: -1.2 },
          18: { t: 2.0, td: 0.0 },
        };
        const d = deltas[h] || { t: 0, td: 0 };
        setSurfaceTempDelta(d.t);
        setSurfaceDewDelta(d.td);
        return h;
      });
    }, 1800);
    return () => clearInterval(interval);
  }, [isDiurnalPlaying]);

  // Interactive Hover & Level Selection
  const [hoverPos, setHoverPos] = useState<{
    x: number;
    y: number;
    pressureHpa: number;
    tempC: number;
  } | null>(null);
  const [selectedLevelPressure, setSelectedLevelPressure] = useState<number | null>(null);
  const [rightPanelTab, setRightPanelTab] = useState<'indices' | 'hodograph' | 'levels'>('indices');
  const [exportSuccess, setExportSuccess] = useState<'csv' | 'json' | null>(null);

  // Raw sorted levels from surface to top
  const baseSortedLevels = useMemo(
    () => [...sounding.levels].sort((a, b) => b.pressureHpa - a.pressureHpa),
    [sounding.levels]
  );

  // Apply atmospheric regime preset + interactive thermodynamic generator sliders
  const sortedLevels = useMemo(() => {
    const sfcHeightM = baseSortedLevels[0]?.heightM ?? 0;
    return baseSortedLevels.map((lvl, idx) => {
      const p = lvl.pressureHpa;
      const altKm = Math.max(0, (lvl.heightM - sfcHeightM) / 1000);
      let tC = lvl.tempC;
      let tdC = lvl.dewPointC;

      if (regimePreset === 'supercell') {
        if (p >= 850) {
          tC += 3.2;
          tdC += 4.2;
        } else if (p >= 720) {
          tC += 2.6; // EML cap
          tdC -= 5.5;
        } else if (p >= 250) {
          tC -= Math.min(7.5, Math.max(0, (720 - p) * 0.017)); // steep EML lapse
          tdC -= 4.0;
        }
      } else if (regimePreset === 'tropical') {
        if (p >= 850) {
          tC += 2.5;
          tdC += 5.5;
        } else if (p >= 250) {
          tC -= 1.8;
          tdC += 5.2;
        }
      } else if (regimePreset === 'microburst') {
        if (p >= 850) {
          tC += 5.0;
          tdC -= 8.0; // classic dry inverted-V boundary layer
        } else if (p >= 550) {
          tC -= 2.2;
          tdC += 1.5;
        } else if (p >= 250) {
          tC -= 3.0;
          tdC -= 3.5;
        }
      } else if (regimePreset === 'capped') {
        if (p >= 850) {
          tC += 1.5;
          tdC += 2.5;
        } else if (p >= 700) {
          tC += 6.2; // strong thermal lid
          tdC -= 7.0;
        }
      }

      // Surface perturbation affects lowest 925 hPa boundary layer smoothly
      if (idx === 0) {
        tC += surfaceTempDelta;
        tdC += surfaceDewDelta;
      } else if (p >= 900) {
        const blWeight = (p - 900) / Math.max(25, (baseSortedLevels[0]?.pressureHpa ?? 1000) - 900);
        tC += surfaceTempDelta * blWeight * 0.7;
        tdC += surfaceDewDelta * blWeight * 0.75;
      }

      // Capping inversion modifier centered around 775 hPa (850..680 hPa Gaussian)
      if (capStrengthDelta !== 0 && p <= 900 && p >= 620) {
        const z = (p - 775) / 65;
        tC += capStrengthDelta * Math.exp(-z * z);
      }

      // Mid/upper-level lapse-rate steepening above 2.5 km AGL
      if (midLapseDelta !== 0 && altKm > 2.0) {
        tC -= midLapseDelta * Math.min(8.5, altKm - 2.0);
      }

      const finalT = Math.round(tC * 10) / 10;
      const finalTd = Math.round(Math.min(finalT, tdC) * 10) / 10;

      return {
        ...lvl,
        tempC: finalT,
        dewPointC: finalTd,
      };
    });
  }, [baseSortedLevels, regimePreset, surfaceTempDelta, surfaceDewDelta, midLapseDelta, capStrengthDelta]);

  // ── COMPUTE DYNAMIC PARCEL ASCENT & THERMODYNAMIC INDICES (SB / ML / MU / CUSTOM) ──
  const parcelAnalysis = useMemo(() => {
    const sfc = sortedLevels[0];
    if (!sfc) {
      return {
        parcelPoints: [] as { p: number; tParcel: number; tEnv: number }[],
        launchP: 1000,
        launchT: 20,
        launchTd: 14,
        lclP: 850,
        lclT: 10,
        lclM: sounding.lclM,
        lfcP: 780,
        lfcT: 4,
        lfcM: sounding.lfcM,
        elP: 200,
        elT: -55,
        elM: 11800,
        capeJkg: sounding.capeJkg,
        cape03KmJkg: 0,
        cinJkg: sounding.cinJkg,
        liftedIndexC: sounding.liftedIndexC,
        dcapeJkg: 0,
      };
    }

    let ascent: ParcelAscentResult;
    const pSfc = sfc.pressureHpa;

    if (parcelLiftMode === 'ML') {
      // Mean potential temperature & mean mixing ratio in lowest 100 hPa layer
      let sumTheta = 0;
      let sumW = 0;
      let count = 0;
      for (let p = pSfc; p >= Math.max(500, pSfc - 100); p -= 10) {
        const t = interpolateAtPressure(sortedLevels, p, 'tempC');
        const td = interpolateAtPressure(sortedLevels, p, 'dewPointC');
        sumTheta += (t + 273.15) * Math.pow(1000 / p, KAPPA);
        sumW += saturationMixingRatioGkg(td, p);
        count += 1;
      }
      const meanTheta = sumTheta / Math.max(1, count);
      const meanW = sumW / Math.max(1, count);
      const mlT = meanTheta * Math.pow(pSfc / 1000, KAPPA) - 273.15;
      const mlTd = Math.min(mlT, tempFromMixingRatio(meanW, pSfc));
      ascent = integrateParcelAscent(sortedLevels, pSfc, mlT, mlTd, sounding.liftedIndexC);
    } else if (parcelLiftMode === 'MU') {
      // Scan lowest 300 hPa every 25 hPa and select parcel producing highest CAPE
      let best: ParcelAscentResult | null = null;
      const minScanP = Math.max(500, pSfc - 300);
      for (let p = pSfc; p >= minScanP; p -= 25) {
        const t = interpolateAtPressure(sortedLevels, p, 'tempC');
        const td = interpolateAtPressure(sortedLevels, p, 'dewPointC');
        const candidate = integrateParcelAscent(sortedLevels, p, t, td, sounding.liftedIndexC);
        if (!best || candidate.capeJkg > best.capeJkg) {
          best = candidate;
        }
      }
      ascent =
        best ??
        integrateParcelAscent(sortedLevels, pSfc, sfc.tempC, sfc.dewPointC, sounding.liftedIndexC);
    } else if (parcelLiftMode === 'CUSTOM') {
      const clampedP = Math.min(pSfc, Math.max(500, customLaunchP));
      const t = interpolateAtPressure(sortedLevels, clampedP, 'tempC');
      const td = interpolateAtPressure(sortedLevels, clampedP, 'dewPointC');
      ascent = integrateParcelAscent(sortedLevels, clampedP, t, td, sounding.liftedIndexC);
    } else {
      // Surface-Based (SB)
      ascent = integrateParcelAscent(
        sortedLevels,
        pSfc,
        sfc.tempC,
        sfc.dewPointC,
        sounding.liftedIndexC
      );
    }

    // Compute Downdraft CAPE (DCAPE) from ~600 hPa wet-bulb minimum descending moist-adiabatically to surface
    let dcape = 0;
    const downdraftStartP = Math.min(600, pSfc - 200);
    const t600 = interpolateAtPressure(sortedLevels, downdraftStartP, 'tempC');
    const td600 = interpolateAtPressure(sortedLevels, downdraftStartP, 'dewPointC');
    let dTemp = approxWetBulbC(t600, td600);
    let prevDT = dTemp;
    let prevEnvT = t600;
    for (let p = downdraftStartP + 10; p <= pSfc; p += 10) {
      const dTdp = moistAdiabaticDerivative(dTemp, p - 5);
      dTemp = dTemp + dTdp * 10;
      const tEnv = interpolateAtPressure(sortedLevels, p, 'tempC');
      const avgNegDiff = ((prevEnvT - prevDT) + (tEnv - dTemp)) / 2;
      if (avgNegDiff > 0) {
        dcape += RD * avgNegDiff * Math.log(p / (p - 10));
      }
      prevDT = dTemp;
      prevEnvT = tEnv;
    }

    return {
      ...ascent,
      dcapeJkg: Math.round(dcape),
    };
  }, [sortedLevels, parcelLiftMode, customLaunchP, sounding]);

  // Secondary 100 hPa Mixed-Layer parcel comparison trace & peak updraft/buoyancy telemetry
  const secondaryMlAnalysis = useMemo(() => {
    if (!layers.compareMlPath || parcelLiftMode === 'ML' || sortedLevels.length === 0) return null;
    const pSfc = sortedLevels[0].pressureHpa;
    let sumTheta = 0;
    let sumW = 0;
    let count = 0;
    for (let p = pSfc; p >= Math.max(500, pSfc - 100); p -= 10) {
      const t = interpolateAtPressure(sortedLevels, p, 'tempC');
      const td = interpolateAtPressure(sortedLevels, p, 'dewPointC');
      sumTheta += (t + 273.15) * Math.pow(1000 / p, KAPPA);
      sumW += saturationMixingRatioGkg(td, p);
      count += 1;
    }
    const meanTheta = sumTheta / Math.max(1, count);
    const meanW = sumW / Math.max(1, count);
    const mlT = meanTheta * Math.pow(pSfc / 1000, KAPPA) - 273.15;
    const mlTd = Math.min(mlT, tempFromMixingRatio(meanW, pSfc));
    return integrateParcelAscent(sortedLevels, pSfc, mlT, mlTd, sounding.liftedIndexC);
  }, [layers.compareMlPath, parcelLiftMode, sortedLevels, sounding.liftedIndexC]);

  const capeTelemetryStats = useMemo(() => {
    let maxBuoyancyC = 0;
    let maxBuoyancyP: number | null = null;
    parcelAnalysis.parcelPoints.forEach((pt) => {
      const diff = pt.tParcel - pt.tEnv;
      if (diff > maxBuoyancyC) {
        maxBuoyancyC = diff;
        maxBuoyancyP = pt.p;
      }
    });
    const wMaxMs = Math.round(Math.sqrt(2 * Math.max(0, parcelAnalysis.capeJkg)) * 10) / 10;
    const capeClass =
      parcelAnalysis.capeJkg >= 2500
        ? 'EXTREME'
        : parcelAnalysis.capeJkg >= 1500
        ? 'STRONG'
        : parcelAnalysis.capeJkg >= 500
        ? 'MODERATE'
        : parcelAnalysis.capeJkg >= 100
        ? 'MARGINAL'
        : 'WEAK';
    return {
      maxBuoyancyC: Math.round(maxBuoyancyC * 10) / 10,
      maxBuoyancyP,
      wMaxMs,
      capeClass,
    };
  }, [parcelAnalysis]);

  // ── BACKGROUND THERMODYNAMIC GRID GEOMETRY ──
  const gridLines = useMemo(() => {
    const pressures = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100];
    const isotherms = [-80, -70, -60, -50, -40, -30, -20, -10, 0, 10, 20, 30, 40];

    // Dry Adiabats (theta in °C at 1000 hPa)
    const dryThetasC = [-20, 0, 20, 40, 60, 80, 100];
    const dryAdiabats = dryThetasC.map((thetaC) => {
      const thetaK = thetaC + 273.15;
      const pts: string[] = [];
      for (let p = 1050; p >= 100; p -= 50) {
        const tC = thetaK * Math.pow(p / 1000, KAPPA) - 273.15;
        pts.push(`${tempPressureToX(tC, p).toFixed(1)},${pressureToY(p).toFixed(1)}`);
      }
      return { thetaC, points: pts.join(' ') };
    });

    // Moist Adiabats starting at 1000 hPa
    const moistStartsC = [0, 8, 16, 24, 32];
    const moistAdiabats = moistStartsC.map((tStart) => {
      const pts: string[] = [];
      let t = tStart;
      for (let p = 1000; p >= 150; p -= 25) {
        pts.push(`${tempPressureToX(t, p).toFixed(1)},${pressureToY(p).toFixed(1)}`);
        const dTdp = moistAdiabaticDerivative(t, p - 12.5);
        t = t - dTdp * 25;
      }
      return { tStart, points: pts.join(' ') };
    });

    // Saturation Mixing Ratio lines (g/kg) from 1050 to 400 hPa
    const mixingValues = [1, 2, 4, 8, 12, 16, 24];
    const mixingLines = mixingValues.map((w) => {
      const pBot = 1050;
      const pTop = 450;
      const tBot = tempFromMixingRatio(w, pBot);
      const tTop = tempFromMixingRatio(w, pTop);
      return {
        w,
        x1: tempPressureToX(tBot, pBot),
        y1: pressureToY(pBot),
        x2: tempPressureToX(tTop, pTop),
        y2: pressureToY(pTop),
      };
    });

    return { pressures, isotherms, dryAdiabats, moistAdiabats, mixingLines };
  }, []);

  // ── POLYLINES & SHADED POLYGONS FOR CAPE / CIN ──
  const { tempLine, dewLine, parcelLine, secondaryMlLine, capePolygon, cinPolygon } = useMemo(() => {
    const tPts = sortedLevels.map(
      (lvl) => `${tempPressureToX(lvl.tempC, lvl.pressureHpa).toFixed(1)},${pressureToY(lvl.pressureHpa).toFixed(1)}`
    );

    const tdPts = sortedLevels.map(
      (lvl) => `${tempPressureToX(lvl.dewPointC, lvl.pressureHpa).toFixed(1)},${pressureToY(lvl.pressureHpa).toFixed(1)}`
    );

    const pPts = parcelAnalysis.parcelPoints.map(
      (pt) => `${tempPressureToX(pt.tParcel, pt.p).toFixed(1)},${pressureToY(pt.p).toFixed(1)}`
    );

    const mlPts = secondaryMlAnalysis
      ? secondaryMlAnalysis.parcelPoints.map(
          (pt) => `${tempPressureToX(pt.tParcel, pt.p).toFixed(1)},${pressureToY(pt.p).toFixed(1)}`
        )
      : [];

    // Build closed polygon for CAPE (where tParcel > tEnv)
    const capeEnvSide: string[] = [];
    const capeParcelSide: string[] = [];
    parcelAnalysis.parcelPoints.forEach((pt) => {
      if (pt.tParcel > pt.tEnv) {
        const y = pressureToY(pt.p).toFixed(1);
        capeParcelSide.push(`${tempPressureToX(pt.tParcel, pt.p).toFixed(1)},${y}`);
        capeEnvSide.unshift(`${tempPressureToX(pt.tEnv, pt.p).toFixed(1)},${y}`);
      }
    });

    // Build closed polygon for CIN (below LFC where tParcel < tEnv)
    const cinEnvSide: string[] = [];
    const cinParcelSide: string[] = [];
    parcelAnalysis.parcelPoints.forEach((pt) => {
      if (pt.tParcel < pt.tEnv && (!parcelAnalysis.lfcP || pt.p >= parcelAnalysis.lfcP)) {
        const y = pressureToY(pt.p).toFixed(1);
        cinParcelSide.push(`${tempPressureToX(pt.tParcel, pt.p).toFixed(1)},${y}`);
        cinEnvSide.unshift(`${tempPressureToX(pt.tEnv, pt.p).toFixed(1)},${y}`);
      }
    });

    return {
      tempLine: tPts.join(' '),
      dewLine: tdPts.join(' '),
      parcelLine: pPts.join(' '),
      secondaryMlLine: mlPts.join(' '),
      capePolygon: capeParcelSide.length > 1 ? [...capeParcelSide, ...capeEnvSide].join(' ') : '',
      cinPolygon: cinParcelSide.length > 1 ? [...cinParcelSide, ...cinEnvSide].join(' ') : '',
    };
  }, [sortedLevels, parcelAnalysis, secondaryMlAnalysis]);

  // ── HODOGRAPH & WIND SHEAR METRICS (Real Bunkers RM/LM & SRH) ──
  const hodographMetrics = useMemo(() => {
    const advection = computeHodographAndAdvection(sortedLevels, stationLat);
    const vectors = advection.vectors.map((v) => ({
      ...v,
      u: v.uKt,
      v: v.vKt,
    }));

    const sfcVec = vectors[0] || { u: 0, v: 0, heightM: 0 };
    const lvl1km = vectors.find((v) => v.heightM >= 1000) || sfcVec;
    const lvl3km = vectors.find((v) => v.heightM >= 3000) || sfcVec;
    const lvl6km = vectors.find((v) => v.heightM >= 5800) || vectors[Math.floor(vectors.length / 2)] || sfcVec;
    const lvl9km = vectors.find((v) => v.heightM >= 9000) || vectors[vectors.length - 1] || sfcVec;

    const shear01Kt = advection.bulkShear01Kt;
    const shear13Kt = Math.round(Math.hypot(lvl3km.u - lvl1km.u, lvl3km.v - lvl1km.v));
    const shear36Kt = Math.round(Math.hypot(lvl6km.u - lvl3km.u, lvl6km.v - lvl3km.v));
    const shear69Kt = Math.round(Math.hypot(lvl9km.u - lvl6km.u, lvl9km.v - lvl6km.v));

    const bulkShear03Kt = advection.bulkShear03Kt;
    const bulkShear06Kt = advection.bulkShear06Kt;

    const srh01 = advection.srh01KmM2s2;
    const srh03 = advection.srh03KmM2s2;
    const absSrh03 = Math.abs(srh03);
    const absSrh01 = Math.abs(srh01);
    const shearTerm = bulkShear06Kt < 20 ? 0 : Math.min(1.5, bulkShear06Kt / 40);
    const scp =
      Math.round((parcelAnalysis.capeJkg / 1000) * (absSrh03 / 50) * shearTerm * 10) / 10;

    const lclTerm =
      parcelAnalysis.lclM <= 1000
        ? 1.0
        : parcelAnalysis.lclM >= 2000
        ? 0.0
        : (2000 - parcelAnalysis.lclM) / 1000;
    const cinTerm =
      parcelAnalysis.cinJkg <= 50
        ? 1.0
        : parcelAnalysis.cinJkg >= 200
        ? 0.0
        : (200 - parcelAnalysis.cinJkg) / 150;
    const stp =
      Math.round(
        (parcelAnalysis.capeJkg / 1500) *
          lclTerm *
          (absSrh01 / 150) *
          Math.min(1.5, bulkShear06Kt / 38.8) *
          cinTerm *
          10
      ) / 10;

    return {
      vectors,
      sfcVec,
      lvl1km,
      lvl3km,
      lvl6km,
      lvl9km,
      shear01Kt,
      shear13Kt,
      shear36Kt,
      shear69Kt,
      bulkShear03Kt,
      bulkShear06Kt,
      srh01,
      srh03,
      scp: Math.max(0, Math.min(25, scp)),
      stp: Math.max(0, Math.min(15, stp)),
      bunkersRight: advection.bunkersRight,
      bunkersLeft: advection.bunkersLeft,
    };
  }, [sortedLevels, stationLat, parcelAnalysis.capeJkg, parcelAnalysis.lclM, parcelAnalysis.cinJkg]);

  // Emit live thermodynamic & kinematic metrics upward for automated CAPE alarms and cross-tab sync
  useEffect(() => {
    if (!onLiveMetricsChange) return;
    onLiveMetricsChange({
      capeJkg: parcelAnalysis.capeJkg,
      cape03KmJkg: parcelAnalysis.cape03KmJkg,
      dcapeJkg: parcelAnalysis.dcapeJkg,
      cinJkg: parcelAnalysis.cinJkg,
      liftedIndexC: parcelAnalysis.liftedIndexC,
      lclP: parcelAnalysis.lclP,
      lclM: parcelAnalysis.lclM,
      lfcP: parcelAnalysis.lfcP,
      lfcM: parcelAnalysis.lfcM,
      elP: parcelAnalysis.elP,
      elM: parcelAnalysis.elM,
      parcelLiftMode,
      regimePreset,
      surfaceTempDelta,
      surfaceDewDelta,
      midLapseDelta,
      capStrengthDelta,
      bulkShear01Kt: hodographMetrics.shear01Kt,
      bulkShear03Kt: hodographMetrics.bulkShear03Kt,
      bulkShear06Kt: hodographMetrics.bulkShear06Kt,
      srh01M2s2: hodographMetrics.srh01,
      srh03M2s2: hodographMetrics.srh03,
      scp: hodographMetrics.scp,
      stp: hodographMetrics.stp,
      bunkersRight: {
        dirDeg: hodographMetrics.bunkersRight.dirDeg,
        spdKt: hodographMetrics.bunkersRight.spdKt,
      },
      bunkersLeft: {
        dirDeg: hodographMetrics.bunkersLeft.dirDeg,
        spdKt: hodographMetrics.bunkersLeft.spdKt,
      },
      levels: sortedLevels,
    });
  }, [
    onLiveMetricsChange,
    parcelAnalysis,
    parcelLiftMode,
    regimePreset,
    surfaceTempDelta,
    surfaceDewDelta,
    midLapseDelta,
    capStrengthDelta,
    hodographMetrics,
    sortedLevels,
  ]);

  // ── POINTER HANDLERS FOR LIVE CROSSHAIR INSPECTION & CLICK PARCEL LAUNCH ──
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = SVG_W / rect.width;
    const scaleY = SVG_H / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    if (x < PLOT_LEFT || x > PLOT_RIGHT || y < PLOT_TOP || y > PLOT_BOTTOM) {
      setHoverPos(null);
      return;
    }

    const pressureHpa = yToPressure(y);
    const tempC = xyToTemp(x, y);
    setHoverPos({ x, y, pressureHpa, tempC });
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = SVG_W / rect.width;
    const scaleY = SVG_H / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    if (x < PLOT_LEFT || x > PLOT_RIGHT || y < PLOT_TOP || y > PLOT_BOTTOM) return;
    const clickedP = Math.round(yToPressure(y) / 5) * 5;
    const sfcP = sortedLevels[0]?.pressureHpa ?? 1000;
    const clampedLaunchP = Math.min(sfcP, Math.max(500, clickedP));
    setCustomLaunchP(clampedLaunchP);
    setParcelLiftMode('CUSTOM');
  };

  // Compute hovered atmospheric state & live parcel buoyancy ΔT
  const hoveredTelemetry = useMemo(() => {
    if (!hoverPos) return null;
    const p = hoverPos.pressureHpa;
    const tEnv = interpolateAtPressure(sortedLevels, p, 'tempC');
    const tdEnv = interpolateAtPressure(sortedLevels, p, 'dewPointC');
    const altM =
      sortedLevels.length > 0
        ? Math.round(interpolateAtPressure(sortedLevels, p, 'heightM'))
        : pressureToApproxAltM(p);

    const rh = Math.min(
      100,
      Math.max(
        2,
        Math.round(
          (saturationVaporPressureHpa(tdEnv) / saturationVaporPressureHpa(tEnv)) * 100
        )
      )
    );
    const mixingGkg = Math.round(saturationMixingRatioGkg(tdEnv, p) * 10) / 10;
    const thetaK = Math.round((tEnv + 273.15) * Math.pow(1000 / p, KAPPA));

    // Interpolate parcel temperature along active parcel ascent trace
    let tParcel: number | null = null;
    const pts = parcelAnalysis.parcelPoints;
    if (pts.length >= 2 && p <= parcelAnalysis.launchP && p >= pts[pts.length - 1].p) {
      for (let i = 0; i < pts.length - 1; i++) {
        const lo = pts[i];
        const hi = pts[i + 1];
        if (p <= lo.p && p >= hi.p) {
          const span = lo.p - hi.p || 1;
          const frac = (lo.p - p) / span;
          tParcel = lo.tParcel + frac * (hi.tParcel - lo.tParcel);
          break;
        }
      }
    }

    const buoyancyDeltaC = tParcel !== null ? Math.round((tParcel - tEnv) * 10) / 10 : null;

    // Nearest wind level
    const nearestWind = sortedLevels.reduce((prev, curr) =>
      Math.abs(curr.pressureHpa - p) < Math.abs(prev.pressureHpa - p) ? curr : prev
    );

    return {
      pressureHpa: Math.round(p),
      altM,
      cursorTempC: Math.round(hoverPos.tempC * 10) / 10,
      tEnv: Math.round(tEnv * 10) / 10,
      tdEnv: Math.round(tdEnv * 10) / 10,
      tParcel: tParcel !== null ? Math.round(tParcel * 10) / 10 : null,
      buoyancyDeltaC,
      dewSpread: Math.round((tEnv - tdEnv) * 10) / 10,
      rh,
      mixingGkg,
      thetaK,
      windKt: nearestWind.windSpeedKt,
      windDir: nearestWind.windDirectionDeg,
    };
  }, [hoverPos, sortedLevels, parcelAnalysis]);

  const selectedLevelData = useMemo(
    () => sortedLevels.find((l) => l.pressureHpa === selectedLevelPressure) || null,
    [sortedLevels, selectedLevelPressure]
  );

  // ── EXPORT THERMODYNAMIC PROFILE (CSV / JSON) ──
  const handleExportSounding = (format: 'csv' | 'json') => {
    const safeIcao = (stationIcao || sounding.stationId || 'STATION').replace(/[^a-zA-Z0-9_-]/g, '');
    const dateStamp = new Date().toISOString().slice(0, 10);

    const enrichedLevels = sortedLevels.map((lvl) => {
      const tC = lvl.tempC;
      const tdC = lvl.dewPointC;
      const rh = Math.min(
        100,
        Math.max(
          2,
          Math.round((saturationVaporPressureHpa(tdC) / saturationVaporPressureHpa(tC)) * 100)
        )
      );
      const mixingRatioGkg = Math.round(saturationMixingRatioGkg(tdC, lvl.pressureHpa) * 100) / 100;
      const potentialTempK =
        Math.round((tC + 273.15) * Math.pow(1000 / lvl.pressureHpa, KAPPA) * 10) / 10;
      const parcelPt = parcelAnalysis.parcelPoints.reduce(
        (prev, curr) =>
          Math.abs(curr.p - lvl.pressureHpa) < Math.abs(prev.p - lvl.pressureHpa) ? curr : prev,
        parcelAnalysis.parcelPoints[0]
      );
      const parcelTempC = parcelPt ? Math.round(parcelPt.tParcel * 10) / 10 : tC;

      return {
        pressureHpa: lvl.pressureHpa,
        heightM: lvl.heightM,
        tempC: tC,
        dewPointC: tdC,
        relativeHumidityPct: rh,
        mixingRatioGkg,
        potentialTempK,
        parcelTempC,
        windSpeedKt: lvl.windSpeedKt,
        windDirectionDeg: lvl.windDirectionDeg,
      };
    });

    const summary = {
      stationIcao: stationIcao,
      stationName: stationName,
      timestamp: sounding.timestamp,
      parcelSimulation: {
        regimePreset,
        parcelLiftMode,
        launchPressureHpa: parcelAnalysis.launchP,
        surfaceTempDeltaC: surfaceTempDelta,
        surfaceDewDeltaC: surfaceDewDelta,
        midLapseDeltaCPerKm: midLapseDelta,
        capStrengthDeltaC: capStrengthDelta,
      },
      thermodynamicIndices: {
        capeJkg: parcelAnalysis.capeJkg,
        cape03KmJkg: parcelAnalysis.cape03KmJkg,
        dcapeJkg: parcelAnalysis.dcapeJkg,
        cinJkg: parcelAnalysis.cinJkg,
        liftedIndexC: parcelAnalysis.liftedIndexC,
        kIndexC: sounding.kIndexC,
        totalTotals: sounding.totalTotals,
        precipitableWaterMm: sounding.precipitableWaterMm,
        freezingLevelM: sounding.freezingLevelM,
        lclHpa: parcelAnalysis.lclP,
        lclM: parcelAnalysis.lclM,
        lfcHpa: parcelAnalysis.lfcP,
        lfcM: parcelAnalysis.lfcM,
        equilibriumLevelHpa: parcelAnalysis.elP,
        equilibriumLevelM: parcelAnalysis.elM,
      },
      windShear: {
        bulkShear01kmKt: hodographMetrics.shear01Kt,
        bulkShear03kmKt: hodographMetrics.bulkShear03Kt,
        bulkShear06kmKt: hodographMetrics.bulkShear06Kt,
        srh01kmM2s2: hodographMetrics.srh01,
        srh03kmM2s2: hodographMetrics.srh03,
        supercellComposite: hodographMetrics.scp,
        significantTornado: hodographMetrics.stp,
        bunkersRightMover: `${hodographMetrics.bunkersRight.dirDeg}°/${hodographMetrics.bunkersRight.spdKt}kt`,
        bunkersLeftMover: `${hodographMetrics.bunkersLeft.dirDeg}°/${hodographMetrics.bunkersLeft.spdKt}kt`,
      },
    };

    let content = '';
    let mimeType = 'text/plain;charset=utf-8;';
    if (format === 'json') {
      content = JSON.stringify({ ...summary, levels: enrichedLevels }, null, 2);
      mimeType = 'application/json;charset=utf-8;';
    } else {
      const metaLines = [
        `# IMSS WeatherNow Skew-T Log-P Thermodynamic Sounding Export`,
        `# Station: ${stationIcao} (${stationName.replace(/,/g, '')}) | Timestamp: ${sounding.timestamp} | Regime: ${regimePreset} | Lift: ${parcelLiftMode} (${parcelAnalysis.launchP} hPa)`,
        `# Perturbations: dT=${surfaceTempDelta}C dTd=${surfaceDewDelta}C MidLapse=${midLapseDelta}C/km Cap=${capStrengthDelta}C | CAPE=${parcelAnalysis.capeJkg} J/kg | 3CAPE=${parcelAnalysis.cape03KmJkg} J/kg | DCAPE=${parcelAnalysis.dcapeJkg} J/kg | CIN=${parcelAnalysis.cinJkg} J/kg | LI=${parcelAnalysis.liftedIndexC}C | LCL=${parcelAnalysis.lclP}hPa (${parcelAnalysis.lclM}m) | LFC=${parcelAnalysis.lfcP ?? 'N/A'}hPa | EL=${parcelAnalysis.elP ?? 'N/A'}hPa | 0-6km Shear=${hodographMetrics.bulkShear06Kt}kt | 0-3km SRH=${hodographMetrics.srh03} m2/s2 | SCP=${hodographMetrics.scp} | STP=${hodographMetrics.stp}`,
        'pressure_hpa,height_m,temp_c,dewpoint_c,relative_humidity_pct,mixing_ratio_g_kg,potential_temp_k,parcel_temp_c,wind_speed_kt,wind_direction_deg',
      ];
      const rows = enrichedLevels.map(
        (l) =>
          `${l.pressureHpa},${l.heightM},${l.tempC},${l.dewPointC},${l.relativeHumidityPct},${l.mixingRatioGkg},${l.potentialTempK},${l.parcelTempC},${l.windSpeedKt},${l.windDirectionDeg}`
      );
      content = [...metaLines, ...rows].join('\n');
      mimeType = 'text/csv;charset=utf-8;';
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sounding-${safeIcao}-${dateStamp}.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportSuccess(format);
    setTimeout(() => setExportSuccess(null), 2000);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      
      {/* ── LEFT / MAIN STAGE: INTERACTIVE SKEW-T LOG-P DIAGRAM (8 cols) ── */}
      <div className="xl:col-span-8 bg-[#0b1324] border border-slate-800/90 p-3 sm:p-4 rounded-xl flex flex-col gap-3">
        
        {/* Top Bar: Title, Telemetry Source, Layer Toggles & Export */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              Skew-T Log-P Thermodynamic Diagram Generator
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono mt-1">
              <span>{stationIcao} · {stationName}</span>
              <span className="text-slate-600">·</span>
              <span>{REGIME_PRESETS.find((p) => p.id === regimePreset)?.label} Profile</span>
              <span className="text-slate-600">·</span>
              <span className="text-cyan-300 font-semibold">
                {parcelLiftMode} Parcel ({parcelAnalysis.launchP} hPa)
              </span>
              {(surfaceTempDelta !== 0 || surfaceDewDelta !== 0 || midLapseDelta !== 0 || capStrengthDelta !== 0) && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-amber-400 font-semibold">
                    ΔT {surfaceTempDelta >= 0 ? `+${surfaceTempDelta}` : surfaceTempDelta}°C · ΔTd {surfaceDewDelta >= 0 ? `+${surfaceDewDelta}` : surfaceDewDelta}°C
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Layer Visibility Controls */}
            <div className="flex flex-wrap items-center gap-1 bg-[#060a14] border border-slate-800 p-1 rounded-lg text-[11px] font-mono">
              {[
                { id: 'dryAdiabats', label: 'Dry θ', color: 'text-amber-400' },
                { id: 'moistAdiabats', label: 'Moist θe', color: 'text-emerald-400' },
                { id: 'mixingRatios', label: 'Mix w', color: 'text-teal-300' },
                { id: 'parcelPath', label: 'Parcel / CAPE', color: 'text-cyan-400' },
                { id: 'capeOverlay', label: 'CAPE HUD', color: 'text-rose-400' },
                { id: 'compareMlPath', label: 'ML Compare', color: 'text-amber-300' },
                { id: 'windBarbs', label: 'Wind Barbs', color: 'text-slate-200' },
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
                    className={`px-2 py-1 rounded flex items-center gap-1 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-800 text-white font-semibold'
                        : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {active ? (
                      <Eye className={`w-3 h-3 ${lyr.color}`} />
                    ) : (
                      <EyeOff className="w-3 h-3 text-slate-600" />
                    )}
                    <span>{lyr.label}</span>
                  </button>
                );
              })}
            </div>

            {/* CSV / JSON Sounding Data Export */}
            <div className="flex items-center gap-1 bg-[#060a14] border border-slate-800 p-1 rounded-lg text-[11px] font-mono">
              <button
                type="button"
                onClick={() => handleExportSounding('csv')}
                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-cyan-600 text-cyan-300 hover:text-white transition-colors flex items-center gap-1.5 font-semibold whitespace-nowrap"
                title="Export thermodynamic profile and indices as CSV"
              >
                {exportSuccess === 'csv' ? (
                  <Check className="w-3 h-3 text-emerald-300" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                <span>{exportSuccess === 'csv' ? 'CSV Saved' : 'CSV'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportSounding('json')}
                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-cyan-600 text-slate-200 hover:text-white transition-colors flex items-center gap-1.5 font-semibold whitespace-nowrap"
                title="Export thermodynamic profile and indices as JSON"
              >
                {exportSuccess === 'json' ? (
                  <Check className="w-3 h-3 text-emerald-300" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                <span>{exportSuccess === 'json' ? 'JSON Saved' : 'JSON'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Sounding Regime Generator & Parcel Lift Mode Toolbar */}
        <div className="bg-[#060a14] border border-slate-800/90 p-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2.5 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1 mr-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Regime:
            </span>
            {REGIME_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setRegimePreset(preset.id)}
                title={preset.desc}
                className={`px-2 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                  regimePreset === preset.id
                    ? 'bg-amber-600 text-white font-bold'
                    : 'bg-slate-900 border border-slate-800 text-slate-300 hover:border-amber-500/60 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1 mr-1">
              <ArrowUpCircle className="w-3.5 h-3.5 text-cyan-400" />
              Parcel Lift:
            </span>
            {(
              [
                { id: 'SB', label: 'SB Surface', title: 'Surface-Based Parcel' },
                { id: 'ML', label: 'ML 100hPa', title: 'Lowest 100 hPa Mixed-Layer Parcel' },
                { id: 'MU', label: 'MU Peak', title: 'Most-Unstable Parcel in lowest 300 hPa' },
                { id: 'CUSTOM', label: `Custom (${customLaunchP} hPa)`, title: 'Lift parcel from custom pressure level' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setParcelLiftMode(mode.id)}
                title={mode.title}
                className={`px-2 py-1 rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  parcelLiftMode === mode.id
                    ? 'bg-cyan-600 text-white font-bold'
                    : 'bg-slate-900 border border-slate-800 text-slate-300 hover:border-cyan-500/60 hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive Legend Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-300 px-1">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-rose-500 inline-block" /> Env Temp (T)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-emerald-500 inline-block" /> Dew Point (Td)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-cyan-400 border-b border-dashed border-cyan-300 inline-block" /> {parcelLiftMode} Parcel
            </span>
            {secondaryMlAnalysis && (
              <span className="flex items-center gap-1.5 text-amber-300">
                <span className="w-4 h-0.5 bg-amber-400 border-b border-dotted border-amber-200 inline-block" /> ML ({secondaryMlAnalysis.capeJkg} J/kg)
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 bg-rose-500/25 border border-rose-500/60 inline-block rounded-xs" /> CAPE ({parcelAnalysis.capeJkg} J/kg)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 bg-blue-500/25 border border-blue-500/60 inline-block rounded-xs" /> CIN ({parcelAnalysis.cinJkg} J/kg)
            </span>
          </div>
          <span className="text-slate-400 text-[10px]">
            Hover for ΔT buoyancy · Click chart to launch parcel from any level
          </span>
        </div>

        {/* ── MAIN INTERACTIVE SVG CHART ── */}
        <div className="relative w-full bg-[#060a14] border border-slate-800 rounded-xl overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            onPointerDown={handlePointerMove}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoverPos(null)}
            onClick={handleSvgClick}
            className="w-full h-auto block cursor-crosshair select-none touch-none"
          >
            <defs>
              <clipPath id="skewt-plot-clip">
                <rect x={PLOT_LEFT} y={PLOT_TOP} width={PLOT_W} height={PLOT_H} />
              </clipPath>
            </defs>

            {/* Plot Background */}
            <rect
              x={PLOT_LEFT}
              y={PLOT_TOP}
              width={PLOT_W}
              height={PLOT_H}
              fill="#050912"
              stroke="#1e293b"
              strokeWidth="1"
            />

            {/* ── CLIPPED THERMODYNAMIC REFERENCE LINES ── */}
            <g clipPath="url(#skewt-plot-clip)">
              
              {/* Dry Adiabats (θ) */}
              {layers.dryAdiabats &&
                gridLines.dryAdiabats.map((da) => (
                  <polyline
                    key={`da-${da.thetaC}`}
                    points={da.points}
                    fill="none"
                    stroke="rgba(245, 158, 11, 0.16)"
                    strokeWidth="1"
                  />
                ))}

              {/* Moist Adiabats (θe) */}
              {layers.moistAdiabats &&
                gridLines.moistAdiabats.map((ma) => (
                  <polyline
                    key={`ma-${ma.tStart}`}
                    points={ma.points}
                    fill="none"
                    stroke="rgba(16, 185, 129, 0.18)"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                  />
                ))}

              {/* Saturation Mixing Ratio Lines (w) */}
              {layers.mixingRatios &&
                gridLines.mixingLines.map((ml) => (
                  <g key={`mix-${ml.w}`}>
                    <line
                      x1={ml.x1}
                      y1={ml.y1}
                      x2={ml.x2}
                      y2={ml.y2}
                      stroke="rgba(45, 212, 191, 0.22)"
                      strokeWidth="1"
                      strokeDasharray="2 4"
                    />
                    <text
                      x={ml.x2 + 2}
                      y={ml.y2 + 10}
                      fill="rgba(45, 212, 191, 0.65)"
                      fontSize="8"
                      fontFamily="JetBrains Mono"
                    >
                      {ml.w}g
                    </text>
                  </g>
                ))}

              {/* Skewed 45° Isotherms */}
              {gridLines.isotherms.map((t) => {
                const x1 = tempPressureToX(t, P_MAX);
                const y1 = pressureToY(P_MAX);
                const x2 = tempPressureToX(t, P_MIN);
                const y2 = pressureToY(P_MIN);
                const isZero = t === 0;
                const isDendritic = t === -10 || t === -20;
                return (
                  <line
                    key={`iso-${t}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={
                      isZero
                        ? 'rgba(56, 189, 248, 0.55)'
                        : isDendritic
                        ? 'rgba(99, 102, 241, 0.30)'
                        : 'rgba(148, 163, 184, 0.14)'
                    }
                    strokeWidth={isZero ? 1.5 : 1}
                    strokeDasharray={isZero ? '5 3' : undefined}
                  />
                );
              })}

              {/* Logarithmic Isobars */}
              {gridLines.pressures.map((p) => {
                const y = pressureToY(p);
                return (
                  <line
                    key={`p-${p}`}
                    x1={PLOT_LEFT}
                    y1={y}
                    x2={PLOT_RIGHT}
                    y2={y}
                    stroke="rgba(148, 163, 184, 0.16)"
                    strokeWidth="1"
                  />
                );
              })}

              {/* Shaded CAPE Positive Buoyancy Area */}
              {layers.parcelPath && capePolygon && (
                <polygon
                  points={capePolygon}
                  fill="rgba(244, 63, 94, 0.22)"
                  stroke="rgba(244, 63, 94, 0.45)"
                  strokeWidth="0.75"
                />
              )}

              {/* Shaded CIN Negative Buoyancy Area */}
              {layers.parcelPath && cinPolygon && (
                <polygon
                  points={cinPolygon}
                  fill="rgba(59, 130, 246, 0.20)"
                  stroke="rgba(59, 130, 246, 0.4)"
                  strokeWidth="0.75"
                />
              )}

              {/* Secondary Mixed-Layer Comparison Parcel Ascent Curve */}
              {layers.parcelPath && secondaryMlAnalysis && secondaryMlLine && (
                <polyline
                  points={secondaryMlLine}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="1.6"
                  strokeDasharray="3 3"
                  opacity="0.82"
                />
              )}

              {/* Surface / Elevated Parcel Ascent Curve */}
              {layers.parcelPath && parcelLine && (
                <polyline
                  points={parcelLine}
                  fill="none"
                  stroke="#06b6d4"
                  strokeWidth="2.2"
                  strokeDasharray="6 3"
                />
              )}

              {/* Parcel Launch Origin Dot */}
              {layers.parcelPath && parcelAnalysis.parcelPoints.length > 0 && (
                <g>
                  <circle
                    cx={tempPressureToX(parcelAnalysis.launchT, parcelAnalysis.launchP)}
                    cy={pressureToY(parcelAnalysis.launchP)}
                    r={4.5}
                    fill="#22d3ee"
                    stroke="#050912"
                    strokeWidth="1.5"
                  />
                  <text
                    x={tempPressureToX(parcelAnalysis.launchT, parcelAnalysis.launchP) + 8}
                    y={pressureToY(parcelAnalysis.launchP) - 4}
                    fill="#67e8f9"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono"
                    fontWeight="bold"
                  >
                    {parcelLiftMode} {parcelAnalysis.launchP} hPa
                  </text>
                </g>
              )}

              {/* LCL, LFC & EL Marker Badges inside Plot */}
              {layers.parcelPath && parcelAnalysis.lclP && (
                <g>
                  <line
                    x1={tempPressureToX(parcelAnalysis.lclT, parcelAnalysis.lclP) - 18}
                    y1={pressureToY(parcelAnalysis.lclP)}
                    x2={tempPressureToX(parcelAnalysis.lclT, parcelAnalysis.lclP) + 18}
                    y2={pressureToY(parcelAnalysis.lclP)}
                    stroke="#06b6d4"
                    strokeWidth="1.5"
                  />
                  <text
                    x={tempPressureToX(parcelAnalysis.lclT, parcelAnalysis.lclP) + 22}
                    y={pressureToY(parcelAnalysis.lclP) + 3}
                    fill="#22d3ee"
                    fontSize="9"
                    fontFamily="JetBrains Mono"
                    fontWeight="bold"
                  >
                    LCL {parcelAnalysis.lclP} hPa
                  </text>
                </g>
              )}

              {layers.parcelPath && parcelAnalysis.lfcP && (
                <g>
                  <line
                    x1={PLOT_LEFT}
                    y1={pressureToY(parcelAnalysis.lfcP)}
                    x2={PLOT_RIGHT}
                    y2={pressureToY(parcelAnalysis.lfcP)}
                    stroke="rgba(244, 63, 94, 0.35)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={PLOT_LEFT + 8}
                    y={pressureToY(parcelAnalysis.lfcP) - 4}
                    fill="#fb7185"
                    fontSize="9"
                    fontFamily="JetBrains Mono"
                  >
                    LFC {parcelAnalysis.lfcP} hPa
                  </text>
                </g>
              )}

              {layers.parcelPath && parcelAnalysis.elP && (
                <g>
                  <line
                    x1={PLOT_LEFT}
                    y1={pressureToY(parcelAnalysis.elP)}
                    x2={PLOT_RIGHT}
                    y2={pressureToY(parcelAnalysis.elP)}
                    stroke="rgba(251, 191, 36, 0.42)"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={PLOT_LEFT + 8}
                    y={pressureToY(parcelAnalysis.elP) - 4}
                    fill="#fbbf24"
                    fontSize="9"
                    fontFamily="JetBrains Mono"
                  >
                    EL {parcelAnalysis.elP} hPa ({Math.round(parcelAnalysis.elM / 100) / 10} km)
                  </text>
                </g>
              )}

              {/* Environmental Dew Point Curve (Td) */}
              <polyline
                points={dewLine}
                fill="none"
                stroke="#10b981"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Environmental Temperature Curve (T) */}
              <polyline
                points={tempLine}
                fill="none"
                stroke="#f43f5e"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Data Points on T & Td Curves (Highlight hovered, selected, or custom launch level) */}
              {sortedLevels.map((lvl) => {
                const tVal = lvl.tempC;
                const tdVal = lvl.dewPointC;
                const y = pressureToY(lvl.pressureHpa);
                const xT = tempPressureToX(tVal, lvl.pressureHpa);
                const xTd = tempPressureToX(tdVal, lvl.pressureHpa);
                const isSelected = selectedLevelPressure === lvl.pressureHpa;

                return (
                  <g
                    key={`node-${lvl.pressureHpa}`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedLevelPressure(isSelected ? null : lvl.pressureHpa);
                      if (lvl.pressureHpa >= 500) {
                        setCustomLaunchP(lvl.pressureHpa);
                        setParcelLiftMode('CUSTOM');
                      }
                    }}
                  >
                    <circle
                      cx={xT}
                      cy={y}
                      r={isSelected ? 5 : 3}
                      fill={isSelected ? '#ffffff' : '#f43f5e'}
                      stroke="#050912"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx={xTd}
                      cy={y}
                      r={isSelected ? 5 : 3}
                      fill={isSelected ? '#ffffff' : '#10b981'}
                      stroke="#050912"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}

              {/* Selected Level Highlight Line */}
              {selectedLevelData && (
                <line
                  x1={PLOT_LEFT}
                  y1={pressureToY(selectedLevelData.pressureHpa)}
                  x2={PLOT_RIGHT}
                  y2={pressureToY(selectedLevelData.pressureHpa)}
                  stroke="#facc15"
                  strokeWidth="1.2"
                  strokeDasharray="4 2"
                />
              )}

              {/* Interactive Live Pointer Crosshair + Parcel Buoyancy ΔT Tie-Line */}
              {hoverPos && (
                <g pointerEvents="none">
                  <line
                    x1={PLOT_LEFT}
                    y1={hoverPos.y}
                    x2={PLOT_RIGHT}
                    y2={hoverPos.y}
                    stroke="rgba(34, 211, 238, 0.45)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={hoverPos.x}
                    y1={PLOT_TOP}
                    x2={hoverPos.x}
                    y2={PLOT_BOTTOM}
                    stroke="rgba(34, 211, 238, 0.45)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  {hoveredTelemetry && hoveredTelemetry.tParcel !== null && layers.parcelPath && (
                    (() => {
                      const xEnv = tempPressureToX(hoveredTelemetry.tEnv, hoverPos.pressureHpa);
                      const xPar = tempPressureToX(hoveredTelemetry.tParcel, hoverPos.pressureHpa);
                      const isPos = (hoveredTelemetry.buoyancyDeltaC ?? 0) > 0;
                      const col = isPos ? '#fb7185' : '#38bdf8';
                      const midX = (xEnv + xPar) / 2;
                      return (
                        <g>
                          <line
                            x1={xEnv}
                            y1={hoverPos.y}
                            x2={xPar}
                            y2={hoverPos.y}
                            stroke={col}
                            strokeWidth="2.4"
                          />
                          <circle cx={xEnv} cy={hoverPos.y} r={3.5} fill="#f43f5e" stroke="#ffffff" strokeWidth="1" />
                          <circle cx={xPar} cy={hoverPos.y} r={3.8} fill="#22d3ee" stroke="#ffffff" strokeWidth="1" />
                          <rect
                            x={Math.min(PLOT_RIGHT - 56, Math.max(PLOT_LEFT + 4, midX - 24))}
                            y={Math.max(PLOT_TOP + 4, hoverPos.y - 18)}
                            width={52}
                            height={13}
                            rx={3}
                            fill="rgba(6, 10, 20, 0.92)"
                            stroke={col}
                            strokeWidth="0.7"
                          />
                          <text
                            x={Math.min(PLOT_RIGHT - 30, Math.max(PLOT_LEFT + 30, midX + 2))}
                            y={Math.max(PLOT_TOP + 13, hoverPos.y - 9)}
                            fill={col}
                            fontSize="8.5"
                            fontFamily="JetBrains Mono"
                            fontWeight="bold"
                            textAnchor="middle"
                          >
                            ΔT {hoveredTelemetry.buoyancyDeltaC! >= 0 ? '+' : ''}{hoveredTelemetry.buoyancyDeltaC}°C
                          </text>
                        </g>
                      );
                    })()
                  )}
                </g>
              )}
            </g>

            {/* ── LEFT AXIS: PRESSURE ISOBAR LABELS (hPa) ── */}
            {gridLines.pressures.map((p) => {
              const y = pressureToY(p);
              return (
                <text
                  key={`plbl-${p}`}
                  x={PLOT_LEFT - 7}
                  y={y + 3}
                  fill="#94a3b8"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono"
                  textAnchor="end"
                >
                  {p}
                </text>
              );
            })}
            <text
              x={14}
              y={PLOT_TOP + PLOT_H / 2}
              fill="#64748b"
              fontSize="9"
              fontFamily="JetBrains Mono"
              textAnchor="middle"
              transform={`rotate(-90 14 ${PLOT_TOP + PLOT_H / 2})`}
            >
              PRESSURE (hPa / mb)
            </text>

            {/* ── BOTTOM AXIS: ISOTHERM LABELS (°C) ── */}
            {[-40, -30, -20, -10, 0, 10, 20, 30, 40].map((t) => {
              const x = tempPressureToX(t, P_MAX);
              if (x < PLOT_LEFT || x > PLOT_RIGHT) return null;
              return (
                <text
                  key={`tlbl-${t}`}
                  x={x}
                  y={PLOT_BOTTOM + 16}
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
            <text
              x={PLOT_LEFT + PLOT_W / 2}
              y={SVG_H - 6}
              fill="#64748b"
              fontSize="9"
              fontFamily="JetBrains Mono"
              textAnchor="middle"
            >
              TEMPERATURE (°C) — 45° SKEWED ISOTHERMS
            </text>

            {/* ── RIGHT STAFF: METEOROLOGICAL WIND BARBS ── */}
            {layers.windBarbs && (
              <g>
                <line
                  x1={PLOT_RIGHT + 36}
                  y1={PLOT_TOP}
                  x2={PLOT_RIGHT + 36}
                  y2={PLOT_BOTTOM}
                  stroke="rgba(51, 65, 85, 0.8)"
                  strokeWidth="1"
                />
                <text
                  x={PLOT_RIGHT + 36}
                  y={12}
                  fill="#94a3b8"
                  fontSize="8.5"
                  fontFamily="JetBrains Mono"
                  textAnchor="middle"
                >
                  WIND (kt)
                </text>

                {sortedLevels.map((lvl) => {
                  const y = pressureToY(lvl.pressureHpa);
                  const spd = lvl.windSpeedKt;
                  const dir = lvl.windDirectionDeg;
                  const pennants = Math.floor(spd / 50);
                  const fullBarbs = Math.floor((spd % 50) / 10);
                  const halfBarb = spd % 10 >= 5 ? 1 : 0;

                  // Draw staff extending outward in meteorological FROM direction (0° = North = -90° SVG angle)
                  return (
                    <g key={`wb-${lvl.pressureHpa}`} transform={`translate(${PLOT_RIGHT + 36}, ${y})`}>
                      <circle cx={0} cy={0} r={2} fill="#38bdf8" />
                      <g transform={`rotate(${dir})`}>
                        <line x1={0} y1={0} x2={0} y2={-22} stroke="#cbd5e1" strokeWidth="1.2" />
                        {/* 50-kt Pennant */}
                        {Array.from({ length: pennants }).map((_, i) => (
                          <polygon
                            key={`pen-${i}`}
                            points={`0,${-22 + i * 5} 7,${-19 + i * 5} 0,${-17 + i * 5}`}
                            fill="#38bdf8"
                          />
                        ))}
                        {/* 10-kt Full Barbs */}
                        {Array.from({ length: fullBarbs }).map((_, i) => {
                          const yPos = -22 + pennants * 6 + i * 3.5;
                          return (
                            <line
                              key={`fb-${i}`}
                              x1={0}
                              y1={yPos}
                              x2={7}
                              y2={yPos - 2}
                              stroke="#cbd5e1"
                              strokeWidth="1.2"
                            />
                          );
                        })}
                        {/* 5-kt Half Barb */}
                        {halfBarb === 1 && (
                          <line
                            x1={0}
                            y1={-22 + pennants * 6 + fullBarbs * 3.5}
                            x2={4}
                            y2={-23 + pennants * 6 + fullBarbs * 3.5}
                            stroke="#cbd5e1"
                            strokeWidth="1.2"
                          />
                        )}
                      </g>
                      <text
                        x={24}
                        y={3}
                        fill="#94a3b8"
                        fontSize="8"
                        fontFamily="JetBrains Mono"
                      >
                        {spd}kt
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
          </svg>

          {/* ── FLOATING IN-DIAGRAM CAPE & CONVECTIVE TELEMETRY OVERLAY HUD (sm+) ── */}
          {layers.capeOverlay && (
            <div className="hidden sm:block pointer-events-none absolute top-3 left-[64px] bg-[#060a14]/90 border border-slate-700/80 rounded-lg px-2.5 py-2 text-[10px] font-mono backdrop-blur-xs shadow-lg space-y-1.5 min-w-[218px] tabular-nums">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1">
                <span className="text-cyan-300 font-bold uppercase tracking-wider">
                  {parcelLiftMode} Parcel Telemetry
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                    capeTelemetryStats.capeClass === 'EXTREME' || capeTelemetryStats.capeClass === 'STRONG'
                      ? 'bg-rose-950/90 text-rose-300 border border-rose-500/50'
                      : capeTelemetryStats.capeClass === 'MODERATE'
                      ? 'bg-amber-950/90 text-amber-300 border border-amber-500/50'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {capeTelemetryStats.capeClass}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                <div>
                  <span className="text-slate-400 block text-[9px]">CAPE</span>
                  <strong className="text-rose-300 text-xs">{parcelAnalysis.capeJkg} J/kg</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[9px]">CIN</span>
                  <strong className="text-sky-300 text-xs">{parcelAnalysis.cinJkg} J/kg</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[9px]">0–3km CAPE</span>
                  <strong className="text-amber-300">{parcelAnalysis.cape03KmJkg} J/kg</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[9px]">Max Updraft w</span>
                  <strong className="text-cyan-300">{capeTelemetryStats.wMaxMs} m/s</strong>
                </div>
              </div>

              <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[9px] text-slate-300">
                <span>
                  LCL {parcelAnalysis.lclP} · LFC {parcelAnalysis.lfcP ?? '—'} · EL {parcelAnalysis.elP ?? '—'}
                </span>
                <span className="text-rose-300 font-semibold">
                  ΔTmax +{capeTelemetryStats.maxBuoyancyC}°C
                </span>
              </div>
            </div>
          )}

          {/* ── LIVE CROSSHAIR TELEMETRY HUD OVERLAY ── */}
          {hoveredTelemetry && (
            <div className="bg-[#090f1e]/95 border-t border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-cyan-400 font-bold flex items-center gap-1 tabular-nums">
                  <Crosshair className="w-3.5 h-3.5" />
                  {hoveredTelemetry.pressureHpa} hPa · {hoveredTelemetry.altM.toLocaleString()} m
                </span>
                <span className="text-slate-600">|</span>
                <span className="text-rose-400 tabular-nums">
                  T: <strong>{formatTemp(hoveredTelemetry.tEnv, unit)}</strong>
                </span>
                <span className="text-emerald-400 tabular-nums">
                  Td: <strong>{formatTemp(hoveredTelemetry.tdEnv, unit)}</strong>
                </span>
                {hoveredTelemetry.tParcel !== null && (
                  <span className="text-cyan-300 tabular-nums">
                    Parcel: <strong>{formatTemp(hoveredTelemetry.tParcel, unit)}</strong>{' '}
                    <span
                      className={`font-bold ${
                        (hoveredTelemetry.buoyancyDeltaC ?? 0) > 0 ? 'text-rose-300' : 'text-sky-300'
                      }`}
                    >
                      (ΔT {hoveredTelemetry.buoyancyDeltaC! >= 0 ? '+' : ''}
                      {hoveredTelemetry.buoyancyDeltaC}°C)
                    </span>
                  </span>
                )}
                <span className="text-cyan-300 tabular-nums">
                  RH: <strong>{hoveredTelemetry.rh}%</strong>
                </span>
                <span className="text-amber-300 tabular-nums">
                  θ: <strong>{hoveredTelemetry.thetaK} K</strong>
                </span>
                <span className="text-teal-300 tabular-nums">
                  w: <strong>{hoveredTelemetry.mixingGkg} g/kg</strong>
                </span>
              </div>
              <div className="text-slate-400 tabular-nums">
                Wind: <strong className="text-white">{hoveredTelemetry.windKt} kt @ {hoveredTelemetry.windDir}°</strong>
              </div>
            </div>
          )}
        </div>

        {/* ── TIME-SERIES DIURNAL BOUNDARY LAYER EVOLUTION ANIMATION CONTROLS ── */}
        <div className="bg-[#060a14] border border-slate-800/90 p-3 rounded-xl flex flex-wrap items-center justify-between gap-3 font-mono text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsDiurnalPlaying(!isDiurnalPlaying)}
              className={`px-3 py-1 rounded font-bold transition-colors flex items-center gap-1.5 ${
                isDiurnalPlaying ? 'bg-amber-600 hover:bg-amber-500 text-white' : 'bg-cyan-600 hover:bg-cyan-500 text-white'
              }`}
            >
              <span>{isDiurnalPlaying ? 'Pause Diurnal Animation' : 'Play Diurnal Loop'}</span>
            </button>
            <span className="text-slate-400 text-[11px]">
              Time: <strong className="text-white">{diurnalHour}:00 UTC</strong> {diurnalHour === 15 ? '(Peak Solar Heating)' : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[6, 9, 12, 15, 18].map((hr) => (
              <button
                key={hr}
                type="button"
                onClick={() => {
                  setDiurnalHour(hr);
                  setIsDiurnalPlaying(false);
                  const deltas: Record<number, { t: number; td: number }> = {
                    6: { t: -2.0, td: 0.5 },
                    9: { t: 0.0, td: 0.0 },
                    12: { t: 2.2, td: -0.5 },
                    15: { t: 4.5, td: -1.2 },
                    18: { t: 2.0, td: 0.0 },
                  };
                  const d = deltas[hr] || { t: 0, td: 0 };
                  setSurfaceTempDelta(d.t);
                  setSurfaceDewDelta(d.td);
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  diurnalHour === hr ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {hr}:00 UTC
              </button>
            ))}
          </div>
        </div>

        {/* ── INTERACTIVE PARCEL LIFT & THERMODYNAMIC PROFILE GENERATOR CONTROLS ── */}
        <div className="bg-[#060a14] border border-slate-800/90 p-3.5 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              <div>
                <div className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                  Interactive Thermodynamic Profile &amp; Parcel Generator
                </div>
                <div className="text-[11px] text-slate-400">
                  Perturb boundary-layer heat, moisture, mid-level lapse rate, thermal cap, or parcel lift level
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setRegimePreset('observed');
                setParcelLiftMode('SB');
                setCustomLaunchP(850);
                setSurfaceTempDelta(0);
                setSurfaceDewDelta(0);
                setMidLapseDelta(0);
                setCapStrengthDelta(0);
                setSelectedLevelPressure(null);
              }}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-mono flex items-center gap-1.5 transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>Reset Generator</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-slate-400 flex items-center gap-1">
                  <Thermometer className="w-3 h-3 text-rose-400" /> Surface ΔT
                </span>
                <span className="text-rose-400 font-bold tabular-nums">
                  {surfaceTempDelta >= 0 ? `+${surfaceTempDelta}` : surfaceTempDelta}°C
                </span>
              </div>
              <input
                type="range"
                min={-6}
                max={8}
                step={0.5}
                value={surfaceTempDelta}
                onChange={(e) => setSurfaceTempDelta(parseFloat(e.target.value))}
                className="w-full accent-rose-500 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-slate-400 flex items-center gap-1">
                  <Droplets className="w-3 h-3 text-emerald-400" /> Moisture ΔTd
                </span>
                <span className="text-emerald-400 font-bold tabular-nums">
                  {surfaceDewDelta >= 0 ? `+${surfaceDewDelta}` : surfaceDewDelta}°C
                </span>
              </div>
              <input
                type="range"
                min={-6}
                max={6}
                step={0.5}
                value={surfaceDewDelta}
                onChange={(e) => setSurfaceDewDelta(parseFloat(e.target.value))}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-slate-400 flex items-center gap-1">
                  <Layers className="w-3 h-3 text-amber-400" /> Mid Lapse
                </span>
                <span className="text-amber-300 font-bold tabular-nums">
                  {midLapseDelta >= 0 ? `+${midLapseDelta}` : midLapseDelta} °C/km
                </span>
              </div>
              <input
                type="range"
                min={-1.5}
                max={2.5}
                step={0.25}
                value={midLapseDelta}
                onChange={(e) => setMidLapseDelta(parseFloat(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-slate-400 flex items-center gap-1">
                  <ArrowUpCircle className="w-3 h-3 text-cyan-400" />
                  {parcelLiftMode === 'CUSTOM' ? 'Launch Level' : 'Thermal Cap'}
                </span>
                <span className="text-cyan-300 font-bold tabular-nums">
                  {parcelLiftMode === 'CUSTOM'
                    ? `${customLaunchP} hPa`
                    : `${capStrengthDelta >= 0 ? `+${capStrengthDelta}` : capStrengthDelta}°C`}
                </span>
              </div>
              {parcelLiftMode === 'CUSTOM' ? (
                <input
                  type="range"
                  min={500}
                  max={sortedLevels[0]?.pressureHpa ?? 1010}
                  step={10}
                  value={customLaunchP}
                  onChange={(e) => setCustomLaunchP(parseInt(e.target.value, 10))}
                  className="w-full accent-cyan-500 cursor-pointer"
                />
              ) : (
                <input
                  type="range"
                  min={-3}
                  max={5}
                  step={0.5}
                  value={capStrengthDelta}
                  onChange={(e) => setCapStrengthDelta(parseFloat(e.target.value))}
                  className="w-full accent-cyan-500 cursor-pointer"
                />
              )}
            </div>
          </div>
        </div>

      </div>

      {/* ── RIGHT PANEL: INDICES, HODOGRAPH & RADIOSONDE TABLE (4 cols) ── */}
      <div className="xl:col-span-4 bg-[#0b1324] border border-slate-800/90 p-4 rounded-xl flex flex-col gap-4">
        
        {/* Sub-Panel Tab Selector */}
        <div className="grid grid-cols-3 gap-1 bg-[#060a14] border border-slate-800 p-1 rounded-lg text-xs font-mono">
          <button
            type="button"
            onClick={() => setRightPanelTab('indices')}
            className={`py-1.5 rounded text-center transition-colors ${
              rightPanelTab === 'indices'
                ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Indices
          </button>
          <button
            type="button"
            onClick={() => setRightPanelTab('hodograph')}
            className={`py-1.5 rounded text-center transition-colors ${
              rightPanelTab === 'hodograph'
                ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Hodograph
          </button>
          <button
            type="button"
            onClick={() => setRightPanelTab('levels')}
            className={`py-1.5 rounded text-center transition-colors ${
              rightPanelTab === 'levels'
                ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Levels ({sortedLevels.length})
          </button>
        </div>

        {/* ── TAB 1: LIVE THERMODYNAMIC STABILITY INDICES ── */}
        {rightPanelTab === 'indices' && (
          <div className="space-y-3 font-mono text-xs flex-1">
            <div className="bg-[#060a14] p-3.5 rounded-xl border border-slate-800 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-slate-400 text-[11px] uppercase">
                  {parcelLiftMode === 'ML'
                    ? 'Mixed-Layer CAPE (MLCAPE)'
                    : parcelLiftMode === 'MU'
                    ? 'Most-Unstable CAPE (MUCAPE)'
                    : parcelLiftMode === 'CUSTOM'
                    ? `Lifted CAPE (${parcelAnalysis.launchP} hPa)`
                    : 'Surface-Based CAPE (SBCAPE)'}
                </span>
                <span className={`font-bold text-base tabular-nums ${parcelAnalysis.capeJkg > 1500 ? 'text-rose-400' : parcelAnalysis.capeJkg > 500 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {parcelAnalysis.capeJkg} J/kg
                </span>
              </div>
              <p className="text-[11px] font-sans text-slate-400">
                {parcelAnalysis.capeJkg > 2000
                  ? 'Extreme instability · Severe thunderstorm & large hail potential'
                  : parcelAnalysis.capeJkg > 1000
                  ? 'Moderate convective energy · Afternoon thunderstorm growth likely'
                  : parcelAnalysis.capeJkg > 300
                  ? 'Marginal buoyancy · Isolated convective showers possible'
                  : 'Stable boundary layer · Minimal deep convective buoyancy'}
              </p>
            </div>

            <div className="bg-[#060a14] p-3.5 rounded-xl border border-slate-800 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-slate-400 text-[11px] uppercase">Convective Inhibition (CIN)</span>
                <span className="text-cyan-400 font-bold text-base tabular-nums">
                  {parcelAnalysis.cinJkg} J/kg
                </span>
              </div>
              <p className="text-[11px] font-sans text-slate-400">
                {Math.abs(parcelAnalysis.cinJkg) < 35
                  ? 'Weak capping inversion · Easily breached by diurnal heating'
                  : 'Stronger thermal cap · Requires frontal or orographic lift'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-[#060a14] p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase">0–3 km CAPE</span>
                <strong className={`text-lg font-bold tabular-nums mt-0.5 block ${parcelAnalysis.cape03KmJkg >= 120 ? 'text-amber-400' : 'text-cyan-300'}`}>
                  {parcelAnalysis.cape03KmJkg} J/kg
                </strong>
              </div>

              <div className="bg-[#060a14] p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase">Downdraft CAPE</span>
                <strong className={`text-lg font-bold tabular-nums mt-0.5 block ${parcelAnalysis.dcapeJkg >= 900 ? 'text-rose-400' : parcelAnalysis.dcapeJkg >= 500 ? 'text-amber-300' : 'text-emerald-400'}`}>
                  {parcelAnalysis.dcapeJkg} J/kg
                </strong>
              </div>

              <div className="bg-[#060a14] p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase">Lifted Index (LI)</span>
                <strong className={`text-lg font-bold tabular-nums mt-0.5 block ${parcelAnalysis.liftedIndexC <= -4 ? 'text-rose-400' : parcelAnalysis.liftedIndexC < 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {parcelAnalysis.liftedIndexC}°C
                </strong>
              </div>

              <div className="bg-[#060a14] p-3 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase">Precipitable Water</span>
                <strong className="text-lg font-bold text-cyan-400 tabular-nums mt-0.5 block">
                  {sounding.precipitableWaterMm} mm
                </strong>
              </div>
            </div>

            <div className="bg-[#060a14] p-3.5 rounded-xl border border-slate-800 space-y-2 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-400">Parcel Origin ({parcelLiftMode}):</span>
                <strong className="text-cyan-300 tabular-nums">
                  {parcelAnalysis.launchP} hPa ({formatTemp(parcelAnalysis.launchT, unit)} / {formatTemp(parcelAnalysis.launchTd, unit)})
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Lifting Condensation (LCL):</span>
                <strong className="text-cyan-300 tabular-nums">
                  {parcelAnalysis.lclP} hPa ({parcelAnalysis.lclM} m)
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Level of Free Convection (LFC):</span>
                <strong className="text-rose-300 tabular-nums">
                  {parcelAnalysis.lfcP ? `${parcelAnalysis.lfcP} hPa (${parcelAnalysis.lfcM} m)` : 'None'}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Equilibrium Level (EL):</span>
                <strong className="text-amber-300 tabular-nums">
                  {parcelAnalysis.elP ? `${parcelAnalysis.elP} hPa (${parcelAnalysis.elM} m)` : 'N/A'}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">0–6 km Deep Bulk Shear:</span>
                <strong className="text-white tabular-nums">{hodographMetrics.bulkShear06Kt} kt</strong>
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 2: POLAR WIND HODOGRAPH & SHEAR ANALYSIS ── */}
        {rightPanelTab === 'hodograph' && (
          <div className="space-y-3 flex-1 flex flex-col">
            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3 flex flex-col items-center">
              <div className="w-full flex items-center justify-between text-[11px] font-mono text-slate-400 mb-2">
                <span className="flex items-center gap-1 text-cyan-400 font-semibold">
                  <Compass className="w-3.5 h-3.5" /> Polar Wind Hodograph
                </span>
                <span>Rings: 20 / 40 / 60 / 80 kt</span>
              </div>

              <svg viewBox="0 0 260 260" className="w-full max-w-[260px] h-auto">
                {/* Polar Velocity Rings */}
                {[20, 40, 60, 80].map((kt) => {
                  const r = (kt / 85) * 115;
                  return (
                    <g key={`ring-${kt}`}>
                      <circle
                        cx={130}
                        cy={130}
                        r={r}
                        fill="none"
                        stroke="rgba(51, 65, 85, 0.55)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={132}
                        y={130 - r + 9}
                        fill="#64748b"
                        fontSize="8"
                        fontFamily="JetBrains Mono"
                      >
                        {kt}
                      </text>
                    </g>
                  );
                })}
                {/* Cross Axes */}
                <line x1={15} y1={130} x2={245} y2={130} stroke="rgba(51, 65, 85, 0.6)" strokeWidth="1" />
                <line x1={130} y1={15} x2={130} y2={245} stroke="rgba(51, 65, 85, 0.6)" strokeWidth="1" />

                {/* 0–3 km SRH Swept Area Polygon */}
                <polygon
                  points={[
                    `${(130 + (hodographMetrics.bunkersRight.uKt / 85) * 115).toFixed(1)},${(130 - (hodographMetrics.bunkersRight.vKt / 85) * 115).toFixed(1)}`,
                    ...hodographMetrics.vectors
                      .filter((v) => v.heightM <= 3400)
                      .map((vec) => `${(130 + (vec.u / 85) * 115).toFixed(1)},${(130 - (vec.v / 85) * 115).toFixed(1)}`),
                  ].join(' ')}
                  fill="rgba(244, 63, 94, 0.22)"
                  stroke="rgba(244, 63, 94, 0.45)"
                  strokeWidth="1"
                />

                {/* Hodograph Trace */}
                <polyline
                  points={hodographMetrics.vectors
                    .map((vec) => {
                      const x = 130 + (vec.u / 85) * 115;
                      const y = 130 - (vec.v / 85) * 115;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill="none"
                  stroke="#06b6d4"
                  strokeWidth="2.2"
                />

                {/* Bunkers Right & Left Mover Markers */}
                <circle
                  cx={130 + (hodographMetrics.bunkersRight.uKt / 85) * 115}
                  cy={130 - (hodographMetrics.bunkersRight.vKt / 85) * 115}
                  r={4.2}
                  fill="#f43f5e"
                  stroke="#ffffff"
                  strokeWidth="1.2"
                />
                <text
                  x={130 + (hodographMetrics.bunkersRight.uKt / 85) * 115 + 5}
                  y={130 - (hodographMetrics.bunkersRight.vKt / 85) * 115 + 3}
                  fill="#fda4af"
                  fontSize="7.5"
                  fontFamily="JetBrains Mono"
                  fontWeight="700"
                >
                  RM
                </text>
                <circle
                  cx={130 + (hodographMetrics.bunkersLeft.uKt / 85) * 115}
                  cy={130 - (hodographMetrics.bunkersLeft.vKt / 85) * 115}
                  r={3.5}
                  fill="#38bdf8"
                  stroke="#ffffff"
                  strokeWidth="1"
                />
                <text
                  x={130 + (hodographMetrics.bunkersLeft.uKt / 85) * 115 + 5}
                  y={130 - (hodographMetrics.bunkersLeft.vKt / 85) * 115 + 3}
                  fill="#7dd3fc"
                  fontSize="7.5"
                  fontFamily="JetBrains Mono"
                  fontWeight="700"
                >
                  LM
                </text>

                {/* Altitude Colored Nodes */}
                {hodographMetrics.vectors.map((vec, i) => {
                  const x = 130 + (vec.u / 85) * 115;
                  const y = 130 - (vec.v / 85) * 115;
                  const color =
                    vec.heightM < 3000
                      ? '#f43f5e'
                      : vec.heightM < 6000
                      ? '#f59e0b'
                      : vec.heightM < 10000
                      ? '#10b981'
                      : '#38bdf8';
                  return (
                    <g key={`hodo-${vec.pressureHpa}`}>
                      <circle cx={x} cy={y} r={3.5} fill={color} stroke="#060a14" strokeWidth="1" />
                      {i % 2 === 0 && (
                        <text
                          x={x + 5}
                          y={y - 3}
                          fill="#cbd5e1"
                          fontSize="7.5"
                          fontFamily="JetBrains Mono"
                        >
                          {Math.round(vec.heightM / 1000)}km
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              <div className="flex items-center justify-center gap-3 text-[10px] font-mono text-slate-400 mt-2">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> 0–3km</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> 3–6km</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> 6–10km</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-400" /> Jet</span>
              </div>
            </div>

            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-400">0–3 km Low-Level Shear:</span>
                <strong className="text-rose-400 tabular-nums">{hodographMetrics.bulkShear03Kt} kt</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">0–6 km Deep-Layer Shear:</span>
                <strong className="text-amber-400 tabular-nums">{hodographMetrics.bulkShear06Kt} kt</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Bunkers Right-Mover:</span>
                <strong className="text-cyan-300 tabular-nums">
                  {hodographMetrics.bunkersRight.dirDeg}° / {hodographMetrics.bunkersRight.spdKt} kt
                </strong>
              </div>
              <div className="text-[11px] font-sans text-slate-400 pt-1 border-t border-slate-800/80">
                {hodographMetrics.bulkShear06Kt >= 35
                  ? 'Strong vertical wind shear favors organized multicell clusters and supercell rotation.'
                  : 'Moderate wind shear supports pulse thunderstorms and localized outflow boundaries.'}
              </div>
            </div>

            {/* Interactive Hodograph Shear Layer Breakdown Tool */}
            <div className="bg-[#060a14] border border-cyan-500/40 rounded-xl p-3 space-y-2.5 text-xs font-mono">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                <span className="text-cyan-300 font-bold uppercase tracking-wider flex items-center gap-1">
                  <Activity className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Shear Layer Breakdown &amp; Helicity</span>
                </span>
                <span className="text-[10px] text-amber-300">SCP: {hodographMetrics.scp} · STP: {hodographMetrics.stp}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px] tabular-nums">
                <div className="bg-[#090f1e] border border-slate-800 rounded-lg p-1.5">
                  <div className="text-slate-400">0–1 km Low-Level</div>
                  <div className="text-rose-400 font-bold text-sm">{hodographMetrics.shear01Kt} kt</div>
                </div>
                <div className="bg-[#090f1e] border border-slate-800 rounded-lg p-1.5">
                  <div className="text-slate-400">1–3 km Inflow</div>
                  <div className="text-amber-400 font-bold text-sm">{hodographMetrics.shear13Kt} kt</div>
                </div>
                <div className="bg-[#090f1e] border border-slate-800 rounded-lg p-1.5">
                  <div className="text-slate-400">3–6 km Mid-Level</div>
                  <div className="text-emerald-400 font-bold text-sm">{hodographMetrics.shear36Kt} kt</div>
                </div>
                <div className="bg-[#090f1e] border border-slate-800 rounded-lg p-1.5">
                  <div className="text-slate-400">6–9 km Upper</div>
                  <div className="text-sky-300 font-bold text-sm">{hodographMetrics.shear69Kt} kt</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 tabular-nums text-[11px]">
                <div className="bg-[#090f1e] border border-slate-800 rounded-lg p-2 flex items-center justify-between">
                  <span className="text-slate-400">0–1 km SRH:</span>
                  <strong className="text-rose-300 font-bold">{hodographMetrics.srh01} m²/s²</strong>
                </div>
                <div className="bg-[#090f1e] border border-slate-800 rounded-lg p-2 flex items-center justify-between">
                  <span className="text-slate-400">0–3 km SRH:</span>
                  <strong className="text-fuchsia-300 font-bold">{hodographMetrics.srh03} m²/s²</strong>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 3: RADIOSONDE MANDATORY & SIGNIFICANT LEVELS TABLE ── */}
        {rightPanelTab === 'levels' && (
          <div className="bg-[#060a14] border border-slate-800 rounded-xl overflow-hidden flex-1 flex flex-col max-h-[470px]">
            <div className="px-3 py-2 border-b border-slate-800 text-[10px] font-mono text-slate-400 uppercase flex items-center justify-between">
              <span>Click row to inspect level</span>
              <span className="text-cyan-400">WMO Upper-Air</span>
            </div>
            <div className="overflow-y-auto flex-1">
              <table className="w-full text-left text-[11px] font-mono tabular-nums">
                <thead className="bg-[#090f1e] text-slate-400 sticky top-0 border-b border-slate-800">
                  <tr>
                    <th className="px-2.5 py-2">Pres</th>
                    <th className="px-2 py-2">Alt</th>
                    <th className="px-2 py-2 text-rose-400">T</th>
                    <th className="px-2 py-2 text-emerald-400">Td</th>
                    <th className="px-2 py-2 text-right">Wind</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {sortedLevels.map((lvl) => {
                    const isSelected = selectedLevelPressure === lvl.pressureHpa;
                    const tVal = lvl.tempC;
                    const tdVal = lvl.dewPointC;

                    return (
                      <tr
                        key={lvl.pressureHpa}
                        onClick={() => {
                          setSelectedLevelPressure(isSelected ? null : lvl.pressureHpa);
                          if (lvl.pressureHpa >= 500) {
                            setCustomLaunchP(lvl.pressureHpa);
                            setParcelLiftMode('CUSTOM');
                          }
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-cyan-950/60 text-white font-semibold'
                            : 'hover:bg-slate-800/60 text-slate-300'
                        }`}
                      >
                        <td className="px-2.5 py-1.5 text-cyan-300">{lvl.pressureHpa}</td>
                        <td className="px-2 py-1.5 text-slate-400">{lvl.heightM}m</td>
                        <td className="px-2 py-1.5 text-rose-300">{formatTemp(tVal, unit)}</td>
                        <td className="px-2 py-1.5 text-emerald-300">{formatTemp(tdVal, unit)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300">
                          {lvl.windDirectionDeg}°/{lvl.windSpeedKt}kt
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
