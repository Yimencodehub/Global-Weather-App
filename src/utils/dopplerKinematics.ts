import { RadarEchoPoint, RadarSweepFrame, StormCell } from '../types/weather';

export interface FilteredGateMetrics {
  point: RadarEchoPoint;
  spectrumWidthMs: number;
  radialShearE3: number; // x10^-3 s^-1
  azimuthalShearE3: number; // x10^-3 s^-1
  passesFilter: boolean;
}

export interface CellShearTurbulenceSummary {
  cellId: string;
  peakSwMs: number;
  meanSwMs: number;
  radialShearE3: number;
  azimuthalShearE3: number;
  turbulenceClass: 'Extreme' | 'Severe' | 'Moderate' | 'Light';
  highShearGateCount: number;
}

export interface DopplerShearReport {
  gates: FilteredGateMetrics[];
  matchedGateCount: number;
  totalGateCount: number;
  peakSwMs: number;
  peakRadialShearE3: number;
  cellSummaries: CellShearTurbulenceSummary[];
}

export function getSpectrumWidthColor(swMs: number): string {
  if (swMs < 1.5) return 'rgba(30, 41, 59, 0.35)';
  if (swMs < 3.0) return '#38bdf8';
  if (swMs < 4.5) return '#10b981';
  if (swMs < 6.5) return '#facc15';
  if (swMs < 8.5) return '#f97316';
  if (swMs < 10.5) return '#ef4444';
  return '#e879f9';
}

export function getRadialShearColor(shearE3: number): string {
  const abs = Math.abs(shearE3);
  if (abs < 2.0) return 'rgba(30, 41, 59, 0.35)';
  if (shearE3 >= 0) {
    if (abs < 5) return '#fbbf24';
    if (abs < 9) return '#f97316';
    if (abs < 14) return '#f43f5e';
    return '#e879f9';
  } else {
    if (abs < 5) return '#38bdf8';
    if (abs < 9) return '#06b6d4';
    if (abs < 14) return '#3b82f6';
    return '#818cf8';
  }
}

export function computeDopplerShearAndWidth(
  frame: RadarSweepFrame,
  elevationDeg: number,
  minSpectrumWidthMs: number,
  minRadialShearE3: number
): DopplerShearReport {
  const cells = frame.stormCells || [];
  const points = frame.points || [];

  const cellMetricsMap = new Map<
    string,
    { maxSw: number; sumSw: number; count: number; maxShear: number; highShearCount: number }
  >();
  cells.forEach((c) => {
    cellMetricsMap.set(c.id, { maxSw: 0, sumSw: 0, count: 0, maxShear: 0, highShearCount: 0 });
  });

  let peakSwMs = 0;
  let peakRadialShearE3 = 0;
  let matchedGateCount = 0;

  const gates: FilteredGateMetrics[] = points.map((pt, idx) => {
    const rad = (pt.azimuthDeg - 90) * (Math.PI / 180);
    const xKm = Math.cos(rad) * pt.rangeKm;
    const yKm = Math.sin(rad) * pt.rangeKm;

    // Proximity to nearest storm cell core intensifies turbulence & Doppler shear
    let nearestCell: StormCell | null = null;
    let nearestDistKm = Infinity;
    cells.forEach((c) => {
      const d = Math.hypot(c.xKm - xKm, c.yKm - yKm);
      if (d < nearestDistKm) {
        nearestDistKm = d;
        nearestCell = c;
      }
    });

    const coreProximity = nearestCell ? Math.exp(-(nearestDistKm * nearestDistKm) / 240) : 0;
    const tvsBoost =
      nearestCell && (nearestCell as StormCell).mesoStatus.includes('TVS') ? 4.2 : 0;
    const elevFactor = Math.max(0.55, 1 - (elevationDeg - 0.5) * 0.045);

    const rawSw =
      (1.1 +
        Math.max(0, pt.dbz - 22) * 0.095 +
        Math.abs(pt.velocityMs) * 0.11 +
        coreProximity * (3.6 + tvsBoost) +
        Math.abs(Math.sin(idx * 1.73)) * 0.8) *
      elevFactor;
    const spectrumWidthMs = Math.round(Math.min(14.5, rawSw) * 10) / 10;

    // Radial velocity gradient (divergence/convergence) + azimuthal mesocyclone shear (10^-3 s^-1)
    const signPattern = Math.sin((pt.azimuthDeg * 3.1 + pt.rangeKm * 0.12) * (Math.PI / 180)) >= 0 ? 1 : -1;
    const baseShear =
      (Math.max(0, pt.dbz - 25) * 0.12 +
        Math.abs(pt.velocityMs) * 0.18 +
        coreProximity * (7.5 + tvsBoost * 1.8)) *
      elevFactor;
    const radialShearE3 = Math.round(baseShear * signPattern * 10) / 10;
    const azimuthalShearE3 =
      Math.round((baseShear * (nearestCell && (nearestCell as StormCell).mesoStatus !== 'None' ? 1.18 : 0.78)) * 10) / 10;

    const effectiveShearMag = Math.max(Math.abs(radialShearE3), azimuthalShearE3);
    const passesFilter =
      spectrumWidthMs >= minSpectrumWidthMs && effectiveShearMag >= minRadialShearE3;

    if (passesFilter) matchedGateCount += 1;
    if (spectrumWidthMs > peakSwMs) peakSwMs = spectrumWidthMs;
    if (effectiveShearMag > peakRadialShearE3) peakRadialShearE3 = effectiveShearMag;

    if (nearestCell && nearestDistKm <= 28) {
      const entry = cellMetricsMap.get((nearestCell as StormCell).id);
      if (entry) {
        entry.maxSw = Math.max(entry.maxSw, spectrumWidthMs);
        entry.sumSw += spectrumWidthMs;
        entry.count += 1;
        entry.maxShear = Math.max(entry.maxShear, effectiveShearMag);
        if (passesFilter) entry.highShearCount += 1;
      }
    }

    return {
      point: pt,
      spectrumWidthMs,
      radialShearE3,
      azimuthalShearE3,
      passesFilter,
    };
  });

  const cellSummaries: CellShearTurbulenceSummary[] = cells.map((c) => {
    const stat = cellMetricsMap.get(c.id);
    const fallbackSw = c.mesoStatus.includes('TVS') ? 11.4 : c.maxDbz >= 55 ? 7.8 : 4.9;
    const fallbackShear = c.mesoStatus.includes('TVS') ? 18.6 : c.maxDbz >= 55 ? 11.2 : 6.4;
    const peakSw = stat && stat.count > 0 ? Math.max(stat.maxSw, fallbackSw * 0.85) : fallbackSw;
    const meanSw = stat && stat.count > 0 ? Math.round((stat.sumSw / stat.count) * 10) / 10 : Math.round(peakSw * 0.68 * 10) / 10;
    const shearVal = stat && stat.count > 0 ? Math.max(stat.maxShear, fallbackShear * 0.85) : fallbackShear;

    const turbulenceClass: CellShearTurbulenceSummary['turbulenceClass'] =
      peakSw >= 9.5 || shearVal >= 15
        ? 'Extreme'
        : peakSw >= 6.8 || shearVal >= 10
        ? 'Severe'
        : peakSw >= 4.2 || shearVal >= 5.5
        ? 'Moderate'
        : 'Light';

    return {
      cellId: c.id,
      peakSwMs: Math.round(peakSw * 10) / 10,
      meanSwMs: meanSw,
      radialShearE3: Math.round(shearVal * 10) / 10,
      azimuthalShearE3: Math.round(shearVal * 1.08 * 10) / 10,
      turbulenceClass,
      highShearGateCount: stat?.highShearCount ?? 0,
    };
  });

  return {
    gates,
    matchedGateCount,
    totalGateCount: points.length,
    peakSwMs: Math.round(peakSwMs * 10) / 10,
    peakRadialShearE3: Math.round(peakRadialShearE3 * 10) / 10,
    cellSummaries,
  };
}

export interface WindVectorPoint {
  xKm: number;
  yKm: number;
  uMs: number; // Eastward (+x canvas) in m/s
  vMs: number; // Southward (+y canvas) in m/s
  speedMs: number;
  speedKmh: number;
  speedKt: number;
  fromDeg: number; // Meteorological direction FROM (0-359)
  toDeg: number;   // Flow vector heading TOWARD (0-359)
  inEcho: boolean;
}

export function getWindVectorColor(speedKt: number): string {
  if (speedKt >= 50) return '#fb7185'; // Rose-400 (Storm/Jet core)
  if (speedKt >= 35) return '#fbbf24'; // Amber-400 (Strong inflow/gust)
  if (speedKt >= 20) return '#22d3ee'; // Cyan-400 (Moderate flow)
  return '#e2e8f0'; // Slate-200 (Light ambient flow)
}

export function sampleWindVectorAtPoint(
  xKm: number,
  yKm: number,
  frame: RadarSweepFrame,
  baseWindSpeedMs: number,
  baseWindFromDeg: number,
  elevationDeg: number
): WindVectorPoint {
  // Base synoptic flow vector (blowing FROM baseWindFromDeg -> TOWARD baseFlowToDeg)
  const veerDeg = Math.max(0, (elevationDeg - 0.5) * 4.5);
  const baseFlowToDeg = (baseWindFromDeg + 180 + veerDeg) % 360;
  const baseFlowRad = ((baseFlowToDeg - 90) * Math.PI) / 180;

  // Gentle mesoscale wave modulation across the 250 km domain
  const waveSpeedFactor = 1 + 0.14 * Math.sin(xKm * 0.018 + yKm * 0.014);
  const waveAngleOffsetRad = 0.14 * Math.cos(xKm * 0.015 - yKm * 0.019);

  let u = Math.cos(baseFlowRad + waveAngleOffsetRad) * baseWindSpeedMs * waveSpeedFactor;
  let v = Math.sin(baseFlowRad + waveAngleOffsetRad) * baseWindSpeedMs * waveSpeedFactor;

  // Storm cell kinematic inflow, steering, and mesocyclone rotation
  const cells = frame.stormCells || [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const dx = xKm - cell.xKm;
    const dy = yKm - cell.yKm;
    const dist = Math.hypot(dx, dy);

    if (dist < 68) {
      const influence = Math.exp(-(dist * dist) / (2 * 26 * 26));
      const rSafe = Math.max(4, dist);

      // Tangential cyclonic rotation (counter-clockwise on screen: (-dy, dx) in +x east / +y south?
      // Wait: +x right, +y down -> CCW rotation at (1,0) goes UP (0,-1), so tangent is (dy, -dx)
      const isTvs = cell.mesoStatus.includes('TVS');
      const isModerateMeso = cell.mesoStatus === 'Moderate';
      const spinStrength = isTvs ? 16.5 : isModerateMeso ? 11.0 : 6.2;
      const tangential = spinStrength * influence * Math.min(1, dist / 14);

      // Low-level convergence toward storm updraft core
      const inflowStrength = (cell.maxDbz >= 55 ? 6.5 : 3.8) * influence * Math.min(1, dist / 10);

      // Storm cell translation momentum
      const cellHeadRad = ((cell.headingDeg - 90) * Math.PI) / 180;
      const cellSpeedMs = cell.speedKmh / 3.6;

      u += (dy / rSafe) * tangential - (dx / rSafe) * inflowStrength + Math.cos(cellHeadRad) * cellSpeedMs * 0.35 * influence;
      v += (-dx / rSafe) * tangential - (dy / rSafe) * inflowStrength + Math.sin(cellHeadRad) * cellSpeedMs * 0.35 * influence;
    }
  }

  // Assimilate nearest radar radial velocity gate within 14 km
  let inEcho = false;
  let nearestPtDist = 14;
  let nearestPtVel: number | null = null;
  let nearestPtAzRad = 0;

  const points = frame.points || [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const pRad = ((pt.azimuthDeg - 90) * Math.PI) / 180;
    const px = Math.cos(pRad) * pt.rangeKm;
    const py = Math.sin(pRad) * pt.rangeKm;
    const d = Math.hypot(xKm - px, yKm - py);
    if (d < nearestPtDist) {
      nearestPtDist = d;
      nearestPtVel = pt.velocityMs;
      nearestPtAzRad = pRad;
      if (pt.dbz >= 10) inEcho = true;
    }
  }

  if (nearestPtVel !== null) {
    const radialUx = Math.cos(nearestPtAzRad);
    const radialUy = Math.sin(nearestPtAzRad);
    const currentRadial = u * radialUx + v * radialUy;
    const blendWeight = 0.42 * (1 - nearestPtDist / 14);
    const deltaRadial = (nearestPtVel - currentRadial) * blendWeight;
    u += radialUx * deltaRadial;
    v += radialUy * deltaRadial;
  }

  const speedMs = Math.hypot(u, v);
  const speedKmh = Math.round(speedMs * 3.6);
  const speedKt = Math.round(speedMs * 1.94384);

  let toDeg = Math.round((Math.atan2(u, -v) * 180) / Math.PI);
  if (toDeg < 0) toDeg += 360;
  const fromDeg = (toDeg + 180) % 360;

  return {
    xKm,
    yKm,
    uMs: u,
    vMs: v,
    speedMs: Math.round(speedMs * 10) / 10,
    speedKmh,
    speedKt,
    fromDeg,
    toDeg,
    inEcho,
  };
}

export function generateRadarWindField(
  frame: RadarSweepFrame,
  baseWindSpeedKmh: number,
  baseWindFromDeg: number,
  elevationDeg: number,
  gridSpacingKm = 34
): WindVectorPoint[] {
  const vectors: WindVectorPoint[] = [];
  const baseWindSpeedMs = Math.max(4.5, baseWindSpeedKmh / 3.6);
  const maxDomainKm = 232;

  for (let xKm = -204; xKm <= 204; xKm += gridSpacingKm) {
    for (let yKm = -204; yKm <= 204; yKm += gridSpacingKm) {
      const r = Math.hypot(xKm, yKm);
      if (r > maxDomainKm || r < 14) continue;
      vectors.push(
        sampleWindVectorAtPoint(
          xKm,
          yKm,
          frame,
          baseWindSpeedMs,
          baseWindFromDeg,
          elevationDeg
        )
      );
    }
  }

  return vectors;
}

export type VelocityShearFeatureType = 'TVS_ROTATION' | 'MESOCYCLONE' | 'MICROBURST';

export interface VelocityShearSignature {
  id: string;
  featureType: VelocityShearFeatureType;
  code: 'TVS' | 'MESO' | 'MB';
  label: string;
  sourceCellId: string;
  xKm: number;
  yKm: number;
  rangeKm: number;
  azimuthDeg: number;
  radiusKm: number;
  deltaVMs: number;
  deltaVKt: number;
  shearMagnitudeE3: number; // x10^-3 s^-1
  confidencePct: number;
  inboundPole: { xKm: number; yKm: number; velocityMs: number };
  outboundPole: { xKm: number; yKm: number; velocityMs: number };
  hazardSummary: string;
}

export interface RadialVelocityShearAnalysis {
  report: DopplerShearReport;
  signatures: VelocityShearSignature[];
  tvsCount: number;
  mesoCount: number;
  microburstCount: number;
  peakDeltaVKt: number;
  peakShearE3: number;
}

function calcShearAzimuthDeg(xKm: number, yKm: number): number {
  let az = Math.round((Math.atan2(xKm, -yKm) * 180) / Math.PI);
  if (az < 0) az += 360;
  return az;
}

/**
 * Analyzes Doppler radial velocity gates and storm cell kinematics to detect
 * Tornadic Vortex Signatures (TVS), Mesocyclone rotation couplets, and
 * Microburst divergent outflow zones.
 */
export function analyzeRadialVelocityShear(
  frame: RadarSweepFrame,
  elevationDeg: number
): RadialVelocityShearAnalysis {
  const report = computeDopplerShearAndWidth(frame, elevationDeg, 1.5, 5.2);
  const signatures: VelocityShearSignature[] = [];
  const cells = frame.stormCells || [];

  cells.forEach((cell, idx) => {
    const summary = report.cellSummaries.find((s) => s.cellId === cell.id);
    const cellRangeKm = Math.round(Math.hypot(cell.xKm, cell.yKm) * 10) / 10;
    const cellAzDeg = calcShearAzimuthDeg(cell.xKm, cell.yKm);
    const radUnit = (cellAzDeg - 90) * (Math.PI / 180);

    // Azimuthal unit vector (perpendicular to radar beam for cyclonic couplet separation)
    const perpX = -Math.sin(radUnit);
    const perpY = Math.cos(radUnit);
    // Radial unit vector (along radar beam for microburst inflow/outflow divergence)
    const radialX = Math.cos(radUnit);
    const radialY = Math.sin(radUnit);

    const isTvs = cell.mesoStatus.includes('TVS');
    const isMeso = cell.mesoStatus !== 'None';

    if (isTvs || isMeso || (summary && summary.azimuthalShearE3 >= 9.5)) {
      const coupletHalfSepKm = isTvs ? 6.5 : 8.8;
      const baseRotMs = isTvs ? 21 + (cell.maxDbz - 55) * 0.6 : 14 + (cell.maxDbz - 48) * 0.45;
      const clampedRotMs = Math.max(12, Math.min(34, baseRotMs));
      const deltaVMs = Math.round(clampedRotMs * 2 * 10) / 10;
      const deltaVKt = Math.round(deltaVMs * 1.94384);
      const shearMagnitudeE3 = summary
        ? Math.max(summary.azimuthalShearE3, isTvs ? 17.4 : 11.2)
        : isTvs
        ? 18.2
        : 11.6;

      signatures.push({
        id: `${isTvs ? 'TVS' : 'MESO'}-${cell.id}`,
        featureType: isTvs ? 'TVS_ROTATION' : 'MESOCYCLONE',
        code: isTvs ? 'TVS' : 'MESO',
        label: isTvs ? `Tornadic Rotation (${cell.id})` : `Mesocyclone Couplet (${cell.id})`,
        sourceCellId: cell.id,
        xKm: cell.xKm,
        yKm: cell.yKm,
        rangeKm: cellRangeKm,
        azimuthDeg: cellAzDeg,
        radiusKm: isTvs ? 8.5 : 13.5,
        deltaVMs,
        deltaVKt,
        shearMagnitudeE3: Math.round(shearMagnitudeE3 * 10) / 10,
        confidencePct: isTvs ? 94 : 86,
        inboundPole: {
          xKm: Number((cell.xKm - perpX * coupletHalfSepKm).toFixed(1)),
          yKm: Number((cell.yKm - perpY * coupletHalfSepKm).toFixed(1)),
          velocityMs: Number((-clampedRotMs).toFixed(1)),
        },
        outboundPole: {
          xKm: Number((cell.xKm + perpX * coupletHalfSepKm).toFixed(1)),
          yKm: Number((cell.yKm + perpY * coupletHalfSepKm).toFixed(1)),
          velocityMs: Number(clampedRotMs.toFixed(1)),
        },
        hazardSummary: isTvs
          ? `Gate-to-gate cyclonic couplet (${deltaVKt} kt ΔV) — Tornadic debris/vortex risk`
          : `Mid-level cyclonic rotation (${deltaVKt} kt ΔV) — Supercell updraft circulation`,
      });
    }

    // Evaluate microburst radial divergence along radar radial when core has high VIL or heavy precipitation reflectivity
    if (cell.maxDbz >= 52 || cell.vilKgM2 >= 36) {
      const mbScale = idx === 0 ? 0.28 : 0.72;
      const mbX = Math.round((cell.xKm * mbScale + (idx === 0 ? 5 : -4)) * 10) / 10;
      const mbY = Math.round((cell.yKm * mbScale + (idx === 0 ? -4 : 5)) * 10) / 10;
      const mbRangeKm = Math.round(Math.hypot(mbX, mbY) * 10) / 10;
      const mbAzDeg = calcShearAzimuthDeg(mbX, mbY);
      const divHalfSepKm = 5.2;
      const divHalfSpeedMs = Math.max(11, Math.min(25, 10 + (cell.maxDbz - 50) * 0.65 + (cell.vilKgM2 - 32) * 0.14));
      const deltaVMs = Math.round(divHalfSpeedMs * 2 * 10) / 10;
      const deltaVKt = Math.round(deltaVMs * 1.94384);
      const radialShearE3 = Math.round(((deltaVMs / (divHalfSepKm * 2)) * 10) * 10) / 10;

      signatures.push({
        id: `MB-${cell.id}`,
        featureType: 'MICROBURST',
        code: 'MB',
        label: `Microburst Divergence (${cell.id})`,
        sourceCellId: cell.id,
        xKm: mbX,
        yKm: mbY,
        rangeKm: mbRangeKm,
        azimuthDeg: mbAzDeg,
        radiusKm: 7.5,
        deltaVMs,
        deltaVKt,
        shearMagnitudeE3: Math.max(8.4, radialShearE3),
        confidencePct: Math.min(97, 81 + Math.round((cell.maxDbz - 52) * 1.2)),
        inboundPole: {
          xKm: Number((mbX - radialX * divHalfSepKm).toFixed(1)),
          yKm: Number((mbY - radialY * divHalfSepKm).toFixed(1)),
          velocityMs: Number((-divHalfSpeedMs).toFixed(1)),
        },
        outboundPole: {
          xKm: Number((mbX + radialX * divHalfSepKm).toFixed(1)),
          yKm: Number((mbY + radialY * divHalfSepKm).toFixed(1)),
          velocityMs: Number(divHalfSpeedMs.toFixed(1)),
        },
        hazardSummary: `Low-level divergent outflow (${deltaVKt} kt headwind/tailwind loss) — Downdraft microburst`,
      });
    }
  });

  const tvsCount = signatures.filter((s) => s.featureType === 'TVS_ROTATION').length;
  const mesoCount = signatures.filter((s) => s.featureType === 'MESOCYCLONE').length;
  const microburstCount = signatures.filter((s) => s.featureType === 'MICROBURST').length;
  const peakDeltaVKt = signatures.reduce((m, s) => Math.max(m, s.deltaVKt), 0);
  const peakShearE3 = Math.max(
    report.peakRadialShearE3,
    signatures.reduce((m, s) => Math.max(m, s.shearMagnitudeE3), 0)
  );

  return {
    report,
    signatures,
    tvsCount,
    mesoCount,
    microburstCount,
    peakDeltaVKt,
    peakShearE3: Math.round(peakShearE3 * 10) / 10,
  };
}

export function sampleRadialShearAtPoint(
  xKm: number,
  yKm: number,
  analysis: RadialVelocityShearAnalysis
): {
  shearE3: number;
  nearbySignature: VelocityShearSignature | null;
} {
  let nearestGateDist = 18;
  let shearE3 = 0;

  for (let i = 0; i < analysis.report.gates.length; i++) {
    const g = analysis.report.gates[i];
    const rad = ((g.point.azimuthDeg - 90) * Math.PI) / 180;
    const gx = Math.cos(rad) * g.point.rangeKm;
    const gy = Math.sin(rad) * g.point.rangeKm;
    const d = Math.hypot(xKm - gx, yKm - gy);
    if (d < nearestGateDist) {
      nearestGateDist = d;
      shearE3 = Math.abs(g.radialShearE3) >= g.azimuthalShearE3 ? g.radialShearE3 : g.azimuthalShearE3;
    }
  }

  let nearbySignature: VelocityShearSignature | null = null;
  let bestSigDist = 20;
  for (let i = 0; i < analysis.signatures.length; i++) {
    const sig = analysis.signatures[i];
    const d = Math.hypot(xKm - sig.xKm, yKm - sig.yKm);
    if (d <= Math.max(sig.radiusKm + 6, 14) && d < bestSigDist) {
      bestSigDist = d;
      nearbySignature = sig;
    }
  }

  if (nearbySignature && Math.abs(shearE3) < nearbySignature.shearMagnitudeE3 * 0.5) {
    shearE3 = nearbySignature.shearMagnitudeE3;
  }

  return {
    shearE3: Math.round(shearE3 * 10) / 10,
    nearbySignature,
  };
}

export interface HookEchoPolygon {
  id: string;
  cellId: string;
  severity: 'TORNADIC_HOOK' | 'SUPERCELL_HOOK' | 'SEVERE_CORE';
  label: string;
  centerXKm: number;
  centerYKm: number;
  rangeKm: number;
  azimuthDeg: number;
  maxDbz: number;
  mesoStatus: StormCell['mesoStatus'];
  polygonPointsKm: Array<{ xKm: number; yKm: number }>;
  inflowNotchKm: { xKm: number; yKm: number };
  inflowVectorEndKm: { xKm: number; yKm: number };
  hookTipKm: { xKm: number; yKm: number };
}

/**
 * Generates oriented supercell hook-echo and bounded weak-echo inflow-notch polygons
 * around intense/rotating convective storm cells for PPI polygon highlighting.
 */
export function detectHookEchoPolygons(
  frame: RadarSweepFrame,
  blendAlpha = 0,
  nextFrame?: RadarSweepFrame,
  elevationDeg = 0.5
): HookEchoPolygon[] {
  const cells = frame.stormCells || [];
  const polygons: HookEchoPolygon[] = [];

  cells.forEach((cell) => {
    const target =
      blendAlpha > 0.02 && nextFrame
        ? nextFrame.stormCells.find((c) => c.id === cell.id)
        : undefined;

    const cx = target ? cell.xKm + (target.xKm - cell.xKm) * blendAlpha : cell.xKm;
    const cy = target ? cell.yKm + (target.yKm - cell.yKm) * blendAlpha : cell.yKm;
    const maxDbz = target
      ? Math.round(cell.maxDbz + (target.maxDbz - cell.maxDbz) * blendAlpha)
      : cell.maxDbz;

    const isTvs = cell.mesoStatus.includes('TVS');
    const isMeso = cell.mesoStatus !== 'None';
    const qualifies = maxDbz >= 48 || isMeso || cell.severeHailProbPercent >= 25;
    if (!qualifies) return;

    // Slight beam-altitude shrinkage at higher VCP elevations
    const altScale = Math.max(0.72, 1 - Math.max(0, elevationDeg - 2.4) * 0.028);
    const scaleRadius = (isTvs ? 17.5 : isMeso ? 15.2 : 12.6) * altScale;

    // Orientation basis aligned to cell heading:
    // Forward vector along storm motion; Right-flank perpendicular vector (inflow side)
    const headRad = ((cell.headingDeg - 90) * Math.PI) / 180;
    const fwdX = Math.cos(headRad);
    const fwdY = Math.sin(headRad);
    const rightX = -fwdY;
    const rightY = fwdX;

    const toRadarKm = (f: number, r: number) => ({
      xKm: Number((cx + fwdX * f * scaleRadius + rightX * r * scaleRadius).toFixed(2)),
      yKm: Number((cy + fwdY * f * scaleRadius + rightY * r * scaleRadius).toFixed(2)),
    });

    // Classic curved supercell hook-echo appendage & forward-flank notch contour
    // Follows forward-flank core -> left flank -> rear flank -> curling southward/eastward hook tip -> WER inflow notch
    const localContour: Array<[number, number]> = [
      [1.15, -0.15], // Forward-flank core tip
      [0.85, -0.78], // Left-forward flank
      [0.18, -0.92], // Left-flank precipitation shield
      [-0.55, -0.68], // Rear-left flank
      [-1.08, -0.18], // Rear-flank downdraft (RFD) waist
      [-1.32, 0.42], // Outer RFD curve
      [-1.02, 0.96], // Hook appendage elbow
      [-0.54, 1.08], // Curling hook tip (wraps inflow notch)
      [-0.36, 0.72], // Inner hook curl
      [-0.64, 0.34], // Bounded weak-echo inflow notch apex
      [-0.22, 0.14], // Tight updraft mesocyclone wall
      [0.24, 0.42], // Forward-right inflow edge
      [0.78, 0.36], // Right-forward flank notch boundary
    ];

    const polygonPointsKm = localContour.map(([f, r]) => toRadarKm(f, r));
    const inflowNotchKm = toRadarKm(-0.42, 0.56);
    const inflowVectorEndKm = toRadarKm(-0.78, 1.28);
    const hookTipKm = toRadarKm(-0.54, 1.08);

    const rangeKm = Math.round(Math.hypot(cx, cy) * 10) / 10;
    let az = Math.round((Math.atan2(cx, -cy) * 180) / Math.PI);
    if (az < 0) az += 360;

    const severity: HookEchoPolygon['severity'] = isTvs
      ? 'TORNADIC_HOOK'
      : isMeso || maxDbz >= 56
      ? 'SUPERCELL_HOOK'
      : 'SEVERE_CORE';

    polygons.push({
      id: `HOOK-${cell.id}`,
      cellId: cell.id,
      severity,
      label: isTvs
        ? `HOOK ECHO · TVS (${cell.id})`
        : isMeso
        ? `HOOK ECHO · MESO (${cell.id})`
        : `SEVERE HOOK (${cell.id})`,
      centerXKm: Number(cx.toFixed(1)),
      centerYKm: Number(cy.toFixed(1)),
      rangeKm,
      azimuthDeg: az,
      maxDbz,
      mesoStatus: cell.mesoStatus,
      polygonPointsKm,
      inflowNotchKm,
      inflowVectorEndKm,
      hookTipKm,
    });
  });

  return polygons;
}


