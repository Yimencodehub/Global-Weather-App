import React, { useEffect, useRef, useState } from 'react';
import { Globe, Pause, Play, RotateCw, Satellite, Sparkles } from 'lucide-react';
import { WeatherStation } from '../types/weather';

interface OrbitalWeatherGlobeProps {
  station: WeatherStation;
  onLaunchMeteo: () => void;
}

// Simplified continental [lon, lat] outline rings (degrees) for clean 3D orthographic globe rotation
const CONTINENT_POLYGONS: [number, number][][] = [
  // North America
  [
    [-165, 65], [-140, 70], [-100, 68], [-80, 62], [-60, 48], [-72, 41],
    [-81, 25], [-90, 21], [-97, 26], [-105, 20], [-86, 10], [-95, 16],
    [-112, 24], [-124, 40], [-130, 54], [-152, 60], [-165, 65],
  ],
  // South America
  [
    [-80, 10], [-62, 11], [-48, 0], [-35, -6], [-39, -18], [-48, -28],
    [-58, -38], [-68, -54], [-74, -46], [-72, -30], [-70, -18], [-81, -5], [-80, 10],
  ],
  // Africa & Eurasia (connected generalized landmass silhouette for clean globe clarity)
  [
    [-17, 15], [-6, 36], [10, 37], [32, 31], [43, 12], [51, 12],
    [41, -2], [40, -16], [32, -28], [18, -34], [12, -16], [9, 4], [-10, 5], [-17, 15],
  ],
  // Europe + Asia
  [
    [-9, 37], [-9, 43], [2, 51], [10, 58], [22, 68], [45, 68], [80, 72],
    [130, 70], [170, 66], [160, 54], [140, 42], [122, 35], [120, 23],
    [108, 16], [104, 2], [96, 16], [88, 22], [78, 8], [68, 23], [56, 26],
    [44, 13], [35, 30], [28, 41], [15, 42], [4, 43], [-9, 37],
  ],
  // Australia
  [
    [114, -22], [129, -14], [142, -11], [153, -26], [148, -38],
    [136, -35], [122, -34], [114, -22],
  ],
];

function projectOrtho(
  lonDeg: number,
  latDeg: number,
  centerLonDeg: number,
  tiltLatDeg: number,
  radius: number,
  cx: number,
  cy: number
): { x: number; y: number; z: number } {
  const lambda = ((lonDeg - centerLonDeg) * Math.PI) / 180;
  const phi = (latDeg * Math.PI) / 180;
  const phi0 = (tiltLatDeg * Math.PI) / 180;

  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const cosPhi0 = Math.cos(phi0);
  const sinPhi0 = Math.sin(phi0);

  const x = cx + radius * cosPhi * Math.sin(lambda);
  const y = cy - radius * (cosPhi0 * sinPhi - sinPhi0 * cosPhi * Math.cos(lambda));
  const z = sinPhi0 * sinPhi + cosPhi0 * cosPhi * Math.cos(lambda);
  return { x, y, z };
}

export const OrbitalWeatherGlobe: React.FC<OrbitalWeatherGlobeProps> = ({
  station,
  onLaunchMeteo,
}) => {
  const [displayMode, setDisplayMode] = useState<'globe' | 'snapshot'>('globe');
  const [isRotating, setIsRotating] = useState(true);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2>(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotLonRef = useRef<number>(-station.lon);
  const tiltLatRef = useRef<number>(18);
  const isDraggingRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isRotatingRef = useRef(isRotating);
  const speedRef = useRef(speedMultiplier);

  useEffect(() => {
    isRotatingRef.current = isRotating;
  }, [isRotating]);

  useEffect(() => {
    speedRef.current = speedMultiplier;
  }, [speedMultiplier]);

  useEffect(() => {
    if (displayMode !== 'globe') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let timePhase = 0;

    // Seed wind particles across latitude/longitude bands
    const windParticles = Array.from({ length: 110 }, (_, idx) => ({
      lon: ((idx * 37) % 360) - 180,
      lat: (((idx * 23) % 130) - 65),
      speed: 0.4 + ((idx % 5) * 0.12),
      isCyan: idx % 3 !== 0,
    }));

    const renderFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.max(320, Math.round(rect.width * dpr));
      const targetH = Math.max(240, Math.round(rect.height * dpr));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.5;
      const cy = h * 0.51;
      const radius = Math.min(w, h) * 0.37;

      if (isRotatingRef.current && !isDraggingRef.current) {
        rotLonRef.current = (rotLonRef.current + 0.22 * speedRef.current) % 360;
      }
      timePhase += 0.022 * (isRotatingRef.current ? speedRef.current : 0.35);

      ctx.clearRect(0, 0, w, h);

      // 1. Deep space atmospheric halo
      const outerHalo = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius * 1.48);
      outerHalo.addColorStop(0, 'rgba(14, 116, 204, 0.22)');
      outerHalo.addColorStop(0.55, 'rgba(6, 78, 138, 0.12)');
      outerHalo.addColorStop(1, 'rgba(2, 6, 18, 0)');
      ctx.fillStyle = outerHalo;
      ctx.fillRect(0, 0, w, h);

      // 2. Back half of tilted orbital ring (behind Earth)
      const orbitTilt = -0.34;
      const orbitRx = radius * 1.38;
      const orbitRy = radius * 0.46;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(orbitTilt);
      ctx.beginPath();
      ctx.ellipse(0, 0, orbitRx, orbitRy, 0, Math.PI, Math.PI * 2);
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.32)';
      ctx.lineWidth = Math.max(1, dpr * 1.1);
      ctx.stroke();
      ctx.restore();

      // 3. Sphere ocean body + specular lighting
      const sphereGrad = ctx.createRadialGradient(
        cx - radius * 0.32,
        cy - radius * 0.28,
        radius * 0.1,
        cx,
        cy,
        radius
      );
      sphereGrad.addColorStop(0, '#0f3669');
      sphereGrad.addColorStop(0.45, '#071c3d');
      sphereGrad.addColorStop(0.88, '#030b1c');
      sphereGrad.addColorStop(1, '#020612');

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = sphereGrad;
      ctx.fill();

      // Clip interior to sphere for graticules, continents, and wind streams
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();

      // 4. Latitude & Longitude graticule grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = Math.max(0.8, dpr * 0.7);
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath();
        let started = false;
        for (let lon = -180; lon <= 180; lon += 6) {
          const p = projectOrtho(lon, lat, rotLonRef.current, tiltLatRef.current, radius, cx, cy);
          if (p.z > 0) {
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          } else {
            started = false;
          }
        }
        ctx.stroke();
      }
      for (let lon = -180; lon < 180; lon += 30) {
        ctx.beginPath();
        let started = false;
        for (let lat = -85; lat <= 85; lat += 5) {
          const p = projectOrtho(lon, lat, rotLonRef.current, tiltLatRef.current, radius, cx, cy);
          if (p.z > 0) {
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          } else {
            started = false;
          }
        }
        ctx.stroke();
      }

      // 5. Continents (projected glowing outlines & subtle ocean-contrast fill)
      CONTINENT_POLYGONS.forEach((poly) => {
        ctx.beginPath();
        let hasVisible = false;
        let started = false;
        poly.forEach(([lon, lat]) => {
          const p = projectOrtho(lon, lat, rotLonRef.current, tiltLatRef.current, radius, cx, cy);
          if (p.z > -0.05) {
            hasVisible = true;
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          } else {
            started = false;
          }
        });
        if (hasVisible) {
          ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
          ctx.lineWidth = Math.max(1, dpr * 0.9);
          ctx.stroke();
        }
      });

      // 6. Animated Flowing Wind Stream Arrows across Sphere
      windParticles.forEach((wp) => {
        if (isRotatingRef.current) {
          wp.lon = ((wp.lon + wp.speed * speedRef.current + 180) % 360) - 180;
        }
        const p1 = projectOrtho(wp.lon, wp.lat, rotLonRef.current, tiltLatRef.current, radius, cx, cy);
        const p2 = projectOrtho(wp.lon + 6, wp.lat + Math.sin(wp.lat * 0.08) * 2.2, rotLonRef.current, tiltLatRef.current, radius, cx, cy);
        if (p1.z > 0.08 && p2.z > 0.08) {
          const alpha = Math.min(0.9, p1.z * 0.95);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = wp.isCyan
            ? `rgba(56, 189, 248, ${alpha})`
            : `rgba(241, 245, 249, ${alpha})`;
          ctx.lineWidth = Math.max(1.1, dpr * 1.0);
          ctx.stroke();

          // Arrow tip
          ctx.beginPath();
          ctx.arc(p2.x, p2.y, 1.5 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = wp.isCyan ? `rgba(103, 232, 249, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
          ctx.fill();
        }
      });

      // 7. Active Station Beacon on the Rotating Sphere
      const stPos = projectOrtho(station.lon, station.lat, rotLonRef.current, tiltLatRef.current, radius, cx, cy);
      if (stPos.z > 0.02) {
        const pulseR = (5 + Math.sin(timePhase * 2) * 2.2) * dpr;
        ctx.beginPath();
        ctx.arc(stPos.x, stPos.y, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
        ctx.lineWidth = 1.4 * dpr;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(stPos.x, stPos.y, 3 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = '#22d3ee';
        ctx.fill();
      }

      ctx.restore();

      // Atmosphere rim glow
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1.6 * dpr;
      ctx.stroke();

      // 8. Front half of tilted orbital ring + Animated Satellites
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(orbitTilt);
      ctx.beginPath();
      ctx.ellipse(0, 0, orbitRx, orbitRy, 0, 0, Math.PI);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = Math.max(1.2, dpr * 1.2);
      ctx.stroke();
      ctx.restore();

      const satellites = [
        { name: 'USGS Platform', angleOffset: 0.25, color: '#f59e0b' },
        { name: 'GOES-R (East)', angleOffset: 2.35, color: '#38bdf8' },
        { name: 'Meteosat (M11)', angleOffset: 4.45, color: '#22d3ee' },
      ];

      satellites.forEach((sat) => {
        const theta = timePhase * 0.48 + sat.angleOffset;
        const ox = orbitRx * Math.cos(theta);
        const oy = orbitRy * Math.sin(theta);
        // Apply rotation matrix for tilted orbit
        const sx = cx + (ox * Math.cos(orbitTilt) - oy * Math.sin(orbitTilt));
        const sy = cy + (ox * Math.sin(orbitTilt) + oy * Math.cos(orbitTilt));
        const isInFront = Math.sin(theta) >= 0;

        if (isInFront || Math.hypot(sx - cx, sy - cy) > radius) {
          ctx.beginPath();
          ctx.arc(sx, sy, 3.8 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = sat.color;
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1 * dpr;
          ctx.stroke();

          ctx.font = `600 ${Math.round(9.5 * dpr)}px monospace`;
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(sat.name, sx + 7 * dpr, sy + 3 * dpr);
        }
      });

      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(animId);
  }, [displayMode, station.lat, station.lon]);

  // Pointer drag-to-rotate handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    isDraggingRef.current = true;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    rotLonRef.current = (rotLonRef.current - dx * 0.45) % 360;
    tiltLatRef.current = Math.max(-55, Math.min(55, tiltLatRef.current + dy * 0.3));
  };

  const handlePointerUp = () => {
    isDraggingRef.current = false;
  };

  return (
    <div className="bg-[#050914] border border-cyan-500/35 rounded-2xl p-2.5 shadow-2xl overflow-hidden space-y-2.5">
      {/* Top Interactive Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] font-mono">
        <div className="flex items-center gap-1.5 text-cyan-300 font-bold uppercase tracking-wider">
          <Globe className="w-3.5 h-3.5 text-cyan-400" />
          <span>OMNI-TEMPEST 3D ORBITAL GLOBE</span>
        </div>

        <div className="flex items-center gap-1.5">
          {displayMode === 'globe' && (
            <>
              <button
                type="button"
                onClick={() => setIsRotating((r) => !r)}
                className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1 transition-colors"
                title={isRotating ? 'Pause Globe Rotation' : 'Resume Globe Rotation'}
              >
                {isRotating ? <Pause className="w-3 h-3 text-cyan-400" /> : <Play className="w-3 h-3 text-emerald-400" />}
                <span>{isRotating ? 'Rotating' : 'Paused'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
                className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 flex items-center gap-1 transition-colors tabular-nums"
                title="Toggle Orbital Rotation Speed"
              >
                <RotateCw className="w-3 h-3" />
                <span>{speedMultiplier}x</span>
              </button>
            </>
          )}

          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setDisplayMode('globe')}
              className={`px-2 py-0.5 rounded transition-colors ${
                displayMode === 'globe'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              3D Live
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('snapshot')}
              className={`px-2 py-0.5 rounded transition-colors ${
                displayMode === 'snapshot'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Orbital View
            </button>
          </div>
        </div>
      </div>

      {/* Main Viewport: Rotating 3D Globe Canvas OR Orbital Reference Image */}
      <div className="relative rounded-xl overflow-hidden border border-slate-800/90 bg-[#030712] h-[340px] sm:h-[380px]">
        {displayMode === 'globe' ? (
          <>
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-full h-full block cursor-grab active:cursor-grabbing"
              title="Drag to rotate Earth globe"
            />

            {/* Top-Left HUD Card: Orbital Satellite Trajectory */}
            <div className="absolute top-3 left-3 bg-[#080f20]/90 border border-slate-700/80 rounded-xl px-3 py-2 text-[10px] font-mono backdrop-blur pointer-events-none space-y-1">
              <div className="text-slate-200 font-bold flex items-center gap-1.5">
                <Satellite className="w-3 h-3 text-cyan-400" />
                <span>Orbital Satellite Trajectory</span>
              </div>
              <div className="text-cyan-300">• GOES-R (East) · IR / WV</div>
              <div className="text-sky-300">• Meteosat (M11) · Rapid Scan</div>
              <div className="text-amber-300">• USGS Hydro Telemetry</div>
            </div>

            {/* Bottom-Left HUD Card: 3D Isobar Pressure Contours */}
            <div className="absolute bottom-3 left-3 bg-[#080f20]/90 border border-slate-700/80 rounded-xl px-3 py-2 text-[10px] font-mono backdrop-blur pointer-events-none hidden sm:block">
              <div className="text-slate-300 font-semibold mb-1">3D Isobar Pressure Contours</div>
              <svg viewBox="0 0 110 32" className="w-24 h-7">
                <ellipse cx="55" cy="16" rx="46" ry="12" fill="none" stroke="#0284c7" strokeWidth="1" opacity="0.6" />
                <ellipse cx="55" cy="16" rx="30" ry="8" fill="none" stroke="#38bdf8" strokeWidth="1.2" opacity="0.85" />
                <ellipse cx="55" cy="16" rx="14" ry="4" fill="none" stroke="#22d3ee" strokeWidth="1.4" />
                <text x="48" y="18" fill="#bae6fd" fontSize="7">982</text>
              </svg>
            </div>

            {/* Bottom-Right HUD Card: Predictive AI Storm Cones */}
            <div className="absolute bottom-3 right-3 bg-[#080f20]/90 border border-slate-700/80 rounded-xl px-3 py-2 text-[10px] font-mono backdrop-blur pointer-events-none hidden sm:block">
              <div className="flex items-center justify-between gap-3 text-slate-300 font-semibold">
                <span className="flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-purple-400" />
                  Predictive AI Storm Cones
                </span>
                <span className="text-cyan-300 tabular-nums">{station.icao}</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-gradient-to-r from-cyan-400 via-purple-400 to-rose-400 opacity-85" />
            </div>
          </>
        ) : (
          <div className="relative w-full h-full overflow-hidden flex items-center justify-center bg-[#030712]">
            <img
              src="/assets/aistudio/weather_app_image__25dc9d7c.png"
              alt="OMNI-TEMPEST Global Orbital Weather Telemetry"
              className="w-full h-full object-cover"
            />
            {/* Animated Orbital Sweep Ring over the reference graphic */}
            <svg
              viewBox="0 0 200 200"
              className="w-56 h-56 pointer-events-none absolute animate-radar-sweep opacity-55"
            >
              <circle
                cx="100"
                cy="100"
                r="88"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.2"
                strokeDasharray="10 8"
              />
              <circle cx="100" cy="12" r="3.5" fill="#f59e0b" />
            </svg>
          </div>
        )}
      </div>

      {/* Footer Status & Launcher */}
      <div className="px-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
        <span>
          LIVE ORBITAL TELEMETRY · Drag globe to inspect · {station.city} ({station.icao})
        </span>
        <button
          type="button"
          onClick={onLaunchMeteo}
          className="text-cyan-400 hover:text-cyan-300 font-semibold inline-flex items-center gap-1"
        >
          <span>Launch Meteo Intelligence Cockpit →</span>
        </button>
      </div>
    </div>
  );
};
