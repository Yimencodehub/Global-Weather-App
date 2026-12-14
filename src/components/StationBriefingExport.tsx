import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Download,
  FileSpreadsheet,
  ArrowLeft,
  ShieldCheck,
  FileText,
  Clock,
  MapPin,
} from 'lucide-react';
import { UnitSystem, WeatherStation, WmoReport } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { formatTemp, formatWind } from '../utils/metCalculations';
import { triggerTextDownload } from '../utils/spatialExport';
import { escapeHtml } from '../utils/htmlEscape';

interface StationBriefingExportProps {
  station: WeatherStation;
  unit: UnitSystem;
  onBackToReports?: () => void;
  embedded?: boolean;
}

type ClassificationLevel =
  | 'ROUTINE'
  | 'AVIATION ADVISORY'
  | 'SEVERE WEATHER BRIEFING'
  | 'SYNOPTIC ARCHIVE';

type PaperFormat = 'A4' | 'letter';
type DensityMode = 'compact' | 'full';

function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

function formatDeg3(deg: number): string {
  const rounded = Math.round(((deg % 360) + 360) % 360);
  return String(rounded === 0 ? 360 : rounded).padStart(3, '0');
}

function getWmoRegionalAssociation(st: WeatherStation): string {
  if (st.lon >= -25 && st.lon <= 60 && st.lat < 36) return 'WMO RA I (Africa)';
  if (st.lon > 60 && st.lat >= 5) return 'WMO RA II (Asia)';
  if (st.lon < -30 && st.lat < 12) return 'WMO RA III (South America)';
  if (st.lon < -30 && st.lat >= 12) return 'WMO RA IV (North & Central America)';
  if (st.lat < 5 && st.lon > 95) return 'WMO RA V (South-West Pacific)';
  return 'WMO RA VI (Europe)';
}

function computeWetBulbEstimate(tempC: number, rh: number): number {
  const tw =
    tempC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(tempC + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035;
  return Math.round(tw * 10) / 10;
}

function synthesizeWmoReport(st: WeatherStation): WmoReport {
  const existing = MeteorologicalApiService.getWmoReports().find(
    (r) => r.stationId.toLowerCase() === st.icao.toLowerCase()
  );
  if (existing) return existing;

  const obs = MeteorologicalApiService.getCurrentObservation(st.id);
  const now = new Date();
  const dd = pad2(now.getUTCDate());
  const hh = pad2(now.getUTCHours());
  const mm = pad2(now.getUTCMinutes());
  const windKt = Math.max(1, Math.round(obs.windSpeedKmh * 0.539957));
  const gustKt = Math.round(obs.windGustKmh * 0.539957);
  const windStr =
    gustKt > windKt + 4
      ? `${formatDeg3(obs.windDirectionDeg)}${pad2(windKt)}G${pad2(gustKt)}KT`
      : `${formatDeg3(obs.windDirectionDeg)}${pad2(windKt)}KT`;
  const visMeters =
    obs.visibilityKm >= 10
      ? '9999'
      : String(Math.max(200, Math.round(obs.visibilityKm * 1000))).padStart(4, '0');
  const tempInt = Math.round(obs.temperatureC);
  const dewInt = Math.round(obs.dewPointC);
  const fmtT = (t: number) => (t < 0 ? `M${pad2(t)}` : pad2(t));
  const qnh = Math.round(obs.pressureHpa);
  const cloudFtCode = String(
    Math.max(8, Math.round((obs.cloudBaseMeters * 3.28084) / 100))
  ).padStart(3, '0');
  const skyCode =
    obs.cloudCoverPercent > 80
      ? `OVC${cloudFtCode}`
      : obs.cloudCoverPercent > 50
      ? `BKN${cloudFtCode}`
      : obs.cloudCoverPercent > 20
      ? `SCT${cloudFtCode}`
      : `FEW${cloudFtCode}`;

  const metarRaw = `METAR ${st.icao} ${dd}${hh}${mm}Z ${windStr} ${visMeters} ${skyCode} ${fmtT(tempInt)}/${fmtT(dewInt)} Q${qnh} NOSIG=`;
  const synopPress = String(Math.round((obs.pressureHpa % 1000) * 10)).padStart(4, '0');
  const synopTemp = `1${obs.temperatureC < 0 ? '1' : '0'}${String(Math.abs(Math.round(obs.temperatureC * 10))).padStart(3, '0')}`;
  const synopDew = `2${obs.dewPointC < 0 ? '1' : '0'}${String(Math.abs(Math.round(obs.dewPointC * 10))).padStart(3, '0')}`;
  const synopRaw = `AAXX ${dd}${hh}4 ${st.wmoId} 329${visMeters === '9999' ? '80' : '60'} ${Math.min(8, Math.round(obs.cloudCoverPercent / 12.5))}${formatDeg3(obs.windDirectionDeg).slice(0, 2)}${pad2(windKt)} ${synopTemp} ${synopDew} 4${synopPress} 333 58002=`;
  const nextDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const endHour = pad2(nextDate.getUTCHours());
  const nextDd = pad2(nextDate.getUTCDate());
  const tafRaw = `TAF ${st.icao} ${dd}${hh}00Z ${dd}${hh}/${nextDd}${endHour} ${windStr} ${visMeters} ${skyCode} TX${fmtT(tempInt + 3)}/${dd}13Z TN${fmtT(tempInt - 6)}/${nextDd}04Z TEMPO ${dd}${hh}/${nextDd}02 ${visMeters} ${obs.precipRateMmH > 0.5 ? 'SHRA' : 'BKN025'}=`;

  return {
    id: `LIVE-${st.id}`,
    stationId: st.icao,
    stationName: `${st.name} (${st.city}, ${st.country})`,
    timestamp: `${dd}${hh}${mm} UTC`,
    synopRaw,
    metarRaw,
    tafRaw,
    decoded: {
      wind: `${formatDeg3(obs.windDirectionDeg)}° (${obs.windCardinal}) at ${windKt} kt (${obs.windSpeedKmh} km/h)`,
      visibility: `${obs.visibilityKm.toFixed(1)} km (${visMeters === '9999' ? '≥10 km Unrestricted' : 'Reduced Horizontal Visibility'})`,
      weather: obs.conditionText,
      clouds: `${skyCode} (${obs.cloudCoverPercent}% total cover, ceiling ~${obs.cloudBaseMeters} m AGL)`,
      tempDew: `${obs.temperatureC.toFixed(1)}°C / ${obs.dewPointC.toFixed(1)}°C (RH ${obs.relativeHumidity}%)`,
      altimeter: `${obs.pressureHpa.toFixed(1)} hPa (${obs.pressureTendency.toUpperCase()})`,
      trend: 'NOSIG — Automated station synthesis active for current synoptic cycle',
    },
  };
}

export const StationBriefingExport: React.FC<StationBriefingExportProps> = ({
  station,
  unit,
  onBackToReports,
  embedded = false,
}) => {
  const allStations = MeteorologicalApiService.getStations();
  const [selectedStationId, setSelectedStationId] = useState(station.id);
  const [paperFormat, setPaperFormat] = useState<PaperFormat>('A4');
  const [densityMode, setDensityMode] = useState<DensityMode>('full');
  const [classification, setClassification] = useState<ClassificationLevel>('ROUTINE');
  const [forecasterName, setForecasterName] = useState('IMSS Duty Synoptic Desk · NMC');

  const [includeHourly, setIncludeHourly] = useState(true);
  const [includeUpperAir, setIncludeUpperAir] = useState(true);
  const [includeOutlook, setIncludeOutlook] = useState(true);
  const [includeAlerts, setIncludeAlerts] = useState(true);
  const [includeSignOff, setIncludeSignOff] = useState(true);

  useEffect(() => {
    setSelectedStationId(station.id);
  }, [station.id]);

  const targetStation = useMemo(
    () => MeteorologicalApiService.getStationById(selectedStationId) || station,
    [selectedStationId, station]
  );

  const obs = MeteorologicalApiService.getCurrentObservation(targetStation.id);
  const sounding = useMemo(
    () => MeteorologicalApiService.getSounding(targetStation.id),
    [targetStation.id, obs.timestamp]
  );
  const hourly = useMemo(
    () =>
      MeteorologicalApiService.getHourlyForecast(targetStation.id).slice(
        0,
        densityMode === 'compact' ? 6 : 12
      ),
    [targetStation.id, densityMode, obs.timestamp]
  );
  const daily = useMemo(
    () => MeteorologicalApiService.getDailyForecast(targetStation.id).slice(0, 5),
    [targetStation.id, obs.timestamp]
  );
  const alerts = MeteorologicalApiService.getAlerts().slice(0, 4);
  const wmoReport = useMemo(() => synthesizeWmoReport(targetStation), [targetStation, obs.timestamp]);

  const now = new Date();
  const dd = pad2(now.getUTCDate());
  const hh = pad2(now.getUTCHours());
  const mm = pad2(now.getUTCMinutes());
  const utcIssued = now.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const wmoRoutingHeader = `SMXX01 ${targetStation.icao} ${dd}${hh}${mm}`;
  const documentSerial = `WMO-${targetStation.icao}-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${hh}${mm}Z`;
  const regionalAssociation = getWmoRegionalAssociation(targetStation);

  const wetBulbC = computeWetBulbEstimate(obs.temperatureC, obs.relativeHumidity);
  const qfeHpa = Math.round((obs.pressureHpa - targetStation.elevationM * 0.112) * 10) / 10;
  const qnhInHg = (obs.pressureHpa * 0.02953).toFixed(2);
  const windKt = Math.round(obs.windSpeedKmh * 0.539957);
  const gustKt = Math.round(obs.windGustKmh * 0.539957);
  const dewSpreadC = (obs.temperatureC - obs.dewPointC).toFixed(1);

  const handlePrint = () => {
    window.print();
  };

  const handleExportCsv = () => {
    const lines: string[] = [
      'SECTION,KEY_OR_LEVEL,VALUE_1,VALUE_2,VALUE_3,VALUE_4,VALUE_5,VALUE_6',
      `WMO_HEADER,${wmoRoutingHeader},${targetStation.icao},${targetStation.wmoId},"${targetStation.city}, ${targetStation.country}",${targetStation.lat},${targetStation.lon},${targetStation.elevationM}m`,
      `SURFACE_OBS,Temp/Dew/RH,${obs.temperatureC.toFixed(1)}C,${obs.dewPointC.toFixed(1)}C,${wetBulbC.toFixed(1)}C,${obs.relativeHumidity}%,${obs.pressureHpa.toFixed(1)}hPa,${obs.windCardinal} ${obs.windSpeedKmh}kmh`,
      `UPPER_AIR_SUMMARY,CAPE/CIN/LI/KI/PWAT,${sounding.capeJkg}J/kg,${sounding.cinJkg}J/kg,${sounding.liftedIndexC}C,${sounding.kIndexC}C,${sounding.precipitableWaterMm}mm,${sounding.freezingLevelM}m`,
      ...sounding.levels.map(
        (lvl) =>
          `SOUNDING_LEVEL,${lvl.pressureHpa}hPa,${lvl.heightM}m,${lvl.tempC}C,${lvl.dewPointC}C,${(lvl.tempC - lvl.dewPointC).toFixed(1)}C,${formatDeg3(lvl.windDirectionDeg)}deg,${lvl.windSpeedKt}kt`
      ),
      ...hourly.map(
        (h) =>
          `HOURLY_FORECAST,${h.time},${h.tempC}C,${h.windDirection} ${h.windSpeedKmh}kmh,${h.pressureHpa}hPa,${h.humidity}%,${h.popPercent}%,${h.precipMm}mm`
      ),
      ...daily.map(
        (d) =>
          `FIVE_DAY_OUTLOOK,${d.date} (${d.dayName}),${d.tempMaxC}C/${d.tempMinC}C,${d.popPercent}%,${d.precipMm}mm,${d.windMaxKmh}kmh,${d.hazardRisk},"${d.condition}"`
      ),
    ];
    triggerTextDownload(
      `WMO_Station_Briefing_${targetStation.icao}_${now.toISOString().slice(0, 10)}.csv`,
      lines.join('\n'),
      'text/csv'
    );
  };

  const handleDownloadHtml = () => {
    const hourlySection = includeHourly
      ? `
      <section class="sec">
        <h2>3. High-Density Hourly Synoptic Meteogram (${hourly.length}-Hour Horizon)</h2>
        <table>
          <thead><tr><th>UTC</th><th>Temp</th><th>Condition</th><th>Wind Vector</th><th>QNH</th><th>RH</th><th>POP</th><th>Precip</th></tr></thead>
          <tbody>
            ${hourly
              .map(
                (h) =>
                  `<tr><td>${escapeHtml(h.time)}</td><td>${escapeHtml(formatTemp(h.tempC, unit))}</td><td>${escapeHtml(h.condition)}</td><td>${escapeHtml(h.windDirection)} ${escapeHtml(formatWind(h.windSpeedKmh, unit))}</td><td>${h.pressureHpa} hPa</td><td>${h.humidity}%</td><td>${h.popPercent}%</td><td>${h.precipMm.toFixed(1)} mm</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

    const upperAirLevels =
      densityMode === 'compact' ? sounding.levels.slice(0, 7) : sounding.levels;
    const upperAirSection = includeUpperAir
      ? `
      <section class="sec">
        <h2>4. Upper-Air Radiosonde Mandatory Levels &amp; Stability Summary</h2>
        <table>
          <thead><tr><th>CAPE</th><th>CIN</th><th>Lifted Index</th><th>K-Index</th><th>Total Totals</th><th>PWAT</th><th>LCL / LFC</th><th>0°C Level</th></tr></thead>
          <tbody><tr><td>${sounding.capeJkg} J/kg</td><td>${sounding.cinJkg} J/kg</td><td>${sounding.liftedIndexC.toFixed(1)}°C</td><td>${sounding.kIndexC}°C</td><td>${sounding.totalTotals}</td><td>${sounding.precipitableWaterMm} mm</td><td>${sounding.lclM} / ${sounding.lfcM} m</td><td>${sounding.freezingLevelM} m</td></tr></tbody>
        </table>
        <table style="margin-top:6px;">
          <thead><tr><th>Pressure (hPa)</th><th>Geopotential Ht (m)</th><th>Temp (°C)</th><th>Dew Point (°C)</th><th>Spread (°C)</th><th>Wind Dir (°)</th><th>Wind Speed (kt)</th></tr></thead>
          <tbody>
            ${upperAirLevels
              .map(
                (l) =>
                  `<tr><td>${l.pressureHpa}</td><td>${l.heightM}</td><td>${l.tempC.toFixed(1)}</td><td>${l.dewPointC.toFixed(1)}</td><td>${(l.tempC - l.dewPointC).toFixed(1)}</td><td>${formatDeg3(l.windDirectionDeg)}°</td><td>${l.windSpeedKt} kt</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

    const outlookSection = includeOutlook
      ? `
      <section class="sec">
        <h2>5. Five-Day Synoptic Forecast &amp; Active CAP Bulletins</h2>
        <table>
          <thead><tr><th>Date</th><th>Day</th><th>Condition</th><th>Max / Min</th><th>POP</th><th>Precip</th><th>Max Wind</th><th>Hazard Risk</th></tr></thead>
          <tbody>
            ${daily
              .map(
                (d) =>
                  `<tr><td>${escapeHtml(d.date)}</td><td>${escapeHtml(d.dayName)}</td><td>${escapeHtml(d.condition)}</td><td>${escapeHtml(formatTemp(d.tempMaxC, unit))} / ${escapeHtml(formatTemp(d.tempMinC, unit))}</td><td>${d.popPercent}%</td><td>${d.precipMm.toFixed(1)} mm</td><td>${escapeHtml(formatWind(d.windMaxKmh, unit))}</td><td>${escapeHtml(d.hazardRisk)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>WMO Briefing ${escapeHtml(targetStation.icao)} (${escapeHtml(documentSerial)})</title>
<style>
  @page { size: ${paperFormat === 'A4' ? 'A4 portrait' : 'letter portrait'}; margin: 11mm; }
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 18px auto; max-width: 960px; font-size: 11px; line-height: 1.35; }
  .wmo-banner { border: 2px solid #0f172a; padding: 10px 12px; margin-bottom: 10px; }
  .wmo-top { display: flex; justify-content: space-between; font-family: ui-monospace, monospace; font-size: 10px; border-bottom: 1px solid #cbd5e1; padding-bottom: 5px; margin-bottom: 6px; font-weight: 700; }
  .hdr { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  h1 { font-size: 18px; margin: 2px 0; }
  h2 { font-size: 11px; font-family: ui-monospace, monospace; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1.5px solid #0f172a; padding-bottom: 2px; margin: 12px 0 6px; }
  .stamp { border: 1.5px solid #0f172a; padding: 3px 8px; font-family: ui-monospace, monospace; font-weight: 700; font-size: 10px; display: inline-block; }
  table { width: 100%; border-collapse: collapse; font-family: ui-monospace, monospace; font-size: 10px; }
  th, td { border: 1px solid #94a3b8; padding: 4px 6px; text-align: left; }
  th { background: #f1f5f9; font-size: 9px; text-transform: uppercase; }
  pre { background: #f8fafc; border: 1px solid #94a3b8; padding: 5px 8px; font-family: ui-monospace, monospace; font-size: 10px; white-space: pre-wrap; margin: 4px 0; }
  .sec { break-inside: avoid; page-break-inside: avoid; }
  footer { border-top: 2px solid #0f172a; margin-top: 14px; padding-top: 8px; display: flex; justify-content: space-between; font-family: ui-monospace, monospace; font-size: 10px; }
</style>
</head>
<body>
  <div class="wmo-banner">
    <div class="wmo-top">
      <span>WORLD METEOROLOGICAL ORGANIZATION · GTS HEADER: ${escapeHtml(wmoRoutingHeader)}</span>
      <span>${escapeHtml(regionalAssociation)} · WMO INDEX ${escapeHtml(targetStation.wmoId)} · ICAO ${escapeHtml(targetStation.icao)}</span>
    </div>
    <div class="hdr">
      <div>
        <h1>${escapeHtml(targetStation.name)} (${escapeHtml(targetStation.icao)})</h1>
        <div style="font-family:ui-monospace,monospace;font-size:10px;color:#334155;">${escapeHtml(targetStation.city)}, ${escapeHtml(targetStation.country)} · WGS-84 ${targetStation.lat.toFixed(4)}°, ${targetStation.lon.toFixed(4)}° · Elev ${targetStation.elevationM} m AMSL · ${escapeHtml(targetStation.radarBand)}</div>
      </div>
      <div style="text-align:right;font-family:ui-monospace,monospace;">
        <div class="stamp">${escapeHtml(classification)}</div>
        <div style="font-size:10px;margin-top:4px;">Issued: ${escapeHtml(utcIssued)}</div>
        <div style="font-size:10px;color:#475569;">Serial: ${escapeHtml(documentSerial)}</div>
      </div>
    </div>
  </div>
  <section class="sec">
    <h2>1. High-Density Surface Synoptic &amp; Air-Quality Summary</h2>
    <table>
      <thead><tr><th>Dry / Wet Bulb</th><th>Dew Pt / Spread</th><th>RH %</th><th>QNH / QFE</th><th>Tendency</th><th>Wind (kt / speed)</th><th>Vis / Cloud Base</th><th>Precip 24h / AQI</th></tr></thead>
      <tbody><tr><td>${obs.temperatureC.toFixed(1)}° / ${wetBulbC.toFixed(1)}°C</td><td>${obs.dewPointC.toFixed(1)}°C (${dewSpreadC}°)</td><td>${obs.relativeHumidity}%</td><td>${obs.pressureHpa.toFixed(1)} / ${qfeHpa.toFixed(1)} hPa</td><td>${escapeHtml(obs.pressureTendency.toUpperCase())}</td><td>${formatDeg3(obs.windDirectionDeg)}° ${windKt}G${gustKt}kt</td><td>${obs.visibilityKm.toFixed(1)}km / ${obs.cloudBaseMeters}m</td><td>${obs.precipAccum24hMm.toFixed(1)}mm / AQI ${obs.aqi.index}</td></tr></tbody>
    </table>
  </section>
  <section class="sec">
    <h2>2. Official WMO FM-12 SYNOP, ICAO FM-15 METAR &amp; FM-51 TAF</h2>
    <pre><strong>SYNOP:</strong> ${escapeHtml(wmoReport.synopRaw)}</pre>
    <pre><strong>METAR:</strong> ${escapeHtml(wmoReport.metarRaw)}</pre>
    <pre><strong>TAF:</strong>   ${escapeHtml(wmoReport.tafRaw)}</pre>
  </section>
  ${hourlySection}
  ${upperAirSection}
  ${outlookSection}
  ${includeSignOff ? `<footer><div><strong>Authorized Desk:</strong> ${escapeHtml(forecasterName)} · WMO ${escapeHtml(targetStation.wmoId)}</div><div>Document ${escapeHtml(documentSerial)} · ${escapeHtml(utcIssued)}</div></footer>` : ''}
</body>
</html>`;

    triggerTextDownload(
      `WMO_Briefing_${targetStation.icao}_${now.toISOString().slice(0, 10)}.html`,
      html,
      'text/html'
    );
  };

  const displayedLevels =
    densityMode === 'compact' ? sounding.levels.slice(0, 7) : sounding.levels;

  return (
    <div
      className={
        embedded
          ? 'space-y-5'
          : 'flex-1 bg-[#070b14] print:bg-white overflow-y-auto print:overflow-visible p-5 print:p-0 text-slate-200 print:text-slate-900 space-y-5'
      }
    >
      {/* Dynamic @page size directive matching user PaperFormat selection */}
      <style>{`@media print { @page { size: ${paperFormat === 'A4' ? 'A4 portrait' : 'letter portrait'}; margin: 10mm; } }`}</style>

      {/* ── SCREEN-ONLY PRINT CONFIGURATION & EXPORT TOOLBAR ── */}
      <div className="no-print bg-[#0b1324] border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            {onBackToReports && (
              <button
                type="button"
                onClick={onBackToReports}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-mono flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>GTS Console</span>
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight flex items-center gap-2">
                <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>Official WMO Station Briefing Export View</span>
              </h2>
              <p className="text-xs text-slate-400 font-mono truncate tabular-nums">
                Print-Optimized High-Density Dossier · GTS Header {wmoRoutingHeader} · {regionalAssociation}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-semibold px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 font-mono text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export HTML</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-300 font-mono text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Summary CSV</span>
            </button>
          </div>
        </div>

        {/* Options Matrix */}
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="text-[10px] text-slate-400 uppercase">Station:</span>
              <select
                value={selectedStationId}
                onChange={(e) => setSelectedStationId(e.target.value)}
                className="bg-[#060a14] border border-slate-700 rounded px-2.5 py-1 text-white outline-none focus:border-cyan-500"
              >
                {allStations.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.icao} · {st.city} (WMO {st.wmoId})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="text-[10px] text-slate-400 uppercase">Class:</span>
              <select
                value={classification}
                onChange={(e) => setClassification(e.target.value as ClassificationLevel)}
                className="bg-[#060a14] border border-slate-700 rounded px-2 py-1 text-cyan-300 outline-none focus:border-cyan-500"
              >
                <option value="ROUTINE">ROUTINE</option>
                <option value="AVIATION ADVISORY">AVIATION ADVISORY</option>
                <option value="SEVERE WEATHER BRIEFING">SEVERE WEATHER BRIEFING</option>
                <option value="SYNOPTIC ARCHIVE">SYNOPTIC ARCHIVE</option>
              </select>
            </label>

            <div className="flex items-center bg-[#060a14] border border-slate-800 rounded p-0.5">
              {(['A4', 'letter'] as const).map((pf) => (
                <button
                  key={pf}
                  type="button"
                  onClick={() => setPaperFormat(pf)}
                  className={`px-2 py-0.5 rounded text-[11px] transition-colors whitespace-nowrap ${
                    paperFormat === pf
                      ? 'bg-cyan-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {pf === 'A4' ? 'A4' : 'US Letter'}
                </button>
              ))}
            </div>

            <div className="flex items-center bg-[#060a14] border border-slate-800 rounded p-0.5">
              {(['full', 'compact'] as const).map((dm) => (
                <button
                  key={dm}
                  type="button"
                  onClick={() => setDensityMode(dm)}
                  className={`px-2 py-0.5 rounded text-[11px] capitalize transition-colors whitespace-nowrap ${
                    densityMode === dm
                      ? 'bg-slate-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {dm === 'full' ? 'Full Dossier' : 'Compact 1-Pg'}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={forecasterName}
              onChange={(e) => setForecasterName(e.target.value)}
              aria-label="Duty Forecaster Desk"
              className="bg-[#060a14] border border-slate-700 rounded px-2.5 py-1 text-slate-100 outline-none focus:border-cyan-500 w-full sm:w-52"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeHourly}
                onChange={(e) => setIncludeHourly(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Hourly Matrix</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeUpperAir}
                onChange={(e) => setIncludeUpperAir(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Upper-Air Levels</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeOutlook}
                onChange={(e) => setIncludeOutlook(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>5-Day Outlook</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeAlerts}
                onChange={(e) => setIncludeAlerts(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>CAP Warnings</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeSignOff}
                onChange={(e) => setIncludeSignOff(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Duty Sign-Off</span>
            </label>
          </div>
        </div>
      </div>

      {/* ── PRINT-OPTIMIZED OFFICIAL WMO WHITE-PAPER DOSSIER ── */}
      <article className="print-briefing-sheet bg-white text-slate-900 border border-slate-300 max-w-5xl mx-auto p-3.5 sm:p-8 print:p-0 space-y-4 font-sans">
        {/* Official WMO GTS Masthead */}
        <header className="border-2 border-slate-900 p-3.5 space-y-2.5 print-avoid-break">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-2 text-[10px] font-mono font-bold tracking-wider uppercase text-slate-700 tabular-nums">
            <span>
              WORLD METEOROLOGICAL ORGANIZATION · GTS TELECOM HEADER: {wmoRoutingHeader}
            </span>
            <span>
              {regionalAssociation} · WMO BLOCK/INDEX {targetStation.wmoId} · ICAO {targetStation.icao}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-slate-600 font-semibold">
                IMSS WeatherNow Enterprise · ICAO Annex 3 &amp; WMO-No. 306 Station Briefing
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
                {targetStation.name} ({targetStation.icao})
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-700 mt-1 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-slate-700" />
                  {targetStation.city}, {targetStation.country}
                </span>
                <span>
                  WGS-84 {targetStation.lat.toFixed(4)}°, {targetStation.lon.toFixed(4)}°
                </span>
                <span>Elev {targetStation.elevationM} m AMSL</span>
                <span>{targetStation.radarBand}</span>
                <span>{targetStation.radarModel}</span>
              </div>
            </div>

            <div className="sm:text-right shrink-0 font-mono space-y-1 tabular-nums">
              <div className="inline-block border-2 border-slate-900 px-2.5 py-0.5 text-[11px] font-bold tracking-wider uppercase text-slate-900">
                {classification}
              </div>
              <div className="text-[10px] text-slate-700 flex items-center sm:justify-end gap-1">
                <Clock className="w-3 h-3" />
                <span>Issued: {utcIssued}</span>
              </div>
              <div className="text-[10px] text-slate-600">
                Serial: {documentSerial} · Format: {paperFormat}
              </div>
            </div>
          </div>
        </header>

        {/* Section 1: High-Density Surface Synoptic & Air-Quality Telemetry Matrix */}
        <section className="space-y-1.5 print-avoid-break">
          <h2 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-900 border-b border-slate-900 pb-0.5">
            1. High-Density Surface Synoptic, Barometric &amp; Air-Quality Summary
          </h2>
          <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[540px] border-collapse text-[10px] font-mono tabular-nums border border-slate-400">
            <thead className="bg-slate-100 text-slate-800 uppercase">
              <tr>
                <th className="px-2 py-1 text-left border border-slate-400">Dry / Feels</th>
                <th className="px-2 py-1 text-left border border-slate-400">Dew / Wet-Bulb</th>
                <th className="px-2 py-1 text-left border border-slate-400">RH %</th>
                <th className="px-2 py-1 text-left border border-slate-400">QNH (Sea-Lvl)</th>
                <th className="px-2 py-1 text-left border border-slate-400">QFE / Tendency</th>
                <th className="px-2 py-1 text-left border border-slate-400">Wind &amp; Gust</th>
              </tr>
            </thead>
            <tbody>
              <tr className="text-slate-900 font-semibold">
                <td className="px-2 py-1 border border-slate-400">
                  {formatTemp(obs.temperatureC, unit)} / {formatTemp(obs.feelsLikeC, unit)}
                </td>
                <td className="px-2 py-1 border border-slate-400">
                  {formatTemp(obs.dewPointC, unit)} / {formatTemp(wetBulbC, unit)} (Δ{dewSpreadC}°)
                </td>
                <td className="px-2 py-1 border border-slate-400">{obs.relativeHumidity}%</td>
                <td className="px-2 py-1 border border-slate-400">
                  {obs.pressureHpa.toFixed(1)} hPa ({qnhInHg} inHg)
                </td>
                <td className="px-2 py-1 border border-slate-400">
                  {qfeHpa.toFixed(1)} hPa · {obs.pressureTendency.toUpperCase()}
                </td>
                <td className="px-2 py-1 border border-slate-400">
                  {formatDeg3(obs.windDirectionDeg)}° ({obs.windCardinal}) · {windKt}G{gustKt} kt (
                  {formatWind(obs.windSpeedKmh, unit)})
                </td>
              </tr>
            </tbody>
            <thead className="bg-slate-100 text-slate-800 uppercase">
              <tr>
                <th className="px-2 py-1 text-left border border-slate-400">Visibility</th>
                <th className="px-2 py-1 text-left border border-slate-400">Cloud Cover / Base</th>
                <th className="px-2 py-1 text-left border border-slate-400">Precip Rate / 24h</th>
                <th className="px-2 py-1 text-left border border-slate-400">Solar Flux / UV</th>
                <th className="px-2 py-1 text-left border border-slate-400">AQI / Particulates</th>
                <th className="px-2 py-1 text-left border border-slate-400">Present Weather</th>
              </tr>
            </thead>
            <tbody>
              <tr className="text-slate-900">
                <td className="px-2 py-1 border border-slate-400 font-semibold">
                  {obs.visibilityKm.toFixed(1)} km
                </td>
                <td className="px-2 py-1 border border-slate-400">
                  {obs.cloudCoverPercent}% · {obs.cloudBaseMeters} m AGL
                </td>
                <td className="px-2 py-1 border border-slate-400">
                  {obs.precipRateMmH.toFixed(1)} mm/h · {obs.precipAccum24hMm.toFixed(1)} mm/24h
                </td>
                <td className="px-2 py-1 border border-slate-400">
                  {obs.solarRadiationWm2} W/m² · UV {obs.uvIndex}
                </td>
                <td className="px-2 py-1 border border-slate-400">
                  AQI {obs.aqi.index} ({obs.aqi.category}) · PM2.5 {obs.aqi.pm25}
                </td>
                <td className="px-2 py-1 border border-slate-400 font-sans font-semibold">
                  {obs.conditionText}
                </td>
              </tr>
            </tbody>
          </table>
          </div>
        </section>

        {/* Section 2: Encoded WMO / ICAO Bulletins & Decoded Parameters */}
        <section className="space-y-1.5 print-avoid-break">
          <h2 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-900 border-b border-slate-900 pb-0.5">
            2. Official WMO FM-12 SYNOP, ICAO FM-15 METAR &amp; FM-51 TAF Bulletins
          </h2>
          <div className="space-y-1 font-mono text-[10px]">
            <div className="bg-slate-50 border border-slate-400 px-2.5 py-1.5">
              <span className="font-bold text-slate-800 mr-2">FM-12 SYNOP:</span>
              <span className="text-slate-900 break-all">{wmoReport.synopRaw}</span>
            </div>
            <div className="bg-slate-50 border border-slate-400 px-2.5 py-1.5">
              <span className="font-bold text-slate-800 mr-2">FM-15 METAR:</span>
              <span className="text-slate-900 break-all">{wmoReport.metarRaw}</span>
            </div>
            <div className="bg-slate-50 border border-slate-400 px-2.5 py-1.5">
              <span className="font-bold text-slate-800 mr-2">FM-51 TAF:</span>
              <span className="text-slate-900 break-all">{wmoReport.tafRaw}</span>
            </div>
          </div>

          <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[500px] border-collapse text-[10px] font-mono tabular-nums border border-slate-400">
            <tbody>
              <tr>
                <th className="bg-slate-100 text-left px-2 py-1 border border-slate-400 w-36 uppercase text-slate-700">
                  Wind &amp; Vis
                </th>
                <td className="px-2 py-1 border border-slate-400">
                  {wmoReport.decoded.wind} · {wmoReport.decoded.visibility}
                </td>
                <th className="bg-slate-100 text-left px-2 py-1 border border-slate-400 w-36 uppercase text-slate-700">
                  Sky &amp; QNH
                </th>
                <td className="px-2 py-1 border border-slate-400">
                  {wmoReport.decoded.clouds} · {wmoReport.decoded.altimeter}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-100 text-left px-2 py-1 border border-slate-400 uppercase text-slate-700">
                  Weather / Temp
                </th>
                <td className="px-2 py-1 border border-slate-400">
                  {wmoReport.decoded.weather} · {wmoReport.decoded.tempDew}
                </td>
                <th className="bg-slate-100 text-left px-2 py-1 border border-slate-400 uppercase text-slate-700">
                  Trend Group
                </th>
                <td className="px-2 py-1 border border-slate-400">{wmoReport.decoded.trend}</td>
              </tr>
            </tbody>
          </table>
          </div>
        </section>

        {/* Section 3: High-Density Hourly Synoptic Meteogram Table */}
        {includeHourly && (
          <section className="space-y-1.5 print-avoid-break">
            <h2 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-900 border-b border-slate-900 pb-0.5">
              3. Hourly Synoptic Guidance Matrix ({hourly.length}-Hour Operational Window)
            </h2>
            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[600px] border-collapse text-[10px] font-mono tabular-nums border border-slate-400">
              <thead className="bg-slate-100 text-slate-800 uppercase">
                <tr>
                  <th className="px-2 py-1 text-left border border-slate-400">Time (UTC)</th>
                  <th className="px-2 py-1 text-left border border-slate-400">Temp</th>
                  <th className="px-2 py-1 text-left border border-slate-400">Wind Vector</th>
                  <th className="px-2 py-1 text-left border border-slate-400">QNH</th>
                  <th className="px-2 py-1 text-left border border-slate-400">RH</th>
                  <th className="px-2 py-1 text-left border border-slate-400">POP</th>
                  <th className="px-2 py-1 text-left border border-slate-400">Precip</th>
                  <th className="px-2 py-1 text-left border border-slate-400">Condition</th>
                </tr>
              </thead>
              <tbody>
                {hourly.map((row) => (
                  <tr key={row.time} className="text-slate-900">
                    <td className="px-2 py-0.5 border border-slate-400 font-bold">{row.time}</td>
                    <td className="px-2 py-0.5 border border-slate-400">
                      {formatTemp(row.tempC, unit)}
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400">
                      {row.windDirection} {formatWind(row.windSpeedKmh, unit)}
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400">{row.pressureHpa} hPa</td>
                    <td className="px-2 py-0.5 border border-slate-400">{row.humidity}%</td>
                    <td className="px-2 py-0.5 border border-slate-400">{row.popPercent}%</td>
                    <td className="px-2 py-0.5 border border-slate-400">
                      {row.precipMm.toFixed(1)} mm
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400 font-sans">
                      {row.condition}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        )}

        {/* Section 4: Upper-Air Radiosonde Mandatory Levels & Convective Stability Table */}
        {includeUpperAir && (
          <section className="space-y-1.5 print-avoid-break">
            <h2 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-900 border-b border-slate-900 pb-0.5">
              4. Upper-Air Radiosonde Profile &amp; Convective Stability Indices
            </h2>
            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[580px] border-collapse text-[10px] font-mono tabular-nums border border-slate-400">
              <thead className="bg-slate-100 text-slate-800 uppercase">
                <tr>
                  <th className="px-2 py-1 text-left border border-slate-400">SBCAPE</th>
                  <th className="px-2 py-1 text-left border border-slate-400">CIN</th>
                  <th className="px-2 py-1 text-left border border-slate-400">Lifted Index</th>
                  <th className="px-2 py-1 text-left border border-slate-400">K-Index</th>
                  <th className="px-2 py-1 text-left border border-slate-400">Total Totals</th>
                  <th className="px-2 py-1 text-left border border-slate-400">PWAT</th>
                  <th className="px-2 py-1 text-left border border-slate-400">LCL / LFC</th>
                  <th className="px-2 py-1 text-left border border-slate-400">0°C Level</th>
                </tr>
              </thead>
              <tbody>
                <tr className="font-semibold text-slate-900">
                  <td className="px-2 py-1 border border-slate-400">{sounding.capeJkg} J/kg</td>
                  <td className="px-2 py-1 border border-slate-400">{sounding.cinJkg} J/kg</td>
                  <td className="px-2 py-1 border border-slate-400">
                    {sounding.liftedIndexC.toFixed(1)}°C
                  </td>
                  <td className="px-2 py-1 border border-slate-400">{sounding.kIndexC}°C</td>
                  <td className="px-2 py-1 border border-slate-400">{sounding.totalTotals}</td>
                  <td className="px-2 py-1 border border-slate-400">
                    {sounding.precipitableWaterMm} mm
                  </td>
                  <td className="px-2 py-1 border border-slate-400">
                    {sounding.lclM} / {sounding.lfcM} m
                  </td>
                  <td className="px-2 py-1 border border-slate-400">
                    {sounding.freezingLevelM} m MSL
                  </td>
                </tr>
              </tbody>
            </table>
            </div>

            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[540px] border-collapse text-[10px] font-mono tabular-nums border border-slate-400">
              <thead className="bg-slate-100 text-slate-800 uppercase">
                <tr>
                  <th className="px-2 py-0.5 text-left border border-slate-400">Level (hPa)</th>
                  <th className="px-2 py-0.5 text-left border border-slate-400">Height (m)</th>
                  <th className="px-2 py-0.5 text-left border border-slate-400">Temp</th>
                  <th className="px-2 py-0.5 text-left border border-slate-400">Dew Point</th>
                  <th className="px-2 py-0.5 text-left border border-slate-400">Spread</th>
                  <th className="px-2 py-0.5 text-left border border-slate-400">Wind Dir</th>
                  <th className="px-2 py-0.5 text-left border border-slate-400">Wind Speed</th>
                </tr>
              </thead>
              <tbody>
                {displayedLevels.map((lvl) => (
                  <tr key={lvl.pressureHpa} className="text-slate-900">
                    <td className="px-2 py-0.5 border border-slate-400 font-bold">
                      {lvl.pressureHpa} hPa
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400">{lvl.heightM} m</td>
                    <td className="px-2 py-0.5 border border-slate-400">
                      {formatTemp(lvl.tempC, unit)}
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400">
                      {formatTemp(lvl.dewPointC, unit)}
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400">
                      {(lvl.tempC - lvl.dewPointC).toFixed(1)}°C
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400">
                      {formatDeg3(lvl.windDirectionDeg)}°
                    </td>
                    <td className="px-2 py-0.5 border border-slate-400">{lvl.windSpeedKt} kt</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        )}

        {/* Section 5: 5-Day Outlook & Active CAP Bulletins */}
        {(includeOutlook || includeAlerts) && (
          <section className="space-y-2 print-avoid-break">
            {includeOutlook && (
              <div className="space-y-1.5">
                <h2 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-900 border-b border-slate-900 pb-0.5">
                  5. Five-Day Station Synoptic Guidance
                </h2>
                <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full min-w-[580px] border-collapse text-[10px] font-mono tabular-nums border border-slate-400">
                  <thead className="bg-slate-100 text-slate-800 uppercase">
                    <tr>
                      <th className="px-2 py-1 text-left border border-slate-400">Day / Date</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Condition</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Max / Min</th>
                      <th className="px-2 py-1 text-left border border-slate-400">POP</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Precip</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Max Wind</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Hazard Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.map((d) => (
                      <tr key={d.date} className="text-slate-900">
                        <td className="px-2 py-0.5 border border-slate-400 font-bold">
                          {d.dayName} ({d.date})
                        </td>
                        <td className="px-2 py-0.5 border border-slate-400 font-sans">
                          {d.condition}
                        </td>
                        <td className="px-2 py-0.5 border border-slate-400">
                          {formatTemp(d.tempMaxC, unit)} / {formatTemp(d.tempMinC, unit)}
                        </td>
                        <td className="px-2 py-0.5 border border-slate-400">{d.popPercent}%</td>
                        <td className="px-2 py-0.5 border border-slate-400">
                          {d.precipMm.toFixed(1)} mm
                        </td>
                        <td className="px-2 py-0.5 border border-slate-400">
                          {formatWind(d.windMaxKmh, unit)}
                        </td>
                        <td className="px-2 py-0.5 border border-slate-400 font-bold">
                          {d.hazardRisk}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            {includeAlerts && alerts.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <h2 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-900 border-b border-slate-900 pb-0.5">
                  {includeOutlook ? '6.' : '5.'} Active WMO CAP Multi-Hazard Bulletins
                </h2>
                <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full min-w-[520px] border-collapse text-[10px] font-mono tabular-nums border border-slate-400">
                  <thead className="bg-slate-100 text-slate-800 uppercase">
                    <tr>
                      <th className="px-2 py-1 text-left border border-slate-400">CAP ID</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Severity / Event</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Affected Corridor</th>
                      <th className="px-2 py-1 text-left border border-slate-400">Headline</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.map((al) => (
                      <tr key={al.id} className="text-slate-900">
                        <td className="px-2 py-0.5 border border-slate-400 font-bold">{al.id}</td>
                        <td className="px-2 py-0.5 border border-slate-400 font-bold">
                          {al.severity.toUpperCase()} · {al.event}
                        </td>
                        <td className="px-2 py-0.5 border border-slate-400 font-sans">
                          {al.areaDesc}
                        </td>
                        <td className="px-2 py-0.5 border border-slate-400 font-sans">
                          {al.headline}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Official Duty Sign-Off Footer */}
        {includeSignOff && (
          <footer className="border-t-2 border-slate-900 pt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] font-mono text-slate-700 print-avoid-break tabular-nums">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-900 shrink-0" />
              <div>
                <span className="font-bold text-slate-900">Authorized Issuing Desk:</span>{' '}
                {forecasterName} · WMO {targetStation.wmoId} · {wmoRoutingHeader}
              </div>
            </div>
            <div className="sm:text-right">
              Issued {utcIssued} · Document {documentSerial}
            </div>
          </footer>
        )}
      </article>
    </div>
  );
};
