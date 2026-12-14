import React, { useMemo, useRef, useEffect, useState, useCallback } from 'react';
import {
  Crosshair,
  Compass,
  Layers,
  Target,
  SlidersHorizontal,
  ArrowUpDown,
} from 'lucide-react';
import {
  RadarSweepFrame,
  StormCell,
  UnitSystem,
  CurrentObservation,
  WeatherStation,
} from '../types/weather';
import {
  RadarPaletteMode,
  RadarColorTableOptions,
  sampleContinuousProductColor,
  rgbaToCss,
  computeBeamAltitudeKm,
  computeBeamSpreadKm,
  computeElevationDegForRangeAlt,
  easeInOutCubic,
} from '../utils/radarColorTransition';

export type RhiProductType = 'dBZ' | 'Velocity' | 'SpectrumWidth';

interface RadarRhiInspectorProps {
  station: WeatherStation;
  observation: CurrentObservation;
  unit: UnitSystem;
  baseFrame: RadarSweepFrame;
  nextFrame: RadarSweepFrame;
  blendAlpha: number;
  elevationDeg: number;
  onSelectElevationDeg: (nextTiltDeg: number) => void;
  rhiAzimuthDeg: number;
  onChangeRhiAzimuthDeg: (azDeg: number) => void;
  showRhiRadialOnPpi: boolean;
  onToggleShowRhiRadialOnPpi: () => void;
  productType: RhiProductType;
  radarPalette: RadarPaletteMode;
  prevPalette: RadarPaletteMode;
  paletteMorphT: number;
  colorTableOptions: RadarColorTableOptions;
}

interface RadialRangeSample {
  rangeKm: number;
  baseDbz: number;
  baseVelMs: number;
  echoTopKm: number;
  isConvective: boolean;
  nearestCellId: string | null;
}

const VCP_REFERENCE_TILTS = [0.5, 1.5, 2.4, 3.5, 6.0, 12.0] as const;

export const RadarRhiInspector: React.FC<RadarRhiInspectorProps> = ({
  station,
  observation,
  unit,
  baseFrame,
  nextFrame,
  blendAlpha,
  elevationDeg,
  onSelectElevationDeg,
  rhiAzimuthDeg,
  onChangeRhiAzimuthDeg,
  showRhiRadialOnPpi,
  onToggleShowRhiRadialOnPpi,
  productType,
  radarPalette,
  prevPalette,
  paletteMorphT,
  colorTableOptions,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Adjustable RHI Geometry & Overlay State
  const [rhiMaxRangeKm, setRhiMaxRangeKm] = useState<100 | 150 | 200 | 250>(250);
  const [rhiMaxAltKm, setRhiMaxAltKm] = useState<12 | 18 | 24>(18);
  const [rhiBeamWidthDeg, setRhiBeamWidthDeg] = useState<0.5 | 0.95 | 1.5>(0.95);
  const [showVcpCuts, setShowVcpCuts] = useState<boolean>(true);
  const [showAtmosphericLevels, setShowAtmosphericLevels] = useState<boolean>(true);

  const [rhiProbe, setRhiProbe] = useState<{
    rangeKm: number;
    altKm: number;
    targetTiltDeg: number;
    sampledValue: number;
    valueLabel: string;
  } | null>(null);

  // Interpolated storm cells along with their polar azimuth & range for quick RHI targeting
  const activeCells = useMemo(() => {
    return baseFrame.stormCells.map((cell: StormCell) => {
      const target =
        blendAlpha > 0.02
          ? nextFrame.stormCells.find((c) => c.id === cell.id)
          : undefined;
      const xKm = target ? cell.xKm + (target.xKm - cell.xKm) * blendAlpha : cell.xKm;
      const yKm = target ? cell.yKm + (target.yKm - cell.yKm) * blendAlpha : cell.yKm;
      const maxDbz = target
        ? Math.round(cell.maxDbz + (target.maxDbz - cell.maxDbz) * blendAlpha)
        : cell.maxDbz;
      const topsKft = target
        ? Math.round(cell.topsKft + (target.topsKft - cell.topsKft) * blendAlpha)
        : cell.topsKft;

      let azDeg = Math.round((Math.atan2(xKm, -yKm) * 180) / Math.PI);
      if (azDeg < 0) azDeg += 360;
      const rangeKm = Math.round(Math.hypot(xKm, yKm) * 10) / 10;

      return {
        ...cell,
        xKm,
        yKm,
        maxDbz,
        topsKft,
        azDeg,
        rangeKm,
        echoTopKm: Number((topsKft * 0.3048).toFixed(1)),
      };
    });
  }, [baseFrame.stormCells, nextFrame.stormCells, blendAlpha]);

  // Estimate 0°C freezing/melting layer height (km AGL) from surface temp lapse
  const meltingLayerKm = useMemo(() => {
    const rawHeightKm = Math.max(2.1, Math.min(5.2, observation.temperatureC / 6.4));
    return Number(rawHeightKm.toFixed(1));
  }, [observation.temperatureC]);

  // Pre-sample 1D horizontal echo intensity profile along the chosen RHI radial azimuth
  const radialSamples = useMemo<RadialRangeSample[]>(() => {
    const azRad = ((rhiAzimuthDeg - 90) * Math.PI) / 180;
    const ux = Math.cos(azRad);
    const uy = Math.sin(azRad);
    const numBins = 125;
    const stepKm = rhiMaxRangeKm / numBins;
    const samples: RadialRangeSample[] = [];

    const allPoints = baseFrame.points.map((pt, idx) => {
      const nPt = blendAlpha > 0.02 ? nextFrame.points[idx] : undefined;
      const ptAz = pt.azimuthDeg;
      const ptR = nPt ? pt.rangeKm + (nPt.rangeKm - pt.rangeKm) * blendAlpha : pt.rangeKm;
      const ptDbz = nPt ? pt.dbz + (nPt.dbz - pt.dbz) * blendAlpha : pt.dbz;
      const ptVel = nPt ? pt.velocityMs + (nPt.velocityMs - pt.velocityMs) * blendAlpha : pt.velocityMs;
      const pRad = ((ptAz - 90) * Math.PI) / 180;
      return {
        x: Math.cos(pRad) * ptR,
        y: Math.sin(pRad) * ptR,
        dbz: ptDbz,
        vel: ptVel,
      };
    });

    for (let i = 0; i <= numBins; i++) {
      const rangeKm = i * stepKm;
      const rx = ux * rangeKm;
      const ry = uy * rangeKm;

      let weightedDbzSum = 0;
      let weightedVelSum = 0;
      let weightTotal = 0;
      let maxLocalDbz = 0;

      for (let p = 0; p < allPoints.length; p++) {
        const pt = allPoints[p];
        const dx = pt.x - rx;
        const dy = pt.y - ry;
        const distSq = dx * dx + dy * dy;
        if (distSq > 324) continue; // > 18 km off radial
        const w = Math.exp(-distSq / 128);
        weightedDbzSum += pt.dbz * w;
        weightedVelSum += pt.vel * w;
        weightTotal += w;
        if (pt.dbz * w > maxLocalDbz) {
          maxLocalDbz = pt.dbz * Math.min(1, w * 1.15);
        }
      }

      let baseDbz = weightTotal > 0.05 ? Math.max(weightedDbzSum / weightTotal, maxLocalDbz) : 0;
      let baseVelMs = weightTotal > 0.05 ? weightedVelSum / weightTotal : 0;
      let echoTopKm = baseDbz > 10 ? 5.2 + (baseDbz / 55) * 4.5 : 0;
      let isConvective = baseDbz >= 42;
      let nearestCellId: string | null = null;

      // Blend interpolated convective storm cell cores directly for crisp vertical wall geometry
      for (let c = 0; c < activeCells.length; c++) {
        const cell = activeCells[c];
        const dist = Math.hypot(cell.xKm - rx, cell.yKm - ry);
        if (dist <= 26) {
          const coreWeight = Math.exp(-(dist * dist) / (2 * 10.5 * 10.5));
          const cellDbzContribution = cell.maxDbz * coreWeight;
          if (cellDbzContribution > baseDbz) {
            baseDbz = cellDbzContribution;
          }
          if (coreWeight > 0.25) {
            echoTopKm = Math.max(echoTopKm, cell.echoTopKm * (0.76 + 0.28 * coreWeight));
            isConvective = isConvective || cell.maxDbz >= 44;
            nearestCellId = cell.id;
          }
        }
      }

      samples.push({
        rangeKm,
        baseDbz: Math.max(0, Math.min(75, baseDbz)),
        baseVelMs,
        echoTopKm: Math.min(22, echoTopKm),
        isConvective,
        nearestCellId,
      });
    }

    return samples;
  }, [baseFrame.points, nextFrame.points, blendAlpha, rhiAzimuthDeg, rhiMaxRangeKm, activeCells]);

  // Peak storm metrics along the current RHI azimuth
  const rhiRadialSummary = useMemo(() => {
    let peakDbz = 0;
    let peakRangeKm = 0;
    let maxEchoTopKm = 0;
    let beamAltAtPeakKm = 0;
    let coreId: string | null = null;

    radialSamples.forEach((s) => {
      if (s.baseDbz > peakDbz) {
        peakDbz = s.baseDbz;
        peakRangeKm = s.rangeKm;
        coreId = s.nearestCellId;
      }
      if (s.echoTopKm > maxEchoTopKm) {
        maxEchoTopKm = s.echoTopKm;
      }
    });

    beamAltAtPeakKm = computeBeamAltitudeKm(peakRangeKm, elevationDeg);
    return {
      peakDbz: Math.round(peakDbz),
      peakRangeKm: Math.round(peakRangeKm),
      maxEchoTopKm: Number(maxEchoTopKm.toFixed(1)),
      beamAltAtPeakKm: Number(beamAltAtPeakKm.toFixed(1)),
      coreId,
    };
  }, [radialSamples, elevationDeg]);

  // Evaluate 2D vertical cross-section field value at (rangeKm, altKm)
  const evaluateVerticalField = useCallback(
    (rangeKm: number, altKm: number): number => {
      if (radialSamples.length === 0) return 0;
      const frac = Math.max(0, Math.min(1, rangeKm / rhiMaxRangeKm));
      const floatIdx = frac * (radialSamples.length - 1);
      const i0 = Math.floor(floatIdx);
      const i1 = Math.min(radialSamples.length - 1, i0 + 1);
      const t = floatIdx - i0;

      // Downrange convective tilt (storms lean slightly outward/downshear with altitude)
      const tiltOffsetBins = Math.round(((altKm * 0.42) / rhiMaxRangeKm) * (radialSamples.length - 1));
      const sIdx0 = Math.max(0, i0 - tiltOffsetBins);
      const sIdx1 = Math.max(0, Math.min(radialSamples.length - 1, i1 - tiltOffsetBins));

      const s0 = radialSamples[sIdx0];
      const s1 = radialSamples[sIdx1];
      const baseDbz = s0.baseDbz + (s1.baseDbz - s0.baseDbz) * t;
      const baseVel = s0.baseVelMs + (s1.baseVelMs - s0.baseVelMs) * t;
      const echoTopKm = s0.echoTopKm + (s1.echoTopKm - s0.echoTopKm) * t;
      const isConv = s0.isConvective || s1.isConvective;

      if (echoTopKm < 0.8 || baseDbz < 3) return productType === 'Velocity' ? 0 : 0;

      // Vertical reflectivity envelope: hail vault overhang at mid-levels for convective cores, melting bright-band for stratiform
      let dbzAtAlt = baseDbz;
      if (altKm > echoTopKm) {
        const above = altKm - echoTopKm;
        // Thin anvil overhang around 9-12 km when convective core exists
        if (isConv && altKm >= 8.0 && altKm <= 12.2 && above < 2.2) {
          dbzAtAlt = Math.max(0, baseDbz * 0.34 - above * 11);
        } else {
          dbzAtAlt = Math.max(0, baseDbz - above * (isConv ? 19 : 14));
        }
      } else if (isConv) {
        // Elevated reflectivity core / hail vault enhancement between 3.8 km and 7.6 km
        const vaultPeak = Math.exp(-Math.pow((altKm - 5.6) / 2.2, 2)) * 4.5;
        const heightRatio = altKm / Math.max(1, echoTopKm);
        const topRollOff = heightRatio > 0.72 ? (heightRatio - 0.72) * 58 : 0;
        dbzAtAlt = Math.max(0, baseDbz + vaultPeak - topRollOff);
      } else {
        // Stratiform 0°C bright-band enhancement + steady upper lapse
        const brightBand = Math.exp(-Math.pow((altKm - meltingLayerKm) / 0.65, 2)) * 5.2;
        const heightRatio = altKm / Math.max(1, echoTopKm);
        dbzAtAlt = Math.max(0, baseDbz + brightBand - heightRatio * 24);
      }

      if (productType === 'dBZ') {
        return dbzAtAlt;
      }

      if (dbzAtAlt < 4) return 0;

      if (productType === 'Velocity') {
        // Boundary-layer inflow turning to upper-level storm-top divergence & ambient jet stream
        const altNorm = altKm / Math.max(1, echoTopKm);
        const shearProfile = (altNorm - 0.38) * 18.5;
        const inflowBias = altKm < 2.4 ? -5.2 : 0;
        return Math.max(-32, Math.min(32, baseVel * 0.85 + shearProfile + inflowBias));
      }

      // SpectrumWidth (turbulence peaks in convective updraft wall, melting band, and storm top shear)
      const wallTurbulence = isConv && altKm >= 2.0 && altKm <= echoTopKm * 0.85 ? 4.8 : 1.6;
      const brightBandShear = Math.exp(-Math.pow((altKm - meltingLayerKm) / 0.8, 2)) * 2.4;
      const rawSw = Math.abs(baseVel) * 0.32 + wallTurbulence + brightBandShear;
      return Math.min(12, rawSw);
    },
    [radialSamples, rhiMaxRangeKm, productType, meltingLayerKm]
  );

  // Render RHI Canvas (2D vertical cross-section + 4/3 Earth VCP rays + Atmospheric levels)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const padL = 44;
    const padR = 26;
    const padT = 14;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const rangeToX = (km: number) => padL + (km / rhiMaxRangeKm) * plotW;
    const altToY = (altKm: number) => padT + plotH - (altKm / rhiMaxAltKm) * plotH;

    // 1. Background
    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, w, h);

    // Subtle plot stage backdrop
    ctx.fillStyle = '#070d1a';
    ctx.fillRect(padL, padT, plotW, plotH);

    // 2. Render Vertical Cross-Section Reflectivity/Velocity Field inside plot clip
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    const cellW = 4;
    const cellH = 4;
    const easedPaletteT = easeInOutCubic(paletteMorphT);

    for (let px = 0; px < plotW; px += cellW) {
      const rangeKm = ((px + cellW * 0.5) / plotW) * rhiMaxRangeKm;
      for (let py = 0; py < plotH; py += cellH) {
        const altKm = (1 - (py + cellH * 0.5) / plotH) * rhiMaxAltKm;
        const val = evaluateVerticalField(rangeKm, altKm);
        if (productType === 'dBZ' && val + (colorTableOptions.dbzGainOffset ?? 0) < (colorTableOptions.minDbzCutoff ?? 0)) {
          continue;
        }
        if (productType !== 'dBZ' && Math.abs(val) < 0.4) {
          continue;
        }

        const rgb = sampleContinuousProductColor(
          val,
          productType,
          prevPalette,
          radarPalette,
          easedPaletteT,
          colorTableOptions
        );
        if (rgb.a <= 0.02) continue;

        ctx.fillStyle = rgbaToCss(rgb, 0.9);
        ctx.fillRect(padL + px, padT + py, cellW + 0.5, cellH + 0.5);
      }
    }

    // 3. Grid Lines (Range & Altitude)
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
    ctx.lineWidth = 1;
    const altStep = rhiMaxAltKm >= 24 ? 4 : 3;
    for (let a = altStep; a < rhiMaxAltKm; a += altStep) {
      const y = altToY(a);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
    }
    const rangeStep = rhiMaxRangeKm <= 100 ? 25 : 50;
    for (let r = rangeStep; r < rhiMaxRangeKm; r += rangeStep) {
      const x = rangeToX(r);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
    }

    // 4. Atmospheric Levels (0°C Melting Layer & Peak Storm Echo Top)
    if (showAtmosphericLevels) {
      if (meltingLayerKm <= rhiMaxAltKm) {
        const meltY = altToY(meltingLayerKm);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(padL, meltY);
        ctx.lineTo(padL + plotW, meltY);
        ctx.stroke();

        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillStyle = '#6ee7b7';
        ctx.fillText(`0°C MELT (${meltingLayerKm}km)`, padL + 6, Math.max(padT + 10, meltY - 4));
        ctx.restore();
      }

      if (rhiRadialSummary.maxEchoTopKm > 1 && rhiRadialSummary.maxEchoTopKm <= rhiMaxAltKm) {
        const topY = altToY(rhiRadialSummary.maxEchoTopKm);
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(padL, topY);
        ctx.lineTo(padL + plotW, topY);
        ctx.stroke();

        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillStyle = '#fcd34d';
        ctx.textAlign = 'right';
        ctx.fillText(`ECHO TOP ${rhiRadialSummary.maxEchoTopKm}km`, padL + plotW - 6, Math.max(padT + 10, topY - 4));
        ctx.restore();
      }
    }

    // 5. Reference VCP Elevation Tilt Cuts (4/3 Earth Curvature Rays)
    if (showVcpCuts) {
      VCP_REFERENCE_TILTS.forEach((tilt) => {
        if (Math.abs(tilt - elevationDeg) < 0.12) return;
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i <= 50; i++) {
          const rKm = (i / 50) * rhiMaxRangeKm;
          const aKm = computeBeamAltitudeKm(rKm, tilt);
          const x = rangeToX(rKm);
          const y = altToY(aKm);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.stroke();

        // Label near right or upper clip edge
        const endAlt = computeBeamAltitudeKm(rhiMaxRangeKm, tilt);
        if (endAlt <= rhiMaxAltKm - 0.6) {
          ctx.font = '9px "JetBrains Mono", monospace';
          ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
          ctx.textAlign = 'right';
          ctx.fillText(`${tilt.toFixed(1)}°`, padL + plotW - 4, altToY(endAlt) - 3);
        }
        ctx.restore();
      });
    }

    // 6. Active Beam Elevation Cone (-3 dB half-power spread) & Centerline Ray
    ctx.save();
    const halfBw = rhiBeamWidthDeg / 2;
    const upperPts: Array<{ x: number; y: number }> = [];
    const lowerPts: Array<{ x: number; y: number }> = [];
    const centerPts: Array<{ x: number; y: number }> = [];

    for (let i = 0; i <= 60; i++) {
      const rKm = (i / 60) * rhiMaxRangeKm;
      const x = rangeToX(rKm);
      const altC = computeBeamAltitudeKm(rKm, elevationDeg);
      const altU = computeBeamAltitudeKm(rKm, Math.min(22, elevationDeg + halfBw));
      const altL = computeBeamAltitudeKm(rKm, Math.max(0, elevationDeg - halfBw));
      centerPts.push({ x, y: altToY(altC) });
      upperPts.push({ x, y: altToY(altU) });
      lowerPts.unshift({ x, y: altToY(altL) });
    }

    ctx.beginPath();
    upperPts.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    lowerPts.forEach((pt) => ctx.lineTo(pt.x, pt.y));
    ctx.closePath();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.18)';
    ctx.fill();

    ctx.beginPath();
    centerPts.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Label active elevation angle cleanly along the ray
    const labelRange = Math.min(rhiMaxRangeKm * 0.65, 130);
    const labelAlt = computeBeamAltitudeKm(labelRange, elevationDeg);
    if (labelAlt <= rhiMaxAltKm - 1.2) {
      const lx = rangeToX(labelRange);
      const ly = altToY(labelAlt);
      ctx.fillStyle = 'rgba(6, 10, 20, 0.9)';
      ctx.fillRect(lx - 28, ly - 17, 68, 13);
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.fillStyle = '#67e8f9';
      ctx.textAlign = 'left';
      ctx.fillText(`BEAM ${elevationDeg.toFixed(1)}°`, lx - 24, ly - 7);
    }
    ctx.restore();

    // 7. Interactive Hover Crosshair inside plot
    if (rhiProbe && rhiProbe.rangeKm <= rhiMaxRangeKm && rhiProbe.altKm <= rhiMaxAltKm) {
      const cx = rangeToX(rhiProbe.rangeKm);
      const cy = altToY(rhiProbe.altKm);
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.moveTo(padL, cy);
      ctx.lineTo(padL + plotW, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // End plot clip

    // 8. Plot Border & Axis Ticks
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);

    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';

    // Y-axis Altitude labels
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let a = 0; a <= rhiMaxAltKm; a += altStep) {
      const y = altToY(a);
      const displayAlt = unit === 'metric' ? `${a}km` : `${Math.round(a * 3.28084)}k`;
      ctx.fillText(displayAlt, padL - 5, y);
    }

    // X-axis Range labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let r = 0; r <= rhiMaxRangeKm; r += rangeStep) {
      const x = rangeToX(r);
      ctx.fillText(`${r}km`, x, padT + plotH + 6);
    }
  }, [
    rhiMaxRangeKm,
    rhiMaxAltKm,
    rhiBeamWidthDeg,
    elevationDeg,
    showVcpCuts,
    showAtmosphericLevels,
    meltingLayerKm,
    rhiRadialSummary.maxEchoTopKm,
    evaluateVerticalField,
    productType,
    radarPalette,
    prevPalette,
    paletteMorphT,
    colorTableOptions,
    unit,
    rhiProbe,
  ]);

  // Handle hover/touch/click on RHI canvas
  const parseRhiPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) * canvas.width) / rect.width;
    const py = ((clientY - rect.top) * canvas.height) / rect.height;

    const padL = 44;
    const padR = 26;
    const padT = 14;
    const padB = 26;
    const plotW = canvas.width - padL - padR;
    const plotH = canvas.height - padT - padB;

    if (px < padL || px > padL + plotW || py < padT || py > padT + plotH) {
      return null;
    }

    const rangeKm = Math.max(1, Math.min(rhiMaxRangeKm, ((px - padL) / plotW) * rhiMaxRangeKm));
    const altKm = Math.max(0, Math.min(rhiMaxAltKm, (1 - (py - padT) / plotH) * rhiMaxAltKm));
    const targetTiltDeg = computeElevationDegForRangeAlt(rangeKm, altKm);
    const sampledValue = evaluateVerticalField(rangeKm, altKm);

    const valueLabel =
      productType === 'dBZ'
        ? `${Math.round(sampledValue)} dBZ`
        : productType === 'Velocity'
        ? `${sampledValue >= 0 ? '+' : ''}${sampledValue.toFixed(1)} m/s`
        : `${sampledValue.toFixed(1)} m/s SW`;

    return {
      rangeKm: Number(rangeKm.toFixed(1)),
      altKm: Number(altKm.toFixed(2)),
      targetTiltDeg,
      sampledValue,
      valueLabel,
    };
  };

  const handleRhiMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setRhiProbe(parseRhiPointer(e.clientX, e.clientY));
  };

  const handleRhiTouch = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches && e.touches[0]) {
      setRhiProbe(parseRhiPointer(e.touches[0].clientX, e.touches[0].clientY));
    }
  };

  const handleRhiClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = parseRhiPointer(e.clientX, e.clientY);
    if (hit) {
      onSelectElevationDeg(hit.targetTiltDeg);
    }
  };

  return (
    <div className="w-full bg-[#060a14] border border-slate-800 rounded-xl p-3 space-y-2.5 font-mono">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <ArrowUpDown className="w-4 h-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider truncate">
              Range-Height Indicator (RHI) Beam Cross-Section Inspector
            </h3>
            <p className="text-[10px] text-slate-400 tabular-nums truncate">
              {station.icao} · Azimuth {String(rhiAzimuthDeg).padStart(3, '0')}° · Domain 0–{rhiMaxRangeKm} km × 0–{rhiMaxAltKm} km ({rhiBeamWidthDeg}° 3dB Beam)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleShowRhiRadialOnPpi}
            aria-pressed={showRhiRadialOnPpi}
            className={`px-2 py-1 rounded border text-[10px] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              showRhiRadialOnPpi
                ? 'bg-cyan-950/75 border-cyan-500/60 text-cyan-200 font-semibold'
                : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
            title="Display the active RHI azimuth slice line on the PPI scope"
          >
            <Crosshair className="w-3 h-3" />
            <span>PPI Slice Line: {showRhiRadialOnPpi ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowVcpCuts((v) => !v)}
            aria-pressed={showVcpCuts}
            className={`px-2 py-1 rounded border text-[10px] transition-colors whitespace-nowrap shrink-0 ${
              showVcpCuts
                ? 'bg-slate-800 border-slate-600 text-slate-100 font-semibold'
                : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            VCP Cuts
          </button>

          <button
            type="button"
            onClick={() => setShowAtmosphericLevels((v) => !v)}
            aria-pressed={showAtmosphericLevels}
            className={`px-2 py-1 rounded border text-[10px] transition-colors whitespace-nowrap shrink-0 ${
              showAtmosphericLevels
                ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200 font-semibold'
                : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            0°C &amp; Tops
          </button>
        </div>
      </div>

      {/* Adjustable Azimuth + Quick Storm Core Snap + RHI Geometry Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center text-[10px]">
        {/* Azimuth Angle Scrubber */}
        <div className="lg:col-span-6 bg-[#0b1324] border border-slate-800/90 rounded-lg p-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400 uppercase flex items-center gap-1">
              <Compass className="w-3 h-3 text-cyan-400" />
              <span>RHI Radial Azimuth</span>
            </span>
            <div className="flex items-center gap-1 tabular-nums">
              <button
                type="button"
                onClick={() => onChangeRhiAzimuthDeg((rhiAzimuthDeg - 5 + 360) % 360)}
                className="px-1.5 py-0.5 rounded bg-[#060a14] border border-slate-800 text-slate-300 hover:text-white"
              >
                -5°
              </button>
              <span className="text-xs font-bold text-cyan-300 px-1.5">
                {String(rhiAzimuthDeg).padStart(3, '0')}°
              </span>
              <button
                type="button"
                onClick={() => onChangeRhiAzimuthDeg((rhiAzimuthDeg + 5) % 360)}
                className="px-1.5 py-0.5 rounded bg-[#060a14] border border-slate-800 text-slate-300 hover:text-white"
              >
                +5°
              </button>
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={359}
            step={1}
            value={rhiAzimuthDeg}
            onChange={(e) => onChangeRhiAzimuthDeg(Number(e.target.value))}
            aria-label="RHI Cross-Section Azimuth Angle"
            className="w-full accent-cyan-400 cursor-pointer"
          />

          {/* Quick Storm Cell Azimuth Targets */}
          {activeCells.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <span className="text-[9px] text-slate-400 uppercase mr-1 flex items-center gap-1">
                <Target className="w-2.5 h-2.5 text-amber-400" />
                <span>Cells:</span>
              </span>
              {activeCells.map((cell) => {
                const isTargeted = Math.abs(((rhiAzimuthDeg - cell.azDeg + 540) % 360) - 180) <= 4;
                return (
                  <button
                    key={cell.id}
                    type="button"
                    onClick={() => onChangeRhiAzimuthDeg(cell.azDeg)}
                    className={`px-1.5 py-0.5 rounded border text-[9px] tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                      isTargeted
                        ? 'bg-amber-950/75 border-amber-400 text-amber-200 font-bold'
                        : 'bg-[#060a14] border-slate-800 text-slate-300 hover:border-amber-500/50'
                    }`}
                    title={`Slice RHI beam through ${cell.id} (${cell.rangeKm} km @ ${cell.azDeg}°)`}
                  >
                    {cell.id} · {String(cell.azDeg).padStart(3, '0')}° ({cell.maxDbz} dBZ)
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Adjustable Range Span, Altitude Ceiling & Beamwidth */}
        <div className="lg:col-span-6 bg-[#0b1324] border border-slate-800/90 rounded-lg p-2 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-400 uppercase flex items-center gap-1">
              <SlidersHorizontal className="w-3 h-3 text-cyan-400" />
              <span>Range Span</span>
            </span>
            <div className="flex items-center bg-[#060a14] border border-slate-800 rounded p-0.5 tabular-nums">
              {([100, 150, 200, 250] as const).map((rng) => (
                <button
                  key={rng}
                  type="button"
                  onClick={() => setRhiMaxRangeKm(rng)}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    rhiMaxRangeKm === rng
                      ? 'bg-cyan-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {rng}km
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 uppercase flex items-center gap-1">
                <Layers className="w-3 h-3 text-amber-400" />
                <span>Ceiling</span>
              </span>
              <div className="flex items-center bg-[#060a14] border border-slate-800 rounded p-0.5 tabular-nums">
                {([12, 18, 24] as const).map((alt) => (
                  <button
                    key={alt}
                    type="button"
                    onClick={() => setRhiMaxAltKm(alt)}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      rhiMaxAltKm === alt
                        ? 'bg-slate-700 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {unit === 'metric' ? `${alt}km` : `${Math.round(alt * 3.28084)}kft`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 uppercase">3dB</span>
              <div className="flex items-center bg-[#060a14] border border-slate-800 rounded p-0.5 tabular-nums">
                {([0.5, 0.95, 1.5] as const).map((bw) => (
                  <button
                    key={bw}
                    type="button"
                    onClick={() => setRhiBeamWidthDeg(bw)}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      rhiBeamWidthDeg === bw
                        ? 'bg-slate-700 text-amber-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {bw}°
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Live Cross-Section Summary Strip + Cursor Probe */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0b1324]/70 border border-slate-800/80 rounded-lg px-2.5 py-1.5 text-[10px] tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-slate-300">
            Radial Peak:{' '}
            <strong className="text-amber-300">
              {rhiRadialSummary.peakDbz} dBZ
            </strong>{' '}
            @ {rhiRadialSummary.peakRangeKm} km
            {rhiRadialSummary.coreId ? ` (${rhiRadialSummary.coreId})` : ''}
          </span>
          <span className="text-slate-400">
            Echo Top:{' '}
            <strong className="text-cyan-300">
              {unit === 'metric'
                ? `${rhiRadialSummary.maxEchoTopKm} km`
                : `${Math.round(rhiRadialSummary.maxEchoTopKm * 3.28084)} kft`}
            </strong>
          </span>
          <span className="text-slate-400">
            Beam @ Core:{' '}
            <strong className="text-emerald-300">
              {rhiRadialSummary.beamAltAtPeakKm} km
            </strong>{' '}
            ({computeBeamSpreadKm(Math.max(10, rhiRadialSummary.peakRangeKm), rhiBeamWidthDeg).toFixed(2)} km width)
          </span>
        </div>

        {rhiProbe ? (
          <div className="text-cyan-200 font-semibold">
            Cursor: {rhiProbe.rangeKm} km ·{' '}
            {unit === 'metric'
              ? `${rhiProbe.altKm.toFixed(1)} km`
              : `${Math.round(rhiProbe.altKm * 3280.84 / 100) / 10} kft`}{' '}
            · {rhiProbe.valueLabel} ·{' '}
            <span className="text-amber-300">Click to set Tilt {rhiProbe.targetTiltDeg.toFixed(1)}°</span>
          </div>
        ) : (
          <div className="text-slate-400">
            Hover to probe altitude · Click plot to snap PPI beam tilt
          </div>
        )}
      </div>

      {/* RHI Cross-Section HTML5 Canvas */}
      <div className="w-full border border-slate-800/90 rounded-lg overflow-hidden bg-[#060a14]">
        <canvas
          ref={canvasRef}
          width={680}
          height={230}
          onMouseMove={handleRhiMove}
          onMouseLeave={() => setRhiProbe(null)}
          onTouchStart={handleRhiTouch}
          onTouchMove={handleRhiTouch}
          onTouchEnd={() => setRhiProbe(null)}
          onClick={handleRhiClick}
          className="w-full h-auto cursor-crosshair block touch-none select-none"
        />
      </div>
    </div>
  );
};
