import {
  cToF,
  fToC,
  kmhToKnots,
  kmhToMph,
  hpaToInHg,
  formatTemp,
  formatWind,
  formatPressure,
  calculateHeatIndex,
  getDbzColor,
  getVelocityColor,
} from '../src/utils/metCalculations';
import {
  computeBeamAltitudeKm,
  computeBeamSpreadKm,
  adjustReflectivityForBeamTilt,
  adjustVelocityForBeamTilt,
} from '../src/utils/radarColorTransition';
import {
  buildSolarRadiationForecast,
  classifyUvRisk,
  buildSolarForecastCsv,
} from '../src/utils/solarRadiationModel';
import { getPlatformMeta } from '../src/utils/satelliteImagery';
import {
  buildSkewTProfileCsvReport,
  computeHodographAndAdvection,
  computeSoundingMetrics,
} from '../src/utils/thermodynamics';
import { MeteorologicalApiService } from '../src/services/metApi';
import {
  buildEnsembleAnalysis,
  buildDualEnsembleComparison,
  ENSEMBLE_MODELS,
} from '../src/utils/ensembleModel';
import { analyzeLightningTelemetry } from '../src/utils/lightningTelemetry';
import { WeatherStation, CurrentObservation } from '../src/types/weather';

export function runUnitTests(): { total: number; passed: number; failed: number } {
  let total = 0;
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`  ✓ [UNIT] ${testName}`);
    } else {
      failed++;
      console.error(`  ✗ [UNIT] FAIL: ${testName}`);
    }
  }

  console.log('\n--- Running Meteorological & Engineering Unit Tests ---');

  // 1. Temperature conversions
  assert(cToF(0) === 32, '0°C converts exactly to 32°F');
  assert(cToF(100) === 212, '100°C converts exactly to 212°F');
  assert(Math.abs(fToC(32) - 0) < 0.001, '32°F converts to 0°C');
  assert(Math.abs(fToC(98.6) - 37) < 0.1, '98.6°F converts to ~37°C');

  // 2. Wind and Pressure Conversions
  assert(Math.abs(kmhToKnots(100) - 53.9957) < 0.01, '100 km/h converts to ~54 knots');
  assert(Math.abs(kmhToMph(100) - 62.1371) < 0.01, '100 km/h converts to ~62.14 mph');
  assert(Math.abs(hpaToInHg(1013.25) - 29.92) < 0.05, '1013.25 hPa converts to standard 29.92 inHg');

  // 3. Formatting
  assert(formatTemp(23.4, 'metric') === '23°C', 'formatTemp metric rounds properly');
  assert(formatTemp(23.4, 'imperial') === '74°F', 'formatTemp imperial formats to Fahrenheit');
  assert(formatWind(45, 'metric') === '45 km/h', 'formatWind metric outputs km/h');
  assert(formatWind(45, 'imperial') === '28 mph', 'formatWind imperial outputs mph');
  assert(formatPressure(1013, 'metric') === '1013 hPa', 'formatPressure metric outputs hPa');
  assert(formatPressure(1013, 'imperial').includes('inHg'), 'formatPressure imperial outputs inHg');

  // 4. Heat Index
  const hiModerate = calculateHeatIndex(20, 50);
  assert(hiModerate === 20, 'Below 27°C heat index returns original temp');
  const hiHigh = calculateHeatIndex(35, 75);
  assert(hiHigh > 35, 'High temperature and humidity yields elevated Heat Index');

  // 5. Radar Reflectivity & Velocity Color Mapping
  assert(getDbzColor(2) === 'transparent', 'Below 5 dBZ reflectivity is transparent');
  assert(getDbzColor(32) === '#008e00', '32 dBZ returns green reflectivity');
  assert(getDbzColor(58) === '#d40000', '58 dBZ returns severe dark red reflectivity');
  assert(getVelocityColor(-26) === '#004d40', 'Strong inbound velocity returns deep teal');
  assert(getVelocityColor(0) === '#78909c', 'Zero radial velocity returns neutral gray');
  assert(getVelocityColor(28) === '#bf360c', 'Strong outbound velocity returns crimson red');

  // 6. Radar Beam Geometry Physics (4/3 Effective Earth Radius)
  const beamAlt50 = computeBeamAltitudeKm(50, 0.5);
  assert(beamAlt50 > 0.4 && beamAlt50 < 1.2, `Beam altitude at 50km/0.5° tilt is plausible (${beamAlt50.toFixed(2)}km)`);
  const beamAlt150 = computeBeamAltitudeKm(150, 0.5);
  assert(beamAlt150 > beamAlt50, 'Beam altitude increases with range due to beam tilt and earth curvature');

  const beamSpread = computeBeamSpreadKm(100);
  assert(beamSpread > 1.2 && beamSpread < 2.5, `1.0° half-power beam width at 100km expands as expected (${beamSpread.toFixed(2)}km)`);

  // 7. Radar Beam Tilt Adjustments
  const highTiltDbz = adjustReflectivityForBeamTilt(50, 80, 12.0);
  assert(highTiltDbz < 25, 'High tilt angle (12°) overshoots storm core causing sharp reflectivity attenuation');
  const midTiltDbz = adjustReflectivityForBeamTilt(50, 80, 2.4);
  assert(midTiltDbz > 40, 'Mid tilt angle samples convective core effectively');
  const tiltedVel = adjustVelocityForBeamTilt(25, 60, 1.5);
  assert(Math.abs(tiltedVel) > 0, 'Velocity tilt projection retains physical component');

  // 8. Solar Position & UV Radiation Model
  const dummyStation: WeatherStation = {
    id: 'test-01',
    name: 'Addis Ababa Bole Terminal',
    city: 'Addis Ababa',
    country: 'Ethiopia',
    icao: 'HAAB',
    wmoId: '63450',
    lat: 8.9806,
    lon: 38.7994,
    elevationM: 2324,
    radarBand: 'S-Band',
    radarModel: 'EEC Defender S-Band Dual-Pol',
    status: 'ONLINE',
  };

  const dummyObs: CurrentObservation = {
    timestamp: new Date().toISOString(),
    stationId: 'test-01',
    temperatureC: 22,
    feelsLikeC: 22,
    dewPointC: 9.5,
    relativeHumidity: 45,
    pressureHpa: 1022,
    pressureTendency: 'steady',
    windSpeedKmh: 14,
    windGustKmh: 22,
    windDirectionDeg: 120,
    windCardinal: 'ESE',
    visibilityKm: 16,
    cloudCoverPercent: 20,
    cloudBaseMeters: 1800,
    solarRadiationWm2: 650,
    uvIndex: 8.5,
    precipRateMmH: 0,
    precipAccum24hMm: 0,
    conditionText: 'Clear skies',
    conditionIcon: 'Sun',
    aqi: {
      index: 28,
      category: 'Good',
      pm25: 6.8,
      pm10: 12.4,
      o3: 42.1,
      no2: 8.5,
    },
  };

  assert(classifyUvRisk(1.5) === 'Low', 'UV 1.5 is classified as Low');
  assert(classifyUvRisk(4.0) === 'Moderate', 'UV 4.0 is classified as Moderate');
  assert(classifyUvRisk(6.5) === 'High', 'UV 6.5 is classified as High');
  assert(classifyUvRisk(9.0) === 'Very High', 'UV 9.0 is classified as Very High');
  assert(classifyUvRisk(12.0) === 'Extreme', 'UV 12.0 is classified as Extreme');

  const solarReport = buildSolarRadiationForecast(dummyStation, dummyObs, [], 0);
  assert(solarReport.currentUvIndex >= 0, 'Current UV index is non-negative');
  assert(solarReport.skinDosages.length === 6, 'Generates dosages for all 6 Fitzpatrick skin types');
  assert(solarReport.dailyCumulativeSed >= 0, 'Daily cumulative erythemal dose is non-negative');
  const csvData = buildSolarForecastCsv(dummyStation, solarReport);
  assert(csvData.includes('UTC_Hour') && csvData.includes('Forecast_UV_Index'), 'Solar radiation CSV export contains valid columns');

  // 9. GOES & Himawari Orbital Satellite Detection
  const tokyoMeta = getPlatformMeta({ ...dummyStation, lon: 139.78, lat: 35.55 });
  assert(tokyoMeta.platform === 'HIMAWARI' && tokyoMeta.subSatelliteLon === '140.7°E', 'Western Pacific station auto-selects Himawari-9 (140.7°E)');
  const nyMeta = getPlatformMeta({ ...dummyStation, lon: -73.78, lat: 40.64 });
  assert(nyMeta.platform === 'GOES' && nyMeta.subSatelliteLon === '75.2°W', 'North American station auto-selects GOES-East (75.2°W)');

  // 10. Sounding Hodograph, SRH & Raw CSV Export
  const stnList = MeteorologicalApiService.getStations();
  const sampleSounding = MeteorologicalApiService.getSounding(stnList[0].id);
  const sampleMetrics = computeSoundingMetrics(sampleSounding, 0, 0, 'SB');
  const hodoAnalysis = computeHodographAndAdvection(sampleMetrics.sortedLevels, stnList[0].lat);
  assert(hodoAnalysis.vectors.length === sampleSounding.levels.length, 'Hodograph converts every sounding pressure level into U/V vectors');
  assert(typeof hodoAnalysis.srh03KmM2s2 === 'number' && !Number.isNaN(hodoAnalysis.srh03KmM2s2), 'Computes finite 0-3 km Storm-Relative Helicity');
  const rawCsvReport = buildSkewTProfileCsvReport(
    [{ station: stnList[0], metrics: sampleMetrics, timestamp: sampleSounding.timestamp }],
    {
      mode: 'vertical-profile',
      includeMetadataComments: true,
      includeDerivedThermodynamics: true,
      surfaceTempDeltaC: 0,
      surfaceDewDeltaC: 0,
      primaryGradient: null,
    }
  );
  assert(rawCsvReport.rowCount === sampleSounding.levels.length && rawCsvReport.csv.includes('Pressure_hPa') && rawCsvReport.csv.includes('Theta_E_K'), 'Exports complete raw sounding layers and derived thermodynamic columns in CSV');

  // 11. GFS & ECMWF Ensemble Spaghetti Plume Spread Analysis
  const sampleDaily = MeteorologicalApiService.getDailyForecast(stnList[0].id);
  const ecmwfTemp = buildEnsembleAnalysis(stnList[0], dummyObs, sampleDaily, 'ecmwf-eps', 'temp', 'metric');
  const gfsPrecip = buildEnsembleAnalysis(stnList[0], dummyObs, sampleDaily, 'gefs', 'precip', 'metric');
  const dualTempCmp = buildDualEnsembleComparison(stnList[0], dummyObs, sampleDaily, 'temp', 'metric');
  const dualPrecipCmp = buildDualEnsembleComparison(stnList[0], dummyObs, sampleDaily, 'precip', 'metric');
  assert(
    ENSEMBLE_MODELS.gefs.name.includes('GFS') && ecmwfTemp.totalMembers === 51 && gfsPrecip.totalMembers === 31,
    'Ensemble engine supports 51-member ECMWF EPS and 31-member GFS / NCEP GEFS'
  );
  assert(
    dualTempCmp.series.length === 21 &&
      dualTempCmp.series[10].ecmwfP10 <= dualTempCmp.series[10].ecmwfP90 &&
      dualTempCmp.series[10].gfsP10 <= dualTempCmp.series[10].gfsP90 &&
      typeof dualTempCmp.series[10].gfs_m7 === 'number',
    'Dual GFS vs ECMWF temperature spaghetti plume enforces quantile ordering and 16-member trajectories'
  );
  assert(
    dualPrecipCmp.series.every((pt) => pt.ecmwfP10 >= 0 && pt.gfsP10 >= 0) &&
      dualPrecipCmp.consensusAgreementPct >= 50 &&
      dualPrecipCmp.consensusAgreementPct <= 100,
    'Dual GFS vs ECMWF precipitation plume maintains non-negative bounds and consensus metrics'
  );

  // 12. Real-Time CG Lightning Strike Detection & Polarity Mapping
  const radarFrames = MeteorologicalApiService.getRadarFrames();
  const ltgReport = analyzeLightningTelemetry(stnList[0], dummyObs, radarFrames[0], 42);
  const posStrikes = ltgReport.strikes.filter((s) => s.polarity === '+' && s.type === 'POS_CG');
  const negStrikes = ltgReport.strikes.filter((s) => s.polarity === '-' && s.type === 'NEG_CG');
  assert(
    posStrikes.length > 0 && negStrikes.length > 0,
    `Lightning processor resolves both +CG (${posStrikes.length}) and -CG (${negStrikes.length}) ground strokes`
  );
  assert(
    posStrikes.every((s) => s.peakCurrentKa > 0) && negStrikes.every((s) => s.peakCurrentKa < 0),
    'CG stroke polarity signs (+kA for +CG, -kA for -CG) match discharge physics'
  );

  return { total, passed, failed };
}
