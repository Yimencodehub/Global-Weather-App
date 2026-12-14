// Real-time Web Audio synthesizer for severe meteorological alerts (zero external audio dependencies)

export type LightningAudioPresetId =
  | 'emergency_tone'
  | 'geiger_click'
  | 'radar_chirp'
  | 'aviation_klaxon';

export interface LightningAudioPresetOption {
  id: LightningAudioPresetId;
  label: string;
  description: string;
}

export const LIGHTNING_AUDIO_PRESETS: LightningAudioPresetOption[] = [
  {
    id: 'emergency_tone',
    label: 'Emergency Tone',
    description: 'Calibrated dual-tone emergency alert chime',
  },
  {
    id: 'geiger_click',
    label: 'Geiger Counter',
    description: 'High-rate electrostatic discharge click burst',
  },
  {
    id: 'radar_chirp',
    label: 'Radar Chirp',
    description: 'Linear FM Doppler pulse sweep chirp',
  },
  {
    id: 'aviation_klaxon',
    label: 'Aviation Klaxon',
    description: 'Dual-oscillator terminal ramp ground-stop horn',
  },
];

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function unlockRadarAudio(): AudioContext['state'] | 'unavailable' {
  const ctx = getAudioContext();
  return ctx ? ctx.state : 'unavailable';
}

export function getAudioContextStatus(): AudioContext['state'] | 'unavailable' {
  if (typeof window === 'undefined') return 'unavailable';
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return 'unavailable';
  return sharedAudioCtx ? sharedAudioCtx.state : 'suspended';
}

export type ClimateAudioPresetId =
  | 'climate_chime'
  | 'emergency_tone'
  | 'radar_chirp'
  | 'aviation_klaxon';

export interface ClimateAudioPresetOption {
  id: ClimateAudioPresetId;
  label: string;
  description: string;
}

export const CLIMATE_AUDIO_PRESETS: ClimateAudioPresetOption[] = [
  {
    id: 'climate_chime',
    label: 'Telemetry Chime',
    description: 'Calibrated harmonic threshold alert for climate anomalies',
  },
  {
    id: 'emergency_tone',
    label: 'Emergency Tone',
    description: 'Dual-tone severe weather civil broadcast alert chime',
  },
  {
    id: 'radar_chirp',
    label: 'Radar Chirp',
    description: 'Linear FM Doppler sweep telemetry pulse',
  },
  {
    id: 'aviation_klaxon',
    label: 'Aviation Klaxon',
    description: 'High-priority dual-oscillator extreme breach horn',
  },
];

function playEmergencyTonePreset(ctx: AudioContext, now: number, severity: 'SEVERE' | 'CRITICAL', vol = 1) {
  const pulses =
    severity === 'CRITICAL'
      ? [
          { start: 0, freq: 987.77, dur: 0.14 },
          { start: 0.17, freq: 1318.51, dur: 0.14 },
          { start: 0.36, freq: 987.77, dur: 0.14 },
          { start: 0.53, freq: 1318.51, dur: 0.2 },
        ]
      : [
          { start: 0, freq: 880, dur: 0.15 },
          { start: 0.19, freq: 1174.66, dur: 0.22 },
        ];

  pulses.forEach((pulse) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pulse.freq, now + pulse.start);

    gain.gain.setValueAtTime(0.0001, now + pulse.start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, 0.14 * vol), now + pulse.start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + pulse.start + pulse.dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + pulse.start);
    osc.stop(now + pulse.start + pulse.dur + 0.02);
  });
}

function playClimateChimePreset(ctx: AudioContext, now: number, severity: 'SEVERE' | 'CRITICAL', vol = 1) {
  const notes =
    severity === 'CRITICAL'
      ? [
          { start: 0, freq: 1046.5, dur: 0.13 },
          { start: 0.14, freq: 783.99, dur: 0.13 },
          { start: 0.29, freq: 1046.5, dur: 0.13 },
          { start: 0.43, freq: 1396.91, dur: 0.24 },
        ]
      : [
          { start: 0, freq: 659.25, dur: 0.16 },
          { start: 0.17, freq: 987.77, dur: 0.22 },
        ];

  notes.forEach((note) => {
    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    harmonic.type = 'triangle';
    osc.frequency.setValueAtTime(note.freq, now + note.start);
    harmonic.frequency.setValueAtTime(note.freq * 1.5, now + note.start);

    gain.gain.setValueAtTime(0.0001, now + note.start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, 0.15 * vol), now + note.start + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);

    osc.connect(gain);
    harmonic.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now + note.start);
    harmonic.start(now + note.start);
    osc.stop(now + note.start + note.dur + 0.02);
    harmonic.stop(now + note.start + note.dur + 0.02);
  });
}

function playGeigerClickPreset(ctx: AudioContext, now: number, severity: 'SEVERE' | 'CRITICAL', vol = 1) {
  const offsets =
    severity === 'CRITICAL'
      ? [0, 0.032, 0.068, 0.091, 0.135, 0.162, 0.198, 0.24, 0.275, 0.312, 0.348, 0.39, 0.435, 0.478]
      : [0, 0.055, 0.095, 0.16, 0.215, 0.285, 0.34, 0.415, 0.48];

  const sampleCount = Math.max(64, Math.floor(ctx.sampleRate * 0.008));
  const noiseBuffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const channel = noiseBuffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    const decay = Math.exp((-i / sampleCount) * 7.5);
    channel[i] = (Math.random() * 2 - 1) * decay;
  }

  offsets.forEach((offset, idx) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400 + (idx % 3) * 650, now + offset);
    filter.Q.setValueAtTime(3.2, now + offset);

    const gain = ctx.createGain();
    const peak = Math.max(0.01, (idx % 3 === 0 ? 0.26 : 0.18) * vol);
    gain.gain.setValueAtTime(peak, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.008);

    const tickOsc = ctx.createOscillator();
    const tickGain = ctx.createGain();
    tickOsc.type = 'square';
    tickOsc.frequency.setValueAtTime(1600 + (idx % 4) * 320, now + offset);
    tickGain.gain.setValueAtTime(Math.max(0.005, 0.08 * vol), now + offset);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.006);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    tickOsc.connect(tickGain);
    tickGain.connect(ctx.destination);

    src.start(now + offset);
    src.stop(now + offset + 0.01);
    tickOsc.start(now + offset);
    tickOsc.stop(now + offset + 0.008);
  });
}

function playRadarChirpPreset(ctx: AudioContext, now: number, severity: 'SEVERE' | 'CRITICAL', vol = 1) {
  const chirps =
    severity === 'CRITICAL'
      ? [
          { start: 0, fStart: 620, fEnd: 2350, dur: 0.13 },
          { start: 0.17, fStart: 680, fEnd: 2450, dur: 0.13 },
          { start: 0.34, fStart: 740, fEnd: 2600, dur: 0.16 },
        ]
      : [
          { start: 0, fStart: 580, fEnd: 1980, dur: 0.16 },
          { start: 0.21, fStart: 640, fEnd: 2150, dur: 0.18 },
        ];

  chirps.forEach((chirp) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(chirp.fStart, now + chirp.start);
    osc.frequency.exponentialRampToValueAtTime(chirp.fEnd, now + chirp.start + chirp.dur);

    gain.gain.setValueAtTime(0.0001, now + chirp.start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, 0.15 * vol), now + chirp.start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + chirp.start + chirp.dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + chirp.start);
    osc.stop(now + chirp.start + chirp.dur + 0.02);
  });
}

function playAviationKlaxonPreset(ctx: AudioContext, now: number, severity: 'SEVERE' | 'CRITICAL', vol = 1) {
  const blasts =
    severity === 'CRITICAL'
      ? [
          { start: 0, dur: 0.16 },
          { start: 0.21, dur: 0.16 },
          { start: 0.42, dur: 0.24 },
        ]
      : [
          { start: 0, dur: 0.2 },
          { start: 0.27, dur: 0.22 },
        ];

  blasts.forEach((blast) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(440, now + blast.start);
    osc2.frequency.setValueAtTime(554.37, now + blast.start);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1450, now + blast.start);

    gain.gain.setValueAtTime(0.0001, now + blast.start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, 0.09 * vol), now + blast.start + 0.02);
    gain.gain.setValueAtTime(Math.max(0.01, 0.085 * vol), now + blast.start + blast.dur - 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + blast.start + blast.dur);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now + blast.start);
    osc2.start(now + blast.start);
    osc1.stop(now + blast.start + blast.dur + 0.02);
    osc2.stop(now + blast.start + blast.dur + 0.02);
  });
}

/**
 * Plays a calibrated severe CG lightning alert alarm using the selected sound preset via Web Audio API.
 * Returns true if the audio context was running/scheduled cleanly.
 */
export function playSevereLightningAlertTone(
  severity: 'SEVERE' | 'CRITICAL' = 'SEVERE',
  preset: LightningAudioPresetId = 'emergency_tone'
): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    switch (preset) {
      case 'geiger_click':
        playGeigerClickPreset(ctx, now, severity, 1);
        break;
      case 'radar_chirp':
        playRadarChirpPreset(ctx, now, severity, 1);
        break;
      case 'aviation_klaxon':
        playAviationKlaxonPreset(ctx, now, severity, 1);
        break;
      case 'emergency_tone':
      default:
        playEmergencyTonePreset(ctx, now, severity, 1);
        break;
    }

    return ctx.state === 'running';
  } catch {
    return false;
  }
}

/**
 * Plays an audio notification tone for severe climate telemetry threshold breaches.
 */
export function playClimateThresholdBreachTone(
  severity: 'SEVERE' | 'CRITICAL' = 'SEVERE',
  preset: ClimateAudioPresetId = 'climate_chime',
  volume = 0.8
): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    const clampedVol = Math.max(0.05, Math.min(1.0, volume));

    const scheduleTone = () => {
      const now = ctx.currentTime;
      switch (preset) {
        case 'emergency_tone':
          playEmergencyTonePreset(ctx, now, severity, clampedVol);
          break;
        case 'radar_chirp':
          playRadarChirpPreset(ctx, now, severity, clampedVol);
          break;
        case 'aviation_klaxon':
          playAviationKlaxonPreset(ctx, now, severity, clampedVol);
          break;
        case 'climate_chime':
        default:
          playClimateChimePreset(ctx, now, severity, clampedVol);
          break;
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          scheduleTone();
        })
        .catch(() => {});
      return false;
    }

    scheduleTone();
    return true;
  } catch {
    return false;
  }
}

export type CapeAudioPresetId =
  | 'convective_siren'
  | 'aviation_klaxon'
  | 'emergency_tone'
  | 'radar_chirp';

export interface CapeAudioPresetOption {
  id: CapeAudioPresetId;
  label: string;
  description: string;
}

export const CAPE_AUDIO_PRESETS: CapeAudioPresetOption[] = [
  {
    id: 'convective_siren',
    label: 'Convective Siren',
    description: 'Frequency-modulated severe supercell warning siren',
  },
  {
    id: 'aviation_klaxon',
    label: 'Aviation Klaxon',
    description: 'High-priority dual-oscillator ground-stop horn',
  },
  {
    id: 'emergency_tone',
    label: 'Emergency Tone',
    description: 'Calibrated dual-tone EAS broadcast alert chime',
  },
  {
    id: 'radar_chirp',
    label: 'Radar Chirp',
    description: 'Linear Doppler pulse sweep chirp',
  },
];

function playConvectiveSirenPreset(
  ctx: AudioContext,
  now: number,
  severity: 'ELEVATED' | 'SEVERE' | 'EXTREME',
  vol = 1
) {
  const sweeps =
    severity === 'EXTREME'
      ? [
          { start: 0, fStart: 560, fEnd: 1120, dur: 0.22 },
          { start: 0.24, fStart: 1120, fEnd: 600, dur: 0.2 },
          { start: 0.46, fStart: 600, fEnd: 1260, dur: 0.24 },
          { start: 0.72, fStart: 1260, fEnd: 640, dur: 0.22 },
        ]
      : severity === 'SEVERE'
      ? [
          { start: 0, fStart: 620, fEnd: 1040, dur: 0.24 },
          { start: 0.26, fStart: 1040, fEnd: 660, dur: 0.22 },
        ]
      : [{ start: 0, fStart: 660, fEnd: 920, dur: 0.25 }];

  sweeps.forEach((sweep) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(sweep.fStart, now + sweep.start);
    osc.frequency.exponentialRampToValueAtTime(sweep.fEnd, now + sweep.start + sweep.dur);

    gain.gain.setValueAtTime(0.0001, now + sweep.start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, 0.16 * vol), now + sweep.start + 0.02);
    gain.gain.setValueAtTime(Math.max(0.01, 0.15 * vol), now + sweep.start + sweep.dur - 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + sweep.start + sweep.dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + sweep.start);
    osc.stop(now + sweep.start + sweep.dur + 0.02);
  });
}

/**
 * Plays an automated audio-visual warning tone for convective available potential energy (CAPE) threshold breaches.
 */
export function playConvectiveCapeAlarmTone(
  severity: 'ELEVATED' | 'SEVERE' | 'EXTREME' = 'SEVERE',
  preset: CapeAudioPresetId = 'convective_siren',
  volume = 0.85
): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    const clampedVol = Math.max(0.05, Math.min(1.0, volume));

    const scheduleTone = () => {
      const now = ctx.currentTime;
      switch (preset) {
        case 'aviation_klaxon':
          playAviationKlaxonPreset(
            ctx,
            now,
            severity === 'EXTREME' ? 'CRITICAL' : 'SEVERE',
            clampedVol
          );
          break;
        case 'emergency_tone':
          playEmergencyTonePreset(
            ctx,
            now,
            severity === 'EXTREME' ? 'CRITICAL' : 'SEVERE',
            clampedVol
          );
          break;
        case 'radar_chirp':
          playRadarChirpPreset(
            ctx,
            now,
            severity === 'EXTREME' ? 'CRITICAL' : 'SEVERE',
            clampedVol
          );
          break;
        case 'convective_siren':
        default:
          playConvectiveSirenPreset(ctx, now, severity, clampedVol);
          break;
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          scheduleTone();
        })
        .catch(() => {});
      return false;
    }

    scheduleTone();
    return true;
  } catch {
    return false;
  }
}

