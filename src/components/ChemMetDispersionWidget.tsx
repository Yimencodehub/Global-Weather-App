import React, { useState } from 'react';
import { 
  Wind, Activity, AlertTriangle, ShieldAlert, Sliders, X, Maximize2, 
  Minimize2, ChevronDown, ChevronUp, Sparkles, Send, CheckCircle2 
} from 'lucide-react';
import { WeatherStation, UnitSystem } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { formatWind } from '../utils/metCalculations';

interface ChemMetDispersionWidgetProps {
  station: WeatherStation;
  unit: UnitSystem;
}

export const ChemMetDispersionWidget: React.FC<ChemMetDispersionWidgetProps> = ({ station, unit }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [pollutant, setPollutant] = useState<'SO2' | 'PM25' | 'NO2' | 'ASH' | 'GAS'>('SO2');
  const [releaseRateKgH, setReleaseRateKgH] = useState(1500);
  const [stackHeightM, setStackHeightM] = useState(45);
  const [stabilityClass, setStabilityClass] = useState<'A' | 'B' | 'C' | 'D' | 'E' | 'F'>('D');
  const [dispatched, setDispatched] = useState(false);

  const obs = MeteorologicalApiService.getCurrentObservation(station.id);

  // Gaussian Plume Simulation calculations
  const windSpeedMs = Math.max(0.5, (obs.windSpeedKmh / 3.6));
  const effectiveHeight = stackHeightM;

  // Dispersion coefficients estimation based on stability class & distance
  // Simplified Gaussian centerline concentration C = Q / (pi * u * sy * sz)
  const computeConcentrationAtDistanceKm = (distKm: number) => {
    const distM = distKm * 1000;
    if (distM <= 0) return releaseRateKgH * 10;
    // Empirical dispersion spread estimation
    const coeff = stabilityClass === 'A' ? 0.22 : stabilityClass === 'B' ? 0.16 : stabilityClass === 'C' ? 0.11 : stabilityClass === 'D' ? 0.08 : stabilityClass === 'E' ? 0.06 : 0.04;
    const sy = coeff * distM * Math.pow(1 + 0.0001 * distM, -0.5);
    const sz = coeff * 0.8 * distM;
    const qGramsSec = (releaseRateKgH * 1000) / 3600;
    const concentrationMgM3 = (qGramsSec / (Math.PI * windSpeedMs * Math.max(1, sy) * Math.max(1, sz))) * 1e6; // micrograms / m3
    return Math.round(concentrationMgM3 * 10) / 10;
  };

  const conc1km = computeConcentrationAtDistanceKm(1);
  const conc5km = computeConcentrationAtDistanceKm(5);
  const conc10km = computeConcentrationAtDistanceKm(10);
  const conc25km = computeConcentrationAtDistanceKm(25);

  const maxHazardRadiusKm = conc1km > 500 ? 18.5 : conc1km > 200 ? 12.0 : 6.5;
  const aqiCategory = conc1km > 300 ? 'Hazardous' : conc1km > 150 ? 'Unhealthy' : conc1km > 75 ? 'Moderate' : 'Good';
  const aqiColor = aqiCategory === 'Hazardous' ? 'text-rose-500 bg-rose-500/10 border-rose-500/30' : aqiCategory === 'Unhealthy' ? 'text-amber-500 bg-amber-500/10 border-amber-500/30' : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';

  const handleDispatchBulletin = () => {
    MeteorologicalApiService.dispatchEmergencyAlert({
      id: `CHEM-${Date.now().toString().slice(-6)}`,
      sender: `IMSS CHEM-MET Model Unit (${station.icao})`,
      headline: `Hazardous ${pollutant} Plume Dispersion Advisory near ${station.city}`,
      event: 'Flash Flood',
      severity: conc1km > 300 ? 'Emergency' : 'Warning',
      urgency: 'Immediate',
      certainty: 'Observed',
      areaDesc: `${station.city} Downwind Radius (${maxHazardRadiusKm} km sector)`,
      polygon: [
        [station.lat, station.lon],
        [station.lat + 0.1, station.lon + 0.15],
        [station.lat - 0.05, station.lon + 0.2]
      ],
      effective: new Date().toISOString(),
      expires: new Date(Date.now() + 14400000).toISOString(),
      instruction: `Mandatory shelter-in-place and air filtration advisory active within ${maxHazardRadiusKm} km downwind of ${station.name}.`,
      affectedPopulation: 45000,
      dispatchedChannels: ['GTS AFTN', 'CAP XML', 'Mobile Cell Broadcast']
    });
    setDispatched(true);
    setTimeout(() => setDispatched(false), 3500);
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="fixed bottom-3 right-3 sm:bottom-6 sm:right-6 z-40 bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl shadow-2xl flex items-center gap-1.5 sm:gap-2 border border-amber-400/40 backdrop-blur transition-colors whitespace-nowrap"
        title="Open CHEM-MET Plume & Air Quality Dispersion Studio"
      >
        <Activity className="w-4 h-4 text-amber-100 shrink-0" />
        <span className="sm:hidden font-bold">CHEM-MET</span>
        <span className="hidden sm:inline">CHEM-MET Dispersion</span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-3 right-3 left-3 sm:left-auto sm:bottom-6 sm:right-6 z-50 w-auto sm:w-96 bg-[#0b1324] border border-amber-500/50 rounded-2xl shadow-2xl backdrop-blur-xl font-sans text-xs overflow-hidden">
      
      {/* Widget Header */}
      <div className="bg-[#070b14] px-4 py-3 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2 text-amber-400 font-mono font-bold">
          <Activity className="w-4 h-4 text-amber-400" />
          <span>CHEM-MET Plume Studio</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setIsMinimized(!isMinimized)}
            className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
          >
            {isMinimized ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => setIsOpen(false)}
            className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <div className="p-3.5 sm:p-4 space-y-4 max-h-[calc(100dvh-110px)] sm:max-h-[calc(100dvh-180px)] overflow-y-auto">
          
          {/* Station & Wind Context Banner */}
          <div className="bg-[#070b14] border border-slate-800 p-3 rounded-xl font-mono space-y-1">
            <div className="flex justify-between items-center text-slate-300">
              <span className="text-slate-400">Source Station:</span>
              <span className="text-white font-bold">{station.icao} · {station.city}</span>
            </div>
            <div className="flex justify-between items-center text-slate-300">
              <span className="text-slate-400">Wind Vector:</span>
              <span className="text-cyan-400 font-bold">{formatWind(obs.windSpeedKmh, unit)} @ {obs.windDirectionDeg}°</span>
            </div>
            <div className="flex justify-between items-center text-slate-300">
              <span className="text-slate-400">Model Status:</span>
              <span className="text-emerald-400 font-bold">WRF-Chem Operational</span>
            </div>
          </div>

          {/* Controls */}
          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-mono text-slate-400 uppercase block mb-1">Pollutant / Release Type</label>
              <select
                value={pollutant}
                onChange={(e) => setPollutant(e.target.value as any)}
                className="w-full bg-[#070b14] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-xs outline-none focus:border-amber-500"
              >
                <option value="SO2">Sulfur Dioxide (SO₂ Industrial)</option>
                <option value="PM25">Particulate Matter PM₂.₅ (Smoke/Haze)</option>
                <option value="NO2">Nitrogen Dioxide (NO₂ Emissions)</option>
                <option value="ASH">Volcanic Ash Plume (Tephra)</option>
                <option value="GAS">Hazardous Gas Leak (H₂S / Cl₂)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-mono text-slate-400 uppercase block mb-1">Release Rate (kg/h)</label>
                <input
                  type="number"
                  value={releaseRateKgH}
                  onChange={(e) => setReleaseRateKgH(Number(e.target.value))}
                  className="w-full bg-[#070b14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-xs outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-slate-400 uppercase block mb-1">Stack Height (m)</label>
                <input
                  type="number"
                  value={stackHeightM}
                  onChange={(e) => setStackHeightM(Number(e.target.value))}
                  className="w-full bg-[#070b14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-xs outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] font-mono text-slate-400 uppercase">Atmospheric Stability</label>
                <span className="text-amber-400 font-mono font-bold text-[10px]">Class {stabilityClass} (Pasquill-Gifford)</span>
              </div>
              <div className="grid grid-cols-6 gap-1">
                {(['A', 'B', 'C', 'D', 'E', 'F'] as const).map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setStabilityClass(cls)}
                    className={`py-1.5 rounded font-mono text-xs font-bold transition-colors ${stabilityClass === cls ? 'bg-amber-600 text-white' : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'}`}
                  >
                    {cls}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Dispersion Output Results */}
          <div className="bg-[#070b14] border border-slate-800 p-3 rounded-xl space-y-2 font-mono">
            <div className="flex justify-between items-center text-xs border-b border-slate-800 pb-1.5">
              <span className="text-slate-400">Index Category:</span>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${aqiColor}`}>{aqiCategory}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>1 km Downwind Concentration:</span>
              <strong className="text-white tabular-nums">{conc1km} µg/m³</strong>
            </div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>5 km Downwind Concentration:</span>
              <strong className="text-cyan-400 tabular-nums">{conc5km} µg/m³</strong>
            </div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>10 km Downwind Concentration:</span>
              <strong className="text-sky-300 tabular-nums">{conc10km} µg/m³</strong>
            </div>
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>Estimated Hazard Radius:</span>
              <strong className="text-rose-400 tabular-nums">{maxHazardRadiusKm} km Sector</strong>
            </div>
          </div>

          {/* Action Dispatch */}
          <button
            type="button"
            onClick={handleDispatchBulletin}
            disabled={dispatched}
            className="w-full bg-amber-600 hover:bg-amber-500 disabled:bg-emerald-600 text-white font-mono font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors shadow-lg"
          >
            {dispatched ? <CheckCircle2 className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            {dispatched ? 'Emergency Bulletin Dispatched!' : 'Dispatch Emergency Plume Advisory'}
          </button>

        </div>
      )}

    </div>
  );
};
