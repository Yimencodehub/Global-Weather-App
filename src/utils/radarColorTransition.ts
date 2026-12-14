export type RadarPaletteMode =
  | 'nexrad'
  | 'enhanced'
  | 'nws_hd'
  | 'hail_highlight'
  | 'viridis'
  | 'monochrome';

export type VelocityPaletteMode =
  | 'nws_classic'
  | 'teal_orange'
  | 'storm_relative'
  | 'violet_alias'
  | 'monochrome';

export interface RadarPaletteOption {
  id: RadarPaletteMode;
  label: string;
  shortLabel: string;
  description: string;
  gradientCss: string;
}

export interface VelocityPaletteOption {
  id: VelocityPaletteMode;
  label: string;
  shortLabel: string;
  description: string;
  gradientCss: string;
}

export interface RadarColorTableOptions {
  minDbzCutoff?: number;
  dbzGainOffset?: number;
  discreteSteps?: boolean;
  severeCoreThresholdDbz?: number;
  severeCoreHighlight?: boolean;
  velocityPalette?: VelocityPaletteMode;
  nyquistMaxMs?: number;
  zeroIsodopHighlight?: boolean;
}

export const RADAR_PALETTE_OPTIONS: RadarPaletteOption[] = [
  {
    id: 'nexrad',
    label: 'NEXRAD (Standard NWS)',
    shortLabel: 'NEXRAD',
    description: 'Classic WSR-88D NWS reflectivity ramp',
    gradientCss:
      'linear-gradient(90deg, #04e9e7 0%, #019ff4 14%, #0300f4 26%, #02fd02 38%, #008e00 50%, #fdf802 62%, #fd9500 72%, #fd0000 84%, #f800fd 94%, #ffffff 100%)',
  },
  {
    id: 'enhanced',
    label: 'Enhanced (Dual-Pol High-Contrast)',
    shortLabel: 'Enhanced',
    description: 'High-contrast cyan-crimson convective scale',
    gradientCss:
      'linear-gradient(90deg, #00f0ff 0%, #0033ff 18%, #00ff66 34%, #ffee00 50%, #ff5500 66%, #ff0033 82%, #cc00ff 92%, #ffffff 100%)',
  },
  {
    id: 'nws_hd',
    label: 'NWS HD-16 (Level-II Scientific)',
    shortLabel: 'NWS HD',
    description: 'Smooth 16-bit Level-II analytical spectrum',
    gradientCss:
      'linear-gradient(90deg, #38bdf8 0%, #2563eb 18%, #10b981 36%, #84cc16 48%, #facc15 62%, #f97316 74%, #dc2626 86%, #d946ef 94%, #f8fafc 100%)',
  },
  {
    id: 'hail_highlight',
    label: 'Hail Core (50+ dBZ Focus)',
    shortLabel: 'Hail Core',
    description: 'Suppresses stratiform rain to isolate 50+ dBZ cores',
    gradientCss:
      'linear-gradient(90deg, #1e293b 0%, #334155 24%, #475569 44%, #facc15 58%, #f97316 68%, #ef4444 79%, #f43f5e 88%, #e879f9 95%, #ffffff 100%)',
  },
  {
    id: 'viridis',
    label: 'Viridis (Perceptual Uniform)',
    shortLabel: 'Viridis',
    description: 'Perceptually uniform scientific & colorblind-safe ramp',
    gradientCss:
      'linear-gradient(90deg, #440154 0%, #414487 22%, #2a788e 44%, #22a884 64%, #7ad151 82%, #fde725 100%)',
  },
  {
    id: 'monochrome',
    label: 'Monochrome (Phosphor Grayscale)',
    shortLabel: 'Mono',
    description: 'High-clarity CRT phosphor monochrome scale',
    gradientCss:
      'linear-gradient(90deg, #334155 0%, #475569 18%, #64748b 34%, #94a3b8 52%, #cbd5e1 68%, #e2e8f0 84%, #ffffff 100%)',
  },
];

export const VELOCITY_PALETTE_OPTIONS: VelocityPaletteOption[] = [
  {
    id: 'nws_classic',
    label: 'NWS Classic (Green–Red)',
    shortLabel: 'NWS G/R',
    description: 'Standard WSR-88D Base Velocity (Emerald inbound · Crimson outbound)',
    gradientCss:
      'linear-gradient(90deg, #00e5ff 0%, #00c853 20%, #1b5e20 42%, #64748b 50%, #7f1d1d 58%, #ef4444 80%, #ff80ab 100%)',
  },
  {
    id: 'teal_orange',
    label: 'Teal–Amber Diverging',
    shortLabel: 'Teal/Amb',
    description: 'Colorblind-safe diverging teal inbound to amber-crimson outbound',
    gradientCss:
      'linear-gradient(90deg, #004d40 0%, #00897b 22%, #80cbc4 44%, #78909c 50%, #ffab91 58%, #e64a19 80%, #bf360c 100%)',
  },
  {
    id: 'storm_relative',
    label: 'Storm-Relative Couplet',
    shortLabel: 'SRM High',
    description: 'Ultra-sharp cyan-to-magenta couplet contrast for TVS / mesocyclones',
    gradientCss:
      'linear-gradient(90deg, #22d3ee 0%, #10b981 26%, #334155 48%, #475569 52%, #f43f5e 74%, #e879f9 100%)',
  },
  {
    id: 'violet_alias',
    label: 'NWS Nyquist Aliasing',
    shortLabel: 'Nyq Fold',
    description: 'Highlights extreme folding gates near ±Nyquist edges in violet',
    gradientCss:
      'linear-gradient(90deg, #a855f7 0%, #00e676 22%, #2e7d32 43%, #64748b 50%, #b91c1c 57%, #ff1744 78%, #d946ef 100%)',
  },
  {
    id: 'monochrome',
    label: 'Monochrome Velocity',
    shortLabel: 'Mono V',
    description: 'Dark-to-bright grayscale radial speed scale',
    gradientCss:
      'linear-gradient(90deg, #1e293b 0%, #475569 25%, #94a3b8 50%, #cbd5e1 75%, #ffffff 100%)',
  },
];

export interface RgbStop {
  value: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NEXRAD_DBZ_STOPS: RgbStop[] = [
  { value: 0, r: 4, g: 233, b: 231, a: 0 },
  { value: 5, r: 4, g: 233, b: 231, a: 0.72 },
  { value: 12, r: 1, g: 159, b: 244, a: 0.85 },
  { value: 20, r: 3, g: 0, b: 244, a: 0.9 },
  { value: 26, r: 2, g: 253, b: 2, a: 0.92 },
  { value: 33, r: 1, g: 197, b: 1, a: 0.94 },
  { value: 38, r: 0, g: 142, b: 0, a: 0.96 },
  { value: 43, r: 253, g: 248, b: 2, a: 0.98 },
  { value: 48, r: 253, g: 149, b: 0, a: 1 },
  { value: 55, r: 253, g: 0, b: 0, a: 1 },
  { value: 62, r: 188, g: 0, b: 0, a: 1 },
  { value: 68, r: 248, g: 0, b: 253, a: 1 },
  { value: 75, r: 255, g: 255, b: 255, a: 1 },
];

const ENHANCED_DBZ_STOPS: RgbStop[] = [
  { value: 0, r: 0, g: 240, b: 255, a: 0 },
  { value: 5, r: 0, g: 240, b: 255, a: 0.78 },
  { value: 15, r: 0, g: 51, b: 255, a: 0.88 },
  { value: 25, r: 0, g: 255, b: 102, a: 0.93 },
  { value: 35, r: 255, g: 238, b: 0, a: 0.97 },
  { value: 45, r: 255, g: 85, b: 0, a: 1 },
  { value: 55, r: 255, g: 0, b: 51, a: 1 },
  { value: 65, r: 204, g: 0, b: 255, a: 1 },
  { value: 73, r: 255, g: 255, b: 255, a: 1 },
];

const NWS_HD_DBZ_STOPS: RgbStop[] = [
  { value: 0, r: 56, g: 189, b: 248, a: 0 },
  { value: 5, r: 56, g: 189, b: 248, a: 0.72 },
  { value: 14, r: 37, g: 99, b: 235, a: 0.85 },
  { value: 24, r: 16, g: 185, b: 129, a: 0.9 },
  { value: 34, r: 132, g: 204, b: 22, a: 0.94 },
  { value: 42, r: 250, g: 204, b: 21, a: 0.97 },
  { value: 50, r: 249, g: 115, b: 22, a: 1 },
  { value: 58, r: 220, g: 38, b: 38, a: 1 },
  { value: 66, r: 217, g: 70, b: 239, a: 1 },
  { value: 74, r: 248, g: 250, b: 252, a: 1 },
];

const HAIL_HIGHLIGHT_DBZ_STOPS: RgbStop[] = [
  { value: 0, r: 30, g: 41, b: 59, a: 0 },
  { value: 8, r: 51, g: 65, b: 85, a: 0.35 },
  { value: 22, r: 71, g: 85, b: 105, a: 0.45 },
  { value: 34, r: 100, g: 116, b: 139, a: 0.62 },
  { value: 42, r: 250, g: 204, b: 21, a: 0.94 },
  { value: 48, r: 249, g: 115, b: 22, a: 0.98 },
  { value: 54, r: 239, g: 68, b: 68, a: 1 },
  { value: 60, r: 244, g: 63, b: 94, a: 1 },
  { value: 66, r: 232, g: 121, b: 249, a: 1 },
  { value: 73, r: 255, g: 255, b: 255, a: 1 },
];

const VIRIDIS_DBZ_STOPS: RgbStop[] = [
  { value: 0, r: 68, g: 1, b: 84, a: 0 },
  { value: 6, r: 68, g: 1, b: 84, a: 0.72 },
  { value: 18, r: 65, g: 68, b: 135, a: 0.85 },
  { value: 30, r: 42, g: 120, b: 142, a: 0.92 },
  { value: 42, r: 34, g: 168, b: 132, a: 0.96 },
  { value: 54, r: 122, g: 209, b: 81, a: 0.99 },
  { value: 66, r: 253, g: 231, b: 37, a: 1 },
  { value: 75, r: 255, g: 251, b: 180, a: 1 },
];

const MONOCHROME_DBZ_STOPS: RgbStop[] = [
  { value: 0, r: 51, g: 65, b: 85, a: 0 },
  { value: 5, r: 71, g: 85, b: 105, a: 0.7 },
  { value: 15, r: 100, g: 116, b: 139, a: 0.82 },
  { value: 25, r: 148, g: 163, b: 184, a: 0.88 },
  { value: 35, r: 176, g: 190, b: 207, a: 0.93 },
  { value: 45, r: 203, g: 213, b: 225, a: 0.96 },
  { value: 55, r: 226, g: 232, b: 240, a: 1 },
  { value: 65, r: 241, g: 245, b: 249, a: 1 },
  { value: 73, r: 255, g: 255, b: 255, a: 1 },
];

const NWS_CLASSIC_VELOCITY_STOPS: RgbStop[] = [
  { value: -30, r: 0, g: 229, b: 255, a: 0.98 },
  { value: -20, r: 0, g: 200, b: 83, a: 0.95 },
  { value: -10, r: 46, g: 125, b: 50, a: 0.9 },
  { value: -2, r: 55, g: 90, b: 72, a: 0.78 },
  { value: 0, r: 100, g: 116, b: 139, a: 0.72 },
  { value: 2, r: 118, g: 58, b: 64, a: 0.78 },
  { value: 10, r: 185, g: 28, b: 28, a: 0.92 },
  { value: 20, r: 239, g: 68, b: 68, a: 0.96 },
  { value: 30, r: 255, g: 128, b: 171, a: 1 },
];

const VELOCITY_STOPS: RgbStop[] = [
  { value: -30, r: 0, g: 77, b: 64, a: 0.96 },
  { value: -20, r: 0, g: 137, b: 123, a: 0.94 },
  { value: -10, r: 77, g: 182, b: 172, a: 0.9 },
  { value: -2, r: 178, g: 223, b: 219, a: 0.82 },
  { value: 0, r: 120, g: 144, b: 156, a: 0.75 },
  { value: 4, r: 255, g: 204, b: 188, a: 0.85 },
  { value: 12, r: 255, g: 138, b: 101, a: 0.92 },
  { value: 22, r: 230, g: 74, b: 25, a: 0.96 },
  { value: 30, r: 191, g: 54, b: 12, a: 1 },
];

const STORM_RELATIVE_VELOCITY_STOPS: RgbStop[] = [
  { value: -30, r: 34, g: 211, b: 238, a: 1 },
  { value: -18, r: 16, g: 185, b: 129, a: 0.95 },
  { value: -6, r: 20, g: 83, b: 75, a: 0.82 },
  { value: 0, r: 51, g: 65, b: 85, a: 0.58 },
  { value: 6, r: 136, g: 19, b: 55, a: 0.84 },
  { value: 18, r: 244, g: 63, b: 94, a: 0.96 },
  { value: 30, r: 232, g: 121, b: 249, a: 1 },
];

const VIOLET_ALIAS_VELOCITY_STOPS: RgbStop[] = [
  { value: -30, r: 168, g: 85, b: 247, a: 1 },
  { value: -23, r: 0, g: 230, b: 118, a: 0.96 },
  { value: -12, r: 46, g: 125, b: 50, a: 0.9 },
  { value: -2, r: 71, g: 85, b: 105, a: 0.76 },
  { value: 0, r: 100, g: 116, b: 139, a: 0.68 },
  { value: 2, r: 127, g: 29, b: 29, a: 0.78 },
  { value: 12, r: 220, g: 38, b: 38, a: 0.92 },
  { value: 23, r: 255, g: 23, b: 68, a: 0.98 },
  { value: 30, r: 217, g: 70, b: 239, a: 1 },
];

const MONOCHROME_VELOCITY_STOPS: RgbStop[] = [
  { value: -30, r: 30, g: 41, b: 59, a: 0.96 },
  { value: -15, r: 71, g: 85, b: 105, a: 0.92 },
  { value: 0, r: 148, g: 163, b: 184, a: 0.76 },
  { value: 15, r: 203, g: 213, b: 225, a: 0.92 },
  { value: 30, r: 255, g: 255, b: 255, a: 1 },
];

const SPECTRUM_WIDTH_STOPS: RgbStop[] = [
  { value: 0, r: 30, g: 41, b: 59, a: 0.2 },
  { value: 1.5, r: 56, g: 189, b: 248, a: 0.85 },
  { value: 3.5, r: 16, g: 185, b: 129, a: 0.92 },
  { value: 5.5, r: 250, g: 204, b: 21, a: 0.96 },
  { value: 7.5, r: 249, g: 115, b: 22, a: 1 },
  { value: 9.5, r: 239, g: 68, b: 68, a: 1 },
  { value: 12, r: 232, g: 121, b: 249, a: 1 },
];

const RADIAL_SHEAR_STOPS: RgbStop[] = [
  { value: -15, r: 129, g: 140, b: 248, a: 1 },
  { value: -10, r: 59, g: 130, b: 246, a: 0.96 },
  { value: -5, r: 6, g: 182, b: 212, a: 0.9 },
  { value: -1.5, r: 56, g: 189, b: 248, a: 0.7 },
  { value: 0, r: 30, g: 41, b: 59, a: 0.2 },
  { value: 1.5, r: 251, g: 191, b: 36, a: 0.72 },
  { value: 5, r: 249, g: 115, b: 22, a: 0.94 },
  { value: 10, r: 244, g: 63, b: 94, a: 1 },
  { value: 15, r: 232, g: 121, b: 249, a: 1 },
];

const EARTH_EFFECTIVE_RADIUS_KM = (4 / 3) * 6371; // Standard 4/3 Earth refraction model (8494.67 km)

/**
 * Computes radar beam center altitude (km AGL) using standard 4/3 Earth-radius refraction.
 */
export function computeBeamAltitudeKm(rangeKm: number, elevationDeg: number): number {
  const r = Math.max(0, rangeKm);
  const elRad = (elevationDeg * Math.PI) / 180;
  const rEff = EARTH_EFFECTIVE_RADIUS_KM;
  const altKm = Math.sqrt(r * r + rEff * rEff + 2 * r * rEff * Math.sin(elRad)) - rEff;
  return Math.max(0, altKm);
}

/**
 * Approximates half-power (0.95°) radar beam vertical diameter at target range.
 */
export function computeBeamSpreadKm(rangeKm: number, beamWidthDeg = 0.95): number {
  return Math.max(0.05, rangeKm * ((beamWidthDeg * Math.PI) / 180));
}

/**
 * Exact analytical inverse of the 4/3 Earth-radius beam height equation:
 * returns the radar elevation tilt angle (deg, clamped to 0.3°-19.5°) required to intercept (rangeKm, altKm).
 */
export function computeElevationDegForRangeAlt(rangeKm: number, altKm: number): number {
  const r = Math.max(2, rangeKm);
  const h = Math.max(0, altKm);
  const rEff = EARTH_EFFECTIVE_RADIUS_KM;
  const sinEl = ((rEff + h) * (rEff + h) - r * r - rEff * rEff) / (2 * r * rEff);
  const clampedSin = Math.max(-1, Math.min(1, sinEl));
  const deg = (Math.asin(clampedSin) * 180) / Math.PI;
  return Math.max(0.3, Math.min(19.5, Number(deg.toFixed(1))));
}

/**
 * Models vertical reflectivity profile slicing across radar elevation tilt angles.
 * Higher tilts climb rapidly into mid/upper levels: shallow stratiform clutter tapers off
 * at outer ranges while severe convective cores sustain intensity up to overshooting tops.
 */
export function adjustReflectivityForBeamTilt(
  baseDbz: number,
  rangeKm: number,
  elevationDeg: number
): number {
  if (baseDbz <= 0) return 0;
  const beamAltKm = computeBeamAltitudeKm(rangeKm, elevationDeg);
  const baseAltKm = computeBeamAltitudeKm(rangeKm, 0.5);
  const deltaAltKm = Math.max(0, beamAltKm - baseAltKm);

  // Melting-layer / hail-vault core amplification around 3.5-6.5 km for intense cells
  const isConvectiveCore = baseDbz >= 44;
  const coreTopKm = isConvectiveCore ? 11.5 + ((baseDbz - 44) / 30) * 5.0 : 5.2 + (baseDbz / 44) * 3.8;

  if (beamAltKm <= 1.2) {
    return baseDbz;
  }

  let adjusted = baseDbz;

  if (isConvectiveCore && beamAltKm >= 3.2 && beamAltKm <= 6.8 && elevationDeg >= 1.2) {
    // Mid-level hail/bright-band enhancement slightly lifts vigorous convective cores
    const bandWeight = 1 - Math.abs(beamAltKm - 5.0) / 1.9;
    adjusted += Math.max(0, bandWeight) * 2.8;
  }

  if (beamAltKm > coreTopKm) {
    const overshootKm = beamAltKm - coreTopKm;
    const dropRate = isConvectiveCore ? 7.5 : 9.8;
    adjusted -= overshootKm * dropRate;
  } else if (!isConvectiveCore && deltaAltKm > 1.4) {
    // Gradual vertical lapse of light-to-moderate stratiform precipitation above boundary layer
    adjusted -= (deltaAltKm - 1.4) * 2.15;
  }

  return Math.max(0, Math.min(75, adjusted));
}

/**
 * Models slant-range radial velocity adjustment as beam tilt slices higher wind shear layers.
 */
export function adjustVelocityForBeamTilt(
  velocityMs: number,
  rangeKm: number,
  elevationDeg: number
): number {
  const beamAltKm = computeBeamAltitudeKm(rangeKm, elevationDeg);
  const elRad = (elevationDeg * Math.PI) / 180;
  const slantProj = Math.cos(elRad);
  const altitudeShearGain = 1 + Math.min(0.45, Math.max(0, (beamAltKm - 1.5) * 0.045));
  return velocityMs * slantProj * altitudeShearGain;
}

export function getDbzStopsForPalette(palette: RadarPaletteMode): RgbStop[] {
  switch (palette) {
    case 'enhanced':
      return ENHANCED_DBZ_STOPS;
    case 'nws_hd':
      return NWS_HD_DBZ_STOPS;
    case 'hail_highlight':
      return HAIL_HIGHLIGHT_DBZ_STOPS;
    case 'viridis':
      return VIRIDIS_DBZ_STOPS;
    case 'monochrome':
      return MONOCHROME_DBZ_STOPS;
    case 'nexrad':
    default:
      return NEXRAD_DBZ_STOPS;
  }
}

export function sampleRgbStops(stops: RgbStop[], value: number): RgbColor {
  if (value <= stops[0].value) {
    return { r: stops[0].r, g: stops[0].g, b: stops[0].b, a: stops[0].a };
  }
  const last = stops[stops.length - 1];
  if (value >= last.value) {
    return { r: last.r, g: last.g, b: last.b, a: last.a };
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const lo = stops[i];
    const hi = stops[i + 1];
    if (value >= lo.value && value <= hi.value) {
      const span = hi.value - lo.value || 1;
      const t = (value - lo.value) / span;
      return {
        r: Math.round(lo.r + (hi.r - lo.r) * t),
        g: Math.round(lo.g + (hi.g - lo.g) * t),
        b: Math.round(lo.b + (hi.b - lo.b) * t),
        a: lo.a + (hi.a - lo.a) * t,
      };
    }
  }
  return { r: last.r, g: last.g, b: last.b, a: last.a };
}

export function lerpRgbColor(from: RgbColor, to: RgbColor, t: number): RgbColor {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    r: Math.round(from.r + (to.r - from.r) * clamped),
    g: Math.round(from.g + (to.g - from.g) * clamped),
    b: Math.round(from.b + (to.b - from.b) * clamped),
    a: from.a + (to.a - from.a) * clamped,
  };
}

export function rgbaToCss(c: RgbColor, alphaMultiplier = 1): string {
  const alpha = Math.max(0, Math.min(1, c.a * alphaMultiplier));
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha.toFixed(3)})`;
}

export function getVelocityStopsForPalette(velPalette: VelocityPaletteMode): RgbStop[] {
  switch (velPalette) {
    case 'nws_classic':
      return NWS_CLASSIC_VELOCITY_STOPS;
    case 'storm_relative':
      return STORM_RELATIVE_VELOCITY_STOPS;
    case 'violet_alias':
      return VIOLET_ALIAS_VELOCITY_STOPS;
    case 'monochrome':
      return MONOCHROME_VELOCITY_STOPS;
    case 'teal_orange':
    default:
      return VELOCITY_STOPS;
  }
}

function sampleSinglePaletteColor(
  value: number,
  productType: 'dBZ' | 'Velocity' | 'ZDR' | 'RhoHV' | 'SpectrumWidth' | 'RadialShear',
  palette: RadarPaletteMode,
  options?: RadarColorTableOptions
): RgbColor {
  if (productType === 'Velocity') {
    const nyquist = Math.max(10, options?.nyquistMaxMs ?? 30);
    const activeVelPalette: VelocityPaletteMode =
      options?.velocityPalette ?? (palette === 'monochrome' ? 'monochrome' : 'nws_classic');
    const clampedVel = Math.max(-nyquist, Math.min(nyquist, value));
    const binnedVel = options?.discreteSteps
      ? Math.round(clampedVel / (nyquist / 6)) * (nyquist / 6)
      : clampedVel;
    const normalizedTo30 = (binnedVel / nyquist) * 30;
    const color = sampleRgbStops(getVelocityStopsForPalette(activeVelPalette), normalizedTo30);
    if (options?.zeroIsodopHighlight && Math.abs(value) <= 1.6) {
      return { r: 226, g: 232, b: 240, a: 0.92 };
    }
    return color;
  }
  if (productType === 'SpectrumWidth') {
    if (palette === 'monochrome') {
      return sampleRgbStops(MONOCHROME_DBZ_STOPS, value * 6);
    }
    return sampleRgbStops(SPECTRUM_WIDTH_STOPS, value);
  }
  if (productType === 'RadialShear') {
    if (palette === 'monochrome') {
      return sampleRgbStops(MONOCHROME_DBZ_STOPS, Math.abs(value) * 4.5 + 6);
    }
    return sampleRgbStops(RADIAL_SHEAR_STOPS, value);
  }

  const minCutoff = options?.minDbzCutoff ?? 0;
  const gain = options?.dbzGainOffset ?? 0;
  const effectiveRaw = value + gain;

  if (effectiveRaw < minCutoff) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  const sampledValue = options?.discreteSteps
    ? Math.floor(Math.max(0, Math.min(75, effectiveRaw)) / 5) * 5 + 2.5
    : Math.max(0, Math.min(75, effectiveRaw));

  let baseColor = sampleRgbStops(getDbzStopsForPalette(palette), sampledValue);

  if (
    options?.severeCoreHighlight &&
    effectiveRaw >= (options.severeCoreThresholdDbz ?? 50)
  ) {
    // High-visibility luminance emphasis for severe convective / hail cores
    baseColor = {
      r: Math.min(255, Math.round(baseColor.r * 1.12 + 18)),
      g: Math.min(255, Math.round(baseColor.g * 1.06)),
      b: Math.min(255, Math.round(baseColor.b * 1.15 + 14)),
      a: 1,
    };
  }

  return baseColor;
}

/**
 * Samples continuous or discrete RGBA for a radar product value, supporting smooth
 * cross-fade interpolation between any two selected reflectivity color tables
 * as well as noise-floor suppression, dBZ gain offset, and core emphasis.
 */
export function sampleContinuousProductColor(
  value: number,
  productType: 'dBZ' | 'Velocity' | 'ZDR' | 'RhoHV' | 'SpectrumWidth' | 'RadialShear',
  fromPalette: RadarPaletteMode,
  toPalette: RadarPaletteMode,
  paletteMorphT: number,
  options?: RadarColorTableOptions
): RgbColor {
  const targetColor = sampleSinglePaletteColor(value, productType, toPalette, options);
  if (fromPalette === toPalette || paletteMorphT >= 0.995) {
    return targetColor;
  }
  const prevColor = sampleSinglePaletteColor(value, productType, fromPalette, options);
  if (paletteMorphT <= 0.005) {
    return prevColor;
  }
  return lerpRgbColor(prevColor, targetColor, paletteMorphT);
}

/**
 * Builds a live CSS linear-gradient reflecting the active palette, discrete bin mode, and dBZ cutoff.
 */
export function buildPaletteLegendGradientCss(
  palette: RadarPaletteMode,
  options?: RadarColorTableOptions
): string {
  const minCutoff = options?.minDbzCutoff ?? 0;
  const gain = options?.dbzGainOffset ?? 0;
  const discrete = Boolean(options?.discreteSteps);

  if (discrete) {
    const bins: string[] = [];
    for (let dbz = 0; dbz < 75; dbz += 5) {
      const pStart = ((dbz / 75) * 100).toFixed(1);
      const pEnd = (((dbz + 5) / 75) * 100).toFixed(1);
      const col = sampleSinglePaletteColor(dbz + 2.5, 'dBZ', palette, {
        ...options,
        discreteSteps: true,
      });
      const css = col.a <= 0.01 ? 'rgba(15, 23, 42, 0.35)' : rgbaToCss(col, 1);
      bins.push(`${css} ${pStart}%`, `${css} ${pEnd}%`);
    }
    return `linear-gradient(90deg, ${bins.join(', ')})`;
  }

  const samples: string[] = [];
  for (let dbz = 0; dbz <= 75; dbz += 5) {
    const pct = ((dbz / 75) * 100).toFixed(1);
    const col = sampleSinglePaletteColor(dbz, 'dBZ', palette, {
      minDbzCutoff: minCutoff,
      dbzGainOffset: gain,
      discreteSteps: false,
      severeCoreHighlight: options?.severeCoreHighlight,
      severeCoreThresholdDbz: options?.severeCoreThresholdDbz,
    });
    const css = col.a <= 0.01 ? 'rgba(15, 23, 42, 0.35)' : rgbaToCss(col, 1);
    samples.push(`${css} ${pct}%`);
  }
  return `linear-gradient(90deg, ${samples.join(', ')})`;
}

/**
 * Builds a live CSS linear-gradient reflecting the active radial velocity color table,
 * Nyquist folding interval, and discrete/continuous binning mode.
 */
export function buildVelocityLegendGradientCss(
  velPalette: VelocityPaletteMode,
  options?: RadarColorTableOptions
): string {
  const nyquist = Math.max(10, options?.nyquistMaxMs ?? 30);
  const discrete = Boolean(options?.discreteSteps);

  if (discrete) {
    const bins: string[] = [];
    const totalSteps = 12;
    for (let i = 0; i < totalSteps; i++) {
      const pStart = ((i / totalSteps) * 100).toFixed(1);
      const pEnd = (((i + 1) / totalSteps) * 100).toFixed(1);
      const vMid = -nyquist + ((i + 0.5) / totalSteps) * (nyquist * 2);
      const col = sampleSinglePaletteColor(vMid, 'Velocity', 'nexrad', {
        ...options,
        velocityPalette: velPalette,
        nyquistMaxMs: nyquist,
        discreteSteps: true,
      });
      const css = rgbaToCss(col, 1);
      bins.push(`${css} ${pStart}%`, `${css} ${pEnd}%`);
    }
    return `linear-gradient(90deg, ${bins.join(', ')})`;
  }

  const samples: string[] = [];
  for (let i = 0; i <= 12; i++) {
    const pct = ((i / 12) * 100).toFixed(1);
    const v = -nyquist + (i / 12) * (nyquist * 2);
    const col = sampleSinglePaletteColor(v, 'Velocity', 'nexrad', {
      ...options,
      velocityPalette: velPalette,
      nyquistMaxMs: nyquist,
      discreteSteps: false,
    });
    samples.push(`${rgbaToCss(col, 1)} ${pct}%`);
  }
  return `linear-gradient(90deg, ${samples.join(', ')})`;
}

/**
 * Discrete stepped monochrome color scale helper for non-gradient mode.
 */
export function getMonochromeDbzColor(dbz: number): string {
  if (dbz < 5) return 'transparent';
  if (dbz < 15) return '#475569';
  if (dbz < 25) return '#64748b';
  if (dbz < 35) return '#94a3b8';
  if (dbz < 45) return '#cbd5e1';
  if (dbz < 55) return '#e2e8f0';
  if (dbz < 65) return '#f8fafc';
  return '#ffffff';
}

/**
 * Cubic ease-in-out curve for silky frame & palette transitions.
 */
export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Angular lag in degrees behind the clockwise rotating radar beam (0..360).
 */
export function getSweepWakeAngleDeg(sweepAngleDeg: number, gateAzimuthDeg: number): number {
  return ((sweepAngleDeg - gateAzimuthDeg) % 360 + 360) % 360;
}
