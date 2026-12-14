import React, { useState, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  Clock,
  Compass,
  Download,
  Flame,
  Maximize2,
  Sliders,
  Wind,
  X,
} from 'lucide-react';
import { CurrentObservation, UnitSystem, WeatherStation } from '../types/weather';
import {
  computeAtmosphericDispersion,
  ContaminantSourceType,
  DispersionConfig,
  SOURCE_TYPE_METADATA,
} from '../utils/atmosphericDispersion';
import { formatSpeedValue } from '../utils/windRoseAnalytics';
import { triggerTextDownload } from '../utils/spatialExport';

interface DispersionPanelProps {
  station: WeatherStation;
  obs: CurrentObservation;
  unit: UnitSystem;
  variant?: 'compact' | 'expanded';
  onExpand?: () => void;
  onClose?: () => void;
  onUpdateDispersionLayer?: (enabled: boolean, contourCoords?: [number, number][][]) => void;
}

export const AtmosphericDispersionPanel: React.FC<DispersionPanelProps> = ({
  station,
  obs,
  unit,
  variant = 'expanded',
  onExpand,
  onClose,
  onUpdateDispersionLayer,
}) => {
  const [sourceType, setSourceType] = useState<ContaminantSourceType>('chemical_plume');
  const [emissionRate, setEmissionRate] = useState<number>(125);
  const [stabilityClass, setStabilityClass] = useState<'A' | 'B' | 'C' | 'D' | 'E' | 'F'>('D');
  const [isPlumeLayerActive, setIsPlumeLayerActive] = useState<boolean>(true);

  const config: DispersionConfig = useMemo(
    () => ({
      sourceType,
      emissionRateKgS: emissionRate,
      windSpeedMs: Math.max(0.5, obs.windSpeedKmh / 3.6),
      windDirDeg: obs.windDirectionDeg,
      stabilityClass,
      mixingHeightM: 1200,
    }),
    [sourceType, emissionRate, obs.windSpeedKmh, obs.windDirectionDeg, stabilityClass]
  );

  const result = useMemo(
    () => computeAtmosphericDispersion(station, config),
    [station, config]
  );

  const handleTogglePlumeLayer = () => {
    const next = !isPlumeLayerActive;
    setIsPlumeLayerActive(next);
    if (onUpdateDispersionLayer) {
      onUpdateDispersionLayer(next, result.plumeContourCoords);
    }
  };

  const handleDownloadReport = () => {
    const meta = SOURCE_TYPE_METADATA[sourceType];
    const lines = [
      `ATMOSPHERIC DISPERSION & GAUSSIAN PLUME ASSESSMENT REPORT`,
      `Station: ${station.city} (${station.icao})`,
      `Source Scenario: ${meta.label}`,
      `Emission Rate: ${emissionRate} ${meta.unit}`,
      `Atmospheric Stability: Pasquill Class ${stabilityClass}`,
      `Wind Vector: ${obs.windSpeedKmh.toFixed(1)} km/h @ ${obs.windDirectionDeg}° (${obs.windCardinal})`,
      `Peak Concentration: ${result.peakConcentrationMgM3} mg/m³`,
      `Effective Plume Radius: ${result.effectiveRadiusKm} km`,
      `Max Time to Impact: ${result.timeToImpactMaxMins} minutes`,
      ``,
      `DOWNWIND RECEPTOR IMPACT MATRIX:`,
      `Receptor,Distance (km),Concentration (mg/m3),Arrival (min),Hazard Level`,
      ...result.receptors.map(
        (r) =>
          `"${r.name}",${r.distanceKm},${r.concentrationMgM3},${r.arrivalMinutes},${r.hazardLevel}`
      ),
    ];
    const csv = lines.join('\n');
    triggerTextDownload(
      `dispersion-report-${station.icao.toLowerCase()}-${sourceType}.csv`,
      csv,
      'text/csv'
    );
  };

  const meta = SOURCE_TYPE_METADATA[sourceType];
  const isCompact = variant === 'compact';

  return (
    <div
      className={
        isCompact
          ? 'bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2.5 text-slate-200'
          : 'bg-[#080f20]/95 border border-amber-500/45 rounded-2xl p-4 shadow-2xl backdrop-blur-xl text-slate-100 space-y-3.5 w-full'
      }
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-amber-400 font-bold">
            <Flame className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Gaussian Plume &amp; Dispersion</span>
          </div>
          {!isCompact && (
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate tabular-nums">
              {station.city} ({station.icao}) · Real-time meteorological advection
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleTogglePlumeLayer}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-mono border transition-colors ${
              isPlumeLayerActive
                ? 'bg-amber-600/25 border-amber-400/70 text-amber-200'
                : 'bg-[#050914] border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            {isPlumeLayerActive ? 'Plume Map Active' : 'Enable Map'}
          </button>

          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="p-1 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-800 hover:border-amber-500/60 text-amber-300 transition-colors"
              title="Open Expanded Dispersion Console"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}

          {!isCompact && (
            <button
              type="button"
              onClick={handleDownloadReport}
              className="p-1.5 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-800 hover:border-amber-500/60 text-slate-300 hover:text-amber-300 transition-colors"
              title="Download Dispersion Assessment Report (CSV)"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title="Close Dispersion Panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scenario & Parameter Controls */}
      <div className={isCompact ? 'space-y-2' : 'grid grid-cols-1 md:grid-cols-12 gap-3 items-center'}>
        <div className={isCompact ? 'space-y-2' : 'md:col-span-6 space-y-2'}>
          <div>
            <label className="block text-[9px] font-mono uppercase tracking-wider text-slate-400 mb-1">
              Contaminant Scenario
            </label>
            <select
              value={sourceType}
              onChange={(e) => {
                const st = e.target.value as ContaminantSourceType;
                setSourceType(st);
                setEmissionRate(SOURCE_TYPE_METADATA[st].defaultEmission);
              }}
              className="w-full bg-[#050914] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono outline-none focus:border-amber-500"
            >
              {Object.entries(SOURCE_TYPE_METADATA).map(([key, val]) => (
                <option key={key} value={key}>
                  {val.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-[10px] font-mono mb-1">
              <span className="text-slate-400 uppercase tracking-wider">Emission Intensity</span>
              <span className="text-amber-300 font-bold tabular-nums">
                {emissionRate} {meta.unit}
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={1000}
              step={10}
              value={emissionRate}
              onChange={(e) => setEmissionRate(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
            />
          </div>
        </div>

        <div className={isCompact ? 'space-y-2' : 'md:col-span-6 space-y-2'}>
          <div>
            <label className="block text-[9px] font-mono uppercase tracking-wider text-slate-400 mb-1">
              Pasquill Stability Class
            </label>
            <div className="grid grid-cols-6 gap-1 font-mono text-[10px]">
              {(['A', 'B', 'C', 'D', 'E', 'F'] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setStabilityClass(sc)}
                  className={`py-1 rounded border transition-colors ${
                    stabilityClass === sc
                      ? 'bg-amber-600 border-amber-400 text-white font-bold'
                      : 'bg-[#050914] border-slate-800 text-slate-400 hover:text-white'
                  }`}
                  title={`Stability Class ${sc} (${sc === 'A' ? 'Very Unstable' : sc === 'D' ? 'Neutral' : 'Stable'})`}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
            <div className="bg-[#050914] border border-slate-800 rounded-lg p-1.5 text-center">
              <div className="text-[9px] text-slate-400 uppercase">Wind Flow</div>
              <div className="text-cyan-300 font-bold mt-0.5">{obs.windDirectionDeg}°</div>
            </div>
            <div className="bg-[#050914] border border-slate-800 rounded-lg p-1.5 text-center">
              <div className="text-[9px] text-slate-400 uppercase">Speed</div>
              <div className="text-white font-bold mt-0.5">{formatSpeedValue(obs.windSpeedKmh, unit)}</div>
            </div>
            <div className="bg-[#050914] border border-slate-800 rounded-lg p-1.5 text-center">
              <div className="text-[9px] text-slate-400 uppercase">Peak Conc</div>
              <div className="text-rose-400 font-bold mt-0.5">{result.peakConcentrationMgM3} mg</div>
            </div>
          </div>
        </div>
      </div>

      {/* Downwind Receptor Table & Impact Zones */}
      <div className="space-y-1.5 pt-1 border-t border-slate-800/90 font-mono text-[10px] tabular-nums">
        <div className="flex items-center justify-between text-slate-400">
          <span className="uppercase tracking-wider">Downwind Receptor Hazard Forecast</span>
          <span>Max Radius: {result.effectiveRadiusKm} km</span>
        </div>

        <div className="space-y-1 max-h-40 overflow-y-auto">
          {result.receptors.map((rec) => {
            const isHazard = rec.hazardLevel === 'Hazardous' || rec.hazardLevel === 'Warning';
            return (
              <div
                key={rec.id}
                className="bg-[#050914] border border-slate-800/90 hover:border-slate-700 rounded-lg p-2 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isHazard ? 'text-rose-400' : rec.hazardLevel === 'Caution' ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-slate-200 font-semibold truncate">{rec.name}</div>
                    <div className="text-[9px] text-slate-400">
                      {rec.distanceKm} km downwind · ~{rec.arrivalMinutes} min travel time
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-white font-bold">{rec.concentrationMgM3} mg/m³</div>
                  <span
                    className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-bold ${
                      isHazard
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : rec.hazardLevel === 'Caution'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    }`}
                  >
                    {rec.hazardLevel}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
