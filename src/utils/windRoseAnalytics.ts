import { CurrentObservation, DailyForecast, HourlyForecast, UnitSystem, WeatherStation } from '../types/weather';

export const COMPASS_SECTORS_16 = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
] as const;

export type CompassSector16 = (typeof COMPASS_SECTORS_16)[number];
export type WindRoseWindow = '24h' | '7d' | '30d' | 'timeline';

export interface SpeedBracketMeta {
  id: string;
  minKmh: number;
  maxKmh: number;
  labelMetric: string;
  labelImperial: string;
  color: string;
  textColor: string;
}

export const WIND_SPEED_BRACKETS: SpeedBracketMeta[] = [
  {
    id: 'b1',
    minKmh: 4,
    maxKmh: 15,
    labelMetric: '4–15 km/h',
    labelImperial: '2–9 mph',
    color: '#38bdf8', // Sky 400
    textColor: 'text-sky-300',
  },
  {
    id: 'b2',
    minKmh: 15,
    maxKmh: 28,
    labelMetric: '15–28 km/h',
    labelImperial: '9–17 mph',
    color: '#2dd4bf', // Teal 400
    textColor: 'text-teal-300',
  },
  {
    id: 'b3',
    minKmh: 28,
    maxKmh: 45,
    labelMetric: '28–45 km/h',
    labelImperial: '17–28 mph',
    color: '#fbbf24', // Amber 400
    textColor: 'text-amber-300',
  },
  {
    id: 'b4',
    minKmh: 45,
    maxKmh: 65,
    labelMetric: '45–65 km/h',
    labelImperial: '28–40 mph',
    color: '#f97316', // Orange 500
    textColor: 'text-orange-300',
  },
  {
    id: 'b5',
    minKmh: 65,
    maxKmh: Infinity,
    labelMetric: '65+ km/h',
    labelImperial: '40+ mph',
    color: '#f43f5e', // Rose 500
    textColor: 'text-rose-300',
  },
];

export interface WindRoseSectorDatum {
  sector: CompassSector16;
  index: number;
  angleDeg: number;
  totalPct: number;
  bracketPcts: number[]; // length === WIND_SPEED_BRACKETS.length
  meanSpeedKmh: number;
  peakGustKmh: number;
  sampleCount: number;
}

export interface WindRoseSummary {
  stationId: string;
  window: WindRoseWindow;
  sectors: WindRoseSectorDatum[];
  maxSectorPct: number;
  calmPct: number;
  prevailingSector: CompassSector16;
  prevailingAngleDeg: number;
  prevailingPct: number;
  secondarySector: CompassSector16;
  secondaryPct: number;
  vectorMeanSpeedKmh: number;
  scalarMeanSpeedKmh: number;
  persistenceRatio: number; // 0..1 (vector mean / scalar mean)
  peakObservedGustKmh: number;
  totalSamples: number;
}

function cardinalToDeg(cardinal: string, fallbackDeg: number): number {
  const idx = COMPASS_SECTORS_16.indexOf(cardinal.toUpperCase() as CompassSector16);
  if (idx >= 0) return idx * 22.5;
  const map8: Record<string, number> = {
    N: 0,
    NE: 45,
    E: 90,
    SE: 135,
    S: 180,
    SW: 225,
    W: 270,
    NW: 315,
  };
  return map8[cardinal.toUpperCase()] ?? fallbackDeg;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(((a - b + 540) % 360) - 180);
  return diff;
}

/**
 * Generates a realistic 16-sector frequency distribution & speed bracket matrix
 * anchored to the active station's observed wind vector, forecast trajectory, and timeline shift.
 */
export function computeWindRoseSummary(
  station: WeatherStation,
  obs: CurrentObservation,
  hourly: HourlyForecast[],
  daily: DailyForecast[],
  windowMode: WindRoseWindow,
  timelineOffsetHours: number
): WindRoseSummary {
  const totalSamples =
    windowMode === '24h' ? 96 : windowMode === '7d' ? 672 : windowMode === '30d' ? 2880 : 48;

  // Deterministic station seed for repeatable synoptic climate signatures
  let seed = 0;
  for (let i = 0; i < station.id.length; i++) {
    seed = (seed * 31 + station.id.charCodeAt(i)) % 9973;
  }

  // Timeline synoptic backing/veering shift
  const shiftDeg = windowMode === 'timeline' ? timelineOffsetHours * 3.5 : timelineOffsetHours * 1.1;
  const primaryDir = (obs.windDirectionDeg + shiftDeg + 360) % 360;

  // Secondary synoptic return flow (e.g. sea breeze / nocturnal drainage / frontal pre-trough)
  const secondaryOffset = station.lat >= 0 ? 115 : -115;
  const secondaryDir = (primaryDir + secondaryOffset + (seed % 35) - 17 + 360) % 360;

  // Compute reference speed scale from obs + hourly + daily
  const hourlyAvg =
    hourly.length > 0
      ? hourly.slice(0, 12).reduce((acc, h) => acc + h.windSpeedKmh, 0) / Math.min(12, hourly.length)
      : obs.windSpeedKmh;
  const dailyMaxAvg =
    daily.length > 0
      ? daily.slice(0, 7).reduce((acc, d) => acc + d.windMaxKmh, 0) / Math.min(7, daily.length)
      : obs.windGustKmh;

  const baseSpeedKmh =
    windowMode === '24h'
      ? obs.windSpeedKmh * 0.65 + hourlyAvg * 0.35
      : windowMode === 'timeline'
      ? Math.max(8, obs.windSpeedKmh + Math.sin(timelineOffsetHours * 0.25) * 9)
      : windowMode === '7d'
      ? hourlyAvg * 0.55 + dailyMaxAvg * 0.45
      : obs.windSpeedKmh * 0.5 + dailyMaxAvg * 0.42;

  // Calm share scales inversely with mean wind speed
  const calmRaw = Math.max(1.2, Math.min(14.5, 16 - baseSpeedKmh * 0.38));
  const calmPct = Math.round(calmRaw * 10) / 10;
  const activeWindPct = 100 - calmPct;

  // Hourly forecast directional reinforcement
  const hourlyDirCounts = new Array(16).fill(0);
  hourly.slice(0, 12).forEach((h) => {
    const deg = cardinalToDeg(h.windDirection, primaryDir);
    const sIdx = Math.round(((deg + shiftDeg + 360) % 360) / 22.5) % 16;
    hourlyDirCounts[sIdx] += 1;
  });

  // Sector weights across 16 directions
  const spreadPrimary = windowMode === '30d' ? 38 : windowMode === '7d' ? 31 : 24;
  const spreadSecondary = windowMode === '30d' ? 34 : 26;
  const secondaryWeight = windowMode === '30d' ? 0.48 : windowMode === '7d' ? 0.36 : 0.22;

  const rawWeights = COMPASS_SECTORS_16.map((_, idx) => {
    const sectorDeg = idx * 22.5;
    const d1 = angularDiffDeg(sectorDeg, primaryDir);
    const d2 = angularDiffDeg(sectorDeg, secondaryDir);
    const w1 = Math.exp(-(d1 * d1) / (2 * spreadPrimary * spreadPrimary));
    const w2 = secondaryWeight * Math.exp(-(d2 * d2) / (2 * spreadSecondary * spreadSecondary));
    const hourlyBoost = hourlyDirCounts[idx] * 0.06;
    const terrainNoise = 0.035 + 0.025 * Math.sin(idx * 1.7 + seed * 0.13);
    return Math.max(0.02, w1 + w2 + hourlyBoost + terrainNoise);
  });

  const weightSum = rawWeights.reduce((a, b) => a + b, 0);

  let sumU = 0;
  let sumV = 0;
  let scalarSum = 0;
  let peakObservedGustKmh = obs.windGustKmh;

  const sectors: WindRoseSectorDatum[] = COMPASS_SECTORS_16.map((sector, idx) => {
    const angleDeg = idx * 22.5;
    const totalPct = Math.round(((rawWeights[idx] / weightSum) * activeWindPct) * 10) / 10;
    const sampleCount = Math.max(1, Math.round((totalPct / 100) * totalSamples));

    // Align speed slightly higher in prevailing direction & lower cross-wind
    const alignmentFactor =
      0.72 + 0.58 * Math.exp(-Math.pow(angularDiffDeg(angleDeg, primaryDir), 2) / (2 * 48 * 48));
    const meanSpeedKmh = Math.round(baseSpeedKmh * alignmentFactor * 10) / 10;
    const sectorGust = Math.round(meanSpeedKmh * (1.35 + (idx % 3) * 0.08));
    if (sectorGust > peakObservedGustKmh) {
      peakObservedGustKmh = sectorGust;
    }

    // Distribute sector's totalPct across the 5 speed brackets centered around meanSpeedKmh
    const bracketWeights = WIND_SPEED_BRACKETS.map((b) => {
      const center = b.maxKmh === Infinity ? 75 : (b.minKmh + b.maxKmh) / 2;
      const sigma = b.maxKmh === Infinity ? 22 : Math.max(9, (b.maxKmh - b.minKmh) * 0.95);
      const diff = center - meanSpeedKmh;
      return Math.exp(-(diff * diff) / (2 * sigma * sigma));
    });
    const bSum = bracketWeights.reduce((a, b) => a + b, 0) || 1;
    const bracketPcts = bracketWeights.map(
      (bw) => Math.round(((bw / bSum) * totalPct) * 100) / 100
    );

    const rad = (angleDeg * Math.PI) / 180;
    const weightShare = totalPct / 100;
    sumU += weightShare * meanSpeedKmh * Math.sin(rad);
    sumV += weightShare * meanSpeedKmh * Math.cos(rad);
    scalarSum += weightShare * meanSpeedKmh;

    return {
      sector,
      index: idx,
      angleDeg,
      totalPct,
      bracketPcts,
      meanSpeedKmh,
      peakGustKmh: sectorGust,
      sampleCount,
    };
  });

  const sortedByPct = [...sectors].sort((a, b) => b.totalPct - a.totalPct);
  const prevailing = sortedByPct[0];
  const secondary = sortedByPct[1];
  const maxSectorPct = Math.max(5, Math.ceil(prevailing.totalPct / 5) * 5);

  const vectorMag = Math.sqrt(sumU * sumU + sumV * sumV);
  const scalarMean = Math.max(0.1, scalarSum);
  const persistenceRatio = Math.max(0.05, Math.min(0.99, Math.round((vectorMag / scalarMean) * 100) / 100));

  return {
    stationId: station.id,
    window: windowMode,
    sectors,
    maxSectorPct,
    calmPct,
    prevailingSector: prevailing.sector,
    prevailingAngleDeg: prevailing.angleDeg,
    prevailingPct: prevailing.totalPct,
    secondarySector: secondary.sector,
    secondaryPct: secondary.totalPct,
    vectorMeanSpeedKmh: Math.round(vectorMag * 10) / 10,
    scalarMeanSpeedKmh: Math.round(scalarMean * 10) / 10,
    persistenceRatio,
    peakObservedGustKmh: Math.round(peakObservedGustKmh),
    totalSamples,
  };
}

export function formatSpeedValue(speedKmh: number, unit: UnitSystem): string {
  if (unit === 'metric') {
    return `${speedKmh.toFixed(1)} km/h`;
  }
  return `${(speedKmh * 0.621371).toFixed(1)} mph`;
}

export function buildWindRoseCsv(summary: WindRoseSummary, station: WeatherStation, unit: UnitSystem): string {
  const headers = [
    'station_icao',
    'window',
    'sector',
    'azimuth_deg',
    'total_frequency_pct',
    'mean_speed',
    'peak_gust',
    'samples',
    ...WIND_SPEED_BRACKETS.map((b) => (unit === 'metric' ? b.labelMetric : b.labelImperial)),
  ];

  const rows = summary.sectors.map((s) => [
    station.icao,
    summary.window,
    s.sector,
    s.angleDeg.toFixed(1),
    s.totalPct.toFixed(1),
    formatSpeedValue(s.meanSpeedKmh, unit),
    formatSpeedValue(s.peakGustKmh, unit),
    String(s.sampleCount),
    ...s.bracketPcts.map((bp) => bp.toFixed(2)),
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}
