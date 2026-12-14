import React, { useState, useEffect, useRef } from 'react';
import { 
  Radio, Map, Bot, Calendar, Database, AlertTriangle, 
  Compass, Search, Bell, Clock, ChevronDown, Check, 
  SlidersHorizontal, Layers, FileText, Terminal, Home, Globe, Sun, Activity, Menu, X, Printer, Info
} from 'lucide-react';
import { ViewMode, UnitSystem, WeatherStation } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import { PWAInstallButton } from './PWAInstallControls';

interface TopNavProps {
  currentView: ViewMode;
  onSwitchView: (view: ViewMode) => void;
  unit: UnitSystem;
  onToggleUnit: () => void;
  activeStation: WeatherStation;
  onSelectStation: (st: WeatherStation) => void;
  alertCount: number;
  onOpenSearchModal: (prefill?: string) => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  currentView,
  onSwitchView,
  unit,
  onToggleUnit,
  activeStation,
  onSelectStation,
  alertCount,
  onOpenSearchModal,
}) => {
  const [clockStr, setClockStr] = useState('');
  const [inlineSearch, setInlineSearch] = useState('');
  const [isStationDropdownOpen, setIsStationDropdownOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [expandedDrawerSections, setExpandedDrawerSections] = useState<{
    primary: boolean;
    modules: boolean;
    stations: boolean;
  }>({ primary: true, modules: true, stations: false });
  const drawerSwipeStartXRef = useRef<number | null>(null);
  const stationDropdownRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const stations = MeteorologicalApiService.getStations();

  const toggleDrawerSection = (section: 'primary' | 'modules' | 'stations') => {
    setExpandedDrawerSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  // Dynamic live clock with UTC & Local time
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const datePart = now.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      const timePart = now.toLocaleTimeString('en-US', { 
        hour12: false, 
        hour: '2-digit', 
        minute: '2-digit', 
        second: '2-digit' 
      });
      setClockStr(`${datePart} · ${timePart} UTC`);
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Close dropdowns on outside click and Escape key
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (stationDropdownRef.current && !stationDropdownRef.current.contains(e.target as Node)) {
        setIsStationDropdownOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsStationDropdownOpen(false);
        setIsMoreMenuOpen(false);
        setIsMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const primaryNavItems: { id: ViewMode; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', icon: Sun },
    { id: 'ops', label: 'Ops Desk', icon: Activity },
    { id: 'meteo', label: 'Meteo Intel', icon: Globe },
    { id: 'maps', label: 'GPS Map', icon: Map },
    { id: 'imss', label: 'Radar', icon: Radio },
    { id: 'ai', label: 'AI Forecast', icon: Bot },
    { id: 'sounding', label: 'Skew-T', icon: Activity },
    { id: 'forecast', label: 'Forecast', icon: Calendar },
    { id: 'analytics', label: 'Climate Telemetry', icon: Database },
    { id: 'alerts', label: 'Warnings', icon: AlertTriangle },
  ];

  const secondaryNavItems: { id: ViewMode; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'about', label: 'About System & Architecture', icon: Info },
    { id: 'disaster', label: 'Global Disaster Monitoring', icon: AlertTriangle },
    { id: 'warsaw', label: 'Warsaw Climate Analysis', icon: Calendar },
    { id: 'home', label: 'Operational Portal', icon: Home },
    { id: 'reports', label: 'WMO Synoptic Reports', icon: FileText },
    { id: 'briefing', label: 'Station Briefing Export', icon: Printer },
    { id: 'sql', label: 'SQL / ERA5 Analytics', icon: Terminal },
    { id: 'settings', label: 'System Preferences', icon: SlidersHorizontal },
  ];

  const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInlineSearch('');
    onOpenSearchModal(val);
  };

  return (
    <header
      role="banner"
      className="h-14 bg-[#090f1e] border-b border-slate-800/80 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-3 text-slate-200 select-none shrink-0 z-40 relative"
    >
      
      {/* ── 1. BRAND ZONE (Meteo Intelligence + IMSS Monogram + Mobile Hamburger) ── */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          className="lg:hidden min-h-[40px] min-w-[40px] p-2 rounded-lg bg-slate-800/80 border border-slate-700 text-cyan-400 hover:text-white transition-colors flex items-center justify-center"
          aria-label="Open Navigation Menu"
          aria-expanded={isMobileMenuOpen}
          aria-controls="mobile-navigation-drawer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => onSwitchView('home')}
          className="flex items-center gap-2.5 text-left group focus:outline-none"
          title="Open Meteo Intelligence Command Portal"
        >
          <div className="flex items-center justify-center w-8.5 h-8.5 rounded-full bg-gradient-to-br from-cyan-500/20 via-sky-500/10 to-teal-500/15 border border-cyan-400/50 text-cyan-300 group-hover:border-cyan-300 transition-colors shadow-sm">
            <svg viewBox="0 0 24 24" className="w-4.5 h-4.5 stroke-current fill-none" strokeWidth="2">
              <circle cx="12" cy="12" r="9" className="text-cyan-400/80" />
              <path d="M4 13c2.5-3 5.5 3 8 0s5.5 3 8 0" className="text-emerald-400" strokeLinecap="round" />
              <path d="M5 9c2.5-2 4.5 2 7 0s4.5 2 7 0" className="text-sky-300" strokeLinecap="round" />
            </svg>
          </div>
          <div className="hidden sm:flex lg:hidden 2xl:flex flex-col">
            <span className="text-xs font-bold font-mono tracking-wider text-slate-100 group-hover:text-cyan-300 transition-colors whitespace-nowrap">
              METEO INTELLIGENCE
            </span>
            <span className="hidden 2xl:block text-[10px] font-mono tracking-widest text-slate-400 uppercase whitespace-nowrap">
              IMSS WeatherNow Operations
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchView('about')}
          className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono transition-colors border ${
            currentView === 'about'
              ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/60 font-bold shadow-xs'
              : 'bg-[#060a14] border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
          }`}
          title="About IMSS WeatherNow Enterprise System & Architecture"
        >
          <Info className="w-3.5 h-3.5 text-cyan-400" />
          <span>About</span>
        </button>
      </div>

      {/* ── 2. CENTER NAVIGATION ZONE (Disciplined Aerospace Cockpit Tabs) ── */}
      <nav aria-label="Primary meteorological workspaces" className="hidden lg:flex items-center gap-0.5 bg-[#060a14] border border-slate-800/90 p-1 rounded-lg shrink-0">
        {primaryNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;
          const isAi = item.id === 'ai';
          const isAlert = item.id === 'alerts';

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSwitchView(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`px-1.5 xl:px-2 py-1.5 rounded-md text-[11px] xl:text-xs font-medium transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${
                isActive
                  ? isAlert
                    ? 'bg-rose-600 text-white font-semibold shadow-sm'
                    : 'bg-cyan-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : isAi ? 'text-sky-400' : isAlert ? 'text-rose-400' : 'text-cyan-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}

        {/* More Workspaces Dropdown */}
        <div className="relative" ref={moreMenuRef}>
          <button
            type="button"
            onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
            aria-haspopup="menu"
            aria-expanded={isMoreMenuOpen}
            className={`px-2 py-1.5 rounded-md text-[11px] xl:text-xs font-medium transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${
              secondaryNavItems.some(item => item.id === currentView)
                ? 'bg-slate-800 text-cyan-300 font-semibold border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
            }`}
            title="More Meteorological Modules"
          >
            <Layers className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden 2xl:inline">Modules</span>
            <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform ${isMoreMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {isMoreMenuOpen && (
            <div className="absolute top-full right-0 mt-1.5 w-56 bg-[#0b1324] border border-slate-700/80 rounded-xl shadow-2xl p-1.5 z-50 text-xs space-y-0.5">
              <div className="px-2.5 py-1 text-[10px] font-mono uppercase text-slate-400 tracking-wider">
                Operational Modules
              </div>
              {secondaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSwitchView(item.id);
                      setIsMoreMenuOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center gap-2.5 ${
                      isActive
                        ? 'bg-cyan-600 text-white font-semibold'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </nav>

      {/* ── 3. ALWAYS-VISIBLE SEARCH BAR + RIGHT UTILITY ZONE ── */}
      <div className="flex items-center gap-2 flex-1 lg:flex-none justify-end min-w-0">
        
        {/* Interactive Global Search Bar (Always visible on all screen sizes) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onOpenSearchModal(inlineSearch);
          }}
          className="flex items-center bg-[#060a14] hover:bg-[#0c1424] border border-cyan-500/50 hover:border-cyan-400 focus-within:border-cyan-400 rounded-lg px-2 sm:px-2.5 h-8.5 w-full max-w-[230px] sm:w-52 lg:w-48 xl:w-56 text-xs transition-colors shadow-sm min-w-[72px] sm:min-w-[140px]"
          title="Search any world city, woreda, river, mountain, or coordinate (⌘K)"
        >
          <Search className="w-3.5 h-3.5 text-cyan-400 mr-1.5 sm:mr-2 shrink-0" />
          <input
            type="text"
            value={inlineSearch}
            onClick={() => onOpenSearchModal(inlineSearch)}
            onChange={handleSearchInputChange}
            placeholder="Search..."
            aria-label="Global location search"
            className="bg-transparent border-none text-slate-100 placeholder-slate-400 outline-none w-full text-xs font-sans min-w-0 cursor-pointer"
          />
          <kbd className="hidden xl:inline text-[9px] font-mono bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded border border-slate-700 ml-1 shrink-0">
            ⌘K
          </kbd>
        </form>

        {/* Active Station Selector */}
        <div className="relative shrink-0" ref={stationDropdownRef}>
          <button
            type="button"
            onClick={() => setIsStationDropdownOpen(!isStationDropdownOpen)}
            aria-haspopup="listbox"
            aria-expanded={isStationDropdownOpen}
            aria-label={`Select observing station node, currently ${activeStation.icao}`}
            className="h-8.5 px-2.5 bg-slate-900/90 border border-slate-700 hover:border-cyan-500 rounded-lg text-xs font-mono text-slate-200 transition-colors flex items-center gap-1.5 shadow-sm"
            title="Switch Active Observation Node"
          >
            <Compass className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="font-semibold text-white">{activeStation.icao}</span>
            <span className="text-slate-400 hidden 2xl:inline">· {activeStation.city}</span>
            <ChevronDown className="w-3 h-3 text-slate-400 ml-0.5" />
          </button>

          {isStationDropdownOpen && (
            <div className="absolute top-full right-0 mt-1.5 w-64 bg-[#0b1324] border border-slate-700 rounded-xl shadow-2xl p-1.5 z-50 font-mono text-xs space-y-0.5 max-h-80 overflow-y-auto">
              <div className="px-2.5 py-1 text-[10px] text-slate-400 uppercase tracking-wider flex items-center justify-between">
                <span>Select Weather Station Node</span>
                <span className="text-cyan-400 font-bold">{stations.length}</span>
              </div>
              {stations.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    onSelectStation(st);
                    setIsStationDropdownOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors flex items-center justify-between ${
                    st.id === activeStation.id
                      ? 'bg-cyan-600 text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {st.id === activeStation.id && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                    <span className="font-semibold">{st.icao}</span>
                    <span className="text-slate-400">· {st.city}</span>
                  </div>
                  <span className="text-[10px] text-slate-400">{st.country}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Hazard Bulletins Button (Accessible on Mobile & Desktop) */}
        <button
          type="button"
          onClick={() => onSwitchView('alerts')}
          className="h-8.5 flex items-center gap-1 sm:gap-1.5 bg-slate-900/90 border border-slate-700 hover:border-rose-500/70 px-2 sm:px-2.5 rounded-lg text-xs font-mono text-slate-200 transition-colors shadow-sm shrink-0"
          title="Active Multi-Hazard Early Warnings"
          aria-label={`Active Early Warnings (${alertCount})`}
        >
          <Bell className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="hidden xl:inline">Alerts</span>
          <span className="text-rose-400 font-bold tabular-nums text-[11px] sm:text-xs">({alertCount})</span>
        </button>

        {/* Unit Toggle °C / °F */}
        <button
          type="button"
          onClick={onToggleUnit}
          aria-label={`Toggle measurement units, currently ${unit === 'metric' ? 'Metric Celsius' : 'Imperial Fahrenheit'}`}
          className="h-8.5 px-2.5 bg-slate-900/90 border border-slate-700 hover:border-cyan-500 rounded-lg text-xs font-mono font-bold text-cyan-400 transition-colors shadow-sm shrink-0"
          title="Toggle Metric (°C) / Imperial (°F) Units"
        >
          {unit === 'metric' ? '°C' : '°F'}
        </button>

        {/* PWA Install Prompt Button (Desktop & Tablet Toolbar) */}
        <div className="hidden sm:flex shrink-0">
          <PWAInstallButton compact />
        </div>

        {/* Live Dynamic Clock */}
        <div className="h-8.5 hidden 2xl:flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-400 bg-slate-900/40 border border-slate-800/80 px-2.5 rounded-lg shrink-0">
          <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>{clockStr}</span>
        </div>

      </div>

      {/* Mobile & Tablet Collapsible Slide-over Navigation Drawer */}
      {isMobileMenuOpen && (
        <div
          id="mobile-navigation-drawer"
          className="fixed inset-0 z-50 flex bg-black/70 backdrop-blur-sm lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation menu"
          onTouchStart={(e) => {
            drawerSwipeStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (drawerSwipeStartXRef.current !== null && e.changedTouches[0]) {
              const deltaX = e.changedTouches[0].clientX - drawerSwipeStartXRef.current;
              if (deltaX < -60) {
                setIsMobileMenuOpen(false);
              }
            }
            drawerSwipeStartXRef.current = null;
          }}
        >
          <div className="w-80 max-w-[88vw] bg-[#0b1324] border-r border-slate-700 h-full p-4 flex flex-col justify-between overflow-y-auto shadow-2xl">
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-center w-8 h-8 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-cyan-300">
                    <Globe className="w-4 h-4" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-xs font-bold font-mono tracking-wider text-white">
                      METEO INTELLIGENCE
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Swipe left to close
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="min-h-[44px] min-w-[44px] p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
                  aria-label="Close Navigation Menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Quick Unit & Search Controls for One-Handed Phone Ergonomics */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onToggleUnit();
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[#060a14] border border-slate-800 hover:border-cyan-500/60 text-xs font-mono text-cyan-300 font-semibold flex items-center justify-between"
                >
                  <span>Units</span>
                  <span className="text-white">{unit === 'metric' ? '°C / km/h' : '°F / mph'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onOpenSearchModal('');
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[#060a14] border border-slate-800 hover:border-cyan-500/60 text-xs font-mono text-slate-200 flex items-center justify-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Find Place</span>
                </button>
              </div>

              {/* Collapsible Section 1: Primary Command Views */}
              <div className="space-y-1 pt-1 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => toggleDrawerSection('primary')}
                  aria-expanded={expandedDrawerSections.primary}
                  className="w-full min-h-[40px] flex items-center justify-between text-[11px] font-mono uppercase text-slate-300 px-2 py-1.5 tracking-wider hover:text-white rounded-lg hover:bg-slate-800/40"
                >
                  <span>Primary Command Views ({primaryNavItems.length})</span>
                  <ChevronDown
                    className={`w-4 h-4 text-cyan-400 transition-transform ${
                      expandedDrawerSections.primary ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {expandedDrawerSections.primary && (
                  <div className="space-y-1">
                    {primaryNavItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = currentView === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onSwitchView(item.id);
                            setIsMobileMenuOpen(false);
                          }}
                          className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-xl transition-colors flex items-center justify-between gap-3 text-sm sm:text-xs font-medium ${
                            isActive
                              ? 'bg-cyan-600 text-white font-semibold'
                              : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : item.id === 'alerts' ? 'text-rose-400' : 'text-cyan-400'}`} />
                            <span>{item.label}</span>
                          </span>
                          {item.id === 'alerts' && (
                            <span className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold tabular-nums ${isActive ? 'bg-white/20 text-white' : 'bg-rose-950 text-rose-300 border border-rose-700/70'}`}>
                              {alertCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible Section 2: Operational Modules */}
              <div className="space-y-1 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => toggleDrawerSection('modules')}
                  aria-expanded={expandedDrawerSections.modules}
                  className="w-full min-h-[40px] flex items-center justify-between text-[11px] font-mono uppercase text-slate-300 px-2 py-1.5 tracking-wider hover:text-white rounded-lg hover:bg-slate-800/40"
                >
                  <span>Operational Modules ({secondaryNavItems.length})</span>
                  <ChevronDown
                    className={`w-4 h-4 text-cyan-400 transition-transform ${
                      expandedDrawerSections.modules ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {expandedDrawerSections.modules && (
                  <div className="space-y-1">
                    {secondaryNavItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = currentView === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onSwitchView(item.id);
                            setIsMobileMenuOpen(false);
                          }}
                          className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-xl transition-colors flex items-center gap-3 text-sm sm:text-xs font-medium ${
                            isActive
                              ? 'bg-cyan-600 text-white font-semibold'
                              : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                          }`}
                        >
                          <Icon className="w-4 h-4 text-cyan-400 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible Section 3: Observing Station Nodes */}
              <div className="space-y-1 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => toggleDrawerSection('stations')}
                  aria-expanded={expandedDrawerSections.stations}
                  className="w-full min-h-[40px] flex items-center justify-between text-[11px] font-mono uppercase text-slate-300 px-2 py-1.5 tracking-wider hover:text-white rounded-lg hover:bg-slate-800/40"
                >
                  <span>Stations ({activeStation.icao})</span>
                  <ChevronDown
                    className={`w-4 h-4 text-cyan-400 transition-transform ${
                      expandedDrawerSections.stations ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {expandedDrawerSections.stations && (
                  <div className="space-y-1">
                    {stations.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          onSelectStation(st);
                          setIsMobileMenuOpen(false);
                        }}
                        className={`w-full min-h-[44px] text-left px-3 py-2 rounded-xl font-mono text-xs flex items-center justify-between ${
                          st.id === activeStation.id
                            ? 'bg-cyan-600 text-white font-semibold'
                            : 'text-slate-300 hover:bg-slate-800/80'
                        }`}
                      >
                        <span className="truncate">{st.icao} · {st.city}</span>
                        <span className="text-[10px] opacity-80 shrink-0 ml-2">{st.country}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-4 mt-3 border-t border-slate-800 space-y-2.5">
              <PWAInstallButton fullWidth />
              <div className="text-[11px] font-mono text-slate-400 text-center">
                <span>IMSS WeatherNow Enterprise</span>
              </div>
            </div>
          </div>
          <div className="flex-1" onClick={() => setIsMobileMenuOpen(false)}></div>
        </div>
      )}

    </header>
  );
};

