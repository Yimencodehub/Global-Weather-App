import { CurrentObservation, WeatherStation } from '../types/weather';

export type BuoyAlertStatus = 'NOMINAL' | 'SMALL_CRAFT' | 'GALE_WAVE' | 'HIGH_SURF';

export interface MarineWaveHistoryPoint {
  timeLabel: string;
  hsM: number;
  hmaxM: number;
  periodSec: number;
  windKt: number;
}

export interface WaveSpectralBand {
  periodLabel: string;
  energyM2Hz: number;
  regime: 'Wind Chop' | 'Intermediate' | 'Groundswell';
}

export interface MarineBuoyStation {
  id: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  depthM: number;
  distanceNm: number;
  seaStateWmo: number;
  seaStateLabel: string;
  significantWaveHeightM: number;
  maxWaveHeightM: number;
  dominantWavePeriodSec: number;
  meanWaveDirectionDeg: number;
  primarySwellM: number;
  primarySwellSec: number;
  windWaveM: number;
  seaSurfaceTempC: number;
  windSpeedKt: number;
  windGustKt: number;
  windDirDeg: number;
  barometricPressureHpa: number;
  tideOffsetM: number;
  tidePhase: 'Flooding' | 'High Slack' | 'Ebbing' | 'Low Slack';
  currentSpeedKt: number;
  currentDirDeg: number;
  status: BuoyAlertStatus;
  history24h: MarineWaveHistoryPoint[];
  spectralBands: WaveSpectralBand[];
}

export interface MarineBuoyNetworkReport {
  buoys: MarineBuoyStation[];
  maxHsM: number;
  peakHmaxM: number;
  advisoryCount: number;
  dominantPeriodSec: number;
  avgSstC: number;
}

interface BuoyTemplate {
  id: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  depthM: number;
  baseHsM: number;
  basePeriodSec: number;
  baseSstC: number;
  baseWindKt: number;
  waveDirDeg: number;
  currentKt: number;
  currentDirDeg: number;
}

const REGIONAL_BUOY_NETWORKS: Record<string, BuoyTemplate[]> = {
  KJFK: [
    { id: 'NDBC-44025', name: 'Long Island Shelf 30NM', basin: 'New York Bight', lat: 40.25, lon: -73.16, depthM: 36, baseHsM: 2.3, basePeriodSec: 9.2, baseSstC: 9.8, baseWindKt: 21, waveDirDeg: 145, currentKt: 1.1, currentDirDeg: 225 },
    { id: 'NDBC-44065', name: 'NY Harbor Entrance', basin: 'Hudson Shelf Valley', lat: 40.37, lon: -73.70, depthM: 25, baseHsM: 1.8, basePeriodSec: 8.4, baseSstC: 9.2, baseWindKt: 18, waveDirDeg: 152, currentKt: 1.6, currentDirDeg: 195 },
    { id: 'NDBC-44017', name: 'Montauk Point Offshore', basin: 'Mid-Atlantic Outer Shelf', lat: 40.69, lon: -72.05, depthM: 52, baseHsM: 2.9, basePeriodSec: 10.6, baseSstC: 10.4, baseWindKt: 25, waveDirDeg: 138, currentKt: 0.9, currentDirDeg: 240 },
    { id: 'NDBC-44066', name: 'Texas Tower #4 Deepwater', basin: 'Continental Slope', lat: 39.62, lon: -72.64, depthM: 78, baseHsM: 3.6, basePeriodSec: 11.8, baseSstC: 11.7, baseWindKt: 29, waveDirDeg: 130, currentKt: 1.4, currentDirDeg: 210 },
    { id: 'NDBC-44097', name: 'Block Island Canyon', basin: 'Rhode Island Sound', lat: 40.97, lon: -71.13, depthM: 49, baseHsM: 2.5, basePeriodSec: 9.8, baseSstC: 10.1, baseWindKt: 22, waveDirDeg: 148, currentKt: 0.8, currentDirDeg: 255 },
    { id: 'NDBC-41048', name: 'West Bermuda Deep', basin: 'Sargasso Approach', lat: 31.83, lon: -69.57, depthM: 5340, baseHsM: 4.1, basePeriodSec: 13.4, baseSstC: 21.6, baseWindKt: 32, waveDirDeg: 118, currentKt: 2.2, currentDirDeg: 35 },
  ],
  EGLL: [
    { id: 'UKMO-62103', name: 'Channel Lightship', basin: 'English Channel', lat: 49.91, lon: -2.90, depthM: 64, baseHsM: 2.8, basePeriodSec: 9.5, baseSstC: 11.4, baseWindKt: 24, waveDirDeg: 250, currentKt: 2.4, currentDirDeg: 78 },
    { id: 'UKMO-62305', name: 'Greenwich Buoy', basin: 'Dover Strait Approach', lat: 50.40, lon: 0.00, depthM: 48, baseHsM: 2.1, basePeriodSec: 7.8, baseSstC: 11.0, baseWindKt: 20, waveDirDeg: 238, currentKt: 2.8, currentDirDeg: 62 },
    { id: 'UKMO-62029', name: 'K1 Celtic Shelf', basin: 'Celtic Sea', lat: 48.70, lon: -12.40, depthM: 1850, baseHsM: 4.6, basePeriodSec: 13.2, baseSstC: 12.6, baseWindKt: 34, waveDirDeg: 268, currentKt: 0.7, currentDirDeg: 15 },
    { id: 'UKMO-62107', name: 'Seven Stones Light', basin: 'Scilly Approaches', lat: 50.07, lon: -6.10, depthM: 71, baseHsM: 3.4, basePeriodSec: 11.4, baseSstC: 11.8, baseWindKt: 27, waveDirDeg: 258, currentKt: 1.9, currentDirDeg: 45 },
    { id: 'BSH-62145', name: 'North Sea Platform F3', basin: 'Southern North Sea', lat: 54.85, lon: 4.70, depthM: 42, baseHsM: 2.6, basePeriodSec: 8.6, baseSstC: 9.9, baseWindKt: 23, waveDirDeg: 285, currentKt: 1.3, currentDirDeg: 115 },
    { id: 'UKMO-64045', name: 'K5 Hebrides Deep', basin: 'Rockall Trough', lat: 59.10, lon: -11.40, depthM: 1920, baseHsM: 5.2, basePeriodSec: 14.1, baseSstC: 10.5, baseWindKt: 38, waveDirDeg: 272, currentKt: 1.1, currentDirDeg: 28 },
  ],
  RJTT: [
    { id: 'JMA-21004', name: 'Tokyo Bay Mouth (Kannonzaki)', basin: 'Uraga Channel', lat: 35.15, lon: 139.75, depthM: 45, baseHsM: 1.4, basePeriodSec: 7.4, baseSstC: 17.8, baseWindKt: 16, waveDirDeg: 168, currentKt: 1.7, currentDirDeg: 195 },
    { id: 'JMA-22001', name: 'Izu Oshima Deep', basin: 'Sagami Trench', lat: 34.72, lon: 139.46, depthM: 420, baseHsM: 2.7, basePeriodSec: 10.8, baseSstC: 19.4, baseWindKt: 22, waveDirDeg: 152, currentKt: 2.9, currentDirDeg: 58 },
    { id: 'NOWPHAS-304', name: 'Habu Port Offshore', basin: 'Izu Ridge', lat: 34.67, lon: 139.44, depthM: 54, baseHsM: 2.4, basePeriodSec: 10.2, baseSstC: 19.1, baseWindKt: 20, waveDirDeg: 148, currentKt: 2.4, currentDirDeg: 64 },
    { id: 'JMA-21001', name: 'Kuroshio South Mooring', basin: 'Philippine Sea', lat: 29.00, lon: 135.00, depthM: 4650, baseHsM: 3.9, basePeriodSec: 12.6, baseSstC: 23.2, baseWindKt: 28, waveDirDeg: 134, currentKt: 3.4, currentDirDeg: 54 },
    { id: 'NOWPHAS-215', name: 'Choshi Cape Array', basin: 'Kashima-Nada', lat: 35.72, lon: 140.95, depthM: 41, baseHsM: 3.1, basePeriodSec: 11.1, baseSstC: 16.9, baseWindKt: 24, waveDirDeg: 92, currentKt: 1.8, currentDirDeg: 18 },
    { id: 'DART-21418', name: 'NE Honshu Tsunami/Wave', basin: 'Japan Trench', lat: 38.71, lon: 148.69, depthM: 5685, baseHsM: 4.3, basePeriodSec: 13.8, baseSstC: 15.8, baseWindKt: 31, waveDirDeg: 85, currentKt: 1.5, currentDirDeg: 35 },
  ],
  EDDF: [
    { id: 'BSH-FINO1', name: 'FINO-1 Research Platform', basin: 'German Bight', lat: 54.01, lon: 6.59, depthM: 30, baseHsM: 2.4, basePeriodSec: 8.2, baseSstC: 9.6, baseWindKt: 22, waveDirDeg: 290, currentKt: 1.4, currentDirDeg: 105 },
    { id: 'BSH-NSB3', name: 'Nordseeboje III', basin: 'Central North Sea', lat: 54.68, lon: 6.78, depthM: 39, baseHsM: 2.9, basePeriodSec: 9.1, baseSstC: 9.2, baseWindKt: 26, waveDirDeg: 282, currentKt: 1.2, currentDirDeg: 112 },
    { id: 'BSH-HELG', name: 'Helgoland South Wave Rider', basin: 'Elbe Approach', lat: 54.15, lon: 7.88, depthM: 24, baseHsM: 1.9, basePeriodSec: 7.1, baseSstC: 9.4, baseWindKt: 20, waveDirDeg: 276, currentKt: 1.9, currentDirDeg: 95 },
    { id: 'BSH-DARSS', name: 'Darss Sill Mast', basin: 'Baltic Belt Sea', lat: 54.70, lon: 12.70, depthM: 21, baseHsM: 1.3, basePeriodSec: 5.8, baseSstC: 8.1, baseWindKt: 17, waveDirDeg: 260, currentKt: 0.9, currentDirDeg: 70 },
    { id: 'BSH-ARKONA', name: 'Arkona Basin Buoy', basin: 'Western Baltic', lat: 54.88, lon: 13.86, depthM: 45, baseHsM: 1.7, basePeriodSec: 6.5, baseSstC: 8.4, baseWindKt: 19, waveDirDeg: 255, currentKt: 0.7, currentDirDeg: 88 },
    { id: 'UKMO-62140', name: 'Dogger Bank North', basin: 'North Sea Shelf', lat: 55.40, lon: 2.30, depthM: 34, baseHsM: 3.3, basePeriodSec: 10.1, baseSstC: 9.8, baseWindKt: 28, waveDirDeg: 300, currentKt: 1.1, currentDirDeg: 130 },
  ],
};

const DEFAULT_GLOBAL_MARITIME_BUOYS: BuoyTemplate[] = [
  { id: 'INCOIS-AD06', name: 'Somali Basin Deep Mooring', basin: 'Western Indian Ocean', lat: 11.40, lon: 53.20, depthM: 3420, baseHsM: 2.6, basePeriodSec: 10.4, baseSstC: 27.4, baseWindKt: 22, waveDirDeg: 68, currentKt: 2.5, currentDirDeg: 225 },
  { id: 'INCOIS-BD08', name: 'Aden Shipping Corridor', basin: 'Gulf of Aden', lat: 12.55, lon: 46.80, depthM: 1850, baseHsM: 1.9, basePeriodSec: 8.6, baseSstC: 28.1, baseWindKt: 18, waveDirDeg: 75, currentKt: 1.6, currentDirDeg: 245 },
  { id: 'KMDI-LAMU1', name: 'Lamu Offshore Wave Buoy', basin: 'East African Shelf', lat: -2.28, lon: 41.18, depthM: 68, baseHsM: 2.2, basePeriodSec: 9.8, baseSstC: 26.8, baseWindKt: 19, waveDirDeg: 112, currentKt: 2.8, currentDirDeg: 15 },
  { id: 'NDBC-44025', name: 'Long Island Shelf 30NM', basin: 'New York Bight', lat: 40.25, lon: -73.16, depthM: 36, baseHsM: 2.4, basePeriodSec: 9.4, baseSstC: 9.8, baseWindKt: 21, waveDirDeg: 145, currentKt: 1.1, currentDirDeg: 225 },
  { id: 'UKMO-62103', name: 'Channel Lightship', basin: 'English Channel', lat: 49.91, lon: -2.90, depthM: 64, baseHsM: 2.9, basePeriodSec: 9.7, baseSstC: 11.4, baseWindKt: 24, waveDirDeg: 250, currentKt: 2.4, currentDirDeg: 78 },
  { id: 'JMA-22001', name: 'Izu Oshima Deep', basin: 'Sagami Trench', lat: 34.72, lon: 139.46, depthM: 420, baseHsM: 3.4, basePeriodSec: 11.4, baseSstC: 19.4, baseWindKt: 26, waveDirDeg: 152, currentKt: 2.9, currentDirDeg: 58 },
];

function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3440.065; // Earth radius in nautical miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function classifySeaState(hsM: number): { code: number; label: string; status: BuoyAlertStatus } {
  if (hsM >= 4.0) return { code: 6, label: 'Very Rough', status: 'GALE_WAVE' };
  if (hsM >= 3.0) return { code: 5, label: 'Rough', status: 'HIGH_SURF' };
  if (hsM >= 2.1) return { code: 4, label: 'Moderate-Rough', status: 'SMALL_CRAFT' };
  if (hsM >= 1.25) return { code: 4, label: 'Moderate', status: 'NOMINAL' };
  if (hsM >= 0.5) return { code: 3, label: 'Slight', status: 'NOMINAL' };
  return { code: 2, label: 'Smooth', status: 'NOMINAL' };
}

/**
 * Generates live offshore marine buoy and ocean wave height telemetry anchored to the
 * active WeatherOps station, current wind/pressure conditions, and 10-minute timeline slot.
 */
export function analyzeMarineBuoyNetwork(
  station: WeatherStation,
  obs: CurrentObservation,
  slotIdx: number
): MarineBuoyNetworkReport {
  const templates = REGIONAL_BUOY_NETWORKS[station.id] || DEFAULT_GLOBAL_MARITIME_BUOYS;
  const windFactor = Math.max(0.75, Math.min(1.45, (obs.windSpeedKmh * 0.54) / 14));
  const pressureDropBoost = Math.max(0, (1016 - obs.pressureHpa) * 0.045);

  const buoys: MarineBuoyStation[] = templates.map((tpl, idx) => {
    const slotPhase = Math.sin((slotIdx - 4) * 0.42 + idx * 0.85) * 0.24;
    const hsM = Number(
      Math.max(0.5, tpl.baseHsM * (0.82 + 0.22 * windFactor) + pressureDropBoost + slotPhase).toFixed(2)
    );
    const hmaxM = Number((hsM * (1.58 + (idx % 3) * 0.08)).toFixed(2));
    const periodSec = Number((tpl.basePeriodSec + slotPhase * 1.1).toFixed(1));
    const windKt = Math.round(tpl.baseWindKt * (0.85 + 0.2 * windFactor) + Math.cos(slotIdx + idx) * 2.5);
    const windGustKt = Math.round(windKt * 1.28);

    const windWaveM = Number(Math.min(hsM * 0.72, (windKt * 0.042)).toFixed(2));
    const primarySwellM = Number(Math.sqrt(Math.max(0.1, hsM * hsM - windWaveM * windWaveM)).toFixed(2));
    const seaState = classifySeaState(hsM);

    const tideRadians = ((slotIdx * 25 + idx * 42) * Math.PI) / 180;
    const tideOffsetM = Number((Math.sin(tideRadians) * 1.45).toFixed(2));
    const tideDeriv = Math.cos(tideRadians);
    const tidePhase: MarineBuoyStation['tidePhase'] =
      Math.abs(tideDeriv) < 0.22
        ? tideOffsetM >= 0
          ? 'High Slack'
          : 'Low Slack'
        : tideDeriv > 0
        ? 'Flooding'
        : 'Ebbing';

    const history24h: MarineWaveHistoryPoint[] = Array.from({ length: 12 }, (_, hIdx) => {
      const hourOffset = (11 - hIdx) * 2;
      const tWave = Math.sin(hIdx * 0.52 + idx * 0.7 + slotIdx * 0.25);
      const ptHs = Number(Math.max(0.4, hsM - 0.35 + tWave * 0.42 + (hIdx / 11) * 0.28).toFixed(2));
      const ptHmax = Number((ptHs * 1.62).toFixed(2));
      return {
        timeLabel: hIdx === 11 ? 'Now' : `-${hourOffset}h`,
        hsM: ptHs,
        hmaxM: ptHmax,
        periodSec: Number((periodSec + tWave * 0.6).toFixed(1)),
        windKt: Math.max(6, Math.round(windKt + tWave * 4)),
      };
    });

    const spectralBands: WaveSpectralBand[] = [
      { periodLabel: '4s', energyM2Hz: Number((windWaveM * 0.85).toFixed(2)), regime: 'Wind Chop' },
      { periodLabel: '6s', energyM2Hz: Number((windWaveM * 1.25).toFixed(2)), regime: 'Wind Chop' },
      { periodLabel: '8s', energyM2Hz: Number((hsM * 0.72).toFixed(2)), regime: 'Intermediate' },
      { periodLabel: '10s', energyM2Hz: Number((primarySwellM * 1.15).toFixed(2)), regime: 'Groundswell' },
      { periodLabel: '12s', energyM2Hz: Number((primarySwellM * 0.92).toFixed(2)), regime: 'Groundswell' },
      { periodLabel: '15s', energyM2Hz: Number((primarySwellM * (periodSec > 11 ? 0.75 : 0.38)).toFixed(2)), regime: 'Groundswell' },
    ];

    return {
      id: tpl.id,
      name: tpl.name,
      basin: tpl.basin,
      lat: tpl.lat,
      lon: tpl.lon,
      depthM: tpl.depthM,
      distanceNm: haversineNm(station.lat, station.lon, tpl.lat, tpl.lon),
      seaStateWmo: seaState.code,
      seaStateLabel: seaState.label,
      significantWaveHeightM: hsM,
      maxWaveHeightM: hmaxM,
      dominantWavePeriodSec: periodSec,
      meanWaveDirectionDeg: (tpl.waveDirDeg + slotIdx * 2) % 360,
      primarySwellM,
      primarySwellSec: Number((periodSec + 1.4).toFixed(1)),
      windWaveM,
      seaSurfaceTempC: Number((tpl.baseSstC + Math.sin(idx) * 0.3).toFixed(1)),
      windSpeedKt: windKt,
      windGustKt,
      windDirDeg: (tpl.waveDirDeg + 14) % 360,
      barometricPressureHpa: Number((obs.pressureHpa - (idx % 3) * 1.2).toFixed(1)),
      tideOffsetM,
      tidePhase,
      currentSpeedKt: Number((tpl.currentKt + Math.abs(tideDeriv) * 0.4).toFixed(1)),
      currentDirDeg: tpl.currentDirDeg,
      status: seaState.status,
      history24h,
      spectralBands,
    };
  });

  const maxHsM = Math.max(...buoys.map((b) => b.significantWaveHeightM));
  const peakHmaxM = Math.max(...buoys.map((b) => b.maxWaveHeightM));
  const advisoryCount = buoys.filter((b) => b.status !== 'NOMINAL').length;
  const dominantPeriodSec = Number(
    (buoys.reduce((s, b) => s + b.dominantWavePeriodSec, 0) / buoys.length).toFixed(1)
  );
  const avgSstC = Number(
    (buoys.reduce((s, b) => s + b.seaSurfaceTempC, 0) / buoys.length).toFixed(1)
  );

  return {
    buoys,
    maxHsM,
    peakHmaxM,
    advisoryCount,
    dominantPeriodSec,
    avgSstC,
  };
}
