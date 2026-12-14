import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, RotateCcw, ShieldAlert, Volume2, VolumeX } from 'lucide-react';
import { CurrentObservation, UnitSystem, WeatherStation } from '../types/weather';
import {
  CLIMATE_AUDIO_PRESETS,
  ClimateAudioPresetId,
  getAudioContextStatus,
  playClimateThresholdBreachTone,
  unlockRadarAudio,
} from '../utils/audioAlert';
import {
  ClimateBreachEvent,
  ClimateBreachThresholds,
  DEFAULT_CLIMATE_BREACH_THRESHOLDS,
  DecadalClimateSummary,
  evaluateClimateTelemetryBreaches,
} from '../utils/climateAnalytics';

interface ClimateAudioAlertPanelProps {
  station: WeatherStation;
  observation: CurrentObservation;
  decadalSummary: DecadalClimateSummary;
  latestLightningDensityKm2: number | null;
  unit: UnitSystem;
}

interface AudioNotificationLogItem {
  logId: string;
  timeUtc: string;
  stationIcao: string;
  severity: 'SEVERE' | 'CRITICAL';
  title: string;
  detail: string;
  audioState: 'PLAYED' | 'MUTED' | 'COOLDOWN';
}

interface PersistedAudioPrefs {
  isArmed: boolean;
  preset: ClimateAudioPresetId;
  volume: number;
  cooldownSec: number;
  thresholds: ClimateBreachThresholds;
}

const STORAGE_KEY = 'imss_climate_audio_alerts_v1';

function loadSavedAudioPrefs(): PersistedAudioPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      const validPresets: ClimateAudioPresetId[] = [
        'climate_chime',
        'emergency_tone',
        'radar_chirp',
        'aviation_klaxon',
      ];
      const preset = validPresets.includes(parsed.preset)
        ? (parsed.preset as ClimateAudioPresetId)
        : 'climate_chime';
      const volume = Number.isFinite(Number(parsed.volume))
        ? Math.max(0.1, Math.min(1, Number(parsed.volume)))
        : 0.8;
      const cooldownSec = Number.isFinite(Number(parsed.cooldownSec))
        ? Math.max(5, Math.min(300, Number(parsed.cooldownSec)))
        : 30;
      const t = parsed.thresholds || {};
      return {
        isArmed: Boolean(parsed.isArmed),
        preset,
        volume,
        cooldownSec,
        thresholds: {
          tempAnomalyAbsC: Number.isFinite(Number(t.tempAnomalyAbsC))
            ? Number(t.tempAnomalyAbsC)
            : DEFAULT_CLIMATE_BREACH_THRESHOLDS.tempAnomalyAbsC,
          spiDroughtFloor: Number.isFinite(Number(t.spiDroughtFloor))
            ? Number(t.spiDroughtFloor)
            : DEFAULT_CLIMATE_BREACH_THRESHOLDS.spiDroughtFloor,
          lightningDensityKm2: Number.isFinite(Number(t.lightningDensityKm2))
            ? Number(t.lightningDensityKm2)
            : DEFAULT_CLIMATE_BREACH_THRESHOLDS.lightningDensityKm2,
          windGustKmh: Number.isFinite(Number(t.windGustKmh))
            ? Number(t.windGustKmh)
            : DEFAULT_CLIMATE_BREACH_THRESHOLDS.windGustKmh,
          precipExcessPct: Number.isFinite(Number(t.precipExcessPct))
            ? Number(t.precipExcessPct)
            : DEFAULT_CLIMATE_BREACH_THRESHOLDS.precipExcessPct,
        },
      };
    }
  } catch {
    // ignore storage errors
  }

  return {
    isArmed: false,
    preset: 'climate_chime',
    volume: 0.8,
    cooldownSec: 30,
    thresholds: { ...DEFAULT_CLIMATE_BREACH_THRESHOLDS },
  };
}

export const ClimateAudioAlertPanel: React.FC<ClimateAudioAlertPanelProps> = ({
  station,
  observation,
  decadalSummary,
  latestLightningDensityKm2,
  unit,
}) => {
  const initialPrefs = useMemo(() => loadSavedAudioPrefs(), []);

  const [isArmed, setIsArmed] = useState<boolean>(initialPrefs.isArmed);
  const [preset, setPreset] = useState<ClimateAudioPresetId>(initialPrefs.preset);
  const [volume, setVolume] = useState<number>(initialPrefs.volume);
  const [cooldownSec, setCooldownSec] = useState<number>(initialPrefs.cooldownSec);
  const [thresholds, setThresholds] = useState<ClimateBreachThresholds>(initialPrefs.thresholds);
  const [audioStatus, setAudioStatus] = useState<AudioContextState | 'unavailable'>(() =>
    getAudioContextStatus()
  );
  const [isTestFlashing, setIsTestFlashing] = useState<boolean>(false);
  const [acknowledgedSig, setAcknowledgedSig] = useState<string>('');
  const [auditLog, setAuditLog] = useState<AudioNotificationLogItem[]>([]);

  const lastChimeTimeRef = useRef<number>(0);
  const lastTriggeredSigRef = useRef<string>('');
  const lastSeverityRef = useRef<'NOMINAL' | 'SEVERE' | 'CRITICAL'>('NOMINAL');

  // Persist audio notification configuration
  useEffect(() => {
    try {
      const payload: PersistedAudioPrefs = {
        isArmed,
        preset,
        volume,
        cooldownSec,
        thresholds,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [isArmed, preset, volume, cooldownSec, thresholds]);

  // Unlock Web Audio seamlessly on user interaction if already armed
  useEffect(() => {
    if (!isArmed || audioStatus === 'running') return;
    const handleFirstGesture = () => {
      const next = unlockRadarAudio();
      setAudioStatus(next);
    };
    window.addEventListener('pointerdown', handleFirstGesture, { once: true });
    window.addEventListener('keydown', handleFirstGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [isArmed, audioStatus]);

  // Evaluate live telemetry & climate indices against thresholds
  const evaluation = useMemo(
    () =>
      evaluateClimateTelemetryBreaches({
        station,
        observation,
        decadalSummary,
        latestLightningDensityKm2,
        thresholds,
        unit,
      }),
    [station, observation, decadalSummary, latestLightningDensityKm2, thresholds, unit]
  );

  // Trigger audio alarm when severe/critical breach appears or escalates (with cooldown protection)
  useEffect(() => {
    if (evaluation.breaches.length === 0) {
      lastTriggeredSigRef.current = '';
      lastSeverityRef.current = 'NOMINAL';
      return;
    }

    const nowMs = Date.now();
    const isNewSignature = evaluation.signature !== lastTriggeredSigRef.current;
    const isEscalation =
      lastSeverityRef.current === 'SEVERE' && evaluation.highestSeverity === 'CRITICAL';
    const cooldownElapsed = nowMs - lastChimeTimeRef.current >= cooldownSec * 1000;

    if (!isNewSignature && !isEscalation && !cooldownElapsed) {
      return;
    }

    const topBreach: ClimateBreachEvent =
      evaluation.breaches.find((b) => b.severity === 'CRITICAL') || evaluation.breaches[0];

    let deliveryState: AudioNotificationLogItem['audioState'] = 'MUTED';
    if (isArmed) {
      if (cooldownElapsed || isEscalation || isNewSignature) {
        const played = playClimateThresholdBreachTone(
          evaluation.highestSeverity === 'CRITICAL' ? 'CRITICAL' : 'SEVERE',
          preset,
          volume
        );
        setAudioStatus(getAudioContextStatus());
        deliveryState = played ? 'PLAYED' : 'MUTED';
        if (played) {
          lastChimeTimeRef.current = nowMs;
        }
      } else {
        deliveryState = 'COOLDOWN';
      }
    }

    lastTriggeredSigRef.current = evaluation.signature;
    lastSeverityRef.current = evaluation.highestSeverity;

    const entry: AudioNotificationLogItem = {
      logId: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      timeUtc: topBreach.detectedAtUtc,
      stationIcao: station.icao,
      severity: topBreach.severity,
      title: topBreach.title,
      detail: `${topBreach.measuredDisplay} (limit ${topBreach.thresholdDisplay})`,
      audioState: deliveryState,
    };

    setAuditLog((prev) => [entry, ...prev.slice(0, 9)]);
  }, [evaluation, isArmed, preset, volume, cooldownSec, station.icao]);

  const handleToggleArmed = () => {
    const nextArmed = !isArmed;
    if (nextArmed) {
      const nextStatus = unlockRadarAudio();
      setAudioStatus(nextStatus);
      playClimateThresholdBreachTone('SEVERE', preset, volume);
      lastChimeTimeRef.current = Date.now();
    }
    setIsArmed(nextArmed);
  };

  const handleTestAlarm = (severity: 'SEVERE' | 'CRITICAL') => {
    const nextStatus = unlockRadarAudio();
    setAudioStatus(nextStatus);
    const played = playClimateThresholdBreachTone(severity, preset, volume);
    setAudioStatus(getAudioContextStatus());
    setIsTestFlashing(true);
    setTimeout(() => setIsTestFlashing(false), 1200);

    const entry: AudioNotificationLogItem = {
      logId: `TEST-${Date.now()}`,
      timeUtc: new Date().toISOString().slice(11, 19) + ' UTC',
      stationIcao: station.icao,
      severity,
      title: `Manual ${severity} Breach Audio Test`,
      detail: `Preset: ${CLIMATE_AUDIO_PRESETS.find((p) => p.id === preset)?.label || preset} · Vol ${Math.round(volume * 100)}%`,
      audioState: played ? 'PLAYED' : 'MUTED',
    };
    setAuditLog((prev) => [entry, ...prev.slice(0, 9)]);
  };

  const handleResetThresholds = () => {
    setThresholds({ ...DEFAULT_CLIMATE_BREACH_THRESHOLDS });
    setAcknowledgedSig('');
  };

  const tempUnit = unit === 'imperial' ? '°F' : '°C';
  const windUnit = unit === 'imperial' ? 'mph' : 'km/h';

  const displayTempThresh =
    unit === 'imperial'
      ? Number((thresholds.tempAnomalyAbsC * 1.8).toFixed(1))
      : Number(thresholds.tempAnomalyAbsC.toFixed(1));
  const displayWindThresh =
    unit === 'imperial'
      ? Math.round(thresholds.windGustKmh * 0.621371)
      : Math.round(thresholds.windGustKmh);

  const isUnacknowledgedBreach =
    evaluation.breaches.length > 0 && acknowledgedSig !== evaluation.signature;

  const statusTone =
    evaluation.highestSeverity === 'CRITICAL'
      ? 'border-rose-500/70 text-rose-300'
      : evaluation.highestSeverity === 'SEVERE'
      ? 'border-amber-500/60 text-amber-300'
      : 'border-slate-800/80 text-emerald-400';

  const statusGlyphLabel =
    evaluation.highestSeverity === 'CRITICAL'
      ? '✖ CRITICAL BREACH ACTIVE'
      : evaluation.highestSeverity === 'SEVERE'
      ? '▲ SEVERE THRESHOLD BREACH'
      : '● ALL TELEMETRY NOMINAL';

  return (
    <section
      aria-label="Climate Telemetry Audio Notification Engine"
      className={`bg-[#0b1324] border rounded-xl p-5 space-y-4 transition-colors ${
        isTestFlashing
          ? 'border-rose-400'
          : evaluation.highestSeverity === 'CRITICAL'
          ? 'border-rose-500/60'
          : evaluation.highestSeverity === 'SEVERE'
          ? 'border-amber-500/50'
          : 'border-slate-800/80'
      }`}
    >
      {/* ── HEADER & MASTER AUDIO CONTROL ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-800/80">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            {isArmed ? (
              <Volume2 className="w-4 h-4 text-cyan-400 shrink-0" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
              Severe Weather Threshold Audio Notification Engine
            </h3>
          </div>
          <p className="text-xs font-mono text-slate-400 mt-1 tabular-nums">
            {station.icao} Live Telemetry Watch
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span className={statusTone}>{statusGlyphLabel}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            Audio Driver: {audioStatus === 'running' ? 'Unlocked' : audioStatus === 'unavailable' ? 'Unsupported' : 'Standby (Click Arm/Test)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
          <button
            type="button"
            onClick={handleToggleArmed}
            aria-pressed={isArmed}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border font-bold transition-colors whitespace-nowrap shrink-0 ${
              isArmed
                ? 'bg-cyan-600 border-cyan-400 text-white hover:bg-cyan-500'
                : 'bg-[#060a14] border-slate-700 text-slate-200 hover:border-cyan-500/60'
            }`}
          >
            {isArmed ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{isArmed ? 'Audio Alerts Armed' : 'Arm Audio Alerts'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleTestAlarm('SEVERE')}
            className="flex items-center gap-1.5 bg-[#060a14] hover:bg-slate-800 border border-amber-500/50 text-amber-300 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Test Severe</span>
          </button>

          <button
            type="button"
            onClick={() => handleTestAlarm('CRITICAL')}
            className="flex items-center gap-1.5 bg-[#060a14] hover:bg-slate-800 border border-rose-500/50 text-rose-300 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Test Critical</span>
          </button>
        </div>
      </div>

      {/* ── ACTIVE BREACH SUMMARY BANNER ── */}
      {isUnacknowledgedBreach && (
        <div
          className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 font-mono text-xs ${
            evaluation.highestSeverity === 'CRITICAL'
              ? 'bg-rose-950/35 border-rose-500/60 text-rose-100'
              : 'bg-amber-950/30 border-amber-500/60 text-amber-100'
          }`}
        >
          <div className="space-y-1">
            <div className="font-bold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                {evaluation.breaches.length} Active Climate Threshold{' '}
                {evaluation.breaches.length === 1 ? 'Breach' : 'Breaches'} on {station.icao}
              </span>
            </div>
            <div className="text-[11px] text-slate-300 tabular-nums">
              {evaluation.breaches
                .map((b) => `${b.title}: ${b.measuredDisplay} (limit ${b.thresholdDisplay})`)
                .join(' · ')}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setAcknowledgedSig(evaluation.signature)}
            className="px-3 py-1.5 rounded-lg bg-[#060a14] border border-slate-700 hover:border-slate-500 text-slate-200 text-[11px] whitespace-nowrap shrink-0"
          >
            Acknowledge Banner
          </button>
        </div>
      )}

      {/* ── MAIN SPLIT: AUDIO CONFIG + THRESHOLD CALIBRATION (LEFT) & BREACH LOG (RIGHT) ── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        
        {/* LEFT COLUMN: AUDIO PRESET, COOLDOWN & THRESHOLD CONTROLS */}
        <div className="xl:col-span-7 bg-[#060a14] border border-slate-800/90 rounded-xl p-4 space-y-4 font-mono text-xs">
          {/* Tone Preset & Cooldown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[11px] text-slate-400 uppercase tracking-wider block">
                Alert Tone Preset
              </label>
              <select
                value={preset}
                onChange={(e) => setPreset(e.target.value as ClimateAudioPresetId)}
                className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded-lg px-2.5 py-2 text-slate-100 outline-none"
              >
                {CLIMATE_AUDIO_PRESETS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} — {opt.description}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span className="uppercase">Volume</span>
                  <span className="text-cyan-300 font-bold tabular-nums">
                    {Math.round(volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  aria-label="Audio Alert Volume"
                  className="w-full accent-cyan-400 cursor-pointer mt-2"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-slate-400 uppercase block">
                  Cooldown
                </label>
                <select
                  value={cooldownSec}
                  onChange={(e) => setCooldownSec(Number(e.target.value))}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded-lg px-2 py-2 text-slate-100 outline-none tabular-nums"
                >
                  <option value={10}>10 sec</option>
                  <option value={30}>30 sec</option>
                  <option value={60}>60 sec</option>
                  <option value={120}>2 min</option>
                </select>
              </div>
            </div>
          </div>

          {/* Severe Weather Trigger Thresholds */}
          <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider">
                Trigger Threshold Calibration
              </span>
              <button
                type="button"
                onClick={handleResetThresholds}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Defaults</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block truncate">
                  Temp Δ (±{tempUnit})
                </span>
                <input
                  type="number"
                  min={0.5}
                  max={25}
                  step={0.2}
                  value={displayTempThresh}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    const metricVal = unit === 'imperial' ? v / 1.8 : v;
                    setThresholds((prev) => ({
                      ...prev,
                      tempAnomalyAbsC: Math.max(0.3, Math.min(15, metricVal)),
                    }));
                  }}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2 py-1.5 text-slate-100 outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block truncate">
                  Lightning (/km²)
                </span>
                <input
                  type="number"
                  min={2}
                  max={50}
                  step={0.5}
                  value={thresholds.lightningDensityKm2}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    setThresholds((prev) => ({
                      ...prev,
                      lightningDensityKm2: Math.max(1, Math.min(50, v)),
                    }));
                  }}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2 py-1.5 text-slate-100 outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block truncate">
                  Drought SPI (≤)
                </span>
                <input
                  type="number"
                  min={-3.0}
                  max={-0.3}
                  step={0.05}
                  value={thresholds.spiDroughtFloor}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    setThresholds((prev) => ({
                      ...prev,
                      spiDroughtFloor: Math.max(-3.0, Math.min(-0.2, v)),
                    }));
                  }}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2 py-1.5 text-slate-100 outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block truncate">
                  Wind Gust ({windUnit})
                </span>
                <input
                  type="number"
                  min={20}
                  max={180}
                  step={5}
                  value={displayWindThresh}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    const kmh = unit === 'imperial' ? v / 0.621371 : v;
                    setThresholds((prev) => ({
                      ...prev,
                      windGustKmh: Math.max(25, Math.min(200, kmh)),
                    }));
                  }}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2 py-1.5 text-slate-100 outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block truncate">
                  Precip (% Norm)
                </span>
                <input
                  type="number"
                  min={105}
                  max={500}
                  step={10}
                  value={thresholds.precipExcessPct}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    setThresholds((prev) => ({
                      ...prev,
                      precipExcessPct: Math.max(105, Math.min(500, v)),
                    }));
                  }}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2 py-1.5 text-slate-100 outline-none"
                />
              </label>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: REAL-TIME BREACH AUDIO NOTIFICATION LOG */}
        <div className="xl:col-span-5 bg-[#060a14] border border-slate-800/90 rounded-xl p-4 space-y-2.5 font-mono text-xs">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-[11px] font-bold text-slate-200 uppercase tracking-wider">
              Audio Dispatch &amp; Breach Log ({auditLog.length})
            </span>
            {auditLog.length > 0 && (
              <button
                type="button"
                onClick={() => setAuditLog([])}
                className="text-[11px] text-slate-400 hover:text-slate-200"
              >
                Clear Log
              </button>
            )}
          </div>

          {auditLog.length === 0 ? (
            <div className="py-6 text-center text-[11px] text-slate-500">
              No threshold breaches logged yet. Lower a threshold or run a Test tone to verify audio dispatch.
            </div>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1 tabular-nums">
              {auditLog.map((item) => (
                <div
                  key={item.logId}
                  className="border border-slate-800/80 bg-[#0b1324] rounded-lg px-3 py-2 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-bold ${
                        item.severity === 'CRITICAL' ? 'text-rose-400' : 'text-amber-300'
                      }`}
                    >
                      {item.severity === 'CRITICAL' ? '✖ CRITICAL' : '▲ SEVERE'} · {item.stationIcao}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {item.timeUtc} ·{' '}
                      <span
                        className={
                          item.audioState === 'PLAYED'
                            ? 'text-cyan-300'
                            : item.audioState === 'COOLDOWN'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                        }
                      >
                        {item.audioState}
                      </span>
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-200 truncate">{item.title}</div>
                  <div className="text-[10px] text-slate-400 truncate">{item.detail}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
