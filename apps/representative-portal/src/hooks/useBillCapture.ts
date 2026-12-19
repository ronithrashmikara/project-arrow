import React, { useState, useRef } from 'react';
import { DocumentType, DraftExtractionResult, ImageQualityAssessment } from '../types/ocr';
import { ocrApiClient } from '../services/api';
import { offlineQueueRepository } from '../services/offlineQueue';
import type { OcrExtractionService, OfflineQueueWriter } from '../services/contracts';
import { validateBillImageFile } from '../config/billTypes';

interface UseBillCaptureOptions {
  isOnline: boolean;
  onDraftReady: (draft: DraftExtractionResult, previewUrl: string) => void;
  onQueued: () => void;
  onExtractionStart?: () => void;
  onExtractionEnd?: () => void;
  extractionService?: OcrExtractionService;
  queueWriter?: Pick<OfflineQueueWriter, 'enqueue'>;
}

/**
 * Manages bill image selection, validation, online OCR extraction,
 * and automatic IndexedDB fallback when offline or unreachable.
 */
export function useBillCapture({
  isOnline,
  onDraftReady,
  onQueued,
  onExtractionStart,
  onExtractionEnd,
  extractionService = ocrApiClient,
  queueWriter = offlineQueueRepository,
}: UseBillCaptureOptions) {
  const [selectedType, setSelectedType] = useState<DocumentType>('electricity_bill');
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [qualityWarning, setQualityWarning] = useState<ImageQualityAssessment | null>(null);
  const [offlineSaved, setOfflineSaved] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (file: File) => {
    setError(null);
    setQualityWarning(null);
    setOfflineSaved(false);

    const validationError = validateBillImageFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSelectedFile(file);
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const processBill = async () => {
    if (!selectedFile) return;

    setLoading(true);
    setError(null);

    if (!isOnline) {
      try {
        await queueWriter.enqueue(selectedFile, selectedFile.name, selectedType);
        setOfflineSaved(true);
        setLoading(false);
        onQueued();
      } catch (err: any) {
        setError(err.message || 'Failed to save bill offline.');
        setLoading(false);
      }
      return;
    }

    onExtractionStart?.();

    try {
      const draft = await extractionService.extractBill(
        selectedFile,
        selectedType,
        selectedFile.name,
      );
      if (draft.quality_assessment && draft.quality_assessment.warnings?.length > 0) {
        setQualityWarning(draft.quality_assessment);
      }
      setLoading(false);
      onExtractionEnd?.();
      onDraftReady(draft, previewUrl || '');
    } catch (err: any) {
      onExtractionEnd?.();
      try {
        await queueWriter.enqueue(selectedFile, selectedFile.name, selectedType);
        setOfflineSaved(true);
        setError('Service temporarily unavailable. Bill has been saved to your offline queue for automatic upload.');
        onQueued();
      } catch {
        setError(err.message || 'Could not read the bill image. Please try again.');
      }
      setLoading(false);
    }
  };

  const clearSelection = () => {
    setSelectedFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setQualityWarning(null);
    setError(null);
    setOfflineSaved(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  return {
    selectedType,
    setSelectedType,
    dragActive,
    selectedFile,
    previewUrl,
    loading,
    error,
    qualityWarning,
    offlineSaved,
    fileInputRef,
    cameraInputRef,
    handleFileChange,
    handleDrag,
    handleDrop,
    processBill,
    clearSelection,
  };
}
