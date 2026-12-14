import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Satellite,
  Play,
  Pause,
  RotateCcw,
  SkipBack,
  SkipForward,
  Layers,
  Thermometer,
  SlidersHorizontal,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Sparkles,
  Info,
  Compass,
  Download,
  Check,
  Radio,
  Repeat,
  ArrowLeftRight,
} from 'lucide-react';
import { WeatherStation, UnitSystem, RadarSweepFrame, CurrentObservation } from '../types/weather';
import {
  SatellitePlatform,
  SatelliteBand,
  SatelliteSnapshot,
  generateSatelliteSnapshot,
  sampleSatelliteBrightnessTempC,
} from '../utils/satelliteImagery';

export type SatelliteRgbComposite =
  | 'none'
  | 'natural_color'
  | 'air_mass'
  | 'convective_storm'
  | 'dust_plume'
  | 'volcanic_ash'
  | 'day_microphysics';

interface SatelliteViewerModuleProps {
  station: WeatherStation;
  observation: CurrentObservation;
  radarFrames: RadarSweepFrame[];
  unit: UnitSystem;
  variant?: 'expanded' | 'modal';
  onClose?: () => void;
}

const SATELLITE_BANDS: { id: SatelliteBand; label: string; short: string; desc: string }[] = [
  { id: 'IR_108', label: 'Clean Longwave IR (10.3 / 10.8 µm)', short: 'IR 10.8µm', desc: 'Cloud-top brightness temperature & overshooting top detection' },
  { id: 'WV_062', label: 'Upper-Tropospheric Water Vapor (6.2 µm)', short: 'WV 6.2µm', desc: 'Mid/upper-level moisture, dry intrusions & jet stream dynamics' },
  { id: 'VIS_064', label: 'High-Resolution Visible (0.64 µm HRV)', short: 'VIS HRV', desc: 'Daytime cloud optical depth, fog & fine cumulus detail' },
];

const RGB_COMPOSITES: { id: SatelliteRgbComposite; label: string; short: string; desc: string }[] = [
  { id: 'none', label: 'Single Band Raw', short: 'Raw Band', desc: 'Standard single spectral band display' },
  { id: 'natural_color', label: 'Natural Color RGB', short: 'Nat Color', desc: 'Simulated true-color daylight surface & cloud reflection' },
  { id: 'air_mass', label: 'Air Mass RGB (Airmass)', short: 'Air Mass', desc: 'Cyclonic Rossby wave intrusions, warm vs cold air masses' },
  { id: 'convective_storm', label: 'Convective Storm RGB', short: 'Convective', desc: 'Enhanced severe storm overshooting tops & ice particle size' },
  { id: 'dust_plume', label: 'Dust RGB (Saharan/Desert)', short: 'Dust RGB', desc: 'Highlights airborne mineral dust storms in pink/magenta' },
  { id: 'volcanic_ash', label: 'Volcanic Ash RGB', short: 'Ash RGB', desc: 'Tracks SO2 and silicate volcanic ash plumes in bright red/pink' },
  { id: 'day_microphysics', label: 'Day Microphysics RGB', short: 'Microphys', desc: 'Distinguishes ice clouds (red) from low water fog (yellow)' },
];

export const SatelliteViewerModule: React.FC<SatelliteViewerModuleProps> = ({
  station,
  observation,
  radarFrames,
  unit,
  variant = 'expanded',
  onClose,
}) => {
  const [platform, setPlatform] = useState<SatellitePlatform>(
    station.lon >= 60 || station.lon <= -170
      ? 'HIMAWARI'
      : station.lon <= -30
      ? 'GOES'
      : 'METEOSAT'
  );
  const [band, setBand] = useState<SatelliteBand>('IR_108');
  const [rgbComposite, setRgbComposite] = useState<SatelliteRgbComposite>('convective_storm');
  const [opacity, setOpacity] = useState<number>(0.85);
  const [scanIdx, setScanIdx] = useState<number>(radarFrames.length - 1);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [loopMode, setLoopMode] = useState<'loop' | 'bounce' | 'once'>('loop');
  const [showCloudTopsOverlay, setShowCloudTopsOverlay] = useState<boolean>(true);
  const [showGridOverlay, setShowGridOverlay] = useState<boolean>(true);
  const [cursorProbe, setCursorProbe] = useState<{
    xKm: number;
    yKm: number;
    btC: number;
    lat: number;
    lon: number;
    phase: string;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playbackDirRef = useRef<1 | -1>(1);

  const currentFrame = radarFrames[scanIdx] || radarFrames[0] || {
    timestamp: '12:00',
    points: [],
    stormCells: [],
  };

  // Generate snapshot for current frame
  const snapshot: SatelliteSnapshot = useMemo(() => {
    return generateSatelliteSnapshot(station, observation, currentFrame, scanIdx, radarFrames.length || 6, band, platform);
  }, [station, observation, currentFrame, scanIdx, radarFrames.length, band, platform]);

  // Animation loop
  useEffect(() => {
    if (!isPlaying || radarFrames.length <= 1) return;
    const intervalMs = Math.max(300, Math.round(1800 / playbackSpeed));
    const timer = setInterval(() => {
      setScanIdx((prev) => {
        const maxIdx = Math.max(0, radarFrames.length - 1);
        if (loopMode === 'bounce') {
          let next = prev + playbackDirRef.current;
          if (next >= maxIdx) {
            playbackDirRef.current = -1;
            next = maxIdx;
          } else if (next <= 0) {
            playbackDirRef.current = 1;
            next = 0;
          }
          return next;
        }
        if (loopMode === 'once') {
          if (prev >= maxIdx) {
            setIsPlaying(false);
            return maxIdx;
          }
          return prev + 1;
        }
        return (prev + 1) % radarFrames.length;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isPlaying, playbackSpeed, loopMode, radarFrames.length]);

  // Render Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, w, h);

    const gridSize = snapshot.gridSize;
    const cellW = w / gridSize;
    const cellH = h / gridSize;

    for (let row = 0; row < gridSize; row++) {
      for (let col = 0; col < gridSize; col++) {
        const bt = snapshot.grid[row * gridSize + col];
        let r = 15;
        let g = 23;
        let b = 42;
        let a = 0.85;

        // Apply RGB Composite Color Modeling
        if (rgbComposite === 'natural_color') {
          if (bt > -10) {
            r = 30 + (28 * (28 - bt)) / 40;
            g = 65 + (45 * (28 - bt)) / 40;
            b = 40 + (30 * (28 - bt)) / 40;
            a = 0.75;
          } else {
            const albedo = Math.min(1, Math.max(0, (-bt - 10) / 60));
            r = Math.round(180 + albedo * 75);
            g = Math.round(185 + albedo * 70);
            b = Math.round(200 + albedo * 55);
            a = 0.92;
          }
        } else if (rgbComposite === 'air_mass') {
          // Warm dry air = red/orange; cold polar air = blue; deep moisture = green
          if (bt > -20) {
            r = 195; g = 85; b = 35; a = 0.82;
          } else if (bt > -45) {
            r = 34; g = 197; b = 94; a = 0.88;
          } else {
            r = 59; g = 130; b = 246; a = 0.94;
          }
        } else if (rgbComposite === 'convective_storm') {
          if (bt > -30) {
            r = 20; g = 40; b = 70; a = 0.7;
          } else if (bt > -55) {
            r = 245; g = 158; b = 11; a = 0.9;
          } else if (bt > -68) {
            r = 239; g = 68; b = 68; a = 0.95;
          } else {
            r = 217; g = 70; b = 239; a = 1.0; // Over shooting top magenta core
          }
        } else if (rgbComposite === 'dust_plume') {
          if (bt > -15 && bt < 15) {
            r = 236; g = 72; b = 153; a = 0.85; // Pink dust highlight
          } else {
            const lum = Math.max(20, Math.min(220, Math.round(120 + bt * 1.5)));
            r = lum; g = lum; b = lum; a = 0.78;
          }
        } else if (rgbComposite === 'volcanic_ash') {
          if (bt > -35 && bt < -10) {
            r = 244; g = 63; b = 94; a = 0.92; // Coral ash
          } else {
            const lum = Math.max(15, Math.min(200, Math.round(100 + bt)));
            r = lum; g = lum - 10; b = lum + 20; a = 0.75;
          }
        } else if (rgbComposite === 'day_microphysics') {
          if (bt > -25) {
            r = 234; g = 179; b = 8; a = 0.82; // Low liquid water cloud yellow
          } else {
            r = 239; g = 68; b = 68; a = 0.92; // High ice cloud red
          }
        } else {
          // Standard single band
          const norm = Math.max(0, Math.min(1, (bt + 80) / 100));
          r = Math.round(norm * 255);
          g = Math.round(norm * 255);
          b = 255;
          a = Math.max(0.2, norm * opacity);
        }

        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
        ctx.fillRect(col * cellW, row * cellH, cellW + 0.6, cellH + 0.6);
      }
    }

    // Draw latitude/longitude graticule overlay
    if (showGridOverlay) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      for (let g = 1; g < 4; g++) {
        const pos = (w / 4) * g;
        ctx.beginPath();
        ctx.moveTo(pos, 0); ctx.lineTo(pos, h);
        ctx.moveTo(0, pos); ctx.lineTo(w, pos);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Draw overshooting convective cloud tops
    if (showCloudTopsOverlay && snapshot.cellTops.length > 0) {
      snapshot.cellTops.forEach((cell) => {
        const normX = (cell.xKm + snapshot.domainKm) / (snapshot.domainKm * 2);
        const normY = (cell.yKm + snapshot.domainKm) / (snapshot.domainKm * 2);
        const cx = normX * w;
        const cy = normY * h;

        ctx.beginPath();
        ctx.arc(cx, cy, cell.overshootingTop ? 8 : 5, 0, Math.PI * 2);
        ctx.fillStyle = cell.overshootingTop ? 'rgba(244, 63, 94, 0.9)' : 'rgba(251, 191, 36, 0.85)';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillText(`${cell.cellId} (${cell.cloudTopBtC}°C)`, cx + 10, cy + 3);
      });
    }
  }, [snapshot, rgbComposite, opacity, showCloudTopsOverlay, showGridOverlay]);

  const probeSatelliteAtClientPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const normX = Math.max(0, Math.min(1, px / rect.width));
    const normY = Math.max(0, Math.min(1, py / rect.height));

    const xKm = -snapshot.domainKm + normX * (snapshot.domainKm * 2);
    const yKm = -snapshot.domainKm + normY * (snapshot.domainKm * 2);
    const btC = sampleSatelliteBrightnessTempC(snapshot, xKm, yKm);

    const latDelta = -yKm / 110.574;
    const lonScale = Math.max(0.2, Math.cos((station.lat * Math.PI) / 180)) * 111.32;
    const lonDelta = xKm / lonScale;

    const phase = btC <= -63 ? 'Overshooting Core (Ice Phase)' : btC <= -40 ? 'Deep Anvil Shield' : btC <= -20 ? 'Mid Cloud Deck' : 'Surface / Low Stratiform';

    setCursorProbe({
      xKm: Number(xKm.toFixed(1)),
      yKm: Number(yKm.toFixed(1)),
      btC,
      lat: Number((station.lat + latDelta).toFixed(4)),
      lon: Number((station.lon + lonDelta).toFixed(4)),
      phase,
    });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    probeSatelliteAtClientPoint(e.clientX, e.clientY);
  };

  const handleCanvasTouch = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    probeSatelliteAtClientPoint(touch.clientX, touch.clientY);
  };

  return (
    <div className="w-full bg-[#060a14] border border-slate-800 rounded-2xl p-4 font-mono text-slate-100 shadow-2xl space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-cyan-950/80 border border-cyan-500/40 text-cyan-400">
            <Satellite className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h2 className="text-sm sm:text-base font-bold text-white uppercase tracking-wider">
                Multispectral Geostationary Satellite Imagery Viewer
              </h2>
              <span className="text-xs text-cyan-400 font-semibold">
                {snapshot.platformName} ({snapshot.subSatelliteLon})
              </span>
            </div>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {snapshot.bandLabel} · Wavelength: {snapshot.wavelengthUm} · Scan Age: <strong className="text-emerald-400">{snapshot.scanAgeMin}m ago</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#0b1324] border border-slate-800 rounded-lg p-0.5 text-xs">
            {(['GOES', 'HIMAWARI', 'METEOSAT'] as SatellitePlatform[]).map((plt) => (
              <button
                key={plt}
                type="button"
                onClick={() => setPlatform(plt)}
                className={`px-3 py-1 rounded transition-colors ${
                  platform === plt ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {plt === 'HIMAWARI' ? 'Himawari-9' : plt}
              </button>
            ))}
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              aria-label="Close Satellite Viewer"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Control Strip: Bands & RGB Composites */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
        {/* Spectral Bands */}
        <div className="lg:col-span-5 bg-[#0b1324] border border-slate-800 rounded-xl p-2.5 space-y-2">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Spectral Bands</span>
          <div className="grid grid-cols-3 gap-1.5">
            {SATELLITE_BANDS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setBand(b.id)}
                className={`min-h-[38px] p-1.5 rounded border text-center transition-colors ${
                  band === b.id ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200 font-bold' : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={b.desc}
              >
                <span className="text-[11px] sm:text-[10px] block truncate">{b.short}</span>
              </button>
            ))}
          </div>
        </div>

        {/* RGB Composites */}
        <div className="lg:col-span-7 bg-[#0b1324] border border-slate-800 rounded-xl p-2.5 space-y-2">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">RGB Composite Overlays</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {RGB_COMPOSITES.map((rgb) => (
              <button
                key={rgb.id}
                type="button"
                onClick={() => setRgbComposite(rgb.id)}
                className={`min-h-[38px] p-1.5 rounded border text-left transition-colors ${
                  rgbComposite === rgb.id ? 'bg-amber-950/80 border-amber-400 text-amber-200 font-bold' : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={rgb.desc}
              >
                <span className="text-[11px] sm:text-[10px] block truncate">{rgb.short}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Viewport + Canvas */}
      <div className="relative bg-[#050912] border border-slate-800 rounded-xl overflow-hidden flex items-center justify-center p-2">
        <canvas
          ref={canvasRef}
          width={520}
          height={520}
          onMouseMove={handleCanvasMouseMove}
          onMouseLeave={() => setCursorProbe(null)}
          onTouchStart={handleCanvasTouch}
          onTouchMove={handleCanvasTouch}
          onTouchEnd={() => setCursorProbe(null)}
          className="w-full max-w-[340px] sm:max-w-[480px] aspect-square rounded-lg cursor-crosshair block touch-none select-none shadow-inner"
        />

        {/* Floating Metadata Badge */}
        <div className="absolute top-3 left-3 bg-[#0b1324]/92 border border-slate-700/80 rounded-lg px-2.5 py-1 text-[10px] font-mono backdrop-blur flex items-center gap-2 shadow-lg">
          <span className="text-cyan-300 font-bold">{snapshot.platform}</span>
          <span className="text-slate-400">·</span>
          <span className="text-amber-300">{rgbComposite === 'none' ? band : rgbComposite.replace('_', ' ').toUpperCase()}</span>
        </div>

        {/* Floating Storm Tops Badge */}
        <div className="absolute top-3 right-3 bg-[#0b1324]/92 border border-slate-700/80 rounded-lg px-2.5 py-1 text-[10px] font-mono backdrop-blur flex items-center gap-2 shadow-lg">
          <span className="text-rose-400 font-bold">Overshooting: {snapshot.overshootingAreaKm2} km²</span>
        </div>
      </div>

      {/* Cursor Probe / Telemetry Strip */}
      <div className="bg-[#0b1324]/80 border border-slate-800 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-cyan-300 font-semibold">
            Coldest Top: <strong className="text-rose-400">{snapshot.coldestTopC}°C</strong>
          </span>
          <span className="text-slate-400">
            Anvil Shield: <strong className="text-white">{snapshot.anvilShieldAreaKm2} km²</strong>
          </span>
          <span className="text-slate-400">
            Dry Intrusion: <strong className="text-amber-300">{snapshot.dryIntrusionPct}%</strong>
          </span>
        </div>

        {cursorProbe ? (
          <div className="text-cyan-200">
            Cursor: {cursorProbe.btC}°C ({cursorProbe.phase}) · Lat {cursorProbe.lat}, Lon {cursorProbe.lon}
          </div>
        ) : (
          <div className="text-slate-500">Hover over satellite viewport to probe cloud temperature &amp; phase</div>
        )}
      </div>

      {/* Playback Control Bar */}
      <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setScanIdx(0);
            }}
            className="p-2 rounded-lg bg-[#060a14] border border-slate-800 text-slate-300 hover:text-white"
            title="First Scan"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause Loop' : 'Play Loop'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-slate-400">Scan {scanIdx + 1}/{radarFrames.length || 6}</span>
          <div className="flex items-center bg-[#060a14] border border-slate-800 rounded-lg p-0.5">
            {[1, 2, 4].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setPlaybackSpeed(spd)}
                className={`px-2 py-0.5 rounded transition-colors ${
                  playbackSpeed === spd ? 'bg-cyan-700 text-white font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
            <input
              type="checkbox"
              checked={showCloudTopsOverlay}
              onChange={(e) => setShowCloudTopsOverlay(e.target.checked)}
              className="accent-cyan-400 cursor-pointer rounded"
            />
            <span>Storm Tops</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
            <input
              type="checkbox"
              checked={showGridOverlay}
              onChange={(e) => setShowGridOverlay(e.target.checked)}
              className="accent-cyan-400 cursor-pointer rounded"
            />
            <span>Graticule</span>
          </label>
        </div>
      </div>
    </div>
  );
};
