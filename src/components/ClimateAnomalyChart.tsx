import React, { useMemo, useState } from 'react';
import { AreaChart, BarChart2, Calendar, Database, Download, FileText, Globe, Maximize2, Search, Thermometer, TrendingUp, X } from 'lucide-react';
import { ClimateTrendRecord, UnitSystem, WeatherStation } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { formatTemp } from '../utils/metCalculations';
import { triggerTextDownload } from '../utils/spatialExport';

interface ClimateAnomalyChartProps {
  station: WeatherStation;
  unit: UnitSystem;
  variant?: 'compact' | 'expanded';
  onExpand?: () => void;
  onClose?: () => void;
}

export const ClimateAnomalyChart: React.FC<ClimateAnomalyChartProps> = ({
  station,
  unit,
  variant = 'expanded',
  onExpand,
  onClose,
}) => {
  const trends = MeteorologicalApiService.getClimateTrends();
  const [metricMode, setMetricMode] = useState<'temperature' | 'spi' | 'precipitation'>('temperature');

  const { minVal, maxVal, span } = useMemo(() => {
    if (metricMode === 'temperature') {
      const vals = trends.map((t) => t.tempAnomalyC);
      const min = Math.min(...vals, -1.2);
      const max = Math.max(...vals, 2.5);
      return { minVal: min, maxVal: max, span: Math.max(0.1, max - min) };
    } else if (metricMode === 'spi') {
      const vals = trends.map((t) => t.spi);
      const min = Math.min(...vals, -2.5);
      const max = Math.max(...vals, 2.5);
      return { minVal: min, maxVal: max, span: Math.max(0.1, max - min) };
    } else {
      const vals = trends.map((t) => t.precipAnomalyMm);
      const min = Math.min(...vals, -50);
      const max = Math.max(...vals, 60);
      return { minVal: min, maxVal: max, span: Math.max(1, max - min) };
    }
  }, [trends, metricMode]);

  const isCompact = variant === 'compact';
  const svgW = isCompact ? 280 : 420;
  const svgH = isCompact ? 160 : 210;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const zeroY = padT + plotH * (1 - (0 - minVal) / span);

  const points = trends.map((t, idx) => {
    const val = metricMode === 'temperature' ? t.tempAnomalyC : metricMode === 'spi' ? t.spi : t.precipAnomalyMm;
    const x = padL + (idx / Math.max(1, trends.length - 1)) * plotW;
    const y = padT + plotH * (1 - (val - minVal) / span);
    return { x, y, val, record: t };
  });

  const polylineStr = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const handleDownloadCsv = () => {
    const headers = ['year', 'month', 'mean_temp_c', 'baseline_temp_c', 'temp_anomaly_c', 'precip_mm', 'spi', 'drought_category'];
    const rows = trends.map((t) =>
      [t.year, t.month, t.meanTempC, t.baselineTempC, t.tempAnomalyC, t.precipMm, t.spi, `"${t.droughtCategory}"`].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    triggerTextDownload(`climate-anomalies-${station.icao.toLowerCase()}.csv`, csv, 'text/csv');
  };

  return (
    <div
      className={
        isCompact
          ? 'bg-[#0b1428] border border-slate-800/90 rounded-xl p-3 space-y-2.5 text-slate-200'
          : 'bg-[#080f20]/95 border border-cyan-500/45 rounded-2xl p-4 shadow-2xl backdrop-blur-xl text-slate-100 space-y-3 w-full'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-cyan-400 font-bold">
            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Climate Anomalies &amp; ERA5 Trends</span>
          </div>
          {!isCompact && (
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate tabular-nums">
              {station.city} ({station.icao}) · Multi-decade thermal &amp; precipitation departure
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-[#050914] border border-slate-800 rounded-lg p-0.5 text-[9px] font-mono">
            {(['temperature', 'spi', 'precipitation'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMetricMode(m)}
                className={`px-2 py-0.5 rounded capitalize transition-colors ${
                  metricMode === m
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m === 'temperature' ? 'Temp Anomaly' : m === 'spi' ? 'Drought SPI' : 'Precip Departure'}
              </button>
            ))}
          </div>

          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="p-1 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/60 text-cyan-300 transition-colors"
              title="Open Expanded Climate Anomaly Console"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}

          {!isCompact && (
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="p-1.5 rounded-lg bg-[#050914] hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/60 text-slate-300 hover:text-cyan-300 transition-colors"
              title="Download Climate Records (CSV)"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title="Close Climate Chart"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* SVG Anomaly Chart */}
      <div className="flex flex-col items-center">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto select-none font-mono">
          {/* Grid lines */}
          {[0.25, 0.5, 0.75].map((ratio, idx) => {
            const y = padT + plotH * ratio;
            const valLabel = (maxVal - ratio * span).toFixed(1);
            return (
              <g key={idx}>
                <line x1={padL} y1={y} x2={svgW - padR} y2={y} stroke="#1e293b" strokeDasharray="3,3" strokeWidth="0.8" />
                <text x={padL - 4} y={y + 3} textAnchor="end" fill="#64748b" fontSize="7">
                  {valLabel}
                </text>
              </g>
            );
          })}

          {/* Zero baseline */}
          {zeroY >= padT && zeroY <= padT + plotH && (
            <line x1={padL} y1={zeroY} x2={svgW - padR} y2={zeroY} stroke="#38bdf8" strokeWidth="1.2" opacity="0.65" />
          )}

          {/* Trend Polyline */}
          <polyline
            fill="none"
            stroke={metricMode === 'temperature' ? '#f59e0b' : metricMode === 'spi' ? '#10b981' : '#38bdf8'}
            strokeWidth="2"
            points={polylineStr}
          />

          {/* Data Points */}
          {points.map((p, idx) => {
            const isPos = p.val >= 0;
            const ptColor = metricMode === 'temperature' ? (isPos ? '#f59e0b' : '#38bdf8') : metricMode === 'spi' ? (isPos ? '#10b981' : '#ef4444') : '#38bdf8';
            return (
              <g key={idx}>
                <circle cx={p.x} cy={p.y} r="3" fill={ptColor} stroke="#080f20" strokeWidth="1" />
                {idx % 3 === 0 && (
                  <text x={p.x} y={svgH - 8} textAnchor="middle" fill="#64748b" fontSize="7">
                    {p.record.year}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Summary Footer */}
      <div className="grid grid-cols-3 gap-2 font-mono text-[10px] tabular-nums pt-1 border-t border-slate-800/80">
        <div className="bg-[#050914] border border-slate-800 rounded-lg p-2 text-center">
          <div className="text-[9px] text-slate-400 uppercase">Latest Anomaly</div>
          <div className="text-amber-400 font-bold mt-0.5">
            +{trends[trends.length - 1]?.tempAnomalyC.toFixed(2)}°C
          </div>
        </div>
        <div className="bg-[#050914] border border-slate-800 rounded-lg p-2 text-center">
          <div className="text-[9px] text-slate-400 uppercase">Drought SPI</div>
          <div className="text-emerald-400 font-bold mt-0.5">
            {trends[trends.length - 1]?.spi.toFixed(2)}
          </div>
        </div>
        <div className="bg-[#050914] border border-slate-800 rounded-lg p-2 text-center">
          <div className="text-[9px] text-slate-400 uppercase">Drought Category</div>
          <div className="text-cyan-300 font-semibold mt-0.5 truncate">
            {trends[trends.length - 1]?.droughtCategory}
          </div>
        </div>
      </div>
    </div>
  );
};
