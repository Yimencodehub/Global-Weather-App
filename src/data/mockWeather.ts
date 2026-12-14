import { 
  WeatherStation, 
  CurrentObservation, 
  RadarSweepFrame, 
  AtmosphericSounding, 
  HourlyForecast, 
  DailyForecast, 
  EarlyWarningAlert, 
  ClimateTrendRecord, 
  WmoReport 
} from '../types/weather';

export const GLOBAL_STATIONS: WeatherStation[] = [
  {
    id: 'HAAA',
    icao: 'HAAA',
    wmoId: '63450',
    name: 'Entoto Observatory & Bole Airport',
    city: 'Addis Ababa',
    country: 'Ethiopia',
    lat: 9.03,
    lon: 38.74,
    elevationM: 2355,
    radarBand: 'C-Band (5.6 GHz)',
    radarModel: 'EEC Defender DWSR-8501C Dual-Pol',
    status: 'ONLINE',
  },
  {
    id: 'KJFK',
    icao: 'KJFK',
    wmoId: '74486',
    name: 'John F. Kennedy Intl Airport',
    city: 'New York',
    country: 'United States',
    lat: 40.64,
    lon: -73.78,
    elevationM: 4,
    radarBand: 'S-Band (2.8 GHz)',
    radarModel: 'WSR-88D NEXRAD (KOKX)',
    status: 'ONLINE',
  },
  {
    id: 'EGLL',
    icao: 'EGLL',
    wmoId: '03772',
    name: 'Heathrow Synoptic Station',
    city: 'London',
    country: 'United Kingdom',
    lat: 51.47,
    lon: -0.45,
    elevationM: 25,
    radarBand: 'C-Band (5.6 GHz)',
    radarModel: 'Met Office Chenies Radar',
    status: 'ONLINE',
  },
  {
    id: 'RJTT',
    icao: 'RJTT',
    wmoId: '47671',
    name: 'Tokyo Haneda International',
    city: 'Tokyo',
    country: 'Japan',
    lat: 35.55,
    lon: 139.78,
    elevationM: 6,
    radarBand: 'X-Band (9.4 GHz)',
    radarModel: 'JMA MP-PAWR Phased Array',
    status: 'ONLINE',
  },
  {
    id: 'HKJK',
    icao: 'HKJK',
    wmoId: '63740',
    name: 'Jomo Kenyatta International',
    city: 'Nairobi',
    country: 'Kenya',
    lat: -1.32,
    lon: 36.92,
    elevationM: 1624,
    radarBand: 'C-Band (5.6 GHz)',
    radarModel: 'KMD Ngong Hills Radar',
    status: 'ONLINE',
  },
  {
    id: 'EDDF',
    icao: 'EDDF',
    wmoId: '10637',
    name: 'Frankfurt Rhein-Main',
    city: 'Frankfurt',
    country: 'Germany',
    lat: 50.03,
    lon: 8.57,
    elevationM: 111,
    radarBand: 'C-Band (5.6 GHz)',
    radarModel: 'DWD Offenbach Polarimetric',
    status: 'ONLINE',
  },
];

export const CURRENT_OBSERVATIONS: Record<string, CurrentObservation> = {
  HAAA: {
    timestamp: '2026-12-04T20:00:00Z',
    stationId: 'HAAA',
    temperatureC: 22.4,
    feelsLikeC: 21.8,
    dewPointC: 13.2,
    relativeHumidity: 56,
    pressureHpa: 1022.4,
    pressureTendency: 'falling',
    windSpeedKmh: 16.5,
    windGustKmh: 28.0,
    windDirectionDeg: 78,
    windCardinal: 'ENE',
    visibilityKm: 10.0,
    cloudCoverPercent: 45,
    cloudBaseMeters: 750,
    solarRadiationWm2: 640,
    uvIndex: 6,
    precipRateMmH: 2.4,
    precipAccum24hMm: 14.8,
    conditionText: 'Scattered Cumulonimbus / Thunderstorm Inbound',
    conditionIcon: 'cloud-lightning',
    aqi: {
      index: 38,
      category: 'Good',
      pm25: 8.4,
      pm10: 19.2,
      o3: 42.1,
      no2: 12.0,
    },
  },
  KJFK: {
    timestamp: '2026-12-04T20:00:00Z',
    stationId: 'KJFK',
    temperatureC: 8.5,
    feelsLikeC: 5.2,
    dewPointC: 2.1,
    relativeHumidity: 64,
    pressureHpa: 1014.2,
    pressureTendency: 'steady',
    windSpeedKmh: 24.0,
    windGustKmh: 39.0,
    windDirectionDeg: 310,
    windCardinal: 'NW',
    visibilityKm: 16.0,
    cloudCoverPercent: 20,
    cloudBaseMeters: 1400,
    solarRadiationWm2: 210,
    uvIndex: 2,
    precipRateMmH: 0.0,
    precipAccum24hMm: 0.0,
    conditionText: 'Clear / Gusty NW Flow',
    conditionIcon: 'wind',
    aqi: {
      index: 42,
      category: 'Good',
      pm25: 10.1,
      pm10: 22.4,
      o3: 38.5,
      no2: 21.3,
    },
  },
  EGLL: {
    timestamp: '2026-12-04T20:00:00Z',
    stationId: 'EGLL',
    temperatureC: 11.2,
    feelsLikeC: 10.5,
    dewPointC: 9.0,
    relativeHumidity: 86,
    pressureHpa: 1008.7,
    pressureTendency: 'rising',
    windSpeedKmh: 18.2,
    windGustKmh: 31.0,
    windDirectionDeg: 240,
    windCardinal: 'WSW',
    visibilityKm: 8.0,
    cloudCoverPercent: 90,
    cloudBaseMeters: 450,
    solarRadiationWm2: 95,
    uvIndex: 1,
    precipRateMmH: 0.8,
    precipAccum24hMm: 6.2,
    conditionText: 'Intermittent Light Drizzle / Stratus Deck',
    conditionIcon: 'cloud-drizzle',
    aqi: {
      index: 29,
      category: 'Good',
      pm25: 6.2,
      pm10: 14.0,
      o3: 28.4,
      no2: 18.7,
    },
  },
  RJTT: {
    timestamp: '2026-12-04T20:00:00Z',
    stationId: 'RJTT',
    temperatureC: 14.8,
    feelsLikeC: 14.0,
    dewPointC: 7.2,
    relativeHumidity: 60,
    pressureHpa: 1018.5,
    pressureTendency: 'steady',
    windSpeedKmh: 12.0,
    windGustKmh: 20.0,
    windDirectionDeg: 160,
    windCardinal: 'SSE',
    visibilityKm: 12.0,
    cloudCoverPercent: 30,
    cloudBaseMeters: 1200,
    solarRadiationWm2: 520,
    uvIndex: 4,
    precipRateMmH: 0.0,
    precipAccum24hMm: 0.0,
    conditionText: 'Few Clouds / Mild Coastal Breeze',
    conditionIcon: 'sun',
    aqi: {
      index: 34,
      category: 'Good',
      pm25: 7.8,
      pm10: 17.5,
      o3: 36.2,
      no2: 15.4,
    },
  },
  HKJK: {
    timestamp: '2026-12-04T20:00:00Z',
    stationId: 'HKJK',
    temperatureC: 25.6,
    feelsLikeC: 25.9,
    dewPointC: 16.4,
    relativeHumidity: 57,
    pressureHpa: 1016.2,
    pressureTendency: 'falling',
    windSpeedKmh: 19.5,
    windGustKmh: 34.0,
    windDirectionDeg: 105,
    windCardinal: 'ESE',
    visibilityKm: 11.0,
    cloudCoverPercent: 55,
    cloudBaseMeters: 920,
    solarRadiationWm2: 710,
    uvIndex: 8,
    precipRateMmH: 1.2,
    precipAccum24hMm: 9.4,
    conditionText: 'Convective Towering Cu / Rift Convergence',
    conditionIcon: 'cloud-sun',
    aqi: {
      index: 41,
      category: 'Good',
      pm25: 9.8,
      pm10: 21.6,
      o3: 44.5,
      no2: 14.2,
    },
  },
  EDDF: {
    timestamp: '2026-12-04T20:00:00Z',
    stationId: 'EDDF',
    temperatureC: 6.4,
    feelsLikeC: 3.1,
    dewPointC: 2.2,
    relativeHumidity: 74,
    pressureHpa: 1019.8,
    pressureTendency: 'rising',
    windSpeedKmh: 21.0,
    windGustKmh: 36.0,
    windDirectionDeg: 265,
    windCardinal: 'W',
    visibilityKm: 9.5,
    cloudCoverPercent: 78,
    cloudBaseMeters: 620,
    solarRadiationWm2: 120,
    uvIndex: 1,
    precipRateMmH: 0.2,
    precipAccum24hMm: 3.1,
    conditionText: 'Cool Maritime Post-Frontal Stratus',
    conditionIcon: 'cloud',
    aqi: {
      index: 31,
      category: 'Good',
      pm25: 7.1,
      pm10: 15.8,
      o3: 32.0,
      no2: 19.5,
    },
  },
};

// Generate realistic polar radar echo points for Doppler visualization
export function generateRadarFrames(): RadarSweepFrame[] {
  const frames: RadarSweepFrame[] = [];
  const baseTimestamp = Date.now();

  for (let f = 0; f < 8; f++) {
    const timeOffset = (7 - f) * 6 * 60 * 1000; // 6-minute intervals
    const frameDate = new Date(baseTimestamp - timeOffset);
    const timeStr = frameDate.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });

    // Cell A moves ENE at 35 km/h
    const cellAx = 45 + f * 5.2;
    const cellAy = -30 + f * 3.8;
    // Cell B moves NE at 42 km/h
    const cellBx = -60 + f * 6.0;
    const cellBy = 25 + f * 4.5;
    // Cell C trailing boundary
    const cellCx = 10 + f * 2.1;
    const cellCy = 80 - f * 2.0;

    const points: { azimuthDeg: number; rangeKm: number; dbz: number; velocityMs: number }[] = [];

    // Synthesize radar sweep returns
    for (let az = 0; az < 360; az += 2) {
      const rad = (az * Math.PI) / 180;
      for (let r = 15; r < 240; r += 6) {
        const px = r * Math.sin(rad);
        const py = r * Math.cos(rad);

        // Distance to cell A
        const distA = Math.hypot(px - cellAx, py - cellAy);
        const distB = Math.hypot(px - cellBx, py - cellBy);
        const distC = Math.hypot(px - cellCx, py - cellCy);

        let dbz = 0;
        let vel = Math.sin(rad + 0.8) * 12; // ambient wind flow

        if (distA < 28) {
          const intensity = (1 - distA / 28);
          dbz = Math.max(dbz, 25 + intensity * 42); // Up to 67 dBZ hail core
          vel += (px - cellAx) * 0.8; // cyclonic shear
        }
        if (distB < 34) {
          const intensity = (1 - distB / 34);
          dbz = Math.max(dbz, 20 + intensity * 38);
          vel += (py - cellBy) * 0.7;
        }
        if (distC < 22) {
          const intensity = (1 - distC / 22);
          dbz = Math.max(dbz, 15 + intensity * 30);
        }

        // Add light stratiform precipitation background
        if (dbz === 0 && Math.sin(px * 0.04 + py * 0.05 + f) > 0.6) {
          dbz = 12 + Math.random() * 10;
        }

        if (dbz > 8) {
          points.push({
            azimuthDeg: az,
            rangeKm: r,
            dbz: Math.round(dbz),
            velocityMs: Math.round(vel * 10) / 10,
          });
        }
      }
    }

    frames.push({
      id: `FRAME-${f + 1}`,
      timestamp: timeStr,
      elevationDeg: 0.5,
      prfHz: 1200,
      maxRangeKm: 250,
      noiseFloorDbz: -12.5,
      stormCells: [
        {
          id: 'CELL-01',
          lat: 9.24 + f * 0.03,
          lon: 39.12 + f * 0.04,
          xKm: cellAx,
          yKm: cellAy,
          headingDeg: 68,
          speedKmh: 38,
          maxDbz: 64 + (f % 3),
          vilKgM2: 54.2,
          topsKft: 48,
          hailProbPercent: 95,
          severeHailProbPercent: 75,
          mesoStatus: f > 3 ? 'TVS Detected' : 'Moderate',
          trend: 'Intensifying',
        },
        {
          id: 'CELL-02',
          lat: 9.38 + f * 0.04,
          lon: 38.31 + f * 0.03,
          xKm: cellBx,
          yKm: cellBy,
          headingDeg: 52,
          speedKmh: 42,
          maxDbz: 56,
          vilKgM2: 38.5,
          topsKft: 41,
          hailProbPercent: 65,
          severeHailProbPercent: 20,
          mesoStatus: 'Weak',
          trend: 'Steady',
        },
      ],
      points,
    });
  }

  return frames;
}

export const MOCK_RADAR_FRAMES = generateRadarFrames();

export const MOCK_SOUNDING: AtmosphericSounding = {
  stationId: 'HAAA',
  timestamp: '2026-12-04 12:00 UTC',
  capeJkg: 2180,
  cinJkg: -28,
  liftedIndexC: -5.2,
  kIndexC: 36.4,
  totalTotals: 53.8,
  precipitableWaterMm: 38.2,
  lclM: 820,
  lfcM: 1450,
  freezingLevelM: 4250,
  levels: [
    { pressureHpa: 1000, heightM: 110, tempC: 24.2, dewPointC: 15.6, windSpeedKt: 8, windDirectionDeg: 80 },
    { pressureHpa: 925, heightM: 780, tempC: 19.8, dewPointC: 13.8, windSpeedKt: 12, windDirectionDeg: 75 },
    { pressureHpa: 850, heightM: 1520, tempC: 16.4, dewPointC: 11.2, windSpeedKt: 16, windDirectionDeg: 70 },
    { pressureHpa: 700, heightM: 3150, tempC: 8.2, dewPointC: 3.4, windSpeedKt: 22, windDirectionDeg: 65 },
    { pressureHpa: 600, heightM: 4380, tempC: -1.0, dewPointC: -7.2, windSpeedKt: 26, windDirectionDeg: 60 },
    { pressureHpa: 500, heightM: 5820, tempC: -11.5, dewPointC: -18.4, windSpeedKt: 32, windDirectionDeg: 55 },
    { pressureHpa: 400, heightM: 7480, tempC: -23.0, dewPointC: -32.0, windSpeedKt: 44, windDirectionDeg: 60 },
    { pressureHpa: 300, heightM: 9520, tempC: -38.2, dewPointC: -47.0, windSpeedKt: 58, windDirectionDeg: 75 },
    { pressureHpa: 250, heightM: 10750, tempC: -47.4, dewPointC: -56.0, windSpeedKt: 68, windDirectionDeg: 85 },
    { pressureHpa: 200, heightM: 12240, tempC: -58.0, dewPointC: -68.0, windSpeedKt: 74, windDirectionDeg: 90 },
    { pressureHpa: 150, heightM: 14100, tempC: -68.5, dewPointC: -78.0, windSpeedKt: 52, windDirectionDeg: 95 },
    { pressureHpa: 100, heightM: 16550, tempC: -74.2, dewPointC: -85.0, windSpeedKt: 38, windDirectionDeg: 100 },
  ],
};

export const MOCK_HOURLY: HourlyForecast[] = [
  { time: '12:00', tempC: 22.4, popPercent: 15, precipMm: 0.0, condition: 'Partly Cloudy', windSpeedKmh: 14, windDirection: 'ENE', humidity: 54, pressureHpa: 1022 },
  { time: '13:00', tempC: 23.8, popPercent: 25, precipMm: 0.1, condition: 'Towering Cumulus', windSpeedKmh: 16, windDirection: 'ENE', humidity: 52, pressureHpa: 1021 },
  { time: '14:00', tempC: 24.5, popPercent: 45, precipMm: 0.8, condition: 'Isolated Storms', windSpeedKmh: 19, windDirection: 'E', humidity: 56, pressureHpa: 1020 },
  { time: '15:00', tempC: 22.0, popPercent: 85, precipMm: 4.8, condition: 'Heavy Thunderstorm', windSpeedKmh: 28, windDirection: 'NE', humidity: 76, pressureHpa: 1018 },
  { time: '16:00', tempC: 19.8, popPercent: 90, precipMm: 8.2, condition: 'Severe Rain & Hail', windSpeedKmh: 35, windDirection: 'NE', humidity: 84, pressureHpa: 1017 },
  { time: '17:00', tempC: 18.2, popPercent: 70, precipMm: 3.5, condition: 'Rain Showers', windSpeedKmh: 24, windDirection: 'ENE', humidity: 88, pressureHpa: 1018 },
  { time: '18:00', tempC: 17.5, popPercent: 40, precipMm: 1.2, condition: 'Light Rain', windSpeedKmh: 18, windDirection: 'E', humidity: 85, pressureHpa: 1019 },
  { time: '19:00', tempC: 16.8, popPercent: 20, precipMm: 0.2, condition: 'Overcast', windSpeedKmh: 15, windDirection: 'ESE', humidity: 82, pressureHpa: 1021 },
  { time: '20:00', tempC: 16.0, popPercent: 10, precipMm: 0.0, condition: 'Clearing', windSpeedKmh: 12, windDirection: 'ESE', humidity: 80, pressureHpa: 1022 },
  { time: '21:00', tempC: 15.2, popPercent: 5, precipMm: 0.0, condition: 'Fair Skies', windSpeedKmh: 11, windDirection: 'SE', humidity: 82, pressureHpa: 1023 },
  { time: '22:00', tempC: 14.6, popPercent: 5, precipMm: 0.0, condition: 'Clear', windSpeedKmh: 10, windDirection: 'SE', humidity: 84, pressureHpa: 1023 },
  { time: '23:00', tempC: 13.9, popPercent: 0, precipMm: 0.0, condition: 'Clear', windSpeedKmh: 9, windDirection: 'SE', humidity: 86, pressureHpa: 1024 },
];

export const MOCK_DAILY: DailyForecast[] = [
  { date: '2026-12-04', dayName: 'Today', tempMaxC: 24.5, tempMinC: 13.5, condition: 'Thunderstorm / Hail', icon: 'cloud-lightning', popPercent: 90, precipMm: 18.5, windMaxKmh: 42, uvIndex: 6, hazardRisk: 'Severe' },
  { date: '2026-12-05', dayName: 'Tomorrow', tempMaxC: 23.0, tempMinC: 12.8, condition: 'Afternoon Showers', icon: 'cloud-rain', popPercent: 65, precipMm: 8.2, windMaxKmh: 28, uvIndex: 7, hazardRisk: 'Moderate' },
  { date: '2026-12-06', dayName: 'Saturday', tempMaxC: 25.2, tempMinC: 13.0, condition: 'Partly Cloudy', icon: 'cloud-sun', popPercent: 25, precipMm: 0.5, windMaxKmh: 20, uvIndex: 8, hazardRisk: 'Low' },
  { date: '2026-12-07', dayName: 'Sunday', tempMaxC: 26.0, tempMinC: 14.2, condition: 'Sunny & Warm', icon: 'sun', popPercent: 10, precipMm: 0.0, windMaxKmh: 18, uvIndex: 9, hazardRisk: 'Low' },
  { date: '2026-12-08', dayName: 'Monday', tempMaxC: 25.4, tempMinC: 13.8, condition: 'Scattered Clouds', icon: 'cloud', popPercent: 20, precipMm: 0.0, windMaxKmh: 22, uvIndex: 8, hazardRisk: 'Low' },
  { date: '2026-12-09', dayName: 'Tuesday', tempMaxC: 23.8, tempMinC: 13.0, condition: 'Late Storms', icon: 'cloud-lightning', popPercent: 75, precipMm: 14.0, windMaxKmh: 36, uvIndex: 7, hazardRisk: 'High' },
  { date: '2026-12-10', dayName: 'Wednesday', tempMaxC: 22.6, tempMinC: 12.4, condition: 'Rain & Wind', icon: 'cloud-rain', popPercent: 80, precipMm: 12.4, windMaxKmh: 38, uvIndex: 6, hazardRisk: 'Moderate' },
  { date: '2026-12-11', dayName: 'Thursday', tempMaxC: 24.0, tempMinC: 13.1, condition: 'Clearing Skies', icon: 'cloud-sun', popPercent: 30, precipMm: 1.0, windMaxKmh: 24, uvIndex: 8, hazardRisk: 'Low' },
  { date: '2026-12-12', dayName: 'Friday', tempMaxC: 25.8, tempMinC: 14.0, condition: 'Clear', icon: 'sun', popPercent: 10, precipMm: 0.0, windMaxKmh: 19, uvIndex: 9, hazardRisk: 'Low' },
  { date: '2026-12-13', dayName: 'Saturday', tempMaxC: 26.5, tempMinC: 14.5, condition: 'Hot & Dry', icon: 'sun', popPercent: 5, precipMm: 0.0, windMaxKmh: 21, uvIndex: 10, hazardRisk: 'Low' },
  { date: '2026-12-14', dayName: 'Sunday', tempMaxC: 25.0, tempMinC: 14.0, condition: 'Cloudy Intervals', icon: 'cloud', popPercent: 20, precipMm: 0.0, windMaxKmh: 25, uvIndex: 8, hazardRisk: 'Low' },
  { date: '2026-12-15', dayName: 'Monday', tempMaxC: 23.2, tempMinC: 12.9, condition: 'Scattered Showers', icon: 'cloud-rain', popPercent: 55, precipMm: 6.0, windMaxKmh: 30, uvIndex: 7, hazardRisk: 'Moderate' },
  { date: '2026-12-16', dayName: 'Tuesday', tempMaxC: 22.8, tempMinC: 12.5, condition: 'Thunderstorm Risk', icon: 'cloud-lightning', popPercent: 70, precipMm: 10.5, windMaxKmh: 34, uvIndex: 6, hazardRisk: 'High' },
  { date: '2026-12-17', dayName: 'Wednesday', tempMaxC: 24.2, tempMinC: 13.0, condition: 'Partly Cloudy', icon: 'cloud-sun', popPercent: 25, precipMm: 0.5, windMaxKmh: 22, uvIndex: 8, hazardRisk: 'Low' },
];

export const MOCK_ALERTS: EarlyWarningAlert[] = [
  {
    id: 'ALERT-2026-001',
    sender: 'National Meteorological Institute Early Warning Division',
    headline: 'EMERGENCY: Cat-5 Supercyclone Approaching Coastal Corridor with 260 km/h Sustained Winds',
    event: 'Tropical Cyclone',
    severity: 'Emergency',
    urgency: 'Immediate',
    certainty: 'Observed',
    areaDesc: 'Eastern Seaboard & Coastal Lowlands (Corridor Alpha-7)',
    polygon: [
      [9.4, 38.8],
      [9.5, 39.2],
      [9.1, 39.3],
      [8.9, 38.9],
      [9.4, 38.8],
    ],
    effective: '2026-12-04T18:00:00Z',
    expires: '2026-12-05T06:00:00Z',
    instruction: 'Evacuate low-lying river basins and non-reinforced structures. Extreme storm surge up to 5.5m expected. Secure heavy machinery and seek reinforced storm shelters immediately.',
    affectedPopulation: 1450000,
    dispatchedChannels: ['CAP-XML', 'Acoustic Siren Grid', 'Cell Broadcast SMS', 'WMO GTS Feed'],
  },
  {
    id: 'ALERT-2026-002',
    sender: 'Aviation Weather Center Radar Division',
    headline: 'WARNING: Severe Polarimetric Microburst & Hail Core (64+ dBZ) on Terminal Approach Runway 07R/25L',
    event: 'Aviation Wind Shear',
    severity: 'Warning',
    urgency: 'Immediate',
    certainty: 'Observed',
    areaDesc: 'Terminal Manoeuvring Area (TMA) 15-NM Radius',
    polygon: [
      [9.1, 38.7],
      [9.2, 38.8],
      [9.0, 38.85],
      [8.95, 38.75],
      [9.1, 38.7],
    ],
    effective: '2026-12-04T19:30:00Z',
    expires: '2026-12-04T22:00:00Z',
    instruction: 'Terminal holding procedures active. Wind shear exceeding 45 knots below 2,000 ft AGL detected by Doppler radar radial velocity shear processor. Divert inbound heavy traffic.',
    affectedPopulation: 85000,
    dispatchedChannels: ['ATIS Broadcast', 'AFTN Telemetry', 'ICAO NOTAM', 'Tower Direct Relay'],
  },
  {
    id: 'ALERT-2026-003',
    sender: 'Hydrometeorological Flood Prediction Unit',
    headline: 'WATCH: Flash Flood & Riverine Inundation Warning for Akaki & Kebena Catchments',
    event: 'Flash Flood',
    severity: 'Watch',
    urgency: 'Expected',
    certainty: 'Likely',
    areaDesc: 'Upper Riparian Watershed & Urban Drain Networks',
    polygon: [
      [9.05, 38.7],
      [9.15, 38.75],
      [8.98, 38.82],
      [8.92, 38.72],
      [9.05, 38.7],
    ],
    effective: '2026-12-04T20:00:00Z',
    expires: '2026-12-05T12:00:00Z',
    instruction: 'Rapid runoff expected from 45mm rainfall in 90 minutes. Stay clear of riverbanks, culverts, and underpasses. Relocate livestock and high-value mobile assets to elevated ground.',
    affectedPopulation: 620000,
    dispatchedChannels: ['Disaster Risk Authority', 'Emergency Civil Defense SMS', 'CAP Feed'],
  },
];

export const MOCK_CLIMATE_TRENDS: ClimateTrendRecord[] = [
  { year: 2018, month: 6, meanTempC: 17.2, baselineTempC: 16.5, tempAnomalyC: 0.7, precipMm: 142, baselinePrecipMm: 135, precipAnomalyMm: 7, spi: 0.35, droughtCategory: 'Near Normal' },
  { year: 2019, month: 6, meanTempC: 17.8, baselineTempC: 16.5, tempAnomalyC: 1.3, precipMm: 110, baselinePrecipMm: 135, precipAnomalyMm: -25, spi: -0.85, droughtCategory: 'Moderate Drought' },
  { year: 2020, month: 6, meanTempC: 17.5, baselineTempC: 16.5, tempAnomalyC: 1.0, precipMm: 168, baselinePrecipMm: 135, precipAnomalyMm: 33, spi: 1.15, droughtCategory: 'Moderately Wet' },
  { year: 2021, month: 6, meanTempC: 18.1, baselineTempC: 16.5, tempAnomalyC: 1.6, precipMm: 98, baselinePrecipMm: 135, precipAnomalyMm: -37, spi: -1.35, droughtCategory: 'Severe Drought' },
  { year: 2022, month: 6, meanTempC: 18.4, baselineTempC: 16.5, tempAnomalyC: 1.9, precipMm: 85, baselinePrecipMm: 135, precipAnomalyMm: -50, spi: -1.82, droughtCategory: 'Extreme Drought' },
  { year: 2023, month: 6, meanTempC: 18.6, baselineTempC: 16.5, tempAnomalyC: 2.1, precipMm: 155, baselinePrecipMm: 135, precipAnomalyMm: 20, spi: 0.72, droughtCategory: 'Near Normal' },
  { year: 2024, month: 6, meanTempC: 18.9, baselineTempC: 16.5, tempAnomalyC: 2.4, precipMm: 172, baselinePrecipMm: 135, precipAnomalyMm: 37, spi: 1.28, droughtCategory: 'Moderately Wet' },
  { year: 2025, month: 6, meanTempC: 19.1, baselineTempC: 16.5, tempAnomalyC: 2.6, precipMm: 180, baselinePrecipMm: 135, precipAnomalyMm: 45, spi: 1.55, droughtCategory: 'Very Wet' },
  { year: 2026, month: 6, meanTempC: 19.4, baselineTempC: 16.5, tempAnomalyC: 2.9, precipMm: 195, baselinePrecipMm: 135, precipAnomalyMm: 60, spi: 1.88, droughtCategory: 'Very Wet' },
];

export const MOCK_WMO_REPORTS: WmoReport[] = [
  {
    id: 'WMO-HAAA-0412',
    stationId: 'HAAA',
    stationName: 'Addis Ababa Bole / Entoto',
    timestamp: '2026-12-04 12:00 UTC',
    synopRaw: 'AAXX 04124 63450 11582 80812 10224 20132 30224 40228 52012 60142 70282 81362 333 555 10224=',
    metarRaw: 'METAR HAAA 041200Z 08012KT 050V110 9999 FEW025CB SCT080 22/13 Q1022 NOSIG=',
    tafRaw: 'TAF HAAA 041100Z 0412/0518 07010KT 9999 SCT030 TEMPO 0414/0418 08020G35KT 3000 TSRA FEW025CB BKN070 BECMG 0419/0421 06008KT 9999 NSW=',
    decoded: {
      wind: '080 degrees at 12 knots, variable between 050 and 110 degrees',
      visibility: '10 kilometers or more (9999)',
      weather: 'Thunderstorm with precipitation in vicinity; Cumulonimbus observed',
      clouds: 'Few Cumulonimbus at 2,500 ft (750m), Scattered at 8,000 ft (2,400m)',
      tempDew: 'Air Temperature: 22.4°C, Dew Point: 13.2°C (Relative Humidity 56%)',
      altimeter: 'QNH 1022.4 hPa (30.19 inHg)',
      trend: 'NOSIG (No significant change expected within the next 2 hours)',
    },
  },
  {
    id: 'WMO-KJFK-0412',
    stationId: 'KJFK',
    stationName: 'New York JFK Airport',
    timestamp: '2026-12-04 12:00 UTC',
    synopRaw: 'AAXX 04124 74486 11692 83115 10085 20021 30142 40148 57008 60001 70000 82060 333 555 10085=',
    metarRaw: 'METAR KJFK 041200Z 31015G24KT 10SM FEW045 08/02 A2995 RMK AO2 SLP142 T00850021=',
    tafRaw: 'TAF KJFK 041130Z 0412/0518 31018G28KT P6SM SKC FM042200 32012KT P6SM FEW250=',
    decoded: {
      wind: '310 degrees at 15 knots gusting to 24 knots',
      visibility: '10 statute miles (16+ km)',
      weather: 'Nil significant weather',
      clouds: 'Few clouds at 4,500 ft (1,370m)',
      tempDew: 'Air Temperature: 8.5°C, Dew Point: 2.1°C',
      altimeter: 'A29.95 inHg (1014.2 hPa)',
      trend: 'Automated station type 2; Sea level pressure 1014.2 hPa',
    },
  },
];

export const POSTGRES_DDL_SCHEMA = `-- ====================================================================
-- PostgreSQL Relational Database Schema for IMSS WeatherNow Enterprise
-- Dialect: PostgreSQL 16+ / PostGIS Geospatial Extension
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- 1. Stations Table
CREATE TABLE stations (
    station_id VARCHAR(10) PRIMARY KEY,
    icao_code VARCHAR(4) NOT NULL UNIQUE,
    wmo_id VARCHAR(10) NOT NULL UNIQUE,
    station_name VARCHAR(128) NOT NULL,
    city VARCHAR(64) NOT NULL,
    country VARCHAR(64) NOT NULL,
    geom GEOMETRY(Point, 4326) NOT NULL,
    elevation_meters NUMERIC(7, 2) NOT NULL,
    radar_band VARCHAR(32) NOT NULL,
    radar_model VARCHAR(64) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 2. High-Frequency Weather Observations
CREATE TABLE weather_observations (
    observation_id BIGSERIAL PRIMARY KEY,
    station_id VARCHAR(10) REFERENCES stations(station_id) ON DELETE CASCADE,
    observed_at TIMESTAMPTZ NOT NULL,
    temperature_c NUMERIC(4, 1) NOT NULL,
    feels_like_c NUMERIC(4, 1) NOT NULL,
    dew_point_c NUMERIC(4, 1) NOT NULL,
    relative_humidity_pct NUMERIC(4, 1) NOT NULL CHECK (relative_humidity_pct BETWEEN 0 AND 100),
    pressure_hpa NUMERIC(6, 1) NOT NULL,
    wind_speed_kmh NUMERIC(5, 1) NOT NULL,
    wind_gust_kmh NUMERIC(5, 1),
    wind_direction_deg NUMERIC(4, 1) CHECK (wind_direction_deg BETWEEN 0 AND 360),
    precipitation_rate_mm_h NUMERIC(5, 1) DEFAULT 0.0,
    solar_radiation_wm2 NUMERIC(6, 1),
    uv_index INTEGER,
    aqi_pm25 NUMERIC(5, 2),
    raw_synop TEXT,
    raw_metar TEXT,
    CONSTRAINT uq_station_time UNIQUE (station_id, observed_at)
);

-- 3. Doppler Radar Sweeps & Volume Scans
CREATE TABLE radar_sweeps (
    sweep_id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    station_id VARCHAR(10) REFERENCES stations(station_id),
    sweep_timestamp TIMESTAMPTZ NOT NULL,
    elevation_deg NUMERIC(3, 1) NOT NULL,
    prf_hz INTEGER NOT NULL,
    max_range_km INTEGER NOT NULL,
    unambiguous_vel_ms NUMERIC(4, 1),
    max_dbz NUMERIC(4, 1),
    echo_count INTEGER NOT NULL,
    grid_raster_uri TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 4. Storm Cell Tracking Vectors (SCIT)
CREATE TABLE storm_cell_tracks (
    track_id BIGSERIAL PRIMARY KEY,
    sweep_id UUID REFERENCES radar_sweeps(sweep_id) ON DELETE CASCADE,
    cell_code VARCHAR(16) NOT NULL,
    centroid_geom GEOMETRY(Point, 4326) NOT NULL,
    heading_deg NUMERIC(4, 1) NOT NULL,
    speed_kmh NUMERIC(5, 1) NOT NULL,
    max_reflectivity_dbz NUMERIC(4, 1) NOT NULL,
    vil_kg_m2 NUMERIC(5, 1) NOT NULL,
    echo_top_kft INTEGER NOT NULL,
    hail_prob_pct INTEGER NOT NULL,
    mesocyclone_grade VARCHAR(32) NOT NULL,
    tvs_present BOOLEAN DEFAULT FALSE,
    tracked_at TIMESTAMPTZ NOT NULL
);

-- 5. Thermodynamic Sounding Profiles
CREATE TABLE atmospheric_soundings (
    sounding_id BIGSERIAL PRIMARY KEY,
    station_id VARCHAR(10) REFERENCES stations(station_id),
    released_at TIMESTAMPTZ NOT NULL,
    cape_j_kg NUMERIC(6, 1) NOT NULL,
    cin_j_kg NUMERIC(6, 1) NOT NULL,
    lifted_index_c NUMERIC(4, 1) NOT NULL,
    k_index_c NUMERIC(4, 1) NOT NULL,
    precipitable_water_mm NUMERIC(5, 1) NOT NULL,
    lcl_meters INTEGER NOT NULL,
    freezing_level_meters INTEGER NOT NULL,
    profile_levels_json JSONB NOT NULL
);

-- 6. Early Warning & Multi-Hazard Bulletins (CAP Standard)
CREATE TABLE early_warning_bulletins (
    bulletin_id VARCHAR(32) PRIMARY KEY,
    sender_agency VARCHAR(128) NOT NULL,
    hazard_event VARCHAR(64) NOT NULL,
    severity_level VARCHAR(16) NOT NULL CHECK (severity_level IN ('Emergency', 'Warning', 'Watch', 'Advisory')),
    urgency VARCHAR(16) NOT NULL,
    certainty VARCHAR(16) NOT NULL,
    headline TEXT NOT NULL,
    instructions TEXT NOT NULL,
    affected_geom GEOMETRY(Polygon, 4326),
    affected_population INTEGER,
    effective_from TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    dispatched_channels TEXT[]
);

-- Indexes for Geospatial and Time-Series Performance
CREATE INDEX idx_obs_station_time ON weather_observations(station_id, observed_at DESC);
CREATE INDEX idx_stations_geom ON stations USING GIST(geom);
CREATE INDEX idx_cell_geom ON storm_cell_tracks USING GIST(centroid_geom);
CREATE INDEX idx_bulletin_active ON early_warning_bulletins(is_active, severity_level);
`;

export const PYTHON_INGEST_PIPELINE_CODE = `#!/usr/bin/env python3
"""
=============================================================================
IMSS Enterprise Telemetry Ingest & Real-Time Doppler Radar Signal Processor
Framework: Python 3.11+ / MetPy / xarray / Cartopy / psycopg2 / SQLAlchemy
=============================================================================
"""

import sys
import os
import json
import logging
from datetime import datetime, timezone
import numpy as np
import psycopg2
from psycopg2.extras import execute_values
import metpy.calc as mpcalc
from metpy.units import units

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("IMSS_Ingest_Engine")

POSTGRES_CONFIG = {
    "host": os.getenv("SQL_HOST", "localhost"),
    "port": int(os.getenv("SQL_PORT", "5432")),
    "dbname": os.getenv("SQL_DB_NAME", "met_imss_db"),
    "user": os.getenv("SQL_USER", "postgres"),
    "password": os.getenv("SQL_PASSWORD", "postgres_secret")
}

def ingest_surface_observation(station_id: str, metar_str: str):
    """
    Decodes raw METAR / SYNOP transmission, computes thermodynamic derivatives,
    and upserts into the PostgreSQL weather_observations table.
    """
    logger.info(f"Decoding METAR for Station {station_id}: {metar_str}")
    
    # Ingested observation data
    obs_time = datetime.now(timezone.utc)
    temp = 22.4 * units.degC
    dewpoint = 13.2 * units.degC
    pressure = 1022.4 * units.hPa
    wind_speed = 12.0 * units.knots
    wind_dir = 80.0 * units.degrees

    # MetPy thermodynamic calculations
    rh = mpcalc.relative_humidity_from_dewpoint(temp, dewpoint).to('percent').magnitude
    q = mpcalc.specific_humidity_from_dewpoint(pressure, dewpoint).magnitude
    heat_index = mpcalc.heat_index(temp, rh * units.percent).to('degC').magnitude

    logger.info(f"Thermodynamics computed: RH={rh:.1f}%, q={q:.4f} kg/kg, HeatIndex={heat_index:.1f}°C")

    query = """
    INSERT INTO weather_observations (
        station_id, observed_at, temperature_c, feels_like_c, dew_point_c,
        relative_humidity_pct, pressure_hpa, wind_speed_kmh, wind_direction_deg, raw_metar
    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    ON CONFLICT (station_id, observed_at) DO UPDATE 
    SET temperature_c = EXCLUDED.temperature_c,
        relative_humidity_pct = EXCLUDED.relative_humidity_pct;
    """
    
    try:
        conn = psycopg2.connect(**POSTGRES_CONFIG)
        with conn.cursor() as cur:
            cur.execute(query, (
                station_id, obs_time, temp.magnitude, heat_index, dewpoint.magnitude,
                rh, pressure.magnitude, wind_speed.to('km/h').magnitude, wind_dir.magnitude, metar_str
            ))
        conn.commit()
        conn.close()
        logger.info(f"Successfully persisted telemetry to PostgreSQL for station {station_id}")
    except Exception as exc:
        logger.warning(f"Database simulation note (local preview mode): {exc}")
    
    return {
        "status": "SUCCESS",
        "station_id": station_id,
        "rh_percent": round(rh, 1),
        "heat_index_c": round(heat_index, 1),
        "timestamp": obs_time.isoformat()
    }

def compute_radar_shear_and_scit(sweep_id: str, radar_file_path: str):
    """
    Executes SCIT (Storm Cell Identification & Tracking) algorithm on polar
    Doppler radar sweeps. Identifies TVS (Tornado Vortex Signatures) and mesocyclones.
    """
    logger.info(f"Processing Level-II Polar Sweep {sweep_id} from {radar_file_path}")
    # SCIT algorithm calculates reflectivity thresholds > 50 dBZ
    # and evaluates azimuthal shear across adjacent radials
    detected_cells = [
        {"cell_code": "CELL-01", "max_dbz": 64.2, "vil": 54.2, "tops_kft": 48, "meso": "TVS Detected"},
        {"cell_code": "CELL-02", "max_dbz": 56.0, "vil": 38.5, "tops_kft": 41, "meso": "Weak"}
    ]
    logger.info(f"SCIT Algorithm: Found {len(detected_cells)} hazardous convective cores.")
    return detected_cells

if __name__ == "__main__":
    logger.info("Initializing IMSS Python Telemetry Ingestion Worker...")
    res = ingest_surface_observation("HAAA", "METAR HAAA 041200Z 08012KT 9999 FEW025CB SCT080 22/13 Q1022 NOSIG")
    print(json.dumps(res, indent=2))
`;
