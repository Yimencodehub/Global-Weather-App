import { CurrentObservation, WeatherStation } from '../types/weather';

export interface HourlyCgLightningBin {
  hourIndex: number;
  hourLabel: string;
  relativeLabel: string;
  negCgCount: number;
  posCgCount: number;
  totalCgCount: number;
  movingAvgCg: number;
  cgDensityPer100Km2Hr: number;
  peakCurrentKa: number;
  avgMultiplicity: number;
  severeBreach: boolean;
}

export interface Lightning24hHistoryReport {
  stationId: string;
  stationIcao: string;
  domainRadiusKm: number;
  severeDensityThreshold: number;
  bins: HourlyCgLightningBin[];
  summary: {
    total24hCg: number;
    totalNegCg: number;
    totalPosCg: number;
    posCgSharePct: number;
    peakHourCount: number;
    peakHourLabel: string;
    peakDensityPer100Km2Hr: number;
    peakPositiveKa: number;
    breachHoursCount: number;
    latestHourTrendPct: number;
  };
}

function hashSeed(n: number): number {
  const x = Math.sin(n * 17.312 + 49.811) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Generates a realistic, station-calibrated 24-hour historical Cloud-to-Ground (CG)
 * lightning strike frequency series within a 50 km Terminal Area domain.
 */
export function generate24hCgLightningHistory(
  station: WeatherStation,
  obs: CurrentObservation,
  severeDensityThreshold = 3.5
): Lightning24hHistoryReport {
  const stationSeed = station.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const condLower = obs.conditionText.toLowerCase();
  const isStormy =
    condLower.includes('thunder') ||
    condLower.includes('storm') ||
    condLower.includes('rain') ||
    condLower.includes('squall') ||
    obs.precipRateMmH > 0.5;
  const latFactor = Math.abs(station.lat) < 25 ? 1.25 : 0.92;
  const activityScale = (isStormy ? 1.28 : 0.72) * latFactor;

  const domainRadiusKm = 50;
  const domainArea100Km2 = (Math.PI * domainRadiusKm * domainRadiusKm) / 100; // ~78.54 units of 100 km^2

  const now = new Date();
  const rawBins: Omit<HourlyCgLightningBin, 'movingAvgCg'>[] = [];

  for (let i = 0; i < 24; i++) {
    const hoursAgo = 23 - i;
    const binTime = new Date(now.getTime() - hoursAgo * 3600 * 1000);
    const utcHour = binTime.getUTCHours();
    const hourLabel = `${String(utcHour).padStart(2, '0')}:00`;
    const relativeLabel = hoursAgo === 0 ? 'Now' : `-${hoursAgo}h`;

    const r1 = hashSeed(stationSeed * 13 + i * 29 + 1);
    const r2 = hashSeed(stationSeed * 19 + i * 37 + 2);
    const r3 = hashSeed(stationSeed * 23 + i * 41 + 3);

    // Diurnal afternoon/evening convective pulse + two synoptic mesoscale surges across 24h
    const diurnalWave = Math.max(0.15, Math.sin(((utcHour - 10) / 24) * Math.PI * 2) * 0.5 + 0.65);
    const earlyWave = Math.exp(-Math.pow((i - 8) / 2.6, 2)) * 215;
    const recentSurge = Math.exp(-Math.pow((i - 20.5) / 2.9, 2)) * 310;
    const tailActive = i >= 22 ? (isStormy ? 165 : 55) : 0;

    const baseRate = (18 + r1 * 26) * diurnalWave + (earlyWave + recentSurge + tailActive) * activityScale;
    const totalCgCount = Math.max(4, Math.round(baseRate));

    // +CG percentage rises during mature/dissipating stratiform anvil phases (10%-22%)
    const posRatio = Math.min(0.28, Math.max(0.08, 0.11 + (i > 17 ? 0.06 : 0) + (r2 - 0.5) * 0.07));
    const posCgCount = Math.max(1, Math.round(totalCgCount * posRatio));
    const negCgCount = Math.max(0, totalCgCount - posCgCount);

    const cgDensityPer100Km2Hr = Number((totalCgCount / domainArea100Km2).toFixed(2));
    const peakCurrentKa = Number(
      (42 + Math.min(68, totalCgCount * 0.12) + r3 * 24).toFixed(1)
    );
    const avgMultiplicity = Number((1.9 + r1 * 1.6 + (totalCgCount > 180 ? 0.6 : 0)).toFixed(1));

    rawBins.push({
      hourIndex: i,
      hourLabel,
      relativeLabel,
      negCgCount,
      posCgCount,
      totalCgCount,
      cgDensityPer100Km2Hr,
      peakCurrentKa,
      avgMultiplicity,
      severeBreach: cgDensityPer100Km2Hr >= severeDensityThreshold,
    });
  }

  // 3-hour centered moving average
  const bins: HourlyCgLightningBin[] = rawBins.map((bin, idx) => {
    const start = Math.max(0, idx - 1);
    const end = Math.min(rawBins.length - 1, idx + 1);
    let sum = 0;
    let count = 0;
    for (let j = start; j <= end; j++) {
      sum += rawBins[j].totalCgCount;
      count++;
    }
    return {
      ...bin,
      movingAvgCg: Math.round(sum / count),
    };
  });

  const total24hCg = bins.reduce((acc, b) => acc + b.totalCgCount, 0);
  const totalNegCg = bins.reduce((acc, b) => acc + b.negCgCount, 0);
  const totalPosCg = bins.reduce((acc, b) => acc + b.posCgCount, 0);
  const peakBin = bins.reduce((best, b) => (b.totalCgCount > best.totalCgCount ? b : best), bins[0]);
  const peakDensityPer100Km2Hr = Math.max(...bins.map((b) => b.cgDensityPer100Km2Hr));
  const peakPositiveKa = Math.max(...bins.map((b) => b.peakCurrentKa));
  const breachHoursCount = bins.filter((b) => b.severeBreach).length;

  const latest = bins[bins.length - 1];
  const prev3Avg =
    bins.slice(-4, -1).reduce((acc, b) => acc + b.totalCgCount, 0) / Math.max(1, bins.slice(-4, -1).length);
  const latestHourTrendPct =
    prev3Avg > 0 ? Math.round(((latest.totalCgCount - prev3Avg) / prev3Avg) * 100) : 0;

  return {
    stationId: station.id,
    stationIcao: station.icao,
    domainRadiusKm,
    severeDensityThreshold,
    bins,
    summary: {
      total24hCg,
      totalNegCg,
      totalPosCg,
      posCgSharePct: total24hCg > 0 ? Math.round((totalPosCg / total24hCg) * 100) : 0,
      peakHourCount: peakBin.totalCgCount,
      peakHourLabel: `${peakBin.hourLabel} UTC (${peakBin.relativeLabel})`,
      peakDensityPer100Km2Hr,
      peakPositiveKa,
      breachHoursCount,
      latestHourTrendPct,
    },
  };
}
