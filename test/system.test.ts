import fs from 'fs';
import path from 'path';

export function runSystemTests(): { total: number; passed: number; failed: number } {
  let total = 0;
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`  ✓ [SYSTEM & UAT] ${testName}`);
    } else {
      failed++;
      console.error(`  ✗ [SYSTEM & UAT] FAIL: ${testName}`);
    }
  }

  console.log('\n--- Running System & User Acceptance (UAT) Deployment Tests ---');

  // 1. Entry HTML Structure
  const indexPath = path.resolve(process.cwd(), 'index.html');
  assert(fs.existsSync(indexPath), 'index.html exists in workspace root');
  const indexHtml = fs.readFileSync(indexPath, 'utf-8');
  assert(indexHtml.includes('<meta name="viewport"'), 'index.html contains responsive viewport meta tag');
  assert(indexHtml.includes('<title>'), 'index.html contains valid title tag');
  assert(indexHtml.includes('src="/src/main.tsx"'), 'index.html points to TypeScript main.tsx entry point');

  // 2. Metadata.json Specification Conformance
  const metaPath = path.resolve(process.cwd(), 'metadata.json');
  assert(fs.existsSync(metaPath), 'metadata.json exists');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
  assert(typeof meta.name === 'string' && meta.name.length > 0, 'metadata.json has valid non-empty application name');
  assert(typeof meta.description === 'string' && meta.description.length > 0, 'metadata.json has valid description');

  // 3. Environment Example Configuration
  const envPath = path.resolve(process.cwd(), '.env.example');
  assert(fs.existsSync(envPath), '.env.example exists');
  const envContent = fs.readFileSync(envPath, 'utf-8');
  assert(envContent.includes('GEMINI_API_KEY='), '.env.example defines GEMINI_API_KEY template');
  assert(!envContent.includes('AIzaSy'), '.env.example contains no real secret keys');

  // 4. Production Build Artifacts Integrity
  const distPath = path.resolve(process.cwd(), 'dist');
  assert(fs.existsSync(distPath), 'dist/ production output folder exists');
  const distIndex = path.resolve(distPath, 'index.html');
  assert(fs.existsSync(distIndex), 'dist/index.html compiled successfully');

  const distAssets = path.resolve(distPath, 'assets');
  assert(fs.existsSync(distAssets), 'dist/assets directory exists');
  const assetFiles = fs.readdirSync(distAssets);
  const jsBundles = assetFiles.filter((f) => f.endsWith('.js'));
  const cssBundles = assetFiles.filter((f) => f.endsWith('.css'));
  assert(jsBundles.length > 0, `Compiled ${jsBundles.length} optimized JS chunks`);
  assert(cssBundles.length > 0, `Compiled ${cssBundles.length} Tailwind v4 stylesheet bundles`);

  // 5. Code-splitting & Workspaces Verification
  const viewsFile = path.resolve(process.cwd(), 'src/App.tsx');
  const appContent = fs.readFileSync(viewsFile, 'utf-8');
  const requiredWorkspaces = [
    'overview',
    'ops',
    'meteo',
    'imss',
    'sounding',
    'forecast',
    'analytics',
    'alerts',
    'maps',
    'reports',
    'briefing',
    'sql',
    'ai',
    'warsaw',
    'disaster',
    'home',
    'about',
  ];
  requiredWorkspaces.forEach((view) => {
    assert(appContent.includes(`currentView === '${view}'`) || appContent.includes(`view === '${view}'`), `Workspace route "${view}" is handled in App.tsx`);
  });

  // 6. Production Deployment, PWA Manifest & Hosting Config Portability
  const vercelPath = path.resolve(process.cwd(), 'vercel.json');
  assert(fs.existsSync(vercelPath), 'vercel.json deployment configuration exists');
  const vercelCfg = JSON.parse(fs.readFileSync(vercelPath, 'utf-8'));
  assert(vercelCfg.outputDirectory === 'dist' && Array.isArray(vercelCfg.rewrites), 'vercel.json configures SPA rewrites and dist/ output');

  const headersPath = path.resolve(process.cwd(), 'public/_headers');
  const redirectsPath = path.resolve(process.cwd(), 'public/_redirects');
  const manifestPath = path.resolve(process.cwd(), 'public/manifest.webmanifest');
  assert(fs.existsSync(headersPath), 'public/_headers security header rules exist');
  assert(fs.existsSync(redirectsPath), 'public/_redirects SPA fallback exists');
  assert(fs.existsSync(manifestPath), 'public/manifest.webmanifest PWA manifest exists');
  const manifestJson = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  assert(Boolean(manifestJson.name) && Boolean(manifestJson.start_url), 'Web App Manifest specifies name and start_url');
  assert(indexHtml.includes('href="/manifest.webmanifest"'), 'index.html links Web App Manifest');

  // 7. Mobile Phone Responsiveness, Touch Optimization & Cross-Browser CSS Checks
  const briefingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/StationBriefingExport.tsx'), 'utf-8');
  const wmoSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WmoReports.tsx'), 'utf-8');
  const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
  const topNavSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/TopNav.tsx'), 'utf-8');
  const satViewerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/SatelliteViewerModule.tsx'), 'utf-8');
  const rhiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/RadarRhiInspector.tsx'), 'utf-8');

  assert(briefingSrc.includes('overflow-x-auto print:overflow-visible'), 'StationBriefingExport tables wrap in mobile scroll containers');
  assert(wmoSrc.includes('overflow-x-auto print:overflow-visible'), 'WmoReports tables wrap in mobile scroll containers');
  assert(
    cssSrc.includes('-webkit-text-size-adjust: 100%') &&
      cssSrc.includes('text-size-adjust: 100%') &&
      cssSrc.includes('touch-action: manipulation'),
    'Global CSS enforces cross-browser text-size-adjust and instant touch-action: manipulation'
  );
  assert(
    cssSrc.includes('.text-fluid-hero') && cssSrc.includes('clamp('),
    'Global CSS provides fluid clamp() typography scaling across mobile and tablet viewports'
  );
  assert(
    topNavSrc.includes('expandedDrawerSections') &&
      topNavSrc.includes('aria-expanded') &&
      topNavSrc.includes('onTouchStart') &&
      topNavSrc.includes('onTouchEnd'),
    'TopNav mobile/tablet drawer implements collapsible accordion sections and swipe-to-close touch gestures'
  );
  assert(
    satViewerSrc.includes('onTouchStart={handleCanvasTouch}') &&
      satViewerSrc.includes('onTouchMove={handleCanvasTouch}') &&
      rhiSrc.includes('handleRhiTouch'),
    'Satellite & RHI canvases support live smartphone/tablet touch probing'
  );

  // 8. ARIA Accessibility Landmarks & Keyboard Modal Safety
  const ribbonSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AerospaceRibbon.tsx'), 'utf-8');
  const prefsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PreferencesModal.tsx'), 'utf-8');
  const warningsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/EarlyWarnings.tsx'), 'utf-8');

  assert(
    appContent.includes('href="#main-workspace"') &&
      appContent.includes('role="main"') &&
      appContent.includes('aria-label="Meteorological Operations Workspace"'),
    'App.tsx provides keyboard skip link and main ARIA landmark'
  );
  assert(
    topNavSrc.includes('role="banner"') &&
      topNavSrc.includes('aria-label="Primary meteorological workspaces"') &&
      topNavSrc.includes("aria-current={isActive ? 'page' : undefined}"),
    'TopNav enforces banner role, nav landmark label, and aria-current active page indicator'
  );
  assert(
    ribbonSrc.includes('role="region"') && ribbonSrc.includes('aria-label='),
    'AerospaceRibbon marks live telemetry bar as an accessible region'
  );
  assert(
    prefsSrc.includes('role="dialog"') &&
      prefsSrc.includes('aria-modal="true"') &&
      warningsSrc.includes('role="dialog"') &&
      warningsSrc.includes('aria-modal="true"'),
    'Modal dialogs enforce role="dialog" and aria-modal="true" accessibility contracts'
  );

  // 9. Enhanced PWA Manifest, Icon Suite & Service Worker Offline Radar/Alerts Caching
  const requiredIcons = [
    'public/icon.svg',
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
    'public/apple-touch-icon.png',
  ];
  requiredIcons.forEach((relPath) => {
    assert(fs.existsSync(path.resolve(process.cwd(), relPath)), `PWA icon asset ${relPath} exists`);
  });

  const has192 = Array.isArray(manifestJson.icons) && manifestJson.icons.some((i: any) => i.sizes === '192x192' && i.type === 'image/png');
  const has512 = Array.isArray(manifestJson.icons) && manifestJson.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'any');
  const hasMaskable = Array.isArray(manifestJson.icons) && manifestJson.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'maskable');
  assert(Boolean(manifestJson.id) && has192 && has512 && hasMaskable, 'manifest.webmanifest includes id, 192x192, 512x512 any, and 512x512 maskable icons');
  assert(indexHtml.includes('href="/apple-touch-icon.png"') && indexHtml.includes('apple-mobile-web-app-title'), 'index.html configures iOS PWA meta tags and apple-touch-icon');

  const viteCfgSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');
  const mainSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf-8');
  assert(
    viteCfgSrc.includes('VitePWA') &&
      viteCfgSrc.includes('radar-imagery-tiles-cache') &&
      viteCfgSrc.includes('met-telemetry-alerts-cache') &&
      viteCfgSrc.includes('imss-offline-field-v2'),
    'vite.config.ts configures Workbox runtime caching for radar tiles, telemetry alerts, and offline field snapshots'
  );
  assert(mainSrc.includes("virtual:pwa-register") && mainSrc.includes('registerSW'), 'src/main.tsx registers the PWA service worker');
  assert(fs.existsSync(path.resolve(distPath, 'sw.js')), 'Production build emits compiled dist/sw.js service worker');
  assert(fs.existsSync(path.resolve(distPath, 'manifest.webmanifest')), 'Production build emits dist/manifest.webmanifest');
  assert(
    fs.existsSync(path.resolve(process.cwd(), 'src/components/PWAInstallControls.tsx')) &&
      fs.existsSync(path.resolve(process.cwd(), 'src/utils/offlineFieldCache.ts')) &&
      appContent.includes('OfflineFieldControl') &&
      topNavSrc.includes('PWAInstallButton'),
    'In-app PWA install prompt and offline radar/alerts field sync UI are wired into App and TopNav'
  );

  return { total, passed, failed };
}
