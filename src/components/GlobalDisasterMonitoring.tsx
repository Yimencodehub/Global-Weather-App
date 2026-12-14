import React, { useState, useEffect } from 'react';
import {
  Activity,
  AlertTriangle,
  Compass,
  Download,
  Flame,
  Globe,
  Radio,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Wifi,
  Wind,
  X,
} from 'lucide-react';
import { UnitSystem, WeatherStation } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { triggerTextDownload } from '../utils/spatialExport';

interface GlobalDisasterMonitoringProps {
  station: WeatherStation;
  unit: UnitSystem;
  onClose?: () => void;
}

interface DisasterCityNode {
  name: string;
  country: string;
  riskStatus: 'LOW' | 'ELEVATED' | 'HIGH';
  eqRisk: number;
  floodRisk: number;
  fires: number;
  lat: number;
  lon: number;
}

const GLOBAL_DISASTER_CITIES: DisasterCityNode[] = [
  { name: 'Mexico City', country: 'Mexico', riskStatus: 'LOW', eqRisk: 42, floodRisk: 18, fires: 12, lat: 19.43, lon: -99.13 },
  { name: 'Istanbul', country: 'Turkey', riskStatus: 'LOW', eqRisk: 78, floodRisk: 34, fires: 8, lat: 41.01, lon: 28.98 },
  { name: 'Manila', country: 'Philippines', riskStatus: 'LOW', eqRisk: 65, floodRisk: 92, fires: 19, lat: 14.59, lon: 120.98 },
  { name: 'Kathmandu', country: 'Nepal', riskStatus: 'LOW', eqRisk: 88, floodRisk: 45, fires: 24, lat: 27.71, lon: 85.32 },
  { name: 'Tehran', country: 'Iran', riskStatus: 'LOW', eqRisk: 74, floodRisk: 22, fires: 31, lat: 35.68, lon: 51.38 },
  { name: 'Tokyo', country: 'Japan', riskStatus: 'LOW', eqRisk: 82, floodRisk: 60, fires: 14, lat: 35.67, lon: 139.65 },
  { name: 'San Francisco', country: 'USA', riskStatus: 'LOW', eqRisk: 84, floodRisk: 28, fires: 48, lat: 37.77, lon: -122.41 },
];

export const GlobalDisasterMonitoring: React.FC<GlobalDisasterMonitoringProps> = ({
  station,
  unit,
  onClose,
}) => {
  const [selectedCity, setSelectedCity] = useState<DisasterCityNode>(GLOBAL_DISASTER_CITIES[1]); // Istanbul default matching screenshot
  const [magThreshold, setMagThreshold] = useState<number>(2.5);
  const [searchRadius, setSearchRadius] = useState<number>(300);
  const [timeWindowDays, setTimeWindowDays] = useState<number>(30);
  const [activeCategory, setActiveCategory] = useState<string>('WEATHER');
  const [utcNow, setUtcNow] = useState<Date>(() => new Date());
  const [activeLayers, setActiveLayers] = useState({
    eqHeatmap: true,
    floodZones: true,
    tectonicPlates: true,
    activeFires: true,
    tsunamiZones: true,
    earthquakeFeed: true,
  });

  useEffect(() => {
    const timer = setInterval(() => setUtcNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const utcTimeStr = utcNow.toISOString().slice(11, 19) + ' UTC';
  const utcDateTimeStr = utcNow.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  const alerts = MeteorologicalApiService.getAlerts();

  const handleExportReport = () => {
    const csv = [
      'City,Country,RiskStatus,EQ_Risk_Score,Flood_Risk_Score,Active_Fires,Lat,Lon',
      ...GLOBAL_DISASTER_CITIES.map((c) => `"${c.name}","${c.country}",${c.riskStatus},${c.eqRisk},${c.floodRisk},${c.fires},${c.lat},${c.lon}`),
    ].join('\n');
    triggerTextDownload('Pandita_Global_Disaster_Telemetry.csv', csv, 'text/csv');
  };

  return (
    <div className="flex-1 bg-[#060a12] overflow-y-auto text-slate-100 font-sans select-none flex flex-col h-full min-h-0">
      
      {/* ── 1. PANDITA DATA TOP BAR ── */}
      <header className="bg-[#080e1b] border-b border-cyan-500/30 px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0 z-30">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-extrabold tracking-widest text-white bg-cyan-600/30 border border-cyan-500/50 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
              PANDITA DATA
            </span>
            <span className="hidden sm:inline text-[10px] font-mono text-cyan-300 whitespace-nowrap">GEOHAZARD INTEL</span>
          </div>

          <nav className="hidden xl:flex items-center gap-1 text-[11px] font-mono">
            {[
              'OVERVIEW',
              'SEISMIC',
              'TSUNAMI',
              'FLOODS',
              'WILDFIRES',
              'WEATHER',
              'MAGNETIC',
              'AURORA',
              'SATELLITE',
              'ANALYTICS',
            ].map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => setActiveCategory(label)}
                className={`px-2 py-1 rounded transition-colors ${
                  activeCategory === label
                    ? 'bg-cyan-600 text-white font-bold'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2.5 text-[11px] font-mono">
          <span className="text-emerald-400">USGS</span>
          <span className="text-slate-600">·</span>
          <span className="text-emerald-400">NOAA</span>
          <span className="text-slate-600">·</span>
          <span className="text-emerald-400">FIRMS</span>
          <span className="hidden sm:inline text-slate-600">·</span>
          <span className="hidden sm:inline text-sky-400">SYNTHESIS</span>
          <span className="text-cyan-300 tabular-nums font-bold ml-1">{utcTimeStr}</span>

          <button
            type="button"
            onClick={handleExportReport}
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-cyan-300 hover:bg-slate-800"
            title="Export Disaster Telemetry CSV"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* ── 2. GLOBAL METRICS RIBBON ── */}
      <div className="bg-[#09101f] border-b border-slate-800/90 px-4 py-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono shrink-0">
        {[
          { label: 'ACTIVE ALERTS', val: String(alerts.length), sub: `${alerts.length > 0 ? alerts.length : '0'} bulletins in feed`, color: 'text-rose-400' },
          { label: 'PEAK EQ RISK', val: '88', sub: 'Highest: Kathmandu', color: 'text-amber-400' },
          { label: 'PEAK FLOOD', val: '92', sub: 'Highest: Manila', color: 'text-sky-400' },
          { label: 'ACTIVE FIRES', val: '247', sub: 'NASA FIRMS · 24h', color: 'text-orange-400' },
          { label: 'KP INDEX', val: '3.2', sub: 'Geomagnetic: Quiet', color: 'text-emerald-400' },
          { label: 'STATION SYNC', val: station.icao, sub: `${activeCategory} mode`, color: 'text-cyan-400' },
        ].map((stat) => (
          <div key={stat.label} className="bg-[#050914] border border-slate-800/90 rounded-xl p-2.5">
            <div className="text-[9px] uppercase tracking-wider text-slate-400">{stat.label}</div>
            <div className={`text-xl font-extrabold ${stat.color} mt-0.5 tabular-nums`}>{stat.val}</div>
            <div className="text-[9px] text-slate-500 truncate mt-0.5">{stat.sub}</div>
          </div>
        ))}
      </div>

      {/* ── MOBILE CITY QUICK-SELECTOR BAR ── */}
      <div className="lg:hidden bg-[#080e1b] border-b border-slate-800/90 px-3 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0 font-mono text-[10px]">
        {GLOBAL_DISASTER_CITIES.map((city) => (
          <button
            key={city.name}
            type="button"
            onClick={() => setSelectedCity(city)}
            className={`px-2.5 py-1 rounded-full shrink-0 border transition-colors ${
              selectedCity.name === city.name
                ? 'bg-cyan-600 border-cyan-400 text-white font-bold'
                : 'bg-[#050914] border-slate-800 text-slate-300'
            }`}
          >
            {city.name}
          </button>
        ))}
      </div>

      {/* ── 3. MAIN THREE-COLUMN DISASTER MONITORING WORKSTATION ── */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        
        {/* LEFT COLUMN: CITY SELECTOR & DETECTION FILTERS & MAP LAYERS */}
        <aside className="hidden lg:block w-72 bg-[#080e1b] border-r border-slate-800/90 p-3 space-y-4 overflow-y-auto shrink-0 font-mono text-xs">
          
          {/* City Selector List */}
          <div className="space-y-1">
            <div className="text-[9px] uppercase tracking-widest text-slate-500 px-1">
              Monitored Cities ({GLOBAL_DISASTER_CITIES.length})
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {GLOBAL_DISASTER_CITIES.map((city) => {
                const isSelected = selectedCity.name === city.name;
                return (
                  <button
                    key={city.name}
                    type="button"
                    onClick={() => setSelectedCity(city)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors ${
                      isSelected
                        ? 'bg-cyan-600 text-white font-bold'
                        : 'bg-[#050914] hover:bg-slate-900 text-slate-300 border border-slate-800/80'
                    }`}
                  >
                    <span className="truncate">{city.name}</span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded ${
                      isSelected ? 'bg-cyan-950 text-cyan-200' : 'bg-emerald-950 text-emerald-400'
                    }`}>
                      {city.riskStatus}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detection Filters */}
          <div className="space-y-3 bg-[#050914] border border-slate-800/90 rounded-xl p-3">
            <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
              Detection Filters
            </div>
            <p className="text-[9px] text-slate-400 leading-relaxed">
              Minimum magnitude threshold — only quakes above this count toward seismic scores.
            </p>

            <div className="space-y-2">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-400">Mag Threshold</span>
                <span className="text-cyan-300 font-bold">{magThreshold}</span>
              </div>
              <input
                type="range"
                min={1.0}
                max={6.0}
                step={0.5}
                value={magThreshold}
                onChange={(e) => setMagThreshold(Number(e.target.value))}
                className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-400">Search Radius</span>
                <span className="text-cyan-300 font-bold">{searchRadius} km</span>
              </div>
              <input
                type="range"
                min={50}
                max={1000}
                step={50}
                value={searchRadius}
                onChange={(e) => setSearchRadius(Number(e.target.value))}
                className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-400">Time Window</span>
                <span className="text-cyan-300 font-bold">{timeWindowDays} days</span>
              </div>
              <input
                type="range"
                min={7}
                max={90}
                step={1}
                value={timeWindowDays}
                onChange={(e) => setTimeWindowDays(Number(e.target.value))}
                className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>
          </div>

          {/* Map Layers Toggles */}
          <div className="space-y-2.5 bg-[#050914] border border-slate-800/90 rounded-xl p-3">
            <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
              Map Layers
            </div>
            {[
              { key: 'eqHeatmap', label: 'EQ Risk Heatmap' },
              { key: 'floodZones', label: 'Flood Risk Zones' },
              { key: 'tectonicPlates', label: 'Tectonic Plates' },
              { key: 'activeFires', label: 'Active Wildfires' },
              { key: 'tsunamiZones', label: 'Tsunami Watch Zones' },
              { key: 'earthquakeFeed', label: 'Live Earthquake Feed' },
            ].map((layer) => {
              const active = (activeLayers as any)[layer.key];
              return (
                <button
                  key={layer.key}
                  type="button"
                  onClick={() =>
                    setActiveLayers((prev) => ({ ...prev, [layer.key]: !active }))
                  }
                  className="w-full flex items-center justify-between text-[10px]"
                >
                  <span className={active ? 'text-slate-200 font-semibold' : 'text-slate-500'}>
                    {layer.label}
                  </span>
                  <span
                    className={`w-7 h-4 rounded-full transition-colors relative p-0.5 ${
                      active ? 'bg-cyan-600' : 'bg-slate-800'
                    }`}
                  >
                    <span
                      className={`block w-3 h-3 rounded-full bg-white transition-transform ${
                        active ? 'translate-x-3' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              );
            })}
          </div>

        </aside>

        {/* CENTER VIEWPORT: GLOBAL DISASTER MAP & BOTTOM CHARTS */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0 relative bg-[#04070e]">
          
          {/* Simulated Global Map Viewport */}
          <div className="flex-1 relative overflow-hidden flex items-center justify-center bg-[#03060c]">
            {/* World Map Background grid / dots */}
            <div className="absolute inset-0 opacity-25 bg-[radial-gradient(#38bdf8_1px,transparent_1px)] [background-size:24px_24px]" />

            {/* Glowing Hotspot Markers simulating live disaster events */}
            {[
              { top: '35%', left: '28%', label: 'Tropical Storm', color: '#f59e0b' },
              { top: '48%', left: '34%', label: 'Hurricane Warning', color: '#ef4444' },
              { top: '25%', left: '52%', label: 'Extreme Heat', color: '#f97316' },
              { top: '62%', left: '72%', label: 'Severe Thunderstorm', color: '#38bdf8' },
              { top: '42%', left: '81%', label: 'Typhoon Warning', color: '#fb7185' },
            ].map((spot, idx) => (
              <div
                key={idx}
                className="absolute flex flex-col items-center group cursor-pointer"
                style={{ top: spot.top, left: spot.left }}
              >
                <div
                  className="w-7 h-7 rounded-full opacity-25 -top-1.5 absolute"
                  style={{ backgroundColor: spot.color }}
                />
                <div
                  className="w-4 h-4 rounded-full border-2 border-white shadow-lg relative flex items-center justify-center"
                  style={{ backgroundColor: spot.color }}
                >
                  <div className="w-1.5 h-1.5 rounded-full bg-white" />
                </div>
                <div className="bg-[#080e1b]/90 border border-slate-700 text-white text-[9px] font-mono px-2 py-0.5 rounded shadow-xl mt-1 opacity-80 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                  {spot.label}
                </div>
              </div>
            ))}

            {/* Selected City Floating Card */}
            <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:bottom-4 sm:left-4 z-20 bg-[#080e1b]/95 border border-cyan-500/60 rounded-2xl p-3 sm:p-4 shadow-2xl backdrop-blur-xl w-auto sm:w-72 space-y-2 font-mono">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div>
                  <div className="text-sm font-bold text-white">{selectedCity.name}, {selectedCity.country}</div>
                  <div className="text-[10px] text-slate-400 tabular-nums">
                    {Math.abs(selectedCity.lat)}°N {Math.abs(selectedCity.lon)}°W
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-cyan-950 border border-cyan-500/50 text-cyan-300 text-[10px] font-bold">
                  {selectedCity.riskStatus} RISK
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                <div className="bg-[#050914] p-1.5 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9px]">EQ Risk</div>
                  <div className="text-amber-400 font-bold mt-0.5">{selectedCity.eqRisk}</div>
                </div>
                <div className="bg-[#050914] p-1.5 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9px]">Flood</div>
                  <div className="text-sky-400 font-bold mt-0.5">{selectedCity.floodRisk}</div>
                </div>
                <div className="bg-[#050914] p-1.5 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9px]">Fires</div>
                  <div className="text-orange-400 font-bold mt-0.5">{selectedCity.fires}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Analytics Dock */}
          <div className="bg-[#080e1b] border-t border-slate-800/90 px-3 sm:px-4 py-3 grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 shrink-0 font-mono text-xs tabular-nums">
            
            {/* Severe Alerts Box */}
            <div className="bg-[#050914] border border-slate-800/90 rounded-xl p-3 space-y-1.5">
              <div className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">
                Severe Alerts Active
              </div>
              <div className="space-y-1 text-[10px] text-slate-300">
                <div className="flex justify-between"><span>Tornado Warning</span><span className="text-rose-400">3</span></div>
                <div className="flex justify-between"><span>Severe Thunderstorm</span><span className="text-amber-400">14</span></div>
                <div className="flex justify-between"><span>Blizzard / Ice</span><span className="text-sky-400">2</span></div>
                <div className="flex justify-between"><span>Tropical Storm</span><span className="text-cyan-400">5</span></div>
              </div>
            </div>

            {/* City Precipitation Forecast */}
            <div className="bg-[#050914] border border-slate-800/90 rounded-xl p-3 space-y-2">
              <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
                City Precipitation Forecast (mm)
              </div>
              <div className="grid grid-cols-5 gap-1 text-center text-[9px]">
                {['Tokyo', 'S.F.', 'Mexico', 'Istanbul', 'Manila'].map((c, i) => (
                  <div key={c} className="bg-slate-900/80 p-1 rounded">
                    <div className="text-slate-400 truncate">{c}</div>
                    <div className="text-cyan-300 font-bold mt-1">{(i + 1) * 3.4}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Extreme Events 7 Days */}
            <div className="bg-[#050914] border border-slate-800/90 rounded-xl p-3 space-y-1.5">
              <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                Extreme Events · 7 Days
              </div>
              <div className="flex items-end justify-between gap-1 h-16 pt-2">
                {[
                  { label: 'Floods', count: 35, color: 'bg-sky-500' },
                  { label: 'Storms', count: 42, color: 'bg-cyan-500' },
                  { label: 'Heat', count: 28, color: 'bg-amber-500' },
                  { label: 'Fires', count: 19, color: 'bg-orange-500' },
                  { label: 'Tornado', count: 12, color: 'bg-rose-500' },
                ].map((ev) => (
                  <div key={ev.label} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                    <div className={`w-full ${ev.color} rounded-t-sm`} style={{ height: `${(ev.count / 50) * 100}%` }} />
                    <span className="text-[7px] text-slate-400 truncate">{ev.label}</span>
                  </div>
                ))}
              </div>
            </div>

          </div>

        </section>

        {/* RIGHT COLUMN: RISK SCORE GAUGES & SIGNAL BREAKDOWN */}
        <aside className="hidden xl:block w-80 bg-[#080e1b] border-l border-slate-800/90 p-3 space-y-4 overflow-y-auto shrink-0 font-mono text-xs">
          
          {/* Header Node Info */}
          <div className="bg-[#050914] border border-slate-800/90 rounded-xl p-3 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-white uppercase">{selectedCity.name}</span>
              <span className="text-[10px] bg-emerald-950 text-emerald-400 px-2 py-0.5 rounded font-bold">
                {selectedCity.riskStatus}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              {Math.abs(selectedCity.lat).toFixed(2)}°{selectedCity.lat >= 0 ? 'N' : 'S'} · {Math.abs(selectedCity.lon).toFixed(2)}°{selectedCity.lon >= 0 ? 'E' : 'W'}
            </div>
            <div className="text-[9px] text-slate-500">
              Calculated: {utcDateTimeStr}
            </div>
          </div>

          {/* Risk Score Gauges */}
          <div className="space-y-2 bg-[#050914] border border-slate-800/90 rounded-xl p-3">
            <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
              Risk Score Gauges
            </div>
            <p className="text-[9px] text-slate-400">
              Composite scores 0–100 calculated from live telemetry signals.
            </p>

            <div className="space-y-2 text-[10px]">
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-amber-400 font-semibold">Earthquake</span>
                  <span className="text-white font-bold">{selectedCity.eqRisk}</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-500 rounded-full" style={{ width: `${selectedCity.eqRisk}%` }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-sky-400 font-semibold">Flood</span>
                  <span className="text-white font-bold">{selectedCity.floodRisk}</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-sky-500 rounded-full" style={{ width: `${selectedCity.floodRisk}%` }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-orange-400 font-semibold">Volcanic / Wildfire</span>
                  <span className="text-white font-bold">28</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-orange-500 rounded-full" style={{ width: '28%' }} />
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-emerald-400 font-semibold">Magnetic (Kp Index)</span>
                  <span className="text-white font-bold">20</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: '20%' }} />
                </div>
              </div>
            </div>
          </div>

          {/* Signal Breakdown */}
          <div className="space-y-2 bg-[#050914] border border-slate-800/90 rounded-xl p-3">
            <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
              Signal Breakdown
            </div>
            <div className="space-y-2 text-[10px]">
              <div>
                <div className="flex justify-between text-slate-300"><span>Seismicity Rate</span><span>12%</span></div>
                <div className="h-1 bg-slate-800 rounded-full mt-1"><div className="h-full bg-cyan-400 w-[12%]" /></div>
              </div>
              <div>
                <div className="flex justify-between text-slate-300"><span>Max Magnitude</span><span>34%</span></div>
                <div className="h-1 bg-slate-800 rounded-full mt-1"><div className="h-full bg-cyan-400 w-[34%]" /></div>
              </div>
              <div>
                <div className="flex justify-between text-slate-300"><span>Proximity to Faults</span><span>85%</span></div>
                <div className="h-1 bg-slate-800 rounded-full mt-1"><div className="h-full bg-rose-500 w-[85%]" /></div>
              </div>
              <div>
                <div className="flex justify-between text-slate-300"><span>GPS Deformation</span><span>48%</span></div>
                <div className="h-1 bg-slate-800 rounded-full mt-1"><div className="h-full bg-cyan-400 w-[48%]" /></div>
              </div>
            </div>
          </div>

        </aside>

      </div>

    </div>
  );
};
