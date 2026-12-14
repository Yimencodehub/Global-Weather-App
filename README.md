# IMSS WeatherNow Enterprise — Meteorological Intelligence & Early Warning Platform

[![Build Status](https://img.shields.io/badge/Build-Vite_8_%2B_TypeScript-06b6d4?style=for-the-badge)](./package.json)
[![React 19](https://img.shields.io/badge/React-19.0-2563eb?style=for-the-badge)](./package.json)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4.3-0891b2?style=for-the-badge)](./src/index.css)
[![Test Suite](https://img.shields.io/badge/Automated_Tests-217%2F217_Passing-10b981?style=for-the-badge)](./test/run-all.ts)
[![WMO & CAP Compliant](https://img.shields.io/badge/Standards-WMO_SYNOP_%2F_CAP_v1.2-7c3aed?style=for-the-badge)](./src/components/WmoReports.tsx)

**IMSS WeatherNow Enterprise (v2.0)** is an operational meteorological intelligence, radar surveillance, upper-air sounding, and multi-hazard early warning platform engineered for weather operations centers, civil protection teams, aviation briefing desks, and climate researchers—responsive across desktop workstations, tablets, and mobile smartphones.

---

## Key Capabilities

### 1. Tactical Doppler Radar Workstation & RHI Cross-Section Inspector
- **Polarimetric Doppler Radar Scope**: Interactive canvas PPI display rendering Base Reflectivity ($Z$), Radial Velocity ($V_r$), Differential Reflectivity ($Z_{DR}$), Spectrum Width ($SW$), Radial Shear, and Correlation Coefficient ($\rho_{HV}$).
- **Range-Height Indicator (RHI) Vertical Cross-Section**: Live vertical slice inspector along any azimuth (`0°–359°`) with VCP elevation cuts, melting layer reference, touch/pointer probing, and one-tap beam tilt selection.
- **Supercell & Mesocyclone Kinematics**: Automated storm cell tracking (SCIT), Tornado Vortex Signature (TVS) & microburst shear couplets, hook-echo polygon contours, and 2D radar wind vector fields.
- **Real-Time CG Lightning Polarity & Cumulative Density Heatmap**: Dual-polarity Cloud-to-Ground (`+CG` / `-CG`) strike detection, peak current (`kA`), 24-hour lightning trend charts, and gridded `10 / 20 / 30 km` cumulative density heatmaps.
- **Aviation LLWS & Marine Buoy Telemetry**: Runway headwind/crosswind shear advisories (MBA/WSA/GFA) and offshore NDBC wave-spectrum buoy monitoring.

### 2. GOES & Himawari Orbital Infrared Satellite Overlays
- **Regional Auto-Selection**: Dynamically pairs stations with **GOES-16/18** (`75.2°W` / `137.2°W`) or **Himawari-9** (`140.7°E`).
- **Spectral Channels & Touch Probing**: Multi-channel IR Clean Window (`Band 13 / 10.3 µm`), Upper-Tropospheric Water Vapor (`Band 8 / 6.2 µm`), GeoColor, and Dust/Convective RGB composites—with interactive desktop hover and smartphone/tablet touch brightness-temperature ($T_B$) probing directly on the satellite canvas and GIS Leaflet map.

### 3. Skew-T Log-P Thermodynamic Soundings & Hodograph Workspace
- **Interactive Skew-T Diagram**: Plots temperature, dew point, parcel ascent curves, shaded positive CAPE / CIN areas, wind barbs, and multi-station sounding comparisons (`1000 hPa` to `100 hPa`).
- **Storm-Relative Wind Shear Hodograph**: Computes `0–1 km` and `0–3 km` Storm-Relative Helicity (SRH), Bunkers storm motion, and severe supercell rotational potential.
- **Automated CAPE Threshold Alarms**: Instant audio-visual warnings (Web Audio synthesized alert chimes + visual banners) when surface or mixed-layer CAPE exceeds severe thresholds.
- **Research CSV Export**: Exports raw pressure-level sounding layers plus derived thermodynamic indices (`CAPE`, `CIN`, `LI`, `K-Index`, `PWAT`, `LCL`, `LFC`, `EL`).

### 4. Forecasting Studio & GFS / ECMWF Ensemble Spaghetti Plumes
- **Dual NWP Ensemble Analysis**: Compares **ECMWF EPS (51 members)** and **GFS / NCEP GEFS (31 members)** spaghetti trajectories, P10–P90 spread envelopes, P25–P75 IQR bands, and threshold exceedance probabilities for temperature, precipitation, and wind.
- **24h Meteograms & 14-Day Synoptic Outlooks**: High-resolution hourly forecast strips, wind rose `16-sector` distribution analytics, and solar/UV skin-dosage modeling.

### 5. Climate Telemetry Analytics & Historical Archive
- **Decadal Anomaly & SPI Tracking**: Calibrated warming trendlines (OLS slope per decade), precipitation departures, and Standardized Precipitation Index (SPI) drought classification.
- **Climatology Comparison Engine**: Compare primary stations against reference stations or WMO Global Land baselines (`1961–1990`, `1981–2010`, `1991–2020`).

### 6. Early Warnings, Evacuation Routing & Chemical Dispersion
- **Multi-Hazard Alerts (CAP v1.2) & Evacuation Planner**: Flash-flood/gale scenario corridor modeling, shelter capacity allocation, bottleneck delay simulation, and KML GIS export.
- **Gaussian Atmospheric Plume Dispersion**: Models chemical, volcanic ash, wildfire smoke, and radiological downwind concentration contours and receptor arrival times.
- **WMO SYNOP / METAR / TAF Reports & SQL Workbench**: Printable station briefings, encoded meteorological bulletins, and an interactive in-browser telemetry SQL query workbench.

---

## Mobile, Tablet & Resilience Architecture

- **Mobile-First Navigation & Touch Ergonomics**: Responsive slide-over navigation drawer with collapsible accordion sections (`Primary Workspaces`, `Meteorological Modules`, `Observing Stations`), left-swipe-to-close touch gestures, `40–44px` touch targets, `touch-action: manipulation`, fluid `clamp()` typography scaling, and `-webkit-text-size-adjust: 100%`.
- **Offline Field PWA (Service Worker & Installability)**: Powered by `vite-plugin-pwa` (Workbox) with `192x192`, `512x512`, `maskable`, and `apple-touch-icon.png` assets, in-app install button (Chromium prompt + iOS instructions), and runtime caching for radar map tiles, satellite imagery snapshots, and CAP meteorological alerts (`imss-offline-field-v2`) for reliable offline field deployment.
- **Security & Accessibility Hardening**: Enforces `Content-Security-Policy` headers across `public/_headers`, `vercel.json`, and `index.html`; HTML/XML/KML escaping (`escapeHtml`, `escapeXml`), control-character sanitization, and `localStorage` schema validation; keyboard skip navigation (`#main-workspace`), semantic ARIA landmarks (`banner`, `main`, `navigation`, `region`), and Escape-dismissible `role="dialog"` modals.
- **Live Telemetry & Fallback Resilience**: Hydrates live global weather and geocoding from Open-Meteo and Nominatim OSM with automatic curated gazetteer fallbacks, coordinate validation guards, independent per-provider JSON error isolation, boundary clamping (`RH`, barometric pressure, dew point Magnus-Tetens NaN protection), and synthetic highland/latitudinal recovery telemetry when offline.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Framework & Language** | React 19, TypeScript, Vite 8 |
| **Styling & Motion** | Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons, Motion |
| **Visualization & GIS** | Leaflet 1.9, Recharts 3, HTML5 Canvas (Radar PPI, RHI, Satellite, Skew-T, Hodograph) |
| **PWA & Offline Storage** | `vite-plugin-pwa`, Workbox (`StaleWhileRevalidate` / `NetworkFirst` / `CacheFirst`), CacheStorage API |
| **Telemetry & AI** | Open-Meteo Forecast & Geocoding API, Nominatim OSM, `@google/genai` (optional AI briefing) |
| **Verification** | Automated 217-test suite (`tsx test/run-all.ts`), `tsc --noEmit` |

---

## Getting Started

### Prerequisites
- **Node.js 18+** (or Bun) and **npm**

### Local Development

```bash
# 1. Clone the repository
git clone https://github.com/YOUR_USERNAME/imss-weather-enterprise.git
cd imss-weather-enterprise

# 2. Install dependencies
npm install

# 3. Configure environment variables (optional, only if enabling AI briefings)
cp .env.example .env

# 4. Start the development server on http://localhost:3000
npm run dev
```

### Environment Variables (`.env.example`)

```env
GEMINI_API_KEY="MY_GEMINI_API_KEY"
APP_URL="MY_APP_URL"
```

---

## Verification & Automated Testing

Run TypeScript static type-checking, build the production bundle, and execute the full **217-test automated verification suite** (`Unit`, `Integration & API Fallback Resilience`, `Security`, and `System/UAT`):

```bash
# Type-check with TypeScript
npm run lint

# Build optimized production assets & Workbox service worker into dist/
npm run build

# Run all 217 automated tests (Unit: 46, Integration: 85, Security: 25, System/UAT: 61)
npm test
```

---

## Production Deployment

This repository includes preconfigured deployment files for zero-config static hosting:

- **Vercel**: Uses [`vercel.json`](./vercel.json) (`vite` framework, `dist` output, SPA rewrites, immutable asset caching, and security headers).
- **Cloudflare Pages / Netlify**: Uses [`public/_redirects`](./public/_redirects) for SPA routing and [`public/_headers`](./public/_headers) for `HSTS`, `X-Content-Type-Options`, `Permissions-Policy`, and PWA manifest headers.

---

## Project Structure

```text
├── public/
│   ├── _headers                  # Production CSP, security & SW cache headers
│   ├── _redirects                # SPA fallback rewrite rules
│   ├── manifest.webmanifest      # Progressive Web App manifest (any + maskable)
│   └── pwa-*.png / icon.svg      # Multi-size & iOS PWA icon assets
├── src/
│   ├── components/               # Radar, RHI, Skew-T, Satellite, GIS, Ensemble, PWA & Admin UIs
│   ├── hooks/                    # Install prompt & online/offline status hooks
│   ├── services/                 # metApi telemetry store & geocodingService with fallbacks
│   ├── utils/                    # Thermodynamics, Doppler kinematics, offline cache, escaping
│   ├── types/                    # Shared TypeScript meteorological interfaces
│   └── App.tsx                   # Multi-workspace shell, ARIA landmarks & code-split routes
├── test/
│   ├── unit.test.ts              # Physics, conversions, ensembles, soundings, CG lightning (46 tests)
│   ├── integration.test.ts       # Telemetry modules + mocked API failure/fallback tests (85 tests)
│   ├── security.test.ts          # XSS/XML escaping, CSP headers, sanitization, secret scan (25 tests)
│   ├── system.test.ts            # Build artifacts, routes, ARIA, PWA SW & mobile touch UAT (61 tests)
│   └── run-all.ts                # Unified verification runner
├── vercel.json                   # Vercel SPA, CSP & security header configuration
└── package.json
```

---

## License

Licensed for meteorological intelligence, educational research, and early-warning system demonstrations. Weather telemetry formats follow WMO SYNOP, ICAO METAR/TAF, and OASIS CAP v1.2 conventions.
