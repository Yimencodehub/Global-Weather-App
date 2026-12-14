import { CurrentObservation, RadarSweepFrame, WeatherStation } from '../types/weather';

export type SatellitePlatform = 'GOES' | 'HIMAWARI' | 'METEOSAT';

export type SatelliteBand = 'IR_108' | 'WV_062' | 'VIS_064';

export interface ConvectiveCloudTopCell {
  cellId: string;
  xKm: number;
  yKm: number;
  cloudTopBtC: number;
  tropopauseDeltaC: number;
  overshootingTop: boolean;
  anvilLengthKm: number;
}

export interface SatelliteSnapshot {
  platform: SatellitePlatform;
  platformName: string;
  subSatelliteLon: string;
  band: SatelliteBand;
  bandLabel: string;
  wavelengthUm: string;
  scanCadenceMin: number;
  scanAgeMin: number;
  gridSize: number;
  domainKm: number;
  grid: Float32Array;
  coldestTopC: number;
  warmestClearC: number;
  overshootingAreaKm2: number;
  anvilShieldAreaKm2: number;
  dryIntrusionPct: number;
  cellTops: ConvectiveCloudTopCell[];
}

export function getPlatformMeta(
  station: WeatherStation,
  requestedPlatform?: SatellitePlatform
): { platform: SatellitePlatform; platformName: string; subSatelliteLon: string; scanCadenceMin: number } {
  if (requestedPlatform === 'HIMAWARI') {
    return { platform: 'HIMAWARI', platformName: 'Himawari-9 (AHI)', subSatelliteLon: '140.7°E', scanCadenceMin: 10 };
  }
  if (requestedPlatform === 'GOES') {
    if (station.lon <= -105) {
      return { platform: 'GOES', platformName: 'GOES-18 (GOES-West ABI)', subSatelliteLon: '137.2°W', scanCadenceMin: 5 };
    }
    return { platform: 'GOES', platformName: 'GOES-16 (GOES-East ABI)', subSatelliteLon: '75.2°W', scanCadenceMin: 5 };
  }
  if (requestedPlatform === 'METEOSAT') {
    return { platform: 'METEOSAT', platformName: 'Meteosat-12 (MTG-I1 FCI)', subSatelliteLon: '0.0°', scanCadenceMin: 10 };
  }

  // Auto-detect best geostationary orbital platform based on station longitude:
  // Western Pacific, East Asia & Oceania (>= 60°E or <= -170°W): Himawari-9
  if (station.lon >= 60 || station.lon <= -170) {
    return { platform: 'HIMAWARI', platformName: 'Himawari-9 (AHI)', subSatelliteLon: '140.7°E', scanCadenceMin: 10 };
  }
  // Americas (-170°W to -30°W): NOAA GOES-16/18
  if (station.lon <= -30) {
    if (station.lon <= -105) {
      return { platform: 'GOES', platformName: 'GOES-18 (GOES-West ABI)', subSatelliteLon: '137.2°W', scanCadenceMin: 5 };
    }
    return { platform: 'GOES', platformName: 'GOES-16 (GOES-East ABI)', subSatelliteLon: '75.2°W', scanCadenceMin: 5 };
  }
  // Europe, Africa, Middle East: Meteosat-12
  return { platform: 'METEOSAT', platformName: 'Meteosat-12 (MTG-I1 FCI)', subSatelliteLon: '0.0°', scanCadenceMin: 10 };
}

export function generateSatelliteSnapshot(
  station: WeatherStation,
  observation: CurrentObservation,
  frame: RadarSweepFrame,
  frameIdx: number,
  totalFrames: number,
  band: SatelliteBand,
  targetPlatform?: SatellitePlatform
): SatelliteSnapshot {
  const gridSize = 64;
  const domainKm = 250;
  const grid = new Float32Array(gridSize * gridSize);
  const { platform, platformName, subSatelliteLon, scanCadenceMin } = getPlatformMeta(station, targetPlatform);

  // Tropopause temperature roughly -62C to -70C depending on latitude
  const latFactor = Math.min(1, Math.abs(station.lat) / 60);
  const tropopauseTempC = -69 + latFactor * 11;
  const clearSurfaceC = Math.min(26, Math.max(4, observation.temperatureC - 3));
  const wvBackgroundC = -30 - latFactor * 4;

  // Deterministic synoptic anvil steering direction (upper-level 250 hPa shear toward ENE/NE)
  const upperShearDeg = 72;
  const upperShearRad = (upperShearDeg - 90) * (Math.PI / 180);
  const ux = Math.cos(upperShearRad);
  const uy = Math.sin(upperShearRad);
  const px = -uy;
  const py = ux;

  // Compute cloud-top stats per SCIT storm cell
  const cellTops: ConvectiveCloudTopCell[] = frame.stormCells.map((cell) => {
    const topsFactor = Math.min(1.15, Math.max(0.55, cell.topsKft / 52));
    const dbzPenalty = Math.max(0, cell.maxDbz - 45) * 0.65;
    const tvsBoost = cell.mesoStatus.includes('TVS') ? 6.5 : cell.mesoStatus !== 'None' ? 3.2 : 0;
    const cloudTopBtC = Number(
      Math.max(-79.5, tropopauseTempC * 0.72 * topsFactor - dbzPenalty - tvsBoost).toFixed(1)
    );
    const tropopauseDeltaC = Number((cloudTopBtC - tropopauseTempC).toFixed(1));
    const overshootingTop = cloudTopBtC <= -63.0;
    const anvilLengthKm = Math.round(75 + cell.maxDbz * 1.15);
    return {
      cellId: cell.id,
      xKm: cell.xKm,
      yKm: cell.yKm,
      cloudTopBtC,
      tropopauseDeltaC,
      overshootingTop,
      anvilLengthKm,
    };
  });

  let coldestTopC = 99;
  let warmestClearC = -99;
  let overshootingCellsCount = 0;
  let anvilCellsCount = 0;
  let dryCellsCount = 0;

  const cellKm = (domainKm * 2) / gridSize;
  const cellAreaKm2 = cellKm * cellKm;
  const framePhase = frameIdx * 0.28;

  for (let row = 0; row < gridSize; row++) {
    const yKm = -domainKm + ((row + 0.5) / gridSize) * (domainKm * 2);
    for (let col = 0; col < gridSize; col++) {
      const xKm = -domainKm + ((col + 0.5) / gridSize) * (domainKm * 2);

      // Base synoptic cloud deck / water vapor wave pattern
      const waveA = Math.sin((xKm * 0.017 + yKm * 0.012) - framePhase);
      const waveB = Math.cos((xKm * 0.011 - yKm * 0.019) + framePhase * 0.7);
      const synopticMix = 0.5 + 0.28 * waveA + 0.22 * waveB;

      let btC =
        band === 'IR_108'
          ? clearSurfaceC - Math.max(0, synopticMix - 0.35) * 32 - observation.cloudCoverPercent * 0.12
          : wvBackgroundC - synopticMix * 16 + (waveA > 0.3 ? (waveA - 0.3) * 14 : 0);

      // Add dry intrusion corridor southwest of active convection for WV 6.2 um
      if (band === 'WV_062') {
        const dryAxis = (xKm + 65) * 0.72 + (yKm - 55) * 0.68;
        const dryBand = Math.exp(-(dryAxis * dryAxis) / (2 * 48 * 48));
        btC += dryBand * 16.5;
      }

      // Superimpose downwind anvil plumes & overshooting convective tops for every SCIT cell
      for (let i = 0; i < frame.stormCells.length; i++) {
        const cell = frame.stormCells[i];
        const topMeta = cellTops[i];
        const dx = xKm - cell.xKm;
        const dy = yKm - cell.yKm;

        // Project onto downwind anvil axis
        const along = dx * ux + dy * uy;
        const cross = dx * px + dy * py;

        // Asymmetric anvil: tight upwind edge (-28 km), broad fanned downwind cirrus shield (+140 km)
        const sigmaAlong = along >= 0 ? topMeta.anvilLengthKm * 0.58 : 24;
        const fanWidth = 22 + Math.max(0, along) * 0.28;
        const anvilNorm = (along * along) / (2 * sigmaAlong * sigmaAlong) + (cross * cross) / (2 * fanWidth * fanWidth);
        const anvilWeight = Math.exp(-anvilNorm);

        // Tight overshooting dome near updraft core
        const coreDistSq = dx * dx + dy * dy;
        const coreWeight = Math.exp(-coreDistSq / (2 * 14 * 14));

        const anvilTemp = band === 'IR_108' ? -44 - (cell.maxDbz - 45) * 0.42 : -49 - (cell.maxDbz - 45) * 0.35;
        const coreTemp = topMeta.cloudTopBtC;

        const plumeBt =
          anvilWeight > 0.04
            ? clearSurfaceC * (1 - anvilWeight) + anvilTemp * anvilWeight
            : btC;

        if (anvilWeight > 0.04) {
          btC = Math.min(btC, plumeBt);
        }
        if (coreWeight > 0.06) {
          const blendedCore = btC * (1 - coreWeight) + coreTemp * coreWeight;
          btC = Math.min(btC, blendedCore);
        }
      }

      const clamped = Number(Math.max(-81, Math.min(28, btC)).toFixed(1));
      grid[row * gridSize + col] = clamped;

      if (clamped < coldestTopC) coldestTopC = clamped;
      if (clamped > warmestClearC) warmestClearC = clamped;
      if (clamped <= -63.0) overshootingCellsCount += 1;
      if (clamped <= -36.0) anvilCellsCount += 1;
      if (clamped >= -26.0) dryCellsCount += 1;
    }
  }

  const scanAgeMin = Math.max(2, (totalFrames - 1 - frameIdx) * (scanCadenceMin || 5) + 2);

  const bandLabel =
    band === 'IR_108'
      ? platform === 'GOES'
        ? 'GOES ABI Ch 13 · 10.3 µm Clean Longwave IR'
        : platform === 'HIMAWARI'
        ? 'Himawari-9 AHI Band 13 · 10.4 µm Clean IR'
        : 'Meteosat FCI IR 10.8 · Cloud Top Brightness Temp'
      : band === 'WV_062'
      ? platform === 'GOES'
        ? 'GOES ABI Ch 08 · 6.2 µm Upper-Tropospheric Vapor'
        : platform === 'HIMAWARI'
        ? 'Himawari-9 AHI Band 08 · 6.2 µm Upper Water Vapor'
        : 'Meteosat FCI WV 6.2 · Mid/Upper Water Vapor'
      : platform === 'GOES'
      ? 'GOES ABI Ch 02 · 0.64 µm Red High-Res Visible'
      : platform === 'HIMAWARI'
      ? 'Himawari-9 AHI Band 03 · 0.64 µm Red Visible'
      : 'Meteosat FCI HRV · 0.6 µm High-Resolution Visible';

  const wavelengthUm =
    band === 'IR_108'
      ? platform === 'GOES'
        ? '10.3 µm (Ch 13)'
        : platform === 'HIMAWARI'
        ? '10.4 µm (AHI B13)'
        : '10.8 µm (FCI 10.8)'
      : band === 'WV_062'
      ? platform === 'GOES'
        ? '6.2 µm (Ch 08)'
        : platform === 'HIMAWARI'
        ? '6.2 µm (AHI B08)'
        : '6.2 µm (FCI 6.2)'
      : platform === 'GOES'
      ? '0.64 µm (Ch 02)'
      : platform === 'HIMAWARI'
      ? '0.64 µm (AHI B03)'
      : '0.6 µm (FCI HRV)';

  return {
    platform,
    platformName,
    subSatelliteLon,
    band,
    bandLabel,
    wavelengthUm,
    scanCadenceMin,
    scanAgeMin,
    gridSize,
    domainKm,
    grid,
    coldestTopC: Number(coldestTopC.toFixed(1)),
    warmestClearC: Number(warmestClearC.toFixed(1)),
    overshootingAreaKm2: Math.round(overshootingCellsCount * cellAreaKm2),
    anvilShieldAreaKm2: Math.round(anvilCellsCount * cellAreaKm2),
    dryIntrusionPct: Math.round((dryCellsCount / (gridSize * gridSize)) * 100),
    cellTops,
  };
}

/**
 * Returns RGBA tuple [0..255] for Dvorak/NHC Infrared, EUMETSAT Water Vapor, or High-Resolution Visible reflectance.
 */
export function getSatelliteColorRgba(btC: number, band: SatelliteBand): [number, number, number, number] {
  if (band === 'VIS_064') {
    // Visible channel: colder cloud tops (-75C to -10C) represent thick optical depth & high albedo (0.7-1.0)
    if (btC > 2) {
      // Clear land/ocean: very low visible reflectance
      return [15, 23, 42, 0];
    }
    const albedo = Math.min(1, Math.max(0, (-btC) / 70));
    const lum = Math.round(180 + albedo * 75);
    const alpha = Math.round(40 + Math.pow(albedo, 0.75) * 195);
    return [lum - 5, lum, Math.min(255, lum + 10), alpha];
  }

  if (band === 'IR_108') {
    if (btC > -8) {
      return [15, 23, 42, 0];
    }
    if (btC > -22) {
      const t = (-8 - btC) / 14;
      return [100, 116, 139, Math.round(45 + t * 85)];
    }
    if (btC > -36) {
      const t = (-22 - btC) / 14;
      return [
        Math.round(56 - t * 19),
        Math.round(189 - t * 90),
        Math.round(248 - t * 13),
        Math.round(135 + t * 40),
      ];
    }
    if (btC > -48) {
      const t = (-36 - btC) / 12;
      return [
        Math.round(16 + t * 234),
        Math.round(185 + t * 20),
        Math.round(129 - t * 108),
        Math.round(180 + t * 20),
      ];
    }
    if (btC > -58) {
      const t = (-48 - btC) / 10;
      return [
        Math.round(250 - t * 11),
        Math.round(204 - t * 136),
        Math.round(21 + t * 47),
        Math.round(205 + t * 20),
      ];
    }
    if (btC > -67) {
      const t = (-58 - btC) / 9;
      return [
        Math.round(239 - t * 22),
        Math.round(68 + t * 2),
        Math.round(68 + t * 171),
        Math.round(225 + t * 20),
      ];
    }
    // Deepest overshooting tops (< -67C): bright violet-white core
    const t = Math.min(1, (-67 - btC) / 11);
    return [
      Math.round(217 + t * 38),
      Math.round(70 + t * 185),
      Math.round(239 + t * 16),
      245,
    ];
  }

  // WV 6.2 µm Upper-Tropospheric Water Vapor color curve
  if (btC > -20) {
    // Strong dry intrusion / tropopause fold
    return [180, 83, 9, 175];
  }
  if (btC > -30) {
    const t = (-20 - btC) / 10;
    return [
      Math.round(217 - t * 140),
      Math.round(119 - t * 30),
      Math.round(20 + t * 85),
      Math.round(145 - t * 30),
    ];
  }
  if (btC > -42) {
    const t = (-30 - btC) / 12;
    return [
      Math.round(51 - t * 49),
      Math.round(65 + t * 75),
      Math.round(105 + t * 115),
      Math.round(120 + t * 45),
    ];
  }
  if (btC > -56) {
    const t = (-42 - btC) / 14;
    return [
      Math.round(14 + t * 30),
      Math.round(165 + t * 55),
      Math.round(233 + t * 10),
      Math.round(170 + t * 40),
    ];
  }
  const t = Math.min(1, (-56 - btC) / 18);
  return [
    Math.round(186 + t * 69),
    Math.round(230 + t * 25),
    255,
    Math.round(215 + t * 35),
  ];
}

export function buildSatelliteCanvas(snapshot: SatelliteSnapshot): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const offscreen = document.createElement('canvas');
  offscreen.width = snapshot.gridSize;
  offscreen.height = snapshot.gridSize;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(snapshot.gridSize, snapshot.gridSize);
  const data = img.data;
  for (let i = 0; i < snapshot.grid.length; i++) {
    const [r, g, b, a] = getSatelliteColorRgba(snapshot.grid[i], snapshot.band);
    const offset = i * 4;
    data[offset] = r;
    data[offset + 1] = g;
    data[offset + 2] = b;
    data[offset + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  return offscreen;
}

export function sampleSatelliteBrightnessTempC(
  snapshot: SatelliteSnapshot,
  xKm: number,
  yKm: number
): number {
  const normX = (xKm + snapshot.domainKm) / (snapshot.domainKm * 2);
  const normY = (yKm + snapshot.domainKm) / (snapshot.domainKm * 2);
  const col = Math.max(0, Math.min(snapshot.gridSize - 1, Math.floor(normX * snapshot.gridSize)));
  const row = Math.max(0, Math.min(snapshot.gridSize - 1, Math.floor(normY * snapshot.gridSize)));
  return snapshot.grid[row * snapshot.gridSize + col];
}
