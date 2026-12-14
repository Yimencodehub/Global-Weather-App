import { MeteorologicalApiService } from '../src/services/metApi';
import { UniversalGeocodingService } from '../src/services/geocodingService';
import { WeatherStation, CurrentObservation } from '../src/types/weather';
import { analyzeAviationWindShear } from '../src/utils/aviationWindShear';
import { generate24hCgLightningHistory } from '../src/utils/lightningHistory';
import { analyzeLightningTelemetry } from '../src/utils/lightningTelemetry';
import { analyzeMarineBuoyNetwork } from '../src/utils/marineBuoyTelemetry';
import { computeAtmosphericDispersion } from '../src/utils/atmosphericDispersion';
import { computeCumulativeCgHeatmap, sampleCgHeatmapAtKm } from '../src/utils/cgHeatmap';
import {
  computeDopplerShearAndWidth,
  generateRadarWindField,
  analyzeRadialVelocityShear,
  detectHookEchoPolygons,
} from '../src/utils/dopplerKinematics';
import {
  buildDecadalClimateSeries,
  buildClimatologyComparisonDataset,
} from '../src/utils/climateAnalytics';
import { computeWindRoseSummary, buildWindRoseCsv } from '../src/utils/windRoseAnalytics';
import {
  analyzeRegionalEvacuationAndRouting,
  exportEvacuationPlanToKml,
} from '../src/utils/evacuationRouting';

export async function runIntegrationTests(): Promise<{
  total: number;
  passed: number;
  failed: number;
}> {
  let total = 0;
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`  ✓ [INTEGRATION] ${testName}`);
    } else {
      failed++;
      console.error(`  ✗ [INTEGRATION] FAIL: ${testName}`);
    }
  }

  console.log('\n--- Running Meteorological API, Telemetry Modules & Resilience Tests ---');

  // 1. Station Registry Integrity
  const stations = MeteorologicalApiService.getStations();
  assert(stations.length > 0, `Station registry contains ${stations.length} official meteorological stations`);

  stations.forEach((st) => {
    assert(
      st.lat >= -90 && st.lat <= 90 && st.lon >= -180 && st.lon <= 180,
      `Station ${st.name} (${st.icao}) coordinates [${st.lat}, ${st.lon}] are valid WGS-84`
    );
    assert(st.elevationM >= -500 && st.elevationM <= 9000, `Station ${st.icao} elevation ${st.elevationM}m is within terrestrial bounds`);
    assert(['ONLINE', 'CALIBRATING', 'DEGRADED'].includes(st.status), `Station ${st.icao} status ${st.status} is a valid operational status`);
    assert(typeof st.radarBand === 'string' && st.radarBand.length > 0, `Station ${st.icao} has assigned radar band (${st.radarBand})`);
  });

  // 2. Observation & Forecast Telemetry Integrity
  const firstStation = stations[0];
  const obs = MeteorologicalApiService.getCurrentObservation(firstStation.id);
  const hourly = MeteorologicalApiService.getHourlyForecast(firstStation.id);
  const daily = MeteorologicalApiService.getDailyForecast(firstStation.id);
  const alerts = MeteorologicalApiService.getAlerts();

  assert(obs.temperatureC > -60 && obs.temperatureC < 65, `Observation temperature ${obs.temperatureC}°C is physically realistic`);
  assert(obs.relativeHumidity >= 0 && obs.relativeHumidity <= 100, `Relative humidity ${obs.relativeHumidity}% is bounded in [0, 100]`);
  assert(obs.pressureHpa >= 800 && obs.pressureHpa <= 1100, `Barometric pressure ${obs.pressureHpa} hPa is within standard atmospheric bounds`);
  assert(obs.windDirectionDeg >= 0 && obs.windDirectionDeg <= 360, `Wind azimuth ${obs.windDirectionDeg}° is valid`);
  assert(hourly.length >= 12 && daily.length >= 7, 'Hourly (>=12) and daily (>=7) forecast streams populated');

  // 3. Doppler Radar Volume Frames & Kinematics
  const frames = MeteorologicalApiService.getRadarFrames();
  assert(frames.length >= 3, `Radar processor generated ${frames.length} volume scan frames`);
  frames.forEach((f, idx) => {
    assert(f.points.length > 0, `Frame ${idx} (${f.timestamp}) contains ${f.points.length} echo sample gates`);
    assert(f.maxRangeKm >= 100, `Frame ${idx} covers full volume scan range (${f.maxRangeKm}km)`);
    if (f.stormCells.length > 0) {
      f.stormCells.forEach((c) => {
        assert(c.maxDbz >= 20 && c.maxDbz <= 85, `Storm cell ${c.id} core reflectivity ${c.maxDbz} dBZ is realistic`);
      });
    }
  });

  const shearReport = computeDopplerShearAndWidth(frames[0], 0.5, 1.5, 4.0);
  const windField = generateRadarWindField(frames[0], obs.windSpeedKmh, obs.windDirectionDeg, 0.5, 34);
  const velShear = analyzeRadialVelocityShear(frames[0], 0.5);
  const hookPolys = detectHookEchoPolygons(frames[0], 0, frames[1], 0.5);
  assert(
    shearReport.totalGateCount === frames[0].points.length && shearReport.peakSwMs >= 0,
    `Doppler kinematics scanned ${shearReport.totalGateCount} gates (peak SW ${shearReport.peakSwMs} m/s)`
  );
  assert(windField.length > 10 && velShear.signatures.length >= 0, `Radar wind vector field generated (${windField.length} vectors)`);
  assert(Array.isArray(hookPolys), 'Supercell hook-echo polygon detector executes cleanly');

  // 4. Upper-Air Atmospheric Sounding Profile
  const sounding = MeteorologicalApiService.getSounding(firstStation.id);
  assert(sounding.levels.length >= 5, `Sounding profile contains ${sounding.levels.length} pressure levels`);
  const sorted = [...sounding.levels].sort((a, b) => b.pressureHpa - a.pressureHpa);
  assert(sorted[0].pressureHpa >= 850, `Surface level pressure is ${sorted[0].pressureHpa} hPa`);
  assert(sorted[sorted.length - 1].pressureHpa <= 300, `Upper tropospheric level reaches ${sorted[sorted.length - 1].pressureHpa} hPa`);

  // 5. Aviation Wind Shear, Lightning History & Cumulative CG Heatmap
  const aviationReport = analyzeAviationWindShear(firstStation, obs, frames[0], 0.5);
  assert(
    aviationReport.runways.length >= 2 &&
      ['MICROBURST_ALERT', 'WIND_SHEAR_ADVISORY', 'NOMINAL'].includes(aviationReport.overallLevel),
    `Aviation LLWS analyzer resolved ${aviationReport.runways.length} runway corridors (${aviationReport.overallLevel})`
  );

  const lightning24h = generate24hCgLightningHistory(firstStation, obs, 3.5);
  const ltgNow = analyzeLightningTelemetry(firstStation, obs, frames[0], 18);
  const cgHeatmap = computeCumulativeCgHeatmap(firstStation, frames, 0, ltgNow.strikes, 20, '1h', 18);
  const sampledHeat = cgHeatmap.hotspotCell
    ? sampleCgHeatmapAtKm(cgHeatmap, cgHeatmap.hotspotCell.xKm, cgHeatmap.hotspotCell.yKm)
    : null;
  assert(
    lightning24h.bins.length === 24 && lightning24h.summary.peakDensityPer100Km2Hr >= 0,
    `24h CG lightning history computed across 24 bins (peak ${lightning24h.summary.peakDensityPer100Km2Hr} fl/100km²/hr)`
  );
  assert(
    cgHeatmap.activeGridCellCount >= 0 && (!cgHeatmap.hotspotCell || sampledHeat !== null),
    `Cumulative CG spatial heatmap indexed ${cgHeatmap.activeGridCellCount} active cells`
  );

  // 6. Marine Buoy Network & Atmospheric Dispersion Modules
  const marineReport = analyzeMarineBuoyNetwork(firstStation, obs, 0);
  assert(
    marineReport.buoys.length >= 3 && marineReport.maxHsM >= 0,
    `Marine buoy telemetry resolved ${marineReport.buoys.length} NDBC offshore buoys (max Hs ${marineReport.maxHsM}m)`
  );

  const dispersion = computeAtmosphericDispersion(firstStation, {
    sourceType: 'chemical_plume',
    emissionRateKgS: 120,
    windSpeedMs: Math.max(2, obs.windSpeedKmh / 3.6),
    windDirDeg: obs.windDirectionDeg,
    stabilityClass: 'C',
    mixingHeightM: 1200,
  });
  assert(
    dispersion.receptors.length > 0 && dispersion.plumeContourCoords.length === 3 && dispersion.peakConcentrationMgM3 >= 0,
    `Gaussian plume dispersion computed ${dispersion.receptors.length} receptor points (peak ${dispersion.peakConcentrationMgM3} mg/m³)`
  );

  // 7. Climate Analytics, Wind Rose & Evacuation Routing
  const decadalClimate = buildDecadalClimateSeries(firstStation, obs, 2017, 2026, 'metric');
  const climCompare = buildClimatologyComparisonDataset({
    primaryStation: firstStation,
    primaryObservation: obs,
    compareStation: stations[1] || null,
    compareObservation: stations[1] ? MeteorologicalApiService.getCurrentObservation(stations[1].id) : null,
    baselinePeriod: '1991-2020',
    unit: 'metric',
  });
  assert(
    decadalClimate.series.length >= 8 && climCompare.annualSeries.length >= 60,
    `Climate analytics produced ${decadalClimate.series.length} decadal points & ${climCompare.annualSeries.length}-year comparative record`
  );

  const windRose = computeWindRoseSummary(firstStation, obs, hourly, daily, '24h', 0);
  const windRoseCsv = buildWindRoseCsv(windRose, firstStation, 'metric');
  assert(
    windRose.sectors.length === 16 && windRoseCsv.includes('station_icao') && windRoseCsv.includes(firstStation.icao),
    `Wind rose analytics generated 16 directional sectors (prevailing ${windRose.prevailingSector}) and CSV export`
  );

  const evacReport = analyzeRegionalEvacuationAndRouting({
    station: firstStation,
    obs,
    alerts,
    scenario: 'FLASH_FLOOD',
  });
  const evacKml = exportEvacuationPlanToKml(evacReport, firstStation.name);
  assert(
    evacReport.corridors.length > 0 && evacKml.includes('<kml') && evacKml.includes(firstStation.icao),
    `Evacuation router modeled ${evacReport.corridors.length} corridors and valid KML GIS export`
  );

  // 8. Dynamic Station Ingestion & Coordinate Guard
  const testDynStation: WeatherStation = {
    id: 'dyn-test-01',
    name: 'Dire Dawa International',
    city: 'Dire Dawa',
    country: 'Ethiopia',
    icao: 'HADR',
    wmoId: '63471',
    lat: 9.6247,
    lon: 41.8542,
    elevationM: 1167,
    radarBand: 'C-Band',
    radarModel: 'Kavouras C-Band Doppler',
    status: 'ONLINE',
  };

  const testDynObs: CurrentObservation = {
    ...obs,
    temperatureC: 31,
    relativeHumidity: 32,
    conditionText: 'Sunny and dry',
  };

  MeteorologicalApiService.registerDynamicLocation(testDynStation, testDynObs, [], []);
  const retrievedStation = MeteorologicalApiService.getStationById('dyn-test-01');
  assert(retrievedStation !== undefined, 'Dynamically registered station was successfully persisted in memory');
  assert(retrievedStation?.city === 'Dire Dawa', 'Retrieved dynamic station retains city and metadata');

  const invalidHydration = await MeteorologicalApiService.hydrateStationLive({
    ...firstStation,
    lat: Number.NaN,
    lon: 38.79,
  });
  assert(invalidHydration === false, 'hydrateStationLive rejects non-finite coordinates without throwing');

  // 9. API Error Handling & Fallback Resilience (Mocked fetch scenarios)
  const originalFetch = globalThis.fetch;
  try {
    // 9a. HTTP 500 & 429 Upstream Failures -> Curated Geocoding + Synthetic Telemetry Fallbacks
    globalThis.fetch = (async () =>
      new Response('Upstream service overloaded', { status: 500 })) as typeof fetch;

    const searchOn500 = await UniversalGeocodingService.searchLocations('Addis Ababa');
    assert(
      searchOn500.length > 0 && searchOn500[0].source === 'curated',
      'searchLocations gracefully falls back to curated gazetteer on HTTP 500'
    );

    const weatherOn500 = await UniversalGeocodingService.fetchLiveWeatherForLocation({
      id: 'fallback-nairobi',
      name: 'Nairobi Fallback',
      fullName: 'Nairobi, Kenya',
      country: 'Kenya',
      adminRegion: 'Nairobi',
      featureType: 'city',
      featureLabel: 'City',
      icon: '🏙️',
      lat: -1.2921,
      lon: 36.8219,
      elevationM: 1795,
      source: 'curated',
    });
    assert(
      weatherOn500.station.id.startsWith('GEO-') &&
        Number.isFinite(weatherOn500.observation.temperatureC) &&
        weatherOn500.hourly.length === 12 &&
        weatherOn500.daily.length === 7,
      'fetchLiveWeatherForLocation synthesizes valid highland/latitudinal fallback telemetry on HTTP 500'
    );

    // 9b. Offline Network Exception (ECONNREFUSED)
    globalThis.fetch = (async () => {
      throw new Error('ECONNREFUSED: offline test harness');
    }) as typeof fetch;

    const searchOfflineCurated = await UniversalGeocodingService.searchLocations('Ras Dashen');
    const searchOfflineCoord = await UniversalGeocodingService.searchLocations('35.6762, 139.6503');
    const weatherOffline = await UniversalGeocodingService.fetchLiveWeatherForLocation({
      id: 'fallback-tokyo',
      name: 'Tokyo Offline',
      fullName: 'Tokyo, Japan',
      country: 'Japan',
      featureType: 'city',
      featureLabel: 'City',
      icon: '🏙️',
      lat: 35.6762,
      lon: 139.6503,
      elevationM: 40,
      source: 'curated',
    });
    assert(
      searchOfflineCurated.some((r) => r.name.includes('Ras Dashen')) &&
        searchOfflineCoord.length === 1 &&
        searchOfflineCoord[0].source === 'coordinate' &&
        weatherOffline.hourly.length === 12 &&
        weatherOffline.daily.length === 7 &&
        Number.isFinite(weatherOffline.observation.dewPointC),
      'Geocoding (curated & GPS coords) and live weather recover cleanly when fetch rejects offline'
    );

    // 9c. Malformed JSON from one provider while valid payload or fallback handles remaining path
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('geocoding-api.open-meteo.com')) {
        return new Response('{corrupted-json', { status: 200 });
      }
      if (url.includes('nominatim.openstreetmap.org')) {
        return new Response(
          JSON.stringify([
            {
              name: 'Bahir Dar',
              display_name: 'Bahir Dar, Amhara, Ethiopia',
              lat: '11.5742',
              lon: '37.3614',
              address: { country: 'Ethiopia', state: 'Amhara' },
            },
          ]),
          { status: 200 }
        );
      }
      // Out-of-range / boundary null telemetry to verify clamping & Magnus-Tetens NaN protection
      return new Response(
        JSON.stringify({
          elevation: 1800,
          current: {
            temperature_2m: null,
            relative_humidity_2m: 0, // Must clamp to >= 1 so Math.log(0) cannot produce -Infinity
            apparent_temperature: null,
            precipitation: -5,
            weather_code: 95,
            cloud_cover: 140,
            surface_pressure: -20, // Must default to 1018 hPa
            wind_speed_10m: -12,
            wind_direction_10m: 410,
            wind_gusts_10m: -3,
          },
          hourly: {
            time: ['2026-06-04T12:00:00Z'],
            temperature_2m: [22.5],
            precipitation_probability: [120],
            precipitation: [-1],
            weather_code: [2],
            wind_speed_10m: [18],
            wind_direction_10m: [135],
            uv_index: [-4],
          },
          daily: {
            time: ['invalid-date-format', '2026-06-05'],
            weather_code: [3, 61],
            temperature_2m_max: [25, 23],
            temperature_2m_min: [14, 13],
            precipitation_sum: [-2, 12.4],
            precipitation_probability_max: [40, 80],
            wind_speed_10m_max: [24, 31],
            uv_index_max: [7.2, 6.1],
          },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const mixedJsonResults = await UniversalGeocodingService.searchLocations('Bahir Dar');
    assert(
      mixedJsonResults.some((r) => r.name.includes('Bahir Dar') && r.source === 'nominatim'),
      'searchLocations survives malformed JSON from Open-Meteo and returns Nominatim OSM hits'
    );

    const clampedLive = await UniversalGeocodingService.fetchLiveWeatherForLocation({
      id: 'nom-bahir-dar',
      name: 'Bahir Dar',
      fullName: 'Bahir Dar, Amhara, Ethiopia',
      country: 'Ethiopia',
      featureType: 'city',
      featureLabel: 'City',
      icon: '🏙️',
      lat: 11.5742,
      lon: 37.3614,
      elevationM: 1800,
      source: 'nominatim',
    });
    assert(
      Number.isFinite(clampedLive.observation.dewPointC) &&
        clampedLive.observation.relativeHumidity === 1 &&
        clampedLive.observation.pressureHpa === 1018 &&
        clampedLive.observation.windDirectionDeg === 50 &&
        clampedLive.daily.length === 2 &&
        clampedLive.daily[0].dayName !== 'Invalid Date',
      'fetchLiveWeatherForLocation clamps RH=0/negative pressure/out-of-range fields and guards invalid forecast dates'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  return { total, passed, failed };
}
