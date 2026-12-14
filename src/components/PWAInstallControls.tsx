import React, { useEffect, useState } from 'react';
import { Download, Smartphone, WifiOff, CheckCircle2, HardDriveDownload } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';
import { WeatherStation, EarlyWarningAlert } from '../types/weather';
import { MeteorologicalApiService } from '../services/metApi';
import {
  cacheFieldRadarAndAlerts,
  readOfflineFieldMeta,
  OfflineFieldSnapshotMeta,
} from '../utils/offlineFieldCache';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  fullWidth = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install IMSS WeatherNow Progressive Web App"
        className={`${
          fullWidth ? 'w-full justify-center min-h-[44px]' : 'h-8.5'
        } px-2.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 shadow-sm transition-colors shrink-0`}
        title="Install IMSS WeatherNow on this device for offline field access"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? 'hidden xl:inline' : ''}>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="How to install IMSS WeatherNow on iOS"
          className={`${
            fullWidth ? 'w-full justify-center min-h-[44px]' : 'h-8.5'
          } px-2.5 bg-slate-900/90 border border-cyan-500/50 hover:border-cyan-400 text-cyan-300 rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors shrink-0`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span className={compact ? 'hidden xl:inline' : ''}>Install iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#0b1324] border border-slate-700 p-5 shadow-2xl space-y-3 text-slate-200">
              <h3 id="ios-install-title" className="text-base font-bold text-white">
                Install on iPhone or iPad
              </h3>
              <p className="text-xs leading-relaxed text-slate-300">
                1. Tap the <strong>Share</strong> icon in the Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong> to enable offline radar and alerts.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface OfflineFieldControlProps {
  station: WeatherStation;
  alerts: EarlyWarningAlert[];
}

export const OfflineFieldControl: React.FC<OfflineFieldControlProps> = ({ station, alerts }) => {
  const isOnline = useOnlineStatus();
  const [meta, setMeta] = useState<OfflineFieldSnapshotMeta | null>(() => readOfflineFieldMeta());
  const [isSyncing, setIsSyncing] = useState(false);

  // Automatically refresh the offline radar + alerts bundle whenever station or alerts update online
  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    const obs = MeteorologicalApiService.getCurrentObservation(station.id);
    const frame = MeteorologicalApiService.getRadarFrames()[0];
    cacheFieldRadarAndAlerts({ station, observation: obs, frame, alerts }).then((saved) => {
      if (active) setMeta(saved);
    });
    return () => {
      active = false;
    };
  }, [isOnline, station, alerts]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const obs = MeteorologicalApiService.getCurrentObservation(station.id);
      const frame = MeteorologicalApiService.getRadarFrames()[0];
      const saved = await cacheFieldRadarAndAlerts({ station, observation: obs, frame, alerts });
      setMeta(saved);
    } finally {
      setIsSyncing(false);
    }
  };

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-950/95 border border-amber-500/70 px-3.5 py-2.5 text-xs font-mono text-amber-100 shadow-2xl backdrop-blur-md no-print"
    >
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="truncate">
          Offline Field Mode · {meta ? `${meta.stationIcao} radar & ${meta.alertsCount} alerts cached` : 'Cached telemetry active'}
        </span>
      </div>
      <button
        type="button"
        onClick={handleManualSync}
        disabled={isSyncing}
        aria-label="Refresh offline radar and alerts snapshot"
        className="min-h-[36px] px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 flex items-center gap-1 shrink-0"
      >
        {isSyncing ? <HardDriveDownload className="w-3.5 h-3.5 animate-pulse" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
        <span>{isSyncing ? 'Syncing...' : 'Verify Cache'}</span>
      </button>
    </div>
  );
};
