import { UnitSystem } from '../types/weather';

export function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export function kmhToKnots(kmh: number): number {
  return kmh * 0.539957;
}

export function kmhToMph(kmh: number): number {
  return kmh * 0.621371;
}

export function hpaToInHg(hpa: number): number {
  return hpa * 0.02953;
}

export function formatTemp(c: number, unit: UnitSystem): string {
  if (unit === 'imperial') {
    return `${Math.round(cToF(c))}°F`;
  }
  return `${Math.round(c)}°C`;
}

export function formatWind(kmh: number, unit: UnitSystem): string {
  if (unit === 'imperial') {
    return `${Math.round(kmhToMph(kmh))} mph`;
  }
  return `${Math.round(kmh)} km/h`;
}

export function formatPressure(hpa: number, unit: UnitSystem): string {
  if (unit === 'imperial') {
    return `${hpaToInHg(hpa).toFixed(2)} inHg`;
  }
  return `${Math.round(hpa)} hPa`;
}

/**
 * Standard NWS/WMO dBZ Reflectivity Color Scale
 */
export function getDbzColor(dbz: number): string {
  if (dbz < 5) return 'transparent';
  if (dbz < 10) return '#04e9e7'; // light cyan
  if (dbz < 15) return '#019ff4'; // cyan
  if (dbz < 20) return '#0300f4'; // blue
  if (dbz < 25) return '#02fd02'; // light green
  if (dbz < 30) return '#01c501'; // green
  if (dbz < 35) return '#008e00'; // dark green
  if (dbz < 40) return '#fdf802'; // yellow
  if (dbz < 45) return '#e5bc00'; // dark yellow
  if (dbz < 50) return '#fd9500'; // orange
  if (dbz < 55) return '#fd0000'; // red
  if (dbz < 60) return '#d40000'; // dark red
  if (dbz < 65) return '#bc0000'; // maroon
  if (dbz < 70) return '#f800fd'; // magenta
  return '#ffffff'; // white/purple hail core
}

/**
 * Doppler Radial Velocity Color Scale (-30 m/s inbound to +30 m/s outbound)
 */
export function getVelocityColor(ms: number): string {
  if (ms < -25) return '#004d40';
  if (ms < -15) return '#00897b';
  if (ms < -5) return '#4db6ac';
  if (ms < 0) return '#b2dfdb';
  if (ms === 0) return '#78909c';
  if (ms < 5) return '#ffccbc';
  if (ms < 15) return '#ff8a65';
  if (ms < 25) return '#e64a19';
  return '#bf360c';
}

/**
 * Calculates Heat Index (NOAA Rothfusz formula)
 */
export function calculateHeatIndex(tempC: number, rh: number): number {
  if (tempC < 27 || rh < 40) return tempC;
  const T = cToF(tempC);
  const R = rh;
  const hi =
    -42.379 +
    2.04901523 * T +
    10.14333127 * R -
    0.22475541 * T * R -
    0.00683783 * T * T -
    0.05481717 * R * R +
    0.00122874 * T * T * R +
    0.00085282 * T * R * R -
    0.00000199 * T * T * R * R;
  return fToC(hi);
}
