import React, { useState, useEffect, Suspense } from 'react';
import { ViewMode, UnitSystem, WeatherStation, CurrentObservation, HourlyForecast, DailyForecast } from './types/weather';
import { MeteorologicalApiService } from './services/metApi';
import { TopNav } from './components/TopNav';
import { AerospaceRibbon } from './components/AerospaceRibbon';
import { PreferencesModal } from './components/PreferencesModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { ChemMetDispersionWidget } from './components/ChemMetDispersionWidget';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineFieldControl } from './components/PWAInstallControls';
import { lazyWithRetry } from './utils/lazyWithRetry';

import { RadarWorkstation } from './components/RadarWorkstation';
import { ForecastStudio } from './components/ForecastStudio';
import { ClimateRetrieval } from './components/ClimateRetrieval';
import { EarlyWarnings } from './components/EarlyWarnings';
import { GisMapStudio } from './components/GisMapStudio';
import { AiWeatherForecaster } from './components/AiWeatherForecaster';
import { MeteoIntelligenceWorkspace } from './components/MeteoIntelligenceWorkspace';
import { WeatherOverviewDashboard } from './components/WeatherOverviewDashboard';
import { WeatherOpsWorkspace } from './components/WeatherOpsWorkspace';
import { SkewTSoundingWorkspace } from './components/SkewTSoundingWorkspace';

// Secondary workspaces remain code-split with automatic retry + idle prefetching
const SqlWorkbench = lazyWithRetry(() => import('./components/SqlWorkbench').then((m) => ({ default: m.SqlWorkbench })));
const WmoReports = lazyWithRetry(() => import('./components/WmoReports').then((m) => ({ default: m.WmoReports })));
const PortalHome = lazyWithRetry(() => import('./components/PortalHome').then((m) => ({ default: m.PortalHome })));
const WarsawWeatherAnalysis = lazyWithRetry(() => import('./components/WarsawWeatherAnalysis').then((m) => ({ default: m.WarsawWeatherAnalysis })));
const GlobalDisasterMonitoring = lazyWithRetry(() => import('./components/GlobalDisasterMonitoring').then((m) => ({ default: m.GlobalDisasterMonitoring })));
const StationBriefingExport = lazyWithRetry(() => import('./components/StationBriefingExport').then((m) => ({ default: m.StationBriefingExport })));
const AboutSystem = lazyWithRetry(() => import('./components/AboutSystem').then((m) => ({ default: m.AboutSystem })));

const WorkspaceLoader: React.FC = () => (
  <div className="flex-1 flex flex-col items-center justify-center bg-[#070b14] text-slate-300 gap-3 font-mono text-xs">
    <div className="w-8 h-8 rounded-full border-2 border-cyan-500/30 border-t-cyan-400 animate-spin" />
    <span className="tracking-wider uppercase text-slate-400">Initializing Meteorological Workspace...</span>
  </div>
);

export default function App() {
  const stations = MeteorologicalApiService.getStations();
  const [currentView, setCurrentView] = useState<ViewMode>('meteo');
  const [activeStation, setActiveStation] = useState<WeatherStation>(stations[0]);
  const [unit, setUnit] = useState<UnitSystem>(() => {
    try {
      const saved = localStorage.getItem('imss_unit_system_v1');
      return saved === 'imperial' ? 'imperial' : 'metric';
    } catch {
      return 'metric';
    }
  });
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [initialSearchQuery, setInitialSearchQuery] = useState('');
  const [, setTelemetryVersion] = useState(0);
  const alerts = MeteorologicalApiService.getAlerts();

  // Persist unit preference
  useEffect(() => {
    try {
      localStorage.setItem('imss_unit_system_v1', unit);
    } catch {
      // ignore storage errors
    }
  }, [unit]);

  // Automatically hydrate live real-world Open-Meteo telemetry for active station
  useEffect(() => {
    let cancelled = false;
    MeteorologicalApiService.hydrateStationLive(activeStation).then((updated) => {
      if (!cancelled && updated) {
        setTelemetryVersion((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeStation]);

  // Prefetch secondary lazy-loaded modules during browser idle time
  useEffect(() => {
    const timer = setTimeout(() => {
      import('./components/SqlWorkbench').catch(() => {});
      import('./components/WmoReports').catch(() => {});
      import('./components/PortalHome').catch(() => {});
      import('./components/WarsawWeatherAnalysis').catch(() => {});
      import('./components/GlobalDisasterMonitoring').catch(() => {});
      import('./components/StationBriefingExport').catch(() => {});
      import('./components/AboutSystem').catch(() => {});
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  // Global Keyboard Shortcut: Cmd+K / Ctrl+K opens the Universal Geographic Search Modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchModalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Expose global window hooks for compatibility with legacy controls
  useEffect(() => {
    (window as any).switchView = (view: string) => {
      if (view === 'settings') {
        setIsPreferencesOpen(true);
        return;
      }
      if (['overview', 'ops', 'meteo', 'imss', 'sounding', 'forecast', 'analytics', 'alerts', 'maps', 'reports', 'briefing', 'sql', 'ai', 'warsaw', 'disaster', 'home', 'about'].includes(view)) {
        setCurrentView(view as ViewMode);
      } else if (view === 'skewt' || view === 'skew-t' || view === 'sounding') {
        setCurrentView('sounding');
      } else if (view === 'dashboard') {
        setCurrentView('meteo');
      } else if (view === 'admin') {
        setCurrentView('sql');
      } else if (view === 'system' || view === 'info') {
        setCurrentView('about');
      }
    };

    (window as any).searchCity = (query: string) => {
      setInitialSearchQuery(query || '');
      setIsSearchModalOpen(true);
    };
  }, []);

  const handleOpenSearchModal = (prefill?: string) => {
    if (typeof prefill === 'string') {
      setInitialSearchQuery(prefill);
    }
    setIsSearchModalOpen(true);
  };

  const handleSwitchView = (view: ViewMode) => {
    if (view === 'settings') {
      setIsPreferencesOpen(true);
    } else {
      setCurrentView(view);
    }
  };

  const handleToggleUnit = () => {
    setUnit((prev) => (prev === 'metric' ? 'imperial' : 'metric'));
  };

  const handleSelectLocation = (data: {
    station: WeatherStation;
    observation: CurrentObservation;
    hourly: HourlyForecast[];
    daily: DailyForecast[];
  }) => {
    MeteorologicalApiService.registerDynamicLocation(
      data.station,
      data.observation,
      data.hourly,
      data.daily
    );
    setActiveStation(data.station);
    if (currentView === 'home') {
      setCurrentView('maps');
    }
  };

  return (
    <div className="flex flex-col h-dvh w-full overflow-hidden print:h-auto print:w-full print:overflow-visible bg-[#070b14] print:bg-white text-slate-100 print:text-slate-900 font-sans">
      <a
        href="#main-workspace"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-cyan-600 focus:text-white focus:font-mono focus:text-xs focus:shadow-xl"
      >
        Skip to main meteorological workspace
      </a>

      {/* ── 1. UNIFIED ENTERPRISE MASTER NAVIGATION BAR ── */}
      <div className="no-print">
        <TopNav
          currentView={currentView}
          onSwitchView={handleSwitchView}
          unit={unit}
          onToggleUnit={handleToggleUnit}
          activeStation={activeStation}
          onSelectStation={setActiveStation}
          alertCount={alerts.length}
          onOpenSearchModal={handleOpenSearchModal}
        />
      </div>

      {/* ── 2. AEROSPACE LIVE STATUS RIBBON ── */}
      <div className="no-print">
        <AerospaceRibbon station={activeStation} />
      </div>

      {/* ── 3. MAIN WORKSPACE VIEWPORT (Code-Split & Error-Isolated) ── */}
      <main
        id="main-workspace"
        tabIndex={-1}
        role="main"
        aria-label="Meteorological Operations Workspace"
        className="flex-1 flex overflow-hidden relative print:overflow-visible print:block print:h-auto focus:outline-none"
      >
        <ErrorBoundary resetKey={`${currentView}-${activeStation.id}`} onResetToDefault={() => setCurrentView('meteo')}>
          <Suspense fallback={<WorkspaceLoader />}>
            {currentView === 'overview' && (
              <WeatherOverviewDashboard
                station={activeStation}
                unit={unit}
                onToggleUnit={handleToggleUnit}
                onSelectStation={setActiveStation}
                onSwitchView={handleSwitchView}
                onOpenSearchModal={handleOpenSearchModal}
              />
            )}

            {currentView === 'ops' && (
              <WeatherOpsWorkspace
                station={activeStation}
                unit={unit}
                onSelectStation={setActiveStation}
                onSwitchView={handleSwitchView}
                onOpenSearchModal={handleOpenSearchModal}
              />
            )}

            {currentView === 'meteo' && (
              <MeteoIntelligenceWorkspace
                station={activeStation}
                unit={unit}
                onSelectStation={setActiveStation}
                onSwitchView={handleSwitchView}
                onOpenSearchModal={handleOpenSearchModal}
              />
            )}

            {currentView === 'imss' && (
              <RadarWorkstation
                station={activeStation}
                unit={unit}
                onSelectStation={setActiveStation}
                onOpenAlerts={() => setCurrentView('alerts')}
              />
            )}

            {currentView === 'sounding' && (
              <SkewTSoundingWorkspace
                station={activeStation}
                unit={unit}
                onSelectStation={setActiveStation}
                onSwitchView={handleSwitchView}
              />
            )}

            {currentView === 'forecast' && (
              <ForecastStudio station={activeStation} unit={unit} onSwitchView={handleSwitchView} />
            )}

            {currentView === 'analytics' && (
              <ClimateRetrieval station={activeStation} unit={unit} />
            )}

            {currentView === 'alerts' && (
              <EarlyWarnings station={activeStation} />
            )}

            {currentView === 'sql' && (
              <SqlWorkbench station={activeStation} />
            )}

            {currentView === 'reports' && (
              <WmoReports
                station={activeStation}
                unit={unit}
                onOpenBriefingExport={() => setCurrentView('briefing')}
              />
            )}

            {currentView === 'briefing' && (
              <StationBriefingExport
                station={activeStation}
                unit={unit}
                onBackToReports={() => setCurrentView('reports')}
              />
            )}

            {currentView === 'maps' && (
              <GisMapStudio
                station={activeStation}
                unit={unit}
                onSelectStation={setActiveStation}
                onSwitchView={handleSwitchView}
              />
            )}

            {currentView === 'ai' && (
              <AiWeatherForecaster
                station={activeStation}
                unit={unit}
                onOpenAlerts={() => setCurrentView('alerts')}
                onSwitchView={handleSwitchView}
              />
            )}

            {currentView === 'home' && (
              <PortalHome
                unit={unit}
                onSelectStation={setActiveStation}
                onSwitchView={handleSwitchView}
                onOpenSearchModal={() => handleOpenSearchModal()}
              />
            )}

            {currentView === 'warsaw' && (
              <WarsawWeatherAnalysis
                station={activeStation}
                unit={unit}
                onClose={() => setCurrentView('meteo')}
              />
            )}

            {currentView === 'disaster' && (
              <GlobalDisasterMonitoring
                station={activeStation}
                unit={unit}
                onClose={() => setCurrentView('meteo')}
              />
            )}

            {currentView === 'about' && (
              <AboutSystem
                station={activeStation}
                unit={unit}
                onSwitchView={handleSwitchView}
                onSelectStation={setActiveStation}
              />
            )}
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* ── UNIVERSAL GLOBAL GEOGRAPHIC SEARCH MODAL ── */}
      <GlobalSearchModal
        isOpen={isSearchModalOpen}
        initialQuery={initialSearchQuery}
        onClose={() => {
          setIsSearchModalOpen(false);
          setInitialSearchQuery('');
        }}
        onSelectLocation={handleSelectLocation}
      />

      {/* ── PREFERENCES MODAL ── */}
      {isPreferencesOpen && (
        <PreferencesModal
          unit={unit}
          onSetUnit={setUnit}
          onClose={() => setIsPreferencesOpen(false)}
        />
      )}

      {/* ── CHEM-MET DISPERSION FLOATING WIDGET ── */}
      <div className="no-print">
        <ChemMetDispersionWidget station={activeStation} unit={unit} />
      </div>

      {/* ── OFFLINE FIELD CACHE & CONNECTIVITY INDICATOR ── */}
      <OfflineFieldControl station={activeStation} alerts={alerts} />

    </div>
  );
}
