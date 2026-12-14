import React, { useState, useEffect } from 'react';
import { 
  Activity, AlertTriangle, ShieldAlert, Send, MapPin, 
  CheckCircle2, Filter, Volume2, Route
} from 'lucide-react';
import { WeatherStation, EarlyWarningAlert } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { EvacuationRiskPlanner } from './EvacuationRiskPlanner';
import { Lightning24hTrendChart } from './Lightning24hTrendChart';
import { escapeXml, sanitizeTextInput } from '../utils/htmlEscape';

interface EarlyWarningsProps {
  station: WeatherStation;
}

export const EarlyWarnings: React.FC<EarlyWarningsProps> = ({ station }) => {
  const [alerts, setAlerts] = useState<EarlyWarningAlert[]>(() => MeteorologicalApiService.getAlerts());
  const [selectedSeverity, setSelectedSeverity] = useState<string>('ALL');
  const [selectedAlert, setSelectedAlert] = useState<EarlyWarningAlert | null>(alerts[0] || null);
  const [workspaceTab, setWorkspaceTab] = useState<'all' | 'evacuation' | 'bulletins'>('all');
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState(false);
  const observation = MeteorologicalApiService.getCurrentObservation(station.id);

  // New Alert Dispatch form state
  const [newEvent, setNewEvent] = useState<'Severe Thunderstorm' | 'Tropical Cyclone' | 'Flash Flood' | 'Extreme Heat' | 'Aviation Wind Shear'>('Severe Thunderstorm');
  const [newSeverity, setNewSeverity] = useState<'Emergency' | 'Warning' | 'Watch' | 'Advisory'>('Warning');
  const [newHeadline, setNewHeadline] = useState('');
  const [newArea, setNewArea] = useState(`${station.city} Metropolitan & Surroundings`);
  const [newInstruction, setNewInstruction] = useState('Seek immediate shelter indoors away from windows.');

  useEffect(() => {
    setNewArea(`${station.city} Metropolitan & Surroundings`);
  }, [station.id, station.city]);

  const filteredAlerts = alerts.filter((a) => {
    if (selectedSeverity === 'ALL') return true;
    return a.severity.toUpperCase() === selectedSeverity;
  });

  const handleCreateAlert = (e: React.FormEvent) => {
    e.preventDefault();
    const safeHeadline = sanitizeTextInput(newHeadline, 240);
    if (!safeHeadline) return;

    const created: EarlyWarningAlert = {
      id: `ALERT-${Date.now().toString().slice(-4)}`,
      sender: `National Meteorological Agency — ${station.icao} Command`,
      headline: safeHeadline,
      event: newEvent,
      severity: newSeverity,
      urgency: 'Immediate',
      certainty: 'Observed',
      areaDesc: sanitizeTextInput(newArea, 180) || `${station.city} Metropolitan & Surroundings`,
      polygon: [
        [station.lat, station.lon],
        [station.lat + 0.1, station.lon + 0.1],
        [station.lat - 0.1, station.lon + 0.1],
        [station.lat, station.lon],
      ],
      effective: new Date().toISOString(),
      expires: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
      instruction: sanitizeTextInput(newInstruction, 500) || 'Seek immediate shelter indoors away from windows.',
      affectedPopulation: 250000,
      dispatchedChannels: ['CAP-XML', 'Siren Grid', 'Cell Broadcast SMS'],
    };

    const updated = MeteorologicalApiService.dispatchEmergencyAlert(created);
    setAlerts(MeteorologicalApiService.getAlerts());
    setSelectedAlert(updated);
    setIsDispatchModalOpen(false);
    setDispatchSuccess(true);
    setNewHeadline('');
    setTimeout(() => setDispatchSuccess(false), 5000);
  };

  const handleAttachRoutesToAlert = (alertId: string, routeDirective: string) => {
    setAlerts((prev) =>
      prev.map((a) => {
        if (a.id !== alertId) return a;
        const base = a.instruction.split('\n\n[AUTOMATED EVACUATION DIRECTIVE')[0];
        const nextAlert = {
          ...a,
          instruction: `${base}\n\n${routeDirective}`,
          dispatchedChannels: a.dispatchedChannels.includes('Civil Evacuation Routing')
            ? a.dispatchedChannels
            : [...a.dispatchedChannels, 'Civil Evacuation Routing'],
        };
        if (selectedAlert?.id === alertId) {
          setSelectedAlert(nextAlert);
        }
        return nextAlert;
      })
    );
  };

  const activeAlertForPlanner = selectedAlert || filteredAlerts[0] || alerts[0];

  return (
    <div className="flex-1 bg-[#070b14] overflow-y-auto p-3.5 sm:p-5 text-slate-200 space-y-5 sm:space-y-6">
      
      {/* ── TOP HEADER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0" />
              <span>Multi-Hazard Early Warnings & Emergency Bulletins</span>
            </h2>
            <span className="text-[10px] sm:text-xs font-mono bg-rose-950 text-rose-400 border border-rose-800/80 px-2 py-0.5 rounded">
              ASSESSMENT CENTER
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Common Alerting Protocol (CAP v1.2) Engine · Multi-Channel Siren & Civil Protection Gateway
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsDispatchModalOpen(true)}
          className="self-start sm:self-auto flex items-center gap-1.5 bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs px-3.5 py-2 rounded-lg transition-colors shadow-lg shadow-rose-900/30 whitespace-nowrap shrink-0"
        >
          <Volume2 className="w-4 h-4" />
          Dispatch Warning Bulletin
        </button>
      </div>

      {/* Success banner */}
      {dispatchSuccess && (
        <div className="bg-emerald-950/80 border border-emerald-500/80 p-3 rounded-lg flex items-center gap-2 text-emerald-200 text-xs font-mono">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          Emergency Bulletin successfully broadcasted via CAP-XML, Cellular Tower SMS, and Acoustic Siren Grid.
        </div>
      )}

      {/* Severity Filter & Module View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="text-slate-400 mr-1 flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" /> FILTER:
          </span>
          {['ALL', 'EMERGENCY', 'WARNING', 'WATCH', 'ADVISORY'].map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSelectedSeverity(sev)}
              className={`px-2.5 sm:px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                selectedSeverity === sev
                  ? 'bg-cyan-600 text-white font-bold'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>

        <div className="flex items-center bg-[#0b1324] border border-slate-800 p-1 rounded-lg overflow-x-auto max-w-full scrollbar-none">
          {(
            [
              { id: 'all', label: 'Combined Operations' },
              { id: 'evacuation', label: 'Evacuation & Risk Map' },
              { id: 'bulletins', label: 'CAP Bulletins' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setWorkspaceTab(tab.id)}
              className={`px-2.5 sm:px-3 py-1 rounded transition-colors whitespace-nowrap shrink-0 text-xs ${
                workspaceTab === tab.id
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── AUTOMATED EVACUATION ROUTE PLANNING & POPULATION RISK MAPPING ── */}
      {(workspaceTab === 'all' || workspaceTab === 'evacuation') && activeAlertForPlanner && (
        <div className="space-y-2.5">
          {workspaceTab === 'evacuation' && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono bg-[#0b1324] border border-slate-800 rounded-lg p-2.5">
              <span className="text-slate-400 flex items-center gap-1.5 mr-1">
                <Route className="w-3.5 h-3.5 text-cyan-400" />
                Active Hazard Scenario:
              </span>
              {filteredAlerts.map((al) => (
                <button
                  key={`scen-${al.id}`}
                  type="button"
                  onClick={() => setSelectedAlert(al)}
                  className={`px-2.5 py-1 rounded border transition-colors whitespace-nowrap shrink-0 ${
                    activeAlertForPlanner.id === al.id
                      ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200 font-semibold'
                      : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {al.id} · {al.event} ({al.severity})
                </button>
              ))}
            </div>
          )}
          <EvacuationRiskPlanner
            alert={activeAlertForPlanner}
            station={station}
            onAttachRoutesToAlert={handleAttachRoutesToAlert}
          />
        </div>
      )}

      {/* ── REAL-TIME RIVER BASIN DISCHARGE & FLOOD STAGE MONITORING ── */}
      {(workspaceTab === 'all' || workspaceTab === 'bulletins') && (
        <>
      <div className="bg-[#0b1324] border border-cyan-500/50 p-4 rounded-xl space-y-3 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
              Real-Time River Basin Discharge & Flood Stage Telemetry
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-amber-400 font-mono bg-amber-950/60 border border-amber-800 px-2 py-0.5 rounded self-start sm:self-auto">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>1 Threshold Breach Active</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
          {[
            {
              basin: 'Awash River Gorge (Melka Wakena)',
              level: '6.15 m',
              floodStage: '5.50 m',
              discharge: '890 m³/s',
              status: 'CRITICAL BREACH (+0.65m)',
              statusColor: 'text-rose-400 bg-rose-950/50 border-rose-800',
            },
            {
              basin: 'Blue Nile / Abay (Bahir Dar Station)',
              level: '4.82 m',
              floodStage: '5.00 m',
              discharge: '1,420 m³/s',
              status: 'Normal (Rising)',
              statusColor: 'text-cyan-300 bg-cyan-950/50 border-cyan-800',
            },
            {
              basin: 'Omo River Valley (Kindo Basin)',
              level: '3.42 m',
              floodStage: '4.20 m',
              discharge: '620 m³/s',
              status: 'Advisory Stage',
              statusColor: 'text-amber-300 bg-amber-950/50 border-amber-800',
            },
            {
              basin: 'Tekeze River Canyon',
              level: '2.91 m',
              floodStage: '4.00 m',
              discharge: '310 m³/s',
              status: 'Normal Stable',
              statusColor: 'text-emerald-300 bg-emerald-950/50 border-emerald-800',
            },
          ].map((item, i) => (
            <div key={i} className="bg-[#060a14] border border-slate-800 p-3 rounded-lg space-y-2">
              <div className="text-slate-200 font-bold truncate">{item.basin}</div>
              <div className="grid grid-cols-2 gap-1 text-[11px]">
                <div>
                  <span className="text-slate-400 block text-[10px]">WATER LEVEL</span>
                  <strong className="text-white text-sm">{item.level}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">DISCHARGE</span>
                  <strong className="text-cyan-400">{item.discharge}</strong>
                </div>
              </div>
              <div className={`px-2 py-1 rounded text-[10px] font-bold border text-center ${item.statusColor}`}>
                {item.status}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── 24-HOUR CLOUD-TO-GROUND LIGHTNING STRIKE FREQUENCY HISTORICAL CHART ── */}
      <Lightning24hTrendChart station={station} observation={observation} />

      {/* ── ALERTS SPLIT VIEW (LIST + CAP DETAILS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        
        {/* Left Alerts List */}
        <div className="lg:col-span-5 space-y-3">
          {filteredAlerts.map((alert) => {
            const isSelected = selectedAlert?.id === alert.id;
            const sevColor =
              alert.severity === 'Emergency'
                ? 'border-rose-500/80 bg-rose-950/40 text-rose-300'
                : alert.severity === 'Warning'
                ? 'border-amber-500/80 bg-amber-950/40 text-amber-300'
                : 'border-cyan-500/80 bg-cyan-950/40 text-cyan-300';

            return (
              <div
                key={alert.id}
                onClick={() => setSelectedAlert(alert)}
                className={`p-4 rounded-xl border cursor-pointer transition-all ${
                  isSelected
                    ? 'bg-slate-800/90 border-cyan-400 shadow-lg'
                    : 'bg-[#0b1324] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5 font-mono">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${sevColor}`}>
                    {alert.severity}
                  </span>
                  <span className="text-[11px] text-slate-400">{alert.id}</span>
                </div>

                <h4 className="text-sm font-bold text-white mb-2 leading-snug">
                  {alert.headline}
                </h4>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-400 border-t border-slate-800/60 pt-2">
                  <div>
                    <span className="block text-[10px] text-slate-400">EVENT TYPE</span>
                    <span className="text-slate-200">{alert.event}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">POPULATION AT RISK</span>
                    <span className="text-white font-bold">{alert.affectedPopulation.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Active Alert CAP Inspector */}
        <div className="lg:col-span-7 bg-[#0b1324] border border-slate-800/80 p-3.5 sm:p-5 rounded-xl space-y-4">
          {selectedAlert ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-800">
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-mono text-cyan-400 uppercase tracking-wider block">
                    CAP v1.2 Official Bulletin
                  </span>
                  <h3 className="text-base font-bold text-white mt-1 leading-snug">
                    {selectedAlert.headline}
                  </h3>
                </div>
                <span className={`px-2.5 py-1 rounded text-xs font-bold uppercase font-mono whitespace-nowrap shrink-0 ${
                  selectedAlert.severity === 'Emergency'
                    ? 'bg-rose-950 text-rose-300 border border-rose-800'
                    : 'bg-amber-950 text-amber-300 border border-amber-800'
                }`}>
                  {selectedAlert.severity}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800">
                  <span className="text-slate-400 block text-[10px]">HAZARD EVENT</span>
                  <span className="text-white font-bold">{selectedAlert.event}</span>
                </div>
                <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800">
                  <span className="text-slate-400 block text-[10px]">URGENCY</span>
                  <span className="text-rose-400 font-bold">{selectedAlert.urgency}</span>
                </div>
                <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800">
                  <span className="text-slate-400 block text-[10px]">CERTAINTY</span>
                  <span className="text-white font-bold">{selectedAlert.certainty}</span>
                </div>
                <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800">
                  <span className="text-slate-400 block text-[10px]">AFFECTED POPULATION</span>
                  <span className="text-cyan-400 font-bold">{selectedAlert.affectedPopulation.toLocaleString()}</span>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <span className="text-slate-400 font-mono text-[11px] block uppercase">
                  Affected Geographic Area
                </span>
                <div className="bg-slate-900 p-3 rounded-lg border border-slate-800 font-mono text-slate-300 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-cyan-400 shrink-0" />
                  {selectedAlert.areaDesc}
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <span className="text-slate-400 font-mono text-[11px] block uppercase">
                  Civil Defense Instructions & Protective Actions
                </span>
                <div className="bg-slate-900 p-3.5 rounded-lg border border-slate-800 text-slate-200 leading-relaxed font-sans">
                  {selectedAlert.instruction}
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <span className="text-slate-400 font-mono text-[11px] block uppercase">
                  Dispatched Multi-Agency Channels
                </span>
                <div className="flex flex-wrap gap-2">
                  {selectedAlert.dispatchedChannels.map((ch, idx) => (
                    <span
                      key={idx}
                      className="bg-slate-900 border border-slate-700 text-cyan-300 px-2.5 py-1 rounded text-[11px] font-mono flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      {ch}
                    </span>
                  ))}
                </div>
              </div>

              {/* Raw CAP-XML Payload Preview */}
              <div className="space-y-2 text-xs pt-2">
                <span className="text-slate-400 font-mono text-[11px] block uppercase">
                  CAP-XML Payload Format (OASIS Standard)
                </span>
                <pre className="bg-[#060a14] p-3 rounded-lg border border-slate-800 text-[10px] font-mono text-cyan-400 overflow-x-auto max-h-36">
{`<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>${escapeXml(selectedAlert.id)}</identifier>
  <sender>${escapeXml(selectedAlert.sender)}</sender>
  <sent>${escapeXml(selectedAlert.effective)}</sent>
  <status>Actual</status>
  <msgType>Alert</msgType>
  <scope>Public</scope>
  <info>
    <category>Met</category>
    <event>${escapeXml(selectedAlert.event)}</event>
    <urgency>${escapeXml(selectedAlert.urgency)}</urgency>
    <severity>${escapeXml(selectedAlert.severity)}</severity>
    <headline>${escapeXml(selectedAlert.headline)}</headline>
    <areaDesc>${escapeXml(selectedAlert.areaDesc)}</areaDesc>
  </info>
</alert>`}
                </pre>
              </div>
            </>
          ) : (
            <div className="text-center py-12 text-slate-400 text-xs font-mono">
              Select an alert from the left column to view Common Alerting Protocol telemetry.
            </div>
          )}
        </div>

      </div>
        </>
      )}

      {/* ── DISPATCH EMERGENCY BULLETIN MODAL ── */}
      {isDispatchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispatch-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsDispatchModalOpen(false);
          }}
        >
          <div className="bg-[#0b1324] border border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl shadow-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 id="dispatch-dialog-title" className="text-base font-bold text-white flex items-center gap-2">
                <Volume2 className="w-5 h-5 text-rose-500" />
                Dispatch Emergency Multi-Hazard Bulletin
              </h3>
              <button
                type="button"
                onClick={() => setIsDispatchModalOpen(false)}
                aria-label="Close emergency dispatch dialog"
                className="min-h-[36px] min-w-[36px] text-slate-400 hover:text-white rounded-lg flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateAlert} className="space-y-3 text-xs font-mono">
              <div>
                <label className="block text-slate-400 mb-1">HAZARD EVENT TYPE</label>
                <select
                  value={newEvent}
                  onChange={(e) => setNewEvent(e.target.value as any)}
                  className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white outline-none focus:border-cyan-500"
                >
                  <option value="Severe Thunderstorm">Severe Thunderstorm</option>
                  <option value="Tropical Cyclone">Tropical Cyclone</option>
                  <option value="Flash Flood">Flash Flood</option>
                  <option value="Extreme Heat">Extreme Heat</option>
                  <option value="Aviation Wind Shear">Aviation Wind Shear</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">SEVERITY LEVEL</label>
                <select
                  value={newSeverity}
                  onChange={(e) => setNewSeverity(e.target.value as any)}
                  className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white outline-none focus:border-cyan-500"
                >
                  <option value="Emergency">Emergency (Immediate Life Hazard)</option>
                  <option value="Warning">Warning (Severe Threat Expected)</option>
                  <option value="Watch">Watch (Conditions Favorable)</option>
                  <option value="Advisory">Advisory (General Caution)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">HEADLINE</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. EMERGENCY: Heavy Supercell Thunderstorm with 70 dBZ Hail Core"
                  value={newHeadline}
                  onChange={(e) => setNewHeadline(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white outline-none focus:border-cyan-500 font-sans"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">AFFECTED GEOGRAPHIC CORRIDOR</label>
                <input
                  type="text"
                  value={newArea}
                  onChange={(e) => setNewArea(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white outline-none focus:border-cyan-500 font-sans"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">PROTECTIVE INSTRUCTIONS</label>
                <textarea
                  rows={3}
                  value={newInstruction}
                  onChange={(e) => setNewInstruction(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white outline-none focus:border-cyan-500 font-sans"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDispatchModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-sans"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded font-sans flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  Broadcast Siren & CAP-XML
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
