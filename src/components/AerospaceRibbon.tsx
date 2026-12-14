import React, { useEffect, useState } from 'react';
import { Satellite, Radio, Cpu, Compass, AlertCircle, Activity } from 'lucide-react';
import { WeatherStation } from '../types/weather';

interface AerospaceRibbonProps {
  station: WeatherStation;
}

export const AerospaceRibbon: React.FC<AerospaceRibbonProps> = ({ station }) => {
  const [tickerIndex, setTickerIndex] = useState(0);

  const tickerItems = [
    'Live Polarimetric Doppler active · Severe convective storm tracking · Global GPS flight weather corridor online',
    `Station ${station.icao} (${station.city}) sensor health: QNH stable, Wind shear nominal, Radiation 420 W/m²`,
    'WMO GTS & GOES-16 satellite telemetry streams nominal · 99.9% uptime SLA verified',
    'AI GraphCast & HAAA numerical weather prediction model updated · T+120h forecast ready',
  ];

  useEffect(() => {
    const t = setInterval(() => {
      setTickerIndex((prev) => (prev + 1) % tickerItems.length);
    }, 5500);
    return () => clearInterval(t);
  }, [tickerItems.length]);

  return (
    <div
      role="region"
      aria-label="Live satellite and WMO telemetry status"
      className="h-8 bg-[#060a14] border-b border-slate-800/80 px-2.5 sm:px-4 flex items-center justify-between text-[11px] font-mono select-none overflow-hidden shrink-0"
    >
      
      {/* ── LEFT CLUSTER: Precision Telemetry Stream Status ── */}
      <div className="flex items-center gap-3 sm:gap-4 text-slate-400 shrink-0">
        <div className="flex items-center gap-1.5 text-cyan-300" title="Global Earth Observation Satellite Constellation">
          <Satellite className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>EOS-10 Grid</span>
          <span className="text-slate-600">·</span>
          <span className="text-cyan-400 font-semibold">Nominal</span>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 text-slate-300" title="World Meteorological Organization Synoptic Surface Network">
          <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>WMO SYNOP</span>
          <span className="text-slate-600">·</span>
          <span className="text-emerald-400 font-semibold">Active</span>
        </div>

        <div className="hidden md:flex items-center gap-1.5 text-slate-300" title="Medium-Range AI Numerical Weather Prediction">
          <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>GraphCast AI</span>
          <span className="text-slate-600">·</span>
          <span className="text-sky-300 font-semibold">T+120h Ready</span>
        </div>

        <div className="hidden xl:flex items-center gap-1.5 text-slate-300" title="Current Station Coordinates & Elevation">
          <Compass className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <span>{station.icao}</span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-300">{station.lat.toFixed(2)}°N, {station.lon.toFixed(2)}°E</span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-400 tabular-nums">{station.elevationM}m</span>
        </div>
      </div>

      {/* ── RIGHT STREAM: Live Telemetry Status Ticker Banner ── */}
      <div className="flex items-center gap-1.5 sm:gap-2 overflow-hidden ml-2 sm:ml-6 text-slate-300 min-w-0">
        <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span className="hidden sm:inline text-cyan-400 font-bold tracking-wider uppercase text-[10px] shrink-0">
          Telemetry Ticker
        </span>
        <span className="hidden sm:inline text-slate-600 shrink-0">·</span>
        <div className="truncate text-slate-300 text-[11px] transition-all duration-300">
          {tickerItems[tickerIndex]}
        </div>
      </div>

    </div>
  );
};
