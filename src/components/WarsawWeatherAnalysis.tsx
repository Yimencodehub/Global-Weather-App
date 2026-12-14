import React, { useState } from 'react';
import { 
  BarChart2, Calendar, ChevronLeft, ChevronRight, CloudRain, 
  Download, Filter, Globe, Play, Snowflake, Thermometer, TrendingUp, X 
} from 'lucide-react';
import { UnitSystem, WeatherStation } from '../types/weather';
import { formatTemp, formatWind } from '../utils/metCalculations';
import { triggerTextDownload } from '../utils/spatialExport';

interface WarsawWeatherAnalysisProps {
  station: WeatherStation;
  unit: UnitSystem;
  onClose?: () => void;
}

// Historical monthly climatology dataset modeled on Warsaw Weather Analysis (1993–2022)
const MONTHLY_SEASONALITY = [
  { month: 'jan', minT: -4, avgT: -1, maxT: 1, precip: 32, snowDepth: 12, rainProb: 52, snowProb: 97 },
  { month: 'feb', minT: -3, avgT: 0, maxT: 3, precip: 28, snowDepth: 10, rainProb: 56, snowProb: 97 },
  { month: 'mar', minT: -1, avgT: 3, maxT: 7, precip: 35, snowDepth: 5, rainProb: 44, snowProb: 77 },
  { month: 'apr', minT: 4, avgT: 9, maxT: 15, precip: 42, snowDepth: 1, rainProb: 44, snowProb: 20 },
  { month: 'may', minT: 8, avgT: 14, maxT: 20, precip: 55, snowDepth: 0, rainProb: 45, snowProb: 0 },
  { month: 'jun', minT: 12, avgT: 18, maxT: 23, precip: 68, snowDepth: 0, rainProb: 47, snowProb: 0 },
  { month: 'jul', minT: 14, avgT: 20, maxT: 25, precip: 75, snowDepth: 0, rainProb: 47, snowProb: 0 },
  { month: 'aug', minT: 14, avgT: 20, maxT: 24, precip: 65, snowDepth: 0, rainProb: 40, snowProb: 0 },
  { month: 'sep', minT: 9, avgT: 14, maxT: 19, precip: 52, snowDepth: 0, rainProb: 41, snowProb: 3 },
  { month: 'oct', minT: 5, avgT: 9, maxT: 13, precip: 45, snowDepth: 0, rainProb: 44, snowProb: 7 },
  { month: 'nov', minT: 1, avgT: 4, maxT: 7, precip: 38, snowDepth: 2, rainProb: 41, snowProb: 63 },
  { month: 'dec', minT: -2, avgT: 0, maxT: 3, precip: 36, snowDepth: 7, rainProb: 52, snowProb: 83 },
];

const YEARLY_TRENDS = Array.from({ length: 30 }, (_, idx) => {
  const year = 1993 + idx;
  const seed = (year * 17) % 31;
  const maxT = 31 + Math.sin(idx * 0.4) * 4 + (seed % 3) * 0.5;
  const avgT = 7 + Math.sin(idx * 0.35) * 2.5 + (seed % 2) * 0.4;
  const minT = -18 - Math.cos(idx * 0.3) * 5 - (seed % 4) * 0.6;
  const precipitation = 1.2 + Math.sin(idx * 0.5) * 0.4 + (seed % 5) * 0.08;
  const snowDepth = Math.max(0, 15 - idx * 0.35 + Math.sin(idx * 0.7) * 8);
  return { year, maxT, avgT, minT, precipitation, snowDepth };
});

export const WarsawWeatherAnalysis: React.FC<WarsawWeatherAnalysisProps> = ({
  station,
  unit,
  onClose,
}) => {
  const [selectedYear, setSelectedYear] = useState<number>(2022);

  // Filtered / selected year metrics
  const activeYearData = YEARLY_TRENDS.find((y) => y.year === selectedYear) || YEARLY_TRENDS[YEARLY_TRENDS.length - 1];

  const handleExportReport = () => {
    const csv = [
      'Year,MaxTemperatureC,AverageTemperatureC,MinTemperatureC,PrecipitationMm,SnowDepthCm',
      ...YEARLY_TRENDS.map((y) => `${y.year},${y.maxT.toFixed(1)},${y.avgT.toFixed(1)},${y.minT.toFixed(1)},${(y.precipitation * 1000).toFixed(0)},${y.snowDepth.toFixed(1)}`),
    ].join('\n');
    triggerTextDownload(`Warsaw_Weather_Analysis_1993_2022.csv`, csv, 'text/csv');
  };

  return (
    <div className="flex-1 bg-[#070b14] overflow-y-auto p-3.5 sm:p-6 text-slate-100 font-sans space-y-5 sm:space-y-6 select-none">
      
      {/* ── TOP HEADER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-white flex flex-wrap items-center gap-2 sm:gap-3">
            <span>{station.city} Weather Analysis</span>
            <span className="text-xs font-mono font-normal text-slate-400 bg-slate-800/80 px-2.5 py-1 rounded-md tabular-nums">
              1993–2022
            </span>
          </h1>
          <p className="text-xs font-mono text-emerald-400 mt-1 truncate">
            Climatological Archive · {station.name} ({station.icao})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={handleExportReport}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 px-3 py-1.5 rounded-lg text-xs font-mono transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Archive CSV</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              title="Close Climatology View"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ── TWO-COLUMN DASHBOARD GRID ── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        
        {/* LEFT COLUMN: SEASONALITY ANALYSIS */}
        <div className="xl:col-span-6 space-y-6">
          <div className="bg-[#0b1324] border border-slate-800 rounded-2xl p-5 space-y-5 shadow-xl">
            <h2 className="text-xl font-bold text-white tracking-wide">Seasonality Analysis</h2>

            {/* Chart 1: Average of Maximum, Average and Minimum Temperature per Month */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-300">
                Average of Maximum, Average and Minimum Temperature per Month
              </h3>
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-4 relative h-64 flex flex-col justify-between">
                {/* SVG Temperature Curves */}
                <svg viewBox="0 0 600 200" className="absolute inset-x-4 inset-y-6 w-[calc(100%-32px)] h-[calc(100%-48px)]">
                  {/* Grid lines */}
                  {[0, 50, 100, 150, 200].map((y) => (
                    <line key={y} x1="0" y1={y} x2="600" y2={y} stroke="#1e293b" strokeWidth="0.8" strokeDasharray="3,3" />
                  ))}

                  {/* Max Temperature Line (Amber) */}
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.2"
                    points={MONTHLY_SEASONALITY.map((m, i) => `${40 + i * 45},${200 - ((m.maxT + 10) / 45) * 190}`).join(' ')}
                  />
                  {/* Avg Temperature Line (Emerald) */}
                  <polyline
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="2.2"
                    points={MONTHLY_SEASONALITY.map((m, i) => `${40 + i * 45},${200 - ((m.avgT + 10) / 45) * 190}`).join(' ')}
                  />
                  {/* Min Temperature Line (Cyan) */}
                  <polyline
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.2"
                    points={MONTHLY_SEASONALITY.map((m, i) => `${40 + i * 45},${200 - ((m.minT + 10) / 45) * 190}`).join(' ')}
                  />
                </svg>

                {/* X axis month labels */}
                <div className="grid grid-cols-12 text-[10px] font-mono text-slate-400 text-center mt-auto z-10 pt-2 border-t border-slate-800">
                  {MONTHLY_SEASONALITY.map((m) => (
                    <span key={m.month}>{m.month}</span>
                  ))}
                </div>
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[10px] font-mono">
                <span className="flex items-center gap-1.5 text-emerald-400 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Average Temperature
                </span>
                <span className="flex items-center gap-1.5 text-amber-400 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Maximum Temperature
                </span>
                <span className="flex items-center gap-1.5 text-sky-400 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" /> Minimum Temperature
                </span>
              </div>
            </div>

            {/* Bottom 2x2 Seasonality Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Precipitation Quantity per Month */}
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Precipitation Quantity per Month</div>
                <div className="h-24 flex items-end justify-between gap-1 pt-2">
                  {MONTHLY_SEASONALITY.map((m) => (
                    <div key={m.month} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                      <div
                        className="w-full bg-gradient-to-t from-sky-600 to-cyan-400 rounded-t-sm"
                        style={{ height: `${(m.precip / 80) * 100}%` }}
                      />
                      <span className="text-[8px] font-mono text-slate-500">{m.month[0]}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Snow Depth per Month */}
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Snow Depth per Month</div>
                <div className="h-24 flex items-end justify-between gap-1 pt-2">
                  {MONTHLY_SEASONALITY.map((m) => (
                    <div key={m.month} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                      <div
                        className="w-full bg-gradient-to-t from-slate-200 to-slate-400 rounded-t-sm"
                        style={{ height: `${(m.snowDepth / 15) * 100}%` }}
                      />
                      <span className="text-[8px] font-mono text-slate-500">{m.month[0]}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Probability of a Rainy Day per Month */}
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Probability of a Rainy Day per Month</div>
                <div className="space-y-1 pt-1">
                  {MONTHLY_SEASONALITY.slice(0, 6).map((m) => (
                    <div key={m.month} className="flex items-center gap-2 text-[10px] font-mono">
                      <span className="w-7 text-slate-400">{m.month}</span>
                      <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div className="h-full bg-sky-400 rounded-full" style={{ width: `${m.rainProb}%` }} />
                      </div>
                      <span className="w-8 text-right text-slate-300">{m.rainProb}%</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Probability of a Day with Snow per Month */}
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Probability of a Day with Snow</div>
                <div className="space-y-1 pt-1">
                  {MONTHLY_SEASONALITY.slice(0, 6).map((m) => (
                    <div key={m.month} className="flex items-center gap-2 text-[10px] font-mono">
                      <span className="w-7 text-slate-400">{m.month}</span>
                      <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div className="h-full bg-slate-300 rounded-full" style={{ width: `${m.snowProb}%` }} />
                      </div>
                      <span className="w-8 text-right text-slate-300">{m.snowProb}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* RIGHT COLUMN: DETAILED TIME ANALYSIS & YEARLY TRENDS */}
        <div className="xl:col-span-6 space-y-6">
          
          {/* Detailed Time Analysis Card */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-2xl p-5 space-y-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-white tracking-wide">Detailed Time Analysis</h2>
              <div className="flex items-center gap-2 font-mono text-xs">
                <span className="text-slate-400">ANNI</span>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="bg-[#060a14] border border-slate-700 text-white rounded px-2.5 py-1 outline-none font-bold"
                >
                  {YEARLY_TRENDS.map((y) => (
                    <option key={y.year} value={y.year}>{y.year}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Year Scrubber Timeline Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>1993</span>
                <span className="text-cyan-400 font-bold">Selected: {selectedYear}</span>
                <span>2022</span>
              </div>
              <input
                type="range"
                min={1993}
                max={2022}
                step={1}
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>

            {/* 5 Metric Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { label: 'Average Temperature', val: `${activeYearData.avgT.toFixed(2)}°`, valueColor: 'text-emerald-400' },
                { label: 'Max Temperature', val: `${activeYearData.maxT.toFixed(2)}°`, valueColor: 'text-amber-400' },
                { label: 'Min Temperature', val: `${activeYearData.minT.toFixed(2)}°`, valueColor: 'text-sky-400' },
                { label: 'Precipitation', val: `${(activeYearData.precipitation * 1000).toFixed(0)} mm`, valueColor: 'text-cyan-400' },
                { label: 'Snow depth', val: `${activeYearData.snowDepth.toFixed(1)} cm`, valueColor: 'text-slate-100' },
              ].map((card, idx) => (
                <div
                  key={card.label}
                  className={`bg-[#060a14] border border-slate-800 rounded-xl p-3 flex flex-col justify-between shadow-lg ${
                    idx === 4 ? 'col-span-2 sm:col-span-1' : ''
                  }`}
                >
                  <div className="text-[10px] font-mono text-slate-400 leading-tight">{card.label}</div>
                  <div className={`text-lg font-extrabold font-mono mt-2 tabular-nums ${card.valueColor}`}>{card.val}</div>
                </div>
              ))}
            </div>

          </div>

          {/* Yearly Trend Analysis Card */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-2xl p-5 space-y-5 shadow-xl">
            <h2 className="text-xl font-bold text-white tracking-wide">Yearly Trend Analysis</h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Max Temperature by Year */}
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Max Temperature by Year</div>
                <div className="h-28 flex items-end">
                  <svg viewBox="0 0 200 80" className="w-full h-full">
                    <polyline
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="2"
                      points={YEARLY_TRENDS.map((y, idx) => `${(idx / 29) * 200},${80 - ((y.maxT - 25) / 15) * 70}`).join(' ')}
                    />
                  </svg>
                </div>
              </div>

              {/* Average Temperature by Year */}
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Average Temperature by Year</div>
                <div className="h-28 flex items-end">
                  <svg viewBox="0 0 200 80" className="w-full h-full">
                    <polyline
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="2"
                      points={YEARLY_TRENDS.map((y, idx) => `${(idx / 29) * 200},${80 - ((y.avgT - 1) / 14) * 70}`).join(' ')}
                    />
                  </svg>
                </div>
              </div>

              {/* Min Temperature by Year */}
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Min Temperature by Year</div>
                <div className="h-28 flex items-end">
                  <svg viewBox="0 0 200 80" className="w-full h-full">
                    <polyline
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2"
                      points={YEARLY_TRENDS.map((y, idx) => `${(idx / 29) * 200},${80 - ((y.minT + 28) / 24) * 70}`).join(' ')}
                    />
                  </svg>
                </div>
              </div>
            </div>

            {/* Bottom 2 Trend Sparkline Bar Charts */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Precipitation by Day</div>
                <div className="h-24 flex items-end gap-0.5">
                  {YEARLY_TRENDS.map((y) => (
                    <div key={y.year} className="flex-1 bg-sky-400/80 rounded-t-sm" style={{ height: `${y.precipitation * 60}%` }} />
                  ))}
                </div>
              </div>

              <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-200">Snow depth by Day</div>
                <div className="h-24 flex items-end gap-0.5">
                  {YEARLY_TRENDS.map((y) => (
                    <div key={y.year} className="flex-1 bg-slate-300/80 rounded-t-sm" style={{ height: `${(y.snowDepth / 20) * 80}%` }} />
                  ))}
                </div>
              </div>
            </div>

          </div>

        </div>

      </div>

    </div>
  );
};
