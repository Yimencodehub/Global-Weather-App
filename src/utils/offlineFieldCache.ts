import { CurrentObservation, EarlyWarningAlert, RadarSweepFrame, WeatherStation } from '../types/weather';

export const OFFLINE_FIELD_CACHE_NAME = 'imss-offline-field-v2';
const OFFLINE_META_KEY = 'imss_offline_field_meta_v1';

export interface OfflineFieldSnapshotMeta {
  cachedAtIso: string;
  stationIcao: string;
  stationName: string;
  alertsCount: number;
  radarFrameTimestamp: string;
  echoPointCount: number;
  hasRadarImage: boolean;
}

export function readOfflineFieldMeta(): OfflineFieldSnapshotMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_META_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.cachedAtIso === 'string' &&
      typeof parsed.stationIcao === 'string' &&
      typeof parsed.alertsCount === 'number'
    ) {
      return parsed as OfflineFieldSnapshotMeta;
    }
  } catch {
    // ignore corrupted metadata
  }
  return null;
}

function saveOfflineFieldMeta(meta: OfflineFieldSnapshotMeta): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
}

export async function syncAlertsToOfflineCache(alerts: EarlyWarningAlert[]): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;
  try {
    const cache = await window.caches.open(OFFLINE_FIELD_CACHE_NAME);
    const payload = JSON.stringify({
      cachedAt: new Date().toISOString(),
      count: alerts.length,
      alerts: alerts.slice(0, 50),
    });
    await cache.put(
      '/offline-cache/alerts-bundle.json',
      new Response(payload, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    );
    const existing = readOfflineFieldMeta();
    if (existing) {
      saveOfflineFieldMeta({
        ...existing,
        cachedAtIso: new Date().toISOString(),
        alertsCount: alerts.length,
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Generates and caches a crisp 320x320 radar reflectivity SVG snapshot + structured JSON
 * plus meteorological alert bundle into CacheStorage for offline field operations.
 */
export async function cacheFieldRadarAndAlerts(params: {
  station: WeatherStation;
  observation: CurrentObservation;
  frame?: RadarSweepFrame;
  alerts: EarlyWarningAlert[];
}): Promise<OfflineFieldSnapshotMeta> {
  const { station, observation, frame, alerts } = params;
  const cachedAtIso = new Date().toISOString();

  // Build lightweight offline radar reflectivity SVG image for CacheStorage
  const rings = [50, 95, 140];
  const cellCircles = (frame?.stormCells || [])
    .map((cell) => {
      const cx = 160 + (cell.xKm / 250) * 140;
      const cy = 160 + (cell.yKm / 250) * 140;
      const fill = cell.maxDbz >= 55 ? '#ef4444' : cell.maxDbz >= 45 ? '#f59e0b' : '#22c55e';
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="10" fill="${fill}" fill-opacity="0.78" />`;
    })
    .join('');

  const radarSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320">
    <rect width="320" height="320" fill="#060a14"/>
    ${rings.map((r) => `<circle cx="160" cy="160" r="${r}" fill="none" stroke="#1e293b" stroke-width="1"/>`).join('')}
    <line x1="160" y1="20" x2="160" y2="300" stroke="#1e293b" stroke-width="1"/>
    <line x1="20" y1="160" x2="300" y2="160" stroke="#1e293b" stroke-width="1"/>
    ${cellCircles}
    <circle cx="160" cy="160" r="3" fill="#22d3ee"/>
    <text x="12" y="22" fill="#94a3b8" font-family="monospace" font-size="11">${station.icao} OFFLINE RADAR</text>
  </svg>`;

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(OFFLINE_FIELD_CACHE_NAME);
      await Promise.all([
        cache.put(
          '/offline-cache/radar-snapshot.svg',
          new Response(radarSvg, {
            status: 200,
            headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' },
          })
        ),
        cache.put(
          '/offline-cache/station-telemetry.json',
          new Response(
            JSON.stringify({
              cachedAtIso,
              station,
              observation,
              frameTimestamp: frame?.timestamp ?? cachedAtIso,
              stormCells: frame?.stormCells ?? [],
            }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            }
          )
        ),
      ]);
    } catch {
      // ignore CacheStorage quota failure
    }
  }

  await syncAlertsToOfflineCache(alerts);

  const meta: OfflineFieldSnapshotMeta = {
    cachedAtIso,
    stationIcao: station.icao,
    stationName: station.city,
    alertsCount: alerts.length,
    radarFrameTimestamp: frame?.timestamp ?? 'LIVE',
    echoPointCount: frame?.points?.length ?? 0,
    hasRadarImage: true,
  };
  saveOfflineFieldMeta(meta);
  return meta;
}
