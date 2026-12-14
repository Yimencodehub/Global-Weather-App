import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertOctagon,
  Building2,
  Check,
  Download,
  MapPin,
  Navigation,
  RefreshCw,
  Route,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { EarlyWarningAlert, WeatherStation } from '../types/weather';
import {
  computeAutomatedEvacuationPlan,
  getDefaultBlockedSegments,
  MobilityPhasing,
  RoutingObjective,
} from '../utils/evacuationRouting';
import { safeFlyTo } from '../utils/spatialExport';

interface EvacuationRiskPlannerProps {
  alert: EarlyWarningAlert;
  station: WeatherStation;
  onAttachRoutesToAlert?: (alertId: string, routeDirective: string) => void;
}

const ROUTE_COLORS = ['#22d3ee', '#34d399', '#a855f7', '#38bdf8', '#f472b6'];

export const EvacuationRiskPlanner: React.FC<EvacuationRiskPlannerProps> = ({
  alert,
  station,
  onAttachRoutesToAlert,
}) => {
  const [objective, setObjective] = useState<RoutingObjective>('balanced');
  const [phasing, setPhasing] = useState<MobilityPhasing>('contraflow');
  const [blockedSegments, setBlockedSegments] = useState<string[]>(() =>
    getDefaultBlockedSegments(alert)
  );
  const [selectedSectorId, setSelectedSectorId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'sectors' | 'routes' | 'corridors'>('sectors');
  const [showRiskZones, setShowRiskZones] = useState(true);
  const [showRoadNetwork, setShowRoadNetwork] = useState(true);
  const [exportSaved, setExportSaved] = useState<'geojson' | 'csv' | null>(null);
  const [attachedToCap, setAttachedToCap] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const prevAlertIdRef = useRef<string>(alert.id);

  // Reset default road closures when switching between alerts
  useEffect(() => {
    if (prevAlertIdRef.current !== alert.id) {
      prevAlertIdRef.current = alert.id;
      setBlockedSegments(getDefaultBlockedSegments(alert));
      setSelectedSectorId(null);
      setAttachedToCap(false);
    }
  }, [alert]);

  const plan = useMemo(
    () => computeAutomatedEvacuationPlan(alert, station, objective, phasing, blockedSegments),
    [alert, station, objective, phasing, blockedSegments]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: plan.center,
      zoom: 11,
      zoomControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && mapContainerRef.current
        ? new ResizeObserver(() => map.invalidateSize({ animate: false }))
        : null;
    if (resizeObserver && mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-center map when alert changes
  useEffect(() => {
    safeFlyTo(mapRef.current, plan.center[0], plan.center[1], 11, { duration: 0.9 });
  }, [alert.id, plan.center[0], plan.center[1]]);

  // Render Risk Zones, Road Network, Evacuation Routes, Risk Sectors, and Safe Shelters
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    const nodeLookup = Object.fromEntries(plan.roadNodes.map((n) => [n.id, n]));

    // 1. Multi-Tier Hazard & Population Risk Polygons
    if (showRiskZones) {
      plan.riskZones.forEach((zone) => {
        L.polygon(zone.polygon, {
          color: zone.color,
          weight: zone.tier === 'Extreme' ? 2 : 1.2,
          dashArray: zone.tier === 'Advisory' ? '5,5' : undefined,
          fillColor: zone.color,
          fillOpacity: zone.fillOpacity,
        })
          .bindTooltip(zone.label, { sticky: true })
          .addTo(group);
      });
    }

    // 2. Underlying Regional Road Network (clickable to simulate closure)
    if (showRoadNetwork) {
      plan.roadSegments.forEach((seg) => {
        const fromN = nodeLookup[seg.from];
        const toN = nodeLookup[seg.to];
        if (!fromN || !toN) return;
        const isBlocked = blockedSegments.includes(seg.id);

        const line = L.polyline(
          [
            [fromN.lat, fromN.lon],
            [toN.lat, toN.lon],
          ],
          {
            color: isBlocked ? '#f43f5e' : '#334155',
            weight: isBlocked ? 3 : 1.6,
            dashArray: isBlocked ? '6,5' : undefined,
            opacity: isBlocked ? 0.95 : 0.65,
          }
        )
          .on('click', () => toggleRoadSegment(seg.id))
          .bindTooltip(
            isBlocked
              ? `${seg.name} — BLOCKED (${seg.blockedReason || 'Hazard Closure'}) · Click to reopen`
              : `${seg.name} · ${seg.distanceKm} km · Cap ${seg.capacityVehHr} veh/h · Click to simulate closure`,
            { sticky: true }
          )
          .addTo(group);

        if (isBlocked) {
          const midLat = (fromN.lat + toN.lat) / 2;
          const midLon = (fromN.lon + toN.lon) / 2;
          const blockIcon = L.divIcon({
            className: 'evac-road-block',
            html: `<div style="width:18px;height:18px;border-radius:9999px;background:#be123c;border:1.5px solid #fda4af;color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.6);">✕</div>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          });
          L.marker([midLat, midLon], { icon: blockIcon })
            .on('click', () => toggleRoadSegment(seg.id))
            .bindTooltip(`Road Blocked: ${seg.name} (Click to reopen)`, { direction: 'top' })
            .addTo(group);
        }
        void line;
      });
    }

    // 3. Automated Optimal Evacuation Corridors
    plan.routes.forEach((route, idx) => {
      if (route.coordinates.length < 2) return;
      const isSelected = selectedSectorId === route.sectorId;
      const color = route.rerouted ? '#f59e0b' : ROUTE_COLORS[idx % ROUTE_COLORS.length];

      L.polyline(route.coordinates, {
        color,
        weight: isSelected ? 5.5 : selectedSectorId ? 2.2 : 3.6,
        opacity: isSelected ? 1 : selectedSectorId ? 0.45 : 0.9,
      })
        .on('click', () => setSelectedSectorId(route.sectorId))
        .bindTooltip(
          `${route.id}: ${route.sectorName} → ${route.shelterName} (${route.distanceKm} km · ${route.travelTimeMin} min · ${route.status})`,
          { sticky: true }
        )
        .addTo(group);
    });

    // 4. Population Risk Sector Nodes
    plan.sectors.forEach((sec) => {
      const isSelected = selectedSectorId === sec.id;
      const fill =
        sec.priorityTier === 'Tier 1 Immediate'
          ? '#ef4444'
          : sec.priorityTier === 'Tier 2 Staged'
          ? '#f59e0b'
          : '#38bdf8';
      const radius = 8 + (sec.population / Math.max(1, plan.summary.totalPopulationAtRisk)) * 24;

      L.circleMarker([sec.lat, sec.lon], {
        radius: isSelected ? radius + 3 : radius,
        color: isSelected ? '#ffffff' : '#0f172a',
        weight: isSelected ? 2.5 : 1.5,
        fillColor: fill,
        fillOpacity: 0.82,
      })
        .on('click', () => setSelectedSectorId(isSelected ? null : sec.id))
        .bindTooltip(
          `${sec.name} · Pop ${sec.population.toLocaleString()} · Exposure ${sec.exposureScore}/100 · ${sec.priorityTier}`,
          { direction: 'top' }
        )
        .addTo(group);
    });

    // 5. Safe Emergency Shelters
    plan.shelters.forEach((sh) => {
      const totalOcc = sh.baselineOccupied + sh.assignedEvacuees;
      const pct = Math.min(100, Math.round((totalOcc / Math.max(1, sh.capacity)) * 100));
      const overCap = totalOcc > sh.capacity;

      const shelterIcon = L.divIcon({
        className: 'evac-shelter-pin',
        html: `<div style="display:flex;align-items:center;gap:4px;padding:3px 7px;border-radius:6px;background:rgba(6,10,20,0.94);border:1.5px solid ${
          overCap ? '#f59e0b' : '#10b981'
        };color:#ecfdf5;font-family:monospace;font-size:10px;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.6);">
          <span style="color:${overCap ? '#fbbf24' : '#34d399'};font-weight:700;">⛨ ${sh.id.replace('SH-', '')}</span>
          <span style="color:#cbd5e1;">${pct}%</span>
        </div>`,
        iconSize: [90, 22],
        iconAnchor: [45, 11],
      });

      L.marker([sh.lat, sh.lon], { icon: shelterIcon })
        .bindTooltip(
          `${sh.name} (${sh.medicalSupport}) · Assigned: ${sh.assignedEvacuees.toLocaleString()} / Avail: ${(
            sh.capacity - sh.baselineOccupied
          ).toLocaleString()} · +${sh.elevationMarginM}m elevation`,
          { direction: 'top' }
        )
        .addTo(group);
    });
  }, [plan, blockedSegments, selectedSectorId, showRiskZones, showRoadNetwork]);

  const toggleRoadSegment = (segmentId: string) => {
    setBlockedSegments((prev) =>
      prev.includes(segmentId) ? prev.filter((id) => id !== segmentId) : [...prev, segmentId]
    );
  };

  const handleFocusSector = (sectorId: string, lat: number, lon: number) => {
    setSelectedSectorId((prev) => (prev === sectorId ? null : sectorId));
    safeFlyTo(mapRef.current, lat, lon, 12, { duration: 0.7 });
  };

  const handleExportPlan = (format: 'geojson' | 'csv') => {
    const stamp = new Date().toISOString().slice(0, 10);
    let content = '';
    let mime = 'text/plain;charset=utf-8;';

    if (format === 'geojson') {
      const features = [
        ...plan.routes.map((r) => ({
          type: 'Feature',
          properties: {
            featureType: 'EvacuationRoute',
            routeId: r.id,
            sector: r.sectorName,
            shelter: r.shelterName,
            distanceKm: r.distanceKm,
            travelTimeMin: r.travelTimeMin,
            clearanceTimeMin: r.clearanceTimeMin,
            status: r.status,
          },
          geometry: {
            type: 'LineString',
            coordinates: r.coordinates.map(([lat, lon]) => [lon, lat]),
          },
        })),
        ...plan.shelters.map((sh) => ({
          type: 'Feature',
          properties: {
            featureType: 'EmergencyShelter',
            id: sh.id,
            name: sh.name,
            capacity: sh.capacity,
            assignedEvacuees: sh.assignedEvacuees,
            medicalSupport: sh.medicalSupport,
          },
          geometry: {
            type: 'Point',
            coordinates: [sh.lon, sh.lat],
          },
        })),
      ];
      content = JSON.stringify({ type: 'FeatureCollection', alertId: alert.id, features }, null, 2);
      mime = 'application/geo+json;charset=utf-8;';
    } else {
      const header =
        'route_id,sector_id,sector_name,population,exposure_score,priority_tier,shelter_id,shelter_name,distance_km,travel_eta_min,clearance_min,status';
      const rows = plan.routes.map((r) => {
        const sec = plan.sectors.find((s) => s.id === r.sectorId);
        return `${r.id},${r.sectorId},"${r.sectorName}",${sec?.population ?? 0},${sec?.exposureScore ?? 0},"${sec?.priorityTier ?? ''}",${r.shelterId},"${r.shelterName}",${r.distanceKm},${r.travelTimeMin},${r.clearanceTimeMin},${r.status}`;
      });
      content = [header, ...rows].join('\n');
      mime = 'text/csv;charset=utf-8;';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `evacuation-plan-${alert.id}-${stamp}.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportSaved(format);
    setTimeout(() => setExportSaved(null), 2000);
  };

  const handleAttachToCap = () => {
    if (!onAttachRoutesToAlert) return;
    const directives = plan.routes
      .map(
        (r) =>
          `${r.id} (${r.sectorName} -> ${r.shelterName}: ${r.distanceKm}km, ${r.travelTimeMin}m ETA, ${r.status})`
      )
      .join(' | ');
    onAttachRoutesToAlert(
      alert.id,
      `[AUTOMATED EVACUATION DIRECTIVE · ${phasing.toUpperCase()} / ${objective.toUpperCase()}]: ${directives}`
    );
    setAttachedToCap(true);
    setTimeout(() => setAttachedToCap(false), 3000);
  };

  return (
    <div className="bg-[#0b1324] border border-slate-800/90 rounded-xl p-4 space-y-4">
      {/* ── 1. MODULE HEADER & AUTOMATED ROUTING CONTROLS ── */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-800/90 pb-3.5">
        <div>
          <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
            <Route className="w-4 h-4 text-cyan-400" />
            Automated Evacuation Route Planning & Population Risk Mapping
          </h3>
          <div className="text-xs text-slate-400 font-mono mt-1 tabular-nums">
            <span className="text-cyan-300 font-semibold">{alert.id}</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span>{alert.event} ({alert.severity})</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span>{alert.areaDesc}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          {/* Routing Objective Selector */}
          <div className="flex items-center bg-[#060a14] border border-slate-800 p-1 rounded-lg">
            {(
              [
                { id: 'fastest', label: 'Fastest' },
                { id: 'safest', label: 'Max Safety' },
                { id: 'balanced', label: 'Balanced Load' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setObjective(opt.id)}
                className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                  objective === opt.id
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Traffic Phasing Selector */}
          <select
            value={phasing}
            onChange={(e) => setPhasing(e.target.value as MobilityPhasing)}
            aria-label="Evacuation Traffic Phasing Mode"
            className="bg-[#060a14] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-slate-200 outline-none focus:border-cyan-500"
          >
            <option value="contraflow">Contraflow Outbound (+45% Cap)</option>
            <option value="standard">Standard Civil Traffic</option>
            <option value="medical">Priority Medical & Transit</option>
          </select>

          {/* Export Buttons */}
          <button
            type="button"
            onClick={() => handleExportPlan('geojson')}
            className="px-2.5 py-1.5 rounded-lg bg-[#060a14] hover:bg-slate-800 border border-slate-700/80 text-cyan-300 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {exportSaved === 'geojson' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Download className="w-3.5 h-3.5" />}
            <span>{exportSaved === 'geojson' ? 'GeoJSON Saved' : 'GeoJSON'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportPlan('csv')}
            className="px-2.5 py-1.5 rounded-lg bg-[#060a14] hover:bg-slate-800 border border-slate-700/80 text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {exportSaved === 'csv' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Download className="w-3.5 h-3.5" />}
            <span>{exportSaved === 'csv' ? 'CSV Saved' : 'CSV'}</span>
          </button>

          {onAttachRoutesToAlert && (
            <button
              type="button"
              onClick={handleAttachToCap}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {attachedToCap ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
              <span>{attachedToCap ? 'Added to CAP Bulletin' : 'Push to CAP Bulletin'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ── 2. POPULATION RISK & CLEARANCE SUMMARY STRIP ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
        <div className="bg-[#060a14] border border-slate-800/90 rounded-lg p-3">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Population in Footprint</div>
          <div className="text-xl font-bold text-white mt-0.5">
            {plan.summary.totalPopulationAtRisk.toLocaleString()}
          </div>
          <div className="text-[11px] text-amber-300 mt-0.5">
            {plan.summary.vulnerableCohortCount.toLocaleString()} high-vulnerability residents
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800/90 rounded-lg p-3">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Tier-1 Immediate Evacuate</div>
          <div className="text-xl font-bold text-rose-400 mt-0.5">
            {plan.summary.tier1ImmediateCount.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Mean exposure index: {plan.summary.avgExposureScore}/100
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800/90 rounded-lg p-3">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Safe Shelter Capacity</div>
          <div className="text-xl font-bold text-emerald-400 mt-0.5">
            {plan.summary.totalShelterCapacity.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {Math.round(
              (plan.summary.assignedEvacueesTotal / Math.max(1, plan.summary.totalShelterCapacity)) * 100
            )}
            % allocated across 4 hubs
          </div>
        </div>

        <div className="bg-[#060a14] border border-slate-800/90 rounded-lg p-3">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Full Sector Clearance ETA</div>
          <div className="text-xl font-bold text-cyan-300 mt-0.5">
            {Math.floor(plan.summary.maxClearanceTimeMin / 60)}h {plan.summary.maxClearanceTimeMin % 60}m
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {plan.summary.activeClosureCount} active corridor closure(s)
          </div>
        </div>
      </div>

      {/* ── 3. MAIN SPLIT: INTERACTIVE GIS MAP (7 COLS) + PLANNER TABLES (5 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Interactive GIS Evacuation & Population Risk Map */}
        <div className="lg:col-span-7 flex flex-col bg-[#060a14] border border-slate-800 rounded-xl overflow-hidden min-h-[430px]">
          {/* Map Top Overlay Controls */}
          <div className="px-3 py-2 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono bg-[#080f20]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Tier-1 Sector
              </span>
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Tier-2 / Rerouted
              </span>
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="w-3 h-0.5 bg-cyan-400 inline-block" /> Optimal Route
              </span>
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="text-emerald-400 font-bold">⛨</span> Safe Shelter
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowRiskZones((v) => !v)}
                className={`px-2 py-0.5 rounded border transition-colors ${
                  showRiskZones
                    ? 'bg-rose-950/60 border-rose-500/60 text-rose-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                Risk Zones
              </button>
              <button
                type="button"
                onClick={() => setShowRoadNetwork((v) => !v)}
                className={`px-2 py-0.5 rounded border transition-colors ${
                  showRoadNetwork
                    ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                Road Grid
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedSectorId(null);
                  safeFlyTo(mapRef.current, plan.center[0], plan.center[1], 11, { duration: 0.8 });
                }}
                className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1"
                title="Reset map viewport"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Recenter</span>
              </button>
            </div>
          </div>

          <div className="relative flex-1 min-h-[380px]">
            <div ref={mapContainerRef} className="w-full h-full z-0" />
            <div className="absolute bottom-2.5 left-2.5 z-[400] bg-[#060a14]/90 border border-slate-800 rounded-lg px-2.5 py-1.5 text-[10px] font-mono text-slate-300 pointer-events-none">
              Click any road segment on the map to simulate flood/debris closure and auto-reroute corridors.
            </div>
          </div>
        </div>

        {/* Right: Population Risk Sectors, Automated Routes, & Shelter/Road Inspector */}
        <div className="lg:col-span-5 flex flex-col bg-[#060a14] border border-slate-800 rounded-xl overflow-hidden">
          <div className="grid grid-cols-3 gap-1 bg-[#080f20] border-b border-slate-800 p-1.5 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setRightTab('sectors')}
              className={`py-1.5 rounded flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                rightTab === 'sectors'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Risk Sectors</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('routes')}
              className={`py-1.5 rounded flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                rightTab === 'routes'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Routes ({plan.routes.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('corridors')}
              className={`py-1.5 rounded flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                rightTab === 'corridors'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Shelters & Roads</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 max-h-[420px]">
            {/* TAB 1: POPULATION RISK SECTORS */}
            {rightTab === 'sectors' && (
              <div className="space-y-2">
                {plan.sectors.map((sec) => {
                  const isSel = selectedSectorId === sec.id;
                  const tierColor =
                    sec.priorityTier === 'Tier 1 Immediate'
                      ? 'text-rose-400'
                      : sec.priorityTier === 'Tier 2 Staged'
                      ? 'text-amber-300'
                      : 'text-cyan-300';
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => handleFocusSector(sec.id, sec.lat, sec.lon)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors ${
                        isSel
                          ? 'bg-slate-800/90 border-cyan-400'
                          : 'bg-[#0b1324] border-slate-800/90 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                          <span className="text-xs font-bold text-white truncate">{sec.name}</span>
                        </div>
                        <span className={`text-[10px] font-mono font-bold shrink-0 ${tierColor}`}>
                          {sec.priorityTier}
                        </span>
                      </div>

                      <div className="text-[10px] font-mono text-slate-400 mt-1">
                        {sec.districtType} · Exposure {sec.exposureScore}/100 · Lead {sec.leadTimeMin} min
                      </div>

                      <div className="grid grid-cols-3 gap-2 mt-2 pt-2 border-t border-slate-800/80 text-[11px] font-mono tabular-nums">
                        <div>
                          <span className="text-slate-500 block text-[9px]">POPULATION</span>
                          <strong className="text-white">{sec.population.toLocaleString()}</strong>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[9px]">VULNERABLE</span>
                          <strong className="text-amber-300">{sec.vulnerableCount.toLocaleString()}</strong>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[9px]">ROUTE / HUB</span>
                          <strong className="text-cyan-300">
                            {sec.assignedRouteId} → {sec.assignedShelterId.replace('SH-', '')}
                          </strong>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* TAB 2: AUTOMATED EVACUATION ROUTES */}
            {rightTab === 'routes' && (
              <div className="space-y-2">
                {plan.routes.map((rt) => {
                  const isSel = selectedSectorId === rt.sectorId;
                  const statusColor =
                    rt.status === 'No Safe Path'
                      ? 'text-rose-400'
                      : rt.status === 'Rerouted'
                      ? 'text-amber-300'
                      : rt.status === 'Congested'
                      ? 'text-orange-300'
                      : 'text-emerald-400';

                  return (
                    <button
                      key={rt.id}
                      type="button"
                      onClick={() => {
                        const sec = plan.sectors.find((s) => s.id === rt.sectorId);
                        if (sec) handleFocusSector(sec.id, sec.lat, sec.lon);
                      }}
                      className={`w-full text-left p-3 rounded-lg border transition-colors space-y-2 ${
                        isSel
                          ? 'bg-slate-800/90 border-cyan-400'
                          : 'bg-[#0b1324] border-slate-800/90 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <span className="text-xs font-bold text-cyan-300">
                          {rt.id} · {rt.sectorName}
                        </span>
                        <span className={`text-[10px] font-bold uppercase ${statusColor}`}>
                          {rt.status}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-slate-300">
                        Target: <strong className="text-white">{rt.shelterName}</strong>
                      </div>

                      <div className="text-[10px] font-mono text-slate-400 truncate">
                        Path: {rt.nodePath.join(' → ')}
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-800/80 text-[10px] font-mono tabular-nums">
                        <div>
                          <span className="text-slate-500 block">DIST</span>
                          <strong className="text-white">{rt.distanceKm} km</strong>
                        </div>
                        <div>
                          <span className="text-slate-500 block">DRIVE ETA</span>
                          <strong className="text-cyan-300">{rt.travelTimeMin} min</strong>
                        </div>
                        <div>
                          <span className="text-slate-500 block">CLEARANCE</span>
                          <strong className="text-amber-300">{rt.clearanceTimeMin} min</strong>
                        </div>
                        <div>
                          <span className="text-slate-500 block">MARGIN</span>
                          <strong className="text-emerald-300">{rt.minHazardMarginKm} km</strong>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* TAB 3: SAFE SHELTER CAPACITIES & ROAD CLOSURE SIMULATOR */}
            {rightTab === 'corridors' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Designated Safe Emergency Shelters</span>
                  </div>
                  {plan.shelters.map((sh) => {
                    const totalLoad = sh.baselineOccupied + sh.assignedEvacuees;
                    const utilPct = Math.min(100, Math.round((totalLoad / Math.max(1, sh.capacity)) * 100));
                    const isOver = totalLoad > sh.capacity;
                    return (
                      <div
                        key={sh.id}
                        className="bg-[#0b1324] border border-slate-800/90 rounded-lg p-2.5 space-y-1.5 text-[11px] font-mono tabular-nums"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white">{sh.name}</span>
                          <span className={isOver ? 'text-amber-400 font-bold' : 'text-emerald-400 font-bold'}>
                            {utilPct}% Load
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${isOver ? 'bg-amber-500' : 'bg-emerald-500'}`}
                            style={{ width: `${utilPct}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>
                            Assigned: {sh.assignedEvacuees.toLocaleString()} / Cap: {sh.capacity.toLocaleString()}
                          </span>
                          <span>
                            {sh.medicalSupport} · +{sh.elevationMarginM}m
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <AlertOctagon className="w-3.5 h-3.5 text-rose-400" />
                      <span>Road Corridor Closure Simulator</span>
                    </span>
                    {blockedSegments.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setBlockedSegments([])}
                        className="text-cyan-400 hover:text-cyan-300"
                      >
                        Clear All ({blockedSegments.length})
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {plan.roadSegments.slice(0, 11).map((seg) => {
                      const isBlocked = blockedSegments.includes(seg.id);
                      return (
                        <div
                          key={seg.id}
                          className="flex items-center justify-between gap-2 bg-[#0b1324] border border-slate-800/80 rounded-lg px-2.5 py-1.5 text-[11px] font-mono"
                        >
                          <div className="min-w-0">
                            <div className="text-slate-200 truncate">{seg.name}</div>
                            <div className="text-[9px] text-slate-400 tabular-nums">
                              {seg.distanceKm} km · {seg.capacityVehHr} veh/h · Hazard {Math.round(seg.hazardExposure * 100)}%
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleRoadSegment(seg.id)}
                            className={`px-2 py-1 rounded text-[10px] font-bold shrink-0 transition-colors ${
                              isBlocked
                                ? 'bg-rose-600/25 border border-rose-500/60 text-rose-300 hover:bg-rose-600/40'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                            }`}
                          >
                            {isBlocked ? 'Blocked' : 'Open'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
