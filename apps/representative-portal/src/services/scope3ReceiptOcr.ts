/**
 * Scope 3 Receipt OCR Pre-fill & Multi-Item Batch Helper (Human-in-the-Loop).
 *
 * - Reuses the existing `/api/v1/ocr/extract` endpoint (`extractBill`) with
 *   `document_type = 'general_expense'` to extract conservative suggestions from
 *   an attached receipt or invoice photo.
 * - Supports both single-line receipts and two-line Sri Lankan supermarket POS
 *   layouts (item + pack weight on line 1, `QTY PRICE AMOUNT` on line 2).
 * - Filters out obvious non-food household/personal-care items and reports them.
 * - Prioritizes `NET TOTAL` / `GRAND TOTAL` / `TOTAL PAYABLE` over `SUBTOTAL`.
 * - NEVER auto-saves OCR results into Scope 3 storage or Confirmed Ledger.
 * - Provides `saveScope3Batch` so every line item in a multi-item receipt gets
 *   its own distinct, stable `operation_id` while sharing the receipt evidence.
 */

import { DraftExtractionResult } from '../types/ocr';
import {
  FoodCategoryItem,
  Scope3BatchSaveResult,
  Scope3Entry,
  Scope3EntryCreateInput,
  Scope3FoodLineSuggestion,
  Scope3ReceiptOcrSuggestion,
  STARTER_FOOD_CATEGORIES,
} from '../types/scope3';
import { extractBill } from './api';
import { createScope3Entry, generateScope3OperationId } from './scope3Service';

const HIGH_CONFIDENCE_THRESHOLD = 0.85;

/**
 * Conservative keyword rules mapping Sri Lankan supermarket / wholesale receipt
 * item text to starter food category IDs (`STARTER_FOOD_CATEGORIES`).
 *
 * Ordered so specific phrases (e.g., `coconut milk`, `milk powder`, `dried fish`,
 * `cooking oil`) match before broader single-word terms.
 */
const FOOD_KEYWORD_RULES: { categoryId: number; keywords: string[] }[] = [
  // Specific multi-word phrases first
  { categoryId: 8, keywords: ['coconut milk', 'king coconut', 'coconut cream', 'pol kiri', 'coconut'] },
  { categoryId: 19, keywords: ['milk powder', 'fresh milk', 'full cream milk', 'anchor', 'ratthi', 'nespray', 'highland', 'maliban milk', 'curd', 'milk'] },
  { categoryId: 20, keywords: ['cheese', 'butter', 'ghee', 'margarine', 'paneer', 'happy cow', 'astra'] },
  { categoryId: 21, keywords: ['yogurt', 'yoghurt', 'ice cream'] },
  { categoryId: 17, keywords: ['dried fish', 'dry fish', 'karawala', 'maldive', 'sprats', 'halmasso'] },
  { categoryId: 22, keywords: ['cooking oil', 'coconut oil', 'vegetable oil', 'sunflower oil', 'olive oil', 'palm oil', 'oil'] },

  // Pulses / Legumes (checked before rice so "Red Dhal" never hits "Red Rice")
  { categoryId: 9, keywords: ['red dhal', 'dhal', 'lentil', 'lentils', 'chickpea', 'chickpeas', 'kadala', 'green gram', 'gram', 'mung', 'cowpea', 'pulses', 'legume', 'kidney bean', 'black bean', 'soya bean'] },

  // Sugar & Sweeteners (checked before rice so "White Sugar" never hits "White Rice")
  { categoryId: 23, keywords: ['white sugar', 'brown sugar', 'sugar', 'jaggery', 'kithul', 'treacle', 'honey'] },

  // Bakery, Biscuits, Bread & Wheat/Flour
  { categoryId: 3, keywords: ['biscuit', 'biscuits', 'marie', 'cracker', 'crackers', 'cookie', 'cookies', 'wafer', 'bread', 'bun', 'bakery', 'pastry', 'cake', 'rusk'] },
  { categoryId: 2, keywords: ['wheat flour', 'flour', 'noodle', 'noodles', 'pasta', 'spaghetti', 'macaroni', 'atta', 'semolina', 'kottu mee', 'maggi'] },

  // Rice & Grains
  { categoryId: 1, keywords: ['keeri samba', 'samba', 'nadu', 'basmati', 'kekulu', 'red rice', 'white rice', 'rice'] },

  // Meat, Poultry, Fish & Eggs
  { categoryId: 14, keywords: ['chicken', 'poultry', 'broiler', 'drumstick', 'breast'] },
  { categoryId: 11, keywords: ['beef', 'veal', 'steak'] },
  { categoryId: 12, keywords: ['mutton', 'lamb', 'goat'] },
  { categoryId: 13, keywords: ['pork', 'bacon', 'ham', 'sausage', 'sausages'] },
  { categoryId: 16, keywords: ['prawn', 'prawns', 'shrimp', 'crab', 'lobster', 'squid', 'cuttlefish', 'shellfish'] },
  { categoryId: 15, keywords: ['fish', 'tuna', 'kelawalla', 'seer', 'thalapath', 'mackerel', 'salaya', 'mullet', 'seafood', 'sardine'] },
  { categoryId: 18, keywords: ['egg', 'eggs'] },

  // Produce (Vegetables, Roots, Fruits, Greens)
  { categoryId: 4, keywords: ['vegetable', 'vegetables', 'veg', 'carrot', 'carrots', 'beans', 'cabbage', 'tomato', 'tomatoes', 'onion', 'onions', 'brinjal', 'leeks', 'pumpkin', 'cucumber', 'capsicum', 'chili', 'chilli', 'garlic', 'ginger'] },
  { categoryId: 5, keywords: ['potato', 'potatoes', 'manioc', 'yam', 'sweet potato', 'beetroot', 'radish'] },
  { categoryId: 6, keywords: ['fruit', 'fruits', 'banana', 'mango', 'papaya', 'pineapple', 'watermelon', 'lime', 'lemon', 'orange', 'apple', 'avocado', 'grapes'] },
  { categoryId: 7, keywords: ['greens', 'spinach', 'gotukola', 'mukunuwenna', 'kankun', 'lettuce', 'herb', 'herbs', 'coriander', 'mint', 'curry leaves'] },
  { categoryId: 10, keywords: ['tofu', 'soya', 'soy'] },

  // Beverages, Spices, Condiments & Nuts
  { categoryId: 24, keywords: ['ceylon tea', 'tea'] },
  { categoryId: 25, keywords: ['coffee', 'cocoa', 'milo', 'nescafe'] },
  { categoryId: 26, keywords: ['spice', 'spices', 'curry powder', 'pepper', 'turmeric', 'cinnamon', 'cardamom', 'clove', 'masala', 'salt', 'chilli powder'] },
  { categoryId: 27, keywords: ['sauce', 'ketchup', 'pickle', 'chutney', 'jam', 'mayo', 'mayonnaise', 'vinegar', 'condiment', 'marmite'] },
  { categoryId: 28, keywords: ['cashew', 'peanut', 'peanuts', 'nut', 'nuts', 'almond', 'sesame', 'seed', 'seeds'] },
  { categoryId: 29, keywords: ['water', 'soda', 'cola', 'soft drink', 'juice', 'beverage', 'cordial', 'sprite', 'pepsi'] },
  { categoryId: 30, keywords: ['beer', 'wine', 'arrack', 'whisky', 'whiskey', 'gin', 'vodka', 'liquor', 'spirits'] },
];

/** Obvious non-food household / personal-care items that should not be logged as Food Purchases. */
const NON_FOOD_PATTERNS: RegExp[] = [
  /\bsoap\b/i,
  /\bdetergent\b/i,
  /\bwashing\s+powder\b/i,
  /\bshampoo\b/i,
  /\bconditioner\b/i,
  /\btoothpaste\b/i,
  /\btoothbrush\b/i,
  /\btoilet\s+paper\b/i,
  /\btissue(?:s)?\b/i,
  /\bwipes\b/i,
  /\bbleach\b/i,
  /\bdish\s*wash(?:ing)?\b/i,
  /\bfabric\s+softener\b/i,
  /\b(?:floor|glass|toilet|surface)\s+cleaner\b/i,
  /\bsaniti[sz]er\b/i,
  /\bhand\s*wash\b/i,
  /\bmosquito\s+coil\b/i,
  /\binsecticide\b/i,
  /\bdeodorant\b/i,
  /\bbody\s+lotion\b/i,
  /\bgarbage\s+bag\b/i,
  /\bbin\s+liner\b/i,
  /\b(?:sunlight|lifebuoy|dettol|harpic|vim|surf\s+excel|colgate|signal)\b/i,
];

const GENERIC_HEADER_PATTERN =
  /^(cash\s+receipt|tax\s+invoice|invoice|receipt|bill|date|time|tel|phone|vat|tin|no\.?|item\b|description\b|qty\b|price\b|amount\b|total\b|sub\s*-?\s*total|net\s+total|grand\s+total|discount|thank\s+you|welcome|\d+\.)/i;

const GENERIC_CATEGORY_STOPWORDS = new Set([
  'white',
  'red',
  'black',
  'green',
  'fresh',
  'local',
  'dried',
  'products',
  'processed',
  'tropical',
  'marine',
  'buffalo',
  'ceylon',
  'soft',
  'bottled',
  'cooking',
  'powder',
  'powders',
  'bulk',
  'milk',
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(lowerLine: string, keyword: string): boolean {
  const escaped = escapeRegExp(keyword.toLowerCase());
  const pattern = new RegExp(`(?:^|[^a-z])${escaped}(?:$|[^a-z])`, 'i');
  return pattern.test(lowerLine);
}

const QUANTITY_UNIT_TOKEN_PATTERN =
  /^\d+(?:[.,]\d+)?(?:kg|kgs|kilo|kilos|g|gm|gms|grams|ml|l|ltr|pcs|pkt|pkts|x)$/i;

/**
 * Lightweight OCR word normalizer used ONLY for category & non-food keyword matching.
 * Never mutates the raw OCR line shown to the user.
 *
 * Repairs common thermal-receipt character confusions inside alphabetic words
 * (e.g., `Dha1` -> `dhal`, `Mi1k` -> `milk`, `Ch1cken` -> `chicken`, `S0ap` -> `soap`)
 * while leaving numeric quantities and unit tokens (`1kg`, `400g`) untouched.
 */
export function normalizeOcrTextForKeywordMatching(lineText: string): string {
  return lineText
    .replace(/[a-zA-Z0-9|]+/g, (token) => {
      if (!/[a-zA-Z]/.test(token) || QUANTITY_UNIT_TOKEN_PATTERN.test(token)) {
        return token;
      }
      return token
        .replace(/[1|]/g, 'l')
        .replace(/0/g, 'o')
        .replace(/5/g, 's');
    })
    .toLowerCase();
}

export function isNonFoodReceiptLine(lineText: string): boolean {
  const normalized = normalizeOcrTextForKeywordMatching(lineText);
  return NON_FOOD_PATTERNS.some((pattern) => pattern.test(normalized));
}

function matchFoodCategory(
  lineText: string,
  foodCategories: FoodCategoryItem[],
): { category: FoodCategoryItem; matchedByKeyword: boolean } {
  const lower = normalizeOcrTextForKeywordMatching(lineText);
  const catalog = foodCategories.length > 0 ? foodCategories : STARTER_FOOD_CATEGORIES;

  // 1. Specific Sri Lankan hospitality / supermarket keyword rules first
  for (const rule of FOOD_KEYWORD_RULES) {
    if (rule.keywords.some((kw) => matchesKeyword(lower, kw))) {
      const found = catalog.find((c) => c.id === rule.categoryId);
      if (found) {
        return { category: found, matchedByKeyword: true };
      }
    }
  }

  // 2. Fallback: direct substantive noun match against catalog category names
  for (const cat of catalog) {
    const words = cat.name
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 4 && !GENERIC_CATEGORY_STOPWORDS.has(w));
    if (words.some((w) => matchesKeyword(lower, w))) {
      return { category: cat, matchedByKeyword: true };
    }
  }

  return { category: catalog[0], matchedByKeyword: false };
}

function parsePositiveNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/,/g, '').trim();
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0) {
      return num;
    }
  }
  return null;
}

function extractTrailingCurrencyAmount(line: string): number | null {
  // Match positive amount at the end of a total line (ignore negative discounts like Rs. -100.00)
  const match = line.match(
    /(?:rs\.?|lkr|:)?\s*(-?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|-?\d+(?:\.\d{1,2})?)\s*$/i,
  );
  if (!match) return null;
  if (match[1].startsWith('-')) return null;
  const parsed = parsePositiveNumber(match[1]);
  return parsed !== null ? Math.round(parsed * 100) / 100 : null;
}

/**
 * Parse a supermarket POS detail line in the format `QTY PRICE AMOUNT`
 * (e.g., `2.00 1080.00 2160.00`, `1.50 x 340.00 510.00`, `3.00 110.00 330.00`).
 */
function parsePosQtyPriceAmountLine(
  line: string,
): { qty: number; unitPrice: number; amount: number } | null {
  const trimmed = line.trim();
  const match = trimmed.match(
    /^(\d+(?:\.\d+)?)\s*(?:[x×@]\s*)?(?:rs\.?|lkr)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s+(?:rs\.?|lkr)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*[a-zA-Z*]?\s*$/i,
  );
  if (!match) return null;

  const qty = parsePositiveNumber(match[1]);
  const unitPrice = parsePositiveNumber(match[2]);
  const amount = parsePositiveNumber(match[3]);
  if (qty === null || unitPrice === null || amount === null) return null;
  if (qty > 1000) return null;

  // Verify basic arithmetic plausibility (allows small rounding/line discounts up to 15%)
  const expected = qty * unitPrice;
  const tolerance = Math.max(5, expected * 0.15);
  if (Math.abs(expected - amount) > tolerance) {
    return null;
  }

  return {
    qty,
    unitPrice: Math.round(unitPrice * 100) / 100,
    amount: Math.round(amount * 100) / 100,
  };
}

function extractSupplierCandidate(
  draft: DraftExtractionResult,
  lines: string[],
): { value: string | null; needsReview: boolean } {
  const supplierField =
    draft.fields.supplier || draft.fields.vendor || draft.fields.merchant;
  if (supplierField) {
    const val = String(supplierField.normalized_value ?? supplierField.raw_text ?? '').trim();
    if (val.length >= 2) {
      return {
        value: val,
        needsReview:
          supplierField.needs_review ||
          supplierField.is_low_confidence ||
          supplierField.confidence < HIGH_CONFIDENCE_THRESHOLD,
      };
    }
  }

  // Conservative heuristic: inspect the first 3 non-empty lines for a merchant name
  for (const line of lines.slice(0, 3)) {
    const trimmed = line.replace(/^[-*=:\s]+|[-*=:\s]+$/g, '').trim();
    if (trimmed.length < 3 || trimmed.length > 72) continue;
    if (GENERIC_HEADER_PATTERN.test(trimmed)) continue;
    if (!/[a-zA-Z]{3,}/.test(trimmed)) continue;
    // Skip lines that look like a quantity line (e.g. "Rice 10 kg 2400") or POS detail line
    if (/\b\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|l|ltr)\b/i.test(trimmed)) continue;
    if (parsePosQtyPriceAmountLine(trimmed)) continue;
    return { value: trimmed, needsReview: true };
  }

  return { value: null, needsReview: false };
}

/**
 * Extract receipt total prioritizing explicit final total lines (`NET TOTAL`,
 * `GRAND TOTAL`, `TOTAL PAYABLE`, standalone `TOTAL`) over `SUBTOTAL`.
 */
function extractTotalCostCandidate(
  draft: DraftExtractionResult,
  lines: string[],
): { value: number | null; needsReview: boolean } {
  // Tier 1: Explicit final total labels (NET TOTAL, GRAND TOTAL, TOTAL PAYABLE, AMOUNT PAYABLE)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (/\b(net\s+total|grand\s+total|total\s+payable|amount\s+payable|final\s+total|balance\s+due|total\s+due)\b/i.test(line)) {
      const amount =
        extractTrailingCurrencyAmount(line) ??
        (i + 1 < lines.length ? extractTrailingCurrencyAmount(lines[i + 1]) : null);
      if (amount !== null) {
        return { value: amount, needsReview: true };
      }
    }
  }

  // Tier 2: Standalone TOTAL (strictly excluding SUBTOTAL / SUB TOTAL / TOTAL QTY / TOTAL ITEMS)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (/\bsub\s*-?\s*total\b/i.test(line)) continue;
    if (/\btotal\s+(?:items?|qty|quantity|weight|units?|discount|savings)\b/i.test(line)) continue;
    if (/(?:^|[^a-z])total\b/i.test(line)) {
      const amount =
        extractTrailingCurrencyAmount(line) ??
        (i + 1 < lines.length ? extractTrailingCurrencyAmount(lines[i + 1]) : null);
      if (amount !== null) {
        return { value: amount, needsReview: true };
      }
    }
  }

  // Tier 3: Structured OCR field total_amount (when receipt text had no explicit final total line)
  const totalField = draft.fields.total_amount;
  if (totalField) {
    const parsed = parsePositiveNumber(totalField.normalized_value ?? totalField.raw_text);
    if (parsed !== null) {
      return {
        value: Math.round(parsed * 100) / 100,
        needsReview:
          totalField.needs_review ||
          totalField.is_low_confidence ||
          totalField.confidence < HIGH_CONFIDENCE_THRESHOLD,
      };
    }
  }

  // Tier 4: Fallback to SUBTOTAL / CASH only if no final total existed
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (/\b(sub\s*-?\s*total|cash)\b/i.test(line)) {
      const amount = extractTrailingCurrencyAmount(line);
      if (amount !== null) {
        return { value: amount, needsReview: true };
      }
    }
  }

  return { value: null, needsReview: false };
}

function extractBillingMonthCandidate(draft: DraftExtractionResult): string | null {
  const periodField = draft.fields.billing_period;
  const raw = String(periodField?.normalized_value ?? periodField?.raw_text ?? '').trim();
  const isoMatch = raw.match(/\b(20\d{2})[-/](0[1-9]|1[0-2])\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}`;
  }
  return null;
}

function extractFoodItemsFromLines(
  lines: string[],
  foodCategories: FoodCategoryItem[],
  overallConfidence: number,
): {
  foodItems: Scope3FoodLineSuggestion[];
  skippedNonFoodItems: string[];
} {
  const foodItems: Scope3FoodLineSuggestion[] = [];
  const skippedNonFoodItems: string[] = [];
  const weightPattern = /(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilo|kilos|g|gm|gms|grams)\b/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (
      !line ||
      /\b(sub\s*-?\s*total|net\s+total|grand\s+total|total\s+weight|total\s+payable|discount|balance|change)\b/i.test(
        line,
      )
    ) {
      continue;
    }

    // Skip standalone POS numeric detail lines if they weren't consumed by a parent item line
    if (parsePosQtyPriceAmountLine(line)) {
      continue;
    }

    const match = line.match(weightPattern);
    if (!match) continue;

    // Look ahead for a 2-line POS detail row (`QTY PRICE AMOUNT`) or 3 split column lines
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
    let posDetail = nextLine ? parsePosQtyPriceAmountLine(nextLine) : null;
    let consumedExtraLines = posDetail ? 1 : 0;

    if (!posDetail && i + 3 < lines.length) {
      const combinedCols = `${lines[i + 1].trim()} ${lines[i + 2].trim()} ${lines[i + 3].trim()}`;
      const splitDetail = parsePosQtyPriceAmountLine(combinedCols);
      if (splitDetail) {
        posDetail = splitDetail;
        consumedExtraLines = 3;
      }
    }

    // Detect & filter obvious non-food household items (e.g. "6. Sunlight Soap 115g")
    if (isNonFoodReceiptLine(line)) {
      const cleanedLabel = line.replace(/^\d+\.\s*/, '').trim();
      skippedNonFoodItems.push(cleanedLabel);
      i += consumedExtraLines;
      continue;
    }

    const rawPackWeight = parsePositiveNumber(match[1].replace(',', '.'));
    if (rawPackWeight === null) continue;

    const unit = match[2].toLowerCase();
    const packWeightKg = unit.startsWith('g') ? rawPackWeight / 1000 : rawPackWeight;

    let totalQtyKg: number;
    let lineCost: number | null = null;
    let sourceLine = line;

    if (posDetail) {
      // 2-line supermarket POS layout: multiply pack_weight_kg * qty and use line amount
      totalQtyKg = Math.round(packWeightKg * posDetail.qty * 10000) / 10000;
      lineCost = posDetail.amount;
      sourceLine = `${line} (${posDetail.qty} × ${posDetail.unitPrice.toLocaleString()} = ${posDetail.amount.toLocaleString()})`;
      i += consumedExtraLines; // Consume the detail line(s)
    } else {
      totalQtyKg = Math.round(packWeightKg * 10000) / 10000;
      // Single-line layout: look for a trailing currency amount after the weight token
      const afterWeight = line.slice((match.index ?? 0) + match[0].length);
      const priceMatch = afterWeight.match(
        /(?:rs\.?|lkr|=|-)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{3,}(?:\.\d{1,2})?)\s*$/i,
      );
      if (priceMatch) {
        const parsedCost = parsePositiveNumber(priceMatch[1]);
        if (parsedCost !== null && parsedCost >= 10) {
          lineCost = Math.round(parsedCost * 100) / 100;
        }
      }
    }

    if (totalQtyKg <= 0 || totalQtyKg > 50_000) continue;

    const { category, matchedByKeyword } = matchFoodCategory(line, foodCategories);
    const effectiveConfidence =
      Math.round(
        Math.min(
          overallConfidence,
          matchedByKeyword ? overallConfidence : Math.min(overallConfidence, 0.55),
        ) * 10000,
      ) / 10000;

    foodItems.push({
      food_category_id: category.id,
      matched_label: matchedByKeyword
        ? category.name
        : `${category.name} (Unmatched — verify category)`,
      quantity_kg: totalQtyKg,
      cost_lkr: lineCost,
      confidence: effectiveConfidence,
      needs_review: true, // Every OCR-extracted line item requires explicit human review before saving
      source_line: sourceLine,
    });
  }

  return { foodItems, skippedNonFoodItems };
}

/**
 * Conservatively convert an OCR draft from `/api/v1/ocr/extract` into editable
 * Scope 3 form suggestions. Never commits or saves anything automatically.
 */
export function parseReceiptDraftToScope3Suggestions(
  draft: DraftExtractionResult,
  foodCategories: FoodCategoryItem[] = STARTER_FOOD_CATEGORIES,
): Scope3ReceiptOcrSuggestion {
  const rawText = (draft.raw_full_text || '').trim();
  const fieldTextLines = Object.values(draft.fields || {})
    .map((f) => String(f.raw_text || '').trim())
    .filter(Boolean);

  const lines = (rawText ? rawText.split(/\r?\n/) : fieldTextLines)
    .map((l) => l.trim())
    .filter(Boolean);

  const overallConfidence = Number.isFinite(draft.overall_confidence)
    ? Math.round(draft.overall_confidence * 10000) / 10000
    : 0;

  const supplierResult = extractSupplierCandidate(draft, lines);
  const totalCostResult = extractTotalCostCandidate(draft, lines);
  const billingMonth = extractBillingMonthCandidate(draft);
  const { foodItems, skippedNonFoodItems } = extractFoodItemsFromLines(
    lines,
    foodCategories,
    overallConfidence,
  );

  const lowConfidenceFields = new Set<string>(draft.low_confidence_fields || []);
  if (supplierResult.value && supplierResult.needsReview) {
    lowConfidenceFields.add('supplier');
  }
  if (totalCostResult.value !== null && totalCostResult.needsReview) {
    lowConfidenceFields.add('total_cost_lkr');
  }
  if (foodItems.length > 0) {
    lowConfidenceFields.add('food_line_items');
  }

  const hasAnySuggestion =
    Boolean(supplierResult.value) ||
    totalCostResult.value !== null ||
    foodItems.length > 0;

  if (!hasAnySuggestion) {
    return {
      status: 'empty',
      message:
        'OCR could not confidently read item weights or totals from this photo. Your photo is still attached—please enter the line items manually below.',
      supplier: null,
      supplier_needs_review: false,
      total_cost_lkr: null,
      total_cost_needs_review: false,
      billing_month: billingMonth,
      food_items: [],
      skipped_non_food_items: skippedNonFoodItems,
      overall_confidence: overallConfidence,
      low_confidence_fields: Array.from(lowConfidenceFields),
      raw_text_preview: rawText ? rawText.slice(0, 600) : null,
    };
  }

  const detectedParts: string[] = [];
  if (foodItems.length > 0) {
    detectedParts.push(
      `${foodItems.length} food ${foodItems.length === 1 ? 'item' : 'items'}`,
    );
  }
  if (supplierResult.value) {
    detectedParts.push('supplier name');
  }
  if (totalCostResult.value !== null) {
    detectedParts.push(`total LKR ${totalCostResult.value.toLocaleString()}`);
  }

  const skippedNotice =
    skippedNonFoodItems.length > 0
      ? ` Skipped ${skippedNonFoodItems.length} non-food ${
          skippedNonFoodItems.length === 1 ? 'item' : 'items'
        } (${skippedNonFoodItems.join(', ')}).`
      : '';

  return {
    status: 'ready',
    message: `OCR pre-filled ${detectedParts.join(', ')} (${Math.round(
      overallConfidence * 100,
    )}% confidence).${skippedNotice} Review and verify every highlighted field before saving—nothing has been saved yet.`,
    supplier: supplierResult.value,
    supplier_needs_review: true,
    total_cost_lkr: totalCostResult.value,
    total_cost_needs_review: true,
    billing_month: billingMonth,
    food_items: foodItems,
    skipped_non_food_items: skippedNonFoodItems,
    overall_confidence: overallConfidence,
    low_confidence_fields: Array.from(lowConfidenceFields),
    raw_text_preview: rawText ? rawText.slice(0, 600) : null,
  };
}

/**
 * Scan an attached receipt/invoice photo using the existing `/api/v1/ocr/extract`
 * endpoint and return conservative pre-fill suggestions without auto-saving.
 */
export async function scanScope3Receipt(params: {
  file: File;
  isOnline: boolean;
  foodCategories: FoodCategoryItem[];
  extractFn?: typeof extractBill;
}): Promise<Scope3ReceiptOcrSuggestion> {
  const { file, isOnline, foodCategories, extractFn = extractBill } = params;

  if (!isOnline) {
    return {
      status: 'offline',
      message:
        'OCR scanning is unavailable while offline. Your receipt photo remains attached—enter the items manually and they will save locally.',
      supplier: null,
      supplier_needs_review: false,
      total_cost_lkr: null,
      total_cost_needs_review: false,
      billing_month: null,
      food_items: [],
      skipped_non_food_items: [],
      overall_confidence: 0,
      low_confidence_fields: [],
      raw_text_preview: null,
    };
  }

  try {
    const draft = await extractFn(file, 'general_expense', file.name);
    return parseReceiptDraftToScope3Suggestions(draft, foodCategories);
  } catch (err: unknown) {
    const reason =
      err instanceof Error && err.message
        ? err.message
        : 'OCR service is temporarily unreachable.';
    return {
      status: 'failed',
      message: `Receipt OCR could not complete (${reason}). Your photo and typed rows were kept—continue entering items manually.`,
      supplier: null,
      supplier_needs_review: false,
      total_cost_lkr: null,
      total_cost_needs_review: false,
      billing_month: null,
      food_items: [],
      skipped_non_food_items: [],
      overall_confidence: 0,
      low_confidence_fields: [],
      raw_text_preview: null,
    };
  }
}

/**
 * Save a batch of Scope 3 line items using `createScope3Entry`, assigning a
 * distinct stable `operation_id` to every line item while preserving shared
 * invoice metadata and receipt photo evidence.
 */
export async function saveScope3Batch(params: {
  items: Scope3EntryCreateInput[];
  foodCategories: FoodCategoryItem[];
  isOnline: boolean;
  saveOne?: typeof createScope3Entry;
}): Promise<Scope3BatchSaveResult> {
  const { items, foodCategories, isOnline, saveOne = createScope3Entry } = params;

  if (items.length === 0) {
    throw new Error('Please add at least one line item before saving.');
  }

  const usedOpIds = new Set<string>();
  const savedEntries: Scope3Entry[] = [];
  const failedItems: { index: number; error: string }[] = [];

  for (let idx = 0; idx < items.length; idx += 1) {
    const rawItem = items[idx];
    let opId = rawItem.operation_id?.trim() || generateScope3OperationId(rawItem.category);
    while (usedOpIds.has(opId)) {
      opId = generateScope3OperationId(rawItem.category);
    }
    usedOpIds.add(opId);

    try {
      const saved = await saveOne({
        input: { ...rawItem, operation_id: opId },
        foodCategories,
        isOnline,
      });
      savedEntries.push(saved);
    } catch (err: unknown) {
      failedItems.push({
        index: idx,
        error: err instanceof Error ? err.message : 'Failed to save line item.',
      });
    }
  }

  const totalQuantity =
    Math.round(savedEntries.reduce((acc, e) => acc + e.quantity, 0) * 1000) / 1000;
  const totalCostLkr =
    Math.round(savedEntries.reduce((acc, e) => acc + (e.cost_lkr ?? 0), 0) * 100) / 100;
  const unit = savedEntries[0]?.unit || (items[0].category === 'transport' ? 'km' : 'kg');
  const periodMonth = (savedEntries[0]?.period || items[0].period).slice(0, 7);
  const categoryWord = items[0].category;
  const entryLabel = savedEntries.length === 1 ? 'entry' : 'entries';

  const summaryMessage =
    savedEntries.length > 0
      ? `Saved ${savedEntries.length} ${categoryWord} ${entryLabel} (${totalQuantity.toLocaleString()} ${unit} total) for ${periodMonth}`
      : 'No entries were saved.';

  return {
    savedEntries,
    failedItems,
    totalQuantity,
    totalCostLkr,
    unit,
    periodMonth,
    summaryMessage,
  };
}
