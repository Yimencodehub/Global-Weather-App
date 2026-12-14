import { AtmosphericSounding, SoundingLevel, WeatherStation } from '../types/weather';

// ── THERMODYNAMIC PHYSICS CONSTANTS ──
export const RD = 287.058;     // Specific gas constant for dry air (J/(kg·K))
export const RV = 461.5;       // Specific gas constant for water vapor (J/(kg·K))
export const CP = 1004.0;      // Specific heat at constant pressure (J/(kg·K))
export const LV = 2.501e6;     // Latent heat of vaporization (J/kg)
export const EPS = 0.62197;    // Rd / Rv
export const KAPPA = RD / CP;  // ~0.2859

// Saturation vapor pressure (hPa) via Bolton (1980)
export function saturationVaporPressureHpa(tempC: number): number {
  return 6.112 * Math.exp((17.67 * tempC) / (tempC + 243.5));
}

// Saturation mixing ratio (g/kg)
export function saturationMixingRatioGkg(tempC: number, pressureHpa: number): number {
  const es = saturationVaporPressureHpa(tempC);
  const denom = Math.max(1, pressureHpa - es);
  return 1000 * EPS * (es / denom);
}

// Temperature (°C) for a given mixing ratio (g/kg) and pressure (hPa)
export function tempFromMixingRatio(wGkg: number, pressureHpa: number): number {
  const w = wGkg / 1000;
  const e = (w * pressureHpa) / (EPS + w);
  const lnRatio = Math.log(Math.max(0.01, e) / 6.112);
  return (243.5 * lnRatio) / (17.67 - lnRatio);
}

// Moist adiabatic lapse rate dT/dp (K/hPa)
export function moistAdiabaticDerivative(tempC: number, pressureHpa: number): number {
  const T = tempC + 273.15;
  const es = saturationVaporPressureHpa(tempC);
  const rs = EPS * (es / Math.max(1, pressureHpa - es));
  const num = (RD * T + LV * rs) / (CP + (LV * LV * rs * EPS) / (RD * T * T));
  return num / pressureHpa;
}

// Equivalent Potential Temperature (K) via Bolton (1980) approximation
export function equivalentPotentialTempK(tempC: number, dewPointC: number, pressureHpa: number): number {
  const T = tempC + 273.15;
  const Td = Math.min(tempC, dewPointC) + 273.15;
  const r = saturationMixingRatioGkg(dewPointC, pressureHpa) / 1000;
  const tLcl = 1 / (1 / (Td - 56) + Math.log(T / Td) / 800) + 56;
  const thetaDl = T * Math.pow(1000 / pressureHpa, 0.2854 * (1 - 0.28 * r));
  const thetaE = thetaDl * Math.exp(((3036 / tLcl) - 1.78) * r * (1 + 0.448 * r));
  return Math.round(thetaE * 10) / 10;
}

// Interpolate environmental value at arbitrary pressure (linear in ln(p))
export function interpolateAtPressure(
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

export function pressureToApproxAltM(pHpa: number): number {
  return Math.round(44330 * (1 - Math.pow(pHpa / 1013.25, 0.1903)));
}

export type ParcelLiftMode = 'SB' | 'ML' | 'MU';

export interface ComputedSoundingMetrics {
  parcelMode: ParcelLiftMode;
  launchP: number;
  launchT: number;
  launchTd: number;
  sortedLevels: SoundingLevel[];
  parcelPoints: { p: number; tParcel: number; tEnv: number }[];
  lclP: number;
  lclT: number;
  lclM: number;
  lfcP: number | null;
  lfcM: number;
  elP: number | null;
  elM: number;
  capeJkg: number;
  cape03KmJkg: number;
  dcapeJkg: number;
  cinJkg: number;
  liftedIndexC: number;
  kIndexC: number;
  totalTotals: number;
  lapseRate700500Ckm: number;
  thetaE850K: number;
  precipitableWaterMm: number;
  freezingLevelM: number;
  bulkShear03Kt: number;
  bulkShear06Kt: number;
}

export function computeSoundingMetrics(
  sounding: AtmosphericSounding,
  surfaceTempDelta = 0,
  surfaceDewDelta = 0,
  parcelMode: ParcelLiftMode = 'SB'
): ComputedSoundingMetrics {
  const sortedLevels = [...sounding.levels].sort((a, b) => b.pressureHpa - a.pressureHpa);
  const sfc = sortedLevels[0];

  // Wind shear calculations
  const vectors = sortedLevels.map((lvl) => {
    const rad = ((lvl.windDirectionDeg + 180) * Math.PI) / 180;
    return {
      ...lvl,
      u: lvl.windSpeedKt * Math.sin(rad),
      v: lvl.windSpeedKt * Math.cos(rad),
    };
  });
  const sfcVec = vectors[0] || { u: 0, v: 0, heightM: 0 };
  const lvl6km =
    vectors.find((v) => v.heightM >= 5800) || vectors[Math.floor(vectors.length / 2)] || sfcVec;
  const lvl3km = vectors.find((v) => v.heightM >= 3000) || sfcVec;
  const bulkShear06Kt = Math.round(Math.hypot(lvl6km.u - sfcVec.u, lvl6km.v - sfcVec.v));
  const bulkShear03Kt = Math.round(Math.hypot(lvl3km.u - sfcVec.u, lvl3km.v - sfcVec.v));

  if (!sfc) {
    return {
      parcelMode,
      launchP: 1000,
      launchT: 20,
      launchTd: 15,
      sortedLevels,
      parcelPoints: [],
      lclP: 850,
      lclT: 10,
      lclM: sounding.lclM,
      lfcP: 780,
      lfcM: sounding.lfcM,
      elP: 200,
      elM: 12000,
      capeJkg: sounding.capeJkg,
      cape03KmJkg: Math.round(sounding.capeJkg * 0.14),
      dcapeJkg: 450,
      cinJkg: sounding.cinJkg,
      liftedIndexC: sounding.liftedIndexC,
      kIndexC: sounding.kIndexC,
      totalTotals: sounding.totalTotals,
      lapseRate700500Ckm: 6.5,
      thetaE850K: 320,
      precipitableWaterMm: sounding.precipitableWaterMm,
      freezingLevelM: sounding.freezingLevelM,
      bulkShear03Kt,
      bulkShear06Kt,
    };
  }

  const sfcP = sfc.pressureHpa;
  const sfcT = sfc.tempC + surfaceTempDelta;
  const sfcTd = Math.min(sfcT, sfc.dewPointC + surfaceDewDelta);

  // Determine launch parcel properties based on parcelMode (SB = Surface-Based, ML = lowest 100 hPa Mixed-Layer, MU = Most-Unstable lowest 300 hPa)
  let p0 = sfcP;
  let t0 = sfcT;
  let td0 = sfcTd;

  if (parcelMode === 'ML') {
    const mlTopP = Math.max(500, sfcP - 100);
    let thetaSum = 0;
    let wSum = 0;
    let count = 0;
    for (let p = sfcP; p >= mlTopP; p -= 10) {
      const envT = p === sfcP ? sfcT : interpolateAtPressure(sortedLevels, p, 'tempC');
      const envTd = p === sfcP ? sfcTd : Math.min(envT, interpolateAtPressure(sortedLevels, p, 'dewPointC'));
      thetaSum += (envT + 273.15) * Math.pow(1000 / p, KAPPA);
      wSum += saturationMixingRatioGkg(envTd, p);
      count++;
    }
    const meanThetaK = thetaSum / Math.max(1, count);
    const meanW = wSum / Math.max(1, count);
    p0 = sfcP;
    t0 = meanThetaK * Math.pow(p0 / 1000, KAPPA) - 273.15;
    td0 = Math.min(t0, tempFromMixingRatio(meanW, p0));
  } else if (parcelMode === 'MU') {
    const muTopP = Math.max(400, sfcP - 300);
    let bestThetaE = -Infinity;
    for (let p = sfcP; p >= muTopP; p -= 25) {
      const envT = p === sfcP ? sfcT : interpolateAtPressure(sortedLevels, p, 'tempC');
      const envTd = p === sfcP ? sfcTd : Math.min(envT, interpolateAtPressure(sortedLevels, p, 'dewPointC'));
      const te = equivalentPotentialTempK(envT, envTd, p);
      if (te > bestThetaE) {
        bestThetaE = te;
        p0 = p;
        t0 = envT;
        td0 = envTd;
      }
    }
  }

  const w0 = saturationMixingRatioGkg(td0, p0);

  const parcelPoints: { p: number; tParcel: number; tEnv: number }[] = [];
  let currentT = t0;
  const isSaturated = td0 >= t0 - 0.1;
  let lclP = p0;
  let lclT = t0;
  let foundLcl = isSaturated;

  let cape = 0;
  let cape03Km = 0;
  let cin = 0;
  let lfcP: number | null = null;
  let elP: number | null = null;

  const p3KmApprox = Math.max(500, sfcP - 310);
  const dp = 5;
  for (let p = p0; p >= 100; p -= dp) {
    const tEnv = p === sfcP && parcelMode === 'SB' ? sfcT : interpolateAtPressure(sortedLevels, p, 'tempC');
    parcelPoints.push({ p, tParcel: currentT, tEnv });

    if (p < p0) {
      const prev = parcelPoints[parcelPoints.length - 2];
      const avgDiffK = (currentT - tEnv + (prev.tParcel - prev.tEnv)) / 2;
      const dLnP = Math.log(prev.p / p);
      const dEnergy = RD * avgDiffK * dLnP;

      if (avgDiffK > 0) {
        cape += dEnergy;
        if (p >= p3KmApprox) {
          cape03Km += dEnergy;
        }
        if (lfcP === null) lfcP = p;
        elP = p;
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

  // Downdraft CAPE (DCAPE): descend moist-adiabatically from minimum theta-e between sfc-400hPa down to surface
  let minThetaEP = 650;
  let minThetaET = interpolateAtPressure(sortedLevels, 650, 'tempC');
  let minThetaETd = interpolateAtPressure(sortedLevels, 650, 'dewPointC');
  let minThetaEVal = Infinity;
  for (let p = Math.min(sfcP - 50, 850); p >= 400; p -= 25) {
    const envT = interpolateAtPressure(sortedLevels, p, 'tempC');
    const envTd = Math.min(envT, interpolateAtPressure(sortedLevels, p, 'dewPointC'));
    const te = equivalentPotentialTempK(envT, envTd, p);
    if (te < minThetaEVal) {
      minThetaEVal = te;
      minThetaEP = p;
      minThetaET = envT;
      minThetaETd = envTd;
    }
  }
  // Wet-bulb start approximation at minThetaEP
  let dT = minThetaET - (minThetaET - minThetaETd) * 0.35;
  let dcape = 0;
  for (let p = minThetaEP; p < sfcP; p += 10) {
    const nextP = Math.min(sfcP, p + 10);
    const stepDp = nextP - p;
    const dTdp = moistAdiabaticDerivative(dT, p + stepDp / 2);
    const nextDT = dT + dTdp * stepDp;
    const envT = nextP === sfcP ? sfcT : interpolateAtPressure(sortedLevels, nextP, 'tempC');
    const negBuoy = envT - nextDT;
    if (negBuoy > 0) {
      dcape += RD * negBuoy * Math.log(nextP / p);
    }
    dT = nextDT;
  }

  const t850 = interpolateAtPressure(sortedLevels, 850, 'tempC');
  const td850 = interpolateAtPressure(sortedLevels, 850, 'dewPointC');
  const t700 = interpolateAtPressure(sortedLevels, 700, 'tempC');
  const td700 = interpolateAtPressure(sortedLevels, 700, 'dewPointC');
  const t500 = interpolateAtPressure(sortedLevels, 500, 'tempC');
  const h700 = interpolateAtPressure(sortedLevels, 700, 'heightM');
  const h500 = interpolateAtPressure(sortedLevels, 500, 'heightM');

  const pt500 = parcelPoints.find((pt) => Math.abs(pt.p - 500) <= 3);
  const liftedIndexC = pt500
    ? Math.round((t500 - pt500.tParcel) * 10) / 10
    : sounding.liftedIndexC;

  const kIndexC = Math.round(((t850 - t500) + td850 - (t700 - td700)) * 10) / 10;
  const totalTotals = Math.round(((t850 - t500) + (td850 - t500)) * 10) / 10;
  const dzKm = Math.max(0.5, (h500 - h700) / 1000);
  const lapseRate700500Ckm = Math.round(((t700 - t500) / dzKm) * 10) / 10;
  const thetaE850K = equivalentPotentialTempK(t850, td850, 850);

  // Estimate PWAT via trapezoidal integration of mixing ratio
  let pwatMm = 0;
  for (let i = 0; i < sortedLevels.length - 1; i++) {
    const l1 = sortedLevels[i];
    const l2 = sortedLevels[i + 1];
    const td1 = i === 0 ? sfcTd : l1.dewPointC;
    const td2 = l2.dewPointC;
    const q1 = saturationMixingRatioGkg(td1, l1.pressureHpa) / 1000;
    const q2 = saturationMixingRatioGkg(td2, l2.pressureHpa) / 1000;
    const dpPa = (l1.pressureHpa - l2.pressureHpa) * 100;
    pwatMm += (0.5 * (q1 + q2) * dpPa) / 9.80665;
  }

  // Find 0°C freezing level height
  let freezingLevelM = sounding.freezingLevelM;
  for (let i = 0; i < sortedLevels.length - 1; i++) {
    const l1 = sortedLevels[i];
    const l2 = sortedLevels[i + 1];
    const t1 = i === 0 ? sfcT : l1.tempC;
    const t2 = l2.tempC;
    if (t1 >= 0 && t2 <= 0) {
      const f = t1 / Math.max(0.01, t1 - t2);
      freezingLevelM = Math.round(l1.heightM + f * (l2.heightM - l1.heightM));
      break;
    } else if (t1 < 0 && i === 0) {
      freezingLevelM = l1.heightM;
      break;
    }
  }

  const lclM = Math.round(interpolateAtPressure(sortedLevels, lclP, 'heightM'));
  const lfcM = lfcP ? Math.round(interpolateAtPressure(sortedLevels, lfcP, 'heightM')) : 0;
  const elM = elP ? Math.round(interpolateAtPressure(sortedLevels, elP, 'heightM')) : 0;

  return {
    parcelMode,
    launchP: Math.round(p0),
    launchT: Math.round(t0 * 10) / 10,
    launchTd: Math.round(td0 * 10) / 10,
    sortedLevels,
    parcelPoints,
    lclP: Math.round(lclP),
    lclT: Math.round(lclT * 10) / 10,
    lclM,
    lfcP: lfcP ? Math.round(lfcP) : null,
    lfcM,
    elP: elP ? Math.round(elP) : null,
    elM,
    capeJkg: Math.round(cape),
    cape03KmJkg: Math.round(cape03Km),
    dcapeJkg: Math.round(dcape),
    cinJkg: Math.round(cin),
    liftedIndexC,
    kIndexC,
    totalTotals,
    lapseRate700500Ckm,
    thetaE850K,
    precipitableWaterMm: Math.round(pwatMm * 10) / 10,
    freezingLevelM,
    bulkShear03Kt,
    bulkShear06Kt,
  };
}

// ── GEODESIC & REGIONAL INSTABILITY GRADIENT CALCULATIONS ──
export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function bearingCardinal(lat1: number, lon1: number, lat2: number, lon2: number): string {
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.cos(dLon);
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

export interface RegionalInstabilityGradient {
  distanceKm: number;
  bearing: string;
  deltaCapeJkg: number;
  capeGradientPer100Km: number;
  deltaLiC: number;
  deltaPwatMm: number;
  deltaThetaE850K: number;
  thetaEGradientPer100Km: number;
  deltaShear06Kt: number;
  deltaLapseRateCkm: number;
  regimeClassification: 'Steep Convective Boundary' | 'Baroclinic Frontal Zone' | 'Moderate Instability Gradient' | 'Quasi-Uniform Air Mass';
  analyticalSummary: string;
}

export function computeInstabilityGradient(
  stationA: WeatherStation,
  metricsA: ComputedSoundingMetrics,
  stationB: WeatherStation,
  metricsB: ComputedSoundingMetrics
): RegionalInstabilityGradient {
  const distanceKm = Math.max(1, haversineDistanceKm(stationA.lat, stationA.lon, stationB.lat, stationB.lon));
  const bearing = bearingCardinal(stationA.lat, stationA.lon, stationB.lat, stationB.lon);
  const dist100 = Math.max(1, distanceKm / 100);

  const deltaCapeJkg = metricsB.capeJkg - metricsA.capeJkg;
  const capeGradientPer100Km = Math.round((deltaCapeJkg / dist100) * 10) / 10;
  const deltaLiC = Math.round((metricsB.liftedIndexC - metricsA.liftedIndexC) * 10) / 10;
  const deltaPwatMm = Math.round((metricsB.precipitableWaterMm - metricsA.precipitableWaterMm) * 10) / 10;
  const deltaThetaE850K = Math.round((metricsB.thetaE850K - metricsA.thetaE850K) * 10) / 10;
  const thetaEGradientPer100Km = Math.round((deltaThetaE850K / dist100) * 100) / 100;
  const deltaShear06Kt = metricsB.bulkShear06Kt - metricsA.bulkShear06Kt;
  const deltaLapseRateCkm = Math.round((metricsB.lapseRate700500Ckm - metricsA.lapseRate700500Ckm) * 10) / 10;

  const absCapeDiff = Math.abs(deltaCapeJkg);
  const absThetaEDiff = Math.abs(deltaThetaE850K);
  const absShearDiff = Math.abs(deltaShear06Kt);

  let regimeClassification: RegionalInstabilityGradient['regimeClassification'] = 'Quasi-Uniform Air Mass';
  if (absCapeDiff >= 900 || absThetaEDiff >= 14) {
    regimeClassification = 'Steep Convective Boundary';
  } else if (absShearDiff >= 15 || absThetaEDiff >= 8) {
    regimeClassification = 'Baroclinic Frontal Zone';
  } else if (absCapeDiff >= 350 || Math.abs(deltaLiC) >= 2.0) {
    regimeClassification = 'Moderate Instability Gradient';
  }

  const moreUnstable = metricsA.capeJkg >= metricsB.capeJkg ? stationA : stationB;
  const analyticalSummary =
    regimeClassification === 'Quasi-Uniform Air Mass'
      ? `Weak thermodynamic contrast across the ${distanceKm.toLocaleString()} km ${bearing} corridor (${stationA.icao} to ${stationB.icao}); air-mass properties remain broadly homogeneous.`
      : `${regimeClassification} detected along the ${distanceKm.toLocaleString()} km ${bearing} transect: ${moreUnstable.icao} exhibits ${Math.abs(deltaCapeJkg).toLocaleString()} J/kg higher CAPE and ${Math.abs(deltaThetaE850K)} K 850 hPa θe differential, signaling strong moisture/buoyancy convergence.`;

  return {
    distanceKm,
    bearing,
    deltaCapeJkg,
    capeGradientPer100Km,
    deltaLiC,
    deltaPwatMm,
    deltaThetaE850K,
    thetaEGradientPer100Km,
    deltaShear06Kt,
    deltaLapseRateCkm,
    regimeClassification,
    analyticalSummary,
  };
}

// ── SKEW-T SVG COORDINATE GEOMETRY ──
export const SKEWT_SVG_W = 680;
export const SKEWT_SVG_H = 480;
export const SKEWT_PLOT_LEFT = 58;
export const SKEWT_PLOT_RIGHT = 585;
export const SKEWT_PLOT_TOP = 20;
export const SKEWT_PLOT_BOTTOM = 440;
export const SKEWT_PLOT_W = SKEWT_PLOT_RIGHT - SKEWT_PLOT_LEFT;
export const SKEWT_PLOT_H = SKEWT_PLOT_BOTTOM - SKEWT_PLOT_TOP;
export const SKEWT_P_MAX = 1050;
export const SKEWT_P_MIN = 100;
export const SKEWT_T_MIN_BASE = -42;
export const SKEWT_T_MAX_BASE = 42;
export const SKEWT_SKEW_PIXELS = 250;

export function pressureToY(pHpa: number): number {
  const clamped = Math.max(SKEWT_P_MIN, Math.min(SKEWT_P_MAX, pHpa));
  const frac =
    (Math.log(clamped) - Math.log(SKEWT_P_MIN)) / (Math.log(SKEWT_P_MAX) - Math.log(SKEWT_P_MIN));
  return SKEWT_PLOT_TOP + frac * SKEWT_PLOT_H;
}

export function yToPressure(y: number): number {
  const frac = Math.max(0, Math.min(1, (y - SKEWT_PLOT_TOP) / SKEWT_PLOT_H));
  const lnP = Math.log(SKEWT_P_MIN) + frac * (Math.log(SKEWT_P_MAX) - Math.log(SKEWT_P_MIN));
  return Math.exp(lnP);
}

export function tempPressureToX(tempC: number, pHpa: number): number {
  const y = pressureToY(pHpa);
  const yFracFromBottom = (SKEWT_PLOT_BOTTOM - y) / SKEWT_PLOT_H;
  const xBase =
    SKEWT_PLOT_LEFT + ((tempC - SKEWT_T_MIN_BASE) / (SKEWT_T_MAX_BASE - SKEWT_T_MIN_BASE)) * SKEWT_PLOT_W;
  return xBase + yFracFromBottom * SKEWT_SKEW_PIXELS;
}

export function xyToTemp(x: number, y: number): number {
  const yFracFromBottom = (SKEWT_PLOT_BOTTOM - y) / SKEWT_PLOT_H;
  const xBase = x - yFracFromBottom * SKEWT_SKEW_PIXELS;
  return SKEWT_T_MIN_BASE + ((xBase - SKEWT_PLOT_LEFT) / SKEWT_PLOT_W) * (SKEWT_T_MAX_BASE - SKEWT_T_MIN_BASE);
}

export function buildSkewTBackgroundLines() {
  const pressures = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100];
  const isotherms = [-80, -70, -60, -50, -40, -30, -20, -10, 0, 10, 20, 30, 40];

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
}

export type SkewTProfileCsvMode = 'vertical-profile' | 'isobaric-matrix' | 'thermodynamic-summary';

export interface SkewTProfileStationInput {
  station: WeatherStation;
  metrics: ComputedSoundingMetrics;
  timestamp: string;
}

export interface SkewTCsvExportOptions {
  mode: SkewTProfileCsvMode;
  includeMetadataComments: boolean;
  includeDerivedThermodynamics: boolean;
  surfaceTempDeltaC: number;
  surfaceDewDeltaC: number;
  primaryGradient: RegionalInstabilityGradient | null;
}

function escapeCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function interpolateParcelTempAtP(
  parcelPoints: { p: number; tParcel: number }[],
  pHpa: number
): number | null {
  if (!parcelPoints.length) return null;
  const closest = parcelPoints.reduce((best, pt) =>
    Math.abs(pt.p - pHpa) < Math.abs(best.p - pHpa) ? pt : best
  );
  return Math.round(closest.tParcel * 10) / 10;
}

export function buildSkewTProfileCsvReport(
  slots: SkewTProfileStationInput[],
  options: SkewTCsvExportOptions
): { csv: string; rowCount: number; columnCount: number } {
  if (slots.length === 0) {
    return { csv: '', rowCount: 0, columnCount: 0 };
  }

  const icaos = slots.map((s) => s.station.icao).join('-vs-');
  const metaLines: string[] = options.includeMetadataComments
    ? [
        `# IMSS WeatherNow — Skew-T Atmospheric Sounding Profile CSV Report`,
        `# Export Mode: ${options.mode} | Stations: ${icaos} | Generated UTC: ${new Date().toISOString()}`,
        `# Boundary-Layer Perturbation: dT=${options.surfaceTempDeltaC >= 0 ? '+' : ''}${options.surfaceTempDeltaC} C | dTd=${options.surfaceDewDeltaC >= 0 ? '+' : ''}${options.surfaceDewDeltaC} C`,
        ...(options.primaryGradient
          ? [
              `# Transect Gradient (${slots[0]?.station.icao}->${slots[1]?.station.icao}): ${options.primaryGradient.distanceKm} km ${options.primaryGradient.bearing} | Regime=${options.primaryGradient.regimeClassification} | dCAPE=${options.primaryGradient.deltaCapeJkg} J/kg (${options.primaryGradient.capeGradientPer100Km} J/kg/100km) | dThetaE850=${options.primaryGradient.deltaThetaE850K} K`,
            ]
          : []),
      ]
    : [];

  let headers: string[] = [];
  const dataRows: string[][] = [];

  if (options.mode === 'vertical-profile') {
    headers = [
      'Station_ICAO',
      'Station_Name',
      'WMO_ID',
      'Sounding_UTC',
      'Latitude_Deg',
      'Longitude_Deg',
      'Elevation_m',
      'Pressure_hPa',
      'Geopotential_Height_m',
      'Env_Temp_C',
      'Dew_Point_C',
      'Dewpoint_Depression_C',
      'Wind_Dir_Deg',
      'Wind_Speed_kt',
    ];
    if (options.includeDerivedThermodynamics) {
      headers.push(
        'RH_Pct',
        'Mixing_Ratio_g_kg',
        'Theta_K',
        'Theta_E_K',
        'U_Wind_kt',
        'V_Wind_kt',
        'Parcel_Temp_C',
        'Parcel_Buoyancy_dT_C'
      );
    }

    slots.forEach((slot) => {
      slot.metrics.sortedLevels.forEach((lvl, idx) => {
        const tempC =
          Math.round((idx === 0 ? lvl.tempC + options.surfaceTempDeltaC : lvl.tempC) * 10) / 10;
        const dewPointC =
          Math.round(
            (idx === 0
              ? Math.min(tempC, lvl.dewPointC + options.surfaceDewDeltaC)
              : lvl.dewPointC) * 10
          ) / 10;
        const depression = Math.round((tempC - dewPointC) * 10) / 10;

        const baseCols: (string | number)[] = [
          slot.station.icao,
          slot.station.city,
          slot.station.wmoId,
          slot.timestamp,
          slot.station.lat,
          slot.station.lon,
          slot.station.elevationM,
          lvl.pressureHpa,
          lvl.heightM,
          tempC,
          dewPointC,
          depression,
          lvl.windDirectionDeg,
          lvl.windSpeedKt,
        ];

        if (options.includeDerivedThermodynamics) {
          const rh = Math.min(
            100,
            Math.max(1, Math.round((saturationVaporPressureHpa(dewPointC) / saturationVaporPressureHpa(tempC)) * 100))
          );
          const mix = Math.round(saturationMixingRatioGkg(dewPointC, lvl.pressureHpa) * 100) / 100;
          const theta = Math.round((tempC + 273.15) * Math.pow(1000 / lvl.pressureHpa, KAPPA) * 10) / 10;
          const thetaE = equivalentPotentialTempK(tempC, dewPointC, lvl.pressureHpa);
          const windRad = ((lvl.windDirectionDeg + 180) * Math.PI) / 180;
          const uKt = Math.round(lvl.windSpeedKt * Math.sin(windRad) * 10) / 10;
          const vKt = Math.round(lvl.windSpeedKt * Math.cos(windRad) * 10) / 10;
          const parcelT = interpolateParcelTempAtP(slot.metrics.parcelPoints, lvl.pressureHpa);
          const buoyancy = parcelT !== null ? Math.round((parcelT - tempC) * 10) / 10 : '';
          baseCols.push(rh, mix, theta, thetaE, uKt, vKt, parcelT ?? '', buoyancy);
        }

        dataRows.push(baseCols.map(escapeCsvCell));
      });
    });
  } else if (options.mode === 'isobaric-matrix') {
    const standardPressures = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100];
    headers = ['Pressure_hPa'];

    slots.forEach((slot) => {
      const code = slot.station.icao;
      headers.push(`${code}_Height_m`, `${code}_Temp_C`, `${code}_DewPoint_C`, `${code}_WindDir_Deg`, `${code}_Wind_kt`);
      if (options.includeDerivedThermodynamics) {
        headers.push(`${code}_RH_Pct`, `${code}_ThetaE_K`);
      }
    });

    if (slots.length >= 2) {
      headers.push('Delta_B_minus_A_Temp_C', 'Delta_B_minus_A_DewPoint_C', 'Delta_B_minus_A_Wind_kt');
      if (options.includeDerivedThermodynamics) {
        headers.push('Delta_B_minus_A_ThetaE_K');
      }
    }

    standardPressures.forEach((p) => {
      const row: (string | number)[] = [p];
      const extracted: { t: number; td: number; spd: number; thetaE: number }[] = [];

      slots.forEach((slot) => {
        const sfcP = slot.metrics.sortedLevels[0]?.pressureHpa ?? 1013;
        const isSurfaceBand = Math.abs(p - sfcP) < 35;
        const rawT = interpolateAtPressure(slot.metrics.sortedLevels, p, 'tempC');
        const rawTd = interpolateAtPressure(slot.metrics.sortedLevels, p, 'dewPointC');
        const t = Math.round((rawT + (isSurfaceBand ? options.surfaceTempDeltaC : 0)) * 10) / 10;
        const td = Math.round(Math.min(t, rawTd + (isSurfaceBand ? options.surfaceDewDeltaC : 0)) * 10) / 10;
        const h = Math.round(interpolateAtPressure(slot.metrics.sortedLevels, p, 'heightM'));
        const nearest = slot.metrics.sortedLevels.reduce((prev, curr) =>
          Math.abs(curr.pressureHpa - p) < Math.abs(prev.pressureHpa - p) ? curr : prev
        );
        const rh = Math.min(
          100,
          Math.max(1, Math.round((saturationVaporPressureHpa(td) / saturationVaporPressureHpa(t)) * 100))
        );
        const thetaE = equivalentPotentialTempK(t, td, p);

        extracted.push({ t, td, spd: nearest.windSpeedKt, thetaE });
        row.push(h, t, td, nearest.windDirectionDeg, nearest.windSpeedKt);
        if (options.includeDerivedThermodynamics) {
          row.push(rh, thetaE);
        }
      });

      if (extracted.length >= 2) {
        row.push(
          Math.round((extracted[1].t - extracted[0].t) * 10) / 10,
          Math.round((extracted[1].td - extracted[0].td) * 10) / 10,
          extracted[1].spd - extracted[0].spd
        );
        if (options.includeDerivedThermodynamics) {
          row.push(Math.round((extracted[1].thetaE - extracted[0].thetaE) * 10) / 10);
        }
      }

      dataRows.push(row.map(escapeCsvCell));
    });
  } else {
    headers = [
      'Station_ICAO',
      'City',
      'Country',
      'Latitude_Deg',
      'Longitude_Deg',
      'Elevation_m',
      'Sounding_UTC',
      'Parcel_Mode',
      'CAPE_J_kg',
      'CAPE_0_3km_J_kg',
      'DCAPE_J_kg',
      'CIN_J_kg',
      'Lifted_Index_C',
      'K_Index_C',
      'Total_Totals',
      'Lapse_Rate_700_500_C_km',
      'ThetaE_850_K',
      'PWAT_mm',
      'Bulk_Shear_0_3km_kt',
      'Bulk_Shear_0_6km_kt',
      'LCL_hPa',
      'LCL_m',
      'LFC_hPa',
      'EL_hPa',
      'EL_m',
      'Freezing_Level_m',
    ];

    slots.forEach((slot) => {
      const m = slot.metrics;
      dataRows.push(
        [
          slot.station.icao,
          slot.station.city,
          slot.station.country,
          slot.station.lat,
          slot.station.lon,
          slot.station.elevationM,
          slot.timestamp,
          m.parcelMode,
          m.capeJkg,
          m.cape03KmJkg,
          m.dcapeJkg,
          m.cinJkg,
          m.liftedIndexC,
          m.kIndexC,
          m.totalTotals,
          m.lapseRate700500Ckm,
          m.thetaE850K,
          m.precipitableWaterMm,
          m.bulkShear03Kt,
          m.bulkShear06Kt,
          m.lclP,
          m.lclM,
          m.lfcP ?? '',
          m.elP ?? '',
          m.elM,
          m.freezingLevelM,
        ].map(escapeCsvCell)
      );
    });
  }

  const lines = [
    ...metaLines,
    headers.map(escapeCsvCell).join(','),
    ...dataRows.map((r) => r.join(',')),
  ];

  return {
    csv: lines.join('\n'),
    rowCount: dataRows.length,
    columnCount: headers.length,
  };
}

// ── HODOGRAPH KINEMATICS, STORM-RELATIVE HELICITY & THERMAL ADVECTION ANALYSIS ──
export interface HodographVector {
  pressureHpa: number;
  heightM: number;
  uKt: number;
  vKt: number;
  windSpeedKt: number;
  windDirectionDeg: number;
  tempC: number;
}

export interface ThermalAdvectionLayer {
  layerId: string;
  layerLabel: string;
  pBottomHpa: number;
  pTopHpa: number;
  veeringDeg: number; // + = Warm-sense turn (Veering NH / Backing SH)
  advectionRateCPerHr: number;
  regime: 'Warm Advection' | 'Neutral' | 'Cold Advection';
  layerShearKt: number;
  meanWindKt: number;
}

export interface HodographAdvectionAnalysis {
  vectors: HodographVector[];
  bunkersRight: { uKt: number; vKt: number; dirDeg: number; spdKt: number };
  bunkersLeft: { uKt: number; vKt: number; dirDeg: number; spdKt: number };
  srh01KmM2s2: number;
  srh03KmM2s2: number;
  bulkShear01Kt: number;
  bulkShear03Kt: number;
  bulkShear06Kt: number;
  advectionLayers: ThermalAdvectionLayer[];
  net850To500AdvectionCHr: number;
  dominantRegime: string;
}

function uvToDirSpd(uKt: number, vKt: number): { dirDeg: number; spdKt: number } {
  const spdKt = Math.round(Math.hypot(uKt, vKt));
  // Meteorological wind FROM direction
  const deg = Math.round(((Math.atan2(-uKt, -vKt) * 180) / Math.PI + 360) % 360);
  return { dirDeg: deg, spdKt };
}

export function computeHodographAndAdvection(
  levels: SoundingLevel[],
  stationLat: number
): HodographAdvectionAnalysis {
  const sorted = [...levels].sort((a, b) => b.pressureHpa - a.pressureHpa);
  const vectors: HodographVector[] = sorted.map((lvl) => {
    const rad = ((lvl.windDirectionDeg + 180) * Math.PI) / 180;
    return {
      pressureHpa: lvl.pressureHpa,
      heightM: lvl.heightM,
      uKt: Math.round(lvl.windSpeedKt * Math.sin(rad) * 10) / 10,
      vKt: Math.round(lvl.windSpeedKt * Math.cos(rad) * 10) / 10,
      windSpeedKt: lvl.windSpeedKt,
      windDirectionDeg: lvl.windDirectionDeg,
      tempC: lvl.tempC,
    };
  });

  const sfc = vectors[0] || {
    pressureHpa: 1000,
    heightM: 0,
    uKt: 0,
    vKt: 0,
    windSpeedKt: 0,
    windDirectionDeg: 0,
    tempC: 15,
  };

  const findAtHeight = (targetM: number) => {
    const ge = vectors.find((v) => v.heightM >= targetM);
    if (ge) return ge;
    return vectors[vectors.length - 1] || sfc;
  };

  const v1 = findAtHeight(1000);
  const v3 = findAtHeight(3000);
  const v6 = findAtHeight(5800);

  const bulkShear01Kt = Math.round(Math.hypot(v1.uKt - sfc.uKt, v1.vKt - sfc.vKt));
  const bulkShear03Kt = Math.round(Math.hypot(v3.uKt - sfc.uKt, v3.vKt - sfc.vKt));
  const bulkShear06Kt = Math.round(Math.hypot(v6.uKt - sfc.uKt, v6.vKt - sfc.vKt));

  // Mean 0-6 km wind for Bunkers (2000) storm motion
  const below6 = vectors.filter((v) => v.heightM <= 6500);
  const meanPool = below6.length ? below6 : vectors;
  const uMean = meanPool.reduce((s, v) => s + v.uKt, 0) / Math.max(1, meanPool.length);
  const vMean = meanPool.reduce((s, v) => s + v.vKt, 0) / Math.max(1, meanPool.length);

  // 0-6 km shear vector
  const shU = v6.uKt - sfc.uKt;
  const shV = v6.vKt - sfc.vKt;
  const shMag = Math.max(1, Math.hypot(shU, shV));
  // 7.5 m/s ≈ 14.6 kt orthogonal Bunkers deviation
  const devKt = 14.6;
  const hemiSign = stationLat >= 0 ? 1 : -1;
  // Cross vector perpendicular to shear (right of shear in NH)
  const orthoU = (shV / shMag) * devKt * hemiSign;
  const orthoV = (-shU / shMag) * devKt * hemiSign;

  const rmU = Math.round((uMean + orthoU) * 10) / 10;
  const rmV = Math.round((vMean + orthoV) * 10) / 10;
  const lmU = Math.round((uMean - orthoU) * 10) / 10;
  const lmV = Math.round((vMean - orthoV) * 10) / 10;

  // Compute SRH in (m/s)^2: 1 kt = 0.514444 m/s
  const ktToMs = 0.514444;
  const calcSrh = (maxH: number) => {
    let srh = 0;
    for (let i = 0; i < vectors.length - 1; i++) {
      const a = vectors[i];
      const b = vectors[i + 1];
      if (a.heightM > maxH) break;
      const srUa = (a.uKt - rmU) * ktToMs;
      const srVa = (a.vKt - rmV) * ktToMs;
      const srUb = (b.uKt - rmU) * ktToMs;
      const srVb = (b.vKt - rmV) * ktToMs;
      srh += (srUb * srVa - srUa * srVb) * hemiSign;
    }
    return Math.round(srh);
  };

  const srh01KmM2s2 = calcSrh(1300);
  const srh03KmM2s2 = calcSrh(3400);

  // Thermal Advection Layers via geostrophic thermal-wind relationship
  // In NH: veering with height (clockwise) => WAA; backing => CAA.
  const layerSpecs = [
    { id: 'sfc-850', label: 'Sfc – 850 hPa', pBot: 1000, pTop: 850 },
    { id: '850-700', label: '850 – 700 hPa', pBot: 850, pTop: 700 },
    { id: '700-500', label: '700 – 500 hPa', pBot: 700, pTop: 500 },
    { id: '500-300', label: '500 – 300 hPa', pBot: 500, pTop: 300 },
  ];

  const nearestLevelAtP = (targetP: number) =>
    vectors.reduce((prev, curr) =>
      Math.abs(curr.pressureHpa - targetP) < Math.abs(prev.pressureHpa - targetP) ? curr : prev
    );

  const advectionLayers: ThermalAdvectionLayer[] = layerSpecs.map((spec) => {
    const bot = nearestLevelAtP(spec.pBot);
    const top = nearestLevelAtP(spec.pTop);

    // Raw clockwise directional change (-180 to +180)
    let rawTurn = top.windDirectionDeg - bot.windDirectionDeg;
    if (rawTurn > 180) rawTurn -= 360;
    if (rawTurn < -180) rawTurn += 360;

    // Adjust for hemisphere so positive veeringDeg = warm air advection
    const veeringDeg = Math.round(rawTurn * hemiSign);

    // Cross product (V_bot x V_top) gives area swept by wind turn; >0 when backing, <0 when veering clockwise
    const cross = (bot.uKt * top.vKt - bot.vKt * top.uKt) * (ktToMs * ktToMs);
    // Warm-sense rate scaled physically to °C/hr
    const dLnP = Math.max(0.12, Math.log(Math.max(150, bot.pressureHpa) / Math.max(100, top.pressureHpa)));
    const rawRate = (-cross * hemiSign * 0.0022) / dLnP;
    const advectionRateCPerHr = Math.round(Math.max(-2.5, Math.min(2.5, rawRate)) * 100) / 100;

    const regime: ThermalAdvectionLayer['regime'] =
      advectionRateCPerHr >= 0.14
        ? 'Warm Advection'
        : advectionRateCPerHr <= -0.14
        ? 'Cold Advection'
        : 'Neutral';

    const layerShearKt = Math.round(Math.hypot(top.uKt - bot.uKt, top.vKt - bot.vKt));
    const meanWindKt = Math.round((bot.windSpeedKt + top.windSpeedKt) / 2);

    return {
      layerId: spec.id,
      layerLabel: spec.label,
      pBottomHpa: bot.pressureHpa,
      pTopHpa: top.pressureHpa,
      veeringDeg,
      advectionRateCPerHr,
      regime,
      layerShearKt,
      meanWindKt,
    };
  });

  const lowLevelRate = (advectionLayers[0]?.advectionRateCPerHr || 0) + (advectionLayers[1]?.advectionRateCPerHr || 0);
  const midLevelRate = advectionLayers[2]?.advectionRateCPerHr || 0;
  const net850To500AdvectionCHr =
    Math.round(((advectionLayers[1]?.advectionRateCPerHr || 0) + midLevelRate) * 50) / 100;

  let dominantRegime = 'Quasi-Barotropic Neutral Column';
  if (lowLevelRate > 0.25 && midLevelRate < -0.15) {
    dominantRegime = 'Differential WAA / Mid-Level CAA (Steepening Lapse Rates)';
  } else if (lowLevelRate > 0.35) {
    dominantRegime = 'Low-Level Warm Air Advection (Isentropic Lift)';
  } else if (lowLevelRate < -0.35 && midLevelRate < -0.2) {
    dominantRegime = 'Deep Cold Air Advection (Post-Frontal Subsidence)';
  } else if (midLevelRate > 0.3) {
    dominantRegime = 'Mid-Tropospheric Warm Ridging (Capping)';
  }

  return {
    vectors,
    bunkersRight: { uKt: rmU, vKt: rmV, ...uvToDirSpd(rmU, rmV) },
    bunkersLeft: { uKt: lmU, vKt: lmV, ...uvToDirSpd(lmU, lmV) },
    srh01KmM2s2,
    srh03KmM2s2,
    bulkShear01Kt,
    bulkShear03Kt,
    bulkShear06Kt,
    advectionLayers,
    net850To500AdvectionCHr,
    dominantRegime,
  };
}


