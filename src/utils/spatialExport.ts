import type L from 'leaflet';
import { WeatherStation, CurrentObservation, EarlyWarningAlert } from '../types/weather';
import { ActiveCorridorRoute, computeGreatCircleWaypoints } from '../components/GisMapStudio';

export type LightningPolarity = 'CG-' | 'CG+' | 'IC';

export interface LightningStrike {
  id: string;
  lat: number;
  lon: number;
  polarity: LightningPolarity;
  peakCurrentKa: number;
  altitudeKm: number;
  ageSeconds: number;
  timestampUtc: string;
  cellLabel: string;
}

export interface SpatialExportOptions {
  includeAlerts: boolean;
  includeRangeRings: boolean;
  includeStormAndPlume: boolean;
  includeLightning: boolean;
  includeCorridor: boolean;
}

/**
 * Computes a closed geodesic circle polygon ([lon, lat] pairs for GeoJSON/KML)
 * around a center coordinate.
 */
export function buildGeodesicCircleRing(
  centerLat: number,
  centerLon: number,
  radiusKm: number,
  segments = 48
): [number, number][] {
  const coords: [number, number][] = [];
  const earthRadiusKm = 6371;
  const latRad = (centerLat * Math.PI) / 180;
  const lonRad = (centerLon * Math.PI) / 180;
  const angularDist = radiusKm / earthRadiusKm;

  for (let i = 0; i <= segments; i++) {
    const bearing = ((i % segments) / segments) * 2 * Math.PI;
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(angularDist) +
        Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearing)
    );
    const pLon =
      lonRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDist) * Math.cos(latRad),
        Math.cos(angularDist) - Math.sin(latRad) * Math.sin(pLat)
      );

    coords.push([
      Math.round(((pLon * 180) / Math.PI) * 1e6) / 1e6,
      Math.round(((pLat * 180) / Math.PI) * 1e6) / 1e6,
    ]);
  }
  return coords;
}

/**
 * Generates deterministic yet evolving lightning strikes calibrated to active station storm cores.
 */
export function generateStationLightningStrikes(
  station: WeatherStation,
  obs: CurrentObservation,
  tick: number
): LightningStrike[] {
  const nowMs = Date.now();
  const baseCount = obs.precipRateMmH > 1 || obs.cloudCoverPercent > 45 ? 28 : 18;
  const strikes: LightningStrike[] = [];

  const cellCenters = [
    { lat: station.lat + 0.15, lon: station.lon + 0.2, spread: 0.11, label: 'CELL-01 Core' },
    { lat: station.lat - 0.12, lon: station.lon - 0.18, spread: 0.14, label: 'CELL-02 Front' },
    { lat: station.lat + 0.04, lon: station.lon - 0.07, spread: 0.09, label: 'Shear Boundary' },
  ];

  // Pseudo-random seeded sequence so markers maintain continuity across ticks while cycling new flashes
  const hash = (n: number) => {
    const x = Math.sin(n * 12.9898 + station.lat * 78.233 + station.lon * 37.719) * 43758.5453;
    return x - Math.floor(x);
  };

  for (let i = 0; i < baseCount; i++) {
    const seed = i + Math.floor(tick / 2) * 3;
    const r1 = hash(seed * 1.13);
    const r2 = hash(seed * 2.47);
    const r3 = hash(seed * 3.91);
    const r4 = hash(seed * 5.17);

    const cell = cellCenters[i % cellCenters.length];
    const angle = r1 * Math.PI * 2;
    const dist = Math.sqrt(r2) * cell.spread;
    const lat = cell.lat + Math.sin(angle) * dist;
    const lon = cell.lon + Math.cos(angle) * dist;

    let polarity: LightningPolarity = 'CG-';
    let peakCurrentKa = -(14 + Math.round(r3 * 520) / 10);
    let altitudeKm = 0;

    if (r4 > 0.84) {
      polarity = 'CG+';
      peakCurrentKa = +(38 + Math.round(r3 * 880) / 10);
      altitudeKm = 0;
    } else if (r4 > 0.56) {
      polarity = 'IC';
      peakCurrentKa = Math.round((8 + r3 * 21) * 10) / 10 * (r1 > 0.5 ? 1 : -1);
      altitudeKm = Math.round((5.2 + r2 * 6.4) * 10) / 10;
    }

    const ageSeconds = ((i * 19 + tick * 2) % 540) + 2;
    const strikeTime = new Date(nowMs - ageSeconds * 1000);
    const timestampUtc = strikeTime.toISOString().slice(11, 19) + 'Z';

    strikes.push({
      id: `GLM-${String(1000 + ((seed * 97) % 8999)).slice(0, 4)}`,
      lat: Math.round(lat * 10000) / 10000,
      lon: Math.round(lon * 10000) / 10000,
      polarity,
      peakCurrentKa: Math.round(peakCurrentKa * 10) / 10,
      altitudeKm,
      ageSeconds,
      timestampUtc,
      cellLabel: cell.label,
    });
  }

  return strikes.sort((a, b) => a.ageSeconds - b.ageSeconds);
}

/**
 * Generates an RFC 7946 GeoJSON FeatureCollection containing GIS boundaries,
 * CAP alert polygons, storm/dispersion zones, lightning strikes, and GPS corridor.
 */
export function buildSpatialGeoJson(params: {
  station: WeatherStation;
  obs: CurrentObservation;
  alerts: EarlyWarningAlert[];
  strikes: LightningStrike[];
  corridor: ActiveCorridorRoute;
  options: SpatialExportOptions;
}): string {
  const { station, obs, alerts, strikes, corridor, options } = params;
  const features: Record<string, unknown>[] = [];

  // Station Point
  features.push({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [station.lon, station.lat, station.elevationM],
    },
    properties: {
      layer: 'station_reference',
      id: station.id,
      icao: station.icao,
      wmoId: station.wmoId,
      name: station.name,
      city: station.city,
      country: station.country,
      temperatureC: obs.temperatureC,
      pressureHpa: obs.pressureHpa,
      windSpeedKmh: obs.windSpeedKmh,
      windDirectionDeg: obs.windDirectionDeg,
      timestamp: obs.timestamp,
    },
  });

  // 1. Weather Alert Polygons (CAP)
  if (options.includeAlerts) {
    alerts.forEach((alert) => {
      if (!alert.polygon?.length) return;
      const ring = alert.polygon.map(([lat, lon]) => [lon, lat]);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
        ring.push([first[0], first[1]]);
      }

      features.push({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
        properties: {
          layer: 'weather_alert_polygon',
          alertId: alert.id,
          event: alert.event,
          severity: alert.severity,
          urgency: alert.urgency,
          certainty: alert.certainty,
          headline: alert.headline,
          areaDesc: alert.areaDesc,
          effective: alert.effective,
          expires: alert.expires,
          affectedPopulation: alert.affectedPopulation,
        },
      });
    });

    // Also include active station local warning perimeter
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [buildGeodesicCircleRing(station.lat, station.lon, 35)],
      },
      properties: {
        layer: 'station_alert_perimeter',
        stationId: station.icao,
        severity: obs.precipRateMmH > 2 ? 'Warning' : 'Watch',
        areaDesc: `${station.city} 35-km Mesoscale Warning Perimeter`,
      },
    });
  }

  // 2. Radar Surveillance Range Rings (50 / 100 / 150 / 250 km)
  if (options.includeRangeRings) {
    [50, 100, 150, 250].forEach((radiusKm) => {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [buildGeodesicCircleRing(station.lat, station.lon, radiusKm)],
        },
        properties: {
          layer: 'radar_range_ring',
          stationIcao: station.icao,
          radiusKm,
          radarBand: station.radarBand,
        },
      });
    });
  }

  // 3. Convective Storm Cores & CHEM-MET Dispersion Plume Boundaries
  if (options.includeStormAndPlume) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [buildGeodesicCircleRing(station.lat + 0.15, station.lon + 0.2, 28)],
      },
      properties: {
        layer: 'convective_storm_cell',
        cellId: 'CELL-01',
        maxDbz: 64,
        classification: 'Severe Convective Core / Hail Threat',
      },
    });

    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [buildGeodesicCircleRing(station.lat - 0.12, station.lon - 0.18, 38)],
      },
      properties: {
        layer: 'convective_storm_cell',
        cellId: 'CELL-02',
        maxDbz: 42,
        classification: 'Precipitation Front',
      },
    });

    const windRad = ((obs.windDirectionDeg + 180) * Math.PI) / 180;
    const plumeLat = station.lat + Math.cos(windRad) * 0.11;
    const plumeLon = station.lon + Math.sin(windRad) * 0.11;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [buildGeodesicCircleRing(plumeLat, plumeLon, 42)],
      },
      properties: {
        layer: 'chem_met_dispersion_boundary',
        pollutant: 'SO2 / Particulate Plume',
        advisoryConcentrationUgM3: 45,
        windVectorDeg: obs.windDirectionDeg,
        windSpeedKmh: obs.windSpeedKmh,
      },
    });
  }

  // 4. Real-Time Lightning Strikes
  if (options.includeLightning) {
    strikes.forEach((s) => {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [s.lon, s.lat, Math.round(s.altitudeKm * 1000)],
        },
        properties: {
          layer: 'lightning_strike',
          strikeId: s.id,
          polarity: s.polarity,
          peakCurrentKa: s.peakCurrentKa,
          ageSeconds: s.ageSeconds,
          timestampUtc: s.timestampUtc,
          cellLabel: s.cellLabel,
        },
      });
    });
  }

  // 5. GPS Flight / Route Weather Corridor
  if (options.includeCorridor) {
    const waypoints = computeGreatCircleWaypoints(corridor.fromCoord, corridor.toCoord, 7);
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: waypoints.map(([lat, lon]) => [lon, lat]),
      },
      properties: {
        layer: 'gps_route_corridor',
        fromName: corridor.fromName,
        toName: corridor.toName,
        cruisingAltitudeFt: corridor.cruisingAltitudeFt,
      },
    });
  }

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: `WeatherNow_IMSS_${station.icao}_Spatial_Telemetry`,
      generatedAtUtc: new Date().toISOString(),
      stationIcao: station.icao,
      features,
    },
    null,
    2
  );
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function coordsToKmlString(ringLonLat: [number, number][], altitudeM = 0): string {
  return ringLonLat.map(([lon, lat]) => `${lon},${lat},${altitudeM}`).join(' ');
}

/**
 * Generates an OGC KML 2.2 spatial telemetry document compatible with Google Earth, QGIS, and ArcGIS.
 */
export function buildSpatialKml(params: {
  station: WeatherStation;
  obs: CurrentObservation;
  alerts: EarlyWarningAlert[];
  strikes: LightningStrike[];
  corridor: ActiveCorridorRoute;
  options: SpatialExportOptions;
}): string {
  const { station, obs, alerts, strikes, corridor, options } = params;

  const alertPlacemarks = options.includeAlerts
    ? alerts
        .map((alert) => {
          const ring = alert.polygon.map(([lat, lon]): [number, number] => [lon, lat]);
          const first = ring[0];
          const last = ring[ring.length - 1];
          if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
            ring.push([first[0], first[1]]);
          }
          const styleId =
            alert.severity === 'Emergency'
              ? '#alertEmergencyStyle'
              : alert.severity === 'Warning'
              ? '#alertWarningStyle'
              : '#alertWatchStyle';

          return `
      <Placemark>
        <name>${escapeXml(`${alert.severity}: ${alert.event} (${alert.id})`)}</name>
        <description>${escapeXml(`${alert.headline} | Area: ${alert.areaDesc} | Effective: ${alert.effective} | Expires: ${alert.expires}`)}</description>
        <styleUrl>${styleId}</styleUrl>
        <Polygon>
          <tessellate>1</tessellate>
          <outerBoundaryIs>
            <LinearRing>
              <coordinates>${coordsToKmlString(ring)}</coordinates>
            </LinearRing>
          </outerBoundaryIs>
        </Polygon>
      </Placemark>`;
        })
        .join('') +
      `
      <Placemark>
        <name>${escapeXml(`${station.icao} 35km Warning Perimeter`)}</name>
        <description>${escapeXml(`Mesoscale Watch/Warning Buffer around ${station.name}`)}</description>
        <styleUrl>#alertWatchStyle</styleUrl>
        <Polygon>
          <tessellate>1</tessellate>
          <outerBoundaryIs>
            <LinearRing>
              <coordinates>${coordsToKmlString(buildGeodesicCircleRing(station.lat, station.lon, 35))}</coordinates>
            </LinearRing>
          </outerBoundaryIs>
        </Polygon>
      </Placemark>`
    : '';

  const rangeRingPlacemarks = options.includeRangeRings
    ? [50, 100, 150, 250]
        .map(
          (radiusKm) => `
      <Placemark>
        <name>${escapeXml(`${station.icao} ${radiusKm} km Surveillance Ring`)}</name>
        <styleUrl>#rangeRingStyle</styleUrl>
        <LineString>
          <tessellate>1</tessellate>
          <coordinates>${coordsToKmlString(buildGeodesicCircleRing(station.lat, station.lon, radiusKm))}</coordinates>
        </LineString>
      </Placemark>`
        )
        .join('')
    : '';

  const windRad = ((obs.windDirectionDeg + 180) * Math.PI) / 180;
  const plumeLat = station.lat + Math.cos(windRad) * 0.11;
  const plumeLon = station.lon + Math.sin(windRad) * 0.11;

  const stormPlumePlacemarks = options.includeStormAndPlume
    ? `
      <Placemark>
        <name>Convective Core CELL-01 (64 dBZ)</name>
        <styleUrl>#alertEmergencyStyle</styleUrl>
        <Polygon>
          <tessellate>1</tessellate>
          <outerBoundaryIs><LinearRing><coordinates>${coordsToKmlString(buildGeodesicCircleRing(station.lat + 0.15, station.lon + 0.2, 28))}</coordinates></LinearRing></outerBoundaryIs>
        </Polygon>
      </Placemark>
      <Placemark>
        <name>CHEM-MET Dispersion Contour</name>
        <styleUrl>#plumeStyle</styleUrl>
        <Polygon>
          <tessellate>1</tessellate>
          <outerBoundaryIs><LinearRing><coordinates>${coordsToKmlString(buildGeodesicCircleRing(plumeLat, plumeLon, 42))}</coordinates></LinearRing></outerBoundaryIs>
        </Polygon>
      </Placemark>`
    : '';

  const lightningPlacemarks = options.includeLightning
    ? strikes
        .map(
          (s) => `
      <Placemark>
        <name>${escapeXml(`${s.polarity} ${s.peakCurrentKa > 0 ? '+' : ''}${s.peakCurrentKa} kA (${s.id})`)}</name>
        <description>${escapeXml(`UTC: ${s.timestampUtc} | Age: ${s.ageSeconds}s | Cell: ${s.cellLabel}`)}</description>
        <styleUrl>${s.polarity === 'CG+' ? '#lightningPosStyle' : s.polarity === 'CG-' ? '#lightningNegStyle' : '#lightningIcStyle'}</styleUrl>
        <Point>
          <coordinates>${s.lon},${s.lat},${Math.round(s.altitudeKm * 1000)}</coordinates>
        </Point>
      </Placemark>`
        )
        .join('')
    : '';

  const corridorPlacemark = options.includeCorridor
    ? `
      <Placemark>
        <name>${escapeXml(`Route Corridor: ${corridor.fromName} to ${corridor.toName}`)}</name>
        <description>${escapeXml(`Cruise FL${Math.round(corridor.cruisingAltitudeFt / 100)}`)}</description>
        <styleUrl>#corridorStyle</styleUrl>
        <LineString>
          <tessellate>1</tessellate>
          <coordinates>${coordsToKmlString(
            computeGreatCircleWaypoints(corridor.fromCoord, corridor.toCoord, 7).map(([lat, lon]) => [lon, lat])
          )}</coordinates>
        </LineString>
      </Placemark>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(`WeatherNow IMSS - ${station.icao} (${station.city}) Spatial Telemetry`)}</name>
    <description>${escapeXml(`Generated ${new Date().toISOString()} | Temp ${obs.temperatureC}°C | Wind ${obs.windSpeedKmh} km/h @ ${obs.windDirectionDeg}°`)}</description>

    <Style id="alertEmergencyStyle">
      <LineStyle><color>ff4444ef</color><width>2.5</width></LineStyle>
      <PolyStyle><color>554444ef</color></PolyStyle>
    </Style>
    <Style id="alertWarningStyle">
      <LineStyle><color>ff0b9ef5</color><width>2</width></LineStyle>
      <PolyStyle><color>440b9ef5</color></PolyStyle>
    </Style>
    <Style id="alertWatchStyle">
      <LineStyle><color>ff00d4ff</color><width>2</width></LineStyle>
      <PolyStyle><color>3300d4ff</color></PolyStyle>
    </Style>
    <Style id="rangeRingStyle">
      <LineStyle><color>ccd4b606</color><width>1.5</width></LineStyle>
    </Style>
    <Style id="plumeStyle">
      <LineStyle><color>fff755a8</color><width>2</width></LineStyle>
      <PolyStyle><color>44f755a8</color></PolyStyle>
    </Style>
    <Style id="corridorStyle">
      <LineStyle><color>ffd4b606</color><width>3</width></LineStyle>
    </Style>
    <Style id="lightningNegStyle">
      <IconStyle><color>ff00d4ff</color><scale>0.85</scale></IconStyle>
    </Style>
    <Style id="lightningPosStyle">
      <IconStyle><color>ff5e3ff4</color><scale>1.0</scale></IconStyle>
    </Style>
    <Style id="lightningIcStyle">
      <IconStyle><color>fffa8ba7</color><scale>0.75</scale></IconStyle>
    </Style>

    <Placemark>
      <name>${escapeXml(`${station.icao} - ${station.name}`)}</name>
      <description>${escapeXml(`WMO ${station.wmoId} | Elev ${station.elevationM}m | ${obs.conditionText}`)}</description>
      <Point>
        <coordinates>${station.lon},${station.lat},${station.elevationM}</coordinates>
      </Point>
    </Placemark>

    <Folder>
      <name>Weather Alert &amp; GIS Boundaries</name>
      ${alertPlacemarks}
    </Folder>

    <Folder>
      <name>Radar Range Rings</name>
      ${rangeRingPlacemarks}
    </Folder>

    <Folder>
      <name>Convective Cores &amp; Dispersion Plumes</name>
      ${stormPlumePlacemarks}
    </Folder>

    <Folder>
      <name>Lightning Strike Telemetry</name>
      ${lightningPlacemarks}
    </Folder>

    <Folder>
      <name>GPS Flight Corridor</name>
      ${corridorPlacemark}
    </Folder>
  </Document>
</kml>`;
}

export function triggerTextDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Safely navigates a Leaflet map, falling back to non-animated setView if
 * the container has zero dimensions (which otherwise causes Leaflet flyTo
 * to divide by zero and throw "Invalid LatLng object: (NaN, NaN)").
 */
export function safeFlyTo(
  map: L.Map | null | undefined,
  lat: number,
  lon: number,
  zoom: number,
  options: L.ZoomPanOptions = { duration: 1.0 }
) {
  if (!map || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(zoom)) return;
  const safeLat = Math.max(-85, Math.min(85, lat));

  try {
    map.invalidateSize({ animate: false });
    const size = map.getSize();
    if (!size || size.x < 16 || size.y < 16) {
      map.setView([safeLat, lon], zoom, { animate: false });
      return;
    }
    map.flyTo([safeLat, lon], zoom, options);
  } catch {
    try {
      map.setView([safeLat, lon], zoom, { animate: false });
    } catch {
      // ignore if map is tearing down
    }
  }
}

export function safeSetView(
  map: L.Map | null | undefined,
  lat: number,
  lon: number,
  zoom: number,
  animate = true
) {
  if (!map || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(zoom)) return;
  const safeLat = Math.max(-85, Math.min(85, lat));
  try {
    map.invalidateSize({ animate: false });
    const size = map.getSize();
    map.setView([safeLat, lon], zoom, {
      animate: Boolean(animate && size && size.x >= 16 && size.y >= 16),
    });
  } catch {
    // ignore if map is tearing down
  }
}
