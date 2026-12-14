import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Crosshair,
  Download,
  Droplets,
  Eye,
  FileText,
  Gauge,
  GitCompare,
  MapPin,
  Maximize2,
  Minus,
  Moon,
  Plane,
  Plus,
  Radio,
  Search,
  ShieldAlert,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Wind,
  Zap,
} from 'lucide-react';
import {
  UnitSystem,
  ViewMode,
  WeatherStation,
} from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import {
  calculateHeatIndex,
  cToF,
  formatPressure,
  formatTemp,
  formatWind,
  hpaToInHg,
  kmhToMph,
} from '../utils/metCalculations';
import {
  generateStationLightningStrikes,
  safeSetView,
  triggerTextDownload,
} from '../utils/spatialExport';

interface WeatherOverviewDashboardProps {
  station: WeatherStation;
  unit: UnitSystem;
  onToggleUnit: () => void;
  onSelectStation: (station: WeatherStation) => void;
  onSwitchView: (view: ViewMode) => void;
  onOpenSearchModal: (prefill?: string) => void;
}

/**
 * Astronomical Sunrise & Sunset approximation using solar declination + hour angle
 */
function computeSolarTimes(
  lat: number,
  lon: number,
  now: Date
): { sunrise: string; sunset: string; progressPct: number; isDaylight: boolean; remainingText: string } {
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
  const diff = now.getTime() - startOfYear.getTime();
  const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));

  const latRad = (lat * Math.PI) / 180;
  const decl = 0.409 * Math.sin(((2 * Math.PI) / 365) * dayOfYear - 1.39);
  const cosOmega = Math.max(-0.98, Math.min(0.98, -Math.tan(latRad) * Math.tan(decl)));
  const omegaHours = (Math.acos(cosOmega) * 180) / Math.PI / 15;

  const tzOffsetHours = Math.round(lon / 15);
  const solarNoonLocal = 12 - (lon - tzOffsetHours * 15) / 15;

  const sunriseHr = (solarNoonLocal - omegaHours + 24) % 24;
  const sunsetHr = (solarNoonLocal + omegaHours + 24) % 24;

  const format12h = (decimalHr: number) => {
    const totalMin = Math.round(decimalHr * 60) % (24 * 60);
    const h24 = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(mins).padStart(2, '0')} ${ampm}`;
  };

  // Approximate current local solar hour at station longitude
  const utcHr = now.getUTCHours() + now.getUTCMinutes() / 60;
  const localHr = (utcHr + tzOffsetHours + 24) % 24;
  const span = Math.max(1, sunsetHr - sunriseHr);
  const isDaylight = localHr >= sunriseHr && localHr <= sunsetHr;
  const progressPct = isDaylight
    ? Math.max(0, Math.min(100, Math.round(((localHr - sunriseHr) / span) * 100)))
    : localHr > sunsetHr
    ? 100
    : 0;

  const hrsLeft = isDaylight
    ? Math.max(0, sunsetHr - localHr)
    : localHr < sunriseHr
    ? sunriseHr - localHr
    : 24 - localHr + sunriseHr;
  const hPart = Math.floor(hrsLeft);
  const mPart = Math.round((hrsLeft - hPart) * 60);
  const remainingText = isDaylight
    ? `${hPart}h ${mPart}m to sunset`
    : `${hPart}h ${mPart}m to sunrise`;

  return {
    sunrise: format12h(sunriseHr),
    sunset: format12h(sunsetHr),
    progressPct,
    isDaylight,
    remainingText,
  };
}

export const WeatherOverviewDashboard: React.FC<WeatherOverviewDashboardProps> = ({
  station,
  unit,
  onToggleUnit,
  onSelectStation,
  onSwitchView,
  onOpenSearchModal,
}) => {
  const obs = MeteorologicalApiService.getCurrentObservation(station.id);
  const hourly = MeteorologicalApiService.getHourlyForecast(station.id);
  const daily = MeteorologicalApiService.getDailyForecast(station.id);
  const alerts = MeteorologicalApiService.getAlerts();
  const allStations = MeteorologicalApiService.getStations();

  // Dashboard states
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');
  const [horizonDays, setHorizonDays] = useState<7 | 10 | 14>(10);
  const [isHorizonOpen, setIsHorizonOpen] = useState(false);
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [selectedHourIdx, setSelectedHourIdx] = useState(0);
  const [hourlyMetric, setHourlyMetric] = useState<'temp' | 'precip' | 'wind' | 'pressure'>('temp');
  const [miniMapLayer, setMiniMapLayer] = useState<'sector' | 'radar' | 'lightning'>('sector');
  const [showCityCompare, setShowCityCompare] = useState(false);
  const [hoveredChartIdx, setHoveredChartIdx] = useState<{ chart: 'aqi' | 'rain' | 'uv'; idx: number } | null>(null);
  const [nowClock, setNowClock] = useState(() => new Date());

  const forecastScrollRef = useRef<HTMLDivElement | null>(null);
  const miniMapContainerRef = useRef<HTMLDivElement | null>(null);
  const miniMapRef = useRef<L.Map | null>(null);
  const miniBaseTileRef = useRef<L.TileLayer | null>(null);
  const miniOverlayRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setSelectedDayIdx(0);
    setSelectedHourIdx(0);
  }, [station.id]);

  // Derive visible forecast slice
  const visibleDaily = useMemo(() => daily.slice(0, horizonDays), [daily, horizonDays]);

  // Derived astronomical sunrise, sunset & solar daylight progression
  const solarTimes = useMemo(
    () => computeSolarTimes(station.lat, station.lon, nowClock),
    [station.lat, station.lon, nowClock.getMinutes()]
  );

  // Build consistent multi-day AQI series aligned to visibleDaily
  const aqiSeries = useMemo(() => {
    const base = obs.aqi.index;
    return visibleDaily.map((d, i) => {
      const wave = Math.round(Math.sin(i * 1.15 + station.lat * 0.1) * 11 + (d.popPercent > 65 ? -8 : 6));
      const val = Math.max(12, Math.min(145, base + wave));
      const category = val <= 50 ? 'Clean air' : val <= 100 ? 'Average quality' : 'Harmful level';
      return {
        label: i === 0 ? 'Today' : d.dayName.slice(0, 3),
        dayShort: d.dayName.slice(0, 3),
        value: val,
        category,
      };
    });
  }, [visibleDaily, obs.aqi.index, station.lat]);

  // Hourly Wind speed delta percentage vs next/prev hour
  const windDeltaPct = useMemo(() => {
    const h0 = hourly[0]?.windSpeedKmh || obs.windSpeedKmh;
    const h1 = hourly[1]?.windSpeedKmh || obs.windSpeedKmh;
    if (h0 <= 0) return 0;
    return Number((((h1 - h0) / h0) * 100).toFixed(1));
  }, [hourly, obs.windSpeedKmh]);

  const windMs = (obs.windSpeedKmh / 3.6).toFixed(1);

  // Initialize Leaflet mini-map preview
  useEffect(() => {
    if (!miniMapContainerRef.current || miniMapRef.current) return;

    const map = L.map(miniMapContainerRef.current, {
      center: [station.lat, station.lon],
      zoom: 6,
      zoomControl: false,
      attributionControl: false,
    });

    const tileUrl =
      themeMode === 'light'
        ? 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
        : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';

    const baseLayer = L.tileLayer(tileUrl, {
      maxNativeZoom: themeMode === 'light' ? 18 : 16,
      maxZoom: 18,
    }).addTo(map);
    const overlayGroup = L.layerGroup().addTo(map);

    miniMapRef.current = map;
    miniBaseTileRef.current = baseLayer;
    miniOverlayRef.current = overlayGroup;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && miniMapContainerRef.current
        ? new ResizeObserver(() => map.invalidateSize({ animate: false }))
        : null;
    if (resizeObserver && miniMapContainerRef.current) {
      resizeObserver.observe(miniMapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      miniMapRef.current = null;
    };
  }, []);

  // Swap mini-map tile style when light/dark toggles
  useEffect(() => {
    const map = miniMapRef.current;
    if (!map) return;
    if (miniBaseTileRef.current) {
      map.removeLayer(miniBaseTileRef.current);
    }
    const tileUrl =
      themeMode === 'light'
        ? 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
        : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
    miniBaseTileRef.current = L.tileLayer(tileUrl, {
      maxNativeZoom: themeMode === 'light' ? 18 : 16,
      maxZoom: 18,
    }).addTo(map);
    miniBaseTileRef.current.bringToBack();
  }, [themeMode]);

  // Update mini-map center & active atmospheric overlay layer when station or layer mode changes
  useEffect(() => {
    const map = miniMapRef.current;
    const group = miniOverlayRef.current;
    if (!map || !group) return;

    safeSetView(map, station.lat, station.lon, 6, true);
    group.clearLayers();

    if (miniMapLayer === 'sector') {
      L.circle([station.lat + 0.3, station.lon + 0.6], {
        radius: 95000,
        color: '#0ea5e9',
        weight: 1.4,
        fillColor: '#38bdf8',
        fillOpacity: 0.16,
      }).addTo(group);

      L.circle([station.lat - 0.2, station.lon + 0.8], {
        radius: 48000,
        color: '#10b981',
        weight: 1.4,
        fillColor: '#34d399',
        fillOpacity: 0.2,
      }).addTo(group);
    } else if (miniMapLayer === 'radar') {
      [
        { dLat: 0.35, dLon: 0.45, radius: 85000, color: '#22c55e', fill: '#22c55e', opacity: 0.22 },
        { dLat: 0.32, dLon: 0.42, radius: 42000, color: '#f59e0b', fill: '#f59e0b', opacity: 0.32 },
        { dLat: 0.3, dLon: 0.4, radius: 18000, color: '#ef4444', fill: '#ef4444', opacity: 0.42 },
      ].forEach((cell) => {
        L.circle([station.lat + cell.dLat, station.lon + cell.dLon], {
          radius: cell.radius,
          color: cell.color,
          weight: 1.2,
          fillColor: cell.fill,
          fillOpacity: cell.opacity,
        }).addTo(group);
      });
    } else {
      const miniStrikes = generateStationLightningStrikes(station, obs, 4);
      L.circle([station.lat + 0.12, station.lon + 0.16], {
        radius: 52000,
        color: '#f59e0b',
        weight: 1.2,
        dashArray: '4,4',
        fillColor: '#f59e0b',
        fillOpacity: 0.14,
      }).addTo(group);

      miniStrikes.slice(0, 18).forEach((s) => {
        const hex = s.polarity === 'CG+' ? '#f43f5e' : s.polarity === 'CG-' ? '#f59e0b' : '#38bdf8';
        L.circleMarker([s.lat, s.lon], {
          radius: s.polarity === 'CG+' ? 5 : 3.5,
          color: hex,
          weight: 1.2,
          fillColor: hex,
          fillOpacity: 0.7,
        })
          .bindTooltip(`${s.polarity} ${s.peakCurrentKa} kA`)
          .addTo(group);
      });
    }

    L.circleMarker([station.lat, station.lon], {
      radius: 6,
      color: '#ffffff',
      weight: 2,
      fillColor: '#0284c7',
      fillOpacity: 1,
    })
      .bindTooltip(`${station.city} (${station.icao})`)
      .addTo(group);
  }, [station.id, station.lat, station.lon, station.city, station.icao, miniMapLayer, obs]);

  // Helper descriptors
  const feelsDescriptor =
    obs.feelsLikeC < 10
      ? 'Chilly conditions'
      : obs.feelsLikeC <= 26
      ? 'Ideal temperature'
      : obs.feelsLikeC <= 32
      ? 'Warm conditions'
      : 'Heat advisory';

  const beaufortDescriptor =
    obs.windSpeedKmh < 6
      ? 'Calm air'
      : obs.windSpeedKmh < 20
      ? 'Light breeze'
      : obs.windSpeedKmh < 39
      ? 'Moderate breeze'
      : obs.windSpeedKmh < 62
      ? 'Strong breeze'
      : 'Gale force';

  const visDescriptor =
    obs.visibilityKm >= 8 ? 'Good visibility' : obs.visibilityKm >= 4 ? 'Moderate haze' : 'Low visibility';

  const humidityDescriptor =
    obs.relativeHumidity < 35
      ? 'Dry atmosphere'
      : obs.relativeHumidity <= 70
      ? 'Humidity is normal'
      : 'Elevated moisture';

  // Downloads
  const handleDownloadGeneralReport = () => {
    const lines = [
      `METEO INTELLIGENCE — GENERAL STATION REPORT`,
      `==========================================`,
      `Station: ${station.city}, ${station.country} (${station.icao} / WMO ${station.wmoId})`,
      `Coordinates: ${station.lat.toFixed(4)}°, ${station.lon.toFixed(4)}° · Elev ${station.elevationM}m`,
      `Generated: ${nowClock.toISOString()}`,
      ``,
      `CURRENT OBSERVATION`,
      `-------------------`,
      `Condition: ${obs.conditionText}`,
      `Temperature: ${formatTemp(obs.temperatureC, unit)} (Feels like ${formatTemp(obs.feelsLikeC, unit)})`,
      `Sunrise / Sunset: ${solarTimes.sunrise} / ${solarTimes.sunset}`,
      `Wind: ${formatWind(obs.windSpeedKmh, unit)} (${windMs} m/s) @ ${obs.windDirectionDeg}° ${obs.windCardinal}`,
      `Humidity: ${obs.relativeHumidity}% | Visibility: ${obs.visibilityKm} km | Pressure: ${obs.pressureHpa} hPa`,
      `Air Quality Index: ${obs.aqi.index} (${obs.aqi.category}, PM2.5 ${obs.aqi.pm25} ug/m3)`,
      ``,
      `${horizonDays}-DAY FORECAST HORIZON`,
      `---------------------------`,
      ...visibleDaily.map(
        (d) =>
          `${d.date} (${d.dayName}): High ${formatTemp(d.tempMaxC, unit)} / Low ${formatTemp(d.tempMinC, unit)} | ${d.condition} | Rain Prob ${d.popPercent}% | UV ${d.uvIndex}`
      ),
    ];
    triggerTextDownload(`weather-report-${station.icao}-${horizonDays}d.txt`, lines.join('\n'), 'text/plain');
  };

  const handleDownloadChartCsv = (type: 'forecast' | 'aqi' | 'rain' | 'uv' | 'hourly') => {
    if (type === 'forecast') {
      const csv = [
        'date,day,temp_max_c,temp_min_c,condition,pop_percent,precip_mm,uv_index',
        ...visibleDaily.map(
          (d) =>
            `${d.date},${d.dayName},${d.tempMaxC},${d.tempMinC},"${d.condition}",${d.popPercent},${d.precipMm},${d.uvIndex}`
        ),
      ].join('\n');
      triggerTextDownload(`${station.icao}-forecast-${horizonDays}d.csv`, csv, 'text/csv');
    } else if (type === 'aqi') {
      const csv = [
        'day,aqi_index,category',
        ...aqiSeries.map((a) => `${a.dayShort},${a.value},"${a.category}"`),
      ].join('\n');
      triggerTextDownload(`${station.icao}-aqi-${horizonDays}d.csv`, csv, 'text/csv');
    } else if (type === 'rain') {
      const csv = [
        'date,day,chance_of_rain_pct,precip_mm',
        ...visibleDaily.map((d) => `${d.date},${d.dayName},${d.popPercent},${d.precipMm}`),
      ].join('\n');
      triggerTextDownload(`${station.icao}-rain-chance-${horizonDays}d.csv`, csv, 'text/csv');
    } else if (type === 'hourly') {
      const csv = [
        'time,temp_c,pop_percent,precip_mm,wind_kmh,wind_dir,humidity_pct,pressure_hpa,condition',
        ...hourly.map(
          (h) =>
            `${h.time},${h.tempC},${h.popPercent},${h.precipMm},${h.windSpeedKmh},${h.windDirection},${h.humidity},${h.pressureHpa},"${h.condition}"`
        ),
      ].join('\n');
      triggerTextDownload(`${station.icao}-hourly-24h.csv`, csv, 'text/csv');
    } else {
      const csv = [
        'date,day,uv_index',
        ...visibleDaily.map((d) => `${d.date},${d.dayName},${d.uvIndex}`),
      ].join('\n');
      triggerTextDownload(`${station.icao}-uv-index-${horizonDays}d.csv`, csv, 'text/csv');
    }
  };

  const isLight = themeMode === 'light';
  const pageBg = isLight ? 'bg-[#f4f7fb] text-slate-900' : 'bg-[#060a14] text-slate-100';
  const cardBg = isLight
    ? 'bg-white border border-slate-200/90 shadow-sm'
    : 'bg-[#0b1324] border border-slate-800/90 shadow-lg';
  const subCardBg = isLight
    ? 'bg-slate-50/90 border border-slate-200/80'
    : 'bg-[#070d1b] border border-slate-800/80';
  const mutedText = isLight ? 'text-slate-500' : 'text-slate-400';
  const strongText = isLight ? 'text-slate-900' : 'text-white';

  const dayString = nowClock.toLocaleDateString('en-US', { weekday: 'long' });
  const dateTimeString = `${nowClock.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })} ${nowClock.toLocaleTimeString('en-US', { hour12: false })}`;

  const todayHi = visibleDaily[0]?.tempMaxC ?? obs.temperatureC + 3;
  const todayLo = visibleDaily[0]?.tempMinC ?? obs.temperatureC - 6;

  // Dynamic sky hero gradient by condition & light/dark
  const condLower = obs.conditionText.toLowerCase();
  const isRainy = condLower.includes('rain') || condLower.includes('storm') || condLower.includes('drizzle');
  const heroGradient = isRainy
    ? 'from-[#3b6998] via-[#4a7ba8] to-[#749fc2] text-white'
    : isLight
    ? 'from-[#6ab4e8] via-[#8cc8f2] to-[#cbe7fb] text-slate-900'
    : 'from-[#0f2b4d] via-[#133b66] to-[#1d538a] text-white';

  // Quick city tabs (active station first + curated global cities)
  const quickCities = useMemo(() => {
    const rest = allStations.filter((s) => s.id !== station.id).slice(0, 3);
    return [station, ...rest];
  }, [allStations, station]);

  const maxAqiScale = Math.max(60, ...aqiSeries.map((a) => a.value + 15));

  // Build 24-hour unit-aware series for Interactive Hourly Chart
  const hourlySeries = useMemo(() => {
    return hourly.slice(0, 24).map((h, i) => {
      const tempVal = unit === 'metric' ? h.tempC : Math.round(cToF(h.tempC) * 10) / 10;
      const feelsRawC = h.tempC + (obs.feelsLikeC - obs.temperatureC);
      const feelsVal = unit === 'metric' ? Math.round(feelsRawC * 10) / 10 : Math.round(cToF(feelsRawC) * 10) / 10;
      const windVal = unit === 'metric' ? h.windSpeedKmh : Math.round(kmhToMph(h.windSpeedKmh));
      const pressureVal = unit === 'metric' ? Math.round(h.pressureHpa) : Number(hpaToInHg(h.pressureHpa).toFixed(2));
      return {
        idx: i,
        timeLabel: i === 0 ? 'Now' : h.time.slice(0, 5),
        tempDisplay: tempVal,
        feelsDisplay: feelsVal,
        popPercent: h.popPercent,
        precipMm: h.precipMm,
        humidity: h.humidity,
        windDisplay: windVal,
        pressureDisplay: pressureVal,
        windDirection: h.windDirection,
        condition: h.condition,
      };
    });
  }, [hourly, unit, obs.feelsLikeC, obs.temperatureC]);

  const activeDay = visibleDaily[selectedDayIdx] || visibleDaily[0];
  const activeHour = hourlySeries[selectedHourIdx] || hourlySeries[0];

  const heatIndexC = useMemo(
    () => calculateHeatIndex(obs.temperatureC, obs.relativeHumidity),
    [obs.temperatureC, obs.relativeHumidity]
  );

  const dewSpreadC = Number((obs.temperatureC - obs.dewPointC).toFixed(1));
  const dewComfort =
    obs.dewPointC < 10
      ? 'Crisp & dry air'
      : obs.dewPointC <= 16
      ? 'Comfortable'
      : obs.dewPointC <= 21
      ? 'Slightly humid'
      : 'Oppressive moisture';

  const flightCategory: { code: 'VFR' | 'MVFR' | 'IFR'; desc: string; badgeClass: string } =
    obs.visibilityKm >= 8 && obs.cloudBaseMeters >= 900
      ? {
          code: 'VFR',
          desc: `Clear ceilings (${obs.cloudBaseMeters}m)`,
          badgeClass: isLight
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        }
      : obs.visibilityKm >= 4 && obs.cloudBaseMeters >= 350
      ? {
          code: 'MVFR',
          desc: `Marginal ceiling (${obs.cloudBaseMeters}m)`,
          badgeClass: isLight
            ? 'bg-amber-50 text-amber-700 border-amber-200'
            : 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        }
      : {
          code: 'IFR',
          desc: `Low ceiling / vis (${obs.visibilityKm} km)`,
          badgeClass: isLight
            ? 'bg-rose-50 text-rose-700 border-rose-200'
            : 'bg-rose-500/15 text-rose-300 border-rose-500/40',
        };

  return (
    <div className={`flex-1 h-full min-h-0 overflow-y-auto p-4 sm:p-5 transition-colors duration-200 ${pageBg}`}>
      <div className="max-w-[1440px] mx-auto space-y-4">
        {/* ── 1. TOP DASHBOARD CONTROLS BAR ── */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${strongText}`}>
                Today, {dayString}
              </h1>
              <p className={`text-xs font-mono tabular-nums ${mutedText}`}>{dateTimeString}</p>
            </div>

            <button
              type="button"
              onClick={() => onOpenSearchModal('')}
              className={`flex items-center gap-2.5 px-3.5 py-2 rounded-full text-xs w-56 sm:w-64 transition-colors ${
                isLight
                  ? 'bg-white border border-slate-200 text-slate-500 hover:border-sky-400 shadow-xs'
                  : 'bg-[#0b1324] border border-slate-700 text-slate-300 hover:border-cyan-500'
              }`}
            >
              <Search className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              <span className="truncate">Search your location</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Horizon Dropdown (7-day / 10-day / 14-day) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsHorizonOpen((o) => !o)}
                className={`px-3 py-2 rounded-full text-xs font-medium flex items-center gap-2 transition-colors ${cardBg} hover:border-sky-400`}
              >
                <span className={strongText}>{horizonDays}-day</span>
                <ChevronDown className={`w-3.5 h-3.5 ${mutedText}`} />
              </button>
              {isHorizonOpen && (
                <div
                  className={`absolute right-0 top-full mt-1.5 w-32 rounded-xl p-1 z-40 shadow-xl ${cardBg}`}
                >
                  {([7, 10, 14] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => {
                        setHorizonDays(days);
                        setIsHorizonOpen(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-lg text-xs transition-colors ${
                        horizonDays === days
                          ? 'bg-sky-500 text-white font-semibold'
                          : isLight
                          ? 'text-slate-700 hover:bg-slate-100'
                          : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {days}-day
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* General Report Download Button */}
            <button
              type="button"
              onClick={handleDownloadGeneralReport}
              className="px-4 py-2 rounded-full bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold flex items-center gap-2 shadow-sm transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>General report</span>
            </button>

            {/* Day / Night Theme Toggle */}
            <div
              className={`flex items-center p-1 rounded-full ${
                isLight ? 'bg-white border border-slate-200' : 'bg-[#0b1324] border border-slate-700'
              }`}
            >
              <button
                type="button"
                onClick={() => setThemeMode('light')}
                className={`p-1.5 rounded-full transition-colors ${
                  isLight ? 'bg-sky-500 text-white' : 'text-slate-400 hover:text-white'
                }`}
                title="Daylight Overview Surface"
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setThemeMode('dark')}
                className={`p-1.5 rounded-full transition-colors ${
                  !isLight ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-slate-900'
                }`}
                title="Night Ops Dark Surface"
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* ── 2. TOP ROW: HERO CONDITION CARD + MULTI-CITY FORECAST CAROUSEL ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Hero Atmospheric Card */}
          <div
            className={`lg:col-span-5 rounded-3xl p-5 sm:p-6 relative overflow-hidden bg-gradient-to-br ${heroGradient} shadow-md flex flex-col justify-between min-h-[210px]`}
          >
            {/* Atmospheric Sun / Cloud Decorative Geometry */}
            <div className="absolute -right-6 -top-6 w-44 h-44 rounded-full bg-white/25 blur-2xl pointer-events-none" />
            <div className="absolute right-8 top-10 w-24 h-24 rounded-full bg-amber-200/40 blur-xl pointer-events-none" />

            <div className="flex items-center justify-between gap-2 relative z-10">
              <button
                type="button"
                onClick={() => onOpenSearchModal('')}
                className="inline-flex items-center gap-1.5 bg-white/85 backdrop-blur text-slate-900 px-3 py-1.5 rounded-full text-xs font-semibold shadow-xs hover:bg-white transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-sky-600" />
                <span>
                  {station.city}, {station.country}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleUnit}
                className="inline-flex items-center gap-1 bg-white/85 backdrop-blur text-slate-900 px-2.5 py-1 rounded-full text-xs font-mono font-bold shadow-xs hover:bg-white transition-colors"
                title="Switch °C / °F"
              >
                <span>°{unit === 'metric' ? 'C' : 'F'}</span>
                <ChevronDown className="w-3 h-3 text-slate-600" />
              </button>
            </div>

            <div className="relative z-10 mt-6">
              <div className="text-5xl font-bold font-mono tracking-tight tabular-nums leading-none">
                {formatTemp(obs.temperatureC, unit)}
              </div>
              <div className="text-sm font-semibold mt-2 opacity-95">{obs.conditionText}</div>
              <div className="text-xs font-mono mt-1 opacity-85 tabular-nums">
                High: {formatTemp(todayHi, unit)} · Low: {formatTemp(todayLo, unit)}
              </div>
            </div>
          </div>

          {/* Multi-City Forecast Strip Card */}
          <div className={`lg:col-span-7 rounded-3xl p-5 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-2 min-w-0 flex-1">
                <h2 className={`text-base font-bold ${strongText}`}>Forecast</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {quickCities.map((c) => {
                    const isActive = c.id === station.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectStation(c)}
                        className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-sky-500 text-white font-semibold shadow-xs'
                            : isLight
                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                        }`}
                      >
                        {c.city}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => onOpenSearchModal('')}
                    className={`w-7 h-7 rounded-full flex items-center justify-center border transition-colors ${
                      isLight
                        ? 'bg-white border-slate-200 hover:border-sky-400 text-slate-600'
                        : 'bg-slate-900 border-slate-700 hover:border-cyan-400 text-slate-300'
                    }`}
                    title="Search & add any global city"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCityCompare((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-semibold flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                    showCityCompare
                      ? 'bg-sky-500 text-white border-sky-500'
                      : isLight
                      ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                  title="Compare pinned global cities side-by-side"
                >
                  <GitCompare className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Compare</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadChartCsv('forecast')}
                  className={`p-2 rounded-xl transition-colors ${
                    isLight ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-slate-800 text-slate-400'
                  }`}
                  title="Download Forecast CSV"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => forecastScrollRef.current?.scrollBy({ left: 220, behavior: 'smooth' })}
                  className={`p-2 rounded-xl transition-colors ${
                    isLight ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-slate-800 text-slate-400'
                  }`}
                  title="Scroll Forecast Days"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {showCityCompare ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {quickCities.map((citySt) => {
                  const cObs = MeteorologicalApiService.getCurrentObservation(citySt.id);
                  const isCurrent = citySt.id === station.id;
                  return (
                    <button
                      key={citySt.id}
                      type="button"
                      onClick={() => {
                        onSelectStation(citySt);
                        setShowCityCompare(false);
                      }}
                      className={`text-left rounded-2xl p-3 border transition-all space-y-1.5 ${
                        isCurrent
                          ? isLight
                            ? 'bg-sky-50 border-sky-400 shadow-xs'
                            : 'bg-cyan-950/50 border-cyan-500/70'
                          : `${subCardBg} hover:border-sky-400`
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className={`text-xs font-bold truncate ${strongText}`}>{citySt.city}</span>
                        <span className={`text-[10px] font-mono ${mutedText}`}>{citySt.icao}</span>
                      </div>
                      <div className={`text-xl font-bold font-mono tabular-nums ${strongText}`}>
                        {formatTemp(cObs.temperatureC, unit)}
                      </div>
                      <div className={`text-[10px] truncate ${mutedText}`}>{cObs.conditionText}</div>
                      <div className={`text-[10px] font-mono tabular-nums ${mutedText}`}>
                        Wind {formatWind(cObs.windSpeedKmh, unit)} · AQI {cObs.aqi.index}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                <div
                  ref={forecastScrollRef}
                  className="flex items-stretch gap-2.5 overflow-x-auto pb-1 scrollbar-thin"
                >
                  {visibleDaily.map((d, idx) => {
                    const isSel = idx === selectedDayIdx;
                    const dayNum = d.date.slice(8, 10);
                    const cLower = d.condition.toLowerCase();
                    const Icon = cLower.includes('thunder') || cLower.includes('hail')
                      ? CloudLightning
                      : cLower.includes('rain') || cLower.includes('shower')
                      ? CloudRain
                      : cLower.includes('cloud')
                      ? CloudSun
                      : Sun;
                    const iconColor =
                      Icon === CloudLightning
                        ? 'text-purple-500'
                        : Icon === CloudRain
                        ? 'text-sky-500'
                        : Icon === CloudSun
                        ? 'text-amber-400'
                        : 'text-amber-500';

                    return (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => setSelectedDayIdx(idx)}
                        className={`min-w-[82px] rounded-2xl py-3 px-2 flex flex-col items-center justify-between gap-2 transition-all shrink-0 ${
                          isSel
                            ? isLight
                              ? 'bg-sky-50 border-2 border-sky-400 shadow-xs'
                              : 'bg-cyan-950/60 border-2 border-cyan-400'
                            : `${subCardBg} hover:border-sky-300`
                        }`}
                      >
                        <div className="text-center">
                          <div className={`text-[11px] font-semibold ${isSel ? 'text-sky-600' : mutedText}`}>
                            {idx === 0 ? 'Today' : d.dayName.slice(0, 3)}
                          </div>
                          <div className={`text-xs font-mono font-bold tabular-nums ${strongText}`}>
                            {dayNum}
                          </div>
                        </div>
                        <Icon className={`w-6 h-6 ${iconColor}`} />
                        <div className={`text-xs font-mono font-bold tabular-nums ${strongText}`}>
                          {formatTemp(d.tempMaxC, unit)}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Day Interactive Breakdown Strip */}
                {activeDay && (
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums ${subCardBg}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-bold ${strongText}`}>
                        {selectedDayIdx === 0 ? 'Today' : activeDay.dayName} ({activeDay.date})
                      </span>
                      <span className={mutedText}>·</span>
                      <span className={isLight ? 'text-sky-700 font-medium' : 'text-cyan-300 font-medium'}>
                        {activeDay.condition}
                      </span>
                      {selectedDayIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedDayIdx(0)}
                          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold transition-colors ${
                            isLight
                              ? 'bg-sky-100 text-sky-700 hover:bg-sky-200'
                              : 'bg-cyan-950 text-cyan-300 hover:bg-cyan-900'
                          }`}
                        >
                          Back to Today
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-[11px]">
                      <span>
                        <span className={mutedText}>Hi/Lo </span>
                        <strong className={strongText}>
                          {formatTemp(activeDay.tempMaxC, unit)} / {formatTemp(activeDay.tempMinC, unit)}
                        </strong>
                      </span>
                      <span>
                        <span className={mutedText}>Rain </span>
                        <strong className="text-sky-500">
                          {activeDay.popPercent}% ({activeDay.precipMm} mm)
                        </strong>
                      </span>
                      <span>
                        <span className={mutedText}>Wind </span>
                        <strong className={strongText}>{formatWind(activeDay.windMaxKmh, unit)}</strong>
                      </span>
                      <span>
                        <span className={mutedText}>UV </span>
                        <strong className={activeDay.uvIndex >= 8 ? 'text-rose-500' : 'text-amber-500'}>
                          {activeDay.uvIndex}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ── 3. MIDDLE ROW: SOLAR / METRIC TILES + WIND COMPASS + MINI INTERACTIVE MAP ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left 2x3 Micro-KPI Cluster (Sunrise, Feels Like, Wind Status, Sunset, Visibility, Humidity) */}
          <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
            {/* Sunrise */}
            <div className={`rounded-2xl p-3.5 flex flex-col justify-between ${cardBg}`}>
              <div className="flex flex-col items-center text-center gap-1 my-auto">
                <Sunrise className="w-6 h-6 text-amber-500" />
                <span className={`text-[11px] font-medium ${mutedText}`}>Sunrise</span>
                <span className={`text-sm sm:text-base font-bold font-mono tabular-nums ${strongText}`}>
                  {solarTimes.sunrise}
                </span>
              </div>
            </div>

            {/* Feels Like */}
            <div className={`rounded-2xl p-3.5 flex flex-col justify-between ${cardBg}`}>
              <div className={`flex items-center gap-1.5 text-[11px] font-medium ${mutedText}`}>
                <Thermometer className="w-3.5 h-3.5 text-sky-500" />
                <span>Feels like</span>
              </div>
              <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${strongText}`}>
                {formatTemp(obs.feelsLikeC, unit)}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>{feelsDescriptor}</div>
            </div>

            {/* Wind Status */}
            <div className={`rounded-2xl p-3.5 flex flex-col justify-between ${cardBg}`}>
              <div className={`flex items-center gap-1.5 text-[11px] font-medium ${mutedText}`}>
                <Wind className="w-3.5 h-3.5 text-sky-500" />
                <span>Wind Status</span>
              </div>
              <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${strongText}`}>
                {formatWind(obs.windSpeedKmh, unit)}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>{beaufortDescriptor}</div>
            </div>

            {/* Sunset */}
            <div className={`rounded-2xl p-3.5 flex flex-col justify-between ${cardBg}`}>
              <div className="flex flex-col items-center text-center gap-1 my-auto">
                <Sunset className="w-6 h-6 text-orange-500" />
                <span className={`text-[11px] font-medium ${mutedText}`}>Sunset</span>
                <span className={`text-sm sm:text-base font-bold font-mono tabular-nums ${strongText}`}>
                  {solarTimes.sunset}
                </span>
              </div>
            </div>

            {/* Visibility */}
            <div className={`rounded-2xl p-3.5 flex flex-col justify-between ${cardBg}`}>
              <div className={`flex items-center gap-1.5 text-[11px] font-medium ${mutedText}`}>
                <Eye className="w-3.5 h-3.5 text-emerald-500" />
                <span>Visibility</span>
              </div>
              <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${strongText}`}>
                {obs.visibilityKm.toFixed(0)} <span className="text-xs font-normal">km</span>
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>{visDescriptor}</div>
            </div>

            {/* Humidity */}
            <div className={`rounded-2xl p-3.5 flex flex-col justify-between ${cardBg}`}>
              <div className={`flex items-center gap-1.5 text-[11px] font-medium ${mutedText}`}>
                <Droplets className="w-3.5 h-3.5 text-sky-500" />
                <span>Humidity</span>
              </div>
              <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${strongText}`}>
                {obs.relativeHumidity} <span className="text-xs font-normal">%</span>
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>{humidityDescriptor}</div>
            </div>
          </div>

          {/* Center Card: Wind Speed Analog Compass Dial (km/h + m/s + N/E/S/W Needle) */}
          <div className={`lg:col-span-4 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${cardBg}`}>
            <div className="flex flex-col justify-between sm:h-full py-1 gap-2 sm:gap-0">
              <div className={`text-sm font-bold ${strongText}`}>Wind speed</div>
              <div>
                <div className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums ${strongText}`}>
                  {formatWind(obs.windSpeedKmh, unit)}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-xs font-mono tabular-nums">
                  <span className={windDeltaPct >= 0 ? 'text-emerald-500 font-semibold' : 'text-sky-500 font-semibold'}>
                    {windDeltaPct >= 0 ? `+${windDeltaPct}%` : `${windDeltaPct}%`}
                  </span>
                  <span className={mutedText}>vs 1 hour ago</span>
                </div>
                <div className={`text-[11px] font-mono mt-1 ${mutedText}`}>
                  Bearing {obs.windDirectionDeg}° ({obs.windCardinal}) · Gust {formatWind(obs.windGustKmh, unit)}
                </div>
              </div>
            </div>

            {/* Precision SVG Compass Rose */}
            <div className="w-28 h-28 sm:w-32 sm:h-32 shrink-0 relative flex items-center justify-center self-center sm:self-auto">
              <svg viewBox="0 0 120 120" className="w-full h-full">
                {/* Tick Circle */}
                <circle
                  cx="60"
                  cy="60"
                  r="48"
                  fill="none"
                  stroke={isLight ? '#bae6fd' : '#1e293b'}
                  strokeWidth="7"
                  strokeDasharray="2 4"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="38"
                  fill={isLight ? '#f8fafc' : '#070d1b'}
                  stroke={isLight ? '#e2e8f0' : '#1e293b'}
                  strokeWidth="1"
                />
                {/* Cardinal Labels */}
                <text x="60" y="21" textAnchor="middle" fontSize="10" fontWeight="700" fill={isLight ? '#0f172a' : '#e2e8f0'}>N</text>
                <text x="99" y="64" textAnchor="middle" fontSize="10" fontWeight="700" fill={isLight ? '#0f172a' : '#e2e8f0'}>E</text>
                <text x="60" y="106" textAnchor="middle" fontSize="10" fontWeight="700" fill={isLight ? '#0f172a' : '#e2e8f0'}>S</text>
                <text x="21" y="64" textAnchor="middle" fontSize="10" fontWeight="700" fill={isLight ? '#0f172a' : '#e2e8f0'}>W</text>

                {/* Rotating Wind Bearing Needle */}
                <g transform={`rotate(${obs.windDirectionDeg} 60 60)`}>
                  <line x1="60" y1="60" x2="60" y2="14" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
                  <polygon points="60,10 56,20 64,20" fill="#ef4444" />
                  <line x1="60" y1="60" x2="60" y2="98" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" />
                  <circle cx="60" cy="98" r="3.5" fill="#ffffff" stroke="#38bdf8" strokeWidth="2" />
                </g>

                {/* Center m/s Badge */}
                <circle cx="60" cy="60" r="19" fill={isLight ? '#ffffff' : '#0b1324'} stroke={isLight ? '#e2e8f0' : '#334155'} strokeWidth="1" />
                <text x="60" y="58" textAnchor="middle" fontSize="11" fontWeight="700" fontFamily="monospace" fill={isLight ? '#0f172a' : '#ffffff'}>
                  {windMs}
                </text>
                <text x="60" y="69" textAnchor="middle" fontSize="8" fontFamily="monospace" fill={isLight ? '#64748b' : '#94a3b8'}>
                  m/s
                </text>
              </svg>
            </div>
          </div>

          {/* Right Card: Interactive Mini Weather Map Preview */}
          <div className={`lg:col-span-3 rounded-3xl overflow-hidden relative min-h-[180px] ${cardBg}`}>
            <div ref={miniMapContainerRef} className="w-full h-full min-h-[180px] z-0" />

            {/* Map Floating Controls */}
            <button
              type="button"
              onClick={() => safeSetView(miniMapRef.current, station.lat, station.lon, 6)}
              className={`absolute bottom-3 left-3 z-[400] p-2 rounded-full shadow-md transition-colors ${
                isLight ? 'bg-white text-slate-700 hover:bg-slate-50' : 'bg-[#0b1324] text-slate-200 hover:bg-slate-800 border border-slate-700'
              }`}
              title="Recenter Map on Station"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onSwitchView('meteo')}
              className={`absolute top-3 left-3 z-[400] px-2.5 py-1 rounded-full text-[10px] font-mono font-semibold shadow-md flex items-center gap-1 transition-colors ${
                isLight ? 'bg-white/95 text-sky-700 hover:bg-white' : 'bg-[#0b1324]/95 text-cyan-300 border border-slate-700 hover:bg-slate-800'
              }`}
              title="Open full Meteo Intelligence map workstation"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Full Map</span>
            </button>

            {/* Mini-Map Overlay Mode Switcher (Sector / Radar / Lightning) */}
            <div
              className={`absolute top-3 right-3 z-[400] flex items-center p-0.5 rounded-full shadow-md text-[9px] font-mono ${
                isLight
                  ? 'bg-white/95 border border-slate-200 text-slate-600'
                  : 'bg-[#0b1324]/95 border border-slate-700 text-slate-300'
              }`}
            >
              {(
                [
                  { id: 'sector', label: 'Sector' },
                  { id: 'radar', label: 'Radar' },
                  { id: 'lightning', label: 'Strikes' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMiniMapLayer(m.id)}
                  className={`px-2 py-0.5 rounded-full transition-colors ${
                    miniMapLayer === m.id
                      ? 'bg-sky-500 text-white font-semibold'
                      : 'hover:text-sky-500'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="absolute bottom-3 right-3 z-[400] flex flex-col gap-1">
              <button
                type="button"
                onClick={() => miniMapRef.current?.zoomIn()}
                className={`p-1.5 rounded-full shadow-md transition-colors ${
                  isLight ? 'bg-white text-slate-700 hover:bg-slate-50' : 'bg-[#0b1324] text-slate-200 hover:bg-slate-800 border border-slate-700'
                }`}
                title="Zoom In"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => miniMapRef.current?.zoomOut()}
                className={`p-1.5 rounded-full shadow-md transition-colors ${
                  isLight ? 'bg-white text-slate-700 hover:bg-slate-50' : 'bg-[#0b1324] text-slate-200 hover:bg-slate-800 border border-slate-700'
                }`}
                title="Zoom Out"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* ── 3B. INTERACTIVE 24-HOUR OUTLOOK TIMELINE + DAYLIGHT & BAROMETRIC COMFORT ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left: Interactive 24h Hourly Curve & Timeline */}
          <div className={`lg:col-span-8 rounded-3xl p-5 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className={`text-sm sm:text-base font-bold ${strongText}`}>
                  24-Hour Atmospheric Evolution
                </h3>
                <p className={`text-[11px] font-mono tabular-nums ${mutedText}`}>
                  {activeHour
                    ? `${activeHour.timeLabel} · ${activeHour.condition} · ${activeHour.tempDisplay}°${
                        unit === 'metric' ? 'C' : 'F'
                      } · Rain ${activeHour.popPercent}% · Wind ${activeHour.windDisplay} ${
                        unit === 'metric' ? 'km/h' : 'mph'
                      } ${activeHour.windDirection}`
                    : `${station.city} Hourly Forecast`}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <div
                  className={`flex items-center p-0.5 rounded-xl border text-[11px] font-mono ${
                    isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#060a14] border-slate-800'
                  }`}
                >
                  {(
                    [
                      { id: 'temp', label: 'Temp' },
                      { id: 'precip', label: 'Rain %' },
                      { id: 'wind', label: 'Wind' },
                      { id: 'pressure', label: 'Pressure' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHourlyMetric(tab.id)}
                      className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap ${
                        hourlyMetric === tab.id
                          ? 'bg-sky-500 text-white font-semibold shadow-xs'
                          : isLight
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => handleDownloadChartCsv('hourly')}
                  className={`p-1.5 rounded-lg transition-colors ${
                    isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                  }`}
                  title="Download 24h Hourly CSV"
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={hourlySeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="overviewTempGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isLight ? '#e2e8f0' : '#1e293b'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="timeLabel"
                    stroke="#94a3b8"
                    interval={2}
                    tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    stroke="#94a3b8"
                    tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    domain={hourlyMetric === 'pressure' ? ['auto', 'auto'] : [0, 'auto']}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isLight ? '#ffffff' : '#060a14',
                      borderColor: isLight ? '#cbd5e1' : '#334155',
                      borderRadius: '10px',
                      fontSize: '11px',
                      fontFamily: 'JetBrains Mono',
                      color: isLight ? '#0f172a' : '#f8fafc',
                    }}
                  />
                  {hourlyMetric === 'temp' && (
                    <>
                      <Area
                        type="monotone"
                        dataKey="tempDisplay"
                        stroke="#0ea5e9"
                        strokeWidth={2.5}
                        fill="url(#overviewTempGrad)"
                        name={`Temp (°${unit === 'metric' ? 'C' : 'F'})`}
                      />
                      <Line
                        type="monotone"
                        dataKey="feelsDisplay"
                        stroke="#f59e0b"
                        strokeWidth={1.8}
                        strokeDasharray="4 4"
                        dot={false}
                        name={`Feels Like (°${unit === 'metric' ? 'C' : 'F'})`}
                      />
                    </>
                  )}
                  {hourlyMetric === 'precip' && (
                    <>
                      <Bar
                        dataKey="popPercent"
                        fill="#38bdf8"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={18}
                        name="Rain Probability (%)"
                      />
                      <Line
                        type="monotone"
                        dataKey="humidity"
                        stroke="#10b981"
                        strokeWidth={2}
                        dot={false}
                        name="Humidity (%)"
                      />
                    </>
                  )}
                  {hourlyMetric === 'wind' && (
                    <Area
                      type="monotone"
                      dataKey="windDisplay"
                      stroke="#06b6d4"
                      strokeWidth={2.5}
                      fill="url(#overviewTempGrad)"
                      name={`Wind (${unit === 'metric' ? 'km/h' : 'mph'})`}
                    />
                  )}
                  {hourlyMetric === 'pressure' && (
                    <Line
                      type="monotone"
                      dataKey="pressureDisplay"
                      stroke="#8b5cf6"
                      strokeWidth={2.5}
                      dot={{ r: 2.5, fill: '#8b5cf6' }}
                      name={`Pressure (${unit === 'metric' ? 'hPa' : 'inHg'})`}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            {/* Interactive Hourly Step Selector Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
              {hourlySeries.slice(0, 12).map((h) => {
                const isActiveH = h.idx === selectedHourIdx;
                return (
                  <button
                    key={h.idx}
                    type="button"
                    onClick={() => setSelectedHourIdx(h.idx)}
                    className={`min-w-[64px] px-2 py-1.5 rounded-xl border text-center font-mono transition-colors shrink-0 ${
                      isActiveH
                        ? isLight
                          ? 'bg-sky-50 border-sky-400 text-sky-700 font-bold'
                          : 'bg-cyan-950/60 border-cyan-400 text-cyan-200 font-bold'
                        : `${subCardBg} ${mutedText} hover:border-sky-300`
                    }`}
                  >
                    <div className="text-[10px]">{h.timeLabel}</div>
                    <div className={`text-xs font-bold tabular-nums ${strongText}`}>
                      {h.tempDisplay}°
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Daylight Solar Arc + Barometric & Dew Point Comfort */}
          <div className={`lg:col-span-4 rounded-3xl p-5 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-sm font-bold ${strongText}`}>Solar &amp; Comfort Telemetry</h3>
              <span className={`text-[10px] font-mono ${mutedText} tabular-nums`}>
                {solarTimes.remainingText}
              </span>
            </div>

            {/* Daylight Progression SVG Arc */}
            <div className={`rounded-2xl p-3 ${subCardBg}`}>
              <svg viewBox="0 0 220 78" className="w-full h-20 overflow-visible">
                <path
                  d="M 20 62 A 90 90 0 0 1 200 62"
                  fill="none"
                  stroke={isLight ? '#cbd5e1' : '#1e293b'}
                  strokeWidth="4"
                  strokeDasharray="4 4"
                />
                <path
                  d="M 20 62 A 90 90 0 0 1 200 62"
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="4"
                  strokeDasharray="283"
                  strokeDashoffset={283 - (283 * solarTimes.progressPct) / 100}
                  strokeLinecap="round"
                />
                {(() => {
                  const angle = Math.PI * (1 - solarTimes.progressPct / 100);
                  const sx = 110 + 90 * Math.cos(angle);
                  const sy = 62 - 90 * Math.sin(angle);
                  return (
                    <circle
                      cx={sx}
                      cy={sy}
                      r={6}
                      fill={solarTimes.isDaylight ? '#fbbf24' : '#38bdf8'}
                      stroke={isLight ? '#ffffff' : '#0b1324'}
                      strokeWidth="2"
                    />
                  );
                })()}
                <text x="20" y="75" fontSize="8.5" fontFamily="monospace" fill="#64748b">
                  {solarTimes.sunrise}
                </text>
                <text x="110" y="75" textAnchor="middle" fontSize="8.5" fontFamily="monospace" fill="#0ea5e9">
                  {solarTimes.progressPct}% Daylight
                </text>
                <text x="200" y="75" textAnchor="end" fontSize="8.5" fontFamily="monospace" fill="#64748b">
                  {solarTimes.sunset}
                </text>
              </svg>
            </div>

            {/* Barometric, Dew Point, Heat Index & Cloud Base Grid */}
            <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
              <div className={`rounded-2xl p-2.5 ${subCardBg}`}>
                <div className={`text-[10px] ${mutedText} flex items-center gap-1`}>
                  <Gauge className="w-3 h-3 text-sky-500" />
                  <span>Barometer (QNH)</span>
                </div>
                <div className={`text-sm font-bold mt-0.5 ${strongText}`}>
                  {formatPressure(obs.pressureHpa, unit)}
                </div>
                <div className={`text-[10px] capitalize ${mutedText}`}>
                  {obs.pressureTendency} trend
                </div>
              </div>

              <div className={`rounded-2xl p-2.5 ${subCardBg}`}>
                <div className={`text-[10px] ${mutedText} flex items-center gap-1`}>
                  <Droplets className="w-3 h-3 text-cyan-500" />
                  <span>Dew Point</span>
                </div>
                <div className={`text-sm font-bold mt-0.5 ${strongText}`}>
                  {formatTemp(obs.dewPointC, unit)}
                </div>
                <div className={`text-[10px] truncate ${mutedText}`}>{dewComfort}</div>
              </div>

              <div className={`rounded-2xl p-2.5 ${subCardBg}`}>
                <div className={`text-[10px] ${mutedText} flex items-center gap-1`}>
                  <Thermometer className="w-3 h-3 text-amber-500" />
                  <span>Heat / Apparent</span>
                </div>
                <div className={`text-sm font-bold mt-0.5 ${strongText}`}>
                  {formatTemp(heatIndexC, unit)}
                </div>
                <div className={`text-[10px] ${mutedText}`}>
                  Dew spread {dewSpreadC}°C
                </div>
              </div>

              <div className={`rounded-2xl p-2.5 ${subCardBg}`}>
                <div className={`text-[10px] ${mutedText} flex items-center gap-1`}>
                  <Compass className="w-3 h-3 text-emerald-500" />
                  <span>Cloud Ceiling</span>
                </div>
                <div className={`text-sm font-bold mt-0.5 ${strongText}`}>
                  {obs.cloudBaseMeters} m
                </div>
                <div className={`text-[10px] ${mutedText}`}>
                  Cover {obs.cloudCoverPercent}%
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── 4. BOTTOM ROW: AQI, CHANCE OF RAIN & UV INDEX ANALYTICAL BAR CHARTS ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Chart 1: Air Quality Index */}
          <div className={`rounded-3xl p-5 space-y-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className={`text-sm font-bold ${strongText}`}>Air quality index</h3>
                <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[10px] font-medium">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-sky-500" />
                    <span className={mutedText}>Clean air</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-sky-300" />
                    <span className={mutedText}>Average quality</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                    <span className={mutedText}>Harmful level</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadChartCsv('aqi')}
                className={`p-1.5 rounded-lg transition-colors ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
                title="Download AQI CSV"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              {hoveredChartIdx?.chart === 'aqi' && aqiSeries[hoveredChartIdx.idx] && (
                <div className="absolute right-0 -top-2 bg-slate-900 text-white text-[10px] font-mono px-2 py-0.5 rounded shadow z-10 tabular-nums">
                  {aqiSeries[hoveredChartIdx.idx].dayShort}: AQI {aqiSeries[hoveredChartIdx.idx].value} ({aqiSeries[hoveredChartIdx.idx].category})
                </div>
              )}
              <svg viewBox="0 0 320 135" className="w-full h-36">
                {[10, 20, 30, 40, 50].map((tick, i) => {
                  const y = 110 - i * 21;
                  return (
                    <g key={tick}>
                      <text x="4" y={y + 3} fontSize="8.5" fontFamily="monospace" fill="#94a3b8">
                        {tick}
                      </text>
                      <line
                        x1="24"
                        y1={y}
                        x2="314"
                        y2={y}
                        stroke={isLight ? '#e2e8f0' : '#1e293b'}
                        strokeDasharray="3 3"
                      />
                    </g>
                  );
                })}
                {aqiSeries.map((pt, idx) => {
                  const colW = 284 / Math.max(1, aqiSeries.length);
                  const x = 28 + idx * colW + colW * 0.25;
                  const barW = Math.min(12, Math.max(7, colW * 0.45));
                  const pct = Math.min(1, pt.value / maxAqiScale);
                  const barH = Math.max(14, pct * 86);
                  const trackH = 88;
                  const barY = 112 - barH;
                  return (
                    <g
                      key={pt.dayShort + idx}
                      onMouseEnter={() => setHoveredChartIdx({ chart: 'aqi', idx })}
                      onMouseLeave={() => setHoveredChartIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={x}
                        y={24}
                        width={barW}
                        height={trackH}
                        rx={barW / 2}
                        fill={isLight ? '#e2e8f0' : '#1e293b'}
                      />
                      <rect
                        x={x}
                        y={barY}
                        width={barW}
                        height={barH}
                        rx={barW / 2}
                        fill={pt.value > 100 ? '#f43f5e' : pt.value > 50 ? '#38bdf8' : '#0ea5e9'}
                      />
                      {idx === 0 && (
                        <text x={x + barW / 2} y="15" textAnchor="middle" fontSize="8" fontWeight="700" fill="#0ea5e9">
                          Today
                        </text>
                      )}
                      <text
                        x={x + barW / 2}
                        y="128"
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight={idx === 0 ? '700' : '500'}
                        fill={idx === 0 ? (isLight ? '#0f172a' : '#ffffff') : '#64748b'}
                      >
                        {pt.dayShort}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Chart 2: Chance Of Rain */}
          <div className={`rounded-3xl p-5 space-y-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className={`text-sm font-bold ${strongText}`}>Chance Of Rain</h3>
                <div className="flex flex-wrap items-center gap-2.5 mt-1.5 text-[10px] font-medium">
                  <span className={mutedText}>Cloudy: 0–30%</span>
                  <span className={mutedText}>Rain: 60–80%</span>
                  <span className={mutedText}>Heavy: 80–100%</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadChartCsv('rain')}
                className={`p-1.5 rounded-lg transition-colors ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
                title="Download Rain Probability CSV"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              {hoveredChartIdx?.chart === 'rain' && visibleDaily[hoveredChartIdx.idx] && (
                <div className="absolute right-0 -top-2 bg-slate-900 text-white text-[10px] font-mono px-2 py-0.5 rounded shadow z-10 tabular-nums">
                  {visibleDaily[hoveredChartIdx.idx].dayName.slice(0, 3)}: {visibleDaily[hoveredChartIdx.idx].popPercent}% ({visibleDaily[hoveredChartIdx.idx].precipMm} mm)
                </div>
              )}
              <svg viewBox="0 0 320 135" className="w-full h-36">
                {[0, 20, 40, 60, 80, 100].map((tick, i) => {
                  const y = 112 - i * 17.5;
                  return (
                    <g key={tick}>
                      <text x="2" y={y + 3} fontSize="8.5" fontFamily="monospace" fill="#94a3b8">
                        {tick}
                      </text>
                      <line
                        x1="24"
                        y1={y}
                        x2="314"
                        y2={y}
                        stroke={isLight ? '#e2e8f0' : '#1e293b'}
                        strokeDasharray="3 3"
                      />
                    </g>
                  );
                })}
                {visibleDaily.map((d, idx) => {
                  const colW = 284 / Math.max(1, visibleDaily.length);
                  const x = 28 + idx * colW + colW * 0.25;
                  const barW = Math.min(12, Math.max(7, colW * 0.45));
                  const barH = Math.max(8, (d.popPercent / 100) * 87);
                  const barY = 112 - barH;
                  return (
                    <g
                      key={d.date}
                      onMouseEnter={() => setHoveredChartIdx({ chart: 'rain', idx })}
                      onMouseLeave={() => setHoveredChartIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={x}
                        y={barY}
                        width={barW}
                        height={barH}
                        rx={barW / 2}
                        fill={idx === 0 ? '#0ea5e9' : d.popPercent >= 70 ? '#38bdf8' : '#93c5fd'}
                      />
                      {idx === 0 && (
                        <text x={x + barW / 2} y="15" textAnchor="middle" fontSize="8" fontWeight="700" fill="#0ea5e9">
                          Today
                        </text>
                      )}
                      <text
                        x={x + barW / 2}
                        y="128"
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight={idx === 0 ? '700' : '500'}
                        fill={idx === 0 ? (isLight ? '#0f172a' : '#ffffff') : '#64748b'}
                      >
                        {d.dayName.slice(0, 3)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Chart 3: Ultraviolet Index */}
          <div className={`rounded-3xl p-5 space-y-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className={`text-sm font-bold ${strongText}`}>Ultraviolet Index</h3>
                <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[10px] font-medium">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span className={mutedText}>Low</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    <span className={mutedText}>Moderate</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-orange-500" />
                    <span className={mutedText}>High</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    <span className={mutedText}>Extreme</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadChartCsv('uv')}
                className={`p-1.5 rounded-lg transition-colors ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
                title="Download UV Index CSV"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              {hoveredChartIdx?.chart === 'uv' && visibleDaily[hoveredChartIdx.idx] && (
                <div className="absolute right-0 -top-2 bg-slate-900 text-white text-[10px] font-mono px-2 py-0.5 rounded shadow z-10 tabular-nums">
                  {visibleDaily[hoveredChartIdx.idx].dayName.slice(0, 3)}: UV {visibleDaily[hoveredChartIdx.idx].uvIndex}
                </div>
              )}
              <svg viewBox="0 0 320 135" className="w-full h-36">
                <defs>
                  <linearGradient id="uvSpectrumGrad" x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0%" stopColor="#22c55e" />
                    <stop offset="40%" stopColor="#eab308" />
                    <stop offset="72%" stopColor="#f97316" />
                    <stop offset="100%" stopColor="#ef4444" />
                  </linearGradient>
                </defs>
                {[0, 2, 4, 6, 8, 10, 12].map((tick, i) => {
                  const y = 112 - i * 14.5;
                  return (
                    <g key={tick}>
                      <text x="4" y={y + 3} fontSize="8.5" fontFamily="monospace" fill="#94a3b8">
                        {tick}
                      </text>
                      <line
                        x1="24"
                        y1={y}
                        x2="314"
                        y2={y}
                        stroke={isLight ? '#e2e8f0' : '#1e293b'}
                        strokeDasharray="3 3"
                      />
                    </g>
                  );
                })}
                {visibleDaily.map((d, idx) => {
                  const colW = 284 / Math.max(1, visibleDaily.length);
                  const x = 28 + idx * colW + colW * 0.25;
                  const barW = Math.min(12, Math.max(7, colW * 0.45));
                  const barH = Math.max(12, (Math.min(12, d.uvIndex) / 12) * 87);
                  const barY = 112 - barH;
                  return (
                    <g
                      key={d.date}
                      onMouseEnter={() => setHoveredChartIdx({ chart: 'uv', idx })}
                      onMouseLeave={() => setHoveredChartIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={x}
                        y={barY}
                        width={barW}
                        height={barH}
                        rx={barW / 2}
                        fill="url(#uvSpectrumGrad)"
                      />
                      {idx === 0 && (
                        <>
                          <circle
                            cx={x + barW / 2}
                            cy={Math.max(28, barY + 12)}
                            r={4}
                            fill="#fbbf24"
                            stroke="#0f172a"
                            strokeWidth="1.5"
                          />
                          <text x={x + barW / 2} y="15" textAnchor="middle" fontSize="8" fontWeight="700" fill="#ea580c">
                            Today
                          </text>
                        </>
                      )}
                      <text
                        x={x + barW / 2}
                        y="128"
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight={idx === 0 ? '700' : '500'}
                        fill={idx === 0 ? (isLight ? '#0f172a' : '#ffffff') : '#64748b'}
                      >
                        {d.dayName.slice(0, 3)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>

        {/* ── 5. OPERATIONAL READINESS & MODULE QUICK-LAUNCH STRIP ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className={`rounded-3xl p-4 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className={`text-[11px] font-mono uppercase tracking-wider ${mutedText}`}>
                  Aviation Ceiling &amp; Vis
                </div>
                <div className={`text-lg font-bold font-mono mt-0.5 ${strongText}`}>
                  {flightCategory.code}
                </div>
              </div>
              <Plane className="w-4 h-4 text-sky-500 shrink-0" />
            </div>
            <div className={`text-xs ${mutedText}`}>{flightCategory.desc}</div>
            <button
              type="button"
              onClick={() => onSwitchView('imss')}
              className={`w-full py-2 px-3 rounded-xl text-xs font-mono font-semibold flex items-center justify-center gap-1.5 border transition-colors ${flightCategory.badgeClass}`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Open Doppler Radar</span>
            </button>
          </div>

          <div className={`rounded-3xl p-4 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className={`text-[11px] font-mono uppercase tracking-wider ${mutedText}`}>
                  Convective Lightning
                </div>
                <div className={`text-lg font-bold font-mono mt-0.5 ${strongText}`}>
                  {obs.precipRateMmH > 1 ? 'Active Sector' : 'Monitoring'}
                </div>
              </div>
              <Zap className="w-4 h-4 text-amber-500 shrink-0" />
            </div>
            <div className={`text-xs ${mutedText}`}>
              Solar Flux {obs.solarRadiationWm2} W/m² · Gusts {formatWind(obs.windGustKmh, unit)}
            </div>
            <button
              type="button"
              onClick={() => onSwitchView('meteo')}
              className={`w-full py-2 px-3 rounded-xl text-xs font-mono font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                isLight
                  ? 'bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-700'
                  : 'bg-cyan-950/50 hover:bg-cyan-900/60 border-cyan-500/40 text-cyan-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Meteo Intel &amp; Density</span>
            </button>
          </div>

          <div className={`rounded-3xl p-4 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className={`text-[11px] font-mono uppercase tracking-wider ${mutedText}`}>
                  Upper-Air &amp; Soundings
                </div>
                <div className={`text-lg font-bold font-mono mt-0.5 ${strongText}`}>
                  Spread {dewSpreadC}°C
                </div>
              </div>
              <Activity className="w-4 h-4 text-cyan-500 shrink-0" />
            </div>
            <div className={`text-xs ${mutedText}`}>
              Analyze Skew-T parcel lift, CAPE &amp; thermal inversions
            </div>
            <button
              type="button"
              onClick={() => onSwitchView('sounding')}
              className={`w-full py-2 px-3 rounded-xl text-xs font-mono font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                isLight
                  ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Open Skew-T Sounding Desk</span>
            </button>
          </div>

          <div className={`rounded-3xl p-4 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className={`text-[11px] font-mono uppercase tracking-wider ${mutedText}`}>
                  CAP Early Warnings
                </div>
                <div className={`text-lg font-bold font-mono mt-0.5 ${strongText}`}>
                  {alerts.length} Active Alerts
                </div>
              </div>
              <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
            </div>
            <div className={`text-xs truncate ${mutedText}`}>
              {alerts[0]?.headline || `Today hazard risk: ${activeDay?.hazardRisk || 'Low'}`}
            </div>
            <button
              type="button"
              onClick={() => onSwitchView('alerts')}
              className={`w-full py-2 px-3 rounded-xl text-xs font-mono font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                isLight
                  ? 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                  : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/40 text-rose-300'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Inspect Warning Matrix</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
