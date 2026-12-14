import React, { useState, useEffect, useRef } from 'react';
import { 
  Search, MapPin, X, Compass, Loader2, History, Mountain, Waves, 
  Building2, ArrowRight, Check, Sparkles 
} from 'lucide-react';
import { 
  UniversalGeocodingService, 
  GeoLocationResult, 
  CURATED_LOCATIONS, 
  GeoFeatureType 
} from '../services/geocodingService';
import { WeatherStation, CurrentObservation, HourlyForecast, DailyForecast } from '../types/weather';
import { sanitizeTextInput } from '../utils/htmlEscape';

function isValidGeoLocationResult(item: unknown): item is GeoLocationResult {
  if (!item || typeof item !== 'object') return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.name === 'string' &&
    typeof r.fullName === 'string' &&
    typeof r.country === 'string' &&
    typeof r.lat === 'number' &&
    Number.isFinite(r.lat) &&
    r.lat >= -90 &&
    r.lat <= 90 &&
    typeof r.lon === 'number' &&
    Number.isFinite(r.lon) &&
    r.lon >= -180 &&
    r.lon <= 180
  );
}

interface GlobalSearchModalProps {
  isOpen: boolean;
  initialQuery?: string;
  onClose: () => void;
  onSelectLocation: (data: {
    station: WeatherStation;
    observation: CurrentObservation;
    hourly: HourlyForecast[];
    daily: DailyForecast[];
  }) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  initialQuery = '',
  onClose,
  onSelectLocation,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [activeCategory, setActiveCategory] = useState<'ALL' | 'ETHIOPIA' | 'CITY' | 'WOREDA' | 'MOUNTAIN' | 'RIVER'>('ALL');
  const [results, setResults] = useState<GeoLocationResult[]>(CURATED_LOCATIONS.slice(0, 10));
  const [isLoading, setIsLoading] = useState(false);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestingName, setIngestingName] = useState('');
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<GeoLocationResult[]>(() => {
    try {
      const stored = localStorage.getItem('imss_recent_searches');
      const parsed = stored ? JSON.parse(stored) : null;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(isValidGeoLocationResult);
        if (valid.length > 0) return valid;
      }
      return CURATED_LOCATIONS.slice(0, 4);
    } catch {
      return CURATED_LOCATIONS.slice(0, 4);
    }
  });

  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus input, sync initialQuery, and close on Escape
  useEffect(() => {
    if (!isOpen) return;
    if (initialQuery) {
      setQuery(initialQuery);
    }
    setTimeout(() => inputRef.current?.focus(), 50);

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, initialQuery, onClose]);

  // Debounced search
  useEffect(() => {
    if (!isOpen) return;

    if (!query.trim()) {
      setResults(CURATED_LOCATIONS.slice(0, 12));
      return;
    }

    setIsLoading(true);
    const handler = setTimeout(async () => {
      try {
        const found = await UniversalGeocodingService.searchLocations(query);
        setResults(found);
      } catch (err) {
        console.error('Search error:', err);
      } finally {
        setIsLoading(false);
      }
    }, 280);

    return () => clearTimeout(handler);
  }, [query, isOpen]);

  if (!isOpen) return null;

  // Filter results by category pill
  const filteredResults = results.filter((item) => {
    if (activeCategory === 'ALL') return true;
    if (activeCategory === 'ETHIOPIA') return item.country.toLowerCase() === 'ethiopia';
    if (activeCategory === 'CITY') return item.featureType === 'city' || item.featureType === 'town';
    if (activeCategory === 'WOREDA') return item.featureType === 'woreda' || item.featureType === 'region';
    if (activeCategory === 'MOUNTAIN') return item.featureType === 'mountain';
    if (activeCategory === 'RIVER') return item.featureType === 'river' || item.featureType === 'lake';
    return true;
  });

  const handleSelectResult = async (item: GeoLocationResult) => {
    setIngestError(null);
    setIsIngesting(true);
    setIngestingName(item.name);

    // Save to recents
    const updated = [item, ...recentSearches.filter((r) => r.id !== item.id)].slice(0, 6);
    setRecentSearches(updated);
    try {
      localStorage.setItem('imss_recent_searches', JSON.stringify(updated));
    } catch {}

    try {
      // Ingest live real-world weather telemetry
      const telemetry = await UniversalGeocodingService.fetchLiveWeatherForLocation(item);
      onSelectLocation(telemetry);
      onClose();
    } catch (e) {
      console.error('Telemetry ingest failed:', e);
      setIngestError('Unable to load live telemetry for this location. Please retry.');
    } finally {
      setIsIngesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-8 sm:pt-20 bg-black/80 backdrop-blur-md p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Global meteorological location search"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="bg-[#0b1324] border border-slate-700 w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]"
      >
        
        {/* ── TOP SEARCH INPUT HEADER ── */}
        <div className="p-3 sm:p-4 border-b border-slate-800 bg-[#090f1d] flex items-center gap-2.5 sm:gap-3">
          <Search className="w-5 h-5 text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            maxLength={120}
            aria-label="Search world cities, districts, rivers, peaks, or coordinates"
            onChange={(e) => setQuery(sanitizeTextInput(e.target.value, 120))}
            placeholder="Search any world city, woreda, river (Abay, Awash), mountain (Ras Dashen), or coordinates (9.03, 38.74)..."
            className="bg-transparent border-none text-slate-100 placeholder-slate-500 outline-none w-full text-sm font-sans"
          />
          {isLoading && <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />}
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-slate-400 hover:text-white p-1 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-mono bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1 rounded-md ml-1"
          >
            ESC
          </button>
        </div>

        {ingestError && (
          <div className="px-4 py-2 bg-rose-950/70 border-b border-rose-500/40 text-xs font-mono text-rose-200 flex items-center justify-between">
            <span>{ingestError}</span>
            <button
              type="button"
              onClick={() => setIngestError(null)}
              className="text-rose-300 hover:text-white ml-2"
            >
              ✕
            </button>
          </div>
        )}

        {/* ── CATEGORY FILTER PILLS ── */}
        <div className="px-4 py-2 bg-[#080d1a] border-b border-slate-800/80 flex items-center gap-2 overflow-x-auto scrollbar-none text-xs font-mono">
          <span className="text-slate-400 text-[11px] uppercase mr-1 shrink-0">Filter:</span>
          {[
            { id: 'ALL', label: 'All Places' },
            { id: 'ETHIOPIA', label: '🇪🇹 Ethiopia Local' },
            { id: 'WOREDA', label: '📍 Woredas & Districts' },
            { id: 'MOUNTAIN', label: '⛰️ Mountains & Peaks' },
            { id: 'RIVER', label: '🌊 Rivers & Lakes' },
            { id: 'CITY', label: '🏙️ Cities & Towns' },
          ].map((cat) => (
            <button
              key={cat.id}
              onClick={() => setActiveCategory(cat.id as any)}
              className={`px-2.5 py-1 rounded-full whitespace-nowrap transition-colors shrink-0 text-[11px] ${
                activeCategory === cat.id
                  ? 'bg-cyan-600 text-white font-bold shadow-sm'
                  : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* ── LOADING TELEMETRY OVERLAY ── */}
        {isIngesting && (
          <div className="p-6 bg-cyan-950/40 border-b border-cyan-500/40 flex items-center justify-center gap-3 text-cyan-300 text-xs font-mono">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Ingesting live meteorological radar & thermodynamic telemetry for <strong>{ingestingName}</strong>...</span>
          </div>
        )}

        {/* ── RESULTS LIST ── */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60 p-2 space-y-1">
          {filteredResults.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs font-mono space-y-2">
              <p>No locations matched "{query}".</p>
              <p className="text-[11px] text-slate-400">
                Tip: You can search by coordinate (e.g. <span className="text-cyan-400">13.23, 38.36</span>) or try searching "Abay River", "Ras Dashen", "Kirkos Woreda", or "Bahir Dar".
              </p>
            </div>
          ) : (
            filteredResults.map((item) => (
              <div
                key={item.id}
                onClick={() => handleSelectResult(item)}
                className="p-3 hover:bg-slate-800/70 rounded-xl cursor-pointer transition-colors flex items-center justify-between group"
              >
                <div className="flex items-center gap-3 min-w-0 pr-3">
                  <span className="text-xl shrink-0 p-2 bg-slate-900 border border-slate-800 rounded-lg group-hover:border-cyan-500/60 transition-colors">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors truncate">
                        {item.name}
                      </h4>
                      <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700/80 text-cyan-400 shrink-0">
                        {item.featureLabel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 truncate mt-0.5 font-sans">
                      {item.fullName}
                    </p>
                  </div>
                </div>

                <div className="text-right font-mono text-xs shrink-0 flex items-center gap-3">
                  <div className="hidden sm:block text-[11px] text-slate-400">
                    <div>{item.elevationM} m AGL</div>
                    <div className="text-[10px] text-slate-400">{item.lat.toFixed(2)}°N, {item.lon.toFixed(2)}°E</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-400 group-hover:translate-x-1 transition-all" />
                </div>
              </div>
            ))
          )}
        </div>

        {/* ── FOOTER TELEMETRY HINT ── */}
        <div className="p-3 bg-[#080d1a] border-t border-slate-800 text-[11px] font-mono text-slate-400 flex flex-wrap items-center justify-between gap-1.5">
          <span>Global Geocoding via Open-Meteo &amp; OpenStreetMap Nominatim</span>
          <span className="text-cyan-400">Instant Telemetry Ingestion Active</span>
        </div>

      </div>
    </div>
  );
};
