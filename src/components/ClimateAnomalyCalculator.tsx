import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Check, Copy, Download, RotateCcw } from 'lucide-react';
import { CurrentObservation, UnitSystem, WeatherStation } from '../types/weather';
import {
  BaselinePeriodId,
  DecadalClimateSummary,
  calculateClimateAnomalyTrend,
} from '../utils/climateAnalytics';
import { triggerTextDownload } from '../utils/spatialExport';
import { copyTextToClipboard } from '../utils/clipboard';

interface ClimateAnomalyCalculatorProps {
  station: WeatherStation;
  observation: CurrentObservation;
  decadalSummary: DecadalClimateSummary;
  unit: UnitSystem;
}

const BASELINE_OPTIONS: ReadonlyArray<{ id: BaselinePeriodId; label: string }> = [
  { id: '1991-2020', label: '1991–2020' },
  { id: '1981-2010', label: '1981–2010' },
  { id: '1961-1990', label: '1961–1990' },
];

const HORIZON_PRESETS = [2035, 2050, 2075, 2100] as const;

const MULTIPLIER_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.75, label: '0.75×' },
  { value: 1.0, label: '1.0× OLS' },
  { value: 1.35, label: '1.35×' },
  { value: 1.75, label: '1.75×' },
];

export const ClimateAnomalyCalculator: React.FC<ClimateAnomalyCalculatorProps> = ({
  station,
  observation,
  decadalSummary,
  unit,
}) => {
  const [baselinePeriod, setBaselinePeriod] = useState<BaselinePeriodId>('1991-2020');
  const [targetYear, setTargetYear] = useState<number>(2050);
  const [rateMultiplier, setRateMultiplier] = useState<number>(1.0);
  const [isManualOverride, setIsManualOverride] = useState<boolean>(false);

  // Overrides stored internally in canonical metric (°C, mm, hPa, %)
  const [tempOverrideC, setTempOverrideC] = useState<number>(observation.temperatureC);
  const [precipOverrideMm, setPrecipOverrideMm] = useState<number>(observation.precipAccum24hMm);
  const [pressureOverrideHpa, setPressureOverrideHpa] = useState<number>(observation.pressureHpa);
  const [humidityOverridePct, setHumidityOverridePct] = useState<number>(observation.relativeHumidity);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  // Sync overrides with live observation whenever station or live data updates (unless user locked manual override)
  useEffect(() => {
    if (!isManualOverride) {
      setTempOverrideC(observation.temperatureC);
      setPrecipOverrideMm(observation.precipAccum24hMm);
      setPressureOverrideHpa(observation.pressureHpa);
      setHumidityOverridePct(observation.relativeHumidity);
    }
  }, [
    station.id,
    observation.timestamp,
    observation.temperatureC,
    observation.precipAccum24hMm,
    observation.pressureHpa,
    observation.relativeHumidity,
    isManualOverride,
  ]);

  // Also reset manual override on station change so user immediately sees the newly selected station's live telemetry
  useEffect(() => {
    setIsManualOverride(false);
    setTempOverrideC(observation.temperatureC);
    setPrecipOverrideMm(observation.precipAccum24hMm);
    setPressureOverrideHpa(observation.pressureHpa);
    setHumidityOverridePct(observation.relativeHumidity);
  }, [station.id]);

  const handleSyncLive = () => {
    setIsManualOverride(false);
    setTempOverrideC(observation.temperatureC);
    setPrecipOverrideMm(observation.precipAccum24hMm);
    setPressureOverrideHpa(observation.pressureHpa);
    setHumidityOverridePct(observation.relativeHumidity);
  };

  const result = useMemo(
    () =>
      calculateClimateAnomalyTrend({
        station,
        liveObservation: observation,
        baselinePeriod,
        decadalSummary,
        unit,
        targetYear,
        rateMultiplier,
        observedTempCOverride: isManualOverride ? tempOverrideC : undefined,
        observedPrecip24hMmOverride: isManualOverride ? precipOverrideMm : undefined,
        observedPressureHpaOverride: isManualOverride ? pressureOverrideHpa : undefined,
        observedHumidityPctOverride: isManualOverride ? humidityOverridePct : undefined,
      }),
    [
      station,
      observation,
      baselinePeriod,
      decadalSummary,
      unit,
      targetYear,
      rateMultiplier,
      isManualOverride,
      tempOverrideC,
      precipOverrideMm,
      pressureOverrideHpa,
      humidityOverridePct,
    ]
  );

  const tempUnit = unit === 'imperial' ? '°F' : '°C';
  const precipUnit = unit === 'imperial' ? 'in' : 'mm';

  // Display conversions for editable inputs
  const displayTempInput =
    unit === 'imperial'
      ? Number(((tempOverrideC * 9) / 5 + 32).toFixed(1))
      : Number(tempOverrideC.toFixed(1));
  const displayPrecipInput =
    unit === 'imperial'
      ? Number((precipOverrideMm / 25.4).toFixed(2))
      : Number(precipOverrideMm.toFixed(1));
  const displayPressureInput = Number(pressureOverrideHpa.toFixed(1));
  const displayHumidityInput = Math.round(humidityOverridePct);

  const handleTempInputChange = (valStr: string) => {
    const num = Number.parseFloat(valStr);
    if (!Number.isFinite(num)) return;
    setIsManualOverride(true);
    setTempOverrideC(unit === 'imperial' ? ((num - 32) * 5) / 9 : num);
  };

  const handlePrecipInputChange = (valStr: string) => {
    const num = Number.parseFloat(valStr);
    if (!Number.isFinite(num)) return;
    setIsManualOverride(true);
    const clamped = Math.max(0, num);
    setPrecipOverrideMm(unit === 'imperial' ? clamped * 25.4 : clamped);
  };

  const handlePressureInputChange = (valStr: string) => {
    const num = Number.parseFloat(valStr);
    if (!Number.isFinite(num)) return;
    setIsManualOverride(true);
    setPressureOverrideHpa(Math.max(850, Math.min(1085, num)));
  };

  const handleHumidityInputChange = (valStr: string) => {
    const num = Number.parseFloat(valStr);
    if (!Number.isFinite(num)) return;
    setIsManualOverride(true);
    setHumidityOverridePct(Math.max(5, Math.min(100, num)));
  };

  const handleExportReport = () => {
    const header =
      'StationICAO,BaselinePeriod,TelemetryMode,Metric,Unit,BaselineNormal,ObservedValue,Departure,PercentDeparture,ZScore,Percentile,Classification\n';
    const modeTag = isManualOverride ? 'Manual_WhatIf' : 'Live_Telemetry';
    const rows = result.metrics
      .map(
        (m) =>
          `${station.icao},${baselinePeriod},${modeTag},"${m.label}",${m.unitLabel},${m.baselineValue},${m.observedValue},${m.deltaValue},${m.pctDeparture ?? ''},${m.zScore},${m.percentile},"${m.classification}"`
      )
      .join('\n');
    const projectionFooter = `\nProjectionHorizon_${targetYear},${baselinePeriod},${modeTag},"Projected Mean Temp",${tempUnit},${result.baselineTempDisplay},${result.projectedTempDisplay},${result.projectedDeltaVsBaselineDisplay},,${(result.projectedDeltaVsBaselineDisplay / Math.max(0.4, result.tempSigmaDisplay)).toFixed(2)},${(100 - result.projectedExceedancePct).toFixed(1)},"Slope ${result.effectiveSlopePerDecadeDisplay}${tempUnit}/dec (+2sigma prob ${result.projectedExceedancePct}%)"`;
    triggerTextDownload(
      `Climate_Anomaly_Calculator_${station.icao}_${baselinePeriod}.csv`,
      header + rows + projectionFooter,
      'text/csv'
    );
  };

  const handleCopySummary = async () => {
    const lines = [
      `Climate Anomaly Trend Analysis — ${station.icao} (${station.city})`,
      `Baseline: ${result.baseline.periodLabel} · Source: ${isManualOverride ? 'Manual Override' : `Live (${observation.timestamp})`}`,
      `Surface Temp: ${result.observedTempDisplay.toFixed(1)}${tempUnit} vs ${result.baselineTempDisplay.toFixed(1)}${tempUnit} normal (Δ ${result.tempAnomalyDisplay >= 0 ? '+' : ''}${result.tempAnomalyDisplay.toFixed(2)}${tempUnit}, Z=${result.tempZScore >= 0 ? '+' : ''}${result.tempZScore.toFixed(2)}, ~1-in-${result.returnPeriodYears} yr)`,
      `24h Precip: ${result.metrics[1].observedValue}${precipUnit} vs ${result.metrics[1].baselineValue}${precipUnit} normal (${result.precipPctOfNormal.toFixed(0)}% of normal)`,
      `${targetYear} Projection (${rateMultiplier.toFixed(2)}× slope @ ${result.effectiveSlopePerDecadeDisplay >= 0 ? '+' : ''}${result.effectiveSlopePerDecadeDisplay.toFixed(2)}${tempUnit}/dec): ${result.projectedTempDisplay.toFixed(1)}${tempUnit} (Δ ${result.projectedDeltaVsBaselineDisplay >= 0 ? '+' : ''}${result.projectedDeltaVsBaselineDisplay.toFixed(2)}${tempUnit}, +2σ exceedance ${result.projectedExceedancePct.toFixed(1)}%)`,
    ].join('\n');

    const ok = await copyTextToClipboard(lines);
    if (ok) {
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    }
  };

  // SVG Distribution Curve Geometry
  const svgW = 680;
  const svgH = 220;
  const padL = 42;
  const padR = 22;
  const padT = 26;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const curvePts = result.distributionCurve;
  const minX = curvePts[0]?.tempDisplay ?? result.baselineTempDisplay - 6;
  const maxX = curvePts[curvePts.length - 1]?.tempDisplay ?? result.baselineTempDisplay + 8;
  const spanX = Math.max(0.5, maxX - minX);

  const toX = (val: number) => padL + ((val - minX) / spanX) * plotW;
  const toY = (density: number) => padT + plotH * (1 - density * 0.92);

  const baselinePath = curvePts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.tempDisplay).toFixed(1)} ${toY(p.baselineDensity).toFixed(1)}`)
    .join(' ');
  const baselineAreaPath = `${baselinePath} L ${toX(maxX).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${toX(minX).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const projectedPath = curvePts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.tempDisplay).toFixed(1)} ${toY(p.projectedDensity).toFixed(1)}`)
    .join(' ');

  const sigmaMinus1X = toX(result.baselineTempDisplay - result.tempSigmaDisplay);
  const sigmaPlus1X = toX(result.baselineTempDisplay + result.tempSigmaDisplay);
  const baselineMeanX = toX(result.baselineTempDisplay);
  const observedX = Math.max(padL, Math.min(svgW - padR, toX(result.observedTempDisplay)));
  const projectedMeanX = Math.max(padL, Math.min(svgW - padR, toX(result.projectedTempDisplay)));

  const xTicks = [
    result.baselineTempDisplay - 2 * result.tempSigmaDisplay,
    result.baselineTempDisplay - result.tempSigmaDisplay,
    result.baselineTempDisplay,
    result.baselineTempDisplay + result.tempSigmaDisplay,
    result.baselineTempDisplay + 2 * result.tempSigmaDisplay,
    result.baselineTempDisplay + 3 * result.tempSigmaDisplay,
  ].filter((t) => t >= minX && t <= maxX);

  return (
    <section
      aria-label="Climate Anomaly Trend Calculator"
      className="bg-[#0b1324] border border-slate-800/80 p-5 rounded-xl space-y-5"
    >
      {/* ── HEADER BAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-800/80">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Calculator className="w-4 h-4 text-cyan-400 shrink-0" />
            <h3 className="text-sm font-bold text-white tracking-wide font-mono uppercase">
              30-Year Baseline vs Live Telemetry Anomaly Calculator
            </h3>
          </div>
          <p className="text-xs font-mono text-slate-400 mt-1 tabular-nums">
            {station.icao} ({station.city})
            <span aria-hidden="true" className="mx-1.5">·</span>
            Elev {station.elevationM.toLocaleString()} m
            <span aria-hidden="true" className="mx-1.5">·</span>
            {result.baseline.periodLabel}
            <span aria-hidden="true" className="mx-1.5">·</span>
            {isManualOverride ? 'What-If Calibration Mode' : `Live Telemetry (${observation.timestamp.slice(11, 16) || 'SYNC'} UTC)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
          {isManualOverride && (
            <button
              type="button"
              onClick={handleSyncLive}
              className="flex items-center gap-1.5 bg-[#060a14] hover:bg-slate-800 border border-cyan-500/50 text-cyan-300 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Sync Live Telemetry</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopySummary}
            className="flex items-center gap-1.5 bg-[#060a14] hover:bg-slate-800 border border-slate-700 text-slate-200 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copiedSummary ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
            <span>{copiedSummary ? 'Copied' : 'Copy Summary'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportReport}
            className="flex items-center gap-1.5 bg-[#060a14] hover:bg-slate-800 border border-slate-700 text-cyan-400 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* ── ASYMMETRIC SPLIT WORKSPACE: LEFT PARAMETERS (340px) + RIGHT ANALYSIS STAGE ── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        
        {/* LEFT COLUMN: BASELINE, TELEMETRY INPUTS & SCENARIO CONTROLS */}
        <div className="xl:col-span-4 bg-[#060a14] border border-slate-800/90 rounded-xl p-4 space-y-4 font-mono text-xs">
          {/* 1. 30-Year Baseline Reference Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="uppercase tracking-wider">30-Year Baseline Period</span>
              <span className="text-slate-300 tabular-nums">σ = ±{result.tempSigmaDisplay.toFixed(2)}{tempUnit}</span>
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#0b1324] border border-slate-800 rounded-lg">
              {BASELINE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBaselinePeriod(opt.id)}
                  className={`py-1.5 px-2 rounded text-[11px] transition-colors whitespace-nowrap ${
                    baselinePeriod === opt.id
                      ? 'bg-cyan-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Live / Custom Telemetry Inputs */}
          <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider">
                Observed Telemetry Inputs
              </span>
              <button
                type="button"
                onClick={() => (isManualOverride ? handleSyncLive() : setIsManualOverride(true))}
                className="text-[11px] text-cyan-400 hover:text-cyan-300 underline-offset-2 hover:underline"
              >
                {isManualOverride ? 'Reset to Live' : 'Edit What-If'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 tabular-nums">
              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block">Air Temp ({tempUnit})</span>
                <input
                  type="number"
                  step="0.1"
                  value={displayTempInput}
                  onChange={(e) => handleTempInputChange(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2.5 py-1.5 text-slate-100 outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block">24h Precip ({precipUnit})</span>
                <input
                  type="number"
                  min={0}
                  step={unit === 'imperial' ? '0.05' : '0.5'}
                  value={displayPrecipInput}
                  onChange={(e) => handlePrecipInputChange(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2.5 py-1.5 text-slate-100 outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block">Pressure (hPa)</span>
                <input
                  type="number"
                  min={850}
                  max={1085}
                  step="0.5"
                  value={displayPressureInput}
                  onChange={(e) => handlePressureInputChange(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2.5 py-1.5 text-slate-100 outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block">Rel. Humidity (%)</span>
                <input
                  type="number"
                  min={5}
                  max={100}
                  step="1"
                  value={displayHumidityInput}
                  onChange={(e) => handleHumidityInputChange(e.target.value)}
                  className="w-full bg-[#0b1324] border border-slate-700 focus:border-cyan-500 rounded px-2.5 py-1.5 text-slate-100 outline-none"
                />
              </label>
            </div>
          </div>

          {/* 3. Trend Horizon Projection Controls */}
          <div className="space-y-3 pt-3 border-t border-slate-800/80">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 uppercase tracking-wider">Projection Horizon</span>
                <span className="text-amber-300 font-bold tabular-nums">
                  {targetYear} (+{result.yearsAhead} yrs)
                </span>
              </div>
              <input
                type="range"
                min={2027}
                max={2100}
                step={1}
                value={targetYear}
                onChange={(e) => setTargetYear(Number(e.target.value))}
                aria-label="Projection Target Year"
                className="w-full accent-amber-400 cursor-pointer"
              />
              <div className="grid grid-cols-4 gap-1">
                {HORIZON_PRESETS.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setTargetYear(yr)}
                    className={`py-1 rounded text-[10px] border transition-colors tabular-nums ${
                      targetYear === yr
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 font-semibold'
                        : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {yr}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 uppercase tracking-wider">Warming Rate Factor</span>
                <span className="text-rose-300 font-bold tabular-nums">
                  {rateMultiplier.toFixed(2)}× ({result.effectiveSlopePerDecadeDisplay >= 0 ? '+' : ''}
                  {result.effectiveSlopePerDecadeDisplay.toFixed(2)}{tempUnit}/dec)
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.05}
                value={rateMultiplier}
                onChange={(e) => setRateMultiplier(Number(e.target.value))}
                aria-label="Warming Rate Multiplier"
                className="w-full accent-rose-400 cursor-pointer"
              />
              <div className="grid grid-cols-4 gap-1">
                {MULTIPLIER_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setRateMultiplier(preset.value)}
                    className={`py-1 rounded text-[10px] border transition-colors tabular-nums whitespace-nowrap ${
                      Math.abs(rateMultiplier - preset.value) < 0.01
                        ? 'bg-rose-500/20 border-rose-500/60 text-rose-200 font-semibold'
                        : 'bg-[#0b1324] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: KPI STRIP, GAUSSIAN DISTRIBUTION SHIFT & COMPARISON TABLE */}
        <div className="xl:col-span-8 space-y-4">
          {/* 4-Column Calculated Telemetry Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                Thermal Departure (ΔT)
              </span>
              <div
                className={`text-2xl font-bold mt-1 ${
                  result.tempAnomalyDisplay >= 0 ? 'text-rose-400' : 'text-sky-400'
                }`}
              >
                {result.tempAnomalyDisplay >= 0 ? '+' : ''}
                {result.tempAnomalyDisplay.toFixed(2)}
                <span className="text-xs font-normal text-slate-400 ml-1">{tempUnit}</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Z {result.tempZScore >= 0 ? '+' : ''}
                {result.tempZScore.toFixed(2)}σ · ~1-in-{result.returnPeriodYears} yr
              </div>
            </div>

            <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                24h Precip vs Normal
              </span>
              <div
                className={`text-2xl font-bold mt-1 ${
                  result.precipPctOfNormal >= 120
                    ? 'text-cyan-400'
                    : result.precipPctOfNormal <= 60
                    ? 'text-amber-400'
                    : 'text-slate-100'
                }`}
              >
                {result.precipPctOfNormal.toFixed(0)}
                <span className="text-xs font-normal text-slate-400 ml-1">% norm</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {result.metrics[1].observedValue.toFixed(unit === 'imperial' ? 2 : 1)} vs{' '}
                {result.metrics[1].baselineValue.toFixed(unit === 'imperial' ? 2 : 1)} {precipUnit}/day
              </div>
            </div>

            <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                Barometric Anomaly (Δp)
              </span>
              <div
                className={`text-2xl font-bold mt-1 ${
                  result.metrics[2].deltaValue <= -4
                    ? 'text-amber-400'
                    : result.metrics[2].deltaValue >= 4
                    ? 'text-cyan-300'
                    : 'text-emerald-400'
                }`}
              >
                {result.metrics[2].deltaValue >= 0 ? '+' : ''}
                {result.metrics[2].deltaValue.toFixed(1)}
                <span className="text-xs font-normal text-slate-400 ml-1">hPa</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1 truncate">
                {result.metrics[2].classification}
              </div>
            </div>

            <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                {targetYear} Projected Mean
              </span>
              <div className="text-2xl font-bold text-amber-300 mt-1">
                {result.projectedTempDisplay.toFixed(1)}
                <span className="text-xs font-normal text-slate-400 ml-1">{tempUnit}</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {result.projectedDeltaVsBaselineDisplay >= 0 ? '+' : ''}
                {result.projectedDeltaVsBaselineDisplay.toFixed(2)}{tempUnit} · +2σ {result.projectedExceedancePct.toFixed(1)}%
              </div>
            </div>
          </div>

          {/* 30-Year Baseline vs Shifted Climate Distribution Curve */}
          <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <div>
                <span className="text-slate-200 font-semibold">
                  Climatological Thermal Distribution Shift
                </span>
                <span className="text-slate-400 ml-2">
                  {baselinePeriod} Normal vs Live &amp; {targetYear} Regime
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0 border-t-2 border-cyan-400 inline-block" />
                  <span>{baselinePeriod} Normal ({result.baselineTempDisplay.toFixed(1)}{tempUnit})</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0 border-t-2 border-dashed border-amber-400 inline-block" />
                  <span>{targetYear} Trend ({result.projectedTempDisplay.toFixed(1)}{tempUnit})</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                  <span>Observed ({result.observedTempDisplay.toFixed(1)}{tempUnit})</span>
                </span>
              </div>
            </div>

            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-auto max-h-[220px] font-mono select-none"
                role="img"
                aria-label="30-Year Climatological Distribution Curve comparing baseline normal against live observation and projected mean"
              >
                {/* ±1 sigma shaded zone */}
                <rect
                  x={Math.max(padL, sigmaMinus1X)}
                  y={padT}
                  width={Math.max(0, Math.min(svgW - padR, sigmaPlus1X) - Math.max(padL, sigmaMinus1X))}
                  height={plotH}
                  fill="rgba(6, 182, 212, 0.08)"
                />

                {/* Grid baselines */}
                <line
                  x1={padL}
                  y1={padT + plotH}
                  x2={svgW - padR}
                  y2={padT + plotH}
                  stroke="#334155"
                  strokeWidth="1"
                />
                {[0.25, 0.5, 0.75].map((r) => {
                  const y = padT + plotH * r;
                  return (
                    <line
                      key={r}
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke="#1e293b"
                      strokeDasharray="3,3"
                      strokeWidth="0.9"
                    />
                  );
                })}

                {/* Baseline Area & Curve */}
                <path d={baselineAreaPath} fill="rgba(6, 182, 212, 0.14)" />
                <path d={baselinePath} fill="none" stroke="#22d3ee" strokeWidth="2" />

                {/* Projected Horizon Shifted Curve */}
                <path
                  d={projectedPath}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="2"
                  strokeDasharray="5,4"
                />

                {/* 30-Yr Baseline Mean Line */}
                <line
                  x1={baselineMeanX}
                  y1={padT}
                  x2={baselineMeanX}
                  y2={padT + plotH}
                  stroke="#22d3ee"
                  strokeWidth="1.2"
                  strokeDasharray="2,3"
                />
                <text
                  x={baselineMeanX}
                  y={padT - 8}
                  textAnchor="middle"
                  fill="#67e8f9"
                  fontSize="10"
                >
                  μ {result.baselineTempDisplay.toFixed(1)}{tempUnit}
                </text>

                {/* Projected Target Year Mean Line */}
                <line
                  x1={projectedMeanX}
                  y1={padT + 8}
                  x2={projectedMeanX}
                  y2={padT + plotH}
                  stroke="#fbbf24"
                  strokeWidth="1.2"
                  strokeDasharray="3,3"
                />
                <text
                  x={projectedMeanX}
                  y={padT + 4}
                  textAnchor="middle"
                  fill="#fcd34d"
                  fontSize="10"
                >
                  {targetYear} ({result.projectedTempDisplay.toFixed(1)}{tempUnit})
                </text>

                {/* Live / Observed Telemetry Pin */}
                <line
                  x1={observedX}
                  y1={padT + 14}
                  x2={observedX}
                  y2={padT + plotH}
                  stroke="#fb7185"
                  strokeWidth="2"
                />
                <circle
                  cx={observedX}
                  cy={padT + 18}
                  r="4.5"
                  fill="#f43f5e"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
                <text
                  x={Math.min(svgW - padR - 36, Math.max(padL + 36, observedX))}
                  y={padT + plotH - 8}
                  textAnchor="middle"
                  fill="#fda4af"
                  fontSize="10"
                  fontWeight="700"
                >
                  OBS {result.observedTempDisplay.toFixed(1)}{tempUnit}
                </text>

                {/* X-Axis Tick Marks */}
                {xTicks.map((tickVal, idx) => {
                  const tx = toX(tickVal);
                  return (
                    <g key={idx}>
                      <line x1={tx} y1={padT + plotH} x2={tx} y2={padT + plotH + 4} stroke="#475569" />
                      <text
                        x={tx}
                        y={svgH - 12}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="10"
                      >
                        {tickVal.toFixed(1)}{tempUnit}
                      </text>
                    </g>
                  );
                })}

                <text x={padL - 8} y={padT + 10} textAnchor="end" fill="#64748b" fontSize="9">
                  PDF
                </text>
              </svg>
            </div>
          </div>

          {/* Parameter Comparison Matrix Table */}
          <div className="bg-[#060a14] border border-slate-800/90 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 text-[11px]">
                    <th className="py-2.5 px-3">PARAMETER</th>
                    <th className="py-2.5 px-3">{baselinePeriod} NORMAL</th>
                    <th className="py-2.5 px-3">{isManualOverride ? 'OVERRIDE VALUE' : 'LIVE TELEMETRY'}</th>
                    <th className="py-2.5 px-3">DEPARTURE (Δ)</th>
                    <th className="py-2.5 px-3">Z-SCORE</th>
                    <th className="py-2.5 px-3">PERCENTILE</th>
                    <th className="py-2.5 px-3">REGIME</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {result.metrics.map((m) => {
                    const decimals = m.id === 'precipitation' && unit === 'imperial' ? 2 : 1;
                    const deltaColor =
                      m.severity === 'extreme'
                        ? 'text-rose-400'
                        : m.severity === 'elevated'
                        ? 'text-amber-300'
                        : m.severity === 'cool'
                        ? 'text-sky-400'
                        : 'text-emerald-400';

                    return (
                      <tr key={m.id} className="hover:bg-slate-900/50 transition-colors">
                        <td className="py-2.5 px-3 font-semibold text-slate-100">{m.label}</td>
                        <td className="py-2.5 px-3 text-slate-400">
                          {m.baselineValue.toFixed(decimals)} {m.unitLabel}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-white">
                          {m.observedValue.toFixed(decimals)} {m.unitLabel}
                        </td>
                        <td className={`py-2.5 px-3 font-semibold ${deltaColor}`}>
                          {m.deltaValue >= 0 ? '+' : ''}
                          {m.deltaValue.toFixed(decimals)} {m.unitLabel}
                          {m.pctDeparture !== null && (
                            <span className="text-slate-400 font-normal ml-1">
                              ({m.pctDeparture >= 0 ? '+' : ''}
                              {m.pctDeparture.toFixed(0)}%)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-200">
                          {m.zScore >= 0 ? '+' : ''}
                          {m.zScore.toFixed(2)}σ
                        </td>
                        <td className="py-2.5 px-3 text-cyan-300">{m.percentile.toFixed(1)}th</td>
                        <td className={`py-2.5 px-3 font-medium ${deltaColor}`}>{m.classification}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
