import { WeatherStation } from '../types/weather';

export type ContaminantSourceType =
  | 'chemical_plume'
  | 'volcanic_ash'
  | 'wildfire_smoke'
  | 'nuclear_release';

export interface DispersionConfig {
  sourceType: ContaminantSourceType;
  emissionRateKgS: number; // emission intensity
  windSpeedMs: number;
  windDirDeg: number;
  stabilityClass: 'A' | 'B' | 'C' | 'D' | 'E' | 'F'; // Pasquill-Gifford stability
  mixingHeightM: number;
}

export interface ReceptorPoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  distanceKm: number;
  bearingDeg: number;
  concentrationMgM3: number;
  arrivalMinutes: number;
  hazardLevel: 'Safe' | 'Caution' | 'Warning' | 'Hazardous';
}

export interface DispersionPlumeResult {
  stationId: string;
  config: DispersionConfig;
  gridResolutionKm: number;
  plumeContourCoords: [number, number][][]; // Multi-level contours
  receptors: ReceptorPoint[];
  peakConcentrationMgM3: number;
  effectiveRadiusKm: number;
  timeToImpactMaxMins: number;
}

export const SOURCE_TYPE_METADATA: Record<
  ContaminantSourceType,
  { label: string; defaultEmission: number; unit: string; color: string; description: string }
> = {
  chemical_plume: {
    label: 'Industrial Chemical Leak (SO2 / Cl2)',
    defaultEmission: 125,
    unit: 'kg/s',
    color: '#f59e0b',
    description: 'Gaussian atmospheric dispersion model for buoyant toxic gas releases.',
  },
  volcanic_ash: {
    label: 'Volcanic Ash Plume (SO2 / Tephra)',
    defaultEmission: 450,
    unit: 'kg/s',
    color: '#a855f7',
    description: 'Aviation hazard trajectory for fine silicate ash dispersal in upper troposphere.',
  },
  wildfire_smoke: {
    label: 'Wildfire Smoke & PM2.5 Plume',
    defaultEmission: 320,
    unit: 'kg/s',
    color: '#f97316',
    description: 'Regional particulate matter smoke transport affecting air quality index.',
  },
  nuclear_release: {
    label: 'Radiological Release Assessment',
    defaultEmission: 25,
    unit: 'TBq/h',
    color: '#ef4444',
    description: 'Emergency nuclear fallout plume trajectory & downwind deposition modeling.',
  },
};

/**
 * Calculates Pasquill-Gifford Gaussian dispersion concentration at downwind and crosswind distances
 */
function gaussianSigmaY(distanceKm: number, stability: string): number {
  const d = distanceKm * 1000; // meters
  // Simplified dispersion coefficients based on Pasquill stability classes A-F
  const coeffs: Record<string, [number, number]> = {
    A: [0.22, 0.91],
    B: [0.16, 0.91],
    C: [0.11, 0.91],
    D: [0.08, 0.91],
    E: [0.06, 0.91],
    F: [0.04, 0.91],
  };
  const [p, q] = coeffs[stability] || coeffs['D'];
  return p * Math.pow(d, q);
}

function gaussianSigmaZ(distanceKm: number, stability: string): number {
  const d = distanceKm * 1000;
  const coeffs: Record<string, [number, number]> = {
    A: [0.2, 0.85],
    B: [0.12, 0.91],
    C: [0.08, 0.94],
    D: [0.06, 0.98],
    E: [0.03, 1.02],
    F: [0.016, 1.05],
  };
  const [p, q] = coeffs[stability] || coeffs['D'];
  return p * Math.pow(d, q);
}

export function computeAtmosphericDispersion(
  station: WeatherStation,
  config: DispersionConfig
): DispersionPlumeResult {
  const { sourceType, emissionRateKgS, windSpeedMs, windDirDeg, stabilityClass } = config;

  // Plume travels downwind (wind blows FROM windDirDeg TO windDirDeg + 180)
  const downwindDirDeg = (windDirDeg + 180) % 360;
  const downwindRad = (downwindDirDeg * Math.PI) / 180;

  // Generate synthetic downwind receptor points
  const receptors: ReceptorPoint[] = [
    { id: 'rec-1', name: 'Downtown District', offsetKm: 3.5, crossKm: 0.4 },
    { id: 'rec-2', name: 'Municipal Hospital', offsetKm: 7.2, crossKm: -0.8 },
    { id: 'rec-3', name: 'Residential Suburb North', offsetKm: 12.0, crossKm: 1.5 },
    { id: 'rec-4', name: 'Agricultural Valley', offsetKm: 18.5, crossKm: -2.1 },
    { id: 'rec-5', name: 'Water Reservoir', offsetKm: 25.0, crossKm: 0.2 },
  ].map((rec, idx) => {
    // Calculate lat/lon based on distance along downwind vector
    const degDist = rec.offsetKm / 111; // ~111 km per degree lat
    const crossDeg = rec.crossKm / 111;
    const perpRad = downwindRad + Math.PI / 2;

    const lat = station.lat + degDist * Math.cos(downwindRad) + crossDeg * Math.cos(perpRad);
    const lon = station.lon + (degDist * Math.sin(downwindRad) + crossDeg * Math.sin(perpRad)) / Math.cos((station.lat * Math.PI) / 180);

    // Gaussian concentration formula: Q / (2 * pi * u * sy * sz)
    const xM = rec.offsetKm * 1000;
    const sy = Math.max(10, gaussianSigmaY(rec.offsetKm, stabilityClass));
    const sz = Math.max(10, gaussianSigmaZ(rec.offsetKm, stabilityClass));
    const u = Math.max(0.5, windSpeedMs);

    const crosswindM = rec.crossKm * 1000;
    const lateralFactor = Math.exp((-crosswindM * crosswindM) / (2 * sy * sy));
    const conc = ((emissionRateKgS * 1000) / (2 * Math.PI * u * sy * sz)) * lateralFactor * 1000; // mg/m3

    const arrivalMins = Math.round((rec.offsetKm * 1000) / (u * 60));
    const hazardLevel: ReceptorPoint['hazardLevel'] =
      conc > 50 ? 'Hazardous' : conc > 20 ? 'Warning' : conc > 5 ? 'Caution' : 'Safe';

    return {
      id: `rec-${idx + 1}`,
      name: rec.name,
      lat: Math.round(lat * 10000) / 10000,
      lon: Math.round(lon * 10000) / 10000,
      distanceKm: rec.offsetKm,
      bearingDeg: Math.round(downwindDirDeg),
      concentrationMgM3: Math.round(conc * 100) / 100,
      arrivalMinutes: arrivalMins,
      hazardLevel,
    };
  });

  // Generate multi-level plume confidence contours (inner high concentration, outer boundary)
  const plumeContourCoords: [number, number][][] = [];
  const contourSteps = [0.8, 0.4, 0.15]; // concentration fractions

  contourSteps.forEach((frac) => {
    const ringPts: [number, number][] = [];
    const maxDistKm = 40 * frac * (emissionRateKgS / 100);
    const steps = 36;

    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      // Elliptical plume footprint elongated along downwind axis
      const dist = maxDistKm * (0.3 + 0.7 * Math.cos(angle));
      if (dist <= 0) continue;

      const degDist = dist / 111;
      const lat = station.lat + degDist * Math.cos(downwindRad + angle * 0.4);
      const lon =
        station.lon +
        (degDist * Math.sin(downwindRad + angle * 0.4)) /
          Math.cos((station.lat * Math.PI) / 180);
      ringPts.push([lat, lon]);
    }
    plumeContourCoords.push(ringPts);
  });

  const peakConc = Math.max(...receptors.map((r) => r.concentrationMgM3));
  const effectiveRadius = 35 * (emissionRateKgS / 100) / Math.max(0.5, windSpeedMs);
  const timeMax = Math.round((35 / Math.max(0.5, windSpeedMs)) * 60);

  return {
    stationId: station.id,
    config,
    gridResolutionKm: 0.5,
    plumeContourCoords,
    receptors,
    peakConcentrationMgM3: Math.round(peakConc * 10) / 10,
    effectiveRadiusKm: Math.round(effectiveRadius * 10) / 10,
    timeToImpactMaxMins: timeMax,
  };
}
