import { useState, useEffect, useRef, useCallback } from 'react';
import { ocrApiClient } from '../services/api';
import type { HealthCheckService } from '../services/contracts';

const HEALTH_PING_INTERVAL_MS = 20_000;

/**
 * Monitors browser connectivity & backend liveness while suppressing status
 * flips during active CPU OCR extraction (preserves the status-flicker fix).
 */
export function useConnectivity(healthService: HealthCheckService = ocrApiClient) {
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const isExtractingRef = useRef<boolean>(false);

  const markExtractionStart = useCallback(() => {
    isExtractingRef.current = true;
  }, []);

  const markExtractionEnd = useCallback(() => {
    isExtractingRef.current = false;
  }, []);

  useEffect(() => {
    const updateOnlineStatus = async () => {
      if (isExtractingRef.current) return;

      if (!navigator.onLine) {
        setIsOnline(false);
        return;
      }
      const health = await healthService.checkBackendHealth();
      setIsOnline(health.online);
    };

    const handleOffline = () => setIsOnline(false);

    updateOnlineStatus();

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', handleOffline);

    const interval = setInterval(updateOnlineStatus, HEALTH_PING_INTERVAL_MS);

    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [healthService]);

  return {
    isOnline,
    markExtractionStart,
    markExtractionEnd,
  };
}
