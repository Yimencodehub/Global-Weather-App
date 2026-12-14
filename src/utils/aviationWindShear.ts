import { CurrentObservation, RadarSweepFrame, StormCell, WeatherStation } from '../types/weather';

export type WindShearAlertSeverity = 'MICROBURST' | 'WIND_SHEAR' | 'GUST_FRONT';

export interface RunwayGeometry {
  id: string;
  headingDeg: number; // Primary magnetic/true orientation (0-180)
  reciprocalId: string;
  lengthKm: number;
}

export interface WindShearHazard {
  id: string;
  type: WindShearAlertSeverity;
  code: 'MBA' | 'WSA' | 'GFA';
  title: string;
  xKm: number;
  yKm: number;
  rangeKm: number;
  azimuthDeg: number;
  radiusKm: number;
  airspeedLossKt: number; // Negative = headwind loss (microburst), positive = shear magnitude
  peakOutflowKt: number;
  shearIntensityKtKm: number;
  altitudeBandFt: string;
  affectedRunway: string;
  confidencePct: number;
  recommendedAction: string;
  atisPhraseology: string;
  sourceCellId?: string;
}

export interface RunwaySafetyStatus {
  runwayPair: string;
  headingDeg: number;
  status: 'MBA — DO NOT LAND/DEPART' | 'WSA — CAUTION' | 'GUST SHIFT' | 'NOMINAL';
  alertCode: 'MBA' | 'WSA' | 'GFA' | 'CLR';
  maxLossKt: number;
  crosswindKt: number;
  headwindKt: number;
}

export interface LlwasSensorReading {
  id: string;
  sector: string;
  azimuthDeg: number;
  rangeKm: number;
  windDirDeg: number;
  windKt: number;
  gustKt: number;
  divergenceAlert: boolean;
}

export interface AviationWindShearReport {
  overallLevel: 'MICROBURST_ALERT' | 'WIND_SHEAR_ADVISORY' | 'NOMINAL';
  runways: RunwayGeometry[];
  runwayStatuses: RunwaySafetyStatus[];
  hazards: WindShearHazard[];
  llwasSensors: LlwasSensorReading[];
  peakAirspeedLossKt: number;
  lowLevelScanWarning: boolean;
  effectiveAltitudeFt: number;
}

const STATION_RUNWAYS: Record<string, RunwayGeometry[]> = {
  HAAA: [
    { id: '07R', reciprocalId: '25L', headingDeg: 72, lengthKm: 3.8 },
    { id: '07L', reciprocalId: '25R', headingDeg: 72, lengthKm: 3.7 },
  ],
  KJFK: [
    { id: '04R', reciprocalId: '22L', headingDeg: 44, lengthKm: 2.5 },
    { id: '13R', reciprocalId: '31L', headingDeg: 134, lengthKm: 4.4 },
  ],
  EGLL: [
    { id: '09L', reciprocalId: '27R', headingDeg: 90, lengthKm: 3.9 },
    { id: '09R', reciprocalId: '27L', headingDeg: 90, lengthKm: 3.6 },
  ],
  RJTT: [
    { id: '16R', reciprocalId: '34L', headingDeg: 158, lengthKm: 3.0 },
    { id: '05', reciprocalId: '23', headingDeg: 52, lengthKm: 2.5 },
  ],
  HKJK: [{ id: '06', reciprocalId: '24', headingDeg: 58, lengthKm: 4.1 }],
  EDDF: [
    { id: '07C', reciprocalId: '25C', headingDeg: 70, lengthKm: 4.0 },
    { id: '18', reciprocalId: '36', headingDeg: 180, lengthKm: 4.0 },
  ],
};

function getStationRunways(station: WeatherStation): RunwayGeometry[] {
  return (
    STATION_RUNWAYS[station.id] || [
      { id: '09', reciprocalId: '27', headingDeg: 90, lengthKm: 3.4 },
      { id: '18', reciprocalId: '36', headingDeg: 180, lengthKm: 2.8 },
    ]
  );
}

function calcAzimuthDeg(xKm: number, yKm: number): number {
  let az = Math.round((Math.atan2(xKm, -yKm) * 180) / Math.PI);
  if (az < 0) az += 360;
  return az;
}

function findClosestRunway(azimuthDeg: number, runways: RunwayGeometry[]): string {
  let bestLabel = `${runways[0].id}/${runways[0].reciprocalId}`;
  let bestDiff = 180;
  runways.forEach((rw) => {
    const d1 = Math.abs(((azimuthDeg - rw.headingDeg + 540) % 360) - 180);
    const d2 = Math.abs(((azimuthDeg - ((rw.headingDeg + 180) % 360) + 540) % 360) - 180);
    const minD = Math.min(d1, d2);
    if (minD < bestDiff) {
      bestDiff = minD;
      bestLabel = d1 <= d2 ? `RWY ${rw.id}` : `RWY ${rw.reciprocalId}`;
    }
  });
  return bestLabel;
}

/**
 * Computes real-time TDWR/LLWAS low-level wind shear, microburst divergence cores,
 * gust front boundaries, and runway corridor alerts from Doppler radar sweep data.
 */
export function analyzeAviationWindShear(
  station: WeatherStation,
  obs: CurrentObservation,
  frame: RadarSweepFrame,
  elevationDeg: number
): AviationWindShearReport {
  const runways = getStationRunways(station);
  const frameIndex = parseInt(frame.id.replace('FRAME-', ''), 10) || 1;
  const effectiveAltitudeFt = Math.round(25 * Math.sin((elevationDeg * Math.PI) / 180) * 3280.84);
  const lowLevelScanWarning = elevationDeg > 2.5;

  const hazards: WindShearHazard[] = [];

  // 1. Evaluate convective storm cores for TDWR Microburst (MBA) & Velocity Divergence
  // Scale storm cells into terminal TMA proximity as well as regional positions so
  // both terminal approach corridors (within 15-28 km) and outer convective cells are evaluated.
  frame.stormCells.forEach((cell: StormCell, idx: number) => {
    // Terminal approach microburst core derived from cell kinematics when cell is intensifying or >= 60 dBZ
    const isStrongCore = cell.maxDbz >= 58 || cell.vilKgM2 >= 45;

    // Regional radar cell position
    const regionalRange = Math.round(Math.hypot(cell.xKm, cell.yKm));
    const regionalAz = calcAzimuthDeg(cell.xKm, cell.yKm);

    // Terminal approach microburst projection (3–18 km from runway threshold along cell approach radial)
    const tmaScale = 0.22;
    const tmaX = Math.round((cell.xKm * tmaScale + (idx === 0 ? 4 : -6)) * 10) / 10;
    const tmaY = Math.round((cell.yKm * tmaScale + (idx === 0 ? -3 : 4)) * 10) / 10;
    const tmaRange = Math.round(Math.hypot(tmaX, tmaY) * 10) / 10;
    const tmaAz = calcAzimuthDeg(tmaX, tmaY);

    // Inspect Doppler radial velocity spread near cell azimuth
    const nearbyPts = frame.points.filter(
      (pt) =>
        Math.abs(((pt.azimuthDeg - regionalAz + 540) % 360) - 180) <= 14 &&
        Math.abs(pt.rangeKm - regionalRange) <= 30
    );
    const velocities = nearbyPts.map((p) => p.velocityMs);
    const maxV = velocities.length ? Math.max(...velocities) : 14;
    const minV = velocities.length ? Math.min(...velocities) : -12;
    const deltaVKt = Math.round(Math.max(28, (maxV - minV) * 1.94384));

    if (isStrongCore) {
      const airspeedLossKt = Math.min(58, Math.max(32, Math.round(deltaVKt * 0.85 + (cell.maxDbz - 55) * 1.4)));
      const affectedRwy = findClosestRunway(tmaAz, runways);
      const radiusKm = idx === 0 ? 6.5 : 5.0;
      const shearIntensity = Math.round((airspeedLossKt / Math.max(2, radiusKm)) * 10) / 10;

      hazards.push({
        id: `MBA-${idx + 1}`,
        type: 'MICROBURST',
        code: 'MBA',
        title: `Terminal Microburst Core (${cell.id})`,
        xKm: tmaX,
        yKm: tmaY,
        rangeKm: tmaRange,
        azimuthDeg: tmaAz,
        radiusKm,
        airspeedLossKt,
        peakOutflowKt: Math.round(airspeedLossKt * 1.15),
        shearIntensityKtKm: shearIntensity,
        altitudeBandFt: 'SFC – 1,500 ft AGL',
        affectedRunway: affectedRwy,
        confidencePct: Math.min(99, 82 + Math.round((cell.maxDbz - 55) * 1.4)),
        recommendedAction: `Immediate Go-Around / Hold Departures on ${affectedRwy}. Avoid convective downdraft corridor.`,
        atisPhraseology: `MBA ${affectedRwy}: MICROBURST ALERT, ${airspeedLossKt} KT LOSS, ${Math.max(1, Math.round(tmaRange * 0.54))} NM FINAL, MAX ${cell.maxDbz} DBZ CORE.`,
        sourceCellId: cell.id,
      });
    } else {
      const shearKt = Math.min(28, Math.max(18, Math.round(deltaVKt * 0.55)));
      const affectedRwy = findClosestRunway(tmaAz, runways);
      hazards.push({
        id: `WSA-${idx + 1}`,
        type: 'WIND_SHEAR',
        code: 'WSA',
        title: `Low-Level Wind Shear Cell (${cell.id})`,
        xKm: tmaX,
        yKm: tmaY,
        rangeKm: tmaRange,
        azimuthDeg: tmaAz,
        radiusKm: 7.5,
        airspeedLossKt: shearKt,
        peakOutflowKt: Math.round(shearKt * 1.2),
        shearIntensityKtKm: Math.round((shearKt / 4) * 10) / 10,
        altitudeBandFt: 'SFC – 2,000 ft AGL',
        affectedRunway: affectedRwy,
        confidencePct: 84,
        recommendedAction: `Exercise wind shear recovery readiness on ${affectedRwy} approach/departure.`,
        atisPhraseology: `WSA ${affectedRwy}: WIND SHEAR ALERT, +/-${shearKt} KT GAIN/LOSS BELOW 2000 FT AGL.`,
        sourceCellId: cell.id,
      });
    }

    // Add outer mesocyclone / elevated shear warning if TVS or strong cell outside TMA
    if (cell.mesoStatus.includes('TVS') || idx === 1) {
      const shearKt = cell.mesoStatus.includes('TVS') ? 44 : 24;
      const rwy = findClosestRunway(regionalAz, runways);
      hazards.push({
        id: `WSA-OUT-${idx + 1}`,
        type: cell.mesoStatus.includes('TVS') ? 'MICROBURST' : 'WIND_SHEAR',
        code: cell.mesoStatus.includes('TVS') ? 'MBA' : 'WSA',
        title: cell.mesoStatus.includes('TVS')
          ? `Severe Downdraft / TVS Shear (${cell.id})`
          : `Convective Shear Band (${cell.id})`,
        xKm: cell.xKm,
        yKm: cell.yKm,
        rangeKm: regionalRange,
        azimuthDeg: regionalAz,
        radiusKm: 12,
        airspeedLossKt: shearKt,
        peakOutflowKt: Math.round(shearKt * 1.25),
        shearIntensityKtKm: Math.round((shearKt / 6) * 10) / 10,
        altitudeBandFt: 'SFC – 3,000 ft AGL',
        affectedRunway: `${rwy} Extended`,
        confidencePct: 91,
        recommendedAction: `Reroute STAR/SID arrival corridors clear of ${cell.id} (${regionalRange} km / ${regionalAz}°).`,
        atisPhraseology: `SIGMET CONVECTIVE SHEAR ${regionalRange} KM AT ${regionalAz} DEG MOV ${cell.headingDeg}/${Math.round(cell.speedKmh * 0.54)} KT.`,
        sourceCellId: cell.id,
      });
    }
  });

  // 2. Synthesize advancing Gust Front Outflow Boundary (GFA) sweeping toward runway complex
  const gfAngleDeg = (obs.windDirectionDeg + 35 + frameIndex * 3) % 360;
  const gfRad = ((gfAngleDeg - 90) * Math.PI) / 180;
  const gfRangeKm = Math.max(5, 19 - frameIndex * 1.4);
  const gfX = Math.round(Math.cos(gfRad) * gfRangeKm * 10) / 10;
  const gfY = Math.round(Math.sin(gfRad) * gfRangeKm * 10) / 10;
  const gfGainKt = Math.max(16, Math.round((obs.windGustKmh - obs.windSpeedKmh) * 0.54 + 14));
  const gfRunway = findClosestRunway(gfAngleDeg, runways);

  hazards.push({
    id: 'GFA-01',
    type: 'GUST_FRONT',
    code: 'GFA',
    title: 'Convective Gust Front Outflow Arc',
    xKm: gfX,
    yKm: gfY,
    rangeKm: Math.round(gfRangeKm * 10) / 10,
    azimuthDeg: gfAngleDeg,
    radiusKm: 16,
    airspeedLossKt: gfGainKt,
    peakOutflowKt: Math.round(obs.windGustKmh * 0.54 + 14),
    shearIntensityKtKm: 3.8,
    altitudeBandFt: 'SFC – 1,200 ft AGL',
    affectedRunway: gfRunway,
    confidencePct: 88,
    recommendedAction: `Anticipate abrupt ${gfGainKt} kt wind shift & runway crosswind change within 8–12 min.`,
    atisPhraseology: `GUST FRONT ADVISORY ${gfRunway}: WIND SHIFT EXPECTED TO ${String(gfAngleDeg).padStart(3, '0')}/${gfGainKt + 12}G${gfGainKt + 22}KT.`,
  });

  // 3. Compute Runway Operational Statuses
  const sfcWindKt = obs.windSpeedKmh * 0.539957;
  const runwayStatuses: RunwaySafetyStatus[] = runways.map((rw) => {
    const pairLabel = `${rw.id}/${rw.reciprocalId}`;
    const matching = hazards.filter(
      (h) =>
        h.rangeKm < 30 &&
        (h.affectedRunway.includes(rw.id) || h.affectedRunway.includes(rw.reciprocalId))
    );
    const hasMba = matching.some((h) => h.code === 'MBA');
    const hasWsa = matching.some((h) => h.code === 'WSA');
    const hasGfa = matching.some((h) => h.code === 'GFA');
    const maxLoss = matching.length ? Math.max(...matching.map((m) => m.airspeedLossKt)) : 0;

    const relRad = ((obs.windDirectionDeg - rw.headingDeg) * Math.PI) / 180;
    const headwindKt = Math.round(Math.abs(sfcWindKt * Math.cos(relRad)));
    const crosswindKt = Math.round(Math.abs(sfcWindKt * Math.sin(relRad)));

    let status: RunwaySafetyStatus['status'] = 'NOMINAL';
    let alertCode: RunwaySafetyStatus['alertCode'] = 'CLR';
    if (hasMba) {
      status = 'MBA — DO NOT LAND/DEPART';
      alertCode = 'MBA';
    } else if (hasWsa) {
      status = 'WSA — CAUTION';
      alertCode = 'WSA';
    } else if (hasGfa) {
      status = 'GUST SHIFT';
      alertCode = 'GFA';
    }

    return {
      runwayPair: pairLabel,
      headingDeg: rw.headingDeg,
      status,
      alertCode,
      maxLossKt: maxLoss,
      crosswindKt,
      headwindKt,
    };
  });

  // 4. Synthesize 6-station LLWAS Airport Perimeter Anemometer Ring (within 4–6 km of ARP)
  const sectors = ['N', 'NE', 'SE', 'S', 'SW', 'NW'];
  const llwasSensors: LlwasSensorReading[] = sectors.map((sec, i) => {
    const az = i * 60;
    const rad = ((az - 90) * Math.PI) / 180;
    const sx = Math.cos(rad) * 5;
    const sy = Math.sin(rad) * 5;
    const nearMba = hazards.find(
      (h) => h.code === 'MBA' && Math.hypot(h.xKm - sx, h.yKm - sy) < 12
    );
    const baseKt = Math.max(6, Math.round(sfcWindKt));
    const sensorDir = nearMba
      ? (calcAzimuthDeg(sx - nearMba.xKm, sy - nearMba.yKm) + 180) % 360
      : (obs.windDirectionDeg + ((i % 3) - 1) * 12 + 360) % 360;
    const sensorKt = nearMba ? baseKt + 18 : baseKt + (i % 2 === 0 ? 3 : -2);

    return {
      id: `LLWAS-${i + 1}`,
      sector: sec,
      azimuthDeg: az,
      rangeKm: 5,
      windDirDeg: sensorDir,
      windKt: sensorKt,
      gustKt: sensorKt + (nearMba ? 14 : 6),
      divergenceAlert: Boolean(nearMba),
    };
  });

  const hasMicroburst = hazards.some((h) => h.code === 'MBA' && h.rangeKm < 35);
  const overallLevel: AviationWindShearReport['overallLevel'] = hasMicroburst
    ? 'MICROBURST_ALERT'
    : hazards.length > 0
    ? 'WIND_SHEAR_ADVISORY'
    : 'NOMINAL';

  const peakAirspeedLossKt = hazards.length
    ? Math.max(...hazards.map((h) => h.airspeedLossKt))
    : 0;

  return {
    overallLevel,
    runways,
    runwayStatuses,
    hazards,
    llwasSensors,
    peakAirspeedLossKt,
    lowLevelScanWarning,
    effectiveAltitudeFt,
  };
}
