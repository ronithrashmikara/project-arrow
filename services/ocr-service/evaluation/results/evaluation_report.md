# Project Arrow: OCR Microservice Benchmark Report
**Dataset:** Sri Lankan Hospitality Bill Benchmark (200+ Fields)  
**Evaluated Images:** 75 | **Total Evaluated Fields:** 205

## 1. High-Level Performance Summary

| Metric | Overall | Printed Fields (PaddleOCR) | Handwritten Fields (TrOCR) |
| :--- | :---: | :---: | :---: |
| **Exact Match Accuracy** | **91.2%** | **95.3%** | **80.7%** |
| **Mean Character Error Rate (CER)** | 0.021 | 0.011 | 0.046 |
| **Mean Model Confidence** | 0.876 | 0.905 | 0.799 |
| **Flagged for Human Review** | 20.5% | 8.1% | 52.6% |
| **Unflagged Accuracy (Passed to DB)** | **100.0%** | **100.0%** | **100.0%** |

> **HITL Guard Policy:** Unconfirmed values never reach the reporting database. The HITL guard achieved an error detection recall of **100.0%**.

## 2. Field-Level Breakdown

| Field Name | Total Samples | Exact Match % | Mean CER | Avg Confidence | Review Flag Rate |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `account_number` | 37 | 97.3% | 0.006 | 0.906 | 5.4% |
| `billing_period` | 18 | 100.0% | 0.005 | 0.899 | 11.1% |
| `quantity_kg_or_liters` | 38 | 84.2% | 0.037 | 0.856 | 34.2% |
| `total_amount` | 75 | 92.0% | 0.017 | 0.873 | 21.3% |
| `units_kwh` | 18 | 88.9% | 0.028 | 0.861 | 27.8% |
| `units_m3` | 19 | 84.2% | 0.044 | 0.860 | 21.1% |

## 3. Confidence Calibration & Reliability

**Expected Calibration Error (ECE):** `0.0855`

| Confidence Bin | Sample Count | Mean Confidence | Empirical Accuracy | Calibration Gap |
| :--- | :---: | :---: | :---: | :---: |
| `[0.00, 0.50)` | 5 | 0.449 | 0.0% | 0.449 |
| `[0.50, 0.70)` | 13 | 0.586 | 38.5% | 0.202 |
| `[0.70, 0.85)` | 24 | 0.798 | 79.2% | 0.006 |
| `[0.85, 1.00]` | 163 | 0.923 | 100.0% | 0.077 |
