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
  Plus,
  ScanText,
  Sparkles,
  Check,
} from 'lucide-react';
import {
  FoodCategoryItem,
  Scope3BatchSaveResult,
  Scope3Category,
  Scope3Entry,
  Scope3EntryCreateInput,
  Scope3EvidenceAttachment,
  Scope3ReceiptOcrSuggestion,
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
import { scanScope3Receipt } from '../../services/scope3ReceiptOcr';

interface Scope3EntryFormProps {
  propertyId: string;
  foodCategories: FoodCategoryItem[];
  isOnline: boolean;
  onSaveEntry: (input: Scope3EntryCreateInput) => Promise<Scope3Entry>;
  onSaveBatch?: (items: Scope3EntryCreateInput[]) => Promise<Scope3BatchSaveResult>;
}

interface FoodLineItemRow {
  rowId: string;
  foodCategoryId: number;
  quantityKg: string;
  costLkr: string;
  fromOcr?: boolean;
  ocrConfidence?: number;
  needsReview?: boolean;
  sourceLine?: string;
}

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

function createFoodRow(defaultCategoryId: number, seed?: Partial<FoodLineItemRow>): FoodLineItemRow {
  return {
    rowId: `food-row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    foodCategoryId: defaultCategoryId,
    quantityKg: '',
    costLkr: '',
    ...seed,
  };
}

const CATEGORY_CARDS: {
  id: Scope3Category;
  title: string;
  subtitle: string;
  icon: React.ElementType;
}[] = [
  {
    id: 'food',
    title: 'Food Purchases',
    subtitle: 'Multi-item receipt & stock (kg)',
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
  onSaveBatch,
}) => {
  const defaultFoodCategoryId = foodCategories[0]?.id ?? 1;

  const [category, setCategory] = useState<Scope3Category>('food');

  // Shared invoice / receipt metadata (entered once per receipt)
  const [periodMonth, setPeriodMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [recordedBy, setRecordedBy] = useState<string>('Hotel Sustainability Rep');
  const [supplier, setSupplier] = useState<string>('');
  const [supplierNeedsReview, setSupplierNeedsReview] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');

  // Food multi-item line rows
  const [foodRows, setFoodRows] = useState<FoodLineItemRow[]>([
    createFoodRow(defaultFoodCategoryId),
  ]);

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

  // Photo evidence & optional OCR pre-fill state (HITL — never auto-saved)
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [ocrScanning, setOcrScanning] = useState<boolean>(false);
  const [ocrSuggestion, setOcrSuggestion] = useState<Scope3ReceiptOcrSuggestion | null>(null);
  const [showRawOcrText, setShowRawOcrText] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBannerText, setSavedBannerText] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  // Live batch totals for Food Purchases
  const foodTotals = foodRows.reduce(
    (acc, row) => {
      const qty = row.quantityKg.trim() === '' ? NaN : parseFloat(row.quantityKg);
      const cost = row.costLkr.trim() === '' ? NaN : parseFloat(row.costLkr);
      const cat = foodCategories.find((c) => c.id === row.foodCategoryId) || foodCategories[0];
      if (Number.isFinite(qty) && qty > 0) {
        acc.validRows += 1;
        acc.totalKg += qty;
        if (cat) {
          acc.totalCo2e += qty * cat.default_factor_kg_co2e;
        }
      }
      if (Number.isFinite(cost) && cost >= 0) {
        acc.totalCost += cost;
      }
      if (row.needsReview) {
        acc.unverifiedRows += 1;
      }
      return acc;
    },
    { validRows: 0, totalKg: 0, totalCost: 0, totalCo2e: 0, unverifiedRows: 0 },
  );

  const hasUnverifiedOcrFields =
    supplierNeedsReview || (category === 'food' && foodTotals.unverifiedRows > 0);

  const handleCategorySwitch = (next: Scope3Category) => {
    setCategory(next);
    setError(null);
    setSavedBannerText(null);
  };

  const handlePhotoSelect = (file: File) => {
    setError(null);
    setOcrSuggestion(null);
    setShowRawOcrText(false);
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
    setOcrSuggestion(null);
    setShowRawOcrText(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleAddFoodRow = () => {
    setFoodRows((prev) => [...prev, createFoodRow(defaultFoodCategoryId)]);
  };

  const handleRemoveFoodRow = (rowId: string) => {
    setFoodRows((prev) => {
      if (prev.length <= 1) {
        return [createFoodRow(defaultFoodCategoryId)];
      }
      return prev.filter((r) => r.rowId !== rowId);
    });
  };

  const handleUpdateFoodRow = (
    rowId: string,
    patch: Partial<FoodLineItemRow>,
    markReviewed: boolean = true,
  ) => {
    setFoodRows((prev) =>
      prev.map((row) =>
        row.rowId === rowId
          ? {
              ...row,
              ...patch,
              needsReview: markReviewed ? false : row.needsReview,
            }
          : row,
      ),
    );
  };

  const handleScanReceiptOcr = async () => {
    if (!photoFile || ocrScanning) return;

    setOcrScanning(true);
    setError(null);
    setSavedBannerText(null);
    setShowRawOcrText(false);

    const suggestion = await scanScope3Receipt({
      file: photoFile,
      isOnline,
      foodCategories,
    });

    setOcrSuggestion(suggestion);
    setOcrScanning(false);

    if (suggestion.status !== 'ready') {
      return;
    }

    // Apply conservative editable pre-fills (NEVER auto-saves)
    if (suggestion.billing_month) {
      setPeriodMonth(suggestion.billing_month);
    }

    if (suggestion.supplier && !supplier.trim()) {
      setSupplier(suggestion.supplier);
      setSupplierNeedsReview(true);
    }

    if (category === 'food') {
      if (suggestion.food_items.length > 0) {
        const prefilledRows: FoodLineItemRow[] = suggestion.food_items.map((item) =>
          createFoodRow(item.food_category_id, {
            quantityKg: item.quantity_kg != null ? String(item.quantity_kg) : '',
            costLkr: item.cost_lkr != null ? String(item.cost_lkr) : '',
            fromOcr: true,
            ocrConfidence: item.confidence,
            needsReview: true,
            sourceLine: item.source_line,
          }),
        );

        setFoodRows((prev) => {
          const hasTypedData = prev.some(
            (r) => r.quantityKg.trim() !== '' || r.costLkr.trim() !== '',
          );
          return hasTypedData ? [...prev, ...prefilledRows] : prefilledRows;
        });
      } else if (suggestion.total_cost_lkr !== null) {
        // Pre-fill cost on the first empty row if only a receipt total was extracted
        setFoodRows((prev) => {
          if (prev.length === 0) {
            return [
              createFoodRow(defaultFoodCategoryId, {
                costLkr: String(suggestion.total_cost_lkr),
                fromOcr: true,
                ocrConfidence: suggestion.overall_confidence,
                needsReview: true,
              }),
            ];
          }
          const first = prev[0];
          if (first.costLkr.trim() !== '') return prev;
          return [
            {
              ...first,
              costLkr: String(suggestion.total_cost_lkr),
              fromOcr: true,
              ocrConfidence: suggestion.overall_confidence,
              needsReview: true,
            },
            ...prev.slice(1),
          ];
        });
      }
    } else if (category === 'laundry' && suggestion.supplier && !vendorName.trim()) {
      setVendorName(suggestion.supplier);
    } else if (category === 'waste' && suggestion.supplier && !contractorName.trim()) {
      setContractorName(suggestion.supplier);
    }
  };

  const buildEvidenceAttachment = async (): Promise<Scope3EvidenceAttachment | null> => {
    if (!photoFile) return null;
    const buffer = await photoFile.arrayBuffer();
    const fileHash = await computeSha256(buffer);
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(photoFile);
    });
    return {
      file_name: photoFile.name,
      file_hash: fileHash,
      file_url: dataUrl,
      mime_type: photoFile.type,
      file_size_bytes: photoFile.size,
      uploaded_by: recordedBy.trim(),
      uploaded_at: new Date().toISOString(),
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedBannerText(null);

    if (!recordedBy.trim()) {
      setError('Please enter your name or staff ID.');
      return;
    }

    const baseMetadata = {
      property_id: propertyId,
      period: `${periodMonth}-01`,
      notes: notes.trim() || null,
      recorded_by: recordedBy.trim(),
    };

    // Multi-item batch submission for Food Purchases
    if (category === 'food') {
      const itemsToSave: Scope3EntryCreateInput[] = [];

      for (let i = 0; i < foodRows.length; i += 1) {
        const row = foodRows[i];
        const qty = parseFloat(row.quantityKg);
        if (!Number.isFinite(qty) || qty <= 0) {
          setError(`Line item #${i + 1}: please enter a quantity (kg) greater than zero.`);
          return;
        }
        const parsedCost = row.costLkr.trim() === '' ? null : parseFloat(row.costLkr);
        if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
          setError(`Line item #${i + 1}: cost (LKR) cannot be negative.`);
          return;
        }
        itemsToSave.push({
          ...baseMetadata,
          category: 'food',
          food_category_id: row.foodCategoryId,
          quantity_kg: qty,
          supplier: supplier.trim() || null,
          cost_lkr: parsedCost,
        });
      }

      setSubmitting(true);
      try {
        const evidence = await buildEvidenceAttachment();
        const batchWithEvidence = itemsToSave.map((item) => ({
          ...item,
          evidence,
        }));

        if (onSaveBatch) {
          const result = await onSaveBatch(batchWithEvidence);
          if (result.failedItems.length > 0 && result.savedEntries.length === 0) {
            setError(result.failedItems[0].error);
            return;
          }
          if (result.failedItems.length > 0) {
            setError(
              `${result.failedItems.length} item(s) failed to save: ${result.failedItems
                .map((f) => `#${f.index + 1} (${f.error})`)
                .join(', ')}`,
            );
          }
          setSavedBannerText(
            `${result.summaryMessage} and added to Confirmed Ledger History.`,
          );
        } else {
          let totalKg = 0;
          for (const item of batchWithEvidence) {
            const saved = await onSaveEntry(item);
            totalKg += saved.quantity;
          }
          const count = batchWithEvidence.length;
          setSavedBannerText(
            `Saved ${count} food ${count === 1 ? 'entry' : 'entries'} (${(
              Math.round(totalKg * 1000) / 1000
            ).toLocaleString()} kg total) for ${periodMonth} and added to Confirmed Ledger History.`,
          );
        }

        // Reset line items and receipt metadata cleanly for next receipt
        setFoodRows([createFoodRow(defaultFoodCategoryId)]);
        setSupplier('');
        setSupplierNeedsReview(false);
        setNotes('');
        clearPhoto();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to save Scope 3 food batch.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Single-entry flows for Waste, Laundry, and Guest Transport
    const singlePayload: Scope3EntryCreateInput = {
      ...baseMetadata,
      category,
    };

    if (category === 'waste') {
      const wt = parseFloat(wasteWeightKg);
      if (!Number.isFinite(wt) || wt <= 0) {
        setError('Please enter a waste weight greater than zero.');
        return;
      }
      singlePayload.waste_stream = wasteStream;
      singlePayload.disposal_route = disposalRoute;
      singlePayload.weight_kg = wt;
      singlePayload.contractor_name = contractorName.trim() || null;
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
      singlePayload.linen_weight_kg = wt;
      singlePayload.vendor_name = vendorName.trim();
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
      singlePayload.transport_type = transportType;
      singlePayload.vehicle_fuel = vehicleFuel;
      singlePayload.distance_km = dist;
      singlePayload.passenger_count = pax;
    }

    setSubmitting(true);
    try {
      const evidence = await buildEvidenceAttachment();
      const saved = await onSaveEntry({ ...singlePayload, evidence });
      setSavedBannerText(
        `Saved ${saved.display_label} (${saved.quantity.toLocaleString()} ${saved.unit}) for ${saved.period.slice(
          0,
          7,
        )} and added to Confirmed Ledger History.`,
      );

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
            Log multi-item food receipts, waste haulage, outsourced laundry, and guest transport with optional receipt OCR pre-fill.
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
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Section 1: Shared Invoice / Receipt Details (entered once per receipt) */}
        <div className="p-4 rounded-xl bg-brand-forest-shadow/50 border border-brand-teal-mountain/40 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-brand-emerald-mint">
              Receipt &amp; Invoice Details (Shared)
            </h3>
            <span className="text-[11px] text-brand-seaglass/60">
              Entered once per invoice or slip
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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

            {category === 'food' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-brand-seaglass">
                    Supplier Name (Optional)
                  </label>
                  {supplierNeedsReview && (
                    <span className="px-1.5 py-0.5 rounded bg-brand-gold-sunset/20 border border-brand-gold-sunset/50 text-[10px] font-semibold text-brand-gold-sunset">
                      Review OCR
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={supplier}
                  onChange={(e) => {
                    setSupplier(e.target.value);
                    setSupplierNeedsReview(false);
                  }}
                  placeholder="e.g. Local Farm Co-op / Cargills Wholesale"
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric ${
                    supplierNeedsReview
                      ? 'bg-brand-gold-sunset/10 border border-brand-gold-sunset/70'
                      : 'bg-brand-midnight border border-brand-teal-mountain/60'
                  }`}
                />
              </div>
            )}
          </div>

          {/* Shared Receipt Photo + Optional OCR Pre-fill + Notes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-brand-midnight/60 border border-brand-teal-mountain/50 space-y-3">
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
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={photoPreviewUrl}
                      alt="Supporting evidence preview"
                      className="w-16 h-16 object-cover rounded-lg border border-brand-teal-mountain/60 flex-shrink-0"
                    />
                    <div className="text-xs min-w-0 flex-1">
                      <div className="text-brand-white font-medium truncate">{photoFile.name}</div>
                      <div className="text-[11px] text-brand-seaglass/60">
                        {(photoFile.size / 1024).toFixed(0)} KB • Shared across all items on this receipt
                      </div>
                    </div>
                  </div>

                  {/* Optional Receipt OCR Pre-fill Button (Human-in-the-Loop) */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-brand-teal-mountain/30">
                    <button
                      type="button"
                      onClick={handleScanReceiptOcr}
                      disabled={ocrScanning || submitting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-teal-atmospheric/90 hover:bg-brand-teal-atmospheric border border-brand-emerald-electric/60 text-xs font-semibold text-brand-emerald-mint transition-colors disabled:opacity-50"
                    >
                      {ocrScanning ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-emerald-electric" />
                          <span>Scanning Receipt...</span>
                        </>
                      ) : (
                        <>
                          <ScanText className="w-3.5 h-3.5 text-brand-emerald-electric" />
                          <span>Scan Receipt with OCR</span>
                        </>
                      )}
                    </button>
                    <span className="text-[10px] text-brand-seaglass/60">
                      Optional pre-fill · Always reviewed before saving
                    </span>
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

          {/* OCR Human-in-the-Loop Banner */}
          {ocrSuggestion && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                ocrSuggestion.status === 'ready'
                  ? 'bg-brand-gold-sunset/10 border-brand-gold-sunset/50 text-brand-gold-sunset'
                  : 'bg-brand-copper-warm/15 border-brand-copper-warm/40 text-brand-gold-sunset'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  {ocrSuggestion.status === 'ready' ? (
                    <Sparkles className="w-4 h-4 text-brand-gold-sunset flex-shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-brand-gold-sunset flex-shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <div className="font-semibold">
                      {ocrSuggestion.status === 'ready'
                        ? 'Review Required — OCR Suggestions Pre-filled'
                        : 'Continue Manually — Receipt Photo Preserved'}
                    </div>
                    <p className="text-[11px] text-brand-gold-sunset/90 leading-relaxed">
                      {ocrSuggestion.message}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOcrSuggestion(null)}
                  className="text-brand-gold-sunset/70 hover:text-brand-gold-sunset p-0.5"
                  aria-label="Dismiss OCR notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {ocrSuggestion.raw_text_preview && (
                <div className="pt-1 border-t border-brand-gold-sunset/20">
                  <button
                    type="button"
                    onClick={() => setShowRawOcrText((prev) => !prev)}
                    className="text-[11px] underline underline-offset-2 text-brand-gold-sunset/90 hover:text-brand-white"
                  >
                    {showRawOcrText ? 'Hide raw OCR text' : 'Inspect raw OCR text'}
                  </button>
                  {showRawOcrText && (
                    <pre className="mt-2 p-2.5 rounded-lg bg-brand-midnight/80 border border-brand-teal-mountain/40 text-[11px] font-mono text-brand-seaglass whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {ocrSuggestion.raw_text_preview}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section 2: Category-specific Line Items / Fields */}
        {category === 'food' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-brand-emerald-mint">
                  Food Purchase Line Items
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-brand-teal-atmospheric text-brand-emerald-mint text-[11px] font-mono font-bold">
                  {foodRows.length} {foodRows.length === 1 ? 'item' : 'items'}
                </span>
                {hasUnverifiedOcrFields && (
                  <span className="px-2 py-0.5 rounded-full bg-brand-gold-sunset/15 border border-brand-gold-sunset/40 text-brand-gold-sunset text-[10px] font-semibold">
                    Highlighted rows need review
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleAddFoodRow}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-brand-teal-atmospheric/80 hover:bg-brand-teal-atmospheric border border-brand-emerald-electric/50 text-xs font-semibold text-brand-emerald-mint transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-brand-emerald-electric" />
                <span>Add Item</span>
              </button>
            </div>

            <div className="space-y-3">
              {foodRows.map((row, idx) => {
                const selectedCat =
                  foodCategories.find((c) => c.id === row.foodCategoryId) ||
                  foodCategories[0] ||
                  null;
                const parsedQty =
                  row.quantityKg.trim() === '' ? NaN : parseFloat(row.quantityKg);
                const rowCo2e =
                  selectedCat && Number.isFinite(parsedQty) && parsedQty > 0
                    ? Math.round(parsedQty * selectedCat.default_factor_kg_co2e * 100) / 100
                    : null;

                return (
                  <div
                    key={row.rowId}
                    className={`p-4 rounded-xl border space-y-3 transition-colors ${
                      row.needsReview
                        ? 'bg-brand-gold-sunset/5 border-brand-gold-sunset/60'
                        : 'bg-brand-midnight/60 border-brand-teal-mountain/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono font-bold text-brand-seaglass/70">
                          Item #{idx + 1}
                        </span>
                        {row.fromOcr && row.needsReview && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-brand-gold-sunset/15 border border-brand-gold-sunset/50 text-[10px] font-semibold text-brand-gold-sunset">
                            <AlertTriangle className="w-3 h-3" />
                            OCR Suggestion (
                            {Math.round((row.ocrConfidence ?? 0.7) * 100)}%) — Please Verify
                          </span>
                        )}
                        {row.sourceLine && (
                          <span className="text-[10px] font-mono text-brand-seaglass/60 truncate max-w-xs">
                            “{row.sourceLine}”
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {row.needsReview && (
                          <button
                            type="button"
                            onClick={() => handleUpdateFoodRow(row.rowId, {}, true)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-brand-emerald-fresh/15 border border-brand-emerald-fresh/40 text-[10px] font-semibold text-brand-emerald-mint hover:bg-brand-emerald-fresh/25 transition-colors"
                          >
                            <Check className="w-3 h-3" />
                            <span>Mark Reviewed</span>
                          </button>
                        )}
                        {rowCo2e !== null && (
                          <span className="text-[11px] font-mono text-brand-emerald-mint">
                            ~{rowCo2e.toLocaleString()} kg CO₂e
                          </span>
                        )}
                        {foodRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveFoodRow(row.rowId)}
                            className="p-1.5 rounded-lg text-brand-seaglass/60 hover:text-brand-gold-sunset hover:bg-brand-forest-shadow transition-colors"
                            aria-label={`Remove line item ${idx + 1}`}
                            title="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                      <div className="md:col-span-6">
                        <label className="block text-xs font-medium text-brand-seaglass mb-1">
                          Food Category *
                        </label>
                        <select
                          value={row.foodCategoryId}
                          onChange={(e) =>
                            handleUpdateFoodRow(row.rowId, {
                              foodCategoryId: Number(e.target.value),
                            })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
                        >
                          {foodCategories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name} ({cat.default_factor_kg_co2e} kg CO₂e/kg)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-xs font-medium text-brand-seaglass mb-1">
                          Quantity (kg) *
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={row.quantityKg}
                          onChange={(e) =>
                            handleUpdateFoodRow(row.rowId, { quantityKg: e.target.value })
                          }
                          placeholder="e.g. 12.5"
                          required
                          className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                        />
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-xs font-medium text-brand-seaglass mb-1">
                          Total Cost (LKR, Optional)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={row.costLkr}
                          onChange={(e) =>
                            handleUpdateFoodRow(row.rowId, { costLkr: e.target.value })
                          }
                          placeholder="e.g. 8500"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Live Batch Footprint & Totals Summary */}
            {foodTotals.validRows > 0 && (
              <div className="p-4 rounded-xl border bg-brand-teal-atmospheric/50 border-brand-emerald-electric/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 text-xs text-brand-seaglass">
                  <Calculator className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
                  <div>
                    <div className="font-semibold text-brand-white">
                      Batch Summary ({foodTotals.validRows}{' '}
                      {foodTotals.validRows === 1 ? 'item' : 'items'})
                    </div>
                    <div className="text-[11px] text-brand-seaglass/80 mt-0.5 font-mono">
                      Total Weight: {(Math.round(foodTotals.totalKg * 1000) / 1000).toLocaleString()} kg
                      {foodTotals.totalCost > 0 &&
                        ` · Total Cost: LKR ${(
                          Math.round(foodTotals.totalCost * 100) / 100
                        ).toLocaleString()}`}
                    </div>
                  </div>
                </div>
                <div className="text-lg font-bold font-mono text-brand-emerald-electric">
                  {(Math.round(foodTotals.totalCo2e * 100) / 100).toLocaleString()} kg CO₂e
                </div>
              </div>
            )}
          </div>
        )}

        {category === 'waste' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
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

            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Haulage Contractor / Facility (Optional)
              </label>
              <input
                type="text"
                value={contractorName}
                onChange={(e) => setContractorName(e.target.value)}
                placeholder="e.g. Pradeshiya Sabha / EcoCycle Lanka"
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>
          </div>
        )}

        {category === 'laundry' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
          </div>
        )}

        {category === 'transport' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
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
          </div>
        )}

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

        {savedBannerText && (
          <div className="p-3.5 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 text-brand-emerald-mint text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
            <span>{savedBannerText}</span>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting || ocrScanning}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{category === 'food' ? 'Saving Batch...' : 'Saving Activity...'}</span>
              </>
            ) : category === 'food' ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Save All Items ({foodRows.length}{' '}
                  {foodRows.length === 1 ? 'entry' : 'entries'})
                </span>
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
