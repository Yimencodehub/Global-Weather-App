import React from 'react';
import {
  Radio,
  ShieldAlert,
  BarChart2,
  Database,
  Compass,
  ArrowRight,
  Bot,
  FileText,
  Zap,
  Globe,
  ShieldCheck,
  TrendingUp,
  Activity,
  Server,
  Clock,
  Satellite,
} from 'lucide-react';
import { WeatherStation, UnitSystem, ViewMode } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { formatTemp, formatWind } from '../utils/metCalculations';
import { RadialKpiGaugeStrip } from './MeteoHudWidgets';
import { OrbitalWeatherGlobe } from './OrbitalWeatherGlobe';

interface PortalHomeProps {
  unit: UnitSystem;
  onSelectStation: (st: WeatherStation) => void;
  onSwitchView: (view: ViewMode) => void;
  onOpenSearchModal: () => void;
}

export const PortalHome: React.FC<PortalHomeProps> = ({
  unit,
  onSelectStation,
  onSwitchView,
  onOpenSearchModal,
}) => {
  const stations = MeteorologicalApiService.getStations();
  const alerts = MeteorologicalApiService.getAlerts();
  const primaryStation = stations[0];
  const primaryObs = MeteorologicalApiService.getCurrentObservation(primaryStation.id);

  return (
    <div className="flex-1 bg-[#070b14] overflow-y-auto p-3 sm:p-6 text-slate-200 space-y-5 sm:space-y-6">
      {/* ── HERO COMMAND SHOWCASE (METEO INTELLIGENCE + IMSS ENTERPRISE) ── */}
      <section className="bg-gradient-to-br from-[#0a1328] via-[#080f20] to-[#060a14] border border-cyan-500/25 rounded-2xl p-4 sm:p-8 relative overflow-hidden shadow-2xl">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-center relative z-10">
          {/* Left Narrative & Capabilities */}
          <div className="xl:col-span-6 space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="text-cyan-400 font-bold uppercase tracking-widest">
                METEO INTELLIGENCE · IMSS OPERATIONS
              </span>
              <span className="text-slate-600">|</span>
              <span className="text-emerald-400 font-semibold">WMO GTS &amp; GOES-16 LIVE</span>
            </div>

            <div className="space-y-2">
              <h1 className="text-fluid-hero font-extrabold text-white tracking-tight">
                Built for Predictability.
                <span className="block text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-sky-300 to-teal-300">
                  Designed for Operations.
                </span>
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
                Unified meteorological intelligence delivering multi-layer satellite &amp; lightning maps,
                Doppler polarimetric radar, Skew-T Log-P thermodynamic soundings, KML/GeoJSON exports,
                WMO PDF station briefings, and AI-assisted atmospheric guidance.
              </p>
            </div>

            {/* 2x2 Capability Grid (from showcase blueprint) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {[
                {
                  icon: TrendingUp,
                  title: 'Real-Time Data',
                  desc: 'Live surface, radar & GLM lightning feeds',
                  accent: 'text-cyan-400',
                },
                {
                  icon: Bot,
                  title: 'AI Intelligence',
                  desc: 'Automated synoptic & aviation insights',
                  accent: 'text-amber-400',
                },
                {
                  icon: Globe,
                  title: 'Global Coverage',
                  desc: 'Worldwide cities, woredas & flight corridors',
                  accent: 'text-sky-400',
                },
                {
                  icon: ShieldCheck,
                  title: 'Enterprise Grade',
                  desc: 'PostGIS telemetry & WMO Annex 3 reports',
                  accent: 'text-emerald-400',
                },
              ].map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.title}
                    className="bg-[#091225]/90 border border-slate-800/90 hover:border-cyan-500/40 rounded-xl p-3 flex items-start gap-3 transition-colors"
                  >
                    <div className="p-2 rounded-lg bg-[#050914] border border-slate-800 shrink-0">
                      <Icon className={`w-4 h-4 ${cap.accent}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">{cap.title}</div>
                      <div className="text-[11px] text-slate-400 leading-snug mt-0.5">{cap.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Action Launchers (Disciplined 1-Primary CTA + Uniform Secondary Launchers) */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1 font-mono text-xs">
              <button
                type="button"
                onClick={() => onSwitchView('meteo')}
                className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors shadow-lg shadow-cyan-950/50 whitespace-nowrap shrink-0"
              >
                <Globe className="w-4 h-4" />
                <span>Launch Meteo Intel</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('overview')}
                className="bg-[#0b1324] hover:bg-slate-800/90 text-slate-100 border border-slate-700/80 hover:border-cyan-500/60 font-semibold px-3.5 py-2.5 rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <TrendingUp className="w-4 h-4 text-sky-400" />
                <span>Weather Overview</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('ops')}
                className="bg-[#0b1324] hover:bg-slate-800/90 text-slate-100 border border-slate-700/80 hover:border-cyan-500/60 font-semibold px-3.5 py-2.5 rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Activity className="w-4 h-4 text-amber-400" />
                <span>Ops Desk &amp; Triggers</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('imss')}
                className="bg-[#0b1324] hover:bg-slate-800/90 text-slate-100 border border-slate-700/80 hover:border-cyan-500/60 font-semibold px-3.5 py-2.5 rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Radio className="w-4 h-4 text-cyan-400" />
                <span>Doppler Radar</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('ai')}
                className="bg-[#0b1324] hover:bg-slate-800/90 text-slate-100 border border-slate-700/80 hover:border-cyan-500/60 font-semibold px-3.5 py-2.5 rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Bot className="w-4 h-4 text-sky-400" />
                <span>AI Assistant</span>
              </button>
              <button
                type="button"
                onClick={onOpenSearchModal}
                className="bg-[#0b1324] hover:bg-slate-800/90 text-slate-100 border border-slate-700/80 hover:border-cyan-500/60 font-semibold px-3.5 py-2.5 rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-4 h-4 text-emerald-400" />
                <span>Universal Locator</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchView('alerts')}
                className="bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-700/70 font-semibold px-3.5 py-2.5 rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <span className="tabular-nums">Alerts ({alerts.length})</span>
              </button>
            </div>
          </div>

          {/* Right Rotating 3D Orbital Globe Showcase */}
          <div className="xl:col-span-6 space-y-3">
            <OrbitalWeatherGlobe
              station={primaryStation}
              onLaunchMeteo={() => onSwitchView('meteo')}
            />
          </div>
        </div>
      </section>

      {/* ── LIVE STATION RADIAL TELEMETRY STRIP ── */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between font-mono text-xs">
          <span className="text-cyan-400 font-bold uppercase tracking-wider flex items-center gap-2">
            <Activity className="w-4 h-4" />
            Live Surface KPI Gauges — {primaryStation.city} ({primaryStation.icao})
          </span>
          <span className="text-slate-400 tabular-nums">{primaryObs.conditionText}</span>
        </div>
        <RadialKpiGaugeStrip obs={primaryObs} unit={unit} />
      </section>

      {/* ── GLOBAL OBSERVING STATIONS GRID ── */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-white font-mono flex items-center gap-2 uppercase tracking-wider">
            <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Global Synoptic Observing Stations &amp; Radar Nodes</span>
          </h2>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {stations.length} Active Nodes Telemetried
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {stations.map((st) => {
            const obs = MeteorologicalApiService.getCurrentObservation(st.id);
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  onSelectStation(st);
                  onSwitchView('meteo');
                }}
                className="w-full text-left bg-[#091022] border border-slate-800/90 hover:border-cyan-500/70 p-4 rounded-xl cursor-pointer transition-all hover:shadow-xl group space-y-3"
              >
                <div className="flex items-center justify-between font-mono">
                  <div>
                    <span className="text-lg font-bold text-white group-hover:text-cyan-400 transition-colors">
                      {st.icao}
                    </span>
                    <span className="text-slate-400 text-xs ml-2 tabular-nums">WMO {st.wmoId}</span>
                  </div>
                  <span className="text-[10px] text-emerald-400 font-semibold border border-emerald-800/80 bg-emerald-950/60 px-2 py-0.5 rounded">
                    {st.status}
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-200">
                    {st.city}, {st.country}
                  </h3>
                  <p className="text-xs text-slate-400 truncate">{st.name}</p>
                </div>

                <div className="flex items-center justify-between border-t border-slate-800/80 pt-2.5 font-mono tabular-nums">
                  <div className="text-xl font-bold text-white">
                    {formatTemp(obs.temperatureC, unit)}
                  </div>
                  <div className="text-right text-[11px] text-slate-400">
                    <div>{formatWind(obs.windSpeedKmh, unit)}</div>
                    <div>
                      {obs.relativeHumidity}% RH · {obs.pressureHpa} hPa
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-cyan-400 pt-0.5 group-hover:translate-x-1 transition-transform">
                  <span>Open Map, Radar &amp; Analytics</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── FULL SUITE CAPABILITIES BENTO (ALL WORKSPACES) ── */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          {
            view: 'maps' as ViewMode,
            icon: Satellite,
            accent: 'text-cyan-400',
            title: 'Multi-Spectral GIS & Lightning',
            desc: 'GOES-16 Visible/IR/WV bands, 10-layer opacity blender, storm track cone, GLM lightning heatmap, and KML/GeoJSON exports.',
          },
          {
            view: 'imss' as ViewMode,
            icon: Radio,
            accent: 'text-sky-400',
            title: 'Tactical Doppler Radar',
            desc: 'Polarimetric reflectivity (dBZ), radial velocity shear, ZDR, RhoHV, and automated storm cell tracking (SCIT).',
          },
          {
            view: 'forecast' as ViewMode,
            icon: BarChart2,
            accent: 'text-emerald-400',
            title: 'Skew-T Log-P Soundings',
            desc: 'Interactive upper-air thermodynamic sounding analyzer with CAPE/CIN sliders, wind hodograph, and CSV/JSON export.',
          },
          {
            view: 'reports' as ViewMode,
            icon: FileText,
            accent: 'text-amber-400',
            title: 'WMO Reports & PDF Generator',
            desc: 'GTS FM-12 SYNOP, METAR & TAF decoders with official printable station briefing sheets and HTML export.',
          },
          {
            view: 'analytics' as ViewMode,
            icon: Zap,
            accent: 'text-rose-400',
            title: 'Climate ERA5 & Drought SPI',
            desc: 'Multi-decade thermal anomalies, Standardized Precipitation Index trends, and historical station analytics.',
          },
          {
            view: 'sql' as ViewMode,
            icon: Database,
            accent: 'text-sky-400',
            title: 'PostgreSQL & Python Ingest',
            desc: 'PostGIS spatial telemetry schema, interactive SQL workbench, and automated MetPy / xarray ingestion.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onSwitchView(card.view)}
              className="w-full text-left bg-[#091022] border border-slate-800/90 hover:border-cyan-500/70 p-4 rounded-xl cursor-pointer transition-colors space-y-2"
            >
              <Icon className={`w-5 h-5 ${card.accent}`} />
              <h3 className="text-xs font-bold text-white font-mono uppercase tracking-wider">
                {card.title}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">{card.desc}</p>
            </button>
          );
        })}
      </section>

      {/* ── BOTTOM SLA & TELEMETRY BENCHMARK BAR ── */}
      <footer className="bg-[#091022] border border-slate-800/90 rounded-2xl p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 font-mono">
        {[
          { icon: Database, value: '200+', label: 'Data Sources', accent: 'text-cyan-400' },
          { icon: Globe, value: '98%', label: 'Global Coverage', accent: 'text-sky-400' },
          { icon: Server, value: '1.2M+', label: 'Forecast Points', accent: 'text-cyan-400' },
          { icon: ShieldCheck, value: '99.9%', label: 'Uptime SLA', accent: 'text-emerald-400' },
          { icon: Clock, value: '24/7', label: 'AI Monitoring', accent: 'text-amber-400' },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-[#050914] border border-slate-800 shrink-0">
                <Icon className={`w-4 h-4 ${stat.accent}`} />
              </div>
              <div>
                <div className="text-lg font-bold text-white tabular-nums leading-none">
                  {stat.value}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 font-sans">{stat.label}</div>
              </div>
            </div>
          );
        })}
      </footer>
    </div>
  );
};
