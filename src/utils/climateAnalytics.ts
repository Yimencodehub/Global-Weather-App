import { ClimateTrendRecord, CurrentObservation, UnitSystem, WeatherStation } from '../types/weather';
import { MOCK_CLIMATE_TRENDS } from '../data/mockWeather';

export interface DecadalClimatePoint extends ClimateTrendRecord {
  yearLabel: string;
  meanTempDisplay: number;
  baselineTempDisplay: number;
  tempAnomalyDisplay: number;
  precipDisplay: number;
  baselinePrecipDisplay: number;
  precipAnomalyDisplay: number;
  precipPctDeparture: number;
  tempTrendLineDisplay: number;
}

export interface DecadalClimateSummary {
  station: WeatherStation;
  series: DecadalClimatePoint[];
  warmingSlopePerDecadeDisplay: number;
  latestTempAnomalyDisplay: number;
  meanTempAnomalyDisplay: number;
  latestSpi: number;
  latestDroughtCategory: ClimateTrendRecord['droughtCategory'];
  latestPrecipDisplay: number;
  latestBaselinePrecipDisplay: number;
  latestPrecipAnomalyDisplay: number;
  cumulativePrecipDeltaDisplay: number;
  wetYearsCount: number;
  dryYearsCount: number;
  recordCount: number;
}

function classifySpi(spi: number): ClimateTrendRecord['droughtCategory'] {
  if (spi <= -1.65) return 'Extreme Drought';
  if (spi <= -1.25) return 'Severe Drought';
  if (spi <= -0.65) return 'Moderate Drought';
  if (spi < 0.75) return 'Near Normal';
  if (spi < 1.35) return 'Moderately Wet';
  return 'Very Wet';
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Generates a full 10-year decadal climate anomaly time series (2017–2026)
 * calibrated to the selected weather station, filtered by the user's date range,
 * and formatted into metric (°C, mm) or imperial (°F, in) display units with an OLS warming trendline.
 */
export function buildDecadalClimateSeries(
  station: WeatherStation,
  observation: CurrentObservation,
  startYear: number,
  endYear: number,
  unit: UnitSystem
): DecadalClimateSummary {
  const latFactor = Math.abs(station.lat) / 60; // stronger polar/mid-lat amplification
  const stationSeed =
    station.icao.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 19;

  // Extend MOCK_CLIMATE_TRENDS backward cleanly to cover a full 10-year decade (2017–2026)
  const record2017: ClimateTrendRecord = {
    year: 2017,
    month: 6,
    meanTempC: 17.0,
    baselineTempC: 16.5,
    tempAnomalyC: 0.5,
    precipMm: 126,
    baselinePrecipMm: 135,
    precipAnomalyMm: -9,
    spi: -0.32,
    droughtCategory: 'Near Normal',
  };

  const fullDecadeBase: ClimateTrendRecord[] = [record2017, ...MOCK_CLIMATE_TRENDS];

  // Station-calibrated climatological normals (1991–2020 baseline)
  const stationBaseTempC = round1(Math.max(-2, Math.min(28, observation.temperatureC - 1.9)));
  const stationBasePrecipMm = Math.max(
    48,
    Math.round(95 + (1 - Math.min(0.85, latFactor * 0.6)) * 55 + (stationSeed % 7) * 5)
  );

  const calibratedFull: ClimateTrendRecord[] = fullDecadeBase.map((row, idx) => {
    const stationTempShift = (latFactor - 0.35) * 0.45 + ((stationSeed - 9) * 0.025);
    const oscillation = Math.sin((idx + stationSeed) * 0.9) * 0.14;
    const tempAnomalyC = round2(row.tempAnomalyC * (0.88 + latFactor * 0.38) + stationTempShift * 0.25 + oscillation);
    const meanTempC = round1(stationBaseTempC + tempAnomalyC);

    const precipScale = stationBasePrecipMm / row.baselinePrecipMm;
    const precipShift = Math.cos((idx + stationSeed) * 1.15) * 9;
    const precipAnomalyMm = round1(row.precipAnomalyMm * precipScale + precipShift);
    const precipMm = Math.max(12, Math.round(stationBasePrecipMm + precipAnomalyMm));
    const spi = round2(Math.max(-2.6, Math.min(2.6, (precipAnomalyMm / Math.max(25, stationBasePrecipMm * 0.26)))));

    return {
      year: row.year,
      month: row.month,
      meanTempC,
      baselineTempC: stationBaseTempC,
      tempAnomalyC,
      precipMm,
      baselinePrecipMm: stationBasePrecipMm,
      precipAnomalyMm,
      spi,
      droughtCategory: classifySpi(spi),
    };
  });

  const safeStart = Math.min(startYear, endYear);
  const safeEnd = Math.max(startYear, endYear);
  const filtered = calibratedFull.filter((r) => r.year >= safeStart && r.year <= safeEnd);
  const activeRows = filtered.length >= 2 ? filtered : calibratedFull;

  // Convert temperature anomalies & precip deviations into requested unit system
  const convertAbsTemp = (c: number) => (unit === 'imperial' ? round1((c * 9) / 5 + 32) : round1(c));
  const convertDeltaTemp = (dc: number) => (unit === 'imperial' ? round2(dc * 1.8) : round2(dc));
  const convertPrecip = (mm: number) => (unit === 'imperial' ? round2(mm / 25.4) : round1(mm));

  // Compute Ordinary Least Squares linear regression on temperature anomaly across active window
  const n = activeRows.length;
  const meanX = activeRows.reduce((s, r) => s + r.year, 0) / n;
  const meanY = activeRows.reduce((s, r) => s + convertDeltaTemp(r.tempAnomalyC), 0) / n;
  let num = 0;
  let den = 0;
  activeRows.forEach((r) => {
    const dx = r.year - meanX;
    const dy = convertDeltaTemp(r.tempAnomalyC) - meanY;
    num += dx * dy;
    den += dx * dx;
  });
  const slopePerYear = den > 0 ? num / den : 0;
  const intercept = meanY - slopePerYear * meanX;

  const series: DecadalClimatePoint[] = activeRows.map((r) => {
    const tempAnomalyDisplay = convertDeltaTemp(r.tempAnomalyC);
    const precipPctDeparture = round1((r.precipAnomalyMm / Math.max(1, r.baselinePrecipMm)) * 100);
    return {
      ...r,
      yearLabel: String(r.year),
      meanTempDisplay: convertAbsTemp(r.meanTempC),
      baselineTempDisplay: convertAbsTemp(r.baselineTempC),
      tempAnomalyDisplay,
      precipDisplay: convertPrecip(r.precipMm),
      baselinePrecipDisplay: convertPrecip(r.baselinePrecipMm),
      precipAnomalyDisplay: convertPrecip(r.precipAnomalyMm),
      precipPctDeparture,
      tempTrendLineDisplay: round2(slopePerYear * r.year + intercept),
    };
  });

  const latest = series[series.length - 1];
  const cumulativePrecipDeltaDisplay = round1(
    series.reduce((acc, p) => acc + p.precipAnomalyDisplay, 0)
  );
  const wetYearsCount = series.filter((p) => p.precipAnomalyMm > 0).length;
  const dryYearsCount = series.filter((p) => p.precipAnomalyMm < 0).length;

  return {
    station,
    series,
    warmingSlopePerDecadeDisplay: round2(slopePerYear * 10),
    latestTempAnomalyDisplay: latest.tempAnomalyDisplay,
    meanTempAnomalyDisplay: round2(meanY),
    latestSpi: latest.spi,
    latestDroughtCategory: latest.droughtCategory,
    latestPrecipDisplay: latest.precipDisplay,
    latestBaselinePrecipDisplay: latest.baselinePrecipDisplay,
    latestPrecipAnomalyDisplay: latest.precipAnomalyDisplay,
    cumulativePrecipDeltaDisplay,
    wetYearsCount,
    dryYearsCount,
    recordCount: 128400 + stationSeed * 1420,
  };
}

export type BaselinePeriodId = '1991-2020' | '1981-2010' | '1961-1990';

export interface BaselineNormalProfile {
  periodId: BaselinePeriodId;
  periodLabel: string;
  normalMeanTempC: number;
  tempSigmaC: number;
  normalDailyPrecipMm: number;
  precipSigmaMm: number;
  normalPressureHpa: number;
  pressureSigmaHpa: number;
  normalHumidityPct: number;
  humiditySigmaPct: number;
}

export interface AnomalyCalculationInput {
  station: WeatherStation;
  liveObservation: CurrentObservation;
  baselinePeriod: BaselinePeriodId;
  decadalSummary: DecadalClimateSummary;
  unit: UnitSystem;
  targetYear: number;
  rateMultiplier: number;
  observedTempCOverride?: number;
  observedPrecip24hMmOverride?: number;
  observedPressureHpaOverride?: number;
  observedHumidityPctOverride?: number;
}

export interface AnomalyMetricRow {
  id: 'temperature' | 'precipitation' | 'pressure' | 'humidity';
  label: string;
  unitLabel: string;
  baselineValue: number;
  observedValue: number;
  deltaValue: number;
  pctDeparture: number | null;
  zScore: number;
  percentile: number;
  classification: string;
  severity: 'cool' | 'nominal' | 'elevated' | 'extreme';
}

export interface AnomalyCalculationResult {
  baseline: BaselineNormalProfile;
  metrics: AnomalyMetricRow[];
  tempAnomalyDisplay: number;
  tempZScore: number;
  tempPercentile: number;
  returnPeriodYears: number;
  tempRegimeLabel: string;
  precipPctOfNormal: number;
  precipZScore: number;
  observedSlopePerDecadeDisplay: number;
  effectiveSlopePerDecadeDisplay: number;
  yearsAhead: number;
  projectedTempDisplay: number;
  projectedDeltaVsBaselineDisplay: number;
  baselineTempDisplay: number;
  observedTempDisplay: number;
  tempSigmaDisplay: number;
  projectedExceedancePct: number;
  distributionCurve: Array<{
    tempDisplay: number;
    baselineDensity: number;
    projectedDensity: number;
  }>;
}

/** Standard normal CDF approximation (Abramowitz & Stegun 7.1.26) */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const prob =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - prob : prob;
}

function classifyTempZScore(z: number): { label: string; severity: AnomalyMetricRow['severity'] } {
  if (z >= 2.0) return { label: 'Extreme Warm Departure', severity: 'extreme' };
  if (z >= 1.0) return { label: 'Significant Warm Anomaly', severity: 'elevated' };
  if (z <= -2.0) return { label: 'Extreme Cold Departure', severity: 'extreme' };
  if (z <= -1.0) return { label: 'Significant Cool Anomaly', severity: 'cool' };
  return { label: 'Within Normal Variance', severity: 'nominal' };
}

function classifyPrecipRatio(pctDeparture: number, z: number): { label: string; severity: AnomalyMetricRow['severity'] } {
  if (z >= 2.0 || pctDeparture >= 150) return { label: 'Extreme Wet Excess', severity: 'extreme' };
  if (z >= 0.85 || pctDeparture >= 45) return { label: 'Above-Normal Moisture', severity: 'elevated' };
  if (z <= -0.85 || pctDeparture <= -55) return { label: 'Precipitation Deficit', severity: 'cool' };
  return { label: 'Near Normal Precipitation', severity: 'nominal' };
}

/**
 * Derives station-specific 30-year WMO climatological normals for 1991-2020, 1981-2010,
 * and 1961-1990 baselines using station latitude, elevation, and seasonal cycle.
 */
export function computeBaselineNormalProfile(
  station: WeatherStation,
  observation: CurrentObservation,
  decadalSummary: DecadalClimateSummary,
  periodId: BaselinePeriodId
): BaselineNormalProfile {
  const base1991To2020MeanC = decadalSummary.series[0]?.baselineTempC ?? observation.temperatureC - 1.5;
  const periodOffsetC =
    periodId === '1991-2020' ? 0 : periodId === '1981-2010' ? -0.34 : -0.78;
  const latScale = Math.abs(station.lat) / 60;
  const tempSigmaC = round2(1.45 + latScale * 1.35);

  const monthlyNormalMm = decadalSummary.series[0]?.baselinePrecipMm ?? 90;
  const dailyPrecipPeriodFactor =
    periodId === '1991-2020' ? 1 : periodId === '1981-2010' ? 0.98 : 0.95;
  const normalDailyPrecipMm = round2(Math.max(1.2, (monthlyNormalMm / 30.4375) * dailyPrecipPeriodFactor));
  const precipSigmaMm = round2(Math.max(2.2, normalDailyPrecipMm * 1.15));

  // Barometric elevation normal using standard hypsometric lapse (~1013.25 hPa at MSL)
  const normalPressureHpa = round1(
    1013.25 * Math.pow(1 - (0.0065 * Math.max(0, Math.min(4500, station.elevationM))) / 288.15, 5.255)
  );
  const pressureSigmaHpa = round2(4.2 + latScale * 3.8);

  const seed = station.icao.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 15;
  const normalHumidityPct = Math.round(Math.max(38, Math.min(82, 58 + (1 - latScale) * 10 - (station.elevationM / 300) + (seed - 7))));
  const humiditySigmaPct = 11.5;

  const periodLabels: Record<BaselinePeriodId, string> = {
    '1991-2020': 'WMO Standard Normal (1991–2020)',
    '1981-2010': 'Reference Normal (1981–2010)',
    '1961-1990': 'Pre-Modern Baseline (1961–1990)',
  };

  return {
    periodId,
    periodLabel: periodLabels[periodId],
    normalMeanTempC: round2(base1991To2020MeanC + periodOffsetC),
    tempSigmaC,
    normalDailyPrecipMm,
    precipSigmaMm,
    normalPressureHpa,
    pressureSigmaHpa,
    normalHumidityPct,
    humiditySigmaPct,
  };
}

/**
 * Computes live telemetry departures against a 30-year baseline normal,
 * statistical Z-scores, return periods, Gaussian shift curves, and forward projections.
 */
export function calculateClimateAnomalyTrend(input: AnomalyCalculationInput): AnomalyCalculationResult {
  const {
    station,
    liveObservation,
    baselinePeriod,
    decadalSummary,
    unit,
    targetYear,
    rateMultiplier,
    observedTempCOverride,
    observedPrecip24hMmOverride,
    observedPressureHpaOverride,
    observedHumidityPctOverride,
  } = input;

  const baseline = computeBaselineNormalProfile(station, liveObservation, decadalSummary, baselinePeriod);

  const obsTempC = observedTempCOverride ?? liveObservation.temperatureC;
  const obsPrecipMm = Math.max(0, observedPrecip24hMmOverride ?? liveObservation.precipAccum24hMm);
  const obsPressureHpa = observedPressureHpaOverride ?? liveObservation.pressureHpa;
  const obsHumidityPct = Math.max(5, Math.min(100, observedHumidityPctOverride ?? liveObservation.relativeHumidity));

  const toDisplayAbsTemp = (c: number) => (unit === 'imperial' ? round2((c * 9) / 5 + 32) : round2(c));
  const toDisplayDeltaTemp = (dc: number) => (unit === 'imperial' ? round2(dc * 1.8) : round2(dc));
  const toDisplayPrecip = (mm: number) => (unit === 'imperial' ? round2(mm / 25.4) : round2(mm));

  // 1. Temperature departure
  const deltaTempC = round2(obsTempC - baseline.normalMeanTempC);
  const tempZ = round2(deltaTempC / Math.max(0.4, baseline.tempSigmaC));
  const tempPct = round1(normalCdf(tempZ) * 100);
  const tailProb = Math.max(0.0005, 1 - normalCdf(Math.abs(tempZ)));
  const returnPeriodYears = round1(Math.min(500, Math.max(1, 1 / (tailProb * 36.5))));
  const tempClass = classifyTempZScore(tempZ);

  // 2. Precipitation departure (24h live accumulation vs daily baseline normal)
  const deltaPrecipMm = round2(obsPrecipMm - baseline.normalDailyPrecipMm);
  const precipPctDep = round1((deltaPrecipMm / Math.max(0.2, baseline.normalDailyPrecipMm)) * 100);
  const precipPctOfNormal = round1((obsPrecipMm / Math.max(0.2, baseline.normalDailyPrecipMm)) * 100);
  const precipZ = round2(deltaPrecipMm / Math.max(0.5, baseline.precipSigmaMm));
  const precipPercentile = round1(normalCdf(precipZ) * 100);
  const precipClass = classifyPrecipRatio(precipPctDep, precipZ);

  // 3. Barometric anomaly
  const deltaPressHpa = round2(obsPressureHpa - baseline.normalPressureHpa);
  const pressZ = round2(deltaPressHpa / Math.max(1, baseline.pressureSigmaHpa));
  const pressPercentile = round1(normalCdf(pressZ) * 100);
  const pressSeverity: AnomalyMetricRow['severity'] =
    Math.abs(pressZ) >= 2 ? 'extreme' : Math.abs(pressZ) >= 1.1 ? 'elevated' : 'nominal';
  const pressClass =
    pressZ <= -1.2 ? 'Cyclonic Pressure Deficit' : pressZ >= 1.2 ? 'Anticyclonic Ridge' : 'Quasi-Geostrophic Normal';

  // 4. Relative humidity anomaly
  const deltaRh = round1(obsHumidityPct - baseline.normalHumidityPct);
  const rhZ = round2(deltaRh / baseline.humiditySigmaPct);
  const rhPercentile = round1(normalCdf(rhZ) * 100);
  const rhSeverity: AnomalyMetricRow['severity'] =
    Math.abs(rhZ) >= 1.8 ? 'elevated' : 'nominal';
  const rhClass =
    deltaRh >= 15 ? 'High Moisture Anomaly' : deltaRh <= -15 ? 'Dry Boundary Anomaly' : 'Climatological Balance';

  const tempUnit = unit === 'imperial' ? '°F' : '°C';
  const precipUnit = unit === 'imperial' ? 'in' : 'mm';

  const metrics: AnomalyMetricRow[] = [
    {
      id: 'temperature',
      label: 'Surface Air Temp',
      unitLabel: tempUnit,
      baselineValue: toDisplayAbsTemp(baseline.normalMeanTempC),
      observedValue: toDisplayAbsTemp(obsTempC),
      deltaValue: toDisplayDeltaTemp(deltaTempC),
      pctDeparture: null,
      zScore: tempZ,
      percentile: tempPct,
      classification: tempClass.label,
      severity: tempClass.severity,
    },
    {
      id: 'precipitation',
      label: '24h Precipitation',
      unitLabel: precipUnit,
      baselineValue: toDisplayPrecip(baseline.normalDailyPrecipMm),
      observedValue: toDisplayPrecip(obsPrecipMm),
      deltaValue: toDisplayPrecip(deltaPrecipMm),
      pctDeparture: precipPctDep,
      zScore: precipZ,
      percentile: precipPercentile,
      classification: precipClass.label,
      severity: precipClass.severity,
    },
    {
      id: 'pressure',
      label: 'Station Pressure',
      unitLabel: 'hPa',
      baselineValue: round1(baseline.normalPressureHpa),
      observedValue: round1(obsPressureHpa),
      deltaValue: round1(deltaPressHpa),
      pctDeparture: round1((deltaPressHpa / Math.max(1, baseline.normalPressureHpa)) * 100),
      zScore: pressZ,
      percentile: pressPercentile,
      classification: pressClass,
      severity: pressSeverity,
    },
    {
      id: 'humidity',
      label: 'Relative Humidity',
      unitLabel: '%',
      baselineValue: baseline.normalHumidityPct,
      observedValue: round1(obsHumidityPct),
      deltaValue: deltaRh,
      pctDeparture: null,
      zScore: rhZ,
      percentile: rhPercentile,
      classification: rhClass,
      severity: rhSeverity,
    },
  ];

  // Warming slope & forward projection
  const rawSlopeDisplay = decadalSummary.warmingSlopePerDecadeDisplay;
  const effectiveSlopeDisplay = round2(rawSlopeDisplay * rateMultiplier);
  const currentYear = 2026;
  const yearsAhead = Math.max(0, targetYear - currentYear);
  const baselineTempDisplay = toDisplayAbsTemp(baseline.normalMeanTempC);
  const observedTempDisplay = toDisplayAbsTemp(obsTempC);
  const tempSigmaDisplay = toDisplayDeltaTemp(baseline.tempSigmaC);

  // Latest decadal warming offset from 1991-2020 baseline plus projected future trend
  const currentMeanDisplay = toDisplayAbsTemp(
    baseline.normalMeanTempC + Math.max(0.15, decadalSummary.series[decadalSummary.series.length - 1]?.tempAnomalyC ?? 1.2)
  );
  const projectedTempDisplay = round2(currentMeanDisplay + (effectiveSlopeDisplay / 10) * yearsAhead);
  const projectedDeltaVsBaselineDisplay = round2(projectedTempDisplay - baselineTempDisplay);

  // Probability of exceeding baseline +2 sigma threshold under projected shifted distribution
  const projectedShiftSigmas = projectedDeltaVsBaselineDisplay / Math.max(0.5, tempSigmaDisplay);
  const projectedExceedancePct = round1((1 - normalCdf(2.0 - projectedShiftSigmas)) * 100);

  // Build Gaussian density curves across [baseline - 3.5σ, baseline + 5.0σ]
  const minX = baselineTempDisplay - 3.6 * tempSigmaDisplay;
  const maxX = Math.max(baselineTempDisplay + 4.8 * tempSigmaDisplay, observedTempDisplay + tempSigmaDisplay, projectedTempDisplay + 2.8 * tempSigmaDisplay);
  const steps = 48;
  const distributionCurve: AnomalyCalculationResult['distributionCurve'] = [];
  for (let i = 0; i <= steps; i++) {
    const x = minX + ((maxX - minX) * i) / steps;
    const zBase = (x - baselineTempDisplay) / Math.max(0.4, tempSigmaDisplay);
    const zProj = (x - projectedTempDisplay) / Math.max(0.4, tempSigmaDisplay);
    distributionCurve.push({
      tempDisplay: round2(x),
      baselineDensity: round2(Math.exp(-0.5 * zBase * zBase) * 100) / 100,
      projectedDensity: round2(Math.exp(-0.5 * zProj * zProj) * 100) / 100,
    });
  }

  return {
    baseline,
    metrics,
    tempAnomalyDisplay: toDisplayDeltaTemp(deltaTempC),
    tempZScore: tempZ,
    tempPercentile: tempPct,
    returnPeriodYears,
    tempRegimeLabel: tempClass.label,
    precipPctOfNormal,
    precipZScore: precipZ,
    observedSlopePerDecadeDisplay: rawSlopeDisplay,
    effectiveSlopePerDecadeDisplay: effectiveSlopeDisplay,
    yearsAhead,
    projectedTempDisplay,
    projectedDeltaVsBaselineDisplay,
    baselineTempDisplay,
    observedTempDisplay,
    tempSigmaDisplay,
    projectedExceedancePct,
    distributionCurve,
  };
}

export interface ClimateBreachThresholds {
  tempAnomalyAbsC: number;
  spiDroughtFloor: number;
  lightningDensityKm2: number;
  windGustKmh: number;
  precipExcessPct: number;
}

export const DEFAULT_CLIMATE_BREACH_THRESHOLDS: ClimateBreachThresholds = {
  tempAnomalyAbsC: 2.2,
  spiDroughtFloor: -1.25,
  lightningDensityKm2: 16.0,
  windGustKmh: 65,
  precipExcessPct: 160,
};

export interface ClimateBreachEvent {
  id: string;
  metric: 'THERMAL_ANOMALY' | 'DROUGHT_SPI' | 'LIGHTNING_DENSITY' | 'WIND_GUST' | 'PRECIP_EXCESS';
  severity: 'SEVERE' | 'CRITICAL';
  title: string;
  measuredDisplay: string;
  thresholdDisplay: string;
  stationIcao: string;
  detectedAtUtc: string;
}

export function evaluateClimateTelemetryBreaches(params: {
  station: WeatherStation;
  observation: CurrentObservation;
  decadalSummary: DecadalClimateSummary;
  latestLightningDensityKm2: number | null;
  thresholds: ClimateBreachThresholds;
  unit: UnitSystem;
}): {
  breaches: ClimateBreachEvent[];
  highestSeverity: 'NOMINAL' | 'SEVERE' | 'CRITICAL';
  signature: string;
} {
  const { station, observation, decadalSummary, latestLightningDensityKm2, thresholds, unit } = params;
  const breaches: ClimateBreachEvent[] = [];
  const nowUtc = new Date().toISOString().slice(11, 19) + ' UTC';
  const tempUnit = unit === 'imperial' ? '°F' : '°C';
  const windUnit = unit === 'imperial' ? 'mph' : 'km/h';

  // 1. Live Thermal Departure against 1991-2020 station normal
  const baseline1991To2020C =
    decadalSummary.series[0]?.baselineTempC ?? observation.temperatureC - 1.5;
  const liveDeltaC = round2(observation.temperatureC - baseline1991To2020C);
  const absDeltaC = Math.abs(liveDeltaC);
  if (absDeltaC >= thresholds.tempAnomalyAbsC) {
    const isCritical = absDeltaC >= thresholds.tempAnomalyAbsC * 1.45;
    const deltaDisp = unit === 'imperial' ? round2(liveDeltaC * 1.8) : liveDeltaC;
    const threshDisp = unit === 'imperial' ? round2(thresholds.tempAnomalyAbsC * 1.8) : thresholds.tempAnomalyAbsC;
    breaches.push({
      id: `BREACH-TEMP-${station.icao}`,
      metric: 'THERMAL_ANOMALY',
      severity: isCritical ? 'CRITICAL' : 'SEVERE',
      title: liveDeltaC >= 0 ? 'Extreme Heat Departure vs 30-Yr Normal' : 'Extreme Cold Departure vs 30-Yr Normal',
      measuredDisplay: `${deltaDisp >= 0 ? '+' : ''}${deltaDisp.toFixed(2)}${tempUnit}`,
      thresholdDisplay: `±${threshDisp.toFixed(1)}${tempUnit}`,
      stationIcao: station.icao,
      detectedAtUtc: nowUtc,
    });
  }

  // 2. Standardized Precipitation Index (SPI) Drought Floor Breach
  if (decadalSummary.latestSpi <= thresholds.spiDroughtFloor) {
    const isCritical = decadalSummary.latestSpi <= thresholds.spiDroughtFloor - 0.5;
    breaches.push({
      id: `BREACH-SPI-${station.icao}`,
      metric: 'DROUGHT_SPI',
      severity: isCritical ? 'CRITICAL' : 'SEVERE',
      title: 'Drought SPI Floor Threshold Breach',
      measuredDisplay: `SPI ${decadalSummary.latestSpi.toFixed(2)}`,
      thresholdDisplay: `≤ ${thresholds.spiDroughtFloor.toFixed(2)}`,
      stationIcao: station.icao,
      detectedAtUtc: nowUtc,
    });
  }

  // 3. Atmospheric Electrical Discharge Strike Density Breach
  if (
    latestLightningDensityKm2 !== null &&
    latestLightningDensityKm2 >= thresholds.lightningDensityKm2
  ) {
    const isCritical = latestLightningDensityKm2 >= thresholds.lightningDensityKm2 * 1.25;
    breaches.push({
      id: `BREACH-LTG-${station.icao}`,
      metric: 'LIGHTNING_DENSITY',
      severity: isCritical ? 'CRITICAL' : 'SEVERE',
      title: 'Severe Cloud-to-Ground Strike Density',
      measuredDisplay: `${latestLightningDensityKm2.toFixed(1)} /km²`,
      thresholdDisplay: `≥ ${thresholds.lightningDensityKm2.toFixed(1)} /km²`,
      stationIcao: station.icao,
      detectedAtUtc: nowUtc,
    });
  }

  // 4. Severe Convective Wind Gust Breach
  if (observation.windGustKmh >= thresholds.windGustKmh) {
    const isCritical = observation.windGustKmh >= thresholds.windGustKmh * 1.3;
    const gustDisp = unit === 'imperial' ? Math.round(observation.windGustKmh * 0.621371) : Math.round(observation.windGustKmh);
    const threshDisp = unit === 'imperial' ? Math.round(thresholds.windGustKmh * 0.621371) : Math.round(thresholds.windGustKmh);
    breaches.push({
      id: `BREACH-WIND-${station.icao}`,
      metric: 'WIND_GUST',
      severity: isCritical ? 'CRITICAL' : 'SEVERE',
      title: 'Severe Convective Wind Gust Exceedance',
      measuredDisplay: `${gustDisp} ${windUnit}`,
      thresholdDisplay: `≥ ${threshDisp} ${windUnit}`,
      stationIcao: station.icao,
      detectedAtUtc: nowUtc,
    });
  }

  // 5. 24h Excess Precipitation Breach vs Daily Baseline Normal
  const dailyNormalMm = Math.max(1.2, (decadalSummary.series[0]?.baselinePrecipMm ?? 90) / 30.4375);
  const precipPctOfNormal = round1((observation.precipAccum24hMm / dailyNormalMm) * 100);
  if (precipPctOfNormal >= thresholds.precipExcessPct && observation.precipAccum24hMm >= 6) {
    const isCritical = precipPctOfNormal >= thresholds.precipExcessPct * 1.5;
    breaches.push({
      id: `BREACH-PRECIP-${station.icao}`,
      metric: 'PRECIP_EXCESS',
      severity: isCritical ? 'CRITICAL' : 'SEVERE',
      title: '24h Extreme Precipitation Excess vs Normal',
      measuredDisplay: `${precipPctOfNormal.toFixed(0)}% norm`,
      thresholdDisplay: `≥ ${thresholds.precipExcessPct}%`,
      stationIcao: station.icao,
      detectedAtUtc: nowUtc,
    });
  }

  const hasCritical = breaches.some((b) => b.severity === 'CRITICAL');
  const highestSeverity: 'NOMINAL' | 'SEVERE' | 'CRITICAL' =
    breaches.length === 0 ? 'NOMINAL' : hasCritical ? 'CRITICAL' : 'SEVERE';

  const signature = breaches
    .map((b) => `${b.metric}:${b.severity}`)
    .sort()
    .join('|');

  return { breaches, highestSeverity, signature };
}

export interface ClimatologyAnnualPoint {
  year: number;
  yearLabel: string;
  primaryTempAnomalyDisplay: number;
  compareTempAnomalyDisplay: number;
  primaryTrendLineDisplay: number;
  primaryPrecipAnomalyDisplay: number;
  comparePrecipAnomalyDisplay: number;
  primaryPrecipPct: number;
  comparePrecipPct: number;
  primaryMeanTempDisplay: number;
  baselineTempDisplay: number;
  primaryPrecipDisplay: number;
}

export interface ClimatologyDecadeBin {
  decadeId: string;
  decadeLabel: string;
  spanLabel: string;
  yearCount: number;
  primaryTempAnomalyDisplay: number;
  compareTempAnomalyDisplay: number;
  primaryTempMinDisplay: number;
  primaryTempMaxDisplay: number;
  primaryPrecipAnomalyDisplay: number;
  comparePrecipAnomalyDisplay: number;
  primaryPrecipPct: number;
  comparePrecipPct: number;
  regimeLabel: 'Cool Baseline' | 'Near Normal' | 'Warming Shift' | 'Accelerated Warming';
}

export interface ClimatologySeasonalPoint {
  monthIdx: number;
  monthLabel: string;
  baselineTempDisplay: number;
  recentTempDisplay: number;
  compareRecentTempDisplay: number;
  tempShiftDisplay: number;
  baselinePrecipDisplay: number;
  recentPrecipDisplay: number;
  compareRecentPrecipDisplay: number;
  precipShiftPct: number;
}

export interface ClimatologyComparisonSummary {
  warmestDecadeLabel: string;
  warmestDecadeAnomalyDisplay: number;
  wettestDecadeLabel: string;
  wettestDecadePrecipPct: number;
  driestDecadeLabel: string;
  driestDecadePrecipPct: number;
  overallSlopePerDecadeDisplay: number;
  post1990SlopePerDecadeDisplay: number;
  stationTempDivergenceDisplay: number;
  baselineTempDisplay: number;
  baselinePrecipDisplay: number;
}

export interface ClimatologyComparisonDataset {
  primaryLabel: string;
  compareLabel: string;
  baselinePeriod: BaselinePeriodId;
  annualSeries: ClimatologyAnnualPoint[];
  decadalBins: ClimatologyDecadeBin[];
  seasonalCycle: ClimatologySeasonalPoint[];
  summary: ClimatologyComparisonSummary;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const DECADE_BUCKETS: ReadonlyArray<{ id: string; label: string; span: string; start: number; end: number }> = [
  { id: '1960s', label: '1960s', span: '1961–1970', start: 1961, end: 1970 },
  { id: '1970s', label: '1970s', span: '1971–1980', start: 1971, end: 1980 },
  { id: '1980s', label: '1980s', span: '1981–1990', start: 1981, end: 1990 },
  { id: '1990s', label: '1990s', span: '1991–2000', start: 1991, end: 2000 },
  { id: '2000s', label: '2000s', span: '2001–2010', start: 2001, end: 2010 },
  { id: '2010s', label: '2010s', span: '2011–2020', start: 2011, end: 2020 },
  { id: '2020s', label: '2020s', span: '2021–2026', start: 2021, end: 2026 },
];

function synthesizeStationSeries1961To2026(params: {
  lat: number;
  lon: number;
  elevationM: number;
  seed: number;
  anchorTempC: number;
}): Array<{ year: number; absTempC: number; absPrecipMm: number }> {
  const { lat, lon, elevationM, seed, anchorTempC } = params;
  const latFactor = Math.abs(lat) / 60;
  const amp = 0.85 + latFactor * 0.55; // polar/mid-latitude warming amplification
  const base1965TempC = Math.max(-3, Math.min(28.5, anchorTempC - 2.35));
  const baseAnnualPrecipMm = Math.max(
    420,
    Math.round(780 + (1 - Math.min(0.85, latFactor * 0.55)) * 460 + (seed % 7) * 45 - Math.min(240, elevationM * 0.05))
  );

  const rows: Array<{ year: number; absTempC: number; absPrecipMm: number }> = [];
  for (let year = 1961; year <= 2026; year++) {
    const t = year - 1961;
    // Piecewise historical warming curve + ENSO/PDO natural variability
    let baseCurve = 0;
    if (year <= 1978) {
      baseCurve = -0.18 + (t / 17) * 0.14;
    } else if (year <= 1997) {
      baseCurve = -0.04 + ((year - 1978) / 19) * 0.42;
    } else if (year <= 2014) {
      baseCurve = 0.38 + ((year - 1997) / 17) * 0.34;
    } else {
      baseCurve = 0.72 + ((year - 2014) / 12) * 0.74;
    }

    const ensoWave = Math.sin((year + seed) * 1.48) * 0.19 + Math.cos((year - seed) * 0.72) * 0.11;
    const volcanicDip = year === 1963 || year === 1982 || year === 1992 ? -0.22 : 0;
    const superElNino = year === 1998 || year === 2016 || year === 2024 ? 0.24 : 0;

    const absTempC = round2(base1965TempC + (baseCurve * amp) + ensoWave + volcanicDip + superElNino);

    // Hydrological variability: slight Clausius-Clapeyron intensification + decadal dry/wet epochs
    const decadalHydroWave =
      Math.sin((year - 1961 + seed * 2) * 0.28) * 0.085 +
      Math.cos((year + lon * 0.05) * 0.92) * 0.075;
    const warmingWetBias = latFactor > 0.55 ? (baseCurve * 0.035) : (baseCurve * -0.015);
    const absPrecipMm = Math.max(
      180,
      Math.round(baseAnnualPrecipMm * (1 + decadalHydroWave + warmingWetBias))
    );

    rows.push({ year, absTempC, absPrecipMm });
  }
  return rows;
}

function getBaselineRange(periodId: BaselinePeriodId): [number, number] {
  if (periodId === '1961-1990') return [1961, 1990];
  if (periodId === '1981-2010') return [1981, 2010];
  return [1991, 2020];
}

function computeOlsSlope(points: Array<{ x: number; y: number }>): { slopePerYear: number; intercept: number } {
  const n = points.length;
  if (n < 2) return { slopePerYear: 0, intercept: points[0]?.y ?? 0 };
  const meanX = points.reduce((s, p) => s + p.x, 0) / n;
  const meanY = points.reduce((s, p) => s + p.y, 0) / n;
  let num = 0;
  let den = 0;
  points.forEach((p) => {
    const dx = p.x - meanX;
    num += dx * (p.y - meanY);
    den += dx * dx;
  });
  const slopePerYear = den > 0 ? num / den : 0;
  return { slopePerYear, intercept: meanY - slopePerYear * meanX };
}

/**
 * Generates a 66-year (1961-2026) historical climatology comparison dataset
 * comparing a primary meteorological station against either another station or
 * the WMO Global Land Reference across selectable 30-year baseline normals.
 */
export function buildClimatologyComparisonDataset(params: {
  primaryStation: WeatherStation;
  primaryObservation: CurrentObservation;
  compareStation: WeatherStation | null;
  compareObservation: CurrentObservation | null;
  baselinePeriod: BaselinePeriodId;
  unit: UnitSystem;
}): ClimatologyComparisonDataset {
  const { primaryStation, primaryObservation, compareStation, compareObservation, baselinePeriod, unit } = params;

  const primarySeed = primaryStation.icao.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 19;
  const primaryRaw = synthesizeStationSeries1961To2026({
    lat: primaryStation.lat,
    lon: primaryStation.lon,
    elevationM: primaryStation.elevationM,
    seed: primarySeed,
    anchorTempC: primaryObservation.temperatureC,
  });

  const compareRaw = compareStation && compareObservation
    ? synthesizeStationSeries1961To2026({
        lat: compareStation.lat,
        lon: compareStation.lon,
        elevationM: compareStation.elevationM,
        seed: compareStation.icao.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 19,
        anchorTempC: compareObservation.temperatureC,
      })
    : synthesizeStationSeries1961To2026({
        lat: 32.0,
        lon: 12.0,
        elevationM: 320,
        seed: 7,
        anchorTempC: 15.2,
      });

  const [baseStart, baseEnd] = getBaselineRange(baselinePeriod);
  const primaryBaseRows = primaryRaw.filter((r) => r.year >= baseStart && r.year <= baseEnd);
  const compareBaseRows = compareRaw.filter((r) => r.year >= baseStart && r.year <= baseEnd);

  const primaryBaseTempC = primaryBaseRows.reduce((s, r) => s + r.absTempC, 0) / primaryBaseRows.length;
  const primaryBasePrecipMm = primaryBaseRows.reduce((s, r) => s + r.absPrecipMm, 0) / primaryBaseRows.length;
  const compareBaseTempC = compareBaseRows.reduce((s, r) => s + r.absTempC, 0) / compareBaseRows.length;
  const compareBasePrecipMm = compareBaseRows.reduce((s, r) => s + r.absPrecipMm, 0) / compareBaseRows.length;

  const toAbsTemp = (c: number) => (unit === 'imperial' ? round1((c * 9) / 5 + 32) : round1(c));
  const toDeltaTemp = (dc: number) => (unit === 'imperial' ? round2(dc * 1.8) : round2(dc));
  const toPrecip = (mm: number) => (unit === 'imperial' ? round2(mm / 25.4) : round1(mm));

  const tempPoints = primaryRaw.map((r) => ({
    x: r.year,
    y: toDeltaTemp(r.absTempC - primaryBaseTempC),
  }));
  const overallOls = computeOlsSlope(tempPoints);
  const post1990Ols = computeOlsSlope(tempPoints.filter((p) => p.x >= 1991));

  const annualSeries: ClimatologyAnnualPoint[] = primaryRaw.map((pRow, idx) => {
    const cRow = compareRaw[idx];
    const pTempAnomC = pRow.absTempC - primaryBaseTempC;
    const cTempAnomC = cRow.absTempC - compareBaseTempC;
    const pPrecipAnomMm = pRow.absPrecipMm - primaryBasePrecipMm;
    const cPrecipAnomMm = cRow.absPrecipMm - compareBasePrecipMm;

    return {
      year: pRow.year,
      yearLabel: String(pRow.year),
      primaryTempAnomalyDisplay: toDeltaTemp(pTempAnomC),
      compareTempAnomalyDisplay: toDeltaTemp(cTempAnomC),
      primaryTrendLineDisplay: round2(overallOls.slopePerYear * pRow.year + overallOls.intercept),
      primaryPrecipAnomalyDisplay: toPrecip(pPrecipAnomMm),
      comparePrecipAnomalyDisplay: toPrecip(cPrecipAnomMm),
      primaryPrecipPct: round1((pPrecipAnomMm / Math.max(1, primaryBasePrecipMm)) * 100),
      comparePrecipPct: round1((cPrecipAnomMm / Math.max(1, compareBasePrecipMm)) * 100),
      primaryMeanTempDisplay: toAbsTemp(pRow.absTempC),
      baselineTempDisplay: toAbsTemp(primaryBaseTempC),
      primaryPrecipDisplay: toPrecip(pRow.absPrecipMm),
    };
  });

  const decadalBins: ClimatologyDecadeBin[] = DECADE_BUCKETS.map((bucket) => {
    const slice = annualSeries.filter((p) => p.year >= bucket.start && p.year <= bucket.end);
    const n = Math.max(1, slice.length);
    const pTempAvg = round2(slice.reduce((s, p) => s + p.primaryTempAnomalyDisplay, 0) / n);
    const cTempAvg = round2(slice.reduce((s, p) => s + p.compareTempAnomalyDisplay, 0) / n);
    const pTempMin = round2(Math.min(...slice.map((p) => p.primaryTempAnomalyDisplay)));
    const pTempMax = round2(Math.max(...slice.map((p) => p.primaryTempAnomalyDisplay)));
    const pPrecipAvg = round1(slice.reduce((s, p) => s + p.primaryPrecipAnomalyDisplay, 0) / n);
    const cPrecipAvg = round1(slice.reduce((s, p) => s + p.comparePrecipAnomalyDisplay, 0) / n);
    const pPrecipPct = round1(slice.reduce((s, p) => s + p.primaryPrecipPct, 0) / n);
    const cPrecipPct = round1(slice.reduce((s, p) => s + p.comparePrecipPct, 0) / n);

    const thresholdHigh = unit === 'imperial' ? 1.8 : 1.0;
    const thresholdWarm = unit === 'imperial' ? 0.54 : 0.3;
    const thresholdCool = unit === 'imperial' ? -0.18 : -0.1;

    const regimeLabel: ClimatologyDecadeBin['regimeLabel'] =
      pTempAvg >= thresholdHigh
        ? 'Accelerated Warming'
        : pTempAvg >= thresholdWarm
        ? 'Warming Shift'
        : pTempAvg <= thresholdCool
        ? 'Cool Baseline'
        : 'Near Normal';

    return {
      decadeId: bucket.id,
      decadeLabel: bucket.label,
      spanLabel: bucket.span,
      yearCount: slice.length,
      primaryTempAnomalyDisplay: pTempAvg,
      compareTempAnomalyDisplay: cTempAvg,
      primaryTempMinDisplay: pTempMin,
      primaryTempMaxDisplay: pTempMax,
      primaryPrecipAnomalyDisplay: pPrecipAvg,
      comparePrecipAnomalyDisplay: cPrecipAvg,
      primaryPrecipPct: pPrecipPct,
      comparePrecipPct: cPrecipPct,
      regimeLabel,
    };
  });

  // 12-Month Seasonal Climatology Cycle: Baseline Period Normal vs 2017–2026 Current Decade
  const recentPrimaryRows = primaryRaw.filter((r) => r.year >= 2017);
  const recentCompareRows = compareRaw.filter((r) => r.year >= 2017);
  const recentPrimaryMeanC = recentPrimaryRows.reduce((s, r) => s + r.absTempC, 0) / recentPrimaryRows.length;
  const recentCompareMeanC = recentCompareRows.reduce((s, r) => s + r.absTempC, 0) / recentCompareRows.length;
  const recentPrimaryPrecipMm = recentPrimaryRows.reduce((s, r) => s + r.absPrecipMm, 0) / recentPrimaryRows.length;
  const recentComparePrecipMm = recentCompareRows.reduce((s, r) => s + r.absPrecipMm, 0) / recentCompareRows.length;

  const hemiSign = primaryStation.lat >= 0 ? 1 : -1;
  const primarySeasonalAmpC = Math.max(2.2, Math.min(13.5, Math.abs(primaryStation.lat) * 0.22));
  const compareLat = compareStation ? compareStation.lat : 32.0;
  const compareSeasonalAmpC = Math.max(2.2, Math.min(12.5, Math.abs(compareLat) * 0.21));
  const compareHemiSign = compareLat >= 0 ? 1 : -1;

  const seasonalCycle: ClimatologySeasonalPoint[] = MONTH_LABELS.map((monthLabel, mIdx) => {
    const phase = ((mIdx - 6) / 12) * Math.PI * 2; // peaks July in N. Hemisphere
    const seasonalSwingC = Math.cos(phase) * primarySeasonalAmpC * hemiSign;
    const compareSwingC = Math.cos(phase) * compareSeasonalAmpC * compareHemiSign;

    // Slight seasonal amplification in warm/monsoon peak months
    const monthWarmShiftC = (recentPrimaryMeanC - primaryBaseTempC) * (1 + 0.18 * Math.cos(phase * hemiSign));
    const baselineMonthTempC = primaryBaseTempC + seasonalSwingC;
    const recentMonthTempC = baselineMonthTempC + monthWarmShiftC;
    const compareRecentMonthTempC = compareBaseTempC + compareSwingC + (recentCompareMeanC - compareBaseTempC);

    // Monthly rainfall distribution (wet monsoon / cyclonic seasons)
    const rainPhaseOffset = Math.abs(primaryStation.lat) < 22 ? 0.2 : 0.7;
    const monthRainWeight = 1 + 0.48 * Math.cos(phase * hemiSign + rainPhaseOffset);
    const compareRainWeight = 1 + 0.42 * Math.cos(phase * compareHemiSign + 0.4);

    const baselineMonthPrecipMm = Math.max(8, (primaryBasePrecipMm / 12) * monthRainWeight);
    const recentMonthPrecipMm = Math.max(
      8,
      (recentPrimaryPrecipMm / 12) * monthRainWeight * (1 + 0.06 * Math.sin(mIdx * 0.8 + primarySeed))
    );
    const compareRecentMonthPrecipMm = Math.max(8, (recentComparePrecipMm / 12) * compareRainWeight);

    return {
      monthIdx: mIdx + 1,
      monthLabel,
      baselineTempDisplay: toAbsTemp(baselineMonthTempC),
      recentTempDisplay: toAbsTemp(recentMonthTempC),
      compareRecentTempDisplay: toAbsTemp(compareRecentMonthTempC),
      tempShiftDisplay: toDeltaTemp(recentMonthTempC - baselineMonthTempC),
      baselinePrecipDisplay: toPrecip(baselineMonthPrecipMm),
      recentPrecipDisplay: toPrecip(recentMonthPrecipMm),
      compareRecentPrecipDisplay: toPrecip(compareRecentMonthPrecipMm),
      precipShiftPct: round1(((recentMonthPrecipMm - baselineMonthPrecipMm) / baselineMonthPrecipMm) * 100),
    };
  });

  const warmestDecade = decadalBins.reduce(
    (best, cur) => (cur.primaryTempAnomalyDisplay > best.primaryTempAnomalyDisplay ? cur : best),
    decadalBins[0]
  );
  const wettestDecade = decadalBins.reduce(
    (best, cur) => (cur.primaryPrecipPct > best.primaryPrecipPct ? cur : best),
    decadalBins[0]
  );
  const driestDecade = decadalBins.reduce(
    (best, cur) => (cur.primaryPrecipPct < best.primaryPrecipPct ? cur : best),
    decadalBins[0]
  );
  const latestDecade = decadalBins[decadalBins.length - 1];

  return {
    primaryLabel: `${primaryStation.icao} · ${primaryStation.city}`,
    compareLabel: compareStation ? `${compareStation.icao} · ${compareStation.city}` : 'WMO Global Land Mean',
    baselinePeriod,
    annualSeries,
    decadalBins,
    seasonalCycle,
    summary: {
      warmestDecadeLabel: warmestDecade.decadeLabel,
      warmestDecadeAnomalyDisplay: warmestDecade.primaryTempAnomalyDisplay,
      wettestDecadeLabel: wettestDecade.decadeLabel,
      wettestDecadePrecipPct: wettestDecade.primaryPrecipPct,
      driestDecadeLabel: driestDecade.decadeLabel,
      driestDecadePrecipPct: driestDecade.primaryPrecipPct,
      overallSlopePerDecadeDisplay: round2(overallOls.slopePerYear * 10),
      post1990SlopePerDecadeDisplay: round2(post1990Ols.slopePerYear * 10),
      stationTempDivergenceDisplay: round2(
        latestDecade.primaryTempAnomalyDisplay - latestDecade.compareTempAnomalyDisplay
      ),
      baselineTempDisplay: toAbsTemp(primaryBaseTempC),
      baselinePrecipDisplay: toPrecip(primaryBasePrecipMm),
    },
  };
}



