import React, { useState, useEffect, useCallback } from 'react';
import {
  DEFAULT_PROPERTY_ID,
  fetchWaterMeters,
  fetchWaterReadings,
  recordWaterReading,
  registerWaterMeter,
  toggleWaterMeterActive,
} from '../services/waterService';
import {
  WaterMeter,
  WaterMeterCreateInput,
  WaterReading,
  WaterReadingCreateInput,
} from '../types/water';
import { MeterRegistrationPanel } from './water/MeterRegistrationPanel';
import { WaterReadingForm } from './water/WaterReadingForm';
import { WaterReadingHistory } from './water/WaterReadingHistory';

interface WaterMetersModuleProps {
  isOnline: boolean;
  propertyId?: string;
}

export const WaterMetersModule: React.FC<WaterMetersModuleProps> = ({
  isOnline,
  propertyId = DEFAULT_PROPERTY_ID,
}) => {
  const [meters, setMeters] = useState<WaterMeter[]>([]);
  const [readings, setReadings] = useState<WaterReading[]>([]);
  const [selectedMeterId, setSelectedMeterId] = useState<string>('');

  const loadData = useCallback(async () => {
    const [{ meters: loadedMeters }, loadedReadings] = await Promise.all([
      fetchWaterMeters(propertyId, isOnline),
      fetchWaterReadings(propertyId, isOnline),
    ]);
    setMeters(loadedMeters);
    setReadings(loadedReadings);
    setSelectedMeterId((prev) => {
      if (prev && loadedMeters.some((m) => m.id === prev && m.is_active)) return prev;
      return loadedMeters.find((m) => m.is_active)?.id || '';
    });
  }, [propertyId, isOnline]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRegisterMeter = async (input: WaterMeterCreateInput) => {
    const created = await registerWaterMeter(input, isOnline);
    await loadData();
    if (created.is_active) {
      setSelectedMeterId(created.id);
    }
  };

  const handleToggleActive = async (meterId: string, nextActive: boolean) => {
    await toggleWaterMeterActive(meterId, nextActive, isOnline);
    await loadData();
  };

  const handleSaveReading = async (meter: WaterMeter, input: WaterReadingCreateInput) => {
    const saved = await recordWaterReading({ meter, input, isOnline });
    await loadData();
    return saved;
  };

  return (
    <div className="space-y-6">
      <MeterRegistrationPanel
        propertyId={propertyId}
        meters={meters}
        selectedMeterId={selectedMeterId}
        onSelectMeter={setSelectedMeterId}
        onRegisterMeter={handleRegisterMeter}
        onToggleActive={handleToggleActive}
      />

      <WaterReadingForm
        propertyId={propertyId}
        meters={meters}
        selectedMeterId={selectedMeterId}
        onSelectMeter={setSelectedMeterId}
        isOnline={isOnline}
        onSaveReading={handleSaveReading}
      />

      <WaterReadingHistory meters={meters} readings={readings} />
    </div>
  );
};
