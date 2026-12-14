import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Compass,
  Crosshair,
  Info,
  RotateCcw,
  ShieldAlert,
  Thermometer,
  Wind,
} from 'lucide-react';
import { SoundingLevel, UnitSystem, WeatherStation } from '../types/weather';
import { computeHodographAndAdvection, HodographVector } from '../utils/thermodynamics';

interface HodographViewerProps {
  levels: SoundingLevel[];
  station: WeatherStation;
  capeJkg: number;
  cape03KmJkg: number;
  cinJkg: number;
  lclM: number;
  dcapeJkg: number;
  unit: UnitSystem;
}

type StormMotionMode = 'RM' | 'LM' | 'CUSTOM';

function uvToDirSpd(uKt: number, vKt: number): { dirDeg: number; spdKt: number } {
  const spdKt = Math.round(Math.hypot(uKt, vKt));
  const deg = Math.round(((Math.atan2(-uKt, -vKt) * 180) / Math.PI + 360) % 360);
  return { dirDeg: deg, spdKt };
}

export const HodographViewer: React.FC<HodographViewerProps> = ({
  levels,
  station,
  capeJkg,
  cape03KmJkg,
  cinJkg,
  lclM,
  dcapeJkg,
  unit,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [stormMode, setStormMode] = useState<StormMotionMode>('RM');
  const [customStormUV, setCustomStormUV] = useState<{ uKt: number; vKt: number } | null>(null);
  const [isDraggingStorm, setIsDraggingStorm] = useState(false);
  const [hoveredVecIdx, setHoveredVecIdx] = useState<number | null>(null);
  const [showAdvectionVectors, setShowAdvectionVectors] = useState(true);
  const [showSrhSweep, setShowSrhSweep] = useState(true);

  const analysis = useMemo(
    () => computeHodographAndAdvection(levels, station.lat),
    [levels, station.lat]
  );

  // Determine dynamic SVG ring scale based on max wind speed in profile
  const maxProfileKt = useMemo(() => {
    const peak = Math.max(
      70,
      ...analysis.vectors.map((v) => Math.hypot(v.uKt, v.vKt)),
      Math.hypot(analysis.bunkersRight.uKt, analysis.bunkersRight.vKt) + 12
    );
    return Math.ceil(peak / 20) * 20;
  }, [analysis]);

  const SVG_SIZE = 440;
  const CENTER = SVG_SIZE / 2;
  const RADIUS = 186;

  const toSvgXY = (uKt: number, vKt: number) => ({
    x: CENTER + (uKt / maxProfileKt) * RADIUS,
    y: CENTER - (vKt / maxProfileKt) * RADIUS,
  });

  const fromSvgXY = (x: number, y: number) => ({
    uKt: Math.round((((x - CENTER) / RADIUS) * maxProfileKt) * 10) / 10,
    vKt: Math.round((((CENTER - y) / RADIUS) * maxProfileKt) * 10) / 10,
  });

  // Active storm motion vector (RM, LM, or user-dragged Custom)
  const activeStormMotion = useMemo(() => {
    if (stormMode === 'LM') {
      return { ...analysis.bunkersLeft, label: 'Bunkers Left-Mover (LM)' };
    }
    if (stormMode === 'CUSTOM' && customStormUV) {
      return {
        uKt: customStormUV.uKt,
        vKt: customStormUV.vKt,
        ...uvToDirSpd(customStormUV.uKt, customStormUV.vKt),
        label: 'Custom Storm Motion',
      };
    }
    return { ...analysis.bunkersRight, label: 'Bunkers Right-Mover (RM)' };
  }, [stormMode, customStormUV, analysis.bunkersRight, analysis.bunkersLeft]);

  // Compute dynamic SRH (0-1km, 0-3km), Critical Angle, SCP, and STP relative to activeStormMotion
  const rotationalKinematics = useMemo(() => {
    const vectors = analysis.vectors;
    const hemiSign = station.lat >= 0 ? 1 : -1;
    const ktToMs = 0.514444;
    const smU = activeStormMotion.uKt;
    const smV = activeStormMotion.vKt;

    const integrateSrh = (maxHeightM: number) => {
      let srh = 0;
      for (let i = 0; i < vectors.length - 1; i++) {
        const a = vectors[i];
        const b = vectors[i + 1];
        if (a.heightM > maxHeightM) break;
        const srUa = (a.uKt - smU) * ktToMs;
        const srVa = (a.vKt - smV) * ktToMs;
        const srUb = (b.uKt - smU) * ktToMs;
        const srVb = (b.vKt - smV) * ktToMs;
        srh += (srUb * srVa - srUa * srVb) * hemiSign;
      }
      return Math.round(srh);
    };

    const srh01 = integrateSrh(1300);
    const srh03 = integrateSrh(3400);

    // 0-500m shear vector & surface storm-relative inflow -> Critical Angle (degrees)
    const sfc = vectors[0];
    const lvlLow = vectors.find((v) => v.heightM >= 500) || vectors[1] || sfc;
    let criticalAngleDeg = 90;
    let srInflow0500Kt = 0;
    if (sfc && lvlLow) {
      const inflowU = sfc.uKt - smU;
      const inflowV = sfc.vKt - smV;
      srInflow0500Kt = Math.round(Math.hypot(inflowU, inflowV));
      const shearU = lvlLow.uKt - sfc.uKt;
      const shearV = lvlLow.vKt - sfc.vKt;
      const dot = inflowU * shearU + inflowV * shearV;
      const magProduct = Math.hypot(inflowU, inflowV) * Math.hypot(shearU, shearV);
      if (magProduct > 0.01) {
        const cosA = Math.max(-1, Math.min(1, dot / magProduct));
        criticalAngleDeg = Math.round((Math.acos(cosA) * 180) / Math.PI);
      }
    }

    // Supercell Composite Parameter (SCP) & Significant Tornado Parameter (STP)
    const absSrh03 = Math.abs(srh03);
    const absSrh01 = Math.abs(srh01);
    const effShearKt = analysis.bulkShear06Kt;
    const shearTerm = effShearKt < 20 ? 0 : Math.min(1.5, effShearKt / 40);
    const scp =
      Math.round((capeJkg / 1000) * (absSrh03 / 50) * shearTerm * 10) / 10;

    const lclTerm =
      lclM <= 1000 ? 1.0 : lclM >= 2000 ? 0.0 : (2000 - lclM) / 1000;
    const cinTerm = cinJkg <= 50 ? 1.0 : cinJkg >= 200 ? 0.0 : (200 - cinJkg) / 150;
    const stp =
      Math.round(
        (capeJkg / 1500) * lclTerm * (absSrh01 / 150) * Math.min(1.5, effShearKt / 38.8) * cinTerm * 10
      ) / 10;

    // Rotational Updraft Classification
    let stormType = 'Non-Rotating / Pulse Convection';
    let stormBadgeClass = 'text-emerald-300 bg-emerald-950/60 border-emerald-700/70';
    let updraftSummary = 'Low deep-layer shear and minimal storm-relative helicity favor disorganized single-cell pulse updrafts.';

    if (stp >= 1.5 || (scp >= 4.0 && absSrh01 >= 150)) {
      stormType = 'Tornadic Supercell Potential (High Helicity)';
      stormBadgeClass = 'text-rose-300 bg-rose-950/70 border-rose-500/80';
      updraftSummary =
        'Strong clockwise boundary-layer curvature produces intense streamwise vorticity ingestion. High potential for persistent mesocyclones and tornadic supercells.';
    } else if (scp >= 1.2 || (analysis.bulkShear06Kt >= 35 && absSrh03 >= 120)) {
      stormType = 'Organized Supercell & Severe Hail Regime';
      stormBadgeClass = 'text-amber-300 bg-amber-950/70 border-amber-500/80';
      updraftSummary =
        'Deep-layer shear ≥35 kt supports rotating supercell updrafts with large hail and damaging outflow.';
    } else if (analysis.bulkShear06Kt >= 22 || capeJkg >= 800) {
      stormType = 'Multicell Cluster / Linear Squall Mode';
      stormBadgeClass = 'text-cyan-300 bg-cyan-950/70 border-cyan-600/70';
      updraftSummary =
        'Moderate vertical shear supports multicell cluster propagation and bowing convective line segments.';
    }

    return {
      srh01,
      srh03,
      criticalAngleDeg,
      srInflow0500Kt,
      scp: Math.max(0, Math.min(25, scp)),
      stp: Math.max(0, Math.min(15, stp)),
      stormType,
      stormBadgeClass,
      updraftSummary,
    };
  }, [analysis, activeStormMotion, station.lat, capeJkg, cinJkg, lclM]);

  // Build 0-3 km SRH shaded polygon anchored at active storm motion point
  const srhPolygonPoints = useMemo(() => {
    const smPt = toSvgXY(activeStormMotion.uKt, activeStormMotion.vKt);
    const lowLevels = analysis.vectors.filter((v) => v.heightM <= 3400);
    if (lowLevels.length < 2) return '';
    const pts = [
      `${smPt.x.toFixed(1)},${smPt.y.toFixed(1)}`,
      ...lowLevels.map((v) => {
        const p = toSvgXY(v.uKt, v.vKt);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }),
    ];
    return pts.join(' ');
  }, [analysis.vectors, activeStormMotion, maxProfileKt]);

  // Color-coded altitude segments
  const coloredSegments = useMemo(() => {
    const segs: { x1: number; y1: number; x2: number; y2: number; color: string; label: string }[] = [];
    for (let i = 0; i < analysis.vectors.length - 1; i++) {
      const a = analysis.vectors[i];
      const b = analysis.vectors[i + 1];
      const p1 = toSvgXY(a.uKt, a.vKt);
      const p2 = toSvgXY(b.uKt, b.vKt);
      const midH = (a.heightM + b.heightM) / 2;
      const color =
        midH <= 1000
          ? '#f43f5e' // 0-1 km rose/magenta
          : midH <= 3000
          ? '#f59e0b' // 1-3 km amber
          : midH <= 6000
          ? '#10b981' // 3-6 km emerald
          : '#38bdf8'; // 6+ km sky blue
      segs.push({
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        color,
        label: `${a.pressureHpa}→${b.pressureHpa} hPa`,
      });
    }
    return segs;
  }, [analysis.vectors, maxProfileKt]);

  const handleSvgPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = SVG_SIZE / rect.width;
    const scaleY = SVG_SIZE / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;
    if (Math.hypot(x - CENTER, y - CENTER) > RADIUS + 12) return;
    const uv = fromSvgXY(x, y);
    setCustomStormUV(uv);
    setStormMode('CUSTOM');
  };

  const ringSteps = useMemo(() => {
    const rings: number[] = [];
    for (let kt = 20; kt <= maxProfileKt; kt += 20) {
      rings.push(kt);
    }
    return rings;
  }, [maxProfileKt]);

  const hoveredVec: (HodographVector & { srDir: number; srSpd: number }) | null = useMemo(() => {
    if (hoveredVecIdx === null) return null;
    const vec = analysis.vectors[hoveredVecIdx];
    if (!vec) return null;
    const srU = vec.uKt - activeStormMotion.uKt;
    const srV = vec.vKt - activeStormMotion.vKt;
    const sr = uvToDirSpd(srU, srV);
    return { ...vec, srDir: sr.dirDeg, srSpd: sr.spdKt };
  }, [hoveredVecIdx, analysis.vectors, activeStormMotion]);

  const formatSpeed = (kt: number) => {
    if (unit === 'metric') return `${Math.round(kt * 1.852)} km/h`;
    if (unit === 'imperial') return `${Math.round(kt * 1.15078)} mph`;
    return `${kt} kt`;
  };

  const sfcPt = analysis.vectors[0] ? toSvgXY(analysis.vectors[0].uKt, analysis.vectors[0].vKt) : null;
  const lvl1Pt = analysis.vectors.find((v) => v.heightM >= 1000) || analysis.vectors[0];
  const lvl3Pt = analysis.vectors.find((v) => v.heightM >= 3000) || analysis.vectors[0];
  const lvl6Pt =
    analysis.vectors.find((v) => v.heightM >= 5800) ||
    analysis.vectors[Math.floor(analysis.vectors.length / 2)] ||
    analysis.vectors[0];
  const rmPt = toSvgXY(analysis.bunkersRight.uKt, analysis.bunkersRight.vKt);
  const lmPt = toSvgXY(analysis.bunkersLeft.uKt, analysis.bunkersLeft.vKt);
  const activeSmPt = toSvgXY(activeStormMotion.uKt, activeStormMotion.vKt);

  return (
    <div className="bg-[#0b1324] border border-slate-800/90 rounded-xl p-4 sm:p-5 space-y-5">
      {/* ── HEADER & STORM MOTION MODE CONTROLS ── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-400" />
            <span>Interactive Wind Shear Hodograph &amp; Storm-Relative Helicity</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {station.icao} ({station.city}) · Click or drag anywhere on the polar hodograph to test custom storm motion vectors and real-time SRH ingestion.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <div className="flex bg-[#060a14] border border-slate-800 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setStormMode('RM')}
              className={`px-2.5 py-1 rounded transition-colors ${
                stormMode === 'RM'
                  ? 'bg-rose-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Snap storm vector to Bunkers Right-Mover (Supercell)"
            >
              Bunkers RM
            </button>
            <button
              type="button"
              onClick={() => setStormMode('LM')}
              className={`px-2.5 py-1 rounded transition-colors ${
                stormMode === 'LM'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Snap storm vector to Bunkers Left-Mover"
            >
              Bunkers LM
            </button>
            <button
              type="button"
              onClick={() => {
                if (!customStormUV) {
                  setCustomStormUV({
                    uKt: analysis.bunkersRight.uKt,
                    vKt: analysis.bunkersRight.vKt,
                  });
                }
                setStormMode('CUSTOM');
              }}
              className={`px-2.5 py-1 rounded transition-colors ${
                stormMode === 'CUSTOM'
                  ? 'bg-amber-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Click or drag storm vector directly on the hodograph"
            >
              Custom Vector
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSrhSweep((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border transition-colors ${
              showSrhSweep
                ? 'bg-rose-950/60 border-rose-500/60 text-rose-200'
                : 'bg-[#060a14] border-slate-800 text-slate-400'
            }`}
          >
            SRH Sweep
          </button>

          <button
            type="button"
            onClick={() => setShowAdvectionVectors((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border transition-colors ${
              showAdvectionVectors
                ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200'
                : 'bg-[#060a14] border-slate-800 text-slate-400'
            }`}
          >
            0–6km Shear
          </button>

          {stormMode === 'CUSTOM' && (
            <button
              type="button"
              onClick={() => {
                setStormMode('RM');
                setCustomStormUV(null);
              }}
              className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white flex items-center gap-1"
              title="Reset to Bunkers Right-Mover"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* ── ROTATIONAL UPDRAFT CLASSIFICATION BANNER ── */}
      <div className={`p-3 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-xs font-mono ${rotationalKinematics.stormBadgeClass}`}>
        <div className="flex items-start md:items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 md:mt-0" />
          <div>
            <div className="font-bold uppercase tracking-wider">
              {rotationalKinematics.stormType}
            </div>
            <p className="text-[11px] font-sans opacity-90 mt-0.5">
              {rotationalKinematics.updraftSummary}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0 tabular-nums text-[11px]">
          <span>
            Active Motion: <strong>{activeStormMotion.dirDeg}° / {formatSpeed(activeStormMotion.spdKt)}</strong>
          </span>
          <span className="text-slate-400">·</span>
          <span>
            Critical Angle: <strong>{rotationalKinematics.criticalAngleDeg}°</strong>
          </span>
        </div>
      </div>

      {/* ── MAIN GRID: POLAR HODOGRAPH SVG (6 cols) + KINEMATIC & ADVECTION DIAGNOSTICS (6 cols) ── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT: POLAR HODOGRAPH SVG */}
        <div className="xl:col-span-6 bg-[#060a14] border border-slate-800/90 rounded-xl p-3 sm:p-4 flex flex-col items-center space-y-3">
          <div className="w-full flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-1.5 text-cyan-300 font-semibold">
              <Crosshair className="w-3.5 h-3.5" />
              <span>{activeStormMotion.label}</span>
            </span>
            <span className="tabular-nums">Scale: 0–{maxProfileKt} kt · {station.lat >= 0 ? 'NH' : 'SH'}</span>
          </div>

          <div className="relative w-full max-w-[440px]">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
              className="w-full h-auto cursor-crosshair select-none touch-none"
              onPointerDown={(e) => {
                setIsDraggingStorm(true);
                handleSvgPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (isDraggingStorm) {
                  handleSvgPointer(e.clientX, e.clientY);
                }
              }}
              onPointerUp={() => setIsDraggingStorm(false)}
              onPointerLeave={() => {
                setIsDraggingStorm(false);
                setHoveredVecIdx(null);
              }}
            >
              {/* Subtle Radar Background Rings */}
              <circle cx={CENTER} cy={CENTER} r={RADIUS} fill="rgba(7, 11, 20, 0.9)" stroke="#1e293b" strokeWidth="1.5" />

              {ringSteps.map((kt) => {
                const r = (kt / maxProfileKt) * RADIUS;
                return (
                  <g key={`ring-${kt}`}>
                    <circle
                      cx={CENTER}
                      cy={CENTER}
                      r={r}
                      fill="none"
                      stroke="rgba(51, 65, 85, 0.55)"
                      strokeWidth="1"
                      strokeDasharray={kt % 40 === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={CENTER + 4}
                      y={CENTER - r + 11}
                      fill="#64748b"
                      fontSize="9"
                      fontFamily="JetBrains Mono"
                    >
                      {kt} kt
                    </text>
                  </g>
                );
              })}

              {/* Cardinal Axes */}
              <line x1={CENTER - RADIUS} y1={CENTER} x2={CENTER + RADIUS} y2={CENTER} stroke="rgba(71, 85, 105, 0.55)" strokeWidth="1" />
              <line x1={CENTER} y1={CENTER - RADIUS} x2={CENTER} y2={CENTER + RADIUS} stroke="rgba(71, 85, 105, 0.55)" strokeWidth="1" />
              <text x={CENTER - 4} y={CENTER - RADIUS - 7} fill="#94a3b8" fontSize="10" fontFamily="JetBrains Mono" fontWeight="700">N</text>
              <text x={CENTER - 4} y={CENTER + RADIUS + 15} fill="#94a3b8" fontSize="10" fontFamily="JetBrains Mono" fontWeight="700">S</text>
              <text x={CENTER + RADIUS + 6} y={CENTER + 4} fill="#94a3b8" fontSize="10" fontFamily="JetBrains Mono" fontWeight="700">E</text>
              <text x={CENTER - RADIUS - 14} y={CENTER + 4} fill="#94a3b8" fontSize="10" fontFamily="JetBrains Mono" fontWeight="700">W</text>

              {/* Shaded 0-3 km SRH Swept Area */}
              {showSrhSweep && srhPolygonPoints && (
                <polygon
                  points={srhPolygonPoints}
                  fill="rgba(244, 63, 94, 0.2)"
                  stroke="rgba(244, 63, 94, 0.45)"
                  strokeWidth="1"
                />
              )}

              {/* 0-6 km Deep-Layer Shear Vector */}
              {showAdvectionVectors && sfcPt && lvl6Pt && (
                <line
                  x1={sfcPt.x}
                  y1={sfcPt.y}
                  x2={toSvgXY(lvl6Pt.uKt, lvl6Pt.vKt).x}
                  y2={toSvgXY(lvl6Pt.uKt, lvl6Pt.vKt).y}
                  stroke="#94a3b8"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
              )}

              {/* Storm-Relative Inflow Rays from Active Storm Motion to Surface / 1km / 3km */}
              {sfcPt && (
                <line
                  x1={activeSmPt.x}
                  y1={activeSmPt.y}
                  x2={sfcPt.x}
                  y2={sfcPt.y}
                  stroke="#fb7185"
                  strokeWidth="1.4"
                  strokeDasharray="3 2"
                />
              )}
              {lvl1Pt && (
                <line
                  x1={activeSmPt.x}
                  y1={activeSmPt.y}
                  x2={toSvgXY(lvl1Pt.uKt, lvl1Pt.vKt).x}
                  y2={toSvgXY(lvl1Pt.uKt, lvl1Pt.vKt).y}
                  stroke="#fbbf24"
                  strokeWidth="1.2"
                  strokeDasharray="3 2"
                  opacity="0.7"
                />
              )}
              {lvl3Pt && (
                <line
                  x1={activeSmPt.x}
                  y1={activeSmPt.y}
                  x2={toSvgXY(lvl3Pt.uKt, lvl3Pt.vKt).x}
                  y2={toSvgXY(lvl3Pt.uKt, lvl3Pt.vKt).y}
                  stroke="#34d399"
                  strokeWidth="1.1"
                  strokeDasharray="3 2"
                  opacity="0.55"
                />
              )}

              {/* Color-Coded Hodograph Trace */}
              {coloredSegments.map((seg, i) => (
                <line
                  key={`seg-${i}`}
                  x1={seg.x1}
                  y1={seg.y1}
                  x2={seg.x2}
                  y2={seg.y2}
                  stroke={seg.color}
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              ))}

              {/* Bunkers RM & LM Reference Markers */}
              <g>
                <circle
                  cx={rmPt.x}
                  cy={rmPt.y}
                  r={stormMode === 'RM' ? 6.5 : 4.5}
                  fill={stormMode === 'RM' ? '#f43f5e' : 'rgba(244, 63, 94, 0.35)'}
                  stroke="#ffffff"
                  strokeWidth={stormMode === 'RM' ? 1.8 : 1}
                />
                <text x={rmPt.x + 8} y={rmPt.y + 3} fill="#fda4af" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700">
                  RM
                </text>
              </g>

              <g>
                <circle
                  cx={lmPt.x}
                  cy={lmPt.y}
                  r={stormMode === 'LM' ? 6.5 : 4.5}
                  fill={stormMode === 'LM' ? '#38bdf8' : 'rgba(56, 189, 248, 0.35)'}
                  stroke="#ffffff"
                  strokeWidth={stormMode === 'LM' ? 1.8 : 1}
                />
                <text x={lmPt.x + 8} y={lmPt.y + 3} fill="#7dd3fc" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700">
                  LM
                </text>
              </g>

              {/* Active Custom Storm Motion Target */}
              {stormMode === 'CUSTOM' && (
                <g>
                  <circle
                    cx={activeSmPt.x}
                    cy={activeSmPt.y}
                    r={7.5}
                    fill="#f59e0b"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <text x={activeSmPt.x + 10} y={activeSmPt.y + 3} fill="#fde68a" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700">
                    SM
                  </text>
                </g>
              )}

              {/* Interactive Altitude Nodes */}
              {analysis.vectors.map((vec, idx) => {
                const pt = toSvgXY(vec.uKt, vec.vKt);
                const isHovered = hoveredVecIdx === idx;
                const fill =
                  vec.heightM <= 1000
                    ? '#f43f5e'
                    : vec.heightM <= 3000
                    ? '#f59e0b'
                    : vec.heightM <= 6000
                    ? '#10b981'
                    : '#38bdf8';
                return (
                  <g
                    key={`vec-${vec.pressureHpa}`}
                    onPointerEnter={() => setHoveredVecIdx(idx)}
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 6 : 3.8}
                      fill={fill}
                      stroke="#060a14"
                      strokeWidth="1.2"
                    />
                    {(idx === 0 || idx % 2 === 1 || isHovered) && (
                      <text
                        x={pt.x + 6}
                        y={pt.y - 4}
                        fill={isHovered ? '#ffffff' : '#cbd5e1'}
                        fontSize="8.5"
                        fontFamily="JetBrains Mono"
                        fontWeight={isHovered ? '700' : '500'}
                      >
                        {vec.heightM < 1000 ? `${vec.heightM}m` : `${(vec.heightM / 1000).toFixed(1)}km`}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Legend & Hover Telemetry Strip */}
          <div className="w-full space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] font-mono text-slate-300">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> 0–1 km</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> 1–3 km</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> 3–6 km</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> 6+ km Jet</span>
            </div>

            {hoveredVec ? (
              <div className="bg-[#091022] border border-cyan-500/40 rounded-lg px-3 py-2 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <span className="text-cyan-300 font-bold">
                  {hoveredVec.pressureHpa} hPa · {hoveredVec.heightM.toLocaleString()} m
                </span>
                <span className="text-slate-200">
                  Wind: {hoveredVec.windDirectionDeg}° / {formatSpeed(hoveredVec.windSpeedKt)}
                </span>
                <span className="text-rose-300">
                  SR Inflow: {hoveredVec.srDir}° / {formatSpeed(hoveredVec.srSpd)}
                </span>
              </div>
            ) : (
              <div className="bg-[#091022] border border-slate-800 rounded-lg px-3 py-2 text-[11px] font-mono text-slate-400 flex items-center justify-between">
                <span>Hover any altitude node to inspect wind &amp; storm-relative inflow</span>
                <span className="text-slate-500">Click/Drag canvas for custom storm motion</span>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: ROTATIONAL UPDRAFT & THERMAL ADVECTION TELEMETRY (6 cols) */}
        <div className="xl:col-span-6 space-y-4 font-mono">
          {/* Primary Helicity & Composite Indices Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 tabular-nums">
            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 uppercase block">0–1 km SRH</span>
              <div className={`text-xl font-bold mt-1 ${Math.abs(rotationalKinematics.srh01) >= 150 ? 'text-rose-400' : 'text-cyan-300'}`}>
                {rotationalKinematics.srh01} <span className="text-[10px] text-slate-400 font-normal">m²/s²</span>
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {Math.abs(rotationalKinematics.srh01) >= 150 ? 'Tornado-Favorable' : 'Low-Level Helicity'}
              </span>
            </div>

            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 uppercase block">0–3 km SRH</span>
              <div className={`text-xl font-bold mt-1 ${Math.abs(rotationalKinematics.srh03) >= 250 ? 'text-rose-400' : 'text-fuchsia-300'}`}>
                {rotationalKinematics.srh03} <span className="text-[10px] text-slate-400 font-normal">m²/s²</span>
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {Math.abs(rotationalKinematics.srh03) >= 250 ? 'Supercell Mesocyclone' : 'Moderate Rotation'}
              </span>
            </div>

            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 uppercase block">Supercell Comp (SCP)</span>
              <div className={`text-xl font-bold mt-1 ${rotationalKinematics.scp >= 4 ? 'text-rose-400' : rotationalKinematics.scp >= 1 ? 'text-amber-300' : 'text-emerald-400'}`}>
                {rotationalKinematics.scp.toFixed(1)}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {rotationalKinematics.scp >= 4 ? 'Extreme Supercell' : rotationalKinematics.scp >= 1 ? 'Supercell Threshold' : 'Non-Supercell'}
              </span>
            </div>

            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 uppercase block">Sig Tornado (STP)</span>
              <div className={`text-xl font-bold mt-1 ${rotationalKinematics.stp >= 1.5 ? 'text-rose-400' : rotationalKinematics.stp >= 0.5 ? 'text-amber-300' : 'text-slate-300'}`}>
                {rotationalKinematics.stp.toFixed(1)}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {rotationalKinematics.stp >= 1.5 ? 'Sig Tornado Threat' : 'Marginal / Low'}
              </span>
            </div>

            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 uppercase block">0–6 km Deep Shear</span>
              <div className={`text-xl font-bold mt-1 ${analysis.bulkShear06Kt >= 40 ? 'text-amber-400' : 'text-emerald-300'}`}>
                {formatSpeed(analysis.bulkShear06Kt)}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                0–3km: {formatSpeed(analysis.bulkShear03Kt)} · 0–1km: {formatSpeed(analysis.bulkShear01Kt)}
              </span>
            </div>

            <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 uppercase block">Critical Angle</span>
              <div className={`text-xl font-bold mt-1 ${rotationalKinematics.criticalAngleDeg >= 70 && rotationalKinematics.criticalAngleDeg <= 110 ? 'text-rose-300' : 'text-cyan-300'}`}>
                {rotationalKinematics.criticalAngleDeg}°
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                Inflow: {formatSpeed(rotationalKinematics.srInflow0500Kt)} (90° ideal)
              </span>
            </div>
          </div>

          {/* Bunkers Split & Thermodynamic Coupling Card */}
          <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-200 font-bold uppercase tracking-wider flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-cyan-400" />
                <span>Bunkers Storm Motion &amp; Buoyancy Coupling</span>
              </span>
              <span className="text-[10px] text-slate-400">CAPE: {capeJkg} J/kg</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 tabular-nums">
              <div className="bg-[#091022] border border-slate-800/80 rounded-lg p-2.5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-rose-300 block uppercase">Right-Mover (RM)</span>
                  <strong className="text-white text-sm">
                    {analysis.bunkersRight.dirDeg}° / {formatSpeed(analysis.bunkersRight.spdKt)}
                  </strong>
                </div>
                <span className="text-[10px] text-slate-400">Cyclonic</span>
              </div>
              <div className="bg-[#091022] border border-slate-800/80 rounded-lg p-2.5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-sky-300 block uppercase">Left-Mover (LM)</span>
                  <strong className="text-white text-sm">
                    {analysis.bunkersLeft.dirDeg}° / {formatSpeed(analysis.bunkersLeft.spdKt)}
                  </strong>
                </div>
                <span className="text-[10px] text-slate-400">Anticyclonic</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-300 pt-1">
              <div className="bg-[#091022] border border-slate-800/60 rounded px-2.5 py-1.5">
                <span className="text-slate-500 block text-[9px]">0–3km CAPE</span>
                <strong className="text-amber-300">{cape03KmJkg} J/kg</strong>
              </div>
              <div className="bg-[#091022] border border-slate-800/60 rounded px-2.5 py-1.5">
                <span className="text-slate-500 block text-[9px]">DCAPE</span>
                <strong className="text-rose-300">{dcapeJkg} J/kg</strong>
              </div>
              <div className="bg-[#091022] border border-slate-800/60 rounded px-2.5 py-1.5">
                <span className="text-slate-500 block text-[9px]">LCL Height</span>
                <strong className="text-cyan-300">{lclM} m</strong>
              </div>
            </div>
          </div>

          {/* Geostrophic Thermal Advection Table */}
          <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <span className="text-slate-200 font-bold uppercase tracking-wider flex items-center gap-1.5">
                <Thermometer className="w-3.5 h-3.5 text-amber-400" />
                <span>Thermal Wind Advection Profile</span>
              </span>
              <span className="text-[10px] text-cyan-300 font-semibold">{analysis.dominantRegime}</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] tabular-nums border-collapse">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="py-1.5 pr-2">Layer</th>
                    <th className="py-1.5 px-2">Turn</th>
                    <th className="py-1.5 px-2">Rate</th>
                    <th className="py-1.5 px-2">Shear</th>
                    <th className="py-1.5 pl-2 text-right">Regime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {analysis.advectionLayers.map((lyr) => (
                    <tr key={lyr.layerId} className="hover:bg-slate-900/50">
                      <td className="py-1.5 pr-2 text-slate-200 font-semibold">{lyr.layerLabel}</td>
                      <td className={`py-1.5 px-2 ${lyr.veeringDeg >= 0 ? 'text-rose-300' : 'text-sky-300'}`}>
                        {lyr.veeringDeg >= 0 ? `+${lyr.veeringDeg}°` : `${lyr.veeringDeg}°`}
                      </td>
                      <td className={`py-1.5 px-2 font-semibold ${lyr.advectionRateCPerHr >= 0.14 ? 'text-rose-400' : lyr.advectionRateCPerHr <= -0.14 ? 'text-sky-400' : 'text-slate-400'}`}>
                        {lyr.advectionRateCPerHr >= 0 ? `+${lyr.advectionRateCPerHr}` : lyr.advectionRateCPerHr} °C/h
                      </td>
                      <td className="py-1.5 px-2 text-slate-300">{formatSpeed(lyr.layerShearKt)}</td>
                      <td className={`py-1.5 pl-2 text-right font-semibold ${lyr.regime === 'Warm Advection' ? 'text-rose-300' : lyr.regime === 'Cold Advection' ? 'text-sky-300' : 'text-slate-400'}`}>
                        {lyr.regime}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-start gap-2 text-[11px] font-sans text-slate-400 pt-1 border-t border-slate-800/80">
              <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
              <span>
                Net 850–500 hPa advection: <strong className="font-mono text-slate-200">{analysis.net850To500AdvectionCHr >= 0 ? `+${analysis.net850To500AdvectionCHr}` : analysis.net850To500AdvectionCHr} °C/hr</strong>. Clockwise veering with height in the Northern Hemisphere transports warm moist air beneath mid-level cooling, priming convective destabilization.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
