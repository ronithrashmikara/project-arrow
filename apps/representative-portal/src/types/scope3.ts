/**
 * TypeScript contracts and reference catalogs for the Scope 3 Capture Module.
 *
 * Aligned with:
 * - db/migrations/002_monthly_data_evidence.sql (`food_categories`, `food_purchases`, `waste_entries`, `evidence`)
 * - db/migrations/003_ocr_and_activity_capture.sql (`manual_activity_entries`)
 * - db/migrations/007_seed_lookups.sql (30 Sri Lankan hospitality food categories)
 * - services/ocr-service/app/schemas/scope3.py
 */

export type Scope3Category = 'food' | 'waste' | 'laundry' | 'transport';

export type WasteStream =
  | 'organic'
  | 'food'
  | 'plastic'
  | 'glass'
  | 'paper_cardboard'
  | 'metal'
  | 'e_waste'
  | 'hazardous'
  | 'general_mixed'
  | 'garden'
  | 'other';

export type WasteDisposalRoute =
  | 'composting'
  | 'biogas'
  | 'recycling'
  | 'reuse_donation'
  | 'municipal_landfill'
  | 'incineration'
  | 'licensed_contractor'
  | 'other';

export type TransportType =
  | 'airport_transfer'
  | 'safari_jeep'
  | 'tour_van'
  | 'boat'
  | 'tuk_tuk'
  | 'shuttle_bus'
  | 'other';

export type VehicleFuel = 'petrol' | 'diesel' | 'hybrid' | 'ev';

export interface FoodCategoryItem {
  id: number;
  name: string;
  default_factor_kg_co2e: number;
}

export interface Scope3EvidenceAttachment {
  file_name: string;
  file_hash: string;
  file_url?: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  uploaded_by?: string | null;
  uploaded_at: string;
}

export interface Scope3EntryCreateInput {
  property_id: string;
  /** Stable client-generated idempotency key sent on initial POST and every retry. */
  operation_id?: string | null;
  submission_id?: string | null;
  category: Scope3Category;
  period: string; // YYYY-MM-01

  // Food Purchases
  food_category_id?: number | null;
  quantity_kg?: number | null;
  supplier?: string | null;
  cost_lkr?: number | null;

  // Waste Haulage
  waste_stream?: WasteStream | null;
  disposal_route?: WasteDisposalRoute | null;
  weight_kg?: number | null;
  contractor_name?: string | null;

  // Outsourced Laundry
  linen_weight_kg?: number | null;
  vendor_name?: string | null;

  // Guest Transport
  transport_type?: TransportType | null;
  vehicle_fuel?: VehicleFuel | null;
  distance_km?: number | null;
  passenger_count?: number | null;

  // Shared metadata
  notes?: string | null;
  recorded_by?: string | null;
  evidence?: Scope3EvidenceAttachment | null;
}

export interface Scope3Entry {
  id: string;
  /** Stable client-side correlation ID retained across offline replay and ledger sync. */
  client_id?: string | null;
  /** Stable idempotency key unique per (property_id, operation_id). */
  operation_id?: string | null;
  property_id: string;
  submission_id?: string | null;
  category: Scope3Category;
  period: string;
  quantity: number;
  unit: string;
  display_label: string;
  sub_label?: string | null;
  estimated_co2e_kg?: number | null;

  food_category_id?: number | null;
  food_category_name?: string | null;
  supplier?: string | null;
  cost_lkr?: number | null;
  waste_stream?: WasteStream | null;
  disposal_route?: WasteDisposalRoute | null;
  contractor_name?: string | null;
  vendor_name?: string | null;
  transport_type?: TransportType | null;
  vehicle_fuel?: VehicleFuel | null;
  passenger_count?: number | null;

  notes?: string | null;
  recorded_by?: string | null;
  evidence?: Scope3EvidenceAttachment | null;
  created_at: string;
  sync_status?: 'synced' | 'pending' | 'queued_offline';
}

export const STARTER_FOOD_CATEGORIES: FoodCategoryItem[] = [
  { id: 1, name: 'White & Red Rice', default_factor_kg_co2e: 2.7 },
  { id: 2, name: 'Wheat Flour & Noodles', default_factor_kg_co2e: 1.4 },
  { id: 3, name: 'Bread & Bakery Products', default_factor_kg_co2e: 1.6 },
  { id: 4, name: 'Fresh Vegetables (Local)', default_factor_kg_co2e: 0.5 },
  { id: 5, name: 'Root Vegetables & Potatoes', default_factor_kg_co2e: 0.45 },
  { id: 6, name: 'Fresh Tropical Fruits', default_factor_kg_co2e: 0.6 },
  { id: 7, name: 'Leafy Greens & Herbs', default_factor_kg_co2e: 0.4 },
  { id: 8, name: 'Coconuts & Coconut Milk', default_factor_kg_co2e: 0.85 },
  { id: 9, name: 'Lentils & Pulses (Dhal / Chickpeas)', default_factor_kg_co2e: 1.2 },
  { id: 10, name: 'Tofu, Soya & Plant Proteins', default_factor_kg_co2e: 2.0 },
  { id: 11, name: 'Beef & Veal', default_factor_kg_co2e: 27.0 },
  { id: 12, name: 'Mutton & Lamb', default_factor_kg_co2e: 24.0 },
  { id: 13, name: 'Pork & Processed Pork', default_factor_kg_co2e: 7.6 },
  { id: 14, name: 'Chicken & Poultry', default_factor_kg_co2e: 6.1 },
  { id: 15, name: 'Fresh Marine Fish & Tuna', default_factor_kg_co2e: 5.4 },
  { id: 16, name: 'Prawns, Crab & Shellfish', default_factor_kg_co2e: 11.8 },
  { id: 17, name: 'Dried Fish & Maldive Fish', default_factor_kg_co2e: 8.5 },
  { id: 18, name: 'Chicken Eggs', default_factor_kg_co2e: 4.5 },
  { id: 19, name: 'Fresh Milk & Buffalo Curd', default_factor_kg_co2e: 3.1 },
  { id: 20, name: 'Cheese & Butter', default_factor_kg_co2e: 13.5 },
  { id: 21, name: 'Yogurt & Ice Cream', default_factor_kg_co2e: 3.6 },
  { id: 22, name: 'Cooking Oils (Coconut / Vegetable)', default_factor_kg_co2e: 3.8 },
  { id: 23, name: 'Sugar & Jaggery (Kithul / Palm)', default_factor_kg_co2e: 1.8 },
  { id: 24, name: 'Ceylon Tea (Black / Green)', default_factor_kg_co2e: 4.2 },
  { id: 25, name: 'Coffee & Cocoa', default_factor_kg_co2e: 16.5 },
  { id: 26, name: 'Spices & Curry Powders', default_factor_kg_co2e: 2.1 },
  { id: 27, name: 'Condiments, Sauces & Pickles', default_factor_kg_co2e: 1.9 },
  { id: 28, name: 'Nuts & Seeds (Cashew / Peanuts)', default_factor_kg_co2e: 2.8 },
  { id: 29, name: 'Bottled Water & Soft Drinks', default_factor_kg_co2e: 0.45 },
  { id: 30, name: 'Alcoholic Beverages (Beer / Wine / Spirits)', default_factor_kg_co2e: 1.5 },
];

export const WASTE_STREAM_OPTIONS: { value: WasteStream; label: string }[] = [
  { value: 'organic', label: 'Organic / Kitchen Waste' },
  { value: 'food', label: 'Food Waste' },
  { value: 'general_mixed', label: 'General / Mixed Waste' },
  { value: 'plastic', label: 'Recyclable Plastics' },
  { value: 'glass', label: 'Glass Bottles & Jars' },
  { value: 'paper_cardboard', label: 'Cardboard & Paper' },
  { value: 'metal', label: 'Metal & Cans' },
  { value: 'e_waste', label: 'E-Waste' },
  { value: 'hazardous', label: 'Cooking Oil / Hazardous' },
  { value: 'garden', label: 'Garden & Green Waste' },
  { value: 'other', label: 'Other Waste' },
];

export const WASTE_DISPOSAL_OPTIONS: { value: WasteDisposalRoute; label: string }[] = [
  { value: 'municipal_landfill', label: 'Municipal Landfill' },
  { value: 'composting', label: 'Composting' },
  { value: 'recycling', label: 'Recycling' },
  { value: 'biogas', label: 'Biogas Digester' },
  { value: 'reuse_donation', label: 'Reuse / Donation' },
  { value: 'incineration', label: 'Incineration' },
  { value: 'licensed_contractor', label: 'Licensed Contractor' },
  { value: 'other', label: 'Other' },
];

export const TRANSPORT_TYPE_OPTIONS: { value: TransportType; label: string }[] = [
  { value: 'airport_transfer', label: 'Airport Transfer' },
  { value: 'safari_jeep', label: 'Safari Jeep' },
  { value: 'tour_van', label: 'Tour Van' },
  { value: 'boat', label: 'Boat / Lagoon Transfer' },
  { value: 'tuk_tuk', label: 'Tuk-Tuk' },
  { value: 'shuttle_bus', label: 'Shuttle Bus' },
  { value: 'other', label: 'Other Guest Transport' },
];

export const VEHICLE_FUEL_OPTIONS: { value: VehicleFuel; label: string }[] = [
  { value: 'diesel', label: 'Diesel' },
  { value: 'petrol', label: 'Petrol' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'ev', label: 'Electric (EV)' },
];

export const SCOPE3_CATEGORY_LABELS: Record<Scope3Category, string> = {
  food: 'Food Purchases',
  waste: 'Waste Haulage',
  laundry: 'Outsourced Laundry',
  transport: 'Guest Transport',
};

export function getWasteStreamLabel(stream?: WasteStream | null): string {
  if (!stream) return 'Waste';
  return WASTE_STREAM_OPTIONS.find((opt) => opt.value === stream)?.label || stream;
}

export function getDisposalRouteLabel(route?: WasteDisposalRoute | null): string {
  if (!route) return '';
  return WASTE_DISPOSAL_OPTIONS.find((opt) => opt.value === route)?.label || route;
}

export function getTransportTypeLabel(type?: TransportType | null): string {
  if (!type) return 'Guest Transport';
  return TRANSPORT_TYPE_OPTIONS.find((opt) => opt.value === type)?.label || type;
}

export interface Scope3FoodLineSuggestion {
  food_category_id: number;
  matched_label: string;
  quantity_kg: number | null;
  cost_lkr: number | null;
  confidence: number;
  needs_review: boolean;
  source_line: string;
}

export interface Scope3ReceiptOcrSuggestion {
  status: 'ready' | 'empty' | 'offline' | 'failed';
  message: string;
  supplier: string | null;
  supplier_needs_review: boolean;
  total_cost_lkr: number | null;
  total_cost_needs_review: boolean;
  billing_month: string | null;
  food_items: Scope3FoodLineSuggestion[];
  skipped_non_food_items?: string[];
  overall_confidence: number;
  low_confidence_fields: string[];
  raw_text_preview: string | null;
}

export interface Scope3BatchSaveResult {
  savedEntries: Scope3Entry[];
  failedItems: { index: number; error: string }[];
  totalQuantity: number;
  totalCostLkr: number;
  unit: string;
  periodMonth: string;
  summaryMessage: string;
}

export function getVehicleFuelLabel(fuel?: VehicleFuel | null): string {
  if (!fuel) return '';
  return VEHICLE_FUEL_OPTIONS.find((opt) => opt.value === fuel)?.label || fuel;
}
