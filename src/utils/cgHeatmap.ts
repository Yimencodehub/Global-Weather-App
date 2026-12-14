import { RadarSweepFrame, WeatherStation } from '../types/weather';
import { analyzeLightningTelemetry, LightningStrike } from './lightningTelemetry';

export type CgHeatmapWindow = '15m' | '1h' | '3h' | '6h';
export type CgGridResolutionKm = 10 | 20 | 30;

export interface CgSpatialGridCell {
  gx: number;
  gy: number;
  xKm: number; // cell center X in km (-250..+250)
  yKm: number; // cell center Y in km (-250..+250)
  cgCount: number;
  posCgCount: number;
  densityPer100Km2: number;
  normalizedIntensity: number; // 0..1 calibrated intensity
  peakCurrentKa: number;
}

export interface CgSpatialHeatmapReport {
  resolutionKm: CgGridResolutionKm;
  windowLabel: CgHeatmapWindow;
  domainHalfKm: number;
  cells: CgSpatialGridCell[];
  cellMap: Map<string, CgSpatialGridCell>;
  maxDensityPer100Km2: number;
  totalCumulativeCg: number;
  activeGridCellCount: number;
  hotspotCell: (CgSpatialGridCell & { rangeKm: number; azimuthDeg: number }) | null;
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 19.371 + 41.913) * 43758.5453;
  return x - Math.floor(x);
}

function calcAzimuthDeg(xKm: number, yKm: number): number {
  let az = Math.round((Math.atan2(xKm, -yKm) * 180) / Math.PI);
  if (az < 0) az += 360;
  return az;
}

/**
 * Computes a cumulative Cloud-to-Ground (CG) lightning strike density heatmap over a Cartesian spatial grid
 * covering [-250 km, +250 km] using live CG flashes plus swept historical storm footprints for longer windows.
 */
export function computeCumulativeCgHeatmap(
  station: WeatherStation,
  frames: RadarSweepFrame[],
  currentFrameIdx: number,
  currentStrikes: LightningStrike[],
  resolutionKm: CgGridResolutionKm,
  windowMode: CgHeatmapWindow,
  liveTickSec: number
): CgSpatialHeatmapReport {
  const domainHalfKm = 250;
  const cellArea100Km2 = (resolutionKm * resolutionKm) / 100;
  const stationSeed = station.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  // Collect CG flashes anchored to active frame + historical trail footprints depending on windowMode
  const cgPoints: Array<{
    xKm: number;
    yKm: number;
    isPos: boolean;
    peakKa: number;
    weight: number;
  }> = [];

  currentStrikes.forEach((s) => {
    if (s.type === 'IC') return;
    cgPoints.push({
      xKm: s.xKm,
      yKm: s.yKm,
      isPos: s.type === 'POS_CG',
      peakKa: Math.abs(s.peakCurrentKa),
      weight: 1.0,
    });
  });

  // Extend cumulative spatial swath backwards along storm track vectors for 1h / 3h / 6h windows
  const extraSteps =
    windowMode === '15m' ? 0 : windowMode === '1h' ? 3 : windowMode === '3h' ? 8 : 14;

  if (extraSteps > 0) {
    const activeFrame = frames[currentFrameIdx] || frames[0];
    const baseObs = {
      conditionText: 'Thunderstorm',
    } as Parameters<typeof analyzeLightningTelemetry>[1];

    // Pull real earlier radar frames first
    for (let back = 1; back <= currentFrameIdx && back <= extraSteps; back++) {
      const histFrame = frames[currentFrameIdx - back];
      if (!histFrame) continue;
      const histReport = analyzeLightningTelemetry(station, baseObs, histFrame, liveTickSec);
      histReport.strikes.forEach((s) => {
        if (s.type === 'IC') return;
        cgPoints.push({
          xKm: s.xKm,
          yKm: s.yKm,
          isPos: s.type === 'POS_CG',
          peakKa: Math.abs(s.peakCurrentKa),
          weight: 0.85,
        });
      });
    }

    // Back-project cumulative storm tracks further upstream for multi-hour spatial grids
    const activeCells = activeFrame?.stormCells || [];
    for (let step = 1; step <= extraSteps; step++) {
      const hoursBack = step * (windowMode === '1h' ? 0.25 : windowMode === '3h' ? 0.32 : 0.4);
      activeCells.forEach((cell, cellIdx) => {
        const headingRad = (cell.headingDeg - 90) * (Math.PI / 180);
        const backDistKm = cell.speedKmh * hoursBack;
        const cxKm = cell.xKm - Math.cos(headingRad) * backDistKm;
        const cyKm = cell.yKm - Math.sin(headingRad) * backDistKm;
        if (Math.hypot(cxKm, cyKm) > domainHalfKm + 25) return;

        const strokesInStep = Math.max(4, Math.round((cell.maxDbz - 36) * 0.36));
        for (let k = 0; k < strokesInStep; k++) {
          const seed = stationSeed * 41 + step * 131 + cellIdx * 79 + k * 19;
          const r1 = deterministicHash(seed + 1);
          const r2 = deterministicHash(seed + 2);
          const r3 = deterministicHash(seed + 3);
          const ang = r1 * Math.PI * 2;
          const dist = 2 + r2 * 16;
          cgPoints.push({
            xKm: cxKm + Math.cos(ang) * dist,
            yKm: cyKm + Math.sin(ang) * dist,
            isPos: r3 > 0.84,
            peakKa: 24 + r3 * 68,
            weight: Math.max(0.45, 1 - step * 0.03),
          });
        }
      });
    }
  }

  // Accumulate strikes onto spatial grid with subtle Gaussian kernel splatting across immediate neighbor cells
  const gridBuckets = new Map<
    string,
    { gx: number; gy: number; xKm: number; yKm: number; cgSum: number; posSum: number; maxKa: number }
  >();

  const sigmaKm = resolutionKm * 0.72;
  const twoSigmaSq = 2 * sigmaKm * sigmaKm;

  const ensureBucket = (gx: number, gy: number) => {
    const key = `${gx},${gy}`;
    let existing = gridBuckets.get(key);
    if (!existing) {
      const xKm = (gx + 0.5) * resolutionKm;
      const yKm = (gy + 0.5) * resolutionKm;
      existing = { gx, gy, xKm, yKm, cgSum: 0, posSum: 0, maxKa: 0 };
      gridBuckets.set(key, existing);
    }
    return existing;
  };

  cgPoints.forEach((pt) => {
    if (Math.hypot(pt.xKm, pt.yKm) > domainHalfKm + resolutionKm) return;
    const centerGx = Math.floor(pt.xKm / resolutionKm);
    const centerGy = Math.floor(pt.yKm / resolutionKm);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const gx = centerGx + dx;
        const gy = centerGy + dy;
        const cellCenterX = (gx + 0.5) * resolutionKm;
        const cellCenterY = (gy + 0.5) * resolutionKm;
        if (Math.hypot(cellCenterX, cellCenterY) > domainHalfKm + resolutionKm * 0.5) continue;

        const distSq =
          (pt.xKm - cellCenterX) * (pt.xKm - cellCenterX) +
          (pt.yKm - cellCenterY) * (pt.yKm - cellCenterY);
        const kernel = Math.exp(-distSq / twoSigmaSq);
        if (kernel < 0.08) continue;

        const bucket = ensureBucket(gx, gy);
        const contrib = pt.weight * kernel;
        bucket.cgSum += contrib;
        if (pt.isPos) bucket.posSum += contrib;
        if (dx === 0 && dy === 0 && pt.peakKa > bucket.maxKa) {
          bucket.maxKa = pt.peakKa;
        }
      }
    }
  });

  // Normalize intensity relative to window duration so severe cores stay vivid across 15m..6h
  const windowScale =
    windowMode === '15m' ? 4.2 : windowMode === '1h' ? 8.5 : windowMode === '3h' ? 14 : 20;

  const cells: CgSpatialGridCell[] = [];
  const cellMap = new Map<string, CgSpatialGridCell>();
  let maxDensityPer100Km2 = 0;
  let totalCumulativeCg = 0;

  gridBuckets.forEach((b, key) => {
    const cgCount = Math.round(b.cgSum * 10) / 10;
    if (cgCount < 0.15) return;

    const densityPer100Km2 = Number((b.cgSum / cellArea100Km2).toFixed(2));
    if (densityPer100Km2 > maxDensityPer100Km2) {
      maxDensityPer100Km2 = densityPer100Km2;
    }
    totalCumulativeCg += b.cgSum;

    const cell: CgSpatialGridCell = {
      gx: b.gx,
      gy: b.gy,
      xKm: b.xKm,
      yKm: b.yKm,
      cgCount: Number(cgCount.toFixed(1)),
      posCgCount: Number(b.posSum.toFixed(1)),
      densityPer100Km2,
      normalizedIntensity: Math.min(1, densityPer100Km2 / windowScale),
      peakCurrentKa: Number(b.maxKa.toFixed(1)),
    };
    cells.push(cell);
    cellMap.set(key, cell);
  });

  // Sort ascending so highest-density cells draw cleanly last
  cells.sort((a, b) => a.densityPer100Km2 - b.densityPer100Km2);

  const top = cells.length > 0 ? cells[cells.length - 1] : null;
  const hotspotCell = top
    ? {
        ...top,
        rangeKm: Number(Math.hypot(top.xKm, top.yKm).toFixed(1)),
        azimuthDeg: calcAzimuthDeg(top.xKm, top.yKm),
      }
    : null;

  return {
    resolutionKm,
    windowLabel: windowMode,
    domainHalfKm,
    cells,
    cellMap,
    maxDensityPer100Km2: Number(maxDensityPer100Km2.toFixed(2)),
    totalCumulativeCg: Math.round(cgPoints.length),
    activeGridCellCount: cells.length,
    hotspotCell,
  };
}

/**
 * Samples RGBA fill color for a spatial CG heatmap grid cell based on normalized cumulative density (0..1).
 */
export function getCgHeatmapCellColor(intensity: number, opacity: number): string {
  const t = Math.min(1, Math.max(0, intensity));
  let r = 56;
  let g = 189;
  let b = 248;

  if (t < 0.28) {
    const k = t / 0.28;
    r = Math.round(30 + k * (16 - 30));
    g = Math.round(64 + k * (185 - 64));
    b = Math.round(175 + k * (129 - 175));
  } else if (t < 0.56) {
    const k = (t - 0.28) / 0.28;
    r = Math.round(16 + k * (250 - 16));
    g = Math.round(185 + k * (204 - 185));
    b = Math.round(129 + k * (21 - 129));
  } else if (t < 0.82) {
    const k = (t - 0.56) / 0.26;
    r = Math.round(250 + k * (244 - 250));
    g = Math.round(204 + k * (63 - 204));
    b = Math.round(21 + k * (94 - 21));
  } else {
    const k = (t - 0.82) / 0.18;
    r = Math.round(244 + k * (245 - 244));
    g = Math.round(63 + k * (178 - 63));
    b = Math.round(94 + k * (255 - 94));
  }

  const alpha = Math.min(0.95, opacity * (0.28 + t * 0.72));
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

/**
 * Looks up cumulative CG strike density at a cursor coordinate (xKm, yKm) in the spatial grid.
 */
export function sampleCgHeatmapAtKm(
  report: CgSpatialHeatmapReport,
  xKm: number,
  yKm: number
): CgSpatialGridCell | null {
  const gx = Math.floor(xKm / report.resolutionKm);
  const gy = Math.floor(yKm / report.resolutionKm);
  return report.cellMap.get(`${gx},${gy}`) || null;
}
