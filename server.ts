import 'dotenv/config';
import express, { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { db, ProductEntity, NotificationEntity } from './server/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Initialize Gemini SDK with telemetry header per skill instructions
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// ----------------- HELPERS ----------------- //

function isValidIsoDate(val?: string | null): val is string {
  if (!val || typeof val !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function normalizeGs1Date(yymmdd: string): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = parseInt(yymmdd.slice(0, 2), 10);
  const mm = parseInt(yymmdd.slice(2, 4), 10);
  let dd = parseInt(yymmdd.slice(4, 6), 10);
  const year = 2000 + yy;
  if (mm < 1 || mm > 12) return null;
  if (dd === 0) {
    // GS1 uses DD=00 to mean last day of the month
    dd = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  }
  const iso = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  return isValidIsoDate(iso) ? iso : null;
}

function hasValidGs1CheckDigit(digits: string): boolean {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) return false;
  const arr = digits.split('').map(Number);
  const check = arr.pop()!;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    const posFromRight = arr.length - i;
    const weight = posFromRight % 2 === 1 ? 3 : 1;
    sum += arr[i] * weight;
  }
  const expected = (10 - (sum % 10)) % 10;
  return check === expected;
}

function mapExternalCategory(rawCategories: string[] | string | undefined, fallback = 'Food'): string {
  const joined = (Array.isArray(rawCategories)
    ? rawCategories.join(' ')
    : String(rawCategories || '')
  )
    .toLowerCase()
    .replace(/[-_:]/g, ' ');
  if (!joined) return fallback;
  if (/\b(milk|cheese|yogurt|dairy|butter|cream)\b/.test(joined)) return 'Dairy';
  if (/\b(bread|bakery|pastry|croissant|biscuit|cake|sourdough)\b/.test(joined)) return 'Bakery';
  if (/\b(beverage|beverages|drink|drinks|soda|cola|juice|water|tea|coffee)\b/.test(joined)) return 'Beverages';
  if (/\b(meat|fish|seafood|poultry|chicken|beef|salmon|tuna)\b/.test(joined)) return 'Meat & Seafood';
  if (/\b(snack|snacks|chip|chips|chocolate|candy|cookie|cookies|cracker|nut|nuts|spread|spreads)\b/.test(joined)) return 'Snacks';
  if (/\b(medicine|pharma|drug|vitamin|vitamins|supplement|supplements|tablet|syrup|pain)\b/.test(joined)) return 'Medicine';
  if (/\b(skincare|moisturizer|sunscreen|serum|lotion|cleanser|face cream)\b/.test(joined)) return 'Skincare';
  if (/\b(cosmetic|cosmetics|makeup|lipstick|mascara|foundation)\b/.test(joined)) return 'Cosmetics';
  if (/\b(shampoo|soap|toothpaste|deodorant|personal care|hygiene)\b/.test(joined)) return 'Personal Care';
  if (/\b(pet|dog|cat|puppy|kitten)\b/.test(joined)) return 'Pet Food';
  if (/\b(clean|cleaning|detergent|bleach|disinfectant|dish)\b/.test(joined)) return 'Cleaning';
  if (/\b(household|paper|foil|bag)\b/.test(joined)) return 'Household';
  return fallback;
}

function isPrivateOrUnsafeUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

interface ParsedQrPayload {
  isQrPayload: boolean;
  gtin?: string;
  productName?: string;
  brand?: string;
  category?: string;
  packageSize?: string;
  expiryDate?: string | null;
  manufacturingDate?: string | null;
  batchNumber?: string;
  notes?: string;
  url?: string;
}

function parseQrOrGs1Payload(raw: string): ParsedQrPayload {
  const trimmed = raw.trim();

  // 1. JSON QR payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object') {
        const expRaw = obj.expiryDate || obj.expiry_date || obj.exp || obj.expiry || obj.bestBefore;
        const mfgRaw = obj.manufacturingDate || obj.manufacturing_date || obj.mfg || obj.packed;
        return {
          isQrPayload: true,
          gtin: String(obj.barcode || obj.gtin || obj.ean || obj.upc || '').trim() || undefined,
          productName: String(obj.productName || obj.product_name || obj.name || obj.title || '').trim() || undefined,
          brand: String(obj.brand || obj.manufacturer || '').trim() || undefined,
          category: String(obj.category || '').trim() || undefined,
          packageSize: String(obj.packageSize || obj.package_size || obj.size || obj.quantity || '').trim() || undefined,
          expiryDate: isValidIsoDate(expRaw) ? expRaw : null,
          manufacturingDate: isValidIsoDate(mfgRaw) ? mfgRaw : null,
          batchNumber: String(obj.batchNumber || obj.batch_number || obj.batch || obj.lot || '').trim() || undefined,
          notes: String(obj.notes || '').trim() || undefined,
        };
      }
    } catch {
      // fall through
    }
  }

  // 2. GS1 Digital Link URL: https://.../01/<gtin>/10/<batch>/17/<yymmdd>
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const segments = u.pathname.split('/').filter(Boolean);
      let gtin: string | undefined;
      let batchNumber: string | undefined;
      let expiryDate: string | null = null;
      let manufacturingDate: string | null = null;

      for (let i = 0; i < segments.length - 1; i++) {
        const aiKey = segments[i];
        const aiVal = decodeURIComponent(segments[i + 1]);
        if (aiKey === '01' && /^\d{8,14}$/.test(aiVal)) {
          gtin = aiVal;
          i++;
        } else if (aiKey === '10') {
          batchNumber = aiVal;
          i++;
        } else if (aiKey === '17') {
          expiryDate = normalizeGs1Date(aiVal);
          i++;
        } else if (aiKey === '11') {
          manufacturingDate = normalizeGs1Date(aiVal);
          i++;
        }
      }

      // Check query parameters for barcode/gtin/exp/lot
      const qGtin = u.searchParams.get('gtin') || u.searchParams.get('ean') || u.searchParams.get('upc') || u.searchParams.get('barcode');
      if (!gtin && qGtin && /^\d{8,14}$/.test(qGtin)) gtin = qGtin;
      const qLot = u.searchParams.get('10') || u.searchParams.get('lot') || u.searchParams.get('batch');
      if (!batchNumber && qLot) batchNumber = qLot;
      const qExp = u.searchParams.get('17') || u.searchParams.get('exp');
      if (!expiryDate && qExp) expiryDate = isValidIsoDate(qExp) ? qExp : normalizeGs1Date(qExp);

      return {
        isQrPayload: true,
        gtin,
        batchNumber,
        expiryDate,
        manufacturingDate,
        url: trimmed,
      };
    } catch {
      // fall through
    }
  }

  // 3. GS1 Parenthesized AI string: (01)03606000537452(17)261231(10)LOT99
  if (/\(01\)\d{8,14}/.test(trimmed)) {
    const gtinMatch = trimmed.match(/\(01\)(\d{8,14})/);
    const expMatch = trimmed.match(/\(17\)(\d{6})/);
    const mfgMatch = trimmed.match(/\(11\)(\d{6})/);
    const lotMatch = trimmed.match(/\(10\)([^\(]+)/);
    return {
      isQrPayload: true,
      gtin: gtinMatch?.[1],
      expiryDate: expMatch ? normalizeGs1Date(expMatch[1]) : null,
      manufacturingDate: mfgMatch ? normalizeGs1Date(mfgMatch[1]) : null,
      batchNumber: lotMatch?.[1]?.trim(),
    };
  }

  // 4. Key-value delimited text QR (e.g. "PRODUCT: Milk; EXP: 2026-12-20; BATCH: B12")
  if (/(?:PRODUCT|NAME|EXP|EXPIRY|BATCH|LOT|BARCODE)\s*[:=]/i.test(trimmed)) {
    const pick = (re: RegExp) => trimmed.match(re)?.[1]?.trim();
    const exp = pick(/(?:EXP|EXPIRY|EXPIRY_DATE)\s*[:=]\s*([0-9\-/]+)/i);
    const mfg = pick(/(?:MFG|MANUFACTURED|MFG_DATE)\s*[:=]\s*([0-9\-/]+)/i);
    return {
      isQrPayload: true,
      productName: pick(/(?:PRODUCT|NAME|PRODUCT_NAME)\s*[:=]\s*([^\n;|]+)/i),
      brand: pick(/(?:BRAND)\s*[:=]\s*([^\n;|]+)/i),
      gtin: pick(/(?:BARCODE|GTIN|EAN|UPC)\s*[:=]\s*(\d{8,14})/i),
      batchNumber: pick(/(?:BATCH|LOT|BATCH_NUMBER)\s*[:=]\s*([^\n;|]+)/i),
      expiryDate: exp && isValidIsoDate(exp) ? exp : null,
      manufacturingDate: mfg && isValidIsoDate(mfg) ? mfg : null,
    };
  }

  return { isQrPayload: false };
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 4500): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupExternalProductApis(barcode: string): Promise<{
  source: string;
  productName: string;
  brand: string;
  category: string;
  packageSize: string;
} | null> {
  const ua = { 'User-Agent': 'ExpiryBox-App/1.0 (https://github.com/antonyrelince1926-star/expiry_reminder)' };

  // 1. Open Food Facts
  const off = await fetchJsonWithTimeout(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`, ua);
  if (off && off.status === 1 && off.product && (off.product.product_name || off.product.product_name_en)) {
    const p = off.product;
    return {
      source: 'open_food_facts',
      productName: (p.product_name_en || p.product_name || '').trim(),
      brand: (p.brands || '').split(',')[0].trim(),
      category: mapExternalCategory(p.categories_tags || p.categories, 'Food'),
      packageSize: (p.quantity || '1 unit').trim(),
    };
  }

  // 2. Open Beauty Facts (Skincare, Cosmetics, Personal Care)
  const obf = await fetchJsonWithTimeout(`https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`, ua);
  if (obf && obf.status === 1 && obf.product && (obf.product.product_name || obf.product.product_name_en)) {
    const p = obf.product;
    return {
      source: 'open_beauty_facts',
      productName: (p.product_name_en || p.product_name || '').trim(),
      brand: (p.brands || '').split(',')[0].trim(),
      category: mapExternalCategory(p.categories_tags || p.categories, 'Skincare'),
      packageSize: (p.quantity || '1 unit').trim(),
    };
  }

  // 3. Open Products Facts (Household, Pet Food, Cleaning, General)
  const opf = await fetchJsonWithTimeout(`https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`, ua);
  if (opf && opf.status === 1 && opf.product && (opf.product.product_name || opf.product.product_name_en)) {
    const p = opf.product;
    return {
      source: 'open_products_facts',
      productName: (p.product_name_en || p.product_name || '').trim(),
      brand: (p.brands || '').split(',')[0].trim(),
      category: mapExternalCategory(p.categories_tags || p.categories, 'Household'),
      packageSize: (p.quantity || '1 unit').trim(),
    };
  }

  // 4. UPCitemdb Trial API
  const upcDb = await fetchJsonWithTimeout(`https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`, ua);
  if (upcDb && upcDb.code === 'OK' && Array.isArray(upcDb.items) && upcDb.items.length > 0) {
    const item = upcDb.items[0];
    if (item.title) {
      return {
        source: 'upcitemdb',
        productName: String(item.title).trim(),
        brand: String(item.brand || '').trim(),
        category: mapExternalCategory(item.category, 'Other'),
        packageSize: String(item.size || item.weight || '1 unit').trim(),
      };
    }
  }

  return null;
}

// Deterministic Expiry Calculation Engine
function computeStatusAndDays(expiryDateStr: string): {
  daysRemaining: number;
  status: ProductEntity['status'];
  message: string;
} {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const parts = expiryDateStr.split('-').map(Number);
  const exp = new Date(parts[0], parts[1] - 1, parts[2]);
  exp.setHours(0, 0, 0, 0);

  const diffTime = exp.getTime() - today.getTime();
  const daysRemaining = Math.round(diffTime / (1000 * 60 * 60 * 24));

  let status: ProductEntity['status'] = 'ACTIVE';
  let message = `Expires in ${daysRemaining} days.`;

  if (daysRemaining < 0) {
    status = 'EXPIRED';
    const absDays = Math.abs(daysRemaining);
    message = absDays === 1 ? 'Expired yesterday.' : `Expired ${absDays} days ago.`;
  } else if (daysRemaining === 0) {
    status = 'EXPIRING_TODAY';
    message = 'Expires today!';
  } else if (daysRemaining === 1) {
    status = 'EXPIRING_TOMORROW';
    message = 'Expires tomorrow.';
  } else if (daysRemaining <= 5) {
    status = 'EXPIRING_SOON';
    message = `Expires in ${daysRemaining} days.`;
  }

  return { daysRemaining, status, message };
}

// Background Reminder Generator: Enforces 5-day daily reminders
async function runReminderJob() {
  const todayStr = new Date().toISOString().split('T')[0];
  const [products, settings] = await Promise.all([db.listProducts('1'), db.getSettings('1')]);

  for (const p of products) {
    if (p.status === 'CONSUMED' || p.status === 'DISCARDED') continue;

    const { daysRemaining, status } = computeStatusAndDays(p.expiryDate);
    if (p.status !== status) {
      await db.updateProductStatus(p.id, status);
    }

    if (!settings.enabled) continue;

    let notifType: NotificationEntity['notificationType'] | null = null;
    let notifMessage = '';

    if (daysRemaining === 5) {
      notifType = 'EXPIRING_IN_5_DAYS';
      notifMessage = `${p.productName} expires in 5 days.`;
    } else if (daysRemaining === 4) {
      notifType = 'EXPIRING_IN_4_DAYS';
      notifMessage = `${p.productName} expires in 4 days.`;
    } else if (daysRemaining === 3) {
      notifType = 'EXPIRING_IN_3_DAYS';
      notifMessage = `${p.productName} expires in 3 days.`;
    } else if (daysRemaining === 2) {
      notifType = 'EXPIRING_IN_2_DAYS';
      notifMessage = `${p.productName} expires in 2 days.`;
    } else if (daysRemaining === 1) {
      notifType = 'EXPIRING_TOMORROW';
      notifMessage = `${p.productName} expires tomorrow.`;
    } else if (daysRemaining === 0 && settings.expiryDayEnabled) {
      notifType = 'EXPIRING_TODAY';
      notifMessage = `${p.productName} expires today!`;
    } else if (daysRemaining === -1 && settings.postExpiryEnabled) {
      notifType = 'EXPIRED';
      notifMessage = `${p.productName} expired yesterday.`;
    }

    if (notifType) {
      await db.ensureNotification({
        userId: p.userId,
        productId: p.id,
        productName: p.productName,
        notificationDate: todayStr,
        notificationType: notifType,
        message: notifMessage,
        isRead: false,
        sent: true,
      });
    }
  }
}

// ----------------- API ENDPOINTS ----------------- //

// 0. Database status endpoint
app.get('/api/db/status', (_req: Request, res: Response) => {
  return res.json({ success: true, ...db.getStatus() });
});

// 1. Analyze Packaging Expiry, Manufacturing Date & Batch with Gemini OCR (Server-Side)
app.post('/api/scan/analyze-expiry', async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType = 'image/jpeg', barcode = '' } = req.body;

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ success: false, message: 'Image base64 data is required.' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        success: false,
        message: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets or enter dates manually.',
      });
    }

    const mimeMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    const resolvedMime = mimeMatch?.[1] || mimeType || 'image/jpeg';
    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();

    if (!cleanBase64 || cleanBase64.length < 32) {
      return res.status(400).json({ success: false, message: 'Invalid or corrupted image data.' });
    }

    const systemPrompt = `
You are an expert OCR and product packaging extraction AI for 'ExpiryBox'.
Analyze the product packaging image to extract ONLY information actually printed or visible in the image.

CRITICAL EXTRACTION RULES:
1. FINDING THE EXPIRY DATE:
   - Search carefully for ink-jet prints, dot-matrix dots, laser etchings, embossed stamps, or printed labels.
   - Keywords: 'EXP', 'EXPIRES', 'EXPIRY', 'USE BY', 'BEST BEFORE', 'BB', 'BBE', 'VALID UNTIL', 'E:'.
   - If NO expiry date is clearly legible in the image, return "" (empty string) for expiryDate and set confidence.expiryDate to 0.0. NEVER guess or invent a date!
2. FINDING THE MANUFACTURING DATE:
   - Keywords: 'MFG', 'MFD', 'MANUFACTURED', 'PROD', 'PKD', 'PACKED', 'M:'.
   - Convert to 'YYYY-MM-DD' if visible; otherwise return "".
3. FINDING THE BATCH / LOT NUMBER:
   - Keywords: 'LOT', 'BATCH', 'BNO', 'B.NO', 'L:', 'BN'.
   - Extract the exact alphanumeric code, or "" if not visible.
4. DATE NORMALIZATION & AMBIGUITY:
   - Convert valid dates to ISO 'YYYY-MM-DD'.
   - If Month/Year only (e.g. '10/2027' or 'OCT 2027'), use the last day of that month ('2027-10-31') and set datePrecision to 'MONTH'.
   - If numeric date could be either DD/MM/YYYY or MM/DD/YYYY (both day and month <= 12 and differ), set isAmbiguousDate: true and put both ISO options in ambiguousOptions.
5. RAW TEXT & PRODUCT DETAILS:
   - Put exact raw OCR strings read from the label in rawExpiryText, rawMfgText, rawBatchText.
   - Extract visible productName, brand, category (Food, Beverages, Dairy, Bakery, Meat & Seafood, Snacks, Medicine, Cosmetics, Skincare, Pet Food, Household, Cleaning, Personal Care, Other), and packageSize if visible; otherwise "".
`;

    const userPrompt = `Extract printed expiry date, manufacturing date, batch/lot number, and any visible product details from this package image. Known barcode/QR context: "${barcode}". Return valid JSON only.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              data: cleanBase64,
              mimeType: resolvedMime,
            },
          },
          {
            text: userPrompt,
          },
        ],
      },
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            productName: { type: Type.STRING, description: 'Product name visible on label, or empty string if not visible' },
            brand: { type: Type.STRING, description: 'Brand name visible on label, or empty string' },
            barcode: { type: Type.STRING, description: 'Barcode digits if visible on label' },
            category: { type: Type.STRING, description: 'Product category' },
            packageSize: { type: Type.STRING, description: 'Package size/weight e.g. 500ml, 1kg, or empty string' },
            expiryDate: { type: Type.STRING, description: 'Expiry date in YYYY-MM-DD format, or empty string if not found' },
            expiryType: { type: Type.STRING, description: 'expiry, use_by, best_before, or unknown' },
            datePrecision: { type: Type.STRING, description: 'DAY, MONTH, or YEAR' },
            manufacturingDate: { type: Type.STRING, description: 'Manufacturing/packed date in YYYY-MM-DD if visible, else empty string' },
            batchNumber: { type: Type.STRING, description: 'Batch or Lot code if visible, else empty string' },
            rawExpiryText: { type: Type.STRING, description: 'Exact printed expiry text read from package' },
            rawMfgText: { type: Type.STRING, description: 'Exact printed manufacturing date text read from package' },
            rawBatchText: { type: Type.STRING, description: 'Exact printed batch/lot text read from package' },
            isAmbiguousDate: { type: Type.BOOLEAN, description: 'True if DD/MM vs MM/DD is ambiguous' },
            ambiguousOptions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Possible YYYY-MM-DD interpretations when ambiguous',
            },
            confidence: {
              type: Type.OBJECT,
              properties: {
                productName: { type: Type.NUMBER },
                expiryDate: { type: Type.NUMBER },
                manufacturingDate: { type: Type.NUMBER },
                batchNumber: { type: Type.NUMBER },
              },
            },
            notes: { type: Type.STRING, description: 'Helpful OCR observations or warnings' },
          },
        },
      },
    });

    const responseText = response.text || '{}';
    let parsed: any = {};
    try {
      parsed = JSON.parse(responseText);
    } catch {
      const cleaned = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
      parsed = JSON.parse(cleaned || '{}');
    }

    const validExpiry = isValidIsoDate(parsed.expiryDate) ? parsed.expiryDate : null;
    const validMfg = isValidIsoDate(parsed.manufacturingDate) ? parsed.manufacturingDate : null;
    const validAmbiguous = Array.isArray(parsed.ambiguousOptions)
      ? parsed.ambiguousOptions.filter((d: unknown) => typeof d === 'string' && isValidIsoDate(d))
      : [];

    const result = {
      productName: (parsed.productName || '').trim(),
      brand: (parsed.brand || '').trim(),
      barcode: (parsed.barcode || barcode || '').trim(),
      category: (parsed.category || '').trim(),
      packageSize: (parsed.packageSize || '').trim(),
      expiryDate: validExpiry,
      expiryType: ['expiry', 'use_by', 'best_before', 'unknown'].includes(parsed.expiryType)
        ? parsed.expiryType
        : 'expiry',
      datePrecision: ['DAY', 'MONTH', 'YEAR'].includes(parsed.datePrecision) ? parsed.datePrecision : 'DAY',
      batchNumber: (parsed.batchNumber || '').trim(),
      manufacturingDate: validMfg,
      rawExpiryText: (parsed.rawExpiryText || '').trim(),
      rawMfgText: (parsed.rawMfgText || '').trim(),
      rawBatchText: (parsed.rawBatchText || '').trim(),
      isAmbiguousDate: Boolean(parsed.isAmbiguousDate && validAmbiguous.length >= 2),
      ambiguousOptions: validAmbiguous,
      confidence: {
        productName: Number(parsed.confidence?.productName ?? (parsed.productName ? 0.85 : 0)),
        expiryDate: Number(parsed.confidence?.expiryDate ?? (validExpiry ? 0.88 : 0)),
        manufacturingDate: Number(parsed.confidence?.manufacturingDate ?? (validMfg ? 0.85 : 0)),
        batchNumber: Number(parsed.confidence?.batchNumber ?? (parsed.batchNumber ? 0.82 : 0)),
      },
      notes: (parsed.notes || '').trim(),
    };

    return res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('Gemini OCR analysis error:', error);
    const statusCode = Number(error?.status) || 500;
    return res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
      success: false,
      message: error?.message || 'Failed to analyze packaging label with Gemini OCR.',
    });
  }
});

// 2. Barcode & QR Code Product Lookup Endpoint
app.post('/api/scan/barcode', async (req: Request, res: Response) => {
  const rawInput = typeof req.body?.barcode === 'string' ? req.body.barcode.trim() : '';
  const formatHint = typeof req.body?.format === 'string' ? req.body.format.toLowerCase() : '';

  if (!rawInput || rawInput.length > 2048 || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(rawInput)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid or empty barcode/QR code scan.',
    });
  }

  // Parse structured QR / GS1 payloads first
  const qr = parseQrOrGs1Payload(rawInput);
  const isQr = formatHint.includes('qr') || qr.isQrPayload;
  const codeType: 'barcode' | 'qr_code' = isQr ? 'qr_code' : 'barcode';
  const lookupCode = qr.gtin || (isQr ? '' : rawInput);

  // Validate 1D numeric barcode check digit if purely numeric 8/12/13/14 digits
  let checkDigitWarning: string | undefined;
  if (lookupCode && /^\d+$/.test(lookupCode)) {
    if ([8, 12, 13, 14].includes(lookupCode.length) && !hasValidGs1CheckDigit(lookupCode)) {
      checkDigitWarning = 'Barcode check digit failed validation. Please double-check the scanned digits.';
    } else if (lookupCode.length < 4) {
      return res.status(400).json({
        success: false,
        message: 'Invalid barcode: scanned code is too short.',
      });
    }
  }

  // If QR code itself already contains productName, return immediately (and enrich with DB/API if gtin is present)
  let productMeta: {
    source?: string;
    productName?: string;
    brand?: string;
    category?: string;
    packageSize?: string;
  } | null = null;

  if (qr.productName) {
    productMeta = {
      source: 'qr_payload',
      productName: qr.productName,
      brand: qr.brand || '',
      category: qr.category || 'Food',
      packageSize: qr.packageSize || '1 unit',
    };
  }

  const effectiveBarcode = lookupCode || (isQr ? rawInput.slice(0, 64) : rawInput);

  // 1. Check existing database products (by GTIN/barcode)
  if (!productMeta && effectiveBarcode) {
    const existing = await db.findLatestByBarcode(effectiveBarcode);
    if (existing) {
      productMeta = {
        source: 'local_database',
        productName: existing.productName,
        brand: existing.brand,
        category: existing.category,
        packageSize: existing.packageSize,
      };
    }
  }

  // 2. Query real external product databases (Open Food Facts, Open Beauty Facts, Open Products Facts, UPCitemdb)
  if (!productMeta && lookupCode && /^[A-Za-z0-9\-]+$/.test(lookupCode)) {
    const ext = await lookupExternalProductApis(lookupCode);
    if (ext) {
      productMeta = ext;
    }
  }

  // 3. If QR code is a public HTTP(S) URL with no structured product found yet, try safe metadata extraction
  if (!productMeta && qr.url && !isPrivateOrUnsafeUrl(qr.url)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const pageRes = await fetch(qr.url, {
        headers: { 'User-Agent': 'ExpiryBox-App/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const contentType = pageRes.headers.get('content-type') || '';
      if (pageRes.ok && contentType.includes('text/html')) {
        const html = (await pageRes.text()).slice(0, 80000);
        const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1]
          || html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
        if (ogTitle && ogTitle.trim().length > 1) {
          productMeta = {
            source: 'qr_url_metadata',
            productName: ogTitle.trim().slice(0, 120),
            brand: '',
            category: 'Other',
            packageSize: '1 unit',
          };
        }
      }
    } catch {
      // ignore unreachable URL metadata
    }
  }

  if (productMeta && productMeta.productName) {
    return res.json({
      success: true,
      found: true,
      codeType,
      source: productMeta.source,
      warning: checkDigitWarning,
      data: {
        barcode: effectiveBarcode,
        rawCode: rawInput,
        productName: productMeta.productName,
        brand: productMeta.brand || '',
        category: productMeta.category || 'Food',
        packageSize: productMeta.packageSize || '1 unit',
        expiryDate: qr.expiryDate || null,
        manufacturingDate: qr.manufacturingDate || null,
        batchNumber: qr.batchNumber || '',
        notes: qr.notes || (qr.url ? `QR Link: ${qr.url}` : ''),
      },
    });
  }

  // Unrecognized barcode/QR: return found: false so user can enter details manually (Req 6)
  return res.json({
    success: true,
    found: false,
    codeType,
    warning: checkDigitWarning,
    message:
      codeType === 'qr_code'
        ? 'QR code was not recognized as a known product. Please enter the product details manually or scan the package label.'
        : 'Barcode was not found in product databases. Please enter the product details manually or capture the label.',
    data: {
      barcode: effectiveBarcode,
      rawCode: rawInput,
      expiryDate: qr.expiryDate || null,
      manufacturingDate: qr.manufacturingDate || null,
      batchNumber: qr.batchNumber || '',
      notes: qr.url ? `QR Link: ${qr.url}` : '',
    },
  });
});

// 3. Duplicate Detection Service
app.post('/api/products/check-duplicate', async (req: Request, res: Response) => {
  const { barcode, productName, batchNumber, expiryDate } = req.body;
  const all = await db.listProducts('1');
  const active = all.filter((p) => p.status !== 'CONSUMED' && p.status !== 'DISCARDED');

  // Exact match: same barcode + same expiry (or same batch), OR same name + same expiry
  const exactMatch = active.find((p) => {
    if (barcode && p.barcode && barcode.trim() === p.barcode.trim()) {
      if (expiryDate && p.expiryDate === expiryDate) return true;
      if (batchNumber && p.batchNumber && batchNumber.trim().toLowerCase() === p.batchNumber.trim().toLowerCase()) return true;
      if (!expiryDate && !batchNumber) return true;
    }
    if (
      productName &&
      expiryDate &&
      p.productName.trim().toLowerCase() === productName.trim().toLowerCase() &&
      p.expiryDate === expiryDate
    ) {
      return true;
    }
    return false;
  });

  if (exactMatch) {
    return res.json({
      isDuplicate: true,
      matchType: 'exact',
      message: 'An identical active item with this barcode/expiry is already tracked.',
      existingProduct: exactMatch,
    });
  }

  // Batch variant match: same barcode or productName, different expiry/batch
  const batchVariant = active.find((p) => {
    if (barcode && p.barcode && barcode.trim() === p.barcode.trim()) return true;
    if (productName && p.productName.trim().toLowerCase() === productName.trim().toLowerCase()) return true;
    return false;
  });

  if (batchVariant) {
    return res.json({
      isDuplicate: true,
      matchType: 'different_batch',
      message: 'Another batch/expiry of this product is already tracked. Saving will track this batch separately.',
      existingProduct: batchVariant,
    });
  }

  return res.json({ isDuplicate: false });
});

// 4. Products CRUD
app.get('/api/products', async (req: Request, res: Response) => {
  await runReminderJob();

  const { status, category, search } = req.query as { status?: string; category?: string; search?: string };
  let list = await db.listProducts('1');

  if (status && status !== 'ALL') {
    if (status === 'WITHIN_5_DAYS') {
      list = list.filter((p) => {
        const { daysRemaining } = computeStatusAndDays(p.expiryDate);
        return daysRemaining >= 0 && daysRemaining <= 5 && p.status !== 'CONSUMED' && p.status !== 'DISCARDED';
      });
    } else if (status === 'TODAY') {
      list = list.filter((p) => {
        const { daysRemaining } = computeStatusAndDays(p.expiryDate);
        return daysRemaining === 0 && p.status !== 'CONSUMED' && p.status !== 'DISCARDED';
      });
    } else if (status === 'TOMORROW') {
      list = list.filter((p) => {
        const { daysRemaining } = computeStatusAndDays(p.expiryDate);
        return daysRemaining === 1 && p.status !== 'CONSUMED' && p.status !== 'DISCARDED';
      });
    } else if (status === 'THIS_WEEK') {
      list = list.filter((p) => {
        const { daysRemaining } = computeStatusAndDays(p.expiryDate);
        return daysRemaining >= 0 && daysRemaining <= 7 && p.status !== 'CONSUMED' && p.status !== 'DISCARDED';
      });
    } else if (status === 'ACTIVE') {
      list = list.filter((p) => p.status === 'ACTIVE');
    } else if (status === 'EXPIRED') {
      list = list.filter((p) => p.status === 'EXPIRED');
    } else if (status === 'CONSUMED') {
      list = list.filter((p) => p.status === 'CONSUMED');
    } else if (status === 'DISCARDED') {
      list = list.filter((p) => p.status === 'DISCARDED');
    }
  }

  if (category && category !== 'ALL') {
    list = list.filter((p) => p.category.toLowerCase() === category.toLowerCase());
  }

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      (p) =>
        p.productName.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.barcode.includes(q) ||
        p.batchNumber.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }

  list.sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());

  const enriched = list.map((p) => {
    const calc = computeStatusAndDays(p.expiryDate);
    return {
      ...p,
      daysUntilExpiry: calc.daysRemaining,
      expiryDisplayText: calc.message,
    };
  });

  return res.json({ success: true, count: enriched.length, products: enriched });
});

app.post('/api/products', async (req: Request, res: Response) => {
  const p = req.body;
  if (!p.productName || !String(p.productName).trim() || !isValidIsoDate(p.expiryDate)) {
    return res.status(400).json({
      success: false,
      message: 'Valid product name and expiry date (YYYY-MM-DD) are required.',
    });
  }

  if (p.manufacturingDate && !isValidIsoDate(p.manufacturingDate)) {
    return res.status(400).json({
      success: false,
      message: 'Manufacturing date must be a valid YYYY-MM-DD date.',
    });
  }

  const calc = computeStatusAndDays(p.expiryDate);

  const newProduct = await db.createProduct({
    userId: '1',
    productName: String(p.productName).trim(),
    brand: p.brand ? String(p.brand).trim() : '',
    barcode: p.barcode ? String(p.barcode).trim() : '',
    category: p.category || 'Other',
    packageSize: p.packageSize ? String(p.packageSize).trim() : '1 unit',
    quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
    unit: p.unit || 'pcs',
    batchNumber: p.batchNumber ? String(p.batchNumber).trim() : '',
    manufacturingDate: p.manufacturingDate || null,
    expiryDate: p.expiryDate,
    expiryType: p.expiryType || 'expiry',
    datePrecision: p.datePrecision || 'DAY',
    source: p.source || 'manual',
    notes: p.notes || '',
    status: calc.status,
    confidenceScore: Number(p.confidenceScore ?? 1.0),
    imageUrl: p.imageUrl || '',
  });

  await db.addAuditLog({
    userId: '1',
    action: 'PRODUCT_CREATED',
    entityType: 'PRODUCT',
    entityId: newProduct.id,
    description: `Created tracking for '${newProduct.productName}' (source: ${newProduct.source}) expiring on ${newProduct.expiryDate}.`,
  });

  await runReminderJob();

  return res.status(201).json({ success: true, product: newProduct });
});

app.post('/api/products/:id/increment', async (req: Request, res: Response) => {
  const { id } = req.params;
  const delta = Math.max(1, parseInt(req.body?.delta, 10) || 1);
  const updated = await db.incrementProductQuantity(id, delta);
  if (!updated) {
    return res.status(404).json({ success: false, message: 'Product not found.' });
  }
  await db.addAuditLog({
    userId: '1',
    action: 'PRODUCT_QUANTITY_INCREMENTED',
    entityType: 'PRODUCT',
    entityId: id,
    description: `Incremented '${updated.productName}' quantity by +${delta} (now ${updated.quantity} ${updated.unit}).`,
  });
  return res.json({ success: true, product: updated });
});

app.put('/api/products/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const existing = await db.getProductById(id);
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Product not found.' });
  }

  const update = req.body;
  const targetExpiry = update.expiryDate || existing.expiryDate;
  if (!isValidIsoDate(targetExpiry)) {
    return res.status(400).json({ success: false, message: 'Valid expiry date (YYYY-MM-DD) is required.' });
  }

  const calc = computeStatusAndDays(targetExpiry);
  const isTerminal = existing.status === 'CONSUMED' || existing.status === 'DISCARDED';

  const updated = await db.updateProduct(id, {
    ...update,
    status: update.status || (isTerminal ? existing.status : calc.status),
  });

  if (updated) {
    await db.addAuditLog({
      userId: '1',
      action: 'PRODUCT_UPDATED',
      entityType: 'PRODUCT',
      entityId: id,
      description: `Updated product '${updated.productName}'.`,
    });
  }

  await runReminderJob();
  return res.json({ success: true, product: updated });
});

app.post('/api/products/:id/status', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status } = req.body;

  const product = await db.updateProductStatus(id, status);
  if (!product) {
    return res.status(404).json({ success: false, message: 'Product not found.' });
  }

  await db.addAuditLog({
    userId: '1',
    action: `PRODUCT_${status}`,
    entityType: 'PRODUCT',
    entityId: id,
    description: `Marked '${product.productName}' as ${status}.`,
  });

  return res.json({ success: true, product });
});

app.delete('/api/products/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const removed = await db.deleteProduct(id);
  if (!removed) {
    return res.status(404).json({ success: false, message: 'Product not found.' });
  }

  await db.addAuditLog({
    userId: '1',
    action: 'PRODUCT_DELETED',
    entityType: 'PRODUCT',
    entityId: id,
    description: `Deleted '${removed.productName}' from tracking.`,
  });

  return res.json({ success: true, message: 'Product deleted.' });
});

// 5. Notifications API
app.get('/api/notifications', async (_req: Request, res: Response) => {
  await runReminderJob();
  const notifications = await db.listNotifications('1');
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  return res.json({ success: true, unreadCount, notifications });
});

app.post('/api/notifications/:id/read', async (req: Request, res: Response) => {
  await db.markNotificationRead(req.params.id);
  return res.json({ success: true });
});

app.post('/api/notifications/read-all', async (_req: Request, res: Response) => {
  await db.markAllNotificationsRead('1');
  return res.json({ success: true });
});

// 6. Settings, Users & Audit Logs
app.get('/api/settings', async (_req: Request, res: Response) => {
  const settings = await db.getSettings('1');
  return res.json({ success: true, settings });
});

app.put('/api/settings', async (req: Request, res: Response) => {
  const settings = await db.updateSettings(req.body, '1');
  return res.json({ success: true, settings });
});

app.get('/api/audit-logs', async (_req: Request, res: Response) => {
  const logs = await db.listAuditLogs('1');
  return res.json({ success: true, logs });
});

app.get('/api/users', async (_req: Request, res: Response) => {
  const users = await db.listUsers();
  return res.json({ success: true, users });
});

app.post('/api/seed/reset', async (_req: Request, res: Response) => {
  await db.resetSeedData();
  await runReminderJob();
  return res.json({ success: true, message: 'Seed data reset successfully.' });
});

app.post('/api/local/restore', async (req: Request, res: Response) => {
  const restored = await db.restoreLocalBackup({
    products: req.body?.products,
    notificationSettings: req.body?.notificationSettings,
  });
  if (restored) {
    await runReminderJob();
  }
  return res.json({ success: true, restored });
});

// 7. Mount Vite Middleware for Dev OR Serve Static for Prod
async function startServer() {
  await db.init();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ExpiryBox server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

export default app;
