import {
  GLOBAL_STATIONS,
  CURRENT_OBSERVATIONS,
  MOCK_RADAR_FRAMES,
  MOCK_SOUNDING,
  MOCK_HOURLY,
  MOCK_DAILY,
  MOCK_ALERTS,
  MOCK_CLIMATE_TRENDS,
  MOCK_WMO_REPORTS,
  POSTGRES_DDL_SCHEMA,
  PYTHON_INGEST_PIPELINE_CODE
} from '../data/mockWeather';
import { WeatherStation, CurrentObservation, EarlyWarningAlert } from '../types/weather';
import { UniversalGeocodingService } from './geocodingService';
import { sanitizeTextInput } from '../utils/htmlEscape';
import { syncAlertsToOfflineCache } from '../utils/offlineFieldCache';

export interface SqlQueryResult {
  columns: string[];
  rows: Record<string, any>[];
  rowCount: number;
  executionTimeMs: number;
  sqlDialect: 'PostgreSQL 16 (Relational/PostGIS)';
}

export interface PythonExecutionLog {
  timestamp: string;
  level: 'INFO' | 'SUCCESS' | 'WARNING';
  message: string;
}

const ALERTS_STORAGE_KEY = 'imss_dispatched_alerts_v1';
const LIVE_CACHE_TTL_MS = 5 * 60 * 1000;

function isValidEarlyWarningAlert(item: unknown): item is EarlyWarningAlert {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.headline === 'string' &&
    typeof candidate.event === 'string' &&
    typeof candidate.severity === 'string' &&
    typeof candidate.areaDesc === 'string' &&
    Array.isArray(candidate.polygon)
  );
}

function loadInitialAlerts(): EarlyWarningAlert[] {
  if (typeof window === 'undefined') return [...MOCK_ALERTS];
  try {
    const raw = window.localStorage.getItem(ALERTS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(isValidEarlyWarningAlert);
      if (valid.length > 0) {
        return valid;
      }
    }
  } catch {
    // ignore corrupted storage payloads and restore defaults
  }
  return [...MOCK_ALERTS];
}

export class MeteorologicalApiService {
  private static alerts: EarlyWarningAlert[] = loadInitialAlerts();
  private static dynamicStations: WeatherStation[] = [];
  private static dynamicObservations: Record<string, CurrentObservation> = {};
  private static dynamicHourly: Record<string, any[]> = {};
  private static dynamicDaily: Record<string, any[]> = {};
  private static liveHydratedAt: Record<string, number> = {};
  private static inflightHydrations = new Map<string, Promise<boolean>>();

  static registerDynamicLocation(
    station: WeatherStation,
    observation: CurrentObservation,
    hourly?: any[],
    daily?: any[]
  ) {
    if (!this.dynamicStations.some((s) => s.id === station.id) && !GLOBAL_STATIONS.some((s) => s.id === station.id)) {
      this.dynamicStations = [station, ...this.dynamicStations];
    }
    this.dynamicObservations[station.id] = {
      ...observation,
      stationId: station.id,
    };
    if (hourly && hourly.length) {
      this.dynamicHourly[station.id] = hourly;
    }
    if (daily && daily.length) {
      this.dynamicDaily[station.id] = daily;
    }
    this.liveHydratedAt[station.id] = Date.now();
  }

  /**
   * Fetches live Open-Meteo telemetry for any station (including built-in ICAO nodes)
   * with 5-minute TTL caching and request deduplication.
   */
  static async hydrateStationLive(station: WeatherStation): Promise<boolean> {
    if (
      !station ||
      !Number.isFinite(station.lat) ||
      !Number.isFinite(station.lon) ||
      station.lat < -90 ||
      station.lat > 90 ||
      station.lon < -180 ||
      station.lon > 180
    ) {
      return false;
    }
    const lastFetched = this.liveHydratedAt[station.id] || 0;
    if (Date.now() - lastFetched < LIVE_CACHE_TTL_MS) {
      return false;
    }

    const existing = this.inflightHydrations.get(station.id);
    if (existing) return existing;

    const task = (async () => {
      try {
        const result = await UniversalGeocodingService.fetchLiveWeatherForLocation({
          id: station.id,
          name: station.city,
          fullName: station.name,
          country: station.country,
          featureType: 'city',
          featureLabel: 'Meteorological Station',
          icon: '📡',
          lat: station.lat,
          lon: station.lon,
          elevationM: station.elevationM,
          source: 'curated',
        });

        this.dynamicObservations[station.id] = {
          ...result.observation,
          stationId: station.id,
        };
        if (result.hourly?.length) {
          this.dynamicHourly[station.id] = result.hourly;
        }
        if (result.daily?.length) {
          this.dynamicDaily[station.id] = result.daily;
        }
        this.liveHydratedAt[station.id] = Date.now();
        return true;
      } catch {
        return false;
      } finally {
        this.inflightHydrations.delete(station.id);
      }
    })();

    this.inflightHydrations.set(station.id, task);
    return task;
  }

  static getStations(): WeatherStation[] {
    return [...this.dynamicStations, ...GLOBAL_STATIONS];
  }

  static getStationById(id: string): WeatherStation | undefined {
    const all = this.getStations();
    return all.find((s) => s.id.toLowerCase() === id.toLowerCase() || s.icao.toLowerCase() === id.toLowerCase());
  }

  static getCurrentObservation(stationId: string): CurrentObservation {
    return (
      this.dynamicObservations[stationId] ||
      CURRENT_OBSERVATIONS[stationId] ||
      CURRENT_OBSERVATIONS['HAAA']
    );
  }

  static getRadarFrames() {
    return MOCK_RADAR_FRAMES;
  }

  static getSounding(stationId: string) {
    const station = this.getStationById(stationId) || GLOBAL_STATIONS[0];
    const obs = this.getCurrentObservation(stationId);
    const baseTemp = obs.temperatureC;
    const baseDew = Math.min(baseTemp - 0.5, obs.dewPointC);
    const sfcWindKt = Math.max(4, Math.round(obs.windSpeedKmh * 0.539957));
    const sfcDir = obs.windDirectionDeg;

    // Station-specific synoptic regime modifiers (lapse steepness, mid-level dry slot, jet intensity)
    const regimeMap: Record<string, { lapseFactor: number; dryMidC: number; jetPeakKt: number; veerDeg: number }> = {
      HAAA: { lapseFactor: 1.06, dryMidC: 1.2, jetPeakKt: 74, veerDeg: 15 },
      HKJK: { lapseFactor: 1.11, dryMidC: 2.5, jetPeakKt: 62, veerDeg: 25 },
      KJFK: { lapseFactor: 0.94, dryMidC: 5.5, jetPeakKt: 108, veerDeg: 45 },
      EGLL: { lapseFactor: 0.88, dryMidC: 0.5, jetPeakKt: 92, veerDeg: 30 },
      RJTT: { lapseFactor: 1.02, dryMidC: 3.0, jetPeakKt: 118, veerDeg: 40 },
      EDDF: { lapseFactor: 0.91, dryMidC: 4.0, jetPeakKt: 86, veerDeg: 35 },
    };
    const regime = regimeMap[station.id] || {
      lapseFactor: 0.98 + (Math.abs(station.lat) < 25 ? 0.08 : -0.04),
      dryMidC: 2.0 + (obs.relativeHumidity < 60 ? 2.5 : 0.5),
      jetPeakKt: 70 + Math.round(Math.abs(station.lat) * 0.8),
      veerDeg: 25,
    };

    const adaptedLevels = MOCK_SOUNDING.levels.map((lvl, idx) => {
      const refDiff = lvl.tempC - MOCK_SOUNDING.levels[0].tempC;
      const tempC = Math.round((baseTemp + refDiff * regime.lapseFactor) * 10) / 10;

      const dewSpreadAtLevel = Math.max(1.5, lvl.tempC - lvl.dewPointC);
      const midDryBoost = idx >= 3 && idx <= 6 ? regime.dryMidC : 0;
      const sfcSpreadFactor = Math.max(0.55, (baseTemp - baseDew) / 8.6);
      const dewPointC =
        idx === 0
          ? Math.round(baseDew * 10) / 10
          : Math.round((tempC - dewSpreadAtLevel * sfcSpreadFactor - midDryBoost) * 10) / 10;

      // Realistic vertical wind profile veering/backing to upper-level jet
      const jetFraction = Math.exp(-Math.pow((lvl.pressureHpa - 225) / 160, 2));
      const windSpeedKt = Math.round(sfcWindKt + (regime.jetPeakKt - sfcWindKt) * jetFraction);
      const windDirectionDeg = Math.round((sfcDir + (idx / (MOCK_SOUNDING.levels.length - 1)) * regime.veerDeg) % 360);

      return {
        ...lvl,
        tempC,
        dewPointC,
        windSpeedKt,
        windDirectionDeg,
      };
    });

    const t850 = adaptedLevels[2]?.tempC ?? baseTemp - 8;
    const td850 = adaptedLevels[2]?.dewPointC ?? baseDew - 6;
    const t700 = adaptedLevels[3]?.tempC ?? baseTemp - 16;
    const td700 = adaptedLevels[3]?.dewPointC ?? baseDew - 12;
    const t500 = adaptedLevels[5]?.tempC ?? baseTemp - 35;

    const kIndexC = Math.round(((t850 - t500) + td850 - (t700 - td700)) * 10) / 10;
    const totalTotals = Math.round(((t850 - t500) + (td850 - t500)) * 10) / 10;

    return {
      ...MOCK_SOUNDING,
      stationId,
      kIndexC,
      totalTotals,
      levels: adaptedLevels,
      freezingLevelM: Math.max(400, Math.round(baseTemp * 178)),
    };
  }

  static getHourlyForecast(stationId?: string) {
    if (stationId && this.dynamicHourly[stationId]?.length) {
      return this.dynamicHourly[stationId];
    }
    return MOCK_HOURLY;
  }

  static getDailyForecast(stationId?: string) {
    if (stationId && this.dynamicDaily[stationId]?.length) {
      return this.dynamicDaily[stationId];
    }
    return MOCK_DAILY;
  }

  static getAlerts() {
    return this.alerts;
  }

  static dispatchEmergencyAlert(newAlert: EarlyWarningAlert) {
    const sanitizedAlert: EarlyWarningAlert = {
      ...newAlert,
      id: sanitizeTextInput(newAlert.id, 40) || `ALERT-${Date.now().toString().slice(-4)}`,
      sender: sanitizeTextInput(newAlert.sender, 120) || 'IMSS Command Center',
      headline: sanitizeTextInput(newAlert.headline, 240) || 'Meteorological Early Warning',
      areaDesc: sanitizeTextInput(newAlert.areaDesc, 200) || 'Active Station Corridor',
      instruction: sanitizeTextInput(newAlert.instruction, 600) || 'Follow official civil protection advisories.',
    };
    this.alerts = [sanitizedAlert, ...this.alerts];
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(this.alerts.slice(0, 50)));
      } catch {
        // ignore quota errors
      }
      void syncAlertsToOfflineCache(this.alerts);
    }
    return sanitizedAlert;
  }

  static getClimateTrends() {
    return MOCK_CLIMATE_TRENDS;
  }

  static getWmoReports() {
    return MOCK_WMO_REPORTS;
  }

  static getPostgresSchema() {
    return POSTGRES_DDL_SCHEMA;
  }

  static getPythonCode() {
    return PYTHON_INGEST_PIPELINE_CODE;
  }

  /**
   * Executes SQL against simulated PostgreSQL relational in-memory tables
   */
  static executeSql(query: string): SqlQueryResult {
    const startTime = performance.now();
    const cleanSql = sanitizeTextInput(query, 2000).replace(/;$/, '');
    const lowerSql = cleanSql.toLowerCase();

    // Route table queries
    let columns: string[] = [];
    let rows: Record<string, any>[] = [];

    if (lowerSql.includes('from stations')) {
      columns = ['station_id', 'icao_code', 'wmo_id', 'station_name', 'city', 'country', 'lat', 'lon', 'elevation_meters', 'radar_band', 'radar_model', 'is_active'];
      rows = GLOBAL_STATIONS.map(s => ({
        station_id: s.id,
        icao_code: s.icao,
        wmo_id: s.wmoId,
        station_name: s.name,
        city: s.city,
        country: s.country,
        lat: s.lat,
        lon: s.lon,
        elevation_meters: s.elevationM,
        radar_band: s.radarBand,
        radar_model: s.radarModel,
        is_active: true
      }));
    } else if (lowerSql.includes('from weather_observations')) {
      columns = ['observation_id', 'station_id', 'observed_at', 'temperature_c', 'feels_like_c', 'dew_point_c', 'relative_humidity_pct', 'pressure_hpa', 'wind_speed_kmh', 'wind_direction_deg', 'precipitation_rate_mm_h'];
      rows = Object.values(CURRENT_OBSERVATIONS).map((obs, idx) => ({
        observation_id: idx + 1001,
        station_id: obs.stationId,
        observed_at: obs.timestamp,
        temperature_c: obs.temperatureC,
        feels_like_c: obs.feelsLikeC,
        dew_point_c: obs.dewPointC,
        relative_humidity_pct: obs.relativeHumidity,
        pressure_hpa: obs.pressureHpa,
        wind_speed_kmh: obs.windSpeedKmh,
        wind_direction_deg: obs.windDirectionDeg,
        precipitation_rate_mm_h: obs.precipRateMmH
      }));
    } else if (lowerSql.includes('from storm_cell_tracks')) {
      columns = ['track_id', 'cell_code', 'heading_deg', 'speed_kmh', 'max_reflectivity_dbz', 'vil_kg_m2', 'echo_top_kft', 'hail_prob_pct', 'mesocyclone_grade', 'tvs_present'];
      const cells = MOCK_RADAR_FRAMES[0]?.stormCells || [];
      rows = cells.map((c, i) => ({
        track_id: i + 1,
        cell_code: c.id,
        heading_deg: c.headingDeg,
        speed_kmh: c.speedKmh,
        max_reflectivity_dbz: c.maxDbz,
        vil_kg_m2: c.vilKgM2,
        echo_top_kft: c.topsKft,
        hail_prob_pct: c.hailProbPercent,
        mesocyclone_grade: c.mesoStatus,
        tvs_present: c.mesoStatus.includes('TVS')
      }));
    } else if (lowerSql.includes('from atmospheric_soundings')) {
      columns = ['pressure_hpa', 'height_meters', 'temp_c', 'dew_point_c', 'wind_speed_kt', 'wind_direction_deg'];
      rows = MOCK_SOUNDING.levels.map(l => ({
        pressure_hpa: l.pressureHpa,
        height_meters: l.heightM,
        temp_c: l.tempC,
        dew_point_c: l.dewPointC,
        wind_speed_kt: l.windSpeedKt,
        wind_direction_deg: l.windDirectionDeg
      }));
    } else if (lowerSql.includes('from early_warning_bulletins')) {
      columns = ['bulletin_id', 'hazard_event', 'severity_level', 'urgency', 'headline', 'affected_population', 'effective_from', 'expires_at'];
      rows = this.alerts.map(a => ({
        bulletin_id: a.id,
        hazard_event: a.event,
        severity_level: a.severity,
        urgency: a.urgency,
        headline: a.headline,
        affected_population: a.affectedPopulation,
        effective_from: a.effective,
        expires_at: a.expires
      }));
    } else if (lowerSql.includes('from climate_trends')) {
      columns = ['year', 'month', 'mean_temp_c', 'baseline_temp_c', 'temp_anomaly_c', 'precip_mm', 'spi', 'drought_category'];
      rows = MOCK_CLIMATE_TRENDS.map(t => ({
        year: t.year,
        month: t.month,
        mean_temp_c: t.meanTempC,
        baseline_temp_c: t.baselineTempC,
        temp_anomaly_c: t.tempAnomalyC,
        precip_mm: t.precipMm,
        spi: t.spi,
        drought_category: t.droughtCategory
      }));
    } else {
      // Default to information_schema or query echo
      columns = ['table_name', 'table_type', 'engine', 'table_rows', 'description'];
      rows = [
        { table_name: 'stations', table_type: 'BASE TABLE', engine: 'PostgreSQL/PostGIS', table_rows: GLOBAL_STATIONS.length, description: 'WMO & ICAO Meteorological Station Registry' },
        { table_name: 'weather_observations', table_type: 'BASE TABLE', engine: 'PostgreSQL/Timescale', table_rows: 148520, description: 'High-frequency telemetry (temperature, wind, pressure, AQI)' },
        { table_name: 'radar_sweeps', table_type: 'BASE TABLE', engine: 'PostgreSQL/PostGIS Raster', table_rows: 2450, description: 'Doppler polarimetric Level-II volume sweeps' },
        { table_name: 'storm_cell_tracks', table_type: 'BASE TABLE', engine: 'PostgreSQL/PostGIS', table_rows: 320, description: 'Storm Cell Identification & Tracking (SCIT) vectors' },
        { table_name: 'atmospheric_soundings', table_type: 'BASE TABLE', engine: 'PostgreSQL/JSONB', table_rows: 730, description: 'Thermodynamic vertical sounding profiles & CAPE indices' },
        { table_name: 'early_warning_bulletins', table_type: 'BASE TABLE', engine: 'PostgreSQL/PostGIS', table_rows: this.alerts.length, description: 'Common Alerting Protocol (CAP) multi-hazard bulletins' },
        { table_name: 'climate_trends', table_type: 'BASE TABLE', engine: 'PostgreSQL', table_rows: MOCK_CLIMATE_TRENDS.length, description: 'ERA5 climate reanalysis anomalies and drought SPI records' }
      ];
    }

    // Basic LIMIT filter if specified
    const limitMatch = lowerSql.match(/limit\s+(\d+)/);
    if (limitMatch && limitMatch[1]) {
      const limit = parseInt(limitMatch[1], 10);
      rows = rows.slice(0, limit);
    }

    const duration = performance.now() - startTime;
    return {
      columns,
      rows,
      rowCount: rows.length,
      executionTimeMs: Math.round(duration * 100) / 100,
      sqlDialect: 'PostgreSQL 16 (Relational/PostGIS)'
    };
  }

  /**
   * Simulates Python MetPy & xarray telemetry ingest pipeline
   */
  static async simulatePythonPipeline(stationId: string): Promise<PythonExecutionLog[]> {
    const logs: PythonExecutionLog[] = [];
    const station = this.getStationById(stationId) || GLOBAL_STATIONS[0];
    const now = () => new Date().toISOString().substring(11, 19);

    logs.push({
      timestamp: now(),
      level: 'INFO',
      message: `[Python 3.11/MetPy] Initializing daemon worker for Station ${station.icao} (${station.city})...`
    });

    logs.push({
      timestamp: now(),
      level: 'INFO',
      message: `Connecting to PostgreSQL via psycopg2 pool host: [${station.radarBand}] ... Connected (SSL 256-bit).`
    });

    logs.push({
      timestamp: now(),
      level: 'INFO',
      message: `Fetching raw WMO GTS / ICAO AFTN bulletin: METAR ${station.icao} 041200Z...`
    });

    logs.push({
      timestamp: now(),
      level: 'INFO',
      message: `Executing MetPy thermodynamics: calculating DewPoint, RH, Specific Humidity, and Equivalent Potential Temperature (Theta-e)...`
    });

    logs.push({
      timestamp: now(),
      level: 'SUCCESS',
      message: `Calculated: Relative Humidity = 56.0%, CAPE = 2,180 J/kg, Lifted Index = -5.2°C, Precipitable Water = 38.2mm.`
    });

    logs.push({
      timestamp: now(),
      level: 'INFO',
      message: `Processing Level-II Polar Radar Sweep: Elevation 0.5°, PRF 1200 Hz, Range 250 km...`
    });

    logs.push({
      timestamp: now(),
      level: 'WARNING',
      message: `SCIT Radar Detection: Convective cell CELL-01 exhibits max reflectivity 64.2 dBZ with azimuthal shear. TVS flag raised!`
    });

    logs.push({
      timestamp: now(),
      level: 'SUCCESS',
      message: `Committed transaction to PostgreSQL table weather_observations & storm_cell_tracks. (0.018s latency). Pipeline healthy.`
    });

    return logs;
  }
}
