import React, { useState, useEffect } from 'react';
import { Settings, Sliders, Volume2, ShieldCheck, Check, Radio } from 'lucide-react';
import { UnitSystem } from '../types/weather';
import { playSevereLightningAlertTone, unlockRadarAudio } from '../utils/audioAlert';

interface PreferencesModalProps {
  unit: UnitSystem;
  onSetUnit: (unit: UnitSystem) => void;
  onClose: () => void;
}

const PREFS_STORAGE_KEY = 'imss_preferences_v1';

function loadSavedPrefs(): { noiseFloorDbz: number; hailWarningThresholdDbz: number; capeWarningThreshold: number } {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        noiseFloorDbz: Number.isFinite(Number(parsed.noiseFloorDbz)) ? Number(parsed.noiseFloorDbz) : -12.5,
        hailWarningThresholdDbz: Number.isFinite(Number(parsed.hailWarningThresholdDbz)) ? Number(parsed.hailWarningThresholdDbz) : 55,
        capeWarningThreshold: Number.isFinite(Number(parsed.capeWarningThreshold)) ? Number(parsed.capeWarningThreshold) : 1500,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { noiseFloorDbz: -12.5, hailWarningThresholdDbz: 55, capeWarningThreshold: 1500 };
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({ unit, onSetUnit, onClose }) => {
  const initialPrefs = loadSavedPrefs();
  const [noiseFloorDbz, setNoiseFloorDbz] = useState<number>(initialPrefs.noiseFloorDbz);
  const [hailWarningThresholdDbz, setHailWarningThresholdDbz] = useState<number>(initialPrefs.hailWarningThresholdDbz);
  const [capeWarningThreshold, setCapeWarningThreshold] = useState<number>(initialPrefs.capeWarningThreshold);
  const [isSirenTesting, setIsSirenTesting] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleTestSiren = () => {
    unlockRadarAudio();
    playSevereLightningAlertTone('CRITICAL', 'emergency_tone');
    setIsSirenTesting(true);
    setTimeout(() => setIsSirenTesting(false), 2000);
  };

  const handleSave = () => {
    try {
      localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({ noiseFloorDbz, hailWarningThresholdDbz, capeWarningThreshold })
      );
    } catch {
      // ignore storage errors
    }
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preferences-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#0b1324] border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl shadow-2xl p-4 sm:p-5 space-y-4 font-mono text-xs text-slate-200 tabular-nums">
        
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-cyan-400" />
            <h3 id="preferences-dialog-title" className="text-base font-bold text-white font-sans">
              System Preferences & Radar Calibration
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close system preferences"
            className="min-h-[36px] min-w-[36px] text-slate-400 hover:text-white rounded-lg flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        {/* Unit System */}
        <div className="space-y-1.5">
          <label className="text-slate-400 block text-[11px] uppercase">
            Unit System & Conventions
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSetUnit('metric')}
              className={`p-2.5 rounded-lg border text-left transition-colors ${
                unit === 'metric'
                  ? 'bg-cyan-950/80 border-cyan-500 text-white font-bold'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              <div>Metric (SI)</div>
              <div className="text-[10px] text-slate-400">°C · km/h · hPa · mm</div>
            </button>
            <button
              type="button"
              onClick={() => onSetUnit('imperial')}
              className={`p-2.5 rounded-lg border text-left transition-colors ${
                unit === 'imperial'
                  ? 'bg-cyan-950/80 border-cyan-500 text-white font-bold'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              <div>Imperial (US)</div>
              <div className="text-[10px] text-slate-400">°F · mph · inHg · in</div>
            </button>
          </div>
        </div>

        {/* Radar Noise Floor Sensitivity */}
        <div className="space-y-1.5 bg-slate-900/80 p-3 rounded-lg border border-slate-800">
          <div className="flex justify-between">
            <span className="text-slate-400">RADAR NOISE FLOOR FILTER</span>
            <span className="text-cyan-400 font-bold">{noiseFloorDbz} dBZ</span>
          </div>
          <input
            type="range"
            aria-label="Radar noise floor threshold in dBZ"
            min={-20}
            max={5}
            step={0.5}
            value={noiseFloorDbz}
            onChange={(e) => setNoiseFloorDbz(parseFloat(e.target.value))}
            className="w-full accent-cyan-500 cursor-pointer"
          />
          <div className="text-[10px] text-slate-500">
            Suppresses ground clutter below threshold on base reflectivity sweeps.
          </div>
        </div>

        {/* Severe Hail DBZ Trigger */}
        <div className="space-y-1.5 bg-slate-900/80 p-3 rounded-lg border border-slate-800">
          <div className="flex justify-between">
            <span className="text-slate-400">HAIL WARNING THRESHOLD</span>
            <span className="text-amber-400 font-bold">{hailWarningThresholdDbz} dBZ</span>
          </div>
          <input
            type="range"
            aria-label="Severe hail warning threshold in dBZ"
            min={40}
            max={70}
            step={1}
            value={hailWarningThresholdDbz}
            onChange={(e) => setHailWarningThresholdDbz(parseInt(e.target.value, 10))}
            className="w-full accent-amber-500 cursor-pointer"
          />
        </div>

        {/* Acoustic Siren Test */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/80 p-3 rounded-lg border border-slate-800">
          <div>
            <span className="text-white font-bold block">Acoustic Emergency Siren Test</span>
            <span className="text-[10px] text-slate-400">Verifies audio driver and civil broadcast synthesizer</span>
          </div>
          <button
            type="button"
            onClick={handleTestSiren}
            className={`self-start sm:self-auto px-3 py-1.5 rounded flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              isSirenTesting
                ? 'bg-rose-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            {isSirenTesting ? 'SOUNDING...' : 'Test Siren'}
          </button>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-sans"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded font-sans flex items-center gap-1.5"
          >
            {saved ? <Check className="w-3.5 h-3.5" /> : null}
            {saved ? 'Saved' : 'Save Calibration'}
          </button>
        </div>

      </div>
    </div>
  );
};
