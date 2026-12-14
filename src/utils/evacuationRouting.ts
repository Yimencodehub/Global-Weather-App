import { CurrentObservation, EarlyWarningAlert, RadarSweepFrame, WeatherStation } from '../types/weather';
import { escapeXml } from './htmlEscape';

export type EvacuationRiskTier = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';
export type EvacuationOrderLevel = 'MANDATORY' | 'VOLUNTARY' | 'STANDBY' | 'CLEAR';
export type CorridorFlowStatus = 'CLEAR' | 'CONGESTED' | 'BOTTLENECK' | 'CLOSED';
export type EvacuationScenarioMode = 'LIVE' | 'FLASH_FLOOD' | 'GALE_SURGE' | 'BRIDGE_CLOSURE';

export interface EvacuationZoneRisk {
  id: string;
  name: string;
  sectorCode: string;
  bearingDeg: number;
  distanceKm: number;
  lat: number;
  lon: number;
  population: number;
  primaryHazard: string;
  riskScore: number;
  riskTier: EvacuationRiskTier;
  evacuationOrder: EvacuationOrderLevel;
  recommendedCorridorId: string;
  clearanceTimeMin: number;
}

export interface EvacuationCorridorRoute {
  id: string;
  name: string;
  fromZoneId: string;
  fromZoneName: string;
  destinationShelter: string;
  distanceKm: number;
  waypoints: [number, number][];
  baselineCapacityVehHr: number;
  effectiveCapacityVehHr: number;
  demandVehHr: number;
  volumeToCapacityRatio: number;
  baseTravelMin: number;
  weatherAdjustedTravelMin: number;
  delayMin: number;
  status: CorridorFlowStatus;
  bottleneckFactor: string;
  bottleneckLat: number;
  bottleneckLon: number;
  alternateCorridorId: string;
  contraflowActive: boolean;
  forcedClosed: boolean;
}

export interface BottleneckNode {
  id: string;
  corridorId: string;
  name: string;
  lat: number;
  lon: number;
  severity: 'SEVERE' | 'ELEVATED' | 'NOMINAL';
  queueLengthKm: number;
  delayMin: number;
  cause: string;
  mitigationAction: string;
}

export interface EvacuationShelterNode {
  id: string;
  name: string;
  lat: number;
  lon: number;
  capacity: number;
  occupied: number;
  remaining: number;
  elevationM: number;
}

export interface EvacuationAssessmentReport {
  stationIcao: string;
  scenario: EvacuationScenarioMode;
  overallRiskScore: number;
  overallRiskTier: EvacuationRiskTier;
  populationAtRisk: number;
  mandatoryCount: number;
  activeBottlenecksCount: number;
  peakVcRatio: number;
  estimatedNetworkClearanceMin: number;
  primaryRecommendedCorridorId: string;
  zones: EvacuationZoneRisk[];
  corridors: EvacuationCorridorRoute[];
  bottlenecks: BottleneckNode[];
  shelters: EvacuationShelterNode[];
}

function offsetLatLon(
  baseLat: number,
  baseLon: number,
  bearingDeg: number,
  distanceKm: number
): [number, number] {
  const latDelta = (Math.cos((bearingDeg * Math.PI) / 180) * distanceKm) / 110.574;
  const lonScale = Math.max(0.25, Math.cos((baseLat * Math.PI) / 180)) * 111.32;
  const lonDelta = (Math.sin((bearingDeg * Math.PI) / 180) * distanceKm) / lonScale;
  return [
    Math.round((baseLat + latDelta) * 10000) / 10000,
    Math.round((baseLon + lonDelta) * 10000) / 10000,
  ];
}

function riskTierFromScore(score: number): EvacuationRiskTier {
  if (score >= 76) return 'CRITICAL';
  if (score >= 54) return 'HIGH';
  if (score >= 32) return 'MODERATE';
  return 'LOW';
}

function orderFromScore(score: number): EvacuationOrderLevel {
  if (score >= 76) return 'MANDATORY';
  if (score >= 54) return 'VOLUNTARY';
  if (score >= 34) return 'STANDBY';
  return 'CLEAR';
}

export function analyzeRegionalEvacuationAndRouting(params: {
  station: WeatherStation;
  obs: CurrentObservation;
  alerts: EarlyWarningAlert[];
  scenario: EvacuationScenarioMode;
  closedCorridorIds?: string[];
  contraflowCorridorIds?: string[];
  extraDelaySeed?: number;
}): EvacuationAssessmentReport {
  const {
    station,
    obs,
    alerts,
    scenario,
    closedCorridorIds = [],
    contraflowCorridorIds = [],
    extraDelaySeed = 0,
  } = params;

  const closedSet = new Set(closedCorridorIds);
  const contraflowSet = new Set(contraflowCorridorIds);

  // Calibrate environmental stressors from live observation + scenario stress mode
  const rainMult = scenario === 'FLASH_FLOOD' ? 2.4 : scenario === 'GALE_SURGE' ? 1.45 : 1.0;
  const windMult = scenario === 'GALE_SURGE' ? 1.75 : scenario === 'FLASH_FLOOD' ? 1.2 : 1.0;
  const effectiveRainMmH = Math.max(0.4, obs.precipRateMmH * rainMult);
  const effectiveWindKmh = Math.max(12, obs.windSpeedKmh * windMult);
  const pressureDeficit = Math.max(0, 1013 - obs.pressureHpa);
  const activeSevereAlerts = alerts.filter(
    (a) => a.severity === 'Emergency' || a.severity === 'Warning'
  ).length;

  const stationHash = Math.abs(Math.round(station.lat * 17 + station.lon * 31));
  const isCoastalOrLowland = station.elevationM < 120;

  const zoneTemplates = [
    {
      id: 'ZONE-A',
      sectorCode: 'SEC-01',
      name: `${station.city} Lowland Basin`,
      bearingDeg: 135,
      distanceKm: 7.5,
      basePop: 42000 + (stationHash % 14) * 1800,
      hazard: isCoastalOrLowland ? 'Storm Surge & Flash Runoff' : 'Flash Flood & Basin Runoff',
      hazardBoost: effectiveRainMmH * 7.2 + (isCoastalOrLowland ? 16 : 9) + activeSevereAlerts * 5,
      corridorId: 'COR-NE',
    },
    {
      id: 'ZONE-B',
      sectorCode: 'SEC-02',
      name: `${station.icao} Terminal Corridor`,
      bearingDeg: 215,
      distanceKm: 5.2,
      basePop: 28500 + (stationHash % 9) * 1400,
      hazard: 'Severe Crosswind & Debris Exposure',
      hazardBoost: effectiveWindKmh * 1.15 + pressureDeficit * 1.2 + effectiveRainMmH * 2.5,
      corridorId: 'COR-SW',
    },
    {
      id: 'ZONE-C',
      sectorCode: 'SEC-03',
      name: `${station.city} Metro Core`,
      bearingDeg: 35,
      distanceKm: 4.1,
      basePop: 76000 + (stationHash % 18) * 2100,
      hazard: 'Urban Drainage & Grid Congestion',
      hazardBoost: effectiveRainMmH * 5.0 + effectiveWindKmh * 0.65 + (obs.cloudCoverPercent > 70 ? 8 : 2),
      corridorId: 'COR-NW',
    },
    {
      id: 'ZONE-D',
      sectorCode: 'SEC-04',
      name: 'Highland Perimeter Ring',
      bearingDeg: 310,
      distanceKm: 11.4,
      basePop: 19400 + (stationHash % 7) * 900,
      hazard: 'Slope Wind Shear & Visibility Drop',
      hazardBoost: effectiveWindKmh * 0.85 + Math.max(0, 12 - obs.visibilityKm) * 2.2,
      corridorId: 'COR-SE',
    },
  ];

  const rawZones = zoneTemplates.map((zt) => {
    const [lat, lon] = offsetLatLon(station.lat, station.lon, zt.bearingDeg, zt.distanceKm);
    const riskScore = Math.min(98, Math.max(14, Math.round(18 + zt.hazardBoost)));
    return {
      ...zt,
      lat,
      lon,
      riskScore,
      riskTier: riskTierFromScore(riskScore),
      evacuationOrder: orderFromScore(riskScore),
    };
  });

  const shelters: EvacuationShelterNode[] = [
    {
      id: 'SHL-NORTH',
      name: 'North Ridge Command Hub',
      ...(() => {
        const [lat, lon] = offsetLatLon(station.lat, station.lon, 18, 22);
        return { lat, lon };
      })(),
      capacity: 18500,
      occupied: 6200 + (stationHash % 24) * 180,
      remaining: 0,
      elevationM: Math.round(station.elevationM + 145),
    },
    {
      id: 'SHL-WEST',
      name: 'West Plateau Assembly Center',
      ...(() => {
        const [lat, lon] = offsetLatLon(station.lat, station.lon, 282, 24);
        return { lat, lon };
      })(),
      capacity: 22000,
      occupied: 7400 + (stationHash % 19) * 210,
      remaining: 0,
      elevationM: Math.round(station.elevationM + 185),
    },
    {
      id: 'SHL-EAST',
      name: 'East Upland Civic Complex',
      ...(() => {
        const [lat, lon] = offsetLatLon(station.lat, station.lon, 84, 21);
        return { lat, lon };
      })(),
      capacity: 15000,
      occupied: 5100 + (stationHash % 15) * 150,
      remaining: 0,
      elevationM: Math.round(station.elevationM + 115),
    },
    {
      id: 'SHL-SOUTH',
      name: 'South Foothill Logistics Park',
      ...(() => {
        const [lat, lon] = offsetLatLon(station.lat, station.lon, 178, 25);
        return { lat, lon };
      })(),
      capacity: 16500,
      occupied: 4900 + (stationHash % 12) * 140,
      remaining: 0,
      elevationM: Math.round(station.elevationM + 95),
    },
  ].map((s) => ({
    ...s,
    remaining: Math.max(400, s.capacity - s.occupied),
  }));

  const corridorBlueprints = [
    {
      id: 'COR-NE',
      name: 'Northbound Express Arterial',
      fromZone: rawZones[0],
      shelter: shelters[0],
      distanceKm: 24.6,
      baseCapacity: 4600,
      chokeBearing: 46,
      chokeDistKm: 13.5,
      chokeName: 'River Crossing Viaduct',
      weatherPenalty:
        (scenario === 'BRIDGE_CLOSURE' ? 0.58 : 0) +
        Math.min(0.42, effectiveRainMmH * 0.045 + effectiveWindKmh * 0.0045),
      factorLabel:
        scenario === 'BRIDGE_CLOSURE'
          ? 'Bridge Span Lane Restriction'
          : effectiveRainMmH >= 4
          ? 'Approach Underpass Ponding'
          : 'Crosswind Viaduct Slowdown',
      altId: 'COR-NW',
      mitigation: 'Activate reversible contraflow lane + pump underpass sump',
    },
    {
      id: 'COR-SW',
      name: 'South Terminal Beltway',
      fromZone: rawZones[1],
      shelter: shelters[3],
      distanceKm: 21.8,
      baseCapacity: 4200,
      chokeBearing: 196,
      chokeDistKm: 12.2,
      chokeName: 'Freight Interchange Merge',
      weatherPenalty: Math.min(0.46, effectiveWindKmh * 0.007 + effectiveRainMmH * 0.03),
      factorLabel:
        effectiveWindKmh >= 38
          ? 'High-Profile Vehicle Wind Hold'
          : 'Freight Signal Timing Pinch',
      altId: 'COR-SE',
      mitigation: 'Override ramp metering + divert heavy freight to outer ring',
    },
    {
      id: 'COR-NW',
      name: 'West Highland Bypass',
      fromZone: rawZones[2],
      shelter: shelters[1],
      distanceKm: 26.4,
      baseCapacity: 5400,
      chokeBearing: 295,
      chokeDistKm: 11.0,
      chokeName: 'Metro Ring Tunnel Portal',
      weatherPenalty: Math.min(0.32, effectiveRainMmH * 0.032 + extraDelaySeed * 0.01),
      factorLabel: effectiveRainMmH >= 3 ? 'Portal Runoff Merge Delay' : 'Nominal Arterial Flow',
      altId: 'COR-NE',
      mitigation: 'Open emergency shoulder lane & sync arterial green wave',
    },
    {
      id: 'COR-SE',
      name: 'East Ridge Relief Highway',
      fromZone: rawZones[3],
      shelter: shelters[2],
      distanceKm: 19.5,
      baseCapacity: 3900,
      chokeBearing: 96,
      chokeDistKm: 12.8,
      chokeName: 'Ridge Toll Plaza Pinch',
      weatherPenalty: Math.min(0.35, effectiveWindKmh * 0.0055 + Math.max(0, 10 - obs.visibilityKm) * 0.025),
      factorLabel: obs.visibilityKm < 7 ? 'Low-Visibility Escort Pacing' : 'Toll Plaza Queue',
      altId: 'COR-NW',
      mitigation: 'Lift toll barriers for free-flow evacuation throughput',
    },
  ];

  const corridors: EvacuationCorridorRoute[] = corridorBlueprints.map((bp) => {
    const forcedClosed = closedSet.has(bp.id) || (scenario === 'BRIDGE_CLOSURE' && bp.id === 'COR-NE');
    const contraflowActive = contraflowSet.has(bp.id) && !forcedClosed;

    const contraflowBoost = contraflowActive ? 1.28 : 1.0;
    const effectiveCapacityVehHr = forcedClosed
      ? 0
      : Math.max(950, Math.round(bp.baseCapacity * (1 - bp.weatherPenalty) * contraflowBoost));

    // Demand reflects evacuating households per hour based on zone population & risk tier
    const riskUrgency = bp.fromZone.riskScore / 100;
    const demandVehHr = Math.round((bp.fromZone.basePop / 9.5) * (0.48 + riskUrgency * 0.72));
    const vc = forcedClosed
      ? 2.0
      : Math.round((demandVehHr / Math.max(1, effectiveCapacityVehHr)) * 100) / 100;

    const baseTravelMin = Math.round((bp.distanceKm / 62) * 60);
    // BPR (Bureau of Public Roads) congestion curve: t = t0 * (1 + 0.15 * (V/C)^4)
    const bprFactor = forcedClosed ? 3.5 : 1 + 0.24 * Math.pow(Math.min(2.1, vc), 3.4);
    const weatherAdjustedTravelMin = Math.round(baseTravelMin * bprFactor);
    const delayMin = Math.max(0, weatherAdjustedTravelMin - baseTravelMin);

    let status: CorridorFlowStatus = 'CLEAR';
    if (forcedClosed) status = 'CLOSED';
    else if (vc >= 1.12 || delayMin >= 28) status = 'BOTTLENECK';
    else if (vc >= 0.84 || delayMin >= 14) status = 'CONGESTED';

    const [bottleneckLat, bottleneckLon] = offsetLatLon(
      station.lat,
      station.lon,
      bp.chokeBearing,
      bp.chokeDistKm
    );

    const waypoints: [number, number][] = [
      [bp.fromZone.lat, bp.fromZone.lon],
      [bottleneckLat, bottleneckLon],
      [bp.shelter.lat, bp.shelter.lon],
    ];

    return {
      id: bp.id,
      name: bp.name,
      fromZoneId: bp.fromZone.id,
      fromZoneName: bp.fromZone.name,
      destinationShelter: bp.shelter.name,
      distanceKm: bp.distanceKm,
      waypoints,
      baselineCapacityVehHr: bp.baseCapacity,
      effectiveCapacityVehHr,
      demandVehHr,
      volumeToCapacityRatio: vc,
      baseTravelMin,
      weatherAdjustedTravelMin,
      delayMin,
      status,
      bottleneckFactor: forcedClosed ? 'Corridor Closed — Reroute Required' : bp.factorLabel,
      bottleneckLat,
      bottleneckLon,
      alternateCorridorId: bp.altId,
      contraflowActive,
      forcedClosed,
    };
  });

  const bottlenecks: BottleneckNode[] = corridors.map((cor, idx) => {
    const bp = corridorBlueprints[idx];
    const severity: BottleneckNode['severity'] =
      cor.status === 'CLOSED' || cor.status === 'BOTTLENECK'
        ? 'SEVERE'
        : cor.status === 'CONGESTED'
        ? 'ELEVATED'
        : 'NOMINAL';
    const queueLengthKm =
      severity === 'SEVERE'
        ? Math.round((2.6 + cor.volumeToCapacityRatio * 2.1) * 10) / 10
        : severity === 'ELEVATED'
        ? Math.round((0.9 + cor.volumeToCapacityRatio * 1.1) * 10) / 10
        : 0.2;

    return {
      id: `BN-${idx + 1}`,
      corridorId: cor.id,
      name: bp.chokeName,
      lat: cor.bottleneckLat,
      lon: cor.bottleneckLon,
      severity,
      queueLengthKm,
      delayMin: cor.delayMin,
      cause: cor.bottleneckFactor,
      mitigationAction: bp.mitigation,
    };
  });

  // Update each zone's recommended corridor (auto-rerouting if primary is CLOSED or severe BOTTLENECK)
  const zones: EvacuationZoneRisk[] = rawZones.map((z) => {
    const primary = corridors.find((c) => c.id === z.corridorId) || corridors[0];
    const alt = corridors.find((c) => c.id === primary.alternateCorridorId) || corridors[0];
    const bestCorridor =
      primary.forcedClosed || (primary.status === 'BOTTLENECK' && alt.status !== 'CLOSED' && alt.weatherAdjustedTravelMin + 8 < primary.weatherAdjustedTravelMin)
        ? alt
        : primary;
    const totalVehicles = Math.round(z.basePop / 2.6);
    const clearanceTimeMin = bestCorridor.effectiveCapacityVehHr > 0
      ? Math.round((totalVehicles / bestCorridor.effectiveCapacityVehHr) * 60 + bestCorridor.weatherAdjustedTravelMin)
      : 180;

    return {
      id: z.id,
      name: z.name,
      sectorCode: z.sectorCode,
      bearingDeg: z.bearingDeg,
      distanceKm: z.distanceKm,
      lat: z.lat,
      lon: z.lon,
      population: z.basePop,
      primaryHazard: z.hazard,
      riskScore: z.riskScore,
      riskTier: z.riskTier,
      evacuationOrder: z.evacuationOrder,
      recommendedCorridorId: bestCorridor.id,
      clearanceTimeMin,
    };
  });

  const overallRiskScore = Math.round(
    zones.reduce((sum, z) => sum + z.riskScore, 0) / Math.max(1, zones.length)
  );
  const populationAtRisk = zones
    .filter((z) => z.evacuationOrder === 'MANDATORY' || z.evacuationOrder === 'VOLUNTARY' || z.evacuationOrder === 'STANDBY')
    .reduce((sum, z) => sum + z.population, 0);
  const mandatoryCount = zones.filter((z) => z.evacuationOrder === 'MANDATORY').length;
  const activeBottlenecksCount = bottlenecks.filter((b) => b.severity !== 'NOMINAL').length;
  const peakVcRatio = Math.max(...corridors.map((c) => c.volumeToCapacityRatio));
  const openCorridors = corridors.filter((c) => !c.forcedClosed);
  const primaryBest = (openCorridors.length > 0 ? openCorridors : corridors).reduce((best, cur) =>
    cur.weatherAdjustedTravelMin < best.weatherAdjustedTravelMin ? cur : best
  );
  const estimatedNetworkClearanceMin = Math.max(...zones.map((z) => z.clearanceTimeMin));

  return {
    stationIcao: station.icao,
    scenario,
    overallRiskScore,
    overallRiskTier: riskTierFromScore(overallRiskScore),
    populationAtRisk,
    mandatoryCount,
    activeBottlenecksCount,
    peakVcRatio,
    estimatedNetworkClearanceMin,
    primaryRecommendedCorridorId: primaryBest.id,
    zones,
    corridors,
    bottlenecks,
    shelters,
  };
}

// ── Automated CAP Alert Evacuation Route Planner (EvacuationRiskPlanner) ──

export type MobilityPhasing = 'contraflow' | 'standard' | 'medical';
export type RoutingObjective = 'fastest' | 'safest' | 'balanced';

export interface RoadNode {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface RoadSegment {
  id: string;
  name: string;
  from: string;
  to: string;
  distanceKm: number;
  capacityVehHr: number;
  hazardExposure: number;
  blockedReason?: string;
}

export interface RiskZonePolygon {
  id: string;
  label: string;
  tier: 'Extreme' | 'Moderate' | 'Advisory';
  color: string;
  fillOpacity: number;
  polygon: [number, number][];
}

export interface PopulationSectorNode {
  id: string;
  name: string;
  districtType: string;
  lat: number;
  lon: number;
  population: number;
  vulnerableCount: number;
  exposureScore: number;
  leadTimeMin: number;
  priorityTier: 'Tier 1 Immediate' | 'Tier 2 Staged' | 'Tier 3 Advisory';
  assignedRouteId: string;
  assignedShelterId: string;
}

export interface AutomatedShelterHub {
  id: string;
  name: string;
  lat: number;
  lon: number;
  capacity: number;
  baselineOccupied: number;
  assignedEvacuees: number;
  medicalSupport: string;
  elevationMarginM: number;
}

export interface AutomatedEvacuationRoute {
  id: string;
  sectorId: string;
  sectorName: string;
  shelterId: string;
  shelterName: string;
  coordinates: [number, number][];
  nodePath: string[];
  distanceKm: number;
  travelTimeMin: number;
  clearanceTimeMin: number;
  minHazardMarginKm: number;
  status: 'Optimal' | 'Congested' | 'Rerouted' | 'No Safe Path';
  rerouted: boolean;
}

export interface AutomatedEvacuationPlan {
  center: [number, number];
  roadNodes: RoadNode[];
  roadSegments: RoadSegment[];
  riskZones: RiskZonePolygon[];
  sectors: PopulationSectorNode[];
  shelters: AutomatedShelterHub[];
  routes: AutomatedEvacuationRoute[];
  summary: {
    totalPopulationAtRisk: number;
    vulnerableCohortCount: number;
    tier1ImmediateCount: number;
    avgExposureScore: number;
    totalShelterCapacity: number;
    assignedEvacueesTotal: number;
    maxClearanceTimeMin: number;
    activeClosureCount: number;
  };
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function buildRingPolygon(
  centerLat: number,
  centerLon: number,
  radiusKm: number,
  points = 16
): [number, number][] {
  const poly: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const deg = (i / points) * 360;
    poly.push(offsetLatLon(centerLat, centerLon, deg, radiusKm));
  }
  return poly;
}

export function getDefaultBlockedSegments(alert: EarlyWarningAlert): string[] {
  if (alert.event === 'Flash Flood') return ['SEG-LOW-BRIDGE'];
  if (alert.event === 'Tropical Cyclone') return ['SEG-COAST-HWY'];
  if (alert.severity === 'Emergency') return ['SEG-LOW-BRIDGE'];
  return [];
}

function findShortestPath(
  startId: string,
  targetIds: string[],
  nodes: RoadNode[],
  segments: RoadSegment[],
  blockedSet: Set<string>,
  objective: RoutingObjective
): { path: string[]; targetId: string; totalDist: number; minMarginKm: number; usedBlocked: boolean } | null {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, Array<{ to: string; weight: number; dist: number; exposure: number }>>();

  nodes.forEach((n) => adj.set(n.id, []));

  segments.forEach((seg) => {
    if (blockedSet.has(seg.id)) return;
    const safetyWeight =
      objective === 'safest'
        ? seg.distanceKm * (1 + seg.hazardExposure * 2.4)
        : objective === 'fastest'
        ? seg.distanceKm * (3800 / Math.max(1500, seg.capacityVehHr))
        : seg.distanceKm * (1 + seg.hazardExposure * 1.05);

    adj.get(seg.from)?.push({ to: seg.to, weight: safetyWeight, dist: seg.distanceKm, exposure: seg.hazardExposure });
    adj.get(seg.to)?.push({ to: seg.from, weight: safetyWeight, dist: seg.distanceKm, exposure: seg.hazardExposure });
  });

  const distCost = new Map<string, number>();
  const rawDist = new Map<string, number>();
  const maxExp = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const visited = new Set<string>();

  nodes.forEach((n) => {
    distCost.set(n.id, Infinity);
    rawDist.set(n.id, Infinity);
    maxExp.set(n.id, 0);
    prev.set(n.id, null);
  });
  distCost.set(startId, 0);
  rawDist.set(startId, 0);

  while (visited.size < nodes.length) {
    let bestId: string | null = null;
    let bestVal = Infinity;
    for (const [id, val] of distCost.entries()) {
      if (!visited.has(id) && val < bestVal) {
        bestVal = val;
        bestId = id;
      }
    }
    if (!bestId || bestVal === Infinity) break;
    visited.add(bestId);

    if (targetIds.includes(bestId)) {
      const path: string[] = [];
      let cur: string | null = bestId;
      while (cur) {
        path.unshift(cur);
        cur = prev.get(cur) ?? null;
      }
      if (path.every((id) => nodeMap.has(id))) {
        const margin = Math.max(0.8, Math.round((1 - (maxExp.get(bestId) ?? 0.3)) * 120) / 10);
        return {
          path,
          targetId: bestId,
          totalDist: Math.round((rawDist.get(bestId) ?? 0) * 10) / 10,
          minMarginKm: margin,
          usedBlocked: false,
        };
      }
    }

    for (const edge of adj.get(bestId) || []) {
      if (visited.has(edge.to)) continue;
      const alt = bestVal + edge.weight;
      if (alt < (distCost.get(edge.to) ?? Infinity)) {
        distCost.set(edge.to, alt);
        rawDist.set(edge.to, (rawDist.get(bestId) ?? 0) + edge.dist);
        maxExp.set(edge.to, Math.max(maxExp.get(bestId) ?? 0, edge.exposure));
        prev.set(edge.to, bestId);
      }
    }
  }

  return null;
}

export function computeAutomatedEvacuationPlan(
  alert: EarlyWarningAlert,
  station: WeatherStation,
  objective: RoutingObjective,
  phasing: MobilityPhasing,
  blockedSegments: string[]
): AutomatedEvacuationPlan {
  const poly = alert.polygon && alert.polygon.length > 0 ? alert.polygon : [];
  const centerLat =
    poly.length > 0
      ? poly.reduce((s, p) => s + p[0], 0) / poly.length
      : station.lat;
  const centerLon =
    poly.length > 0
      ? poly.reduce((s, p) => s + p[1], 0) / poly.length
      : station.lon;
  const center: [number, number] = [
    Math.round(centerLat * 10000) / 10000,
    Math.round(centerLon * 10000) / 10000,
  ];

  const severityScore =
    alert.severity === 'Emergency'
      ? 88
      : alert.severity === 'Warning'
      ? 72
      : alert.severity === 'Watch'
      ? 55
      : 38;

  const riskZones: RiskZonePolygon[] = [
    {
      id: 'RZ-EXTREME',
      label: `${alert.event} Core Impact Zone (Extreme)`,
      tier: 'Extreme',
      color: '#ef4444',
      fillOpacity: 0.24,
      polygon: poly.length >= 3 ? poly : buildRingPolygon(center[0], center[1], 4.8),
    },
    {
      id: 'RZ-MODERATE',
      label: 'Secondary Surge / Runoff Buffer (Moderate)',
      tier: 'Moderate',
      color: '#f59e0b',
      fillOpacity: 0.14,
      polygon: buildRingPolygon(center[0], center[1], 9.2),
    },
    {
      id: 'RZ-ADVISORY',
      label: 'Outer Evacuation Staging Perimeter (Advisory)',
      tier: 'Advisory',
      color: '#38bdf8',
      fillOpacity: 0.08,
      polygon: buildRingPolygon(center[0], center[1], 14.5),
    },
  ];

  // Population Sectors around hazard footprint
  const basePopTotal = Math.max(18000, alert.affectedPopulation || 68000);
  const sectorDefs = [
    {
      id: 'SEC-CORE',
      name: `${station.city} River Basin`,
      districtType: 'Dense Lowland Residential',
      bearing: 155,
      distKm: 3.4,
      share: 0.34,
      vulnRate: 0.21,
      exposure: Math.min(97, severityScore + 7),
      leadMin: 25,
      tier: 'Tier 1 Immediate' as const,
    },
    {
      id: 'SEC-PORT',
      name: 'Industrial & Transit Hub',
      districtType: 'Logistics & Workforce',
      bearing: 235,
      distKm: 4.5,
      share: 0.25,
      vulnRate: 0.14,
      exposure: Math.min(94, severityScore + 2),
      leadMin: 35,
      tier: severityScore >= 65 ? ('Tier 1 Immediate' as const) : ('Tier 2 Staged' as const),
    },
    {
      id: 'SEC-METRO',
      name: `${station.city} Central District`,
      districtType: 'Mixed Urban High-Density',
      bearing: 35,
      distKm: 5.1,
      share: 0.26,
      vulnRate: 0.18,
      exposure: Math.max(40, severityScore - 9),
      leadMin: 55,
      tier: 'Tier 2 Staged' as const,
    },
    {
      id: 'SEC-EAST',
      name: 'East Terrace Foothills',
      districtType: 'Suburban Perimeter',
      bearing: 88,
      distKm: 7.4,
      share: 0.15,
      vulnRate: 0.12,
      exposure: Math.max(24, severityScore - 26),
      leadMin: 80,
      tier: 'Tier 3 Advisory' as const,
    },
  ];

  // Junction nodes
  const junctionDefs = [
    { id: 'JCT-N', name: 'North Arterial Junction', bearing: 10, distKm: 9.8 },
    { id: 'JCT-W', name: 'West Bypass Interchange', bearing: 275, distKm: 9.4 },
    { id: 'JCT-S', name: 'South Beltway Merge', bearing: 190, distKm: 10.2 },
    { id: 'JCT-E', name: 'East Ridge Plaza', bearing: 92, distKm: 11.4 },
  ];

  // Safe Shelters on elevated ground
  const shelterDefs: AutomatedShelterHub[] = [
    {
      id: 'SH-NORTH',
      name: 'North Ridge Stadium Shelter',
      ...(() => {
        const [lat, lon] = offsetLatLon(center[0], center[1], 14, 17.5);
        return { lat, lon };
      })(),
      capacity: Math.round(basePopTotal * 0.36),
      baselineOccupied: Math.round(basePopTotal * 0.04),
      assignedEvacuees: 0,
      medicalSupport: 'Level-1 Trauma & Triage',
      elevationMarginM: 142,
    },
    {
      id: 'SH-WEST',
      name: 'West Highland Civic Center',
      ...(() => {
        const [lat, lon] = offsetLatLon(center[0], center[1], 286, 18.2);
        return { lat, lon };
      })(),
      capacity: Math.round(basePopTotal * 0.34),
      baselineOccupied: Math.round(basePopTotal * 0.03),
      assignedEvacuees: 0,
      medicalSupport: 'Mobile Medical Unit',
      elevationMarginM: 168,
    },
    {
      id: 'SH-EAST',
      name: 'East Plateau University Hub',
      ...(() => {
        const [lat, lon] = offsetLatLon(center[0], center[1], 78, 18.8);
        return { lat, lon };
      })(),
      capacity: Math.round(basePopTotal * 0.28),
      baselineOccupied: Math.round(basePopTotal * 0.025),
      assignedEvacuees: 0,
      medicalSupport: 'Ambulatory Care',
      elevationMarginM: 118,
    },
    {
      id: 'SH-SOUTH',
      name: 'South Foothill Fairgrounds',
      ...(() => {
        const [lat, lon] = offsetLatLon(center[0], center[1], 176, 19.6);
        return { lat, lon };
      })(),
      capacity: Math.round(basePopTotal * 0.26),
      baselineOccupied: Math.round(basePopTotal * 0.02),
      assignedEvacuees: 0,
      medicalSupport: 'Red Cross Staging',
      elevationMarginM: 96,
    },
  ];

  const roadNodes: RoadNode[] = [
    ...sectorDefs.map((s) => {
      const [lat, lon] = offsetLatLon(center[0], center[1], s.bearing, s.distKm);
      return { id: s.id, name: s.name, lat, lon };
    }),
    ...junctionDefs.map((j) => {
      const [lat, lon] = offsetLatLon(center[0], center[1], j.bearing, j.distKm);
      return { id: j.id, name: j.name, lat, lon };
    }),
    ...shelterDefs.map((sh) => ({ id: sh.id, name: sh.name, lat: sh.lat, lon: sh.lon })),
  ];

  const nodeLookup = new Map(roadNodes.map((n) => [n.id, n]));
  const segSpecs: Array<{
    id: string;
    name: string;
    from: string;
    to: string;
    cap: number;
    hazard: number;
    reason?: string;
  }> = [
    { id: 'SEG-LOW-BRIDGE', name: 'Basin Low-Water Viaduct', from: 'SEC-CORE', to: 'JCT-S', cap: 3400, hazard: 0.78, reason: 'Flash Runoff Overtopping' },
    { id: 'SEG-CORE-WEST', name: 'Basin West Connector', from: 'SEC-CORE', to: 'JCT-W', cap: 3900, hazard: 0.42 },
    { id: 'SEG-CORE-METRO', name: 'Central Spine Boulevard', from: 'SEC-CORE', to: 'SEC-METRO', cap: 4200, hazard: 0.48 },
    { id: 'SEG-COAST-HWY', name: 'Port Causeway Express', from: 'SEC-PORT', to: 'JCT-S', cap: 3600, hazard: 0.72, reason: 'Surge & Crosswind Closure' },
    { id: 'SEG-PORT-WEST', name: 'Freight West Bypass', from: 'SEC-PORT', to: 'JCT-W', cap: 4400, hazard: 0.36 },
    { id: 'SEG-METRO-NORTH', name: 'Northbound Expressway', from: 'SEC-METRO', to: 'JCT-N', cap: 5100, hazard: 0.31 },
    { id: 'SEG-METRO-EAST', name: 'East Cross Arterial', from: 'SEC-METRO', to: 'SEC-EAST', cap: 4000, hazard: 0.29 },
    { id: 'SEG-EAST-JCT', name: 'Foothill Ridge Highway', from: 'SEC-EAST', to: 'JCT-E', cap: 3800, hazard: 0.22 },
    { id: 'SEG-RING-NW', name: 'Northwest Perimeter Ring', from: 'JCT-N', to: 'JCT-W', cap: 4800, hazard: 0.19 },
    { id: 'SEG-RING-NE', name: 'Northeast Ridge Ring', from: 'JCT-N', to: 'JCT-E', cap: 4500, hazard: 0.21 },
    { id: 'SEG-RING-SW', name: 'Southwest Outer Belt', from: 'JCT-W', to: 'JCT-S', cap: 4200, hazard: 0.28 },
    { id: 'SEG-RING-SE', name: 'Southeast Foothill Link', from: 'JCT-S', to: 'JCT-E', cap: 3900, hazard: 0.25 },
    { id: 'SEG-SH-N', name: 'North Ridge Approach', from: 'JCT-N', to: 'SH-NORTH', cap: 5400, hazard: 0.11 },
    { id: 'SEG-SH-W', name: 'West Highland Spur', from: 'JCT-W', to: 'SH-WEST', cap: 5000, hazard: 0.12 },
    { id: 'SEG-SH-E', name: 'East Plateau Parkway', from: 'JCT-E', to: 'SH-EAST', cap: 4700, hazard: 0.14 },
    { id: 'SEG-SH-S', name: 'South Fairgrounds Arterial', from: 'JCT-S', to: 'SH-SOUTH', cap: 4400, hazard: 0.18 },
  ];

  const phasingCapBoost = phasing === 'contraflow' ? 1.45 : phasing === 'medical' ? 1.15 : 1.0;

  const roadSegments: RoadSegment[] = segSpecs.map((sp) => {
    const n1 = nodeLookup.get(sp.from)!;
    const n2 = nodeLookup.get(sp.to)!;
    return {
      id: sp.id,
      name: sp.name,
      from: sp.from,
      to: sp.to,
      distanceKm: haversineKm(n1.lat, n1.lon, n2.lat, n2.lon),
      capacityVehHr: Math.round(sp.cap * phasingCapBoost),
      hazardExposure: sp.hazard,
      blockedReason: sp.reason,
    };
  });

  const blockedSet = new Set(blockedSegments);
  const shelterIds = shelterDefs.map((s) => s.id);
  const routes: AutomatedEvacuationRoute[] = [];
  const sectors: PopulationSectorNode[] = [];

  sectorDefs.forEach((sec, idx) => {
    const secNode = nodeLookup.get(sec.id)!;
    const pop = Math.round(basePopTotal * sec.share);
    const vuln = Math.round(pop * sec.vulnRate);

    // Compare open-network optimal route vs blocked-network route to detect rerouting
    const baselineRes = findShortestPath(sec.id, shelterIds, roadNodes, roadSegments, new Set(), objective);
    const activeRes = findShortestPath(sec.id, shelterIds, roadNodes, roadSegments, blockedSet, objective);

    const routeId = `RT-0${idx + 1}`;
    const shelterMap = new Map(shelterDefs.map((sh) => [sh.id, sh]));

    if (!activeRes) {
      routes.push({
        id: routeId,
        sectorId: sec.id,
        sectorName: sec.name,
        shelterId: shelterDefs[0].id,
        shelterName: 'Isolated — Air/Water Rescue Needed',
        coordinates: [],
        nodePath: [sec.id],
        distanceKm: 0,
        travelTimeMin: 0,
        clearanceTimeMin: 240,
        minHazardMarginKm: 0,
        status: 'No Safe Path',
        rerouted: true,
      });
      sectors.push({
        id: sec.id,
        name: sec.name,
        districtType: sec.districtType,
        lat: secNode.lat,
        lon: secNode.lon,
        population: pop,
        vulnerableCount: vuln,
        exposureScore: sec.exposure,
        leadTimeMin: sec.leadMin,
        priorityTier: sec.tier,
        assignedRouteId: routeId,
        assignedShelterId: shelterDefs[0].id,
      });
      return;
    }

    const chosenShelter = shelterMap.get(activeRes.targetId) || shelterDefs[0];
    chosenShelter.assignedEvacuees += pop;

    const rerouted =
      Boolean(baselineRes && activeRes.path.join('>') !== baselineRes.path.join('>'));

    const speedKmh = phasing === 'contraflow' ? 54 : phasing === 'medical' ? 48 : 42;
    const travelTimeMin = Math.max(8, Math.round((activeRes.totalDist / speedKmh) * 60));
    const vehicles = pop / 2.5;
    const hourlyCap = 3600 * phasingCapBoost;
    const clearanceTimeMin = Math.round((vehicles / hourlyCap) * 60 + travelTimeMin);

    const status: AutomatedEvacuationRoute['status'] = rerouted
      ? 'Rerouted'
      : clearanceTimeMin > 95
      ? 'Congested'
      : 'Optimal';

    const coordinates: [number, number][] = activeRes.path.map((nid) => {
      const n = nodeLookup.get(nid)!;
      return [n.lat, n.lon];
    });

    routes.push({
      id: routeId,
      sectorId: sec.id,
      sectorName: sec.name,
      shelterId: chosenShelter.id,
      shelterName: chosenShelter.name,
      coordinates,
      nodePath: activeRes.path,
      distanceKm: activeRes.totalDist,
      travelTimeMin,
      clearanceTimeMin,
      minHazardMarginKm: activeRes.minMarginKm,
      status,
      rerouted,
    });

    sectors.push({
      id: sec.id,
      name: sec.name,
      districtType: sec.districtType,
      lat: secNode.lat,
      lon: secNode.lon,
      population: pop,
      vulnerableCount: vuln,
      exposureScore: sec.exposure,
      leadTimeMin: sec.leadMin,
      priorityTier: sec.tier,
      assignedRouteId: routeId,
      assignedShelterId: chosenShelter.id,
    });
  });

  const totalPopulationAtRisk = sectors.reduce((s, sec) => s + sec.population, 0);
  const vulnerableCohortCount = sectors.reduce((s, sec) => s + sec.vulnerableCount, 0);
  const tier1ImmediateCount = sectors
    .filter((s) => s.priorityTier === 'Tier 1 Immediate')
    .reduce((s, sec) => s + sec.population, 0);
  const avgExposureScore = Math.round(
    sectors.reduce((s, sec) => s + sec.exposureScore, 0) / Math.max(1, sectors.length)
  );
  const totalShelterCapacity = shelterDefs.reduce((s, sh) => s + sh.capacity, 0);
  const assignedEvacueesTotal = shelterDefs.reduce((s, sh) => s + sh.assignedEvacuees, 0);
  const maxClearanceTimeMin = Math.max(...routes.map((r) => r.clearanceTimeMin));

  return {
    center,
    roadNodes,
    roadSegments,
    riskZones,
    sectors,
    shelters: shelterDefs,
    routes,
    summary: {
      totalPopulationAtRisk,
      vulnerableCohortCount,
      tier1ImmediateCount,
      avgExposureScore,
      totalShelterCapacity,
      assignedEvacueesTotal,
      maxClearanceTimeMin,
      activeClosureCount: blockedSegments.length,
    },
  };
}

// ── Corridor-Focused Doppler Radar Coverage Analytics (Ops Evacuation Planner) ──

export interface RadarEchoCellNode {
  lat: number;
  lon: number;
  dbz: number;
  radiusKm: number;
  velocityMs: number;
}

export interface CorridorRadarCoverage {
  corridorId: string;
  peakDbz: number;
  meanDbz: number;
  precipRateMmH: number;
  coveragePct: number;
  convectiveCellThreat: 'EXTREME' | 'SEVERE' | 'MODERATE' | 'LOW';
  criticalSegmentLabel: string;
  echoCells: RadarEchoCellNode[];
}

export interface RegionalCorridorRadarOverlay {
  stationIcao: string;
  beamElevationDeg: number;
  maxRangeKm: number;
  sweepFrameId: string;
  echoField: RadarEchoCellNode[];
  basinEchoField: RadarEchoCellNode[];
  byCorridor: Record<string, CorridorRadarCoverage>;
  networkCoveragePct: number;
  corridorsImpactedCount: number;
}

function pointToSegmentDistKm(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const latScale = 110.574;
  const lonScale = Math.max(25, Math.cos((pLat * Math.PI) / 180) * 111.32);
  const px = (pLon - aLon) * lonScale;
  const py = (pLat - aLat) * latScale;
  const bx = (bLon - aLon) * lonScale;
  const by = (bLat - aLat) * latScale;
  const lenSq = bx * bx + by * by;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / lenSq)) : 0;
  const dx = px - t * bx;
  const dy = py - t * by;
  return Math.sqrt(dx * dx + dy * dy);
}

export function computeCorridorRadarCoverage(params: {
  station: WeatherStation;
  obs: CurrentObservation;
  report: EvacuationAssessmentReport;
  radarFrame?: RadarSweepFrame;
  slotIdx?: number;
}): RegionalCorridorRadarOverlay {
  const { station, obs, report, radarFrame, slotIdx = 0 } = params;
  const scenario = report.scenario;
  const rainFloorDbz =
    scenario === 'FLASH_FLOOD'
      ? 42
      : scenario === 'GALE_SURGE'
      ? 35
      : obs.precipRateMmH >= 3
      ? 34
      : obs.precipRateMmH >= 0.8
      ? 24
      : 14;

  // Project regional Doppler radar gates into a 32 km evacuation envelope around the station
  const rawEchoField: RadarEchoCellNode[] = [];
  if (radarFrame && radarFrame.points.length > 0) {
    const stride = Math.max(1, Math.floor(radarFrame.points.length / 240));
    for (let i = 0; i < radarFrame.points.length; i += stride) {
      const pt = radarFrame.points[i];
      const regionalDistKm = 2.4 + (pt.rangeKm / Math.max(80, radarFrame.maxRangeKm)) * 28.5;
      const rotatedAz = (pt.azimuthDeg + slotIdx * 9) % 360;
      const [lat, lon] = offsetLatLon(station.lat, station.lon, rotatedAz, regionalDistKm);
      const boost =
        scenario === 'FLASH_FLOOD'
          ? 12
          : scenario === 'GALE_SURGE'
          ? 7
          : obs.precipRateMmH >= 2.5
          ? 6
          : 0;
      const adjDbz = Math.min(68, Math.max(12, pt.dbz - 8 + boost));
      if (adjDbz >= 15) {
        rawEchoField.push({
          lat,
          lon,
          dbz: adjDbz,
          radiusKm: 2.2 + (adjDbz / 68) * 1.9,
          velocityMs: pt.velocityMs,
        });
      }
    }
  }

  // Ensure convective/precip cores are also anchored near active bottlenecks under stress modes
  report.corridors.forEach((cor, idx) => {
    const scenarioBoost =
      scenario === 'FLASH_FLOOD' && idx === 0
        ? 54
        : scenario === 'GALE_SURGE' && idx === 1
        ? 49
        : scenario === 'BRIDGE_CLOSURE' && idx === 0
        ? 46
        : rainFloorDbz + ((idx * 7 + slotIdx * 3) % 18);
    rawEchoField.push({
      lat: cor.bottleneckLat,
      lon: cor.bottleneckLon,
      dbz: Math.min(66, scenarioBoost),
      radiusKm: 3.1,
      velocityMs: Math.round((obs.windSpeedKmh / 3.6) * 10) / 10,
    });
  });

  // Filter echoField strictly to points within 6.2 km of any regional evacuation corridor
  const echoField = rawEchoField.filter((node) =>
    report.corridors.some((cor) => {
      for (let i = 0; i < cor.waypoints.length - 1; i++) {
        const d = pointToSegmentDistKm(
          node.lat,
          node.lon,
          cor.waypoints[i][0],
          cor.waypoints[i][1],
          cor.waypoints[i + 1][0],
          cor.waypoints[i + 1][1]
        );
        if (d <= 6.2) return true;
      }
      return false;
    })
  );

  const byCorridor: Record<string, CorridorRadarCoverage> = {};
  let totalCov = 0;
  let impactedCount = 0;

  report.corridors.forEach((cor, idx) => {
    const matched = echoField.filter((node) => {
      for (let i = 0; i < cor.waypoints.length - 1; i++) {
        const d = pointToSegmentDistKm(
          node.lat,
          node.lon,
          cor.waypoints[i][0],
          cor.waypoints[i][1],
          cor.waypoints[i + 1][0],
          cor.waypoints[i + 1][1]
        );
        if (d <= 5.2) return true;
      }
      return false;
    });

    const peakDbz =
      matched.length > 0
        ? Math.max(...matched.map((m) => m.dbz))
        : rainFloorDbz;
    const meanDbz =
      matched.length > 0
        ? Math.round(matched.reduce((s, m) => s + m.dbz, 0) / matched.length)
        : rainFloorDbz;

    // Marshall-Palmer Z-R relation: Z = 200 * R^1.6 => R = (10^(dBZ/10) / 200)^(1/1.6)
    const zLinear = Math.pow(10, peakDbz / 10);
    const precipRateMmH = Math.round(Math.pow(zLinear / 200, 1 / 1.6) * 10) / 10;

    // C-band radar line-of-sight coverage along corridor (penalized lightly by ridge terrain)
    const coveragePct = Math.max(
      88,
      Math.min(99, 98 - (station.elevationM > 1500 ? 3 : 1) - (idx % 3) * 2)
    );
    totalCov += coveragePct;

    const convectiveCellThreat: CorridorRadarCoverage['convectiveCellThreat'] =
      peakDbz >= 52
        ? 'EXTREME'
        : peakDbz >= 42
        ? 'SEVERE'
        : peakDbz >= 30
        ? 'MODERATE'
        : 'LOW';

    if (peakDbz >= 36) impactedCount += 1;

    byCorridor[cor.id] = {
      corridorId: cor.id,
      peakDbz,
      meanDbz,
      precipRateMmH,
      coveragePct,
      convectiveCellThreat,
      criticalSegmentLabel:
        peakDbz >= 45
          ? `${cor.bottleneckFactor} (${peakDbz} dBZ core)`
          : peakDbz >= 32
          ? `Moderate Precip Swath (${peakDbz} dBZ)`
          : `Light / Clear Radar Return (${peakDbz} dBZ)`,
      echoCells: matched,
    };
  });

  return {
    stationIcao: station.icao,
    beamElevationDeg: radarFrame?.elevationDeg ?? 0.5,
    maxRangeKm: 32,
    sweepFrameId: radarFrame?.id ?? 'FRAME-1',
    echoField,
    basinEchoField: rawEchoField,
    byCorridor,
    networkCoveragePct: Math.round(totalCov / Math.max(1, report.corridors.length)),
    corridorsImpactedCount: impactedCount,
  };
}

export function exportEvacuationPlanToKml(report: EvacuationAssessmentReport, stationName: string): string {
  const placemarks = [
    ...report.shelters.map(
      (sh) => `    <Placemark>
      <name>${escapeXml(sh.id)}: ${escapeXml(sh.name)}</name>
      <description>${escapeXml(`Emergency Assembly Shelter. Capacity: ${sh.capacity.toLocaleString()}, Occupied: ${sh.occupied.toLocaleString()}, Elevation: ${sh.elevationM}m`)}</description>
      <Point>
        <coordinates>${sh.lon},${sh.lat},0</coordinates>
      </Point>
    </Placemark>`
    ),
    ...report.bottlenecks.map(
      (bn) => `    <Placemark>
      <name>Bottleneck ${escapeXml(bn.id)}: ${escapeXml(bn.name)}</name>
      <description>${escapeXml(`Corridor ${bn.corridorId}. Severity: ${bn.severity}, Delay: +${bn.delayMin} min, Queue: ${bn.queueLengthKm} km. Cause: ${bn.cause}`)}</description>
      <Point>
        <coordinates>${bn.lon},${bn.lat},0</coordinates>
      </Point>
    </Placemark>`
    ),
    ...report.corridors.map(
      (cor) => `    <Placemark>
      <name>Corridor ${escapeXml(cor.id)}: ${escapeXml(cor.name)}</name>
      <description>${escapeXml(`Status: ${cor.status}, V/C: ${cor.volumeToCapacityRatio}, ETA: ${cor.weatherAdjustedTravelMin} min, Destination: ${cor.destinationShelter}`)}</description>
      <LineString>
        <tessellate>1</tessellate>
        <coordinates>
          ${cor.waypoints.map(([lat, lon]) => `${lon},${lat},0`).join('\n          ')}
        </coordinates>
      </LineString>
    </Placemark>`
    ),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(`Evacuation Plan - ${stationName} (${report.stationIcao})`)}</name>
    <description>${escapeXml(`Scenario: ${report.scenario} | Overall Risk: ${report.overallRiskScore}/100 (${report.overallRiskTier}) | Population Exposed: ${report.populationAtRisk.toLocaleString()}`)}</description>
${placemarks.join('\n')}
  </Document>
</kml>`;
}



