import React, { useState } from 'react';
import { 
  Database, Play, Terminal, Download, Copy, Code, CheckCircle2, 
  RefreshCw, Layers, Cpu, Server, Table
} from 'lucide-react';
import { WeatherStation } from '../types/weather';
import { MeteorologicalApiService, SqlQueryResult, PythonExecutionLog } from '../services/metApi';
import { copyTextToClipboard } from '../utils/clipboard';

interface SqlWorkbenchProps {
  station: WeatherStation;
}

export const SqlWorkbench: React.FC<SqlWorkbenchProps> = ({ station }) => {
  const [activeTab, setActiveTab] = useState<'sql' | 'python' | 'schema'>('sql');
  const [sqlQuery, setSqlQuery] = useState<string>(
    'SELECT observation_id, station_id, observed_at, temperature_c, feels_like_c, relative_humidity_pct, pressure_hpa, wind_speed_kmh FROM weather_observations ORDER BY observed_at DESC LIMIT 10;'
  );
  const [queryResult, setQueryResult] = useState<SqlQueryResult>(() => 
    MeteorologicalApiService.executeSql('SELECT * FROM weather_observations LIMIT 10;')
  );
  
  // Python Ingestion Runner state
  const [isRunningPython, setIsRunningPython] = useState(false);
  const [pythonLogs, setPythonLogs] = useState<PythonExecutionLog[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);

  const postgresSchema = MeteorologicalApiService.getPostgresSchema();
  const pythonCode = MeteorologicalApiService.getPythonCode();

  const handleRunSql = () => {
    const res = MeteorologicalApiService.executeSql(sqlQuery);
    setQueryResult(res);
  };

  const handleRunPython = async () => {
    setIsRunningPython(true);
    setPythonLogs([]);
    const logs = await MeteorologicalApiService.simulatePythonPipeline(station.id);
    
    // Simulate streaming logs
    logs.forEach((log, index) => {
      setTimeout(() => {
        setPythonLogs((prev) => [...prev, log]);
        if (index === logs.length - 1) {
          setIsRunningPython(false);
        }
      }, (index + 1) * 350);
    });
  };

  const handleCopy = async (text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  return (
    <div className="flex-1 bg-[#070b14] overflow-y-auto p-3.5 sm:p-5 text-slate-200 space-y-5 sm:space-y-6">
      
      {/* ── TOP HEADER ── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <Database className="w-5 h-5 text-cyan-400 shrink-0" />
              <span>PostgreSQL Database &amp; Python Meteorological Pipeline</span>
            </h2>
            <span className="text-[11px] font-mono bg-cyan-950 text-cyan-400 border border-cyan-800/80 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
              DATA OPS WORKBENCH
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            PostgreSQL 16 (PostGIS Geospatial Engine) + Python 3.11 MetPy / xarray Automated Ingestion
          </p>
        </div>

        {/* Tab Controls */}
        <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-lg text-xs font-mono overflow-x-auto scrollbar-none max-w-full self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('sql')}
            className={`px-3 py-1.5 rounded transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'sql'
                ? 'bg-cyan-600 text-white font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            SQL Query Console
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('python')}
            className={`px-3 py-1.5 rounded transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'python'
                ? 'bg-cyan-600 text-white font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Python Ingest Engine
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('schema')}
            className={`px-3 py-1.5 rounded transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'schema'
                ? 'bg-cyan-600 text-white font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            PostgreSQL Schema DDL
          </button>
        </div>
      </div>

      {activeTab === 'sql' && (
        <div className="space-y-4">
          
          {/* Query Presets Toolbar */}
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="text-slate-400 mr-1">QUICK SQL TEMPLATES:</span>
            {[
              {
                label: 'Observations (Last 10)',
                sql: 'SELECT * FROM weather_observations ORDER BY observed_at DESC LIMIT 10;',
              },
              {
                label: 'All Stations',
                sql: 'SELECT station_id, icao_code, station_name, city, country, radar_band, radar_model FROM stations;',
              },
              {
                label: 'Severe Storm Cells (>50 dBZ)',
                sql: 'SELECT cell_code, max_reflectivity_dbz, vil_kg_m2, echo_top_kft, mesocyclone_grade FROM storm_cell_tracks WHERE max_reflectivity_dbz > 50;',
              },
              {
                label: 'Active Early Warnings',
                sql: "SELECT bulletin_id, hazard_event, severity_level, urgency, headline, affected_population FROM early_warning_bulletins WHERE severity_level IN ('Emergency', 'Warning');",
              },
              {
                label: 'Decadal Climate Trends',
                sql: 'SELECT year, mean_temp_c, temp_anomaly_c, precip_mm, spi, drought_category FROM climate_trends ORDER BY year DESC;',
              },
            ].map((preset, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setSqlQuery(preset.sql)}
                className="bg-[#0b1324] border border-slate-700 hover:border-cyan-500 text-cyan-300 px-2.5 py-1 rounded transition-colors text-[11px]"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* SQL Editor Box */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-cyan-400 font-bold flex items-center gap-1.5">
                <Terminal className="w-4 h-4" /> SQL Query Editor (PostgreSQL 16 / PostGIS)
              </span>
              <button
                type="button"
                onClick={() => handleCopy(sqlQuery)}
                className="text-slate-400 hover:text-white flex items-center gap-1"
              >
                {copiedCode ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                Copy SQL
              </button>
            </div>

            <textarea
              rows={4}
              value={sqlQuery}
              onChange={(e) => setSqlQuery(e.target.value)}
              className="w-full bg-[#060a14] border border-slate-800 rounded-lg p-3 text-cyan-300 font-mono text-xs focus:border-cyan-500 outline-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <span className="text-[11px] font-mono text-slate-400 truncate max-w-full">
                Connected: postgres@db.imss.met:5432/met_imss_db
              </span>
              <button
                type="button"
                onClick={handleRunSql}
                className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold font-mono text-xs px-4 sm:px-5 py-2 rounded-lg flex items-center gap-1.5 transition-colors shadow-lg shadow-cyan-900/30 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" /> Run Query (Execute)
              </button>
            </div>
          </div>

          {/* Query Results Table */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <Table className="w-4 h-4 text-cyan-400" /> Query Results
                </span>
                <span className="text-slate-400">
                  {queryResult.rowCount} rows returned in <span className="text-emerald-400">{queryResult.executionTimeMs} ms</span>
                </span>
              </div>
              <span className="text-slate-400">{queryResult.sqlDialect}</span>
            </div>

            <div className="overflow-x-auto max-h-96 border border-slate-800 rounded-lg">
              <table className="w-full text-left text-xs font-mono border-collapse tabular-nums">
                <thead className="bg-slate-900 sticky top-0">
                  <tr className="border-b border-slate-800 text-slate-300">
                    {queryResult.columns.map((col) => (
                      <th key={col} className="py-2.5 px-3 whitespace-nowrap uppercase tracking-wider font-bold">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 bg-[#060a14]">
                  {queryResult.rows.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-900/50 transition-colors">
                      {queryResult.columns.map((col) => (
                        <td key={col} className="py-2 px-3 whitespace-nowrap text-slate-300">
                          {typeof row[col] === 'boolean' ? (
                            <span className={row[col] ? 'text-emerald-400 font-bold' : 'text-slate-500'}>
                              {row[col] ? 'TRUE' : 'FALSE'}
                            </span>
                          ) : (
                            String(row[col] ?? 'NULL')
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {activeTab === 'python' && (
        <div className="space-y-4">
          
          {/* Python Daemon Trigger Panel */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white font-mono flex items-center gap-2">
                <Cpu className="w-4 h-4 text-cyan-400 shrink-0" /> Python MetPy Telemetry Daemon Ingest Worker
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Executes Python ingest worker: pulls raw SYNOP/METAR, computes thermodynamics, and commits to PostgreSQL.
              </p>
            </div>

            <button
              type="button"
              disabled={isRunningPython}
              onClick={handleRunPython}
              className={`self-start sm:self-auto px-4 py-2 rounded-lg font-mono text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                isRunningPython
                  ? 'bg-slate-800 text-slate-400 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              {isRunningPython ? 'Ingesting Pipeline...' : 'Run Python Ingest Worker'}
            </button>
          </div>

          {/* Live Terminal Output Console */}
          <div className="bg-[#060a14] border border-slate-800 rounded-xl p-3.5 sm:p-4 font-mono text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400 pb-2 border-b border-slate-800">
              <span className="flex items-center gap-1.5 text-cyan-400">
                <Terminal className="w-4 h-4 shrink-0" /> Python Pipeline Standard Output (stdout / stderr)
              </span>
              <span>Python 3.11.8 (MetPy 1.6 / psycopg2-binary)</span>
            </div>

            <div className="space-y-1 py-2 max-h-56 overflow-y-auto">
              {pythonLogs.length === 0 ? (
                <div className="text-slate-500 py-4 text-center">
                  Click "Run Python Ingest Worker" above to execute telemetry pipeline simulation.
                </div>
              ) : (
                pythonLogs.map((log, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="text-slate-500 text-[11px] shrink-0">{log.timestamp}</span>
                    <span className={`text-[10px] font-bold px-1 rounded uppercase shrink-0 ${
                      log.level === 'SUCCESS'
                        ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                        : log.level === 'WARNING'
                        ? 'bg-amber-950 text-amber-400 border border-amber-800'
                        : 'bg-slate-900 text-cyan-400'
                    }`}>
                      {log.level}
                    </span>
                    <span className="text-slate-200">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Python Source Code Viewer */}
          <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-cyan-400 font-bold flex items-center gap-1.5">
                <Code className="w-4 h-4" /> Python Pipeline Source: `ingest_wmo_telemetry.py`
              </span>
              <button
                type="button"
                onClick={() => handleCopy(pythonCode)}
                className="text-slate-400 hover:text-white flex items-center gap-1"
              >
                {copiedCode ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                Copy Python Code
              </button>
            </div>

            <pre className="bg-[#060a14] border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-72">
              {pythonCode}
            </pre>
          </div>

        </div>
      )}

      {activeTab === 'schema' && (
        <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs font-mono">
            <div className="min-w-0">
              <span className="text-cyan-400 font-bold text-sm block">
                PostgreSQL Relational Schema (PostGIS DDL)
              </span>
              <span className="text-slate-400 text-xs break-words">
                Tables: stations, weather_observations, radar_sweeps, storm_cell_tracks, atmospheric_soundings, early_warning_bulletins
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleCopy(postgresSchema)}
              className="text-slate-400 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              {copiedCode ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              Copy DDL SQL
            </button>
          </div>

          <pre className="bg-[#060a14] border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-cyan-300 overflow-x-auto max-h-[500px]">
            {postgresSchema}
          </pre>
        </div>
      )}

    </div>
  );
};
