import { CurrentObservation, HourlyForecast, WeatherStation } from '../types/weather';

export interface SolarHourlyForecastPoint {
  hourOffset: number;
  utcHour: number;
  localHour: number;
  timeLabel: string;
  solarElevationDeg: number;
  cloudCoverPercent: number;
  clearSkyUv: number;
  uvIndex: number;
  ghiWm2: number;
  dniWm2: number;
  dhiWm2: number;
  uvaWm2: number;
  uvbWm2: number;
  erythemalDoseRateMwM2: number;
  sedPerHour: number;
  cumulativeSed: number;
  cumulativeDoseJm2: number;
}

export interface FitzpatrickSkinDosage {
  type: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';
  label: string;
  medJm2: number;
  safeMinutesUnprotected: number | null;
  safeMinutesSpf30: number | null;
  safeMinutesSpf50: number | null;
  vitaminDMinutes: number | null;
}

export interface SolarRadiationForecastReport {
  stationIcao: string;
  generatedUtc: string;
  solarElevationDeg: number;
  solarZenithDeg: number;
  isDaylight: boolean;
  ozoneDobson: number;
  ozoneAnomalyPct: number;
  altitudeGainPct: number;
  cloudTransmissionPct: number;
  currentClearSkyUv: number;
  currentUvIndex: number;
  uvRiskCategory: 'Low' | 'Moderate' | 'High' | 'Very High' | 'Extreme';
  currentGhiWm2: number;
  currentUvaWm2: number;
  currentUvbWm2: number;
  currentSedPerHour: number;
  peakUvToday: number;
  peakUvLocalTime: string;
  peakProtectionWindow: string;
  dailyCumulativeSed: number;
  dailyCumulativeJm2: number;
  dailyInsolationKwhM2: number;
  hourlySeries: SolarHourlyForecastPoint[];
  skinDosages: FitzpatrickSkinDosage[];
}

const SKIN_TYPE_DEFS: { type: FitzpatrickSkinDosage['type']; label: string; medJm2: number }[] = [
  { type: 'I', label: 'Type I (Very Fair)', medJm2: 200 },
  { type: 'II', label: 'Type II (Fair)', medJm2: 250 },
  { type: 'III', label: 'Type III (Medium)', medJm2: 350 },
  { type: 'IV', label: 'Type IV (Olive)', medJm2: 450 },
  { type: 'V', label: 'Type V (Brown)', medJm2: 650 },
  { type: 'VI', label: 'Type VI (Dark)', medJm2: 1000 },
];

export function classifyUvRisk(uv: number): SolarRadiationForecastReport['uvRiskCategory'] {
  if (uv >= 11) return 'Extreme';
  if (uv >= 8) return 'Very High';
  if (uv >= 6) return 'High';
  if (uv >= 3) return 'Moderate';
  return 'Low';
}

function getDayOfYear(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const diff = date.getTime() - start;
  return Math.max(1, Math.min(365, Math.floor(diff / 86400000)));
}

function computeSolarElevation(latDeg: number, lonDeg: number, utcDate: Date): number {
  const doy = getDayOfYear(utcDate);
  // Solar declination in degrees (Spencer / Cooper approximation)
  const declDeg = 23.44 * Math.sin(((2 * Math.PI) / 365) * (doy - 81));
  const declRad = (declDeg * Math.PI) / 180;
  const latRad = (latDeg * Math.PI) / 180;

  const utcDecimalHour = utcDate.getUTCHours() + utcDate.getUTCMinutes() / 60;
  const solarTimeHours = (((utcDecimalHour + lonDeg / 15) % 24) + 24) % 24;
  const hourAngleDeg = (solarTimeHours - 12) * 15;
  const hourAngleRad = (hourAngleDeg * Math.PI) / 180;

  const sinEl =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);

  return (Math.asin(Math.max(-1, Math.min(1, sinEl))) * 180) / Math.PI;
}

export function buildSolarRadiationForecast(
  station: WeatherStation,
  obs: CurrentObservation,
  hourly: HourlyForecast[],
  timelineOffsetHours = 0
): SolarRadiationForecastReport {
  const now = new Date(Date.now() + timelineOffsetHours * 3600 * 1000);
  const absLat = Math.abs(station.lat);

  // Total ozone column (Dobson Units): tropical stations ~265-285 DU, mid-latitudes ~310-345 DU
  const seasonalDu = Math.round(18 * Math.cos(((getDayOfYear(now) - 90) * 2 * Math.PI) / 365));
  const ozoneDobson = Math.round(268 + absLat * 1.15 + seasonalDu + ((station.lon % 9) * 1.5));
  const ozoneAnomalyPct = Math.round(((ozoneDobson - 300) / 300) * 100);

  // Altitude boost (~6% per 1000 m)
  const altitudeFactor = 1 + (Math.max(0, station.elevationM) / 1000) * 0.06;
  const altitudeGainPct = Math.round((altitudeFactor - 1) * 100);

  // Build 24-hour diurnal curve starting from -6h to +17h around active simulation time
  const hourlySeries: SolarHourlyForecastPoint[] = [];
  let cumulativeDoseJm2 = 0;

  for (let i = 0; i < 24; i++) {
    const hOffset = i - 6;
    const ptDate = new Date(now.getTime() + hOffset * 3600 * 1000);
    const utcHour = ptDate.getUTCHours();
    const localHour = (((Math.round(utcHour + station.lon / 15)) % 24) + 24) % 24;
    const timeLabel = `${String(localHour).padStart(2, '0')}:00`;

    // Sample hourly cloud cover if available, otherwise blend from current observation
    const hourlyMatch = hourly[Math.min(hourly.length - 1, Math.max(0, i % Math.max(1, hourly.length)))];
    const baseCloud = hourlyMatch ? hourlyMatch.popPercent : obs.cloudCoverPercent;
    const cloudCoverPercent = Math.round(
      Math.max(
        5,
        Math.min(100, obs.cloudCoverPercent * 0.65 + baseCloud * 0.35 + Math.sin(i * 0.45) * 8)
      )
    );

    const elevDeg = computeSolarElevation(station.lat, station.lon, ptDate);
    const sinEl = Math.max(0, Math.sin((elevDeg * Math.PI) / 180));

    // Cloud attenuation (Kasten-Czeplak style)
    const cloudTransmittance = Math.max(0.24, 1 - 0.72 * Math.pow(cloudCoverPercent / 100, 1.45));

    // Clear-sky UV Index calibrated to solar elevation, ozone column, and elevation
    const ozoneFactor = Math.pow(300 / Math.max(220, ozoneDobson), 1.15);
    const rawClearUv = elevDeg > 0 ? 13.8 * Math.pow(sinEl, 1.32) * ozoneFactor * altitudeFactor : 0;
    const clearSkyUv = Math.round(Math.min(15.5, rawClearUv) * 10) / 10;
    const uvIndex = Math.round(clearSkyUv * cloudTransmittance * 10) / 10;

    // Solar irradiance breakdown (W/m^2)
    const airMass = elevDeg > 2 ? 1 / (sinEl + 0.50572 * Math.pow(elevDeg + 6.07995, -1.6364)) : 38;
    const clearGhi = elevDeg > 0 ? 1090 * sinEl * Math.exp(-0.085 * airMass) * (1 + (altitudeFactor - 1) * 0.4) : 0;
    const ghiWm2 = Math.round(clearGhi * cloudTransmittance);
    const dhiFraction = Math.min(0.92, 0.16 + (cloudCoverPercent / 100) * 0.72);
    const dhiWm2 = Math.round(ghiWm2 * dhiFraction);
    const dniWm2 = elevDeg > 3 ? Math.round(Math.max(0, (ghiWm2 - dhiWm2) / Math.max(0.15, sinEl))) : 0;

    // Spectral UVA (approx 5.2% of GHI) and UVB (erythema weighted)
    const uvaWm2 = Math.round(ghiWm2 * 0.052 * 10) / 10;
    const uvbWm2 = Math.round(uvIndex * 0.24 * 100) / 100;

    // Erythemal dose: 1 UV Index unit = 25 mW/m² = 90 J/m² per hour = 0.9 SED/hr
    const erythemalDoseRateMwM2 = Math.round(uvIndex * 25);
    const doseJm2Hr = erythemalDoseRateMwM2 * 3.6; // mW/m² * 3600s / 1000
    const sedPerHour = Math.round((doseJm2Hr / 100) * 100) / 100;
    cumulativeDoseJm2 = Math.round(cumulativeDoseJm2 + doseJm2Hr);
    const cumulativeSed = Math.round((cumulativeDoseJm2 / 100) * 100) / 100;

    hourlySeries.push({
      hourOffset: hOffset,
      utcHour,
      localHour,
      timeLabel,
      solarElevationDeg: Math.round(elevDeg * 10) / 10,
      cloudCoverPercent,
      clearSkyUv,
      uvIndex,
      ghiWm2,
      dniWm2,
      dhiWm2,
      uvaWm2,
      uvbWm2,
      erythemalDoseRateMwM2,
      sedPerHour,
      cumulativeSed,
      cumulativeDoseJm2,
    });
  }

  // Extract current point (hOffset === 0, index 6) and reconcile with live station obs when daytime
  const currentPt = hourlySeries[6] || hourlySeries[0];
  const currentElevationDeg = currentPt.solarElevationDeg;
  const isDaylight = currentElevationDeg > 0 || obs.solarRadiationWm2 > 20;

  // Blend observed station UV/Irradiance when timelineOffsetHours === 0 so telemetry matches obs faithfully
  const currentUvIndex =
    timelineOffsetHours === 0 && obs.uvIndex > 0
      ? obs.uvIndex
      : currentPt.uvIndex;
  const currentClearSkyUv = Math.max(currentUvIndex, currentPt.clearSkyUv);
  const currentGhiWm2 =
    timelineOffsetHours === 0 && obs.solarRadiationWm2 > 0
      ? obs.solarRadiationWm2
      : currentPt.ghiWm2;
  const currentUvaWm2 = Math.round(currentGhiWm2 * 0.052 * 10) / 10;
  const currentUvbWm2 = Math.round(currentUvIndex * 0.24 * 100) / 100;
  const currentSedPerHour = Math.round(currentUvIndex * 0.9 * 100) / 100;

  // Peak UV & Sun Protection Window
  const peakPt = hourlySeries.reduce((best, pt) => (pt.uvIndex > best.uvIndex ? pt : best), hourlySeries[0]);
  const protHours = hourlySeries.filter((p) => p.uvIndex >= 3);
  const peakProtectionWindow =
    protHours.length > 0
      ? `${protHours[0].timeLabel} – ${protHours[protHours.length - 1].timeLabel} LT`
      : 'Low UV all day';

  const dailyCumulativeJm2 = hourlySeries[hourlySeries.length - 1]?.cumulativeDoseJm2 || 0;
  const dailyCumulativeSed = hourlySeries[hourlySeries.length - 1]?.cumulativeSed || 0;
  const dailyInsolationKwhM2 =
    Math.round((hourlySeries.reduce((sum, p) => sum + p.ghiWm2, 0) / 1000) * 100) / 100;

  const currentDoseRateW = Math.max(0.001, (currentUvIndex * 25) / 1000);
  const skinDosages: FitzpatrickSkinDosage[] = SKIN_TYPE_DEFS.map((st) => {
    if (currentUvIndex < 0.8) {
      return {
        ...st,
        safeMinutesUnprotected: null,
        safeMinutesSpf30: null,
        safeMinutesSpf50: null,
        vitaminDMinutes: null,
      };
    }
    const rawMin = Math.round(st.medJm2 / (currentDoseRateW * 60));
    const spf30Min = Math.min(480, Math.round(rawMin * 18)); // realistic real-world attenuation factor
    const spf50Min = Math.min(600, Math.round(rawMin * 28));
    const vitDMin = Math.max(6, Math.min(90, Math.round(rawMin * 0.35)));
    return {
      ...st,
      safeMinutesUnprotected: rawMin,
      safeMinutesSpf30: spf30Min,
      safeMinutesSpf50: spf50Min,
      vitaminDMinutes: vitDMin,
    };
  });

  const cloudTransmissionPct = Math.round(
    Math.max(24, (1 - 0.72 * Math.pow(obs.cloudCoverPercent / 100, 1.45)) * 100)
  );

  return {
    stationIcao: station.icao,
    generatedUtc: now.toISOString(),
    solarElevationDeg: currentElevationDeg,
    solarZenithDeg: Math.round((90 - currentElevationDeg) * 10) / 10,
    isDaylight,
    ozoneDobson,
    ozoneAnomalyPct,
    altitudeGainPct,
    cloudTransmissionPct,
    currentClearSkyUv,
    currentUvIndex,
    uvRiskCategory: classifyUvRisk(currentUvIndex),
    currentGhiWm2,
    currentUvaWm2,
    currentUvbWm2,
    currentSedPerHour,
    peakUvToday: peakPt.uvIndex,
    peakUvLocalTime: peakPt.timeLabel,
    peakProtectionWindow,
    dailyCumulativeSed,
    dailyCumulativeJm2,
    dailyInsolationKwhM2,
    hourlySeries,
    skinDosages,
  };
}

export function buildSolarForecastCsv(
  station: WeatherStation,
  report: SolarRadiationForecastReport
): string {
  const headerLines = [
    `# IMSS WeatherNow — Real-Time Solar UV Index & Radiation Dosage Forecast`,
    `# Station: ${station.icao} (${station.name}, ${station.city}, ${station.country}) | Elevation: ${station.elevationM} m`,
    `# Generated UTC: ${report.generatedUtc} | Total Ozone Column: ${report.ozoneDobson} DU (${report.ozoneAnomalyPct >= 0 ? '+' : ''}${report.ozoneAnomalyPct}%)`,
    `# Peak UV Today: ${report.peakUvToday} at ${report.peakUvLocalTime} LT | Daily Cumulative Erythemal Dose: ${report.dailyCumulativeSed} SED (${report.dailyCumulativeJm2} J/m2) | Insolation: ${report.dailyInsolationKwhM2} kWh/m2`,
  ];

  const columns = [
    'Hour_Offset',
    'Local_Time',
    'UTC_Hour',
    'Solar_Elevation_Deg',
    'Cloud_Cover_Pct',
    'Clear_Sky_UV_Index',
    'Forecast_UV_Index',
    'GHI_W_m2',
    'DNI_W_m2',
    'DHI_W_m2',
    'UVA_W_m2',
    'UVB_W_m2',
    'Erythemal_Dose_Rate_mW_m2',
    'SED_Per_Hour',
    'Cumulative_Dose_SED',
    'Cumulative_Dose_J_m2',
  ].join(',');

  const rows = report.hourlySeries.map((pt) =>
    [
      pt.hourOffset,
      pt.timeLabel,
      `${String(pt.utcHour).padStart(2, '0')}:00Z`,
      pt.solarElevationDeg,
      pt.cloudCoverPercent,
      pt.clearSkyUv,
      pt.uvIndex,
      pt.ghiWm2,
      pt.dniWm2,
      pt.dhiWm2,
      pt.uvaWm2,
      pt.uvbWm2,
      pt.erythemalDoseRateMwM2,
      pt.sedPerHour,
      pt.cumulativeSed,
      pt.cumulativeDoseJm2,
    ].join(',')
  );

  return [...headerLines, columns, ...rows].join('\n');
}
