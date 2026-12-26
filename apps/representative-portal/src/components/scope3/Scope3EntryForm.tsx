import React, { useState, useRef, useEffect } from 'react';
import {
  UtensilsCrossed,
  Trash2,
  Shirt,
  Car,
  Camera,
  Upload,
  X,
  CheckCircle2,
  AlertTriangle,
  HardDriveDownload,
  Loader2,
  Calculator,
} from 'lucide-react';
import {
  FoodCategoryItem,
  Scope3Category,
  Scope3Entry,
  Scope3EntryCreateInput,
  Scope3EvidenceAttachment,
  TRANSPORT_TYPE_OPTIONS,
  TransportType,
  VEHICLE_FUEL_OPTIONS,
  VehicleFuel,
  WASTE_DISPOSAL_OPTIONS,
  WASTE_STREAM_OPTIONS,
  WasteDisposalRoute,
  WasteStream,
} from '../../types/scope3';
import { computeSha256 } from '../../services/ledgerStore';

interface Scope3EntryFormProps {
  propertyId: string;
  foodCategories: FoodCategoryItem[];
  isOnline: boolean;
  onSaveEntry: (input: Scope3EntryCreateInput) => Promise<Scope3Entry>;
}

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const CATEGORY_CARDS: {
  id: Scope3Category;
  title: string;
  subtitle: string;
  icon: React.ElementType;
}[] = [
  {
    id: 'food',
    title: 'Food Purchases',
    subtitle: 'Kitchen stock & supplies (kg)',
    icon: UtensilsCrossed,
  },
  {
    id: 'waste',
    title: 'Waste Haulage',
    subtitle: 'Streams & disposal routes (kg)',
    icon: Trash2,
  },
  {
    id: 'laundry',
    title: 'Outsourced Laundry',
    subtitle: 'Off-site linen washing (kg)',
    icon: Shirt,
  },
  {
    id: 'transport',
    title: 'Guest Transport',
    subtitle: 'Transfers, safaris & vans (km)',
    icon: Car,
  },
];

export const Scope3EntryForm: React.FC<Scope3EntryFormProps> = ({
  propertyId,
  foodCategories,
  isOnline,
  onSaveEntry,
}) => {
  const [category, setCategory] = useState<Scope3Category>('food');
  const [periodMonth, setPeriodMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [recordedBy, setRecordedBy] = useState<string>('Hotel Sustainability Rep');
  const [notes, setNotes] = useState<string>('');

  // Food fields
  const [foodCategoryId, setFoodCategoryId] = useState<number>(foodCategories[0]?.id ?? 1);
  const [foodQuantityKg, setFoodQuantityKg] = useState<string>('');
  const [supplier, setSupplier] = useState<string>('');
  const [costLkr, setCostLkr] = useState<string>('');

  // Waste fields
  const [wasteStream, setWasteStream] = useState<WasteStream>('organic');
  const [disposalRoute, setDisposalRoute] = useState<WasteDisposalRoute>('composting');
  const [wasteWeightKg, setWasteWeightKg] = useState<string>('');
  const [contractorName, setContractorName] = useState<string>('');

  // Laundry fields
  const [linenWeightKg, setLinenWeightKg] = useState<string>('');
  const [vendorName, setVendorName] = useState<string>('');

  // Guest Transport fields
  const [transportType, setTransportType] = useState<TransportType>('airport_transfer');
  const [vehicleFuel, setVehicleFuel] = useState<VehicleFuel>('diesel');
  const [distanceKm, setDistanceKm] = useState<string>('');
  const [passengerCount, setPassengerCount] = useState<string>('');

  // Photo evidence
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<Scope3Entry | null>(null);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  const selectedFoodCategory =
    foodCategories.find((c) => c.id === foodCategoryId) || foodCategories[0] || null;
  const parsedFoodQty = foodQuantityKg.trim() === '' ? NaN : parseFloat(foodQuantityKg);
  const liveFoodEstimateKg =
    category === 'food' &&
    selectedFoodCategory &&
    Number.isFinite(parsedFoodQty) &&
    parsedFoodQty > 0
      ? Math.round(parsedFoodQty * selectedFoodCategory.default_factor_kg_co2e * 100) / 100
      : null;

  const handleCategorySwitch = (next: Scope3Category) => {
    setCategory(next);
    setError(null);
    setSavedBanner(null);
  };

  const handlePhotoSelect = (file: File) => {
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPEG, PNG, or WebP) for the receipt photo.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Attached receipt photo exceeds the 15 MB size limit.');
      return;
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const clearPhoto = () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedBanner(null);

    if (!recordedBy.trim()) {
      setError('Please enter your name or staff ID.');
      return;
    }

    const basePayload: Scope3EntryCreateInput = {
      property_id: propertyId,
      category,
      period: `${periodMonth}-01`,
      notes: notes.trim() || null,
      recorded_by: recordedBy.trim(),
    };

    if (category === 'food') {
      const qty = parseFloat(foodQuantityKg);
      if (!Number.isFinite(qty) || qty <= 0) {
        setError('Please enter a food purchase quantity greater than zero.');
        return;
      }
      const parsedCost = costLkr.trim() === '' ? null : parseFloat(costLkr);
      if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
        setError('Cost (LKR) cannot be negative.');
        return;
      }
      basePayload.food_category_id = foodCategoryId;
      basePayload.quantity_kg = qty;
      basePayload.supplier = supplier.trim() || null;
      basePayload.cost_lkr = parsedCost;
    } else if (category === 'waste') {
      const wt = parseFloat(wasteWeightKg);
      if (!Number.isFinite(wt) || wt <= 0) {
        setError('Please enter a waste weight greater than zero.');
        return;
      }
      basePayload.waste_stream = wasteStream;
      basePayload.disposal_route = disposalRoute;
      basePayload.weight_kg = wt;
      basePayload.contractor_name = contractorName.trim() || null;
    } else if (category === 'laundry') {
      const wt = parseFloat(linenWeightKg);
      if (!Number.isFinite(wt) || wt <= 0) {
        setError('Please enter a linen weight greater than zero.');
        return;
      }
      if (!vendorName.trim()) {
        setError('Please enter the outsourced laundry vendor name.');
        return;
      }
      basePayload.linen_weight_kg = wt;
      basePayload.vendor_name = vendorName.trim();
    } else if (category === 'transport') {
      const dist = parseFloat(distanceKm);
      if (!Number.isFinite(dist) || dist <= 0) {
        setError('Please enter a travel distance greater than zero.');
        return;
      }
      let pax: number | null = null;
      if (passengerCount.trim() !== '') {
        const parsedPax = Number(passengerCount);
        if (!Number.isInteger(parsedPax) || parsedPax <= 0) {
          setError('Passenger count must be a whole number greater than zero.');
          return;
        }
        pax = parsedPax;
      }
      basePayload.transport_type = transportType;
      basePayload.vehicle_fuel = vehicleFuel;
      basePayload.distance_km = dist;
      basePayload.passenger_count = pax;
    }

    setSubmitting(true);
    try {
      let evidence: Scope3EvidenceAttachment | null = null;
      if (photoFile) {
        const buffer = await photoFile.arrayBuffer();
        const fileHash = await computeSha256(buffer);
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(photoFile);
        });
        evidence = {
          file_name: photoFile.name,
          file_hash: fileHash,
          file_url: dataUrl,
          mime_type: photoFile.type,
          file_size_bytes: photoFile.size,
          uploaded_by: recordedBy.trim(),
          uploaded_at: new Date().toISOString(),
        };
      }

      const saved = await onSaveEntry({ ...basePayload, evidence });
      setSavedBanner(saved);

      // Reset numeric & optional text fields for quick next entry
      setFoodQuantityKg('');
      setSupplier('');
      setCostLkr('');
      setWasteWeightKg('');
      setContractorName('');
      setLinenWeightKg('');
      setVendorName('');
      setDistanceKm('');
      setPassengerCount('');
      setNotes('');
      clearPhoto();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save Scope 3 entry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              Record Scope 3 Activity
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Log monthly food purchases, waste haulage, outsourced laundry, and guest transport with optional receipt evidence.
          </p>
        </div>
      </div>

      {/* Category Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {CATEGORY_CARDS.map((card) => {
          const Icon = card.icon;
          const active = category === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleCategorySwitch(card.id)}
              className={`p-4 rounded-xl border text-left transition-all ${
                active
                  ? 'bg-brand-teal-atmospheric/80 border-brand-emerald-electric text-brand-white shadow-glow-emerald/30'
                  : 'bg-brand-forest-shadow/60 border-brand-teal-mountain/40 text-brand-seaglass hover:border-brand-emerald-fresh/50 hover:text-brand-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                    active
                      ? 'bg-brand-emerald-electric text-brand-midnight'
                      : 'bg-brand-midnight/80 text-brand-emerald-mint border border-brand-teal-mountain/50'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{card.title}</div>
                  <div className="text-[11px] text-brand-seaglass/70 truncate">
                    {card.subtitle}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Entry Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Shared Billing Month + Staff Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
              Billing Month *
            </label>
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
              Recorded By *
            </label>
            <input
              type="text"
              value={recordedBy}
              onChange={(e) => setRecordedBy(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>

          {/* Category-specific fields */}
          {category === 'food' && (
            <>
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Food Category *
                </label>
                <select
                  value={foodCategoryId}
                  onChange={(e) => setFoodCategoryId(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
                >
                  {foodCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name} ({cat.default_factor_kg_co2e} kg CO₂e/kg)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Quantity (kg) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={foodQuantityKg}
                  onChange={(e) => setFoodQuantityKg(e.target.value)}
                  placeholder="e.g. 125"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Total Cost (LKR, Optional)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={costLkr}
                  onChange={(e) => setCostLkr(e.target.value)}
                  placeholder="e.g. 32500"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Supplier Name (Optional)
                </label>
                <input
                  type="text"
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  placeholder="e.g. Local Farm Co-op / Cargills Wholesale"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>
            </>
          )}

          {category === 'waste' && (
            <>
              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Waste Type *
                </label>
                <select
                  value={wasteStream}
                  onChange={(e) => setWasteStream(e.target.value as WasteStream)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
                >
                  {WASTE_STREAM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Disposal Method *
                </label>
                <select
                  value={disposalRoute}
                  onChange={(e) => setDisposalRoute(e.target.value as WasteDisposalRoute)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
                >
                  {WASTE_DISPOSAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Weight (kg) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={wasteWeightKg}
                  onChange={(e) => setWasteWeightKg(e.target.value)}
                  placeholder="e.g. 180"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>

              <div className="lg:col-span-3">
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Haulage Contractor / Facility (Optional)
                </label>
                <input
                  type="text"
                  value={contractorName}
                  onChange={(e) => setContractorName(e.target.value)}
                  placeholder="e.g. Pradeshiya Sabha Collection / EcoCycle Lanka"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>
            </>
          )}

          {category === 'laundry' && (
            <>
              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Linen Weight (kg) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={linenWeightKg}
                  onChange={(e) => setLinenWeightKg(e.target.value)}
                  placeholder="e.g. 420"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Laundry Vendor Name *
                </label>
                <input
                  type="text"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  placeholder="e.g. Southern Hospitality Linen Services"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>
            </>
          )}

          {category === 'transport' && (
            <>
              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Transport Type *
                </label>
                <select
                  value={transportType}
                  onChange={(e) => setTransportType(e.target.value as TransportType)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
                >
                  {TRANSPORT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Vehicle Fuel Type *
                </label>
                <select
                  value={vehicleFuel}
                  onChange={(e) => setVehicleFuel(e.target.value as VehicleFuel)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
                >
                  {VEHICLE_FUEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Total Distance (km) *
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(e.target.value)}
                  placeholder="e.g. 265"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                  Passengers (Optional)
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={passengerCount}
                  onChange={(e) => setPassengerCount(e.target.value)}
                  placeholder="e.g. 6"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                />
              </div>
            </>
          )}
        </div>

        {/* Indicative Food CO2e Preview */}
        {liveFoodEstimateKg !== null && selectedFoodCategory && (
          <div className="p-4 rounded-xl border bg-brand-teal-atmospheric/50 border-brand-emerald-electric/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-xs text-brand-seaglass">
              <Calculator className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
              <div>
                <div className="font-semibold text-brand-white">
                  Indicative Food Footprint Estimate
                </div>
                <div className="text-[11px] text-brand-seaglass/80 mt-0.5 font-mono">
                  {parsedFoodQty.toLocaleString()} kg × {selectedFoodCategory.default_factor_kg_co2e} kg CO₂e/kg (draft factor)
                </div>
              </div>
            </div>
            <div className="text-lg font-bold font-mono text-brand-emerald-electric">
              {liveFoodEstimateKg.toLocaleString()} kg CO₂e
            </div>
          </div>
        )}

        {/* Receipt / Supporting Evidence Photo + Notes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl bg-brand-midnight/60 border border-brand-teal-mountain/50 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-brand-seaglass">
                Receipt / Invoice Photo (Optional Evidence)
              </span>
              {photoFile && (
                <button
                  type="button"
                  onClick={clearPhoto}
                  className="text-[11px] text-brand-gold-sunset hover:underline flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  Remove
                </button>
              )}
            </div>

            {photoPreviewUrl && photoFile ? (
              <div className="flex items-center gap-3">
                <img
                  src={photoPreviewUrl}
                  alt="Supporting evidence preview"
                  className="w-16 h-16 object-cover rounded-lg border border-brand-teal-mountain/60"
                />
                <div className="text-xs min-w-0">
                  <div className="text-brand-white font-medium truncate">{photoFile.name}</div>
                  <div className="text-[11px] text-brand-seaglass/60">
                    {(photoFile.size / 1024).toFixed(0)} KB • Attached as activity evidence
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-teal-atmospheric/80 hover:bg-brand-teal-atmospheric border border-brand-teal-mountain text-xs text-brand-white transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-brand-emerald-electric" />
                  <span>Take Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-forest-shadow hover:bg-brand-forest-shadow/80 border border-brand-teal-mountain text-xs text-brand-seaglass transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Image</span>
                </button>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handlePhotoSelect(e.target.files[0])}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handlePhotoSelect(e.target.files[0])}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
              Remarks / Reference Notes (Optional)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Monthly supplier invoice #4412, weighbridge slip reference, or route notes..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>
        </div>

        {!isOnline && (
          <div className="p-3 rounded-xl bg-brand-gold-sunset/10 border border-brand-gold-sunset/40 text-brand-gold-sunset text-xs flex items-center gap-2">
            <HardDriveDownload className="w-4 h-4 flex-shrink-0" />
            <span>
              You are offline. Entries are saved on this device and recorded in Confirmed Ledger History.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/40 text-brand-gold-sunset text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {savedBanner && (
          <div className="p-3.5 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 text-brand-emerald-mint text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
            <span>
              Saved <strong>{savedBanner.display_label}</strong> ({savedBanner.quantity.toLocaleString()}{' '}
              {savedBanner.unit}) for <strong>{savedBanner.period.slice(0, 7)}</strong> and added to Confirmed Ledger History.
            </span>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Activity...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Save Scope 3 Entry</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
