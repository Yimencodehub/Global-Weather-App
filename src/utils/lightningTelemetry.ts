import { CurrentObservation, RadarSweepFrame, StormCell, WeatherStation } from '../types/weather';

export type LightningStrokeType = 'NEG_CG' | 'POS_CG' | 'IC';

export interface LightningStrike {
  id: string;
  type: LightningStrokeType;
  polarity: '-' | '+' | 'IC';
  peakCurrentKa: number;
  multiplicity: number;
  xKm: number;
  yKm: number;
  rangeKm: number;
  azimuthDeg: number;
  lat: number;
  lon: number;
  ageSec: number;
  sensorCount: number;
  ellipseErrorKm: number;
  cellId?: string;
  timestampUtc: string;
}

export interface LightningClusterCell {
  cellId: string;
  totalFlashes15m: number;
  cgRatePerMin: number;
  icRatePerMin: number;
  icToCgRatio: number;
  positiveCgCount: number;
  maxPeakCurrentKa: number;
  lightningJumpActive: boolean;
  closestDistanceKm: number;
}

export interface AirportLightningStatus {
  level: 'ALL_CLEAR' | 'ADVISORY_30KM' | 'RAMP_STOP_15KM' | 'GROUND_STOP_8KM';
  label: string;
  closestCgKm: number | null;
  closestStrokeId: string | null;
  allClearWaitSec: number;
  total15mFlashes: number;
  negCgCount: number;
  posCgCount: number;
  icCount: number;
  flashRatePerMin: number;
  peakCurrentKa: number;
}

export interface LightningHistogramBin {
  bucketLabel: string;
  negCg: number;
  posCg: number;
  ic: number;
}

export interface CgDensityHotspot {
  cellId: string;
  xKm: number;
  yKm: number;
  radiusKm: number;
  cgCount15m: number;
  densityPer100Km2Hr: number;
  posCgSharePct: number;
}

export interface LightningTelemetryReport {
  strikes: LightningStrike[];
  clusters: LightningClusterCell[];
  airportStatus: AirportLightningStatus;
  histogramBins: LightningHistogramBin[];
  cgDensity: {
    peakDensityPer100Km2Hr: number;
    terminalDensityPer100Km2Hr: number;
    domainCgRatePerMin: number;
    hotspotCellId: string | null;
    hotspots: CgDensityHotspot[];
  };
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function calcAzimuthDeg(xKm: number, yKm: number): number {
  let az = Math.round((Math.atan2(xKm, -yKm) * 180) / Math.PI);
  if (az < 0) az += 360;
  return az;
}

function offsetLatLon(station: WeatherStation, xKm: number, yKm: number): { lat: number; lon: number } {
  const latDelta = -yKm / 110.574;
  const lonScale = Math.max(0.2, Math.cos((station.lat * Math.PI) / 180)) * 111.32;
  const lonDelta = xKm / lonScale;
  return {
    lat: Number((station.lat + latDelta).toFixed(4)),
    lon: Number((station.lon + lonDelta).toFixed(4)),
  };
}

function formatUtcMinusSec(baseTimeStr: string, ageSec: number): string {
  const parts = baseTimeStr.split(':').map((n) => parseInt(n, 10));
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
    return '00:00:00';
  }
  const totalSec = (parts[0] * 3600 + parts[1] * 60 - ageSec + 86400) % 86400;
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Generates real-time VLF/LF Cloud-to-Ground (CG) and VHF Intracloud (IC) lightning flash telemetry
 * anchored to Doppler radar convective cells, station coordinates, and elapsed live tick.
 */
export function analyzeLightningTelemetry(
  station: WeatherStation,
  obs: CurrentObservation,
  frame: RadarSweepFrame,
  liveTickSec: number
): LightningTelemetryReport {
  const frameIndex = parseInt(frame.id.replace('FRAME-', ''), 10) || 1;
  const stationSeed = station.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const convectiveFactor = obs.conditionText.toLowerCase().includes('clear') ? 0.65 : 1.0;

  const strikes: LightningStrike[] = [];
  const clusters: LightningClusterCell[] = [];

  frame.stormCells.forEach((cell: StormCell, cellIdx: number) => {
    const baseCount = Math.max(
      10,
      Math.round(((cell.maxDbz - 34) * 0.65 + cell.vilKgM2 * 0.16) * convectiveFactor)
    );
    let negCount = 0;
    let posCount = 0;
    let icCount = 0;
    let maxAbsKa = 0;

    for (let i = 0; i < baseCount; i++) {
      const seed = stationSeed * 31 + frameIndex * 101 + cellIdx * 503 + i * 17;
      const r1 = deterministicHash(seed + 1);
      const r2 = deterministicHash(seed + 2);
      const r3 = deterministicHash(seed + 3);
      const r4 = deterministicHash(seed + 4);
      const r5 = deterministicHash(seed + 5);

      // Classify stroke: ~64% IC, ~29% -CG, ~7% +CG (higher +CG ratio in stratiform anvil)
      let type: LightningStrokeType = 'IC';
      if (r1 > 0.91) {
        type = 'POS_CG';
      } else if (r1 > 0.61) {
        type = 'NEG_CG';
      }

      // Spatial scatter around storm core; +CG tends to strike further downrange in anvil
      const scatterAngle = r2 * Math.PI * 2;
      const scatterDist =
        type === 'POS_CG'
          ? 8 + r3 * 22
          : type === 'NEG_CG'
          ? 2 + r3 * 14
          : 1 + r3 * 11;

      const xKm = Number((cell.xKm + Math.cos(scatterAngle) * scatterDist).toFixed(1));
      const yKm = Number((cell.yKm + Math.sin(scatterAngle) * scatterDist).toFixed(1));
      const rangeKm = Number(Math.hypot(xKm, yKm).toFixed(1));
      const azimuthDeg = calcAzimuthDeg(xKm, yKm);
      const coords = offsetLatLon(station, xKm, yKm);

      // Smoothly cycle stroke age inside the 900s (15 min) operational window
      const rawAge = Math.floor(r4 * 890);
      const ageSec = (rawAge + liveTickSec * 4) % 900;

      const peakCurrentKa =
        type === 'POS_CG'
          ? Number((38 + r5 * 74).toFixed(1))
          : type === 'NEG_CG'
          ? Number((-(14 + r5 * 48)).toFixed(1))
          : Number((6 + r5 * 14).toFixed(1));

      if (Math.abs(peakCurrentKa) > maxAbsKa) maxAbsKa = Math.abs(peakCurrentKa);
      if (type === 'NEG_CG') negCount++;
      else if (type === 'POS_CG') posCount++;
      else icCount++;

      strikes.push({
        id: `LTG-${cell.id.replace('CELL-', 'C')}-${String(i + 1).padStart(2, '0')}`,
        type,
        polarity: type === 'POS_CG' ? '+' : type === 'NEG_CG' ? '-' : 'IC',
        peakCurrentKa,
        multiplicity: type === 'NEG_CG' ? 1 + Math.floor(r5 * 5) : 1,
        xKm,
        yKm,
        rangeKm,
        azimuthDeg,
        lat: coords.lat,
        lon: coords.lon,
        ageSec,
        sensorCount: 4 + Math.floor(r2 * 5),
        ellipseErrorKm: Number((0.2 + r3 * 0.7).toFixed(2)),
        cellId: cell.id,
        timestampUtc: formatUtcMinusSec(frame.timestamp, ageSec),
      });
    }

    const totalFlashes15m = negCount + posCount + icCount;
    const cgTotal = negCount + posCount;
    const cgRatePerMin = Number((cgTotal / 15).toFixed(1));
    const icRatePerMin = Number((icCount / 15).toFixed(1));

    clusters.push({
      cellId: cell.id,
      totalFlashes15m,
      cgRatePerMin,
      icRatePerMin,
      icToCgRatio: cgTotal > 0 ? Number((icCount / cgTotal).toFixed(1)) : icCount,
      positiveCgCount: posCount,
      maxPeakCurrentKa: Number(maxAbsKa.toFixed(1)),
      lightningJumpActive: cell.trend === 'Intensifying' && totalFlashes15m >= 22,
      closestDistanceKm: Number(Math.hypot(cell.xKm, cell.yKm).toFixed(1)),
    });
  });

  // Add 3 terminal-vicinity anvil / leading-edge strokes within 10-26 km so airport ramp proximity logic is active
  const nearSeeds = [
    { id: 'LTG-TMA-01', type: 'NEG_CG' as LightningStrokeType, angleDeg: 62, distKm: 13.4, ka: -36.4, mult: 3, baseAge: 28 },
    { id: 'LTG-TMA-02', type: 'POS_CG' as LightningStrokeType, angleDeg: 28, distKm: 18.9, ka: 74.2, mult: 1, baseAge: 112 },
    { id: 'LTG-TMA-03', type: 'NEG_CG' as LightningStrokeType, angleDeg: 215, distKm: 24.5, ka: -29.8, mult: 2, baseAge: 245 },
  ];

  nearSeeds.forEach((item, idx) => {
    const rad = ((item.angleDeg + frameIndex * 4 - 90) * Math.PI) / 180;
    const distKm = Math.max(6.8, Number((item.distKm - frameIndex * 0.45 * convectiveFactor).toFixed(1)));
    const xKm = Number((Math.cos(rad) * distKm).toFixed(1));
    const yKm = Number((Math.sin(rad) * distKm).toFixed(1));
    const coords = offsetLatLon(station, xKm, yKm);
    const ageSec = (item.baseAge + liveTickSec * 3 + idx * 11) % 900;

    strikes.push({
      id: item.id,
      type: item.type,
      polarity: item.type === 'POS_CG' ? '+' : '-',
      peakCurrentKa: item.ka,
      multiplicity: item.mult,
      xKm,
      yKm,
      rangeKm: distKm,
      azimuthDeg: calcAzimuthDeg(xKm, yKm),
      lat: coords.lat,
      lon: coords.lon,
      ageSec,
      sensorCount: 7,
      ellipseErrorKm: 0.24,
      cellId: 'TMA-ANVIL',
      timestampUtc: formatUtcMinusSec(frame.timestamp, ageSec),
    });
  });

  // Sort most recent strokes first
  strikes.sort((a, b) => a.ageSec - b.ageSec);

  const cgStrikes = strikes.filter((s) => s.type !== 'IC');
  const negCgCount = strikes.filter((s) => s.type === 'NEG_CG').length;
  const posCgCount = strikes.filter((s) => s.type === 'POS_CG').length;
  const icCount = strikes.filter((s) => s.type === 'IC').length;

  let closestCg: LightningStrike | null = null;
  cgStrikes.forEach((s) => {
    if (!closestCg || s.rangeKm < closestCg.rangeKm) {
      closestCg = s;
    }
  });

  const closestCgKm = closestCg ? (closestCg as LightningStrike).rangeKm : null;
  const closestStrokeId = closestCg ? (closestCg as LightningStrike).id : null;

  let level: AirportLightningStatus['level'] = 'ALL_CLEAR';
  let label = 'ALL CLEAR (>30 KM)';
  if (closestCgKm !== null) {
    if (closestCgKm <= 8) {
      level = 'GROUND_STOP_8KM';
      label = 'RAMP GROUND STOP (<=8 KM)';
    } else if (closestCgKm <= 15) {
      level = 'RAMP_STOP_15KM';
      label = 'TERMINAL LIGHTNING ALERT (<=15 KM)';
    } else if (closestCgKm <= 30) {
      level = 'ADVISORY_30KM';
      label = 'VICINITY ADVISORY (<=30 KM)';
    }
  }

  // Standard 30-minute (1800s) lightning all-clear wait based on newest CG within 15 km
  const recentThreatCg = cgStrikes.find((s) => s.rangeKm <= 15);
  const allClearWaitSec = recentThreatCg ? Math.max(0, 1800 - recentThreatCg.ageSec) : 0;

  const peakCurrentKa = strikes.reduce(
    (max, s) => (Math.abs(s.peakCurrentKa) > Math.abs(max) ? s.peakCurrentKa : max),
    0
  );

  // Build 6 two-and-a-half-minute time bins (oldest on left: -15m -> Now on right)
  const bucketLabels = ['-15m', '-12.5m', '-10m', '-7.5m', '-5m', '-2.5m'];
  const histogramBins: LightningHistogramBin[] = bucketLabels.map((bucketLabel, idx) => {
    const minAge = (5 - idx) * 150;
    const maxAge = minAge + 150;
    const inBin = strikes.filter((s) => s.ageSec >= minAge && s.ageSec < maxAge);
    return {
      bucketLabel,
      negCg: inBin.filter((s) => s.type === 'NEG_CG').length,
      posCg: inBin.filter((s) => s.type === 'POS_CG').length,
      ic: inBin.filter((s) => s.type === 'IC').length,
    };
  });

  // Compute Cloud-to-Ground (CG) flash density per 100 km^2 / hr around storm cores and 25 km TMA
  const coreRadiusKm = 18;
  const coreArea100Km2Hr = ((Math.PI * coreRadiusKm * coreRadiusKm) / 100) * 0.25;
  const hotspots: CgDensityHotspot[] = frame.stormCells
    .map((cell) => {
      const inCore = cgStrikes.filter(
        (s) => Math.hypot(s.xKm - cell.xKm, s.yKm - cell.yKm) <= coreRadiusKm
      );
      const posInCore = inCore.filter((s) => s.type === 'POS_CG').length;
      return {
        cellId: cell.id,
        xKm: cell.xKm,
        yKm: cell.yKm,
        radiusKm: coreRadiusKm,
        cgCount15m: inCore.length,
        densityPer100Km2Hr: Number((inCore.length / coreArea100Km2Hr).toFixed(2)),
        posCgSharePct: inCore.length > 0 ? Math.round((posInCore / inCore.length) * 100) : 0,
      };
    })
    .sort((a, b) => b.densityPer100Km2Hr - a.densityPer100Km2Hr);

  const tmaRadiusKm = 25;
  const tmaArea100Km2Hr = ((Math.PI * tmaRadiusKm * tmaRadiusKm) / 100) * 0.25;
  const tmaCgCount = cgStrikes.filter((s) => s.rangeKm <= tmaRadiusKm).length;
  const terminalDensityPer100Km2Hr = Number((tmaCgCount / tmaArea100Km2Hr).toFixed(2));
  const topHotspot = hotspots[0];

  return {
    strikes,
    clusters,
    airportStatus: {
      level,
      label,
      closestCgKm,
      closestStrokeId,
      allClearWaitSec,
      total15mFlashes: strikes.length,
      negCgCount,
      posCgCount,
      icCount,
      flashRatePerMin: Number((strikes.length / 15).toFixed(1)),
      peakCurrentKa,
    },
    histogramBins,
    cgDensity: {
      peakDensityPer100Km2Hr: topHotspot ? topHotspot.densityPer100Km2Hr : terminalDensityPer100Km2Hr,
      terminalDensityPer100Km2Hr,
      domainCgRatePerMin: Number((cgStrikes.length / 15).toFixed(2)),
      hotspotCellId: topHotspot ? topHotspot.cellId : null,
      hotspots,
    },
  };
}
