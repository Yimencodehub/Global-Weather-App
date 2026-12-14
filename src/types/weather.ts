export type ViewMode = 
  | 'overview'   // Weather Overview Hub (Solar, Wind Compass, Multi-Day AQI/Rain/UV)
  | 'ops'        // Weather Ops Desk (Triggers, Cases, 10-Min Map, Hourly Matrix)
  | 'meteo'      // METEO INTELLIGENCE (Dedicated Multi-Layer Command Workstation)
  | 'imss'       // EXHIBITION (Radar Workstation)
  | 'sounding'   // Dedicated Skew-T Log-P Thermodynamic Sounding Viewer (Severe Convection Analysis)
  | 'forecast'   // SCHEDULE (Forecast & Soundings)
  | 'analytics'  // Dedicated Climate Telemetry Analytics (Historical Temp Anomaly & Decadal Precip Trends)
  | 'alerts'     // ASSESSMENT (Multi-Hazard Warnings)
  | 'settings'   // PREFERENCES (Calibration & System)
  | 'maps'       // Geospatial Studio
  | 'reports'    // WMO SYNOP Reports Center
  | 'briefing'   // Print-Optimized Station Briefing Export
  | 'sql'        // PostgreSQL & Python Pipeline
  | 'ai'         // AI Meteorological Forecaster Console
  | 'warsaw'     // Warsaw Climate Analysis Dashboard
  | 'disaster'   // Pandita Global Disaster Monitoring Dashboard
  | 'home'       // Public Portal View
  | 'about';     // About System & Scientific Architecture

export type UnitSystem = 'metric' | 'imperial';

export interface WeatherStation {
  id: string;
  icao: string;
  wmoId: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  elevationM: number;
  radarBand: string;
  radarModel: string;
  status: 'ONLINE' | 'CALIBRATING' | 'DEGRADED';
}

export interface CurrentObservation {
  timestamp: string;
  stationId: string;
  temperatureC: number;
  feelsLikeC: number;
  dewPointC: number;
  relativeHumidity: number; // %
  pressureHpa: number;
  pressureTendency: 'rising' | 'steady' | 'falling';
  windSpeedKmh: number;
  windGustKmh: number;
  windDirectionDeg: number;
  windCardinal: string;
  visibilityKm: number;
  cloudCoverPercent: number;
  cloudBaseMeters: number;
  solarRadiationWm2: number;
  uvIndex: number;
  precipRateMmH: number;
  precipAccum24hMm: number;
  conditionText: string;
  conditionIcon: string;
  aqi: {
    index: number;
    category: 'Good' | 'Moderate' | 'Unhealthy for Sensitive' | 'Unhealthy' | 'Hazardous';
    pm25: number;
    pm10: number;
    o3: number;
    no2: number;
  };
}

export interface StormCell {
  id: string;
  lat: number;
  lon: number;
  xKm: number;
  yKm: number;
  headingDeg: number;
  speedKmh: number;
  maxDbz: number;
  vilKgM2: number;
  topsKft: number;
  hailProbPercent: number;
  severeHailProbPercent: number;
  mesoStatus: 'None' | 'Weak' | 'Moderate' | 'TVS Detected';
  trend: 'Intensifying' | 'Steady' | 'Weakening';
}

export interface RadarSweepFrame {
  id: string;
  timestamp: string;
  elevationDeg: number;
  prfHz: number;
  maxRangeKm: number;
  noiseFloorDbz: number;
  stormCells: StormCell[];
  points: RadarEchoPoint[];
}

export interface RadarEchoPoint {
  azimuthDeg: number;
  rangeKm: number;
  dbz: number;
  velocityMs: number;
}

export interface SoundingLevel {
  pressureHpa: number;
  heightM: number;
  tempC: number;
  dewPointC: number;
  windSpeedKt: number;
  windDirectionDeg: number;
}

export interface AtmosphericSounding {
  stationId: string;
  timestamp: string;
  capeJkg: number;
  cinJkg: number;
  liftedIndexC: number;
  kIndexC: number;
  totalTotals: number;
  precipitableWaterMm: number;
  lclM: number;
  lfcM: number;
  freezingLevelM: number;
  levels: SoundingLevel[];
}

export interface HourlyForecast {
  time: string;
  tempC: number;
  popPercent: number;
  precipMm: number;
  condition: string;
  windSpeedKmh: number;
  windDirection: string;
  humidity: number;
  pressureHpa: number;
}

export interface DailyForecast {
  date: string;
  dayName: string;
  tempMaxC: number;
  tempMinC: number;
  condition: string;
  icon: string;
  popPercent: number;
  precipMm: number;
  windMaxKmh: number;
  uvIndex: number;
  hazardRisk: 'Low' | 'Moderate' | 'High' | 'Severe';
}

export interface EarlyWarningAlert {
  id: string;
  sender: string;
  headline: string;
  event: 'Severe Thunderstorm' | 'Tropical Cyclone' | 'Flash Flood' | 'Extreme Heat' | 'Aviation Wind Shear' | 'Tsunami Watch';
  severity: 'Emergency' | 'Warning' | 'Watch' | 'Advisory';
  urgency: 'Immediate' | 'Expected' | 'Future';
  certainty: 'Observed' | 'Likely' | 'Possible';
  areaDesc: string;
  polygon: [number, number][];
  effective: string;
  expires: string;
  instruction: string;
  affectedPopulation: number;
  dispatchedChannels: string[];
}

export interface ClimateTrendRecord {
  year: number;
  month: number;
  meanTempC: number;
  baselineTempC: number;
  tempAnomalyC: number;
  precipMm: number;
  baselinePrecipMm: number;
  precipAnomalyMm: number;
  spi: number; // Standardized Precipitation Index (-3 to +3)
  droughtCategory: 'Extreme Drought' | 'Severe Drought' | 'Moderate Drought' | 'Near Normal' | 'Moderately Wet' | 'Very Wet';
}

export interface WmoReport {
  id: string;
  stationId: string;
  stationName: string;
  timestamp: string;
  synopRaw: string;
  metarRaw: string;
  tafRaw: string;
  decoded: {
    wind: string;
    visibility: string;
    weather: string;
    clouds: string;
    tempDew: string;
    altimeter: string;
    trend: string;
  };
}
