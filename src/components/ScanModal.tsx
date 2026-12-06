import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Camera,
  ScanLine,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Calendar,
  RefreshCw,
  QrCode,
  Keyboard,
  Plus,
  Info,
} from 'lucide-react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { BarcodeLookupResult, GeminiExtractedData, Product, CATEGORIES } from '../types';

interface ScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveProduct: (productData: any) => Promise<void>;
  onIncrementExisting?: (productId: string) => Promise<void>;
  onViewExistingProduct?: (product: Product) => void;
  onSwitchToManual?: (prefill?: { barcode?: string }) => void;
  existingProducts?: Product[];
}

type ScanMode = 'barcode' | 'oneshot';

type ScanStep =
  | 'barcode_scan'
  | 'oneshot_capture'
  | 'product_identified'
  | 'expiry_capture'
  | 'processing'
  | 'ambiguous_resolve'
  | 'review';

function createZxingReader(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

export const ScanModal: React.FC<ScanModalProps> = ({
  isOpen,
  onClose,
  onSaveProduct,
  onIncrementExisting,
  onViewExistingProduct,
  onSwitchToManual,
  existingProducts = [],
}) => {
  const [scanMode, setScanMode] = useState<ScanMode>('barcode');
  const [step, setStep] = useState<ScanStep>('barcode_scan');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerControlsRef = useRef<IScannerControls | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const scanHandledRef = useRef(false);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  const [barcodeInput, setBarcodeInput] = useState('');
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false);

  const [lookupResult, setLookupResult] = useState<{
    found: boolean;
    codeType: 'barcode' | 'qr_code';
    source?: string;
    message?: string;
    warning?: string;
    productName: string;
    brand: string;
    category: string;
    packageSize: string;
    barcode: string;
    expiryDate?: string | null;
    manufacturingDate?: string | null;
    batchNumber?: string;
    notes?: string;
  } | null>(null);

  const [capturedExpiryImage, setCapturedExpiryImage] = useState<string | null>(null);
  const [processingStatus, setProcessingStatus] = useState('Extracting expiry date, MFG date & batch number with Gemini OCR...');
  const [ocrRawMeta, setOcrRawMeta] = useState<{
    rawExpiryText?: string;
    rawMfgText?: string;
    rawBatchText?: string;
    missingExpiry?: boolean;
  }>({});

  const [ambiguousChoices, setAmbiguousChoices] = useState<string[]>([]);

  const [reviewData, setReviewData] = useState({
    productName: '',
    brand: '',
    barcode: '',
    category: 'Food',
    packageSize: '1 unit',
    quantity: 1,
    unit: 'pcs',
    expiryDate: '',
    expiryType: 'expiry' as 'expiry' | 'use_by' | 'best_before' | 'unknown',
    datePrecision: 'DAY' as 'DAY' | 'MONTH' | 'YEAR',
    batchNumber: '',
    manufacturingDate: '',
    notes: '',
    source: 'combined' as Product['source'],
    confidenceScore: 0.95,
  });

  const [duplicateWarning, setDuplicateWarning] = useState<{
    isDuplicate: boolean;
    matchType?: 'exact' | 'different_batch';
    message?: string;
    existingProduct?: Product;
  }>({ isDuplicate: false });

  const [saving, setSaving] = useState(false);

  const stopAllCameraStreams = useCallback(() => {
    if (scannerControlsRef.current) {
      try {
        scannerControlsRef.current.stop();
      } catch {
        // ignore
      }
      scannerControlsRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Reset modal state whenever opened
  useEffect(() => {
    if (isOpen) {
      scanHandledRef.current = false;
      setScanMode('barcode');
      setStep('barcode_scan');
      setBarcodeInput('');
      setLookupResult(null);
      setCapturedExpiryImage(null);
      setCameraError(null);
      setScanError(null);
      setOcrError(null);
      setSaveError(null);
      setOcrRawMeta({});
      setDuplicateWarning({ isDuplicate: false });
    } else {
      stopAllCameraStreams();
    }
  }, [isOpen, stopAllCameraStreams]);

  const handleClose = () => {
    stopAllCameraStreams();
    onClose();
  };

  // Enumerate cameras when modal is open
  useEffect(() => {
    if (!isOpen) return;
    BrowserMultiFormatReader.listVideoInputDevices()
      .then((devices) => {
        setVideoDevices(devices);
        if (devices.length > 0 && !selectedDeviceId) {
          const rear = devices.find((d) => /back|rear|environment/i.test(d.label));
          setSelectedDeviceId((rear || devices[0]).deviceId);
        }
      })
      .catch(() => {
        // Ignore device enumeration errors; getUserMedia will surface permission error if needed
      });
  }, [isOpen, selectedDeviceId]);

  const runDuplicateCheck = useCallback(
    async (payload: { barcode?: string; productName?: string; batchNumber?: string; expiryDate?: string }) => {
      if (!payload.barcode && !payload.productName) {
        setDuplicateWarning({ isDuplicate: false });
        return;
      }
      try {
        const dupRes = await fetch('/api/products/check-duplicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (dupRes.ok) {
          const dupData = await dupRes.json();
          setDuplicateWarning(dupData.isDuplicate ? dupData : { isDuplicate: false });
          return;
        }
      } catch {
        // fallback to local IndexedDB/state duplicate check when offline
      }

      const active = existingProducts.filter((p) => p.status !== 'CONSUMED' && p.status !== 'DISCARDED');
      const exactMatch = active.find((p) => {
        if (payload.barcode && p.barcode && payload.barcode.trim() === p.barcode.trim()) {
          if (payload.expiryDate && p.expiryDate === payload.expiryDate) return true;
          if (payload.batchNumber && p.batchNumber && payload.batchNumber.trim().toLowerCase() === p.batchNumber.trim().toLowerCase()) return true;
          if (!payload.expiryDate && !payload.batchNumber) return true;
        }
        if (
          payload.productName &&
          payload.expiryDate &&
          p.productName.trim().toLowerCase() === payload.productName.trim().toLowerCase() &&
          p.expiryDate === payload.expiryDate
        ) {
          return true;
        }
        return false;
      });

      if (exactMatch) {
        setDuplicateWarning({
          isDuplicate: true,
          matchType: 'exact',
          message: 'An identical active item with this barcode/expiry is already tracked.',
          existingProduct: exactMatch,
        });
        return;
      }

      const batchVariant = active.find((p) => {
        if (payload.barcode && p.barcode && payload.barcode.trim() === p.barcode.trim()) return true;
        if (payload.productName && p.productName.trim().toLowerCase() === payload.productName.trim().toLowerCase()) return true;
        return false;
      });

      if (batchVariant) {
        setDuplicateWarning({
          isDuplicate: true,
          matchType: 'different_batch',
          message: 'Another batch/expiry of this product is already tracked. Saving will track this batch separately.',
          existingProduct: batchVariant,
        });
      } else {
        setDuplicateWarning({ isDuplicate: false });
      }
    },
    [existingProducts]
  );

  // Re-run duplicate check on review field updates
  useEffect(() => {
    if (step !== 'review') return;
    const timer = setTimeout(() => {
      runDuplicateCheck({
        barcode: reviewData.barcode,
        productName: reviewData.productName,
        batchNumber: reviewData.batchNumber,
        expiryDate: reviewData.expiryDate,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [step, reviewData.barcode, reviewData.productName, reviewData.batchNumber, reviewData.expiryDate, runDuplicateCheck]);

  // Handle detected barcode or QR code
  const handleBarcodeDetected = useCallback(
    async (rawCode: string, formatName = '') => {
      const trimmed = rawCode.trim();
      if (!trimmed) {
        setScanError('Scanned code was empty. Please try scanning again.');
        return;
      }

      setScanError(null);
      setBarcodeInput(trimmed);
      setIsLookingUpBarcode(true);
      stopAllCameraStreams();

      try {
        const res = await fetch('/api/scan/barcode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ barcode: trimmed, format: formatName }),
        });

        const data: BarcodeLookupResult = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Invalid barcode or QR code.');
        }

        setLookupResult({
          found: Boolean(data.found),
          codeType: data.codeType || 'barcode',
          source: data.source,
          message: data.message,
          warning: data.warning,
          productName: data.data?.productName || '',
          brand: data.data?.brand || '',
          category: data.data?.category || 'Food',
          packageSize: data.data?.packageSize || '1 unit',
          barcode: data.data?.barcode || trimmed,
          expiryDate: data.data?.expiryDate || null,
          manufacturingDate: data.data?.manufacturingDate || null,
          batchNumber: data.data?.batchNumber || '',
          notes: data.data?.notes || '',
        });

        setStep('product_identified');
      } catch (err: any) {
        scanHandledRef.current = false;
        setScanError(err?.message || 'Failed to look up scanned code.');
      } finally {
        setIsLookingUpBarcode(false);
      }
    },
    [stopAllCameraStreams]
  );

  // Start live barcode/QR camera scanning when on barcode_scan
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    const startBarcodeScanner = async () => {
      stopAllCameraStreams();
      setCameraError(null);
      scanHandledRef.current = false;

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API is unavailable in this browser context. Upload a photo or enter the code manually.');
        return;
      }

      try {
        const reader = createZxingReader();
        const videoEl = videoRef.current;
        if (!videoEl || cancelled) return;

        const constraints: MediaStreamConstraints = {
          video: selectedDeviceId
            ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        };

        const controls = await reader.decodeFromConstraints(constraints, videoEl, (result, err) => {
          if (cancelled || scanHandledRef.current) return;
          if (result) {
            const text = result.getText();
            const fmt = BarcodeFormat[result.getBarcodeFormat()] || '';
            if (text && text.trim()) {
              scanHandledRef.current = true;
              handleBarcodeDetected(text, fmt);
            }
          } else if (err && err.name !== 'NotFoundException' && err.name !== 'ChecksumException' && err.name !== 'FormatException') {
            // Ignore per-frame NotFoundException; log unexpected decode errors
          }
        });

        if (cancelled) {
          controls.stop();
        } else {
          scannerControlsRef.current = controls;
        }
      } catch (err: any) {
        if (!cancelled) {
          setCameraError(
            err?.name === 'NotAllowedError'
              ? 'Camera permission denied. Allow camera access, upload an image, or enter the barcode manually.'
              : 'Camera unavailable. You can upload an image or enter the barcode/QR manually.'
          );
        }
      }
    };

    const startPlainCamera = async () => {
      stopAllCameraStreams();
      setCameraError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable. Please upload a label image instead.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: selectedDeviceId
            ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err: any) {
        if (!cancelled) {
          setCameraError(
            err?.name === 'NotAllowedError'
              ? 'Camera permission denied. Please upload a packaging photo or enter dates manually.'
              : 'Camera access unavailable. You can upload an image or enter details manually.'
          );
        }
      }
    };

    if (step === 'barcode_scan') {
      startBarcodeScanner();
    } else if (step === 'oneshot_capture' || step === 'expiry_capture') {
      startPlainCamera();
    } else {
      stopAllCameraStreams();
    }

    return () => {
      cancelled = true;
      stopAllCameraStreams();
    };
  }, [isOpen, step, selectedDeviceId, handleBarcodeDetected, stopAllCameraStreams]);

  const capturePhotoFromVideo = (): string | null => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  };

  // Upload Barcode / QR Image and decode locally with ZXing
  const handleBarcodeImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setScanError('Please upload a valid image file (PNG, JPG, WebP).');
      return;
    }

    setScanError(null);
    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = createZxingReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      const text = result.getText();
      const fmt = BarcodeFormat[result.getBarcodeFormat()] || '';
      if (!text || !text.trim()) {
        throw new Error('Empty code');
      }
      await handleBarcodeDetected(text, fmt);
    } catch {
      setScanError('No barcode or QR code detected in that image. Try a clearer photo or enter the code manually.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  // Capture or upload packaging label image for Gemini OCR
  const handleTakeExpiryPhoto = async () => {
    const photoDataUrl = capturePhotoFromVideo();
    if (!photoDataUrl) {
      setCameraError('Camera stream is not ready yet. Please wait a moment or upload a photo.');
      return;
    }
    setCapturedExpiryImage(photoDataUrl);
    stopAllCameraStreams();
    await analyzeExpiryImageWithGemini(photoDataUrl, 'camera');
  };

  const handleExpiryFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setOcrError('Please upload a valid image file (PNG, JPG, WebP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      setCapturedExpiryImage(dataUrl);
      stopAllCameraStreams();
      await analyzeExpiryImageWithGemini(dataUrl, 'uploaded_image');
    };
    reader.readAsDataURL(file);
  };

  const analyzeExpiryImageWithGemini = async (
    imageBase64: string,
    captureSource: 'camera' | 'uploaded_image'
  ) => {
    setOcrError(null);
    setStep('processing');
    setProcessingStatus('Extracting expiry date, manufacturing date & batch code with Gemini OCR...');

    try {
      const res = await fetch('/api/scan/analyze-expiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          barcode: lookupResult?.barcode || barcodeInput || '',
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.message || 'Gemini OCR could not analyze the packaging image.');
      }

      const extracted: GeminiExtractedData = json.data;
      setOcrRawMeta({
        rawExpiryText: extracted.rawExpiryText,
        rawMfgText: extracted.rawMfgText,
        rawBatchText: extracted.rawBatchText,
        missingExpiry: !extracted.expiryDate,
      });

      const resolvedSource: Product['source'] = lookupResult?.barcode ? 'combined' : captureSource;

      if (extracted.isAmbiguousDate && extracted.ambiguousOptions && extracted.ambiguousOptions.length >= 2) {
        setAmbiguousChoices(extracted.ambiguousOptions);
        setReviewData({
          productName: lookupResult?.productName || extracted.productName || '',
          brand: lookupResult?.brand || extracted.brand || '',
          barcode: lookupResult?.barcode || extracted.barcode || barcodeInput || '',
          category: lookupResult?.category || extracted.category || 'Food',
          packageSize: lookupResult?.packageSize || extracted.packageSize || '1 unit',
          quantity: 1,
          unit: 'pcs',
          expiryDate: '',
          expiryType: extracted.expiryType || 'expiry',
          datePrecision: extracted.datePrecision || 'DAY',
          batchNumber: extracted.batchNumber || lookupResult?.batchNumber || '',
          manufacturingDate: extracted.manufacturingDate || lookupResult?.manufacturingDate || '',
          notes: extracted.notes || lookupResult?.notes || '',
          source: resolvedSource,
          confidenceScore: extracted.confidence?.expiryDate || 0.85,
        });
        setStep('ambiguous_resolve');
        return;
      }

      populateReview(extracted, resolvedSource);
    } catch (err: any) {
      setOcrError(err?.message || 'Gemini OCR failed. You can retry or enter the dates manually.');
      setOcrRawMeta({ missingExpiry: true });
      populateReview(
        {
          productName: lookupResult?.productName || '',
          brand: lookupResult?.brand || '',
          barcode: lookupResult?.barcode || barcodeInput || '',
          category: lookupResult?.category || 'Food',
          packageSize: lookupResult?.packageSize || '1 unit',
          expiryDate: lookupResult?.expiryDate || null,
          manufacturingDate: lookupResult?.manufacturingDate || null,
          batchNumber: lookupResult?.batchNumber || '',
          expiryType: 'expiry',
          datePrecision: 'DAY',
          isAmbiguousDate: false,
          ambiguousOptions: [],
          confidence: { productName: lookupResult?.productName ? 0.9 : 0, expiryDate: 0, batchNumber: 0 },
          notes: lookupResult?.notes || '',
        },
        lookupResult?.barcode ? 'combined' : captureSource
      );
    }
  };

  const populateReview = async (
    extracted: Partial<GeminiExtractedData>,
    sourceOverride?: Product['source']
  ) => {
    const expiryDateVal = extracted.expiryDate || lookupResult?.expiryDate || '';
    const mfgDateVal = extracted.manufacturingDate || lookupResult?.manufacturingDate || '';
    const finalReview = {
      productName: (lookupResult?.productName || extracted.productName || '').trim(),
      brand: (lookupResult?.brand || extracted.brand || '').trim(),
      barcode: (lookupResult?.barcode || extracted.barcode || barcodeInput || '').trim(),
      category: lookupResult?.category || extracted.category || 'Food',
      packageSize: lookupResult?.packageSize || extracted.packageSize || '1 unit',
      quantity: 1,
      unit: 'pcs',
      expiryDate: expiryDateVal,
      expiryType: (extracted.expiryType as any) || 'expiry',
      datePrecision: (extracted.datePrecision as any) || 'DAY',
      batchNumber: (extracted.batchNumber || lookupResult?.batchNumber || '').trim(),
      manufacturingDate: mfgDateVal,
      notes: (extracted.notes || lookupResult?.notes || '').trim(),
      source: sourceOverride || (lookupResult?.barcode ? 'combined' : 'camera'),
      confidenceScore: extracted.confidence?.expiryDate ?? (expiryDateVal ? 0.9 : 0.4),
    };

    setReviewData(finalReview);
    setSaveError(null);
    await runDuplicateCheck({
      barcode: finalReview.barcode,
      productName: finalReview.productName,
      batchNumber: finalReview.batchNumber,
      expiryDate: finalReview.expiryDate,
    });
    setStep('review');
  };

  const dateValidationWarning = (() => {
    if (reviewData.manufacturingDate && reviewData.expiryDate && reviewData.manufacturingDate > reviewData.expiryDate) {
      return 'Manufacturing date is after the expiry date. Please verify both dates.';
    }
    if (reviewData.expiryDate) {
      const todayStr = new Date().toISOString().split('T')[0];
      if (reviewData.expiryDate < todayStr) {
        return 'This expiry date is already in the past. Verify before saving.';
      }
    }
    return null;
  })();

  const handleConfirmAndSave = async () => {
    if (!reviewData.productName.trim() || !reviewData.expiryDate) {
      setSaveError('Product Name and Expiry Date are required before saving.');
      return;
    }
    if (reviewData.manufacturingDate && reviewData.manufacturingDate > reviewData.expiryDate) {
      setSaveError('Manufacturing date cannot be later than expiry date.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      await onSaveProduct({
        ...reviewData,
        manufacturingDate: reviewData.manufacturingDate || null,
        imageUrl: capturedExpiryImage || '',
      });
      handleClose();
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save product to database.');
    } finally {
      setSaving(false);
    }
  };

  const handleIncrementDuplicate = async () => {
    if (!duplicateWarning.existingProduct || !onIncrementExisting) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onIncrementExisting(duplicateWarning.existingProduct.id);
      handleClose();
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to update existing product quantity.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400">
              {step === 'barcode_scan' ? <QrCode className="w-5 h-5" /> : <ScanLine className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="font-bold text-zinc-900 dark:text-zinc-100 text-base">
                {step === 'barcode_scan' && 'Scan Product Barcode or QR Code'}
                {step === 'oneshot_capture' && '1-Snap Label OCR (Gemini AI)'}
                {step === 'product_identified' &&
                  (lookupResult?.found ? 'Product Identified' : 'Unrecognized Code — Enter Details')}
                {step === 'expiry_capture' && 'Scan Expiry, MFG Date & Batch'}
                {step === 'processing' && 'Reading Packaging with Gemini OCR...'}
                {step === 'ambiguous_resolve' && 'Verify Ambiguous Date Format'}
                {step === 'review' && 'Verify Details Before Saving'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {step === 'barcode_scan' && 'Supports EAN-13, EAN-8, UPC-A/E, Code-128 & QR codes'}
                {step === 'oneshot_capture' && 'Capture product package & printed dates in one shot'}
                {step === 'product_identified' &&
                  (lookupResult?.found
                    ? 'Confirm product info, then scan physical expiry & batch label'
                    : 'Enter product metadata manually or scan the package label')}
                {step === 'expiry_capture' && 'Point camera at printed EXP, MFG, and LOT/Batch stamps'}
                {step === 'review' && 'Check extracted fields and edit anything before saving to database'}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-2 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scan Mode Switcher Tabs */}
        {(step === 'barcode_scan' || step === 'oneshot_capture') && (
          <div className="px-5 pt-3 flex items-center space-x-2 border-b border-zinc-100 dark:border-zinc-800/80 pb-3">
            <button
              onClick={() => {
                setScanMode('barcode');
                setStep('barcode_scan');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center space-x-1.5 cursor-pointer ${
                scanMode === 'barcode'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Barcode / QR</span>
            </button>

            <button
              onClick={() => {
                setScanMode('oneshot');
                setStep('oneshot_capture');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center space-x-1.5 cursor-pointer ${
                scanMode === 'oneshot'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>1-Snap OCR</span>
            </button>

            <button
              onClick={() => {
                stopAllCameraStreams();
                if (onSwitchToManual) {
                  onSwitchToManual();
                } else {
                  populateReview({ productName: '', expiryDate: null }, 'manual');
                }
              }}
              className="py-2 px-3 rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors flex items-center space-x-1 cursor-pointer"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>Manual</span>
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* STEP 1: BARCODE / QR CAMERA SCANNER */}
          {step === 'barcode_scan' && (
            <div className="space-y-4">
              {videoDevices.length > 1 && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400 font-medium">Camera:</span>
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => setSelectedDeviceId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 max-w-xs"
                  >
                    {videoDevices.map((dev, idx) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Camera Viewfinder */}
              <div className="relative aspect-4/3 w-full bg-black rounded-2xl overflow-hidden shadow-inner flex items-center justify-center">
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />

                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                  <div className="w-64 h-40 border-2 border-emerald-400/90 rounded-xl flex flex-col items-center justify-center bg-emerald-500/5 relative shadow-lg">
                    <span className="text-[11px] font-bold tracking-widest text-emerald-300 uppercase bg-black/70 px-3 py-1 rounded-full mb-2">
                      ALIGN BARCODE OR QR CODE
                    </span>
                    <div className="w-48 h-0.5 bg-emerald-400 animate-pulse shadow-sm" />
                  </div>
                </div>

                {isLookingUpBarcode && (
                  <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center space-y-2 text-white">
                    <div className="w-8 h-8 border-3 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                    <span className="text-xs font-semibold">Looking up product database...</span>
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs flex items-start space-x-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
              )}

              {scanError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start space-x-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{scanError}</span>
                </div>
              )}

              {/* Manual Barcode / QR Input & Lookup */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && barcodeInput.trim()) {
                        handleBarcodeDetected(barcodeInput.trim());
                      }
                    }}
                    placeholder="Or type/paste barcode or QR payload (e.g. 3017620422003)..."
                    className="flex-1 px-3 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    onClick={() => {
                      if (barcodeInput.trim()) {
                        handleBarcodeDetected(barcodeInput.trim());
                      } else {
                        setScanError('Enter a barcode or QR value first.');
                      }
                    }}
                    disabled={isLookingUpBarcode}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
                  >
                    Lookup
                  </button>
                </div>

                <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 pt-1">
                  <label className="inline-flex items-center space-x-1.5 cursor-pointer hover:text-emerald-600 dark:hover:text-emerald-400 font-medium">
                    <Upload className="w-4 h-4" />
                    <span>Upload Barcode / QR Image</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleBarcodeImageUpload} />
                  </label>

                  <button
                    onClick={() => {
                      setLookupResult(null);
                      setStep('expiry_capture');
                    }}
                    className="hover:underline text-zinc-600 dark:text-zinc-300 font-medium cursor-pointer"
                  >
                    Skip to Label OCR →
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 1-SNAP SMART SCAN */}
          {step === 'oneshot_capture' && (
            <div className="space-y-4 text-center">
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-left flex items-start space-x-2 text-xs text-emerald-950 dark:text-emerald-200">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <strong>Gemini Vision OCR:</strong> Photograph the product label showing its name and printed{' '}
                  <strong>EXP / MFG / Batch</strong> codes to extract all details automatically.
                </div>
              </div>

              <div className="relative aspect-4/3 w-full bg-black rounded-2xl overflow-hidden shadow-inner flex items-center justify-center">
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-4">
                  <div className="w-full max-w-xs h-48 border-2 border-dashed border-emerald-400 rounded-2xl flex flex-col items-center justify-center bg-emerald-500/10 p-3 shadow-lg">
                    <span className="text-[11px] font-bold tracking-wider text-emerald-300 uppercase bg-black/70 px-3 py-1 rounded-full mb-1">
                      PRODUCT + EXPIRY / MFG STAMP
                    </span>
                    <p className="text-[10px] text-zinc-200 text-center">
                      Ensure printed expiry date & batch code are sharp
                    </p>
                  </div>
                </div>
              </div>

              {cameraError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs flex items-center space-x-2 text-left">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{cameraError}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                <button
                  onClick={handleTakeExpiryPhoto}
                  className="flex-1 py-3.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span>Snap & Analyze Label</span>
                </button>

                <label className="py-3.5 px-4 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold text-xs flex items-center justify-center space-x-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Upload Photo</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleExpiryFileUpload} />
                </label>
              </div>
            </div>
          )}

          {/* STEP 2: PRODUCT IDENTIFIED OR UNRECOGNIZED */}
          {step === 'product_identified' && lookupResult && (
            <div className="space-y-4">
              {lookupResult.warning && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start space-x-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{lookupResult.warning}</span>
                </div>
              )}

              {lookupResult.found ? (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        {lookupResult.codeType === 'qr_code'
                          ? 'Product Identified from QR Code'
                          : 'Product Identified from Barcode'}
                      </span>
                    </div>
                    {lookupResult.source && (
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-emerald-200/70 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-200">
                        {lookupResult.source.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                      {lookupResult.productName}
                    </h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                      {lookupResult.brand ? `Brand: ${lookupResult.brand} • ` : ''}
                      Category: {lookupResult.category} • Size: {lookupResult.packageSize} • Code:{' '}
                      <span className="font-mono">{lookupResult.barcode}</span>
                    </p>
                  </div>
                  {(lookupResult.expiryDate || lookupResult.batchNumber || lookupResult.manufacturingDate) && (
                    <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-800/60 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap gap-3">
                      {lookupResult.expiryDate && <span>EXP: <strong>{lookupResult.expiryDate}</strong></span>}
                      {lookupResult.manufacturingDate && <span>MFG: <strong>{lookupResult.manufacturingDate}</strong></span>}
                      {lookupResult.batchNumber && <span>Batch: <strong className="font-mono">{lookupResult.batchNumber}</strong></span>}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
                  <div className="flex items-start space-x-2 text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-xs">
                      <strong className="block font-bold text-sm">Unrecognized Barcode / QR Code</strong>
                      <span>{lookupResult.message}</span>
                      <div className="mt-1 font-mono text-[11px] text-amber-800 dark:text-amber-300">
                        Code: {lookupResult.barcode}
                      </div>
                    </div>
                  </div>

                  {/* Manual product metadata fields when unrecognized (Requirement 6) */}
                  <div className="space-y-2.5 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        Product Name *
                      </label>
                      <input
                        type="text"
                        value={lookupResult.productName}
                        onChange={(e) => setLookupResult({ ...lookupResult, productName: e.target.value })}
                        placeholder="Enter product name manually..."
                        className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Brand</label>
                        <input
                          type="text"
                          value={lookupResult.brand}
                          onChange={(e) => setLookupResult({ ...lookupResult, brand: e.target.value })}
                          placeholder="Brand"
                          className="w-full px-2.5 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Category</label>
                        <select
                          value={lookupResult.category}
                          onChange={(e) => setLookupResult({ ...lookupResult, category: e.target.value })}
                          className="w-full px-2 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Size</label>
                        <input
                          type="text"
                          value={lookupResult.packageSize}
                          onChange={(e) => setLookupResult({ ...lookupResult, packageSize: e.target.value })}
                          placeholder="500g"
                          className="w-full px-2.5 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Next step: Scan Expiry, Manufacturing Date & Batch with Gemini OCR */}
              <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">
                    {lookupResult.expiryDate
                      ? 'Verify or scan physical label dates'
                      : 'Scan printed Expiry, MFG Date & Batch Number'}
                  </h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto mt-1">
                    Use Gemini OCR to extract the package-specific expiry date, manufacturing date, and batch/lot code.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    onClick={() => setStep('expiry_capture')}
                    className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center space-x-2 shadow-md shadow-emerald-600/25 transition-all cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Label with Gemini OCR</span>
                  </button>
                  <label className="flex-1 py-3 px-4 rounded-xl bg-zinc-200 dark:bg-zinc-700 hover:bg-zinc-300 dark:hover:bg-zinc-600 text-zinc-800 dark:text-zinc-200 font-semibold text-xs flex items-center justify-center space-x-2 transition-colors cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>Upload Label Photo</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleExpiryFileUpload} />
                  </label>
                </div>

                <div className="flex items-center justify-between pt-2 text-xs">
                  <button
                    onClick={() => {
                      setLookupResult(null);
                      setStep('barcode_scan');
                    }}
                    className="text-zinc-500 dark:text-zinc-400 hover:underline cursor-pointer"
                  >
                    ← Rescan Barcode / QR
                  </button>

                  <button
                    onClick={() => {
                      populateReview(
                        {
                          productName: lookupResult.productName,
                          brand: lookupResult.brand,
                          barcode: lookupResult.barcode,
                          category: lookupResult.category,
                          packageSize: lookupResult.packageSize,
                          expiryDate: lookupResult.expiryDate || null,
                          manufacturingDate: lookupResult.manufacturingDate || null,
                          batchNumber: lookupResult.batchNumber || '',
                          notes: lookupResult.notes || '',
                        },
                        lookupResult.found ? 'barcode' : 'manual'
                      );
                    }}
                    className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Enter Dates Manually →
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: EXPIRY / MFG / BATCH IMAGE CAPTURE */}
          {step === 'expiry_capture' && (
            <div className="space-y-4 text-center">
              <div className="relative aspect-4/3 w-full bg-black rounded-2xl overflow-hidden shadow-inner flex items-center justify-center">
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                  <div className="w-72 h-40 border-2 border-dashed border-amber-400 rounded-xl flex flex-col items-center justify-center bg-amber-500/10 p-2 shadow-lg">
                    <span className="text-[11px] font-bold tracking-wider text-amber-300 uppercase bg-black/70 px-2.5 py-0.5 rounded-full mb-1">
                      ALIGN EXP / MFG / BATCH STAMP
                    </span>
                    <p className="text-[10px] text-zinc-200 text-center">
                      Gemini OCR reads expiry date, manufacturing date & batch code
                    </p>
                  </div>
                </div>
              </div>

              {cameraError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs flex items-center space-x-2 text-left">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{cameraError}</span>
                </div>
              )}

              <div className="flex items-center justify-center space-x-3">
                <button
                  onClick={handleTakeExpiryPhoto}
                  className="flex-1 py-3 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span>Capture Label for OCR</span>
                </button>

                <label className="py-3 px-4 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-medium text-sm flex items-center space-x-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Upload</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleExpiryFileUpload} />
                </label>
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 pt-1">
                <button
                  onClick={() => setStep(lookupResult ? 'product_identified' : 'barcode_scan')}
                  className="hover:underline cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  onClick={() =>
                    populateReview(
                      {
                        productName: lookupResult?.productName || '',
                        brand: lookupResult?.brand || '',
                        barcode: lookupResult?.barcode || barcodeInput || '',
                        category: lookupResult?.category || 'Food',
                        packageSize: lookupResult?.packageSize || '1 unit',
                      },
                      lookupResult?.found ? 'barcode' : 'manual'
                    )
                  }
                  className="hover:underline font-medium cursor-pointer"
                >
                  Enter dates manually instead →
                </button>
              </div>
            </div>
          )}

          {/* STEP: PROCESSING */}
          {step === 'processing' && (
            <div className="py-12 px-4 text-center space-y-6">
              <div className="relative w-16 h-16 mx-auto">
                <div className="absolute inset-0 rounded-full border-4 border-emerald-200 dark:border-emerald-950" />
                <div className="absolute inset-0 rounded-full border-4 border-emerald-500 border-t-transparent animate-spin" />
                <Sparkles className="w-6 h-6 text-emerald-500 absolute inset-0 m-auto" />
              </div>

              <div className="space-y-2">
                <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">Running Gemini OCR...</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto">{processingStatus}</p>
              </div>
            </div>
          )}

          {/* STEP: AMBIGUOUS DATE RESOLVER */}
          {step === 'ambiguous_resolve' && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-4">
              <div className="flex items-start space-x-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">
                    Which expiry date is printed on the package?
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                    {ocrRawMeta.rawExpiryText ? `Printed text "${ocrRawMeta.rawExpiryText}"` : 'The printed date'} could be
                    interpreted in two formats (DD/MM vs MM/DD). Choose the intended date:
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                {ambiguousChoices.map((choice) => (
                  <button
                    key={choice}
                    onClick={() => {
                      setReviewData((prev) => ({ ...prev, expiryDate: choice }));
                      setOcrRawMeta((m) => ({ ...m, missingExpiry: false }));
                      setStep('review');
                    }}
                    className="p-3 rounded-xl bg-white dark:bg-zinc-800 border-2 border-amber-300 dark:border-amber-700 hover:border-amber-500 text-center font-bold text-sm text-zinc-900 dark:text-zinc-100 shadow-sm transition-all cursor-pointer"
                  >
                    {choice}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* STEP 4: USER VERIFICATION & REVIEW SCREEN (Requirement 5) */}
          {step === 'review' && (
            <div className="space-y-4">
              {ocrError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start justify-between gap-2">
                  <div className="flex items-start space-x-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{ocrError}</span>
                  </div>
                  <button
                    onClick={() => setStep('expiry_capture')}
                    className="shrink-0 font-bold underline flex items-center space-x-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry OCR</span>
                  </button>
                </div>
              )}

              {ocrRawMeta.missingExpiry && !reviewData.expiryDate && !ocrError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start justify-between gap-2">
                  <div className="flex items-start space-x-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Expiry date was not clearly visible in the scan. Please enter the expiry date below or rescan the
                      stamp.
                    </span>
                  </div>
                  <button
                    onClick={() => setStep('expiry_capture')}
                    className="shrink-0 font-bold underline cursor-pointer"
                  >
                    Rescan
                  </button>
                </div>
              )}

              {/* Duplicate Product Detection */}
              {duplicateWarning.isDuplicate && duplicateWarning.existingProduct && (
                <div
                  className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                    duplicateWarning.matchType === 'exact'
                      ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                      : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                  }`}
                >
                  <div className="flex items-start space-x-2">
                    {duplicateWarning.matchType === 'exact' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <strong className="block font-bold">
                        {duplicateWarning.matchType === 'exact'
                          ? 'Duplicate Product Detected'
                          : 'Batch Variant Notice'}
                      </strong>
                      <span>
                        {duplicateWarning.message} ({duplicateWarning.existingProduct.productName} • Exp{' '}
                        {duplicateWarning.existingProduct.expiryDate}
                        {duplicateWarning.existingProduct.batchNumber
                          ? ` • Batch ${duplicateWarning.existingProduct.batchNumber}`
                          : ''}
                        )
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    {duplicateWarning.matchType === 'exact' && onIncrementExisting && (
                      <button
                        type="button"
                        onClick={handleIncrementDuplicate}
                        disabled={saving}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] flex items-center space-x-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add +1 to Existing ({duplicateWarning.existingProduct.quantity})</span>
                      </button>
                    )}
                    {onViewExistingProduct && (
                      <button
                        type="button"
                        onClick={() => {
                          handleClose();
                          onViewExistingProduct(duplicateWarning.existingProduct!);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 font-semibold text-[11px] cursor-pointer"
                      >
                        View Existing
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Confidence & OCR Raw Read */}
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Verify Extracted Information
                </span>
                {reviewData.expiryDate && reviewData.confidenceScore >= 0.75 ? (
                  <span className="inline-flex items-center space-x-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{Math.round(reviewData.confidenceScore * 100)}% OCR Confidence</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center space-x-1 text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-100 dark:bg-amber-950 px-2 py-0.5 rounded-full">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Needs verification</span>
                  </span>
                )}
              </div>

              {(ocrRawMeta.rawExpiryText || ocrRawMeta.rawMfgText || ocrRawMeta.rawBatchText) && (
                <div className="p-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 text-[11px] font-mono text-zinc-600 dark:text-zinc-300 flex flex-wrap gap-x-4 gap-y-1">
                  {ocrRawMeta.rawExpiryText && <span>OCR EXP: "{ocrRawMeta.rawExpiryText}"</span>}
                  {ocrRawMeta.rawMfgText && <span>OCR MFG: "{ocrRawMeta.rawMfgText}"</span>}
                  {ocrRawMeta.rawBatchText && <span>OCR BATCH: "{ocrRawMeta.rawBatchText}"</span>}
                </div>
              )}

              {/* Verification Form */}
              <div className="space-y-3 bg-zinc-50 dark:bg-zinc-800/40 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-700/60">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    value={reviewData.productName}
                    onChange={(e) => setReviewData({ ...reviewData, productName: e.target.value })}
                    placeholder="Enter product name..."
                    required
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-semibold text-zinc-900 dark:text-zinc-100 focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Brand</label>
                    <input
                      type="text"
                      value={reviewData.brand}
                      onChange={(e) => setReviewData({ ...reviewData, brand: e.target.value })}
                      placeholder="e.g. Horizon Organic"
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Barcode / QR
                    </label>
                    <input
                      type="text"
                      value={reviewData.barcode}
                      onChange={(e) => setReviewData({ ...reviewData, barcode: e.target.value })}
                      placeholder="e.g. 025293600270"
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                {/* Dates & Batch Extraction Verification Box */}
                <div className="space-y-3 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-800/40">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-200 mb-1">
                        Expiry Date *
                      </label>
                      <input
                        type="date"
                        value={reviewData.expiryDate}
                        onChange={(e) => setReviewData({ ...reviewData, expiryDate: e.target.value })}
                        required
                        className={`w-full px-3 py-2 rounded-xl border bg-white dark:bg-zinc-900 text-sm font-bold focus:ring-2 focus:ring-emerald-500 ${
                          !reviewData.expiryDate
                            ? 'border-amber-400 text-amber-900 dark:text-amber-200'
                            : 'border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-200 mb-1">
                        Expiry Type
                      </label>
                      <select
                        value={reviewData.expiryType}
                        onChange={(e) => setReviewData({ ...reviewData, expiryType: e.target.value as any })}
                        className="w-full px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-zinc-100"
                      >
                        <option value="expiry">Expiry (EXP)</option>
                        <option value="use_by">Use By</option>
                        <option value="best_before">Best Before (BB)</option>
                        <option value="unknown">Unknown</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-emerald-900/90 dark:text-emerald-200/90 mb-1">
                        Manufacturing Date
                      </label>
                      <input
                        type="date"
                        value={reviewData.manufacturingDate}
                        onChange={(e) => setReviewData({ ...reviewData, manufacturingDate: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-emerald-900/90 dark:text-emerald-200/90 mb-1">
                        Batch / Lot #
                      </label>
                      <input
                        type="text"
                        value={reviewData.batchNumber}
                        onChange={(e) => setReviewData({ ...reviewData, batchNumber: e.target.value })}
                        placeholder="e.g. LOT-B24091"
                        className="w-full px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-zinc-900 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  </div>
                </div>

                {dateValidationWarning && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center space-x-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{dateValidationWarning}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Category</label>
                    <select
                      value={reviewData.category}
                      onChange={(e) => setReviewData({ ...reviewData, category: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Package Size
                    </label>
                    <input
                      type="text"
                      value={reviewData.packageSize}
                      onChange={(e) => setReviewData({ ...reviewData, packageSize: e.target.value })}
                      placeholder="500 ml"
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Quantity</label>
                    <input
                      type="number"
                      min="1"
                      value={reviewData.quantity}
                      onChange={(e) =>
                        setReviewData({ ...reviewData, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Unit</label>
                    <input
                      type="text"
                      value={reviewData.unit}
                      onChange={(e) => setReviewData({ ...reviewData, unit: e.target.value })}
                      placeholder="pcs / bottles"
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={reviewData.notes}
                    onChange={(e) => setReviewData({ ...reviewData, notes: e.target.value })}
                    placeholder="Storage notes or label details..."
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              {saveError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center space-x-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}

              <div className="flex items-center space-x-3 pt-2">
                <button
                  onClick={handleConfirmAndSave}
                  disabled={saving || !reviewData.productName.trim() || !reviewData.expiryDate}
                  className="flex-1 py-3.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-emerald-600/30 transition-all flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>{saving ? 'Saving...' : 'Confirm & Save to Database'}</span>
                </button>

                <button
                  onClick={() => setStep('barcode_scan')}
                  className="py-3.5 px-4 rounded-xl border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 text-sm font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  Rescan
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
