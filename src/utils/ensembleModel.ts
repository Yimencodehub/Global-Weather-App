import { CurrentObservation, DailyForecast, UnitSystem, WeatherStation } from '../types/weather';

export type EnsembleModelId = 'ecmwf-eps' | 'gefs' | 'mogreps' | 'graphcast';
export type EnsembleVariable = 'temp' | 'precip' | 'wind';

export interface EnsembleTimestep {
  stepLabel: string;
  dayHorizon: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  control: number;
  mean: number;
  spreadStd: number;
  p10p90Band: [number, number];
  p25p75Band: [number, number];
  exceedanceProbPct: number;
  m0: number;
  m1: number;
  m2: number;
  m3: number;
  m4: number;
  m5: number;
  m6: number;
  m7: number;
  m8: number;
  m9: number;
  m10: number;
  m11: number;
  m12: number;
  m13: number;
  m14: number;
  m15: number;
}

export interface EnsembleSummary {
  modelId: EnsembleModelId;
  modelName: string;
  totalMembers: number;
  plottedMembers: number;
  variable: EnsembleVariable;
  variableTitle: string;
  unitLabel: string;
  exceedanceThresholdLabel: string;
  meanSpread: number;
  maxSpread: number;
  consensusPct: number;
  outlierCount: number;
  peakExceedancePct: number;
  spreadClassification: 'Low' | 'Moderate' | 'High' | 'Divergent';
  series: EnsembleTimestep[];
}

export const ENSEMBLE_MODELS: Record<
  EnsembleModelId,
  { name: string; shortLabel: string; members: number; spreadMultiplier: number; biasOffset: number }
> = {
  'ecmwf-eps': {
    name: 'ECMWF EPS (51-Member)',
    shortLabel: 'ECMWF EPS',
    members: 51,
    spreadMultiplier: 1.0,
    biasOffset: 0.0,
  },
  gefs: {
    name: 'GFS / NCEP GEFS (31-Member)',
    shortLabel: 'GFS (GEFS)',
    members: 31,
    spreadMultiplier: 1.18,
    biasOffset: 0.25,
  },
  mogreps: {
    name: 'UKMO MOGREPS-G (18-Member)',
    shortLabel: 'MOGREPS-G',
    members: 18,
    spreadMultiplier: 1.12,
    biasOffset: -0.2,
  },
  graphcast: {
    name: 'GraphCast AI Ensemble (24-Member)',
    shortLabel: 'GraphCast AI',
    members: 24,
    spreadMultiplier: 0.86,
    biasOffset: 0.1,
  },
};

function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function convertValue(valMetric: number, variable: EnsembleVariable, unit: UnitSystem): number {
  if (unit === 'metric') return Number(valMetric.toFixed(1));
  if (variable === 'temp') return Number(((valMetric * 9) / 5 + 32).toFixed(1));
  if (variable === 'precip') return Number((valMetric / 25.4).toFixed(2));
  return Number((valMetric * 0.621371).toFixed(1));
}

function convertSpread(deltaMetric: number, variable: EnsembleVariable, unit: UnitSystem): number {
  if (unit === 'metric') return Number(deltaMetric.toFixed(1));
  if (variable === 'temp') return Number((deltaMetric * 1.8).toFixed(1));
  if (variable === 'precip') return Number((deltaMetric / 25.4).toFixed(2));
  return Number((deltaMetric * 0.621371).toFixed(1));
}

export function buildEnsembleAnalysis(
  station: WeatherStation,
  observation: CurrentObservation,
  dailyForecast: DailyForecast[],
  modelId: EnsembleModelId,
  variable: EnsembleVariable,
  unit: UnitSystem
): EnsembleSummary {
  const modelMeta = ENSEMBLE_MODELS[modelId];
  const stationSeed = station.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const totalSteps = 21; // 0 to +10 days every 12h
  const plottedMembers = 16;

  // High-impact threshold in metric units
  const metricThreshold =
    variable === 'temp'
      ? Math.round(observation.temperatureC + 3.5)
      : variable === 'precip'
      ? 10.0
      : 45.0;

  const exceedanceThresholdLabel =
    variable === 'temp'
      ? `P(T > ${convertValue(metricThreshold, 'temp', unit)}°${unit === 'metric' ? 'C' : 'F'})`
      : variable === 'precip'
      ? `P(Rain > ${unit === 'metric' ? '10 mm' : '0.39 in'})`
      : `P(Wind > ${convertValue(metricThreshold, 'wind', unit)} ${unit === 'metric' ? 'km/h' : 'mph'})`;

  const unitLabel =
    variable === 'temp'
      ? unit === 'metric'
        ? '°C'
        : '°F'
      : variable === 'precip'
      ? unit === 'metric'
        ? 'mm'
        : 'in'
      : unit === 'metric'
      ? 'km/h'
      : 'mph';

  const variableTitle =
    variable === 'temp'
      ? '2m Air Temperature'
      : variable === 'precip'
      ? '12h Accumulated Precipitation'
      : '10m Sustained Wind Speed';

  const series: EnsembleTimestep[] = [];
  let sumSpreadMetric = 0;
  let maxSpreadMetric = 0;
  let peakExceedancePct = 0;

  // Persistent per-member bias & synoptic wave phase for coherent spaghetti curves
  const memberRegime = Array.from({ length: modelMeta.members }, (_, m) => ({
    drift: seededNoise(stationSeed + m * 17 + 3),
    phase: seededNoise(stationSeed + m * 31 + 9) * Math.PI,
    amp: 0.65 + Math.abs(seededNoise(stationSeed + m * 43 + 5)) * 0.85,
  }));

  for (let step = 0; step < totalSteps; step++) {
    const dayHorizon = step * 0.5;
    const hasDaily = Array.isArray(dailyForecast) && dailyForecast.length > 0;
    const dayIdx = hasDaily ? Math.min(dailyForecast.length - 1, Math.floor(dayHorizon)) : 0;
    const nextDayIdx = hasDaily ? Math.min(dailyForecast.length - 1, dayIdx + 1) : 0;
    const frac = dayHorizon - dayIdx;
    const dayCur = hasDaily ? dailyForecast[dayIdx] : undefined;
    const dayNext = hasDaily ? dailyForecast[nextDayIdx] : undefined;

    let baselineMetric = 0;
    if (variable === 'temp') {
      const fallbackMean = observation.temperatureC - 1.5;
      const curMean = dayCur ? (dayCur.tempMaxC + dayCur.tempMinC) / 2 : fallbackMean;
      const nextMean = dayNext ? (dayNext.tempMaxC + dayNext.tempMinC) / 2 : fallbackMean;
      const diurnalSwing = step % 2 === 1 ? 1.9 : -1.4;
      baselineMetric =
        step === 0
          ? observation.temperatureC
          : curMean * (1 - frac) + nextMean * frac + diurnalSwing;
    } else if (variable === 'precip') {
      const pCur = (dayCur?.precipMm ?? observation.precipAccum24hMm) * 0.52;
      const pNext = (dayNext?.precipMm ?? observation.precipAccum24hMm) * 0.52;
      baselineMetric = Math.max(0, pCur * (1 - frac) + pNext * frac);
    } else {
      const wCur = (dayCur?.windMaxKmh ?? observation.windGustKmh) * 0.72;
      const wNext = (dayNext?.windMaxKmh ?? observation.windGustKmh) * 0.72;
      baselineMetric =
        step === 0
          ? observation.windSpeedKmh
          : Math.max(4, wCur * (1 - frac) + wNext * frac);
    }

    // Spread grows nonlinearly with forecast lead time
    const leadGrowth = Math.pow(dayHorizon / 10, 0.85);
    const baseSigmaMetric =
      variable === 'temp'
        ? (0.35 + leadGrowth * 3.85) * modelMeta.spreadMultiplier
        : variable === 'precip'
        ? (0.4 + leadGrowth * Math.max(3.5, baselineMetric * 0.78)) * modelMeta.spreadMultiplier
        : (1.8 + leadGrowth * 14.5) * modelMeta.spreadMultiplier;

    const controlMetric =
      baselineMetric +
      modelMeta.biasOffset * (variable === 'wind' ? 2.5 : 1.0) +
      Math.sin(dayHorizon * 0.65 + stationSeed * 0.05) * baseSigmaMetric * 0.18;

    const memberValuesMetric: number[] = [];
    let exceedCount = 0;

    for (let m = 0; m < modelMeta.members; m++) {
      const reg = memberRegime[m];
      const waveTerm = Math.sin(dayHorizon * 0.7 + reg.phase) * 0.55;
      const driftTerm = reg.drift * leadGrowth * 1.15;
      const microPerturb = seededNoise(stationSeed + step * 97 + m * 13) * 0.25;
      const offset = (waveTerm + driftTerm + microPerturb) * baseSigmaMetric * reg.amp;

      let valMetric = baselineMetric + offset;
      if (variable === 'precip') {
        valMetric = Math.max(0, valMetric);
      } else if (variable === 'wind') {
        valMetric = Math.max(2, valMetric);
      }
      memberValuesMetric.push(valMetric);
      if (valMetric > metricThreshold) {
        exceedCount += 1;
      }
    }

    const sorted = [...memberValuesMetric].sort((a, b) => a - b);
    const p10M = quantile(sorted, 0.1);
    const p25M = quantile(sorted, 0.25);
    const p50M = quantile(sorted, 0.5);
    const p75M = quantile(sorted, 0.75);
    const p90M = quantile(sorted, 0.9);
    const meanM = memberValuesMetric.reduce((s, v) => s + v, 0) / memberValuesMetric.length;
    const varianceM =
      memberValuesMetric.reduce((s, v) => s + Math.pow(v - meanM, 2), 0) / memberValuesMetric.length;
    const spreadStdM = Math.sqrt(varianceM);

    sumSpreadMetric += spreadStdM;
    if (spreadStdM > maxSpreadMetric) maxSpreadMetric = spreadStdM;

    const exceedanceProbPct = Math.round((exceedCount / modelMeta.members) * 100);
    if (exceedanceProbPct > peakExceedancePct) peakExceedancePct = exceedanceProbPct;

    const p10 = convertValue(p10M, variable, unit);
    const p25 = convertValue(p25M, variable, unit);
    const p50 = convertValue(p50M, variable, unit);
    const p75 = convertValue(p75M, variable, unit);
    const p90 = convertValue(p90M, variable, unit);
    const control = convertValue(controlMetric, variable, unit);
    const mean = convertValue(meanM, variable, unit);
    const spreadStd = convertSpread(spreadStdM, variable, unit);

    const stepLabel =
      step === 0
        ? 'Now'
        : Number.isInteger(dayHorizon)
        ? `D+${dayHorizon}`
        : `+${Math.round(dayHorizon * 24)}h`;

    series.push({
      stepLabel,
      dayHorizon,
      p10,
      p25,
      p50,
      p75,
      p90,
      control,
      mean,
      spreadStd,
      p10p90Band: [p10, p90],
      p25p75Band: [p25, p75],
      exceedanceProbPct,
      m0: convertValue(memberValuesMetric[0], variable, unit),
      m1: convertValue(memberValuesMetric[1], variable, unit),
      m2: convertValue(memberValuesMetric[2], variable, unit),
      m3: convertValue(memberValuesMetric[3], variable, unit),
      m4: convertValue(memberValuesMetric[4], variable, unit),
      m5: convertValue(memberValuesMetric[5], variable, unit),
      m6: convertValue(memberValuesMetric[6], variable, unit),
      m7: convertValue(memberValuesMetric[7], variable, unit),
      m8: convertValue(memberValuesMetric[8], variable, unit),
      m9: convertValue(memberValuesMetric[9], variable, unit),
      m10: convertValue(memberValuesMetric[10], variable, unit),
      m11: convertValue(memberValuesMetric[11], variable, unit),
      m12: convertValue(memberValuesMetric[12], variable, unit),
      m13: convertValue(memberValuesMetric[13], variable, unit),
      m14: convertValue(memberValuesMetric[14], variable, unit),
      m15: convertValue(memberValuesMetric[15], variable, unit),
    });
  }

  const meanSpreadMetric = sumSpreadMetric / totalSteps;
  const spreadThresholdHigh = variable === 'temp' ? 2.6 : variable === 'precip' ? 4.8 : 9.5;
  const spreadThresholdMod = variable === 'temp' ? 1.6 : variable === 'precip' ? 2.5 : 5.5;

  const spreadClassification: EnsembleSummary['spreadClassification'] =
    meanSpreadMetric >= spreadThresholdHigh * 1.25
      ? 'Divergent'
      : meanSpreadMetric >= spreadThresholdHigh
      ? 'High'
      : meanSpreadMetric >= spreadThresholdMod
      ? 'Moderate'
      : 'Low';

  const consensusPct = Number(
    Math.max(58, Math.min(97.5, 96.5 - (meanSpreadMetric / spreadThresholdHigh) * 21)).toFixed(1)
  );
  const outlierCount = Math.max(
    1,
    Math.min(Math.round(modelMeta.members * 0.25), Math.round((meanSpreadMetric / spreadThresholdMod) * 2))
  );

  return {
    modelId,
    modelName: modelMeta.name,
    totalMembers: modelMeta.members,
    plottedMembers,
    variable,
    variableTitle,
    unitLabel,
    exceedanceThresholdLabel,
    meanSpread: convertSpread(meanSpreadMetric, variable, unit),
    maxSpread: convertSpread(maxSpreadMetric, variable, unit),
    consensusPct,
    outlierCount,
    peakExceedancePct,
    spreadClassification,
    series,
  };
}

export interface DualEnsembleTimestep {
  stepLabel: string;
  dayHorizon: number;
  ecmwfP10: number;
  ecmwfP50: number;
  ecmwfP90: number;
  ecmwfControl: number;
  ecmwfBand: [number, number];
  ecmwfSpreadStd: number;
  ecmwfExceedPct: number;
  gfsP10: number;
  gfsP50: number;
  gfsP90: number;
  gfsControl: number;
  gfsBand: [number, number];
  gfsSpreadStd: number;
  gfsExceedPct: number;
  deltaMean: number;
  ecmwf_m0: number;
  ecmwf_m1: number;
  ecmwf_m2: number;
  ecmwf_m3: number;
  ecmwf_m4: number;
  ecmwf_m5: number;
  ecmwf_m6: number;
  ecmwf_m7: number;
  gfs_m0: number;
  gfs_m1: number;
  gfs_m2: number;
  gfs_m3: number;
  gfs_m4: number;
  gfs_m5: number;
  gfs_m6: number;
  gfs_m7: number;
}

export interface DualEnsembleComparison {
  variable: EnsembleVariable;
  variableTitle: string;
  unitLabel: string;
  exceedanceThresholdLabel: string;
  ecmwf: EnsembleSummary;
  gfs: EnsembleSummary;
  meanInterModelDelta: number;
  maxInterModelDelta: number;
  consensusAgreementPct: number;
  series: DualEnsembleTimestep[];
}

export function buildDualEnsembleComparison(
  station: WeatherStation,
  observation: CurrentObservation,
  dailyForecast: DailyForecast[],
  variable: EnsembleVariable,
  unit: UnitSystem
): DualEnsembleComparison {
  const ecmwf = buildEnsembleAnalysis(station, observation, dailyForecast, 'ecmwf-eps', variable, unit);
  const gfs = buildEnsembleAnalysis(station, observation, dailyForecast, 'gefs', variable, unit);

  let sumAbsDelta = 0;
  let maxAbsDelta = 0;

  const series: DualEnsembleTimestep[] = ecmwf.series.map((eRow, idx) => {
    const gRow = gfs.series[idx] ?? eRow;
    const deltaMean = Number((gRow.p50 - eRow.p50).toFixed(2));
    const absDelta = Math.abs(deltaMean);
    sumAbsDelta += absDelta;
    if (absDelta > maxAbsDelta) maxAbsDelta = absDelta;

    return {
      stepLabel: eRow.stepLabel,
      dayHorizon: eRow.dayHorizon,
      ecmwfP10: eRow.p10,
      ecmwfP50: eRow.p50,
      ecmwfP90: eRow.p90,
      ecmwfControl: eRow.control,
      ecmwfBand: eRow.p10p90Band,
      ecmwfSpreadStd: eRow.spreadStd,
      ecmwfExceedPct: eRow.exceedanceProbPct,
      gfsP10: gRow.p10,
      gfsP50: gRow.p50,
      gfsP90: gRow.p90,
      gfsControl: gRow.control,
      gfsBand: gRow.p10p90Band,
      gfsSpreadStd: gRow.spreadStd,
      gfsExceedPct: gRow.exceedanceProbPct,
      deltaMean,
      ecmwf_m0: eRow.m0,
      ecmwf_m1: eRow.m1,
      ecmwf_m2: eRow.m2,
      ecmwf_m3: eRow.m3,
      ecmwf_m4: eRow.m4,
      ecmwf_m5: eRow.m5,
      ecmwf_m6: eRow.m6,
      ecmwf_m7: eRow.m7,
      gfs_m0: gRow.m0,
      gfs_m1: gRow.m1,
      gfs_m2: gRow.m2,
      gfs_m3: gRow.m3,
      gfs_m4: gRow.m4,
      gfs_m5: gRow.m5,
      gfs_m6: gRow.m6,
      gfs_m7: gRow.m7,
    };
  });

  const meanInterModelDelta = Number((sumAbsDelta / Math.max(1, series.length)).toFixed(2));
  const maxInterModelDelta = Number(maxAbsDelta.toFixed(2));
  const combinedMeanSpread = (ecmwf.meanSpread + gfs.meanSpread) / 2;
  const consensusAgreementPct = Number(
    Math.max(
      52,
      Math.min(98.5, 97 - (meanInterModelDelta / Math.max(0.5, combinedMeanSpread)) * 18)
    ).toFixed(1)
  );

  return {
    variable,
    variableTitle: ecmwf.variableTitle,
    unitLabel: ecmwf.unitLabel,
    exceedanceThresholdLabel: ecmwf.exceedanceThresholdLabel,
    ecmwf,
    gfs,
    meanInterModelDelta,
    maxInterModelDelta,
    consensusAgreementPct,
    series,
  };
}

