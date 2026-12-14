import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  Activity,
  Layers,
  Compass,
  Download,
  Copy,
  Check,
  AlertTriangle,
  ShieldAlert,
  ChevronRight,
  Bell,
  Volume2,
  VolumeX,
  FileSpreadsheet,
  FileJson,
  Sliders,
  CheckCircle2,
} from 'lucide-react';
import { WeatherStation, UnitSystem } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { SkewTDiagram, LiveSkewTMetrics } from './SkewTDiagram';
import { MultiStationSkewTComparison } from './MultiStationSkewTComparison';
import { HodographViewer } from './HodographViewer';
import {
  CAPE_AUDIO_PRESETS,
  CapeAudioPresetId,
  playConvectiveCapeAlarmTone,
  unlockRadarAudio,
} from '../utils/audioAlert';
import {
  buildSkewTProfileCsvReport,
  computeHodographAndAdvection,
  computeSoundingMetrics,
  equivalentPotentialTempK,
  KAPPA,
  saturationMixingRatioGkg,
  saturationVaporPressureHpa,
} from '../utils/thermodynamics';
import { triggerTextDownload } from '../utils/spatialExport';

interface SkewTSoundingWorkspaceProps {
  station: WeatherStation;
  unit: UnitSystem;
  onSelectStation: (st: WeatherStation) => void;
  onSwitchView: (view: any) => void;
}

interface CapeAlarmEvent {
  id: string;
  timestamp: string;
  stationIcao: string;
  capeJkg: number;
  thresholdJkg: number;
  severity: 'ELEVATED' | 'SEVERE' | 'EXTREME';
  liftMode: string;
  regime: string;
}

export const SkewTSoundingWorkspace: React.FC<SkewTSoundingWorkspaceProps> = ({
  station,
  unit,
  onSelectStation,
  onSwitchView,
}) => {
  const stations = MeteorologicalApiService.getStations();
  const [selectedStationId, setSelectedStationId] = useState(station.id);
  const [activeTab, setActiveTab] = useState<'single' | 'hodograph' | 'multi-station' | 'briefing'>('single');
  const [copiedBriefing, setCopiedBriefing] = useState(false);

  // Live metrics emitted from interactive SkewTDiagram (regime presets, perturbations, parcel mode)
  const [liveMetrics, setLiveMetrics] = useState<LiveSkewTMetrics | null>(null);

  // ── AUTOMATED CAPE THRESHOLD ALARM STATE ──
  const [isCapeAlarmArmed, setIsCapeAlarmArmed] = useState<boolean>(true);
  const [isCapeAudioEnabled, setIsCapeAudioEnabled] = useState<boolean>(true);
  const [capeWarningThreshold, setCapeWarningThreshold] = useState<number>(1500);
  const [capeAudioPreset, setCapeAudioPreset] = useState<CapeAudioPresetId>('convective_siren');
  const [capeAudioVolume, setCapeAudioVolume] = useState<number>(0.85);
  const [showAlarmSettings, setShowAlarmSettings] = useState<boolean>(false);
  const [alarmAcknowledgedSignature, setAlarmAcknowledgedSignature] = useState<string | null>(null);
  const [alarmFlashPulse, setAlarmFlashPulse] = useState<boolean>(false);
  const [alarmHistory, setAlarmHistory] = useState<CapeAlarmEvent[]>([]);
  const lastTriggeredSignatureRef = useRef<string | null>(null);

  // ── RESEARCH CSV & THERMODYNAMIC INDICES EXPORT STATE ──
  const [showResearchExport, setShowResearchExport] = useState<boolean>(false);
  const [exportIncludeDerived, setExportIncludeDerived] = useState<boolean>(true);
  const [exportIncludeComments, setExportIncludeComments] = useState<boolean>(true);
  const [exportPreviewTab, setExportPreviewTab] = useState<'layers' | 'indices'>('layers');
  const [exportSuccessNotice, setExportSuccessNotice] = useState<string | null>(null);

  // Keep local station query in sync when parent prop changes
  useEffect(() => {
    setSelectedStationId(station.id);
    setLiveMetrics(null);
  }, [station.id]);

  const activeStation = useMemo(() => {
    return MeteorologicalApiService.getStationById(selectedStationId) || station;
  }, [selectedStationId, station]);

  const observation = useMemo(() => {
    return MeteorologicalApiService.getCurrentObservation(activeStation.id);
  }, [activeStation.id]);

  const sounding = useMemo(() => {
    return MeteorologicalApiService.getSounding(activeStation.id);
  }, [activeStation.id, observation.timestamp]);

  // Baseline physics & hodograph fallback when SkewTDiagram tab isn't currently mounted
  const baselinePhysics = useMemo(() => {
    const metrics = computeSoundingMetrics(sounding, 0, 0, 'SB');
    const hodo = computeHodographAndAdvection(metrics.sortedLevels, activeStation.lat);
    const absSrh03 = Math.abs(hodo.srh03KmM2s2);
    const absSrh01 = Math.abs(hodo.srh01KmM2s2);
    const shearTerm = hodo.bulkShear06Kt < 20 ? 0 : Math.min(1.5, hodo.bulkShear06Kt / 40);
    const scp = Math.round((metrics.capeJkg / 1000) * (absSrh03 / 50) * shearTerm * 10) / 10;
    const lclTerm = metrics.lclM <= 1000 ? 1.0 : metrics.lclM >= 2000 ? 0.0 : (2000 - metrics.lclM) / 1000;
    const cinTerm = metrics.cinJkg <= 50 ? 1.0 : metrics.cinJkg >= 200 ? 0.0 : (200 - metrics.cinJkg) / 150;
    const stp =
      Math.round(
        (metrics.capeJkg / 1500) *
          lclTerm *
          (absSrh01 / 150) *
          Math.min(1.5, hodo.bulkShear06Kt / 38.8) *
          cinTerm *
          10
      ) / 10;
    return { metrics, hodo, scp: Math.max(0, scp), stp: Math.max(0, stp) };
  }, [sounding, activeStation.lat]);

  // Effective thermodynamic values (live from SkewTDiagram perturbations OR station baseline)
  const effectiveCapeJkg = liveMetrics?.capeJkg ?? sounding.capeJkg;
  const effectiveCape03KmJkg = liveMetrics?.cape03KmJkg ?? baselinePhysics.metrics.cape03KmJkg;
  const effectiveDcapeJkg = liveMetrics?.dcapeJkg ?? baselinePhysics.metrics.dcapeJkg;
  const effectiveCinJkg = liveMetrics?.cinJkg ?? sounding.cinJkg;
  const effectiveLiC = liveMetrics?.liftedIndexC ?? sounding.liftedIndexC;
  const effectiveLclM = liveMetrics?.lclM ?? sounding.lclM;
  const effectiveLfcM = liveMetrics?.lfcM ?? sounding.lfcM;
  const effectiveElM = liveMetrics?.elM ?? baselinePhysics.metrics.elM;
  const effectiveBulkShear06Kt = liveMetrics?.bulkShear06Kt ?? baselinePhysics.hodo.bulkShear06Kt;
  const effectiveSrh01 = liveMetrics?.srh01M2s2 ?? baselinePhysics.hodo.srh01KmM2s2;
  const effectiveSrh03 = liveMetrics?.srh03M2s2 ?? baselinePhysics.hodo.srh03KmM2s2;
  const effectiveScp = liveMetrics?.scp ?? baselinePhysics.scp;
  const effectiveStp = liveMetrics?.stp ?? baselinePhysics.stp;
  const effectiveLevels = liveMetrics?.levels ?? baselinePhysics.metrics.sortedLevels;
  const effectiveLiftMode = liveMetrics?.parcelLiftMode ?? 'SB';
  const effectiveRegime = liveMetrics?.regimePreset ?? 'observed';

  // Handle station change
  const handleStationChange = (id: string) => {
    setSelectedStationId(id);
    setLiveMetrics(null);
    const found = MeteorologicalApiService.getStationById(id);
    if (found) {
      onSelectStation(found);
    }
  };

  // ── AUTOMATED CAPE THRESHOLD BREACH MONITOR ──
  const capeAlarmState = useMemo(() => {
    const isBreached = isCapeAlarmArmed && effectiveCapeJkg >= capeWarningThreshold;
    const criticalThreshold = Math.max(2500, capeWarningThreshold + 1000);
    const severity: 'ELEVATED' | 'SEVERE' | 'EXTREME' =
      effectiveCapeJkg >= criticalThreshold
        ? 'EXTREME'
        : effectiveCapeJkg >= capeWarningThreshold + 400
        ? 'SEVERE'
        : 'ELEVATED';
    const excessJkg = Math.max(0, effectiveCapeJkg - capeWarningThreshold);
    const wMaxMs = Math.round(Math.sqrt(2 * Math.max(0, effectiveCapeJkg)) * 10) / 10;
    const signature = `${activeStation.icao}-${effectiveLiftMode}-${effectiveRegime}-${capeWarningThreshold}-${Math.round(effectiveCapeJkg / 50)}`;

    return {
      isBreached,
      criticalThreshold,
      severity,
      excessJkg,
      wMaxMs,
      signature,
    };
  }, [
    isCapeAlarmArmed,
    effectiveCapeJkg,
    capeWarningThreshold,
    activeStation.icao,
    effectiveLiftMode,
    effectiveRegime,
  ]);

  const fireAudioVisualAlarm = useCallback(
    (
      sev: 'ELEVATED' | 'SEVERE' | 'EXTREME',
      capeVal: number,
      thresholdVal: number,
      sig: string,
      forceAudio = false
    ) => {
      setAlarmFlashPulse(true);
      setTimeout(() => setAlarmFlashPulse(false), 2600);

      if (isCapeAudioEnabled || forceAudio) {
        playConvectiveCapeAlarmTone(sev, capeAudioPreset, capeAudioVolume);
      }

      const evt: CapeAlarmEvent = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString().slice(11, 19) + ' UTC',
        stationIcao: activeStation.icao,
        capeJkg: capeVal,
        thresholdJkg: thresholdVal,
        severity: sev,
        liftMode: effectiveLiftMode,
        regime: effectiveRegime,
      };
      setAlarmHistory((prev) => [evt, ...prev].slice(0, 8));
      lastTriggeredSignatureRef.current = sig;
      setAlarmAcknowledgedSignature(null);
    },
    [
      isCapeAudioEnabled,
      capeAudioPreset,
      capeAudioVolume,
      activeStation.icao,
      effectiveLiftMode,
      effectiveRegime,
    ]
  );

  // Trigger audio-visual alarm automatically whenever CAPE crosses threshold
  useEffect(() => {
    if (!capeAlarmState.isBreached) {
      lastTriggeredSignatureRef.current = null;
      return;
    }
    if (lastTriggeredSignatureRef.current === capeAlarmState.signature) return;

    fireAudioVisualAlarm(
      capeAlarmState.severity,
      effectiveCapeJkg,
      capeWarningThreshold,
      capeAlarmState.signature
    );
  }, [capeAlarmState, effectiveCapeJkg, capeWarningThreshold, fireAudioVisualAlarm]);

  // Severe convection hazard evaluation
  const severeConvectionDiagnosis = useMemo(() => {
    const cape = effectiveCapeJkg;
    const cin = effectiveCinJkg;
    const li = effectiveLiC;
    const tt = sounding.totalTotals;
    const pwat = sounding.precipitableWaterMm;

    let riskLevel: 'EXTREME' | 'HIGH' | 'MODERATE' | 'MARGINAL' | 'LOW' = 'LOW';
    let riskColor = 'text-emerald-400 bg-emerald-950/60 border-emerald-800';
    let headline = 'Stable / Capped Atmospheric Profile';
    let details = 'Low convective instability. Boundary-layer capping lid prevents deep vertical updrafts.';

    if (cape >= 2500 || li <= -7 || (cape >= 1800 && cin < 40)) {
      riskLevel = 'EXTREME';
      riskColor = 'text-rose-400 bg-rose-950/70 border-rose-600/80';
      headline = 'Extreme Severe Convective Hazard: Destabilized Supercell Profile';
      details =
        'High to extreme CAPE with steep lapse rates aloft. High threat of severe hail (≥5 cm), destructive downdrafts, and supercell tornadogenesis if initiation occurs.';
    } else if (cape >= 1500 || li <= -4 || tt >= 50) {
      riskLevel = 'HIGH';
      riskColor = 'text-amber-400 bg-amber-950/70 border-amber-600/80';
      headline = 'High Convective Potential: Multicell & Hail Threat';
      details =
        'Moderate to strong instability supporting rapid convective vertical development. Localized pulse storms and squall line segments anticipated along frontal boundaries.';
    } else if (cape >= 800 || li <= -2 || tt >= 45) {
      riskLevel = 'MODERATE';
      riskColor = 'text-yellow-400 bg-yellow-950/70 border-yellow-700/80';
      headline = 'Moderate Convective Instability';
      details =
        'Unstable lower troposphere. Scattered afternoon showers and isolated thunder likely along terrain or convergence corridors.';
    } else if (cape >= 250) {
      riskLevel = 'MARGINAL';
      riskColor = 'text-cyan-400 bg-cyan-950/70 border-cyan-700/80';
      headline = 'Marginal / Isolated Convection';
      details = 'Weak buoyancy. Primarily shallow cumulus with low probability of isolated thunder.';
    }

    return {
      riskLevel,
      riskColor,
      headline,
      details,
      cape,
      cin,
      li,
      tt,
      pwat,
      lclM: effectiveLclM,
      lfcM: effectiveLfcM,
      freezingM: sounding.freezingLevelM,
    };
  }, [effectiveCapeJkg, effectiveCinJkg, effectiveLiC, sounding, effectiveLclM, effectiveLfcM]);

  // ── BUILD RAW SOUNDING LAYER CSV & THERMODYNAMIC INDICES CSV ──
  const researchExportPayloads = useMemo(() => {
    const rawSoundingObj = {
      ...sounding,
      levels: effectiveLevels,
    };
    const liftModeNorm: 'SB' | 'ML' | 'MU' =
      effectiveLiftMode === 'CUSTOM' ? 'SB' : effectiveLiftMode;
    const computedForCsv = computeSoundingMetrics(rawSoundingObj, 0, 0, liftModeNorm);
    const hodoForCsv = computeHodographAndAdvection(effectiveLevels, activeStation.lat);

    const layerReport = buildSkewTProfileCsvReport(
      [
        {
          station: activeStation,
          metrics: {
            ...computedForCsv,
            capeJkg: effectiveCapeJkg,
            cape03KmJkg: effectiveCape03KmJkg,
            dcapeJkg: effectiveDcapeJkg,
            cinJkg: effectiveCinJkg,
            liftedIndexC: effectiveLiC,
            lclM: effectiveLclM,
            lfcM: effectiveLfcM,
            elM: effectiveElM,
          },
          timestamp: sounding.timestamp,
        },
      ],
      {
        mode: 'vertical-profile',
        includeMetadataComments: exportIncludeComments,
        includeDerivedThermodynamics: exportIncludeDerived,
        surfaceTempDeltaC: liveMetrics?.surfaceTempDelta ?? 0,
        surfaceDewDeltaC: liveMetrics?.surfaceDewDelta ?? 0,
        primaryGradient: null,
      }
    );

    // Thermodynamic & Kinematic Indices Research CSV
    const indicesHeaders = [
      'Station_ICAO',
      'WMO_ID',
      'City',
      'Latitude_Deg',
      'Longitude_Deg',
      'Elevation_m',
      'Sounding_UTC',
      'Regime_Preset',
      'Parcel_Mode',
      'CAPE_J_kg',
      'CAPE_0_3km_J_kg',
      'DCAPE_J_kg',
      'CIN_J_kg',
      'Lifted_Index_C',
      'K_Index_C',
      'Total_Totals',
      'Lapse_Rate_700_500_C_km',
      'ThetaE_850_K',
      'PWAT_mm',
      'LCL_m',
      'LFC_m',
      'EL_m',
      'Freezing_Level_m',
      'Bulk_Shear_0_1km_kt',
      'Bulk_Shear_0_3km_kt',
      'Bulk_Shear_0_6km_kt',
      'SRH_0_1km_m2_s2',
      'SRH_0_3km_m2_s2',
      'Bunkers_RM_Dir_Deg',
      'Bunkers_RM_Spd_kt',
      'Bunkers_LM_Dir_Deg',
      'Bunkers_LM_Spd_kt',
      'Supercell_Composite_SCP',
      'Sig_Tornado_STP',
      'Net_850_500_Advection_C_hr',
    ];
    const indicesValues = [
      activeStation.icao,
      activeStation.wmoId,
      `"${activeStation.city}"`,
      activeStation.lat,
      activeStation.lon,
      activeStation.elevationM,
      sounding.timestamp,
      effectiveRegime,
      effectiveLiftMode,
      effectiveCapeJkg,
      effectiveCape03KmJkg,
      effectiveDcapeJkg,
      effectiveCinJkg,
      effectiveLiC,
      computedForCsv.kIndexC,
      computedForCsv.totalTotals,
      computedForCsv.lapseRate700500Ckm,
      computedForCsv.thetaE850K,
      computedForCsv.precipitableWaterMm,
      effectiveLclM,
      effectiveLfcM,
      effectiveElM,
      computedForCsv.freezingLevelM,
      hodoForCsv.bulkShear01Kt,
      hodoForCsv.bulkShear03Kt,
      effectiveBulkShear06Kt,
      effectiveSrh01,
      effectiveSrh03,
      hodoForCsv.bunkersRight.dirDeg,
      hodoForCsv.bunkersRight.spdKt,
      hodoForCsv.bunkersLeft.dirDeg,
      hodoForCsv.bunkersLeft.spdKt,
      effectiveScp,
      effectiveStp,
      hodoForCsv.net850To500AdvectionCHr,
    ];
    const indicesLines = [
      ...(exportIncludeComments
        ? [
            `# IMSS WeatherNow — Severe Convection Thermodynamic & Kinematic Indices Report`,
            `# Station: ${activeStation.icao} (${activeStation.city}) | Regime: ${effectiveRegime} | Parcel: ${effectiveLiftMode}`,
          ]
        : []),
      indicesHeaders.join(','),
      indicesValues.join(','),
    ];

    // Complete JSON Bundle
    const jsonBundle = {
      station: activeStation,
      soundingTimestamp: sounding.timestamp,
      simulationState: {
        regimePreset: effectiveRegime,
        parcelLiftMode: effectiveLiftMode,
        surfaceTempDeltaC: liveMetrics?.surfaceTempDelta ?? 0,
        surfaceDewDeltaC: liveMetrics?.surfaceDewDelta ?? 0,
        midLapseDeltaCPerKm: liveMetrics?.midLapseDelta ?? 0,
        capStrengthDeltaC: liveMetrics?.capStrengthDelta ?? 0,
      },
      thermodynamicIndices: {
        capeJkg: effectiveCapeJkg,
        cape03KmJkg: effectiveCape03KmJkg,
        dcapeJkg: effectiveDcapeJkg,
        cinJkg: effectiveCinJkg,
        liftedIndexC: effectiveLiC,
        kIndexC: computedForCsv.kIndexC,
        totalTotals: computedForCsv.totalTotals,
        lapseRate700500Ckm: computedForCsv.lapseRate700500Ckm,
        thetaE850K: computedForCsv.thetaE850K,
        precipitableWaterMm: computedForCsv.precipitableWaterMm,
        lclM: effectiveLclM,
        lfcM: effectiveLfcM,
        elM: effectiveElM,
        freezingLevelM: computedForCsv.freezingLevelM,
      },
      kinematicsAndHelicity: {
        bulkShear01Kt: hodoForCsv.bulkShear01Kt,
        bulkShear03Kt: hodoForCsv.bulkShear03Kt,
        bulkShear06Kt: effectiveBulkShear06Kt,
        srh01KmM2s2: effectiveSrh01,
        srh03KmM2s2: effectiveSrh03,
        bunkersRightMover: hodoForCsv.bunkersRight,
        bunkersLeftMover: hodoForCsv.bunkersLeft,
        supercellCompositeParameter: effectiveScp,
        significantTornadoParameter: effectiveStp,
        dominantAdvectionRegime: hodoForCsv.dominantRegime,
        thermalAdvectionLayers: hodoForCsv.advectionLayers,
      },
      rawSoundingLayers: effectiveLevels.map((lvl) => {
        const rh = Math.min(
          100,
          Math.max(1, Math.round((saturationVaporPressureHpa(lvl.dewPointC) / saturationVaporPressureHpa(lvl.tempC)) * 100))
        );
        return {
          ...lvl,
          relativeHumidityPct: rh,
          mixingRatioGkg: Math.round(saturationMixingRatioGkg(lvl.dewPointC, lvl.pressureHpa) * 100) / 100,
          potentialTempK: Math.round((lvl.tempC + 273.15) * Math.pow(1000 / lvl.pressureHpa, KAPPA) * 10) / 10,
          equivalentPotentialTempK: equivalentPotentialTempK(lvl.tempC, lvl.dewPointC, lvl.pressureHpa),
        };
      }),
    };

    return {
      layersCsv: layerReport.csv,
      layersRowCount: layerReport.rowCount,
      layersColCount: layerReport.columnCount,
      indicesCsv: indicesLines.join('\n'),
      indicesColCount: indicesHeaders.length,
      jsonStr: JSON.stringify(jsonBundle, null, 2),
    };
  }, [
    sounding,
    effectiveLevels,
    effectiveLiftMode,
    effectiveRegime,
    effectiveCapeJkg,
    effectiveCape03KmJkg,
    effectiveDcapeJkg,
    effectiveCinJkg,
    effectiveLiC,
    effectiveLclM,
    effectiveLfcM,
    effectiveElM,
    effectiveBulkShear06Kt,
    effectiveSrh01,
    effectiveSrh03,
    effectiveScp,
    effectiveStp,
    activeStation,
    exportIncludeComments,
    exportIncludeDerived,
    liveMetrics,
  ]);

  const handleDownloadResearchFile = (kind: 'layers-csv' | 'indices-csv' | 'research-json') => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (kind === 'layers-csv') {
      triggerTextDownload(
        `Sounding_Raw_Layers_${activeStation.icao}_${dateStamp}.csv`,
        researchExportPayloads.layersCsv,
        'text/csv;charset=utf-8;'
      );
      setExportSuccessNotice('Raw Sounding Layers CSV downloaded');
    } else if (kind === 'indices-csv') {
      triggerTextDownload(
        `Thermodynamic_Indices_${activeStation.icao}_${dateStamp}.csv`,
        researchExportPayloads.indicesCsv,
        'text/csv;charset=utf-8;'
      );
      setExportSuccessNotice('Thermodynamic & Kinematic Indices CSV downloaded');
    } else {
      triggerTextDownload(
        `Sounding_Research_Bundle_${activeStation.icao}_${dateStamp}.json`,
        researchExportPayloads.jsonStr,
        'application/json;charset=utf-8;'
      );
      setExportSuccessNotice('Complete Sounding Research JSON downloaded');
    }
    setTimeout(() => setExportSuccessNotice(null), 2600);
  };

  const handleCopyPreviewCsv = () => {
    const text =
      exportPreviewTab === 'layers'
        ? researchExportPayloads.layersCsv
        : researchExportPayloads.indicesCsv;
    navigator.clipboard.writeText(text).then(() => {
      setExportSuccessNotice(
        exportPreviewTab === 'layers'
          ? 'Raw Sounding Layers CSV copied to clipboard'
          : 'Thermodynamic Indices CSV copied to clipboard'
      );
      setTimeout(() => setExportSuccessNotice(null), 2500);
    });
  };

  const handleCopyBriefing = () => {
    const text = `IMSS WEATHERNOW — SEVERE CONVECTION THERMODYNAMIC BRIEFING
Station: ${activeStation.icao} (${activeStation.city}, ${activeStation.country})
Elevation: ${activeStation.elevationM}m MSL | Radiosonde Release: ${sounding.timestamp}
Regime: ${effectiveRegime.toUpperCase()} | Lift Parcel: ${effectiveLiftMode}
Convective Assessment: ${severeConvectionDiagnosis.riskLevel} (${severeConvectionDiagnosis.headline})

KEY THERMODYNAMIC & KINEMATIC PARAMETERS:
• Active CAPE (${effectiveLiftMode}): ${effectiveCapeJkg} J/kg (0–3 km CAPE: ${effectiveCape03KmJkg} J/kg | DCAPE: ${effectiveDcapeJkg} J/kg)
• CIN: ${effectiveCinJkg} J/kg
• Lifted Index (LI): ${effectiveLiC}°C
• K-Index: ${sounding.kIndexC}°C | Total Totals (TT): ${sounding.totalTotals}
• Precipitable Water (PWAT): ${sounding.precipitableWaterMm} mm
• LCL: ${effectiveLclM} m | LFC: ${effectiveLfcM} m | Freezing Level: ${sounding.freezingLevelM} m
• 0–6 km Deep Shear: ${effectiveBulkShear06Kt} kt | 0–1 km SRH: ${effectiveSrh01} m²/s² | 0–3 km SRH: ${effectiveSrh03} m²/s²
• Supercell Composite (SCP): ${effectiveScp} | Significant Tornado (STP): ${effectiveStp}

ENVIRONMENTAL SUMMARY:
${severeConvectionDiagnosis.details}
Generated via IMSS WeatherNow Enterprise Thermodynamic Engine.`;

    navigator.clipboard.writeText(text).then(() => {
      setCopiedBriefing(true);
      setTimeout(() => setCopiedBriefing(false), 2500);
    });
  };

  const isActiveAlarmVisible =
    capeAlarmState.isBreached && alarmAcknowledgedSignature !== capeAlarmState.signature;

  return (
    <div className="flex-1 bg-[#070b14] overflow-y-auto p-3 sm:p-5 text-slate-200 space-y-4 sm:space-y-5">
      {/* ── TOP HEADER: TITLE, STATION PICKER, EXPORT ACTIONS & WORKSPACE TABS ── */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-cyan-400" />
              <span>Skew-T Log-P Thermodynamic Sounding Viewer</span>
            </h2>
            <span className="text-xs font-mono text-cyan-400 font-semibold">
              Severe Convective Stability &amp; Hodograph Analysis
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 font-sans">
            WMO Upper-Air Radiosonde Telemetry, Parcel Thermodynamics (SB / ML / MU), Automated CAPE Threshold Alarms &amp; Wind Shear Hodograph
          </p>
        </div>

        {/* Action Controls: Station Picker + Research Export + Mode Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Station Selector Dropdown */}
          <div className="flex items-center gap-2 bg-[#0b1324] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono">
            <Compass className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="text-slate-400 shrink-0 hidden sm:inline">STATION:</span>
            <select
              aria-label="Upper-Air Sounding Station Selection"
              value={selectedStationId}
              onChange={(e) => handleStationChange(e.target.value)}
              className="bg-transparent text-white font-semibold outline-none cursor-pointer"
            >
              {stations.map((st) => (
                <option key={st.id} value={st.id} className="bg-[#0b1324] text-slate-100">
                  {st.icao} · {st.city} ({st.country})
                </option>
              ))}
            </select>
          </div>

          {/* Research Export Studio Toggle */}
          <button
            type="button"
            onClick={() => setShowResearchExport((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors ${
              showResearchExport
                ? 'bg-cyan-600 border-cyan-400 text-white'
                : 'bg-[#0b1324] border-slate-700 text-cyan-300 hover:bg-slate-800'
            }`}
            title="Export Raw Sounding Layer CSV & Thermodynamic Indices"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Sounding CSV</span>
          </button>

          {/* Mode Tabs */}
          <div className="flex bg-[#0b1324] border border-slate-800 p-0.5 rounded-lg text-xs font-medium overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('single')}
              className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'single'
                  ? 'bg-cyan-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Skew-T Diagram</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('hodograph')}
              className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'hodograph'
                  ? 'bg-rose-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Hodograph &amp; SRH</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('multi-station')}
              className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'multi-station'
                  ? 'bg-emerald-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Multi-Station Overlay</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('briefing')}
              className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'briefing'
                  ? 'bg-purple-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Severe Briefing</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── AUTOMATED CAPE THRESHOLD ALARM MONITOR & AUDIO-VISUAL TRIGGER ── */}
      <div
        className={`rounded-xl border transition-all font-mono ${
          isActiveAlarmVisible
            ? capeAlarmState.severity === 'EXTREME'
              ? 'bg-rose-950/70 border-rose-500 shadow-[0_0_24px_rgba(244,63,94,0.28)]'
              : 'bg-amber-950/65 border-amber-500 shadow-[0_0_18px_rgba(245,158,11,0.22)]'
            : 'bg-[#0b1324] border-slate-800/90'
        } ${alarmFlashPulse ? 'ring-2 ring-rose-400/80' : ''}`}
      >
        <div className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start lg:items-center gap-3">
            <div
              className={`p-2 rounded-lg border shrink-0 ${
                isActiveAlarmVisible
                  ? 'bg-rose-500/20 border-rose-400 text-rose-300 animate-pulse'
                  : isCapeAlarmArmed
                  ? 'bg-cyan-950/60 border-cyan-500/40 text-cyan-400'
                  : 'bg-slate-900 border-slate-700 text-slate-500'
              }`}
            >
              <Bell className="w-4 h-4" />
            </div>

            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold uppercase tracking-wider text-white">
                  {isActiveAlarmVisible
                    ? `CAPE THRESHOLD ALARM TRIGGERED (${capeAlarmState.severity})`
                    : isCapeAlarmArmed
                    ? 'Automated CAPE Threshold Watch Armed'
                    : 'CAPE Threshold Watch Muted'}
                </span>
                <span className="text-slate-500">·</span>
                <span className="tabular-nums text-cyan-300">
                  Live {effectiveLiftMode}CAPE: <strong>{effectiveCapeJkg} J/kg</strong>
                </span>
                <span className="text-slate-500">·</span>
                <span className="tabular-nums text-slate-300">
                  Trigger: <strong>≥{capeWarningThreshold} J/kg</strong>
                </span>
                {isActiveAlarmVisible && (
                  <>
                    <span className="text-slate-500">·</span>
                    <span className="text-rose-300 font-bold tabular-nums">
                      +{capeAlarmState.excessJkg} J/kg over threshold (w_max {capeAlarmState.wMaxMs} m/s)
                    </span>
                  </>
                )}
              </div>
              <p className="text-[11px] font-sans text-slate-300/90">
                {isActiveAlarmVisible
                  ? `Immediate audio-visual alert fired for ${activeStation.icao}: parcel buoyancy exceeds ${capeWarningThreshold} J/kg under ${effectiveRegime} conditions. Escalate convective radar watch.`
                  : 'Automatically fires Web Audio alarms and high-visibility warnings when observed or perturbed Skew-T CAPE breaches threshold.'}
              </p>
            </div>
          </div>

          {/* Alarm Quick Controls */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => {
                unlockRadarAudio();
                setIsCapeAlarmArmed((v) => !v);
              }}
              className={`px-2.5 py-1.5 rounded-lg border font-bold transition-colors ${
                isCapeAlarmArmed
                  ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {isCapeAlarmArmed ? '● Watch Armed' : 'Watch Disarmed'}
            </button>

            <button
              type="button"
              onClick={() => {
                unlockRadarAudio();
                setIsCapeAudioEnabled((v) => !v);
              }}
              className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1 transition-colors ${
                isCapeAudioEnabled
                  ? 'bg-cyan-950/70 border-cyan-500/50 text-cyan-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
              title="Toggle automated audio siren playback"
            >
              {isCapeAudioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{isCapeAudioEnabled ? 'Audio On' : 'Audio Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                unlockRadarAudio();
                fireAudioVisualAlarm(
                  effectiveCapeJkg >= capeWarningThreshold ? capeAlarmState.severity : 'SEVERE',
                  effectiveCapeJkg,
                  capeWarningThreshold,
                  `manual-${Date.now()}`,
                  true
                );
              }}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition-colors"
            >
              Test Alarm
            </button>

            {isActiveAlarmVisible && (
              <button
                type="button"
                onClick={() => setAlarmAcknowledgedSignature(capeAlarmState.signature)}
                className="px-2.5 py-1.5 rounded-lg bg-black/50 hover:bg-black/70 border border-white/30 text-white font-bold flex items-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Acknowledge</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAlarmSettings((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1 transition-colors ${
                showAlarmSettings
                  ? 'bg-slate-800 border-cyan-500/50 text-white'
                  : 'bg-[#060a14] border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Configure</span>
            </button>
          </div>
        </div>

        {/* Expanded Alarm Calibration & Event Log */}
        {showAlarmSettings && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-800/80 grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            <div className="lg:col-span-7 space-y-2.5 bg-[#060a14] border border-slate-800 rounded-lg p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-400 uppercase text-[10px] tracking-wider">
                  CAPE Warning Trigger Threshold
                </span>
                <span className="text-rose-300 font-bold tabular-nums">
                  {capeWarningThreshold} J/kg (Critical ≥ {capeAlarmState.criticalThreshold} J/kg)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="range"
                  min={500}
                  max={4000}
                  step={100}
                  value={capeWarningThreshold}
                  onChange={(e) => setCapeWarningThreshold(Number(e.target.value))}
                  aria-label="CAPE Warning Threshold Slider"
                  className="flex-1 min-w-[160px] accent-rose-500 cursor-pointer"
                />
                <div className="flex items-center gap-1">
                  {[1000, 1500, 2000, 2500, 3000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setCapeWarningThreshold(val)}
                      className={`px-2 py-0.5 rounded text-[10px] tabular-nums transition-colors ${
                        capeWarningThreshold === val
                          ? 'bg-rose-600 text-white font-bold'
                          : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex flex-col gap-1 text-[10px] text-slate-400 uppercase">
                  <span>Audio Siren Tone Preset</span>
                  <select
                    value={capeAudioPreset}
                    onChange={(e) => setCapeAudioPreset(e.target.value as CapeAudioPresetId)}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-white outline-none"
                  >
                    {CAPE_AUDIO_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} — {p.description}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-[10px] text-slate-400 uppercase">
                  <span className="flex justify-between">
                    <span>Alert Volume</span>
                    <span className="text-cyan-300 tabular-nums">{Math.round(capeAudioVolume * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={capeAudioVolume}
                    onChange={(e) => setCapeAudioVolume(Number(e.target.value))}
                    className="accent-cyan-500 cursor-pointer mt-1.5"
                  />
                </label>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#060a14] border border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                <span>Automated CAPE Breach Log</span>
                <span>{alarmHistory.length} events</span>
              </div>
              {alarmHistory.length === 0 ? (
                <p className="text-[11px] font-sans text-slate-500 py-3">
                  No threshold breaches recorded yet. Raise surface heating/moisture or select a severe station/preset to test auto-triggering.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-[112px] overflow-y-auto tabular-nums">
                  {alarmHistory.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-slate-900/80 border border-slate-800"
                    >
                      <span className="text-slate-400">{ev.timestamp}</span>
                      <span className="text-white font-semibold">{ev.stationIcao} ({ev.liftMode})</span>
                      <span className="text-rose-400 font-bold">{ev.capeJkg} J/kg</span>
                      <span className="text-[10px] text-amber-300">{ev.severity}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── RAW SOUNDING LAYER CSV & THERMODYNAMIC INDICES RESEARCH EXPORT STUDIO ── */}
      {showResearchExport && (
        <div className="bg-[#0b1324] border border-cyan-500/40 rounded-xl p-4 space-y-4 font-mono">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-cyan-400" />
                <span>Raw Sounding Layer CSV &amp; Thermodynamic Indices Research Export</span>
              </h3>
              <p className="text-xs font-sans text-slate-400 mt-0.5">
                Download publication-grade WMO vertical sounding levels and calculated thermodynamic/hodograph parameters for research or meteorological reporting.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleDownloadResearchFile('layers-csv')}
                className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Raw Layers CSV ({researchExportPayloads.layersRowCount} lvls)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadResearchFile('indices-csv')}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Thermodynamic Indices CSV ({researchExportPayloads.indicesColCount} cols)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadResearchFile('research-json')}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold flex items-center gap-1.5 transition-colors"
              >
                <FileJson className="w-3.5 h-3.5 text-amber-400" />
                <span>Complete JSON</span>
              </button>
            </div>
          </div>

          {/* Export Configuration & Preview Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportIncludeDerived}
                  onChange={(e) => setExportIncludeDerived(e.target.checked)}
                  className="accent-cyan-500"
                />
                <span>Include Derived Columns (RH%, Mixing Ratio, θ, θe, U/V Wind, Parcel Buoyancy)</span>
              </label>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportIncludeComments}
                  onChange={(e) => setExportIncludeComments(e.target.checked)}
                  className="accent-cyan-500"
                />
                <span>Include Metadata Header (# Comments)</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              {exportSuccessNotice && (
                <span className="text-emerald-400 text-[11px] font-semibold">
                  ✓ {exportSuccessNotice}
                </span>
              )}
              <div className="flex bg-[#060a14] border border-slate-800 rounded-lg p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setExportPreviewTab('layers')}
                  className={`px-2.5 py-1 rounded ${
                    exportPreviewTab === 'layers' ? 'bg-cyan-600 text-white font-semibold' : 'text-slate-400'
                  }`}
                >
                  Raw Layers Preview
                </button>
                <button
                  type="button"
                  onClick={() => setExportPreviewTab('indices')}
                  className={`px-2.5 py-1 rounded ${
                    exportPreviewTab === 'indices' ? 'bg-emerald-600 text-white font-semibold' : 'text-slate-400'
                  }`}
                >
                  Indices Summary Preview
                </button>
              </div>
              <button
                type="button"
                onClick={handleCopyPreviewCsv}
                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 flex items-center gap-1 text-[11px]"
              >
                <Copy className="w-3 h-3" />
                <span>Copy CSV</span>
              </button>
            </div>
          </div>

          <pre className="bg-[#060a14] border border-slate-800 rounded-lg p-3 text-[11px] text-slate-300 overflow-x-auto max-h-[190px] leading-relaxed select-all">
            {exportPreviewTab === 'layers'
              ? researchExportPayloads.layersCsv
              : researchExportPayloads.indicesCsv}
          </pre>
        </div>
      )}

      {/* ── SEVERE CONVECTION RISK BANNER STRIP ── */}
      <div className={`p-3.5 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs font-mono transition-all ${severeConvectionDiagnosis.riskColor}`}>
        <div className="flex items-start md:items-center gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 md:mt-0" />
          <div>
            <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-sm">
              <span>{severeConvectionDiagnosis.riskLevel} SEVERE CONVECTION RISK</span>
              <span className="text-slate-400 text-xs">·</span>
              <span className="font-normal text-xs normal-case text-slate-200">{severeConvectionDiagnosis.headline}</span>
            </div>
            <p className="text-[11px] font-sans opacity-90 mt-0.5 max-w-4xl leading-relaxed">
              {severeConvectionDiagnosis.details}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end md:self-auto">
          <button
            type="button"
            onClick={handleCopyBriefing}
            className="px-2.5 py-1.5 rounded bg-black/40 hover:bg-black/60 border border-current text-current font-bold text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap"
            title="Copy Severe Convection Briefing to Clipboard"
          >
            {copiedBriefing ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copiedBriefing ? 'Copied' : 'Copy Briefing'}</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchView('alerts')}
            className="px-2.5 py-1.5 rounded bg-black/40 hover:bg-black/60 border border-current text-current font-bold text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap"
            title="Jump to Multi-Hazard Alerts Center"
          >
            <span>Warnings</span>
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* ── SEVERE CONVECTION THERMODYNAMIC KPI MATRIX (LIVE-UPDATED) ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono tabular-nums">
        <div className={`bg-[#0b1324] border p-3 rounded-xl ${isActiveAlarmVisible ? 'border-rose-500/70' : 'border-slate-800/90'}`}>
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
            {effectiveLiftMode} Parcel CAPE
          </span>
          <div className="text-xl font-bold text-rose-400 mt-1 flex items-baseline gap-1">
            {effectiveCapeJkg} <span className="text-[10px] text-slate-400 font-normal">J/kg</span>
          </div>
          <span className="text-[10px] text-slate-400 block mt-0.5">
            {effectiveCapeJkg >= 2500 ? 'Extreme Buoyancy' : effectiveCapeJkg >= 1000 ? 'Moderate' : 'Weak'} · 3CAPE {effectiveCape03KmJkg}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/90 p-3 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Convective Inhib (CIN)</span>
          <div className="text-xl font-bold text-sky-400 mt-1 flex items-baseline gap-1">
            {effectiveCinJkg} <span className="text-[10px] text-slate-400 font-normal">J/kg</span>
          </div>
          <span className="text-[10px] text-slate-400 block mt-0.5">
            {effectiveCinJkg >= 100 ? 'Strong Cap Lid' : effectiveCinJkg >= 25 ? 'Moderate Cap' : 'Uncapped / Open'}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/90 p-3 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Lifted Index (LI)</span>
          <div className="text-xl font-bold text-amber-400 mt-1 flex items-baseline gap-1">
            {effectiveLiC > 0 ? `+${effectiveLiC}` : effectiveLiC}°C
          </div>
          <span className="text-[10px] text-slate-400 block mt-0.5">
            {effectiveLiC <= -6 ? 'Severe Instability' : effectiveLiC <= -2 ? 'Unstable' : 'Stable'}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/90 p-3 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">0–3 km SRH / SCP</span>
          <div className="text-xl font-bold text-fuchsia-400 mt-1 flex items-baseline gap-1">
            {effectiveSrh03} <span className="text-[10px] text-slate-400 font-normal">m²/s²</span>
          </div>
          <span className="text-[10px] text-slate-400 block mt-0.5">
            SCP {effectiveScp} · STP {effectiveStp}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/90 p-3 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Precip Water (PWAT)</span>
          <div className="text-xl font-bold text-emerald-400 mt-1 flex items-baseline gap-1">
            {sounding.precipitableWaterMm} <span className="text-[10px] text-slate-400 font-normal">mm</span>
          </div>
          <span className="text-[10px] text-slate-400 block mt-0.5">
            {sounding.precipitableWaterMm >= 40 ? 'Heavy Rain / Flash Flood' : 'Standard Moisture'}
          </span>
        </div>

        <div className="bg-[#0b1324] border border-slate-800/90 p-3 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider block">LCL / Cloud Base</span>
          <div className="text-xl font-bold text-cyan-300 mt-1 flex items-baseline gap-1">
            {effectiveLclM} <span className="text-[10px] text-slate-400 font-normal">m AGL</span>
          </div>
          <span className="text-[10px] text-slate-400 block mt-0.5">
            LFC: {effectiveLfcM}m · 0°C: {sounding.freezingLevelM}m
          </span>
        </div>
      </div>

      {/* ── WORKSPACE CONTENT AREA ── */}
      {activeTab === 'single' && (
        <SkewTDiagram
          sounding={sounding}
          stationName={activeStation.name}
          stationIcao={activeStation.icao}
          stationLat={activeStation.lat}
          unit={unit}
          onLiveMetricsChange={setLiveMetrics}
        />
      )}

      {activeTab === 'hodograph' && (
        <HodographViewer
          levels={effectiveLevels}
          station={activeStation}
          capeJkg={effectiveCapeJkg}
          cape03KmJkg={effectiveCape03KmJkg}
          cinJkg={effectiveCinJkg}
          lclM={effectiveLclM}
          dcapeJkg={effectiveDcapeJkg}
          unit={unit}
        />
      )}

      {activeTab === 'multi-station' && (
        <MultiStationSkewTComparison
          primaryStation={activeStation}
          unit={unit}
        />
      )}

      {activeTab === 'briefing' && (
        <div className="bg-[#0b1324] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-purple-400" />
                <span>Severe Convection Meteorological Briefing Dispatch</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Standardized synoptic briefing narrative &amp; research data downloads synthesized for severe weather forecasters.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadResearchFile('layers-csv')}
                className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Raw Layers CSV</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadResearchFile('indices-csv')}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Indices CSV</span>
              </button>
              <button
                type="button"
                onClick={handleCopyBriefing}
                className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-mono text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                {copiedBriefing ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedBriefing ? 'Briefing Copied' : 'Copy Briefing'}</span>
              </button>
            </div>
          </div>

          <div className="bg-[#060a14] border border-slate-800/90 rounded-xl p-4 font-mono text-xs leading-relaxed space-y-4 select-text">
            <div className="text-slate-400">
              [ OFFICIAL SYNOPTIC UPPER-AIR DISPATCH // IMSS WEATHERNOW COCKPIT ]
            </div>

            <div>
              <strong className="text-white block text-sm">
                STATION ID: {activeStation.icao} — {activeStation.city.toUpperCase()}, {activeStation.country.toUpperCase()}
              </strong>
              <span className="text-slate-400">
                COORDINATES: {activeStation.lat.toFixed(2)}°N, {activeStation.lon.toFixed(2)}°E · ELEVATION: {activeStation.elevationM}m MSL · SOUNDING TIMESTAMP: {sounding.timestamp}
              </span>
            </div>

            <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
              <span className="text-purple-300 font-bold block">1. CONVECTIVE ENVIRONMENT &amp; ROTATIONAL POTENTIAL:</span>
              <p className="text-slate-300 font-sans text-xs">
                {severeConvectionDiagnosis.headline}. {severeConvectionDiagnosis.details} The atmospheric sounding demonstrates an active {effectiveLiftMode} CAPE of <strong className="text-rose-400 font-mono">{effectiveCapeJkg} J/kg</strong>, with convective inhibition (CIN) computed at <strong className="text-sky-300 font-mono">{effectiveCinJkg} J/kg</strong>. Deep-layer 0–6 km shear is <strong className="text-amber-300 font-mono">{effectiveBulkShear06Kt} kt</strong> paired with <strong className="text-fuchsia-300 font-mono">{effectiveSrh03} m²/s²</strong> of 0–3 km storm-relative helicity (SCP: {effectiveScp}, STP: {effectiveStp}).
              </p>
            </div>

            <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
              <span className="text-cyan-300 font-bold block">2. MOISTURE PROFILE &amp; CONDENSATION LEVELS:</span>
              <p className="text-slate-300 font-sans text-xs">
                Total precipitable water across the vertical atmospheric column is <strong className="text-emerald-400 font-mono">{sounding.precipitableWaterMm} mm</strong>. The Lifting Condensation Level (LCL) sits at <strong className="text-white font-mono">{effectiveLclM} m</strong> above ground level, and the Level of Free Convection (LFC) resides at <strong className="text-white font-mono">{effectiveLfcM} m</strong>. The 0°C freezing level is positioned at <strong className="text-cyan-300 font-mono">{sounding.freezingLevelM} m</strong>, establishing a deep hail-growth corridor.
              </p>
            </div>

            <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
              <span className="text-amber-300 font-bold block">3. OPERATIONAL FORECASTER RECOMMENDATION:</span>
              <p className="text-slate-300 font-sans text-xs">
                Maintain continuous Doppler radar scanning on C/S-band radar networks for cell core intensification, hook echoes, and bounded weak echo regions (BWER). If diurnal heating exceeds the convective temperature or surface convergence triggers initiation, rapid cell intensification into multicell clusters or discrete supercells is anticipated. Issue prompt early warning alerts for severe convective wind gusts, localized flash flooding, and cloud-to-ground lightning discharge clusters.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
