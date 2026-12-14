import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Copy,
  CheckCircle2,
  Printer,
  Download,
  Eye,
  Terminal,
  ShieldCheck,
  MapPin,
  Wind,
  Thermometer,
  Gauge,
  Compass,
  Clock,
} from 'lucide-react';
import { WeatherStation, WmoReport, UnitSystem } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { StationBriefingExport } from './StationBriefingExport';
import { copyTextToClipboard } from '../utils/clipboard';
import { escapeHtml } from '../utils/htmlEscape';

interface WmoReportsProps {
  station: WeatherStation;
  unit?: UnitSystem;
  onOpenBriefingExport?: () => void;
}

type BriefingClassification = 'ROUTINE' | 'AVIATION ADVISORY' | 'SEVERE WEATHER BRIEFING';

function formatDeg(deg: number): string {
  const rounded = Math.round(((deg % 360) + 360) % 360);
  return String(rounded === 0 ? 360 : rounded).padStart(3, '0');
}

function synthesizeStationReport(station: WeatherStation): WmoReport {
  const obs = MeteorologicalApiService.getCurrentObservation(station.id);
  const now = new Date();
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const windKt = Math.max(1, Math.round(obs.windSpeedKmh * 0.539957));
  const gustKt = Math.round(obs.windGustKmh * 0.539957);
  const windStr =
    gustKt > windKt + 4
      ? `${formatDeg(obs.windDirectionDeg)}${String(windKt).padStart(2, '0')}G${String(gustKt).padStart(2, '0')}KT`
      : `${formatDeg(obs.windDirectionDeg)}${String(windKt).padStart(2, '0')}KT`;
  const visMeters = obs.visibilityKm >= 10 ? '9999' : String(Math.max(200, Math.round(obs.visibilityKm * 1000))).padStart(4, '0');
  const tempInt = Math.round(obs.temperatureC);
  const dewInt = Math.round(obs.dewPointC);
  const fmtT = (t: number) => (t < 0 ? `M${String(Math.abs(t)).padStart(2, '0')}` : String(t).padStart(2, '0'));
  const qnh = Math.round(obs.pressureHpa);
  const cloudFtCode = String(Math.max(8, Math.round((obs.cloudBaseMeters * 3.28084) / 100))).padStart(3, '0');
  const skyCode =
    obs.cloudCoverPercent > 80
      ? `OVC${cloudFtCode}`
      : obs.cloudCoverPercent > 50
      ? `BKN${cloudFtCode}`
      : obs.cloudCoverPercent > 20
      ? `SCT${cloudFtCode}`
      : `FEW${cloudFtCode}`;

  const metarRaw = `METAR ${station.icao} ${dd}${hh}${mm}Z ${windStr} ${visMeters} ${skyCode} ${fmtT(tempInt)}/${fmtT(dewInt)} Q${qnh} NOSIG=`;
  const synopPress = String(Math.round((obs.pressureHpa % 1000) * 10)).padStart(4, '0');
  const synopTemp = `10${String(Math.abs(Math.round(obs.temperatureC * 10))).padStart(3, '0')}`;
  const synopDew = `20${String(Math.abs(Math.round(obs.dewPointC * 10))).padStart(3, '0')}`;
  const synopRaw = `AAXX ${dd}${hh}4 ${station.wmoId} 329${visMeters === '9999' ? '80' : '60'} ${Math.min(8, Math.round(obs.cloudCoverPercent / 12.5))}${formatDeg(obs.windDirectionDeg).slice(0, 2)}${String(windKt).padStart(2, '0')} ${synopTemp} ${synopDew} 4${synopPress} 333 58002=`;
  const nextDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const endHour = String(nextDate.getUTCHours()).padStart(2, '0');
  const nextDd = String(nextDate.getUTCDate()).padStart(2, '0');
  const tafRaw = `TAF ${station.icao} ${dd}${hh}00Z ${dd}${hh}/${nextDd}${endHour} ${windStr} ${visMeters} ${skyCode} TX${fmtT(tempInt + 3)}/${dd}13Z TN${fmtT(tempInt - 6)}/${nextDd}04Z TEMPO ${dd}${hh}/${nextDd}02 ${visMeters} ${obs.precipRateMmH > 0.5 ? 'SHRA' : 'BKN025'}=`;

  return {
    id: `LIVE-${station.id}`,
    stationId: station.icao,
    stationName: `${station.name} (${station.city}, ${station.country})`,
    timestamp: `${dd}${hh}${mm} UTC`,
    synopRaw,
    metarRaw,
    tafRaw,
    decoded: {
      wind: `${formatDeg(obs.windDirectionDeg)}° (${obs.windCardinal}) at ${windKt} kt (${obs.windSpeedKmh} km/h)`,
      visibility: `${obs.visibilityKm.toFixed(1)} km (${visMeters === '9999' ? '≥10 km Unrestricted' : 'Reduced Horizontal Visibility'})`,
      weather: obs.conditionText,
      clouds: `${skyCode} (${obs.cloudCoverPercent}% total cover, ceiling ~${obs.cloudBaseMeters} m AGL)`,
      tempDew: `${obs.temperatureC.toFixed(1)}°C / ${obs.dewPointC.toFixed(1)}°C (RH ${obs.relativeHumidity}%)`,
      altimeter: `${obs.pressureHpa.toFixed(1)} hPa (${obs.pressureTendency.toUpperCase()})`,
      trend: 'NOSIG — Automated station synthesis active for current synoptic cycle',
    },
  };
}

export const WmoReports: React.FC<WmoReportsProps> = ({
  station,
  unit = 'metric',
  onOpenBriefingExport,
}) => {
  const baseReports = MeteorologicalApiService.getWmoReports();
  const stationObsTimestamp = MeteorologicalApiService.getCurrentObservation(station.id).timestamp;

  const reports = useMemo(() => {
    const existingMatch = baseReports.some(
      (r) => r.stationId.toLowerCase() === station.icao.toLowerCase()
    );
    if (existingMatch) return baseReports;
    return [synthesizeStationReport(station), ...baseReports];
  }, [baseReports, station, stationObsTimestamp]);

  const [selectedReportId, setSelectedReportId] = useState<string>(() => {
    const match = reports.find((r) => r.stationId.toLowerCase() === station.icao.toLowerCase());
    return match?.id || reports[0]?.id || '';
  });

  useEffect(() => {
    const match = reports.find((r) => r.stationId.toLowerCase() === station.icao.toLowerCase());
    if (match) {
      setSelectedReportId(match.id);
    }
  }, [station.id, station.icao, reports]);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [layoutMode, setLayoutMode] = useState<'console' | 'print-preview'>('console');
  const [classification, setClassification] = useState<BriefingClassification>('ROUTINE');
  const [forecasterName, setForecasterName] = useState('IMSS Duty Synoptic Desk');
  const [includeUpperAir, setIncludeUpperAir] = useState(true);
  const [includeOutlook, setIncludeOutlook] = useState(true);
  const [includeSignOff, setIncludeSignOff] = useState(true);

  const activeReport = reports.find((r) => r.id === selectedReportId) || reports[0];

  const reportStation =
    MeteorologicalApiService.getStationById(activeReport?.stationId || station.id) || station;
  const obs = MeteorologicalApiService.getCurrentObservation(reportStation.id);
  const sounding = MeteorologicalApiService.getSounding(reportStation.id);
  const dailyForecast = MeteorologicalApiService.getDailyForecast(reportStation.id).slice(0, 5);

  const utcIssued = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const documentSerial = `WMO-${reportStation.icao}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-01`;

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2500);
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const handleDownloadHtmlBriefing = () => {
    if (!activeReport) return;

    const upperAirHtml = includeUpperAir
      ? `
      <section class="section">
        <h2>3. Upper-Air Thermodynamic &amp; Stability Summary</h2>
        <table>
          <thead>
            <tr>
              <th>CAPE (J/kg)</th>
              <th>CIN (J/kg)</th>
              <th>Lifted Index</th>
              <th>K-Index</th>
              <th>Total Totals</th>
              <th>PWAT (mm)</th>
              <th>LCL / LFC (m)</th>
              <th>0°C Level (m)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>${sounding.capeJkg}</td>
              <td>${sounding.cinJkg}</td>
              <td>${sounding.liftedIndexC.toFixed(1)} °C</td>
              <td>${sounding.kIndexC} °C</td>
              <td>${sounding.totalTotals}</td>
              <td>${sounding.precipitableWaterMm}</td>
              <td>${sounding.lclM} / ${sounding.lfcM}</td>
              <td>${sounding.freezingLevelM}</td>
            </tr>
          </tbody>
        </table>
      </section>`
      : '';

    const outlookHtml = includeOutlook
      ? `
      <section class="section">
        <h2>4. Five-Day Synoptic Station Outlook</h2>
        <table>
          <thead>
            <tr>
              <th>Day</th>
              <th>Date</th>
              <th>Condition</th>
              <th>Max / Min (°C)</th>
              <th>POP (%)</th>
              <th>Precip (mm)</th>
              <th>Max Wind (km/h)</th>
              <th>Hazard Risk</th>
            </tr>
          </thead>
          <tbody>
            ${dailyForecast
              .map(
                (d) => `
              <tr>
                <td>${escapeHtml(d.dayName)}</td>
                <td>${escapeHtml(d.date)}</td>
                <td>${escapeHtml(d.condition)}</td>
                <td>${d.tempMaxC.toFixed(0)}° / ${d.tempMinC.toFixed(0)}°</td>
                <td>${d.popPercent}%</td>
                <td>${d.precipMm.toFixed(1)}</td>
                <td>${d.windMaxKmh}</td>
                <td>${escapeHtml(d.hazardRisk)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

    const signOffHtml = includeSignOff
      ? `
      <footer class="signoff">
        <div>
          <strong>Issued By:</strong> ${escapeHtml(forecasterName)}<br/>
          <strong>WMO Station Index:</strong> ${escapeHtml(reportStation.wmoId)} · ICAO: ${escapeHtml(reportStation.icao)}
        </div>
        <div class="right">
          <strong>Document ID:</strong> ${escapeHtml(documentSerial)}<br/>
          <strong>Authorized:</strong> Official Meteorological Briefing Export
        </div>
      </footer>`
      : '';

    const htmlDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Station Briefing - ${escapeHtml(reportStation.icao)} (${escapeHtml(documentSerial)})</title>
  <style>
    @page { size: auto; margin: 14mm; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 24px auto; max-width: 900px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    .eyebrow { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #475569; font-weight: 700; }
    h1 { font-size: 20px; margin: 4px 0; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 18px 0 8px; }
    .badge { display: inline-block; border: 1px solid #0f172a; padding: 3px 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.05em; }
    .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 10px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; }
    pre { background: #f8fafc; border: 1px solid #cbd5e1; padding: 8px 10px; font-family: ui-monospace, monospace; font-size: 11px; white-space: pre-wrap; margin: 6px 0; }
    .signoff { display: flex; justify-content: space-between; border-top: 2px solid #0f172a; margin-top: 24px; padding-top: 10px; font-size: 11px; color: #334155; }
    .right { text-align: right; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="eyebrow">WeatherNow IMSS · WMO GTS / ICAO Annex 3 Station Briefing</div>
      <h1>${escapeHtml(reportStation.name)} (${escapeHtml(reportStation.icao)})</h1>
      <div style="font-size:12px;color:#475569;">${escapeHtml(reportStation.city)}, ${escapeHtml(reportStation.country)} · Lat ${reportStation.lat.toFixed(4)}°, Lon ${reportStation.lon.toFixed(4)}° · Elev ${reportStation.elevationM} m</div>
    </div>
    <div class="right">
      <div class="badge">${escapeHtml(classification)}</div>
      <div style="font-size:11px;color:#475569;margin-top:6px;">Issued: ${escapeHtml(utcIssued)}</div>
      <div style="font-size:11px;color:#475569;">Serial: ${escapeHtml(documentSerial)}</div>
    </div>
  </div>

  <div class="meta-grid">
    <div><strong>Temperature / Dew Pt</strong><br/>${obs.temperatureC.toFixed(1)}°C / ${obs.dewPointC.toFixed(1)}°C</div>
    <div><strong>Pressure (QNH)</strong><br/>${obs.pressureHpa.toFixed(1)} hPa (${escapeHtml(obs.pressureTendency)})</div>
    <div><strong>Surface Wind</strong><br/>${formatDeg(obs.windDirectionDeg)}° (${escapeHtml(obs.windCardinal)}) · ${obs.windSpeedKmh} km/h</div>
    <div><strong>Visibility / Sky</strong><br/>${obs.visibilityKm.toFixed(1)} km · ${obs.cloudCoverPercent}% cover</div>
  </div>

  <section class="section">
    <h2>1. Encoded WMO &amp; ICAO Operational Bulletins</h2>
    <pre><strong>METAR:</strong> ${escapeHtml(activeReport.metarRaw)}</pre>
    <pre><strong>SYNOP:</strong> ${escapeHtml(activeReport.synopRaw)}</pre>
    <pre><strong>TAF:</strong>   ${escapeHtml(activeReport.tafRaw)}</pre>
  </section>

  <section class="section">
    <h2>2. Automated Meteorological Decoder Analysis</h2>
    <table>
      <tbody>
        <tr><th>Wind Vector &amp; Speed</th><td>${escapeHtml(activeReport.decoded.wind)}</td></tr>
        <tr><th>Horizontal Visibility</th><td>${escapeHtml(activeReport.decoded.visibility)}</td></tr>
        <tr><th>Present Weather</th><td>${escapeHtml(activeReport.decoded.weather)}</td></tr>
        <tr><th>Cloud Layers &amp; Ceiling</th><td>${escapeHtml(activeReport.decoded.clouds)}</td></tr>
        <tr><th>Temperature &amp; Dew Point</th><td>${escapeHtml(activeReport.decoded.tempDew)}</td></tr>
        <tr><th>Altimeter / Pressure</th><td>${escapeHtml(activeReport.decoded.altimeter)}</td></tr>
        <tr><th>Forecast Trend</th><td>${escapeHtml(activeReport.decoded.trend)}</td></tr>
      </tbody>
    </table>
  </section>

  ${upperAirHtml}
  ${outlookHtml}
  ${signOffHtml}
</body>
</html>`;

    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${reportStation.icao}_briefing_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderBriefingSheet = () => {
    if (!activeReport) return null;

    return (
      <div className="print-briefing-sheet bg-white text-slate-900 rounded-xl shadow-2xl border border-slate-300 max-w-4xl mx-auto p-8 space-y-5 font-sans">
        {/* Letterhead */}
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-widest text-slate-600 font-bold">
              WeatherNow IMSS · WMO GTS / ICAO Annex 3 Official Dispatch
            </p>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
              {reportStation.name} ({reportStation.icao})
            </h1>
            <p className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 font-mono tabular-nums">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-700" />
                {reportStation.city}, {reportStation.country}
              </span>
              <span>
                {reportStation.lat.toFixed(4)}°, {reportStation.lon.toFixed(4)}°
              </span>
              <span>Elev {reportStation.elevationM} m MSL</span>
              <span>WMO ID {reportStation.wmoId}</span>
            </p>
          </div>

          <div className="sm:text-right space-y-1 shrink-0 font-mono">
            <div className="inline-block border-2 border-slate-900 px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase text-slate-900">
              {classification}
            </div>
            <div className="text-[11px] text-slate-600 tabular-nums flex items-center sm:justify-end gap-1">
              <Clock className="w-3 h-3" />
              <span>{utcIssued}</span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">Serial: {documentSerial}</div>
          </div>
        </header>

        {/* Surface KPI Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-300 rounded-lg p-3.5 print-avoid-break">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Thermometer className="w-3 h-3" /> Temp / Dew Point
            </div>
            <div className="text-base font-bold font-mono text-slate-900 tabular-nums mt-0.5">
              {obs.temperatureC.toFixed(1)}°C / {obs.dewPointC.toFixed(1)}°C
            </div>
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              RH {obs.relativeHumidity}% · Feels {obs.feelsLikeC.toFixed(1)}°C
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Gauge className="w-3 h-3" /> Sea-Level QNH
            </div>
            <div className="text-base font-bold font-mono text-slate-900 tabular-nums mt-0.5">
              {obs.pressureHpa.toFixed(1)} hPa
            </div>
            <div className="text-[11px] text-slate-600 font-mono uppercase">
              Tendency: {obs.pressureTendency}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Wind className="w-3 h-3" /> Surface Wind
            </div>
            <div className="text-base font-bold font-mono text-slate-900 tabular-nums mt-0.5">
              {formatDeg(obs.windDirectionDeg)}° · {obs.windSpeedKmh} km/h
            </div>
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              Gusts {obs.windGustKmh} km/h ({obs.windCardinal})
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Compass className="w-3 h-3" /> Visibility &amp; Ceiling
            </div>
            <div className="text-base font-bold font-mono text-slate-900 tabular-nums mt-0.5">
              {obs.visibilityKm.toFixed(1)} km
            </div>
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              {obs.cloudCoverPercent}% cover · Base {obs.cloudBaseMeters} m
            </div>
          </div>
        </section>

        {/* Encoded WMO / ICAO Bulletins */}
        <section className="space-y-2 print-avoid-break">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
            1. Encoded WMO &amp; ICAO Operational Bulletins
          </h3>
          <div className="space-y-1.5 font-mono text-[11px]">
            <div className="bg-slate-50 border border-slate-300 rounded p-2.5">
              <span className="font-bold text-slate-700 mr-2">METAR:</span>
              <span className="text-slate-900 break-all">{activeReport.metarRaw}</span>
            </div>
            <div className="bg-slate-50 border border-slate-300 rounded p-2.5">
              <span className="font-bold text-slate-700 mr-2">SYNOP:</span>
              <span className="text-slate-900 break-all">{activeReport.synopRaw}</span>
            </div>
            <div className="bg-slate-50 border border-slate-300 rounded p-2.5">
              <span className="font-bold text-slate-700 mr-2">TAF:</span>
              <span className="text-slate-900 break-all">{activeReport.tafRaw}</span>
            </div>
          </div>
        </section>

        {/* Decoded Analysis Table */}
        <section className="space-y-2 print-avoid-break">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
            2. Automated Synoptic &amp; Aerodrome Decoder Analysis
          </h3>
          <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[440px] border-collapse text-xs">
            <tbody className="divide-y divide-slate-200 border border-slate-300">
              <tr>
                <th className="bg-slate-100 text-left px-3 py-1.5 font-mono text-[11px] text-slate-700 w-48 border-r border-slate-300">
                  Wind Vector &amp; Speed
                </th>
                <td className="px-3 py-1.5 font-mono text-slate-900 tabular-nums">
                  {activeReport.decoded.wind}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-100 text-left px-3 py-1.5 font-mono text-[11px] text-slate-700 border-r border-slate-300">
                  Horizontal Visibility
                </th>
                <td className="px-3 py-1.5 font-mono text-slate-900 tabular-nums">
                  {activeReport.decoded.visibility}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-100 text-left px-3 py-1.5 font-mono text-[11px] text-slate-700 border-r border-slate-300">
                  Present Weather
                </th>
                <td className="px-3 py-1.5 font-mono font-semibold text-slate-900">
                  {activeReport.decoded.weather}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-100 text-left px-3 py-1.5 font-mono text-[11px] text-slate-700 border-r border-slate-300">
                  Cloud Layers &amp; Ceiling
                </th>
                <td className="px-3 py-1.5 font-mono text-slate-900 tabular-nums">
                  {activeReport.decoded.clouds}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-100 text-left px-3 py-1.5 font-mono text-[11px] text-slate-700 border-r border-slate-300">
                  Temperature &amp; Dew Point
                </th>
                <td className="px-3 py-1.5 font-mono text-slate-900 tabular-nums">
                  {activeReport.decoded.tempDew}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-100 text-left px-3 py-1.5 font-mono text-[11px] text-slate-700 border-r border-slate-300">
                  Altimeter / QNH
                </th>
                <td className="px-3 py-1.5 font-mono text-slate-900 tabular-nums">
                  {activeReport.decoded.altimeter}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-100 text-left px-3 py-1.5 font-mono text-[11px] text-slate-700 border-r border-slate-300">
                  Trend Forecast
                </th>
                <td className="px-3 py-1.5 font-mono text-slate-900">
                  {activeReport.decoded.trend}
                </td>
              </tr>
            </tbody>
          </table>
          </div>
        </section>

        {/* Upper-Air Thermodynamic Indices */}
        {includeUpperAir && (
          <section className="space-y-2 print-avoid-break">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              3. Upper-Air Radiosonde &amp; Convective Stability Indices
            </h3>
            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[560px] border-collapse text-xs font-mono tabular-nums border border-slate-300">
              <thead className="bg-slate-100 text-[10px] uppercase text-slate-700">
                <tr>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">CAPE</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">CIN</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">Lifted Index</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">K-Index</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">Total Totals</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">PWAT</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-slate-300">0°C Freezing Level</th>
                </tr>
              </thead>
              <tbody>
                <tr className="text-slate-900 font-semibold">
                  <td className="px-2.5 py-1.5 border-r border-slate-300">{sounding.capeJkg} J/kg</td>
                  <td className="px-2.5 py-1.5 border-r border-slate-300">{sounding.cinJkg} J/kg</td>
                  <td className="px-2.5 py-1.5 border-r border-slate-300">{sounding.liftedIndexC.toFixed(1)}°C</td>
                  <td className="px-2.5 py-1.5 border-r border-slate-300">{sounding.kIndexC}°C</td>
                  <td className="px-2.5 py-1.5 border-r border-slate-300">{sounding.totalTotals}</td>
                  <td className="px-2.5 py-1.5 border-r border-slate-300">{sounding.precipitableWaterMm} mm</td>
                  <td className="px-2.5 py-1.5">{sounding.freezingLevelM} m MSL</td>
                </tr>
              </tbody>
            </table>
            </div>
          </section>
        )}

        {/* 5-Day Outlook */}
        {includeOutlook && (
          <section className="space-y-2 print-avoid-break">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              4. Five-Day Station Guidance Outlook
            </h3>
            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[560px] border-collapse text-xs font-mono tabular-nums border border-slate-300">
              <thead className="bg-slate-100 text-[10px] uppercase text-slate-700">
                <tr>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">Day</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">Condition</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">Max / Min</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">POP</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">Precip</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-r border-slate-300">Max Wind</th>
                  <th className="px-2.5 py-1.5 text-left border-b border-slate-300">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {dailyForecast.map((day) => (
                  <tr key={day.date} className="text-slate-900">
                    <td className="px-2.5 py-1.5 border-r border-slate-300 font-semibold">
                      {day.dayName} ({day.date})
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-slate-300 font-sans">{day.condition}</td>
                    <td className="px-2.5 py-1.5 border-r border-slate-300">
                      {day.tempMaxC.toFixed(0)}° / {day.tempMinC.toFixed(0)}°C
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-slate-300">{day.popPercent}%</td>
                    <td className="px-2.5 py-1.5 border-r border-slate-300">{day.precipMm.toFixed(1)} mm</td>
                    <td className="px-2.5 py-1.5 border-r border-slate-300">{day.windMaxKmh} km/h</td>
                    <td className="px-2.5 py-1.5 font-semibold">{day.hazardRisk}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        )}

        {/* Official Duty Sign-Off */}
        {includeSignOff && (
          <footer className="border-t-2 border-slate-900 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-mono text-slate-600 print-avoid-break">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-900 shrink-0" />
              <div>
                <span className="text-slate-900 font-bold">Authorized Desk:</span> {forecasterName} ·{' '}
                <span>WMO {reportStation.wmoId}</span>
              </div>
            </div>
            <div className="sm:text-right tabular-nums">
              Generated {utcIssued} · Ref {documentSerial}
            </div>
          </footer>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 bg-[#070b14] print:bg-white overflow-y-auto print:overflow-visible p-5 print:p-0 text-slate-200 print:text-slate-900 space-y-6">
      {/* ── TOP HEADER & PDF/PRINT GENERATOR TOOLBAR (HIDDEN WHEN PRINTING) ── */}
      <div className="no-print flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-cyan-400" />
              WMO SYNOP, METAR &amp; TAF Reports Center
            </h2>
            <span className="text-xs font-mono bg-cyan-950 text-cyan-400 border border-cyan-800/80 px-2 py-0.5 rounded">
              WMO GTS / AFTN REPOSITORY
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Global Telecommunication System (GTS) FM-12 SYNOP, ICAO Annex 3 Aerodrome Reports &amp; Official PDF/Print Briefing Generator
          </p>
        </div>

        {/* Station Tabs + Layout Mode + Print/PDF Export Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {reports.map((rep) => (
              <button
                key={rep.id}
                type="button"
                onClick={() => setSelectedReportId(rep.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors ${
                  selectedReportId === rep.id
                    ? 'bg-cyan-600 text-white font-bold'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {rep.stationId} ({rep.stationName.split(' ')[0]})
              </button>
            ))}
          </div>

          <div className="h-6 w-px bg-slate-800 hidden sm:block mx-1" />

          {/* View Mode Toggle: GTS Console vs PDF / Print Layout Preview */}
          <div className="flex items-center bg-[#060a14] border border-slate-800 p-1 rounded-lg font-mono text-xs">
            <button
              type="button"
              onClick={() => setLayoutMode('console')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 transition-colors ${
                layoutMode === 'console'
                  ? 'bg-slate-800 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 text-cyan-400" />
              <span>GTS Console</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('print-preview')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 transition-colors ${
                layoutMode === 'print-preview'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>PDF / Print Layout</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
            title="Open Print / Save as PDF Dialog"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Save PDF</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadHtmlBriefing}
            className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            title="Download Printable HTML Station Briefing"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export Briefing</span>
          </button>

          {onOpenBriefingExport && (
            <button
              type="button"
              onClick={onOpenBriefingExport}
              className="bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              title="Open Dedicated Print-Optimized Station Briefing Export View"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Dedicated Briefing View</span>
            </button>
          )}
        </div>
      </div>

      {/* ── SCREEN VIEW: CONSOLE OR DEDICATED BRIEFING PREVIEW ── */}
      {activeReport && layoutMode === 'console' && (
        <>
          <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Raw Bulletins */}
            <div className="lg:col-span-6 space-y-4">
              {/* Raw METAR */}
              <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-cyan-400 font-bold uppercase tracking-wider">
                    Raw Aviation Routine Weather Report (METAR)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('metar', activeReport.metarRaw)}
                    className="text-slate-400 hover:text-white flex items-center gap-1"
                  >
                    {copiedId === 'metar' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy
                  </button>
                </div>
                <pre className="bg-[#060a14] border border-slate-800 rounded-lg p-3 text-xs font-mono text-cyan-300 overflow-x-auto whitespace-pre-wrap">
                  {activeReport.metarRaw}
                </pre>
              </div>

              {/* Raw WMO SYNOP */}
              <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-emerald-400 font-bold uppercase tracking-wider">
                    WMO FM-12 SYNOP Telegram (Surface Synoptic)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('synop', activeReport.synopRaw)}
                    className="text-slate-400 hover:text-white flex items-center gap-1"
                  >
                    {copiedId === 'synop' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy
                  </button>
                </div>
                <pre className="bg-[#060a14] border border-slate-800 rounded-lg p-3 text-xs font-mono text-emerald-300 overflow-x-auto whitespace-pre-wrap">
                  {activeReport.synopRaw}
                </pre>
              </div>

              {/* Raw TAF */}
              <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-amber-400 font-bold uppercase tracking-wider">
                    Terminal Aerodrome Forecast (TAF)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('taf', activeReport.tafRaw)}
                    className="text-slate-400 hover:text-white flex items-center gap-1"
                  >
                    {copiedId === 'taf' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy
                  </button>
                </div>
                <pre className="bg-[#060a14] border border-slate-800 rounded-lg p-3 text-xs font-mono text-amber-300 overflow-x-auto whitespace-pre-wrap">
                  {activeReport.tafRaw}
                </pre>
              </div>
            </div>

            {/* Right Decoded Met Breakdown */}
            <div className="lg:col-span-6 bg-[#0b1324] border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="border-b border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                  Automated SYNOP &amp; METAR Decoder Breakdown
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                  {activeReport.stationName} · Observation Time: {activeReport.timestamp}
                </p>
              </div>

              <div className="space-y-3 font-mono text-xs">
                <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-400 text-[10px] block uppercase">WIND VECTOR &amp; SPEED</span>
                  <span className="text-white font-bold tabular-nums">{activeReport.decoded.wind}</span>
                </div>

                <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-400 text-[10px] block uppercase">HORIZONTAL VISIBILITY</span>
                  <span className="text-white font-bold tabular-nums">{activeReport.decoded.visibility}</span>
                </div>

                <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-400 text-[10px] block uppercase">PRESENT WEATHER PHENOMENON</span>
                  <span className="text-rose-400 font-bold">{activeReport.decoded.weather}</span>
                </div>

                <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-400 text-[10px] block uppercase">CLOUD LAYERS &amp; BASE</span>
                  <span className="text-cyan-300 font-bold tabular-nums">{activeReport.decoded.clouds}</span>
                </div>

                <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-400 text-[10px] block uppercase">TEMPERATURE &amp; DEW POINT</span>
                  <span className="text-emerald-400 font-bold tabular-nums">{activeReport.decoded.tempDew}</span>
                </div>

                <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-400 text-[10px] block uppercase">ALTIMETER / QNH PRESSURE</span>
                  <span className="text-white font-bold tabular-nums">{activeReport.decoded.altimeter}</span>
                </div>

                <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800">
                  <span className="text-slate-400 text-[10px] block uppercase">TREND FORECAST</span>
                  <span className="text-slate-300 font-bold">{activeReport.decoded.trend}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Print-only white-paper sheet even when user clicks Print/Save PDF directly from Console mode */}
          <div className="hidden print:block">{renderBriefingSheet()}</div>
        </>
      )}

      {/* ── PRINT PREVIEW MODE: HIGH-DENSITY OFFICIAL STATION BRIEFING ── */}
      {activeReport && layoutMode === 'print-preview' && (
        <StationBriefingExport
          station={reportStation}
          unit={unit}
          embedded
          onBackToReports={() => setLayoutMode('console')}
        />
      )}
    </div>
  );
};
