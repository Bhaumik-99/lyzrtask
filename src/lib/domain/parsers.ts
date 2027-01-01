import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import type {
  DiscrepancyItem,
  DocumentType,
  ExtractedSubmissionData,
  FieldProvenance,
  LossRecord,
  SovLocation,
} from '@/lib/types';

export function sha256Buffer(buf: Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function classifyDocumentType(filename: string, textSample = ''): DocumentType {
  const lower = filename.toLowerCase();
  const textLower = textSample.toLowerCase();
  if (lower.includes('sov') || lower.includes('schedule') || lower.includes('location') || lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    if (lower.includes('loss') || lower.includes('claim')) return 'LOSS_RUN';
    return 'SOV';
  }
  if (lower.includes('loss') || lower.includes('claim') || textLower.includes('loss run') || textLower.includes('date of loss')) {
    return 'LOSS_RUN';
  }
  if (lower.includes('acord') || lower.includes('app') || textLower.includes('acord 125') || textLower.includes('commercial insurance application')) {
    return 'APPLICATION';
  }
  if (lower.includes('cover') || lower.includes('email') || lower.includes('note') || lower.endsWith('.txt') || lower.endsWith('.eml')) {
    return 'COVER_NOTE';
  }
  return 'OTHER';
}

export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<{ text: string; pages: number }> {
  const { extractText } = await import('unpdf');
  const uint8 = new Uint8Array(buffer);
  const result = await extractText(uint8, { mergePages: false });
  const pagesArray = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];
  const joined = pagesArray
    .map((p, idx) => `--- PAGE ${idx + 1} ---\n${p}`)
    .join('\n\n');
  return {
    text: joined.trim(),
    pages: result.totalPages || pagesArray.length || 1,
  };
}

function parseCurrency(val: unknown): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return Math.round(val);
  if (!val) return 0;
  const cleaned = String(val).replace(/[$,\s]/g, '');
  const mMatch = cleaned.match(/^([\d.]+)m$/i);
  if (mMatch) return Math.round(parseFloat(mMatch[1]) * 1_000_000);
  const kMatch = cleaned.match(/^([\d.]+)k$/i);
  if (kMatch) return Math.round(parseFloat(kMatch[1]) * 1_000);
  const num = parseFloat(cleaned);
  return Number.isNaN(num) ? 0 : Math.round(num);
}

function parseNullableInt(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || String(val).toLowerCase() === 'unknown' || String(val).toLowerCase() === 'n/a' || String(val).toLowerCase() === 'tbd') {
    return null;
  }
  const n = parseInt(String(val).replace(/[^\d]/g, ''), 10);
  return Number.isNaN(n) ? null : n;
}

function parseNullableFloat(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || String(val).toLowerCase() === 'n/a') return null;
  const n = parseFloat(String(val).replace(/[^\d.]/g, ''));
  return Number.isNaN(n) ? null : n;
}

function parseNullableBool(val: unknown): boolean | null {
  if (val === null || val === undefined || val === '') return null;
  const s = String(val).trim().toLowerCase();
  if (['yes', 'y', 'true', '1', '100%', 'wet', 'sprinklered', 'full'].includes(s)) return true;
  if (['no', 'n', 'false', '0', 'none', 'unsprinklered'].includes(s)) return false;
  return null;
}

export function parseSovSpreadsheetBuffer(
  buffer: Buffer,
  filename: string
): { locations: SovLocation[]; textSummary: string; rowCount: number } {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const findCol = (row: Record<string, unknown>, candidates: string[]): unknown => {
    const keys = Object.keys(row);
    for (const c of candidates) {
      const exact = keys.find((k) => k.toLowerCase().trim() === c.toLowerCase());
      if (exact !== undefined) return row[exact];
    }
    for (const c of candidates) {
      const partial = keys.find((k) => k.toLowerCase().includes(c.toLowerCase()));
      if (partial !== undefined) return row[partial];
    }
    return '';
  };

  const locations: SovLocation[] = [];
  let idx = 0;

  for (const row of rows) {
    const nameOrAddr = String(
      findCol(row, ['location name', 'name', 'address', 'street', 'building', 'facility']) || ''
    ).trim();
    if (!nameOrAddr || nameOrAddr.toLowerCase().startsWith('total')) continue;

    idx += 1;
    const buildingValue = parseCurrency(findCol(row, ['building value', 'building', 'bldg']));
    const contentsValue = parseCurrency(findCol(row, ['contents value', 'contents', 'bpp', 'equipment']));
    const biValue = parseCurrency(findCol(row, ['bi value', 'business income', 'bi/ee', 'bi']));
    const rawTotal = parseCurrency(findCol(row, ['total insured value', 'tiv', 'total value', 'total']));
    const totalValue = rawTotal > 0 ? rawTotal : buildingValue + contentsValue + biValue;

    const construction = String(findCol(row, ['construction', 'const type', 'iso const']) || '').trim() || 'Unknown';
    const occupancy = String(findCol(row, ['occupancy', 'use', 'description']) || '').trim() || 'Commercial';
    const yearBuilt = parseNullableInt(findCol(row, ['year built', 'yr built', 'built']));
    const roofYear = parseNullableInt(findCol(row, ['roof year', 'roof update', 'roof yr', 'roof replaced']));
    const sprinklered = parseNullableBool(findCol(row, ['sprinklered', 'sprinklers', 'sprinkler']));
    const protectionClass = parseNullableInt(findCol(row, ['protection class', 'pc', 'iso pc']));
    const catZone = String(findCol(row, ['cat zone', 'wind zone', 'cat', 'hazard zone']) || 'Standard').trim();
    const distanceToCoastMiles = parseNullableFloat(findCol(row, ['distance to coast', 'coast miles', 'coast']));
    const state = String(findCol(row, ['state', 'st']) || '').trim().toUpperCase();

    const riskFlags: string[] = [];
    if (catZone.toUpperCase().includes('TIER 1') || (distanceToCoastMiles !== null && distanceToCoastMiles <= 5)) {
      riskFlags.push('TIER_1_COASTAL');
    }
    if (['CO', 'TX', 'OK', 'KS', 'NE'].includes(state)) {
      riskFlags.push('HAIL_CORRIDOR');
    }
    if (roofYear === null) {
      riskFlags.push('MISSING_ROOF_YEAR');
    } else if (2026 - roofYear > 20) {
      riskFlags.push('AGED_ROOF_20PLUS');
    }
    if (sprinklered === null) {
      riskFlags.push('MISSING_SPRINKLER_INFO');
    } else if (sprinklered === false) {
      riskFlags.push('UNSPRINKLERED');
    }
    if (construction.toLowerCase().includes('frame') || construction.toLowerCase().includes('imp')) {
      riskFlags.push('COMBUSTIBLE_CONSTRUCTION');
    }
    if (totalValue > 6_000_000) {
      riskFlags.push('HIGH_TIV_CONCENTRATION');
    }

    locations.push({
      locationNumber: parseNullableInt(findCol(row, ['loc #', 'loc', 'location #', 'location number'])) || idx,
      name: String(findCol(row, ['location name', 'facility', 'name']) || `Location ${idx}`).trim(),
      address: String(findCol(row, ['address', 'street']) || nameOrAddr).trim(),
      city: String(findCol(row, ['city']) || '').trim(),
      state,
      zip: String(findCol(row, ['zip', 'postal']) || '').trim(),
      buildingValue,
      contentsValue,
      biValue,
      totalValue,
      construction,
      occupancy,
      yearBuilt,
      roofYear,
      sprinklered,
      protectionClass,
      catZone,
      distanceToCoastMiles,
      riskFlags,
    });
  }

  const totalTiv = locations.reduce((s, l) => s + l.totalValue, 0);
  const lines = [
    `SOV Workbook: ${filename} (Sheet: ${sheetName}, ${locations.length} locations, Computed Total TIV: $${totalTiv.toLocaleString()})`,
    ...locations.map(
      (l) =>
        `Loc #${l.locationNumber} ${l.name} (${l.city}, ${l.state}) | TIV $${l.totalValue.toLocaleString()} (Bldg $${l.buildingValue.toLocaleString()} / Cont $${l.contentsValue.toLocaleString()} / BI $${l.biValue.toLocaleString()}) | Const: ${l.construction} | Built: ${l.yearBuilt ?? 'MISSING'} | Roof: ${l.roofYear ?? 'MISSING'} | Sprink: ${l.sprinklered === null ? 'MISSING' : l.sprinklered ? 'Yes' : 'No'} | PC: ${l.protectionClass ?? 'MISSING'} | CAT: ${l.catZone}`
    ),
  ];

  return {
    locations,
    textSummary: lines.join('\n'),
    rowCount: locations.length,
  };
}

function matchField(text: string, patterns: RegExp[]): { value: string; snippet: string } | null {
  for (const regex of patterns) {
    const m = text.match(regex);
    if (m && m[1]) {
      return {
        value: m[1].trim(),
        snippet: m[0].trim().slice(0, 140),
      };
    }
  }
  return null;
}

export function parseLossRunsFromText(text: string, fallbackValuationDate = ''): {
  lossRuns: LossRecord[];
  yearsProvided: number;
  valuationDate: string;
} {
  const valMatch = matchField(text, [
    /Valuation Date:\s*([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\/[0-9]{1,2}\/[0-9]{2,4})/i,
    /Valued as of:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i,
  ]);
  const yearsMatch = matchField(text, [
    /Years Covered:\s*(\d+)/i,
    /History Period:\s*(\d+)\s*Years?/i,
    /(\d+)-Year Loss Run/i,
  ]);

  const valuationDate = valMatch?.value || fallbackValuationDate || '2026-03-31';
  const yearsProvided = yearsMatch ? parseInt(yearsMatch.value, 10) : text.toLowerCase().includes('loss run') ? 5 : 0;

  const lossRuns: LossRecord[] = [];
  // Parse structured claim lines: CLAIM | CLM-2024-0192 | 2024-08-14 | Property | Open | Paid: $45,000 | Reserve: $140,000 | Total: $185,000 | Desc: ...
  const lineRegex =
    /CLAIM\s*\|\s*([^|\n]+)\|\s*([^|\n]+)\|\s*([^|\n]+)\|\s*([^|\n]+)\|\s*Paid:\s*\$?([\d,]+)\s*\|\s*Reserve:\s*\$?([\d,]+)\s*\|\s*Total:\s*\$?([\d,]+)\s*\|\s*(.+)/gi;

  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(text)) !== null) {
    const claimNumber = m[1].trim();
    const dateOfLoss = m[2].trim();
    const rawLob = m[3].trim().toLowerCase();
    const lob: LossRecord['lineOfBusiness'] = rawLob.includes('prop')
      ? 'Property'
      : rawLob.includes('gl') || rawLob.includes('liab')
        ? 'General Liability'
        : 'Other';
    const rawStatus = m[4].trim().toLowerCase();
    const status: LossRecord['status'] = rawStatus.includes('open') ? 'Open' : 'Closed';
    const paid = parseCurrency(m[5]);
    const reserved = parseCurrency(m[6]);
    const totalIncurred = parseCurrency(m[7]) || paid + reserved;
    const description = m[8].trim();
    const yearMatch = dateOfLoss.match(/\d{4}/);

    lossRuns.push({
      claimNumber,
      policyYear: yearMatch ? yearMatch[0] : '2024',
      dateOfLoss,
      lineOfBusiness: lob,
      status,
      paid,
      reserved,
      totalIncurred,
      description,
      valuationDate,
    });
  }

  return { lossRuns, yearsProvided, valuationDate };
}

export function extractStructuredSubmission(
  docs: Array<{ filename: string; docType: DocumentType; extractedText: string }>,
  locations: SovLocation[],
  lossRuns: LossRecord[],
  lossYearsProvided: number,
  lossValuationDate: string,
  emailSubject: string,
  emailBody: string
): { extracted: ExtractedSubmissionData; discrepancies: DiscrepancyItem[] } {
  const provenance: Record<string, FieldProvenance> = {};

  const appDoc = docs.find((d) => d.docType === 'APPLICATION');
  const coverDoc = docs.find((d) => d.docType === 'COVER_NOTE');
  const sovDoc = docs.find((d) => d.docType === 'SOV');
  const lossDoc = docs.find((d) => d.docType === 'LOSS_RUN');

  const orderedSources: Array<{ name: string; text: string }> = [
    ...(appDoc ? [{ name: appDoc.filename, text: appDoc.extractedText }] : []),
    ...(coverDoc ? [{ name: coverDoc.filename, text: coverDoc.extractedText }] : []),
    { name: 'Broker Email', text: `${emailSubject}\n${emailBody}` },
    ...docs
      .filter((d) => d !== appDoc && d !== coverDoc)
      .map((d) => ({ name: d.filename, text: d.extractedText })),
  ];

  const findAcross = (fieldKey: string, patterns: RegExp[], defaultVal: string): string => {
    for (const src of orderedSources) {
      const hit = matchField(src.text, patterns);
      if (hit) {
        provenance[fieldKey] = {
          documentName: src.name,
          location: src.name === 'Broker Email' ? 'Email Body' : 'Page 1',
          snippet: hit.snippet,
          confidence: src.name === appDoc?.filename ? 0.96 : 0.89,
        };
        return hit.value;
      }
    }
    provenance[fieldKey] = {
      documentName: 'Not Found',
      location: 'N/A',
      snippet: 'Defaulted / Missing from source documents',
      confidence: 0.25,
    };
    return defaultVal;
  };

  const namedInsured = findAcross(
    'namedInsured',
    [/Named Insured:\s*([^\n]+)/i, /Applicant Name:\s*([^\n]+)/i, /Insured:\s*([^\n]+)/i],
    emailSubject.replace(/^(new\s+submission|fwd:|re:)\s*[-:]?\s*/i, '').trim() || 'Unknown Applicant'
  );
  const fein = findAcross('fein', [/FEIN:\s*([0-9-]+)/i, /Tax ID:\s*([0-9-]+)/i], '');
  const naicsCode = findAcross('naicsCode', [/NAICS(?:\s*Code)?:\s*(\d{4,6})/i], '493110');
  const naicsDescription = findAcross(
    'naicsDescription',
    [/NAICS Description:\s*([^\n]+)/i, /Business Class:\s*([^\n]+)/i],
    'Commercial Operations'
  );
  const operationsSummary = findAcross(
    'operationsSummary',
    [/Operations(?: Summary)?:\s*([^\n]+)/i, /Description of Operations:\s*([^\n]+)/i],
    'Middle-market commercial property and general liability operations.'
  );
  const headquartersState = findAcross(
    'headquartersState',
    [/HQ State:\s*([A-Z]{2})\b/i, /Domicile State:\s*([A-Z]{2})\b/i, /State:\s*([A-Z]{2})\b/],
    locations[0]?.state || 'OH'
  ).toUpperCase();
  const effectiveDate = findAcross(
    'effectiveDate',
    [/Effective Date:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i, /Proposed Effective:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i],
    '2026-06-01'
  );
  const expirationDate = findAcross(
    'expirationDate',
    [/Expiration Date:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i],
    '2027-06-01'
  );
  const linesRaw = findAcross(
    'requestedLines',
    [/Requested Lines:\s*([^\n]+)/i, /Lines of Business:\s*([^\n]+)/i],
    'Commercial Property, General Liability'
  );
  const requestedLines = linesRaw
    .split(/[,;&+]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const glLimitRequested = findAcross(
    'glLimitRequested',
    [/GL Limits?:\s*([^\n]+)/i, /General Liability Limit:\s*([^\n]+)/i],
    '$1,000,000 / $2,000,000'
  );
  const deductibleStr = findAcross(
    'deductibleRequested',
    [/Property Deductible:\s*\$?([\d,]+)/i, /Deductible:\s*\$?([\d,]+)/i],
    '25000'
  );
  const targetPremStr = findAcross(
    'targetPremiumUsd',
    [/Target Premium:\s*\$?([\d,]+)/i, /Expiring Premium:\s*\$?([\d,]+)/i],
    '75000'
  );
  const revenueStr = findAcross(
    'annualRevenueUsd',
    [/Annual Revenue:\s*\$?([\d,]+(?:\.\d+)?[MK]?)/i, /Gross Sales:\s*\$?([\d,]+(?:\.\d+)?[MK]?)/i],
    '25000000'
  );
  const empStr = findAcross('employeeCount', [/Employees?:\s*(\d+)/i, /FTE:\s*(\d+)/i], '120');

  const reportedTivStr = findAcross(
    'reportedTivUsd',
    [/Reported TIV:\s*\$?([\d,]+(?:\.\d+)?[MK]?)/i, /Total Insured Value(?:\s*\(TIV\))?:\s*\$?([\d,]+(?:\.\d+)?[MK]?)/i],
    '0'
  );
  const reportedTivUsd = parseCurrency(reportedTivStr);
  const calculatedSovTivUsd = locations.reduce((sum, l) => sum + l.totalValue, 0);

  if (sovDoc && calculatedSovTivUsd > 0) {
    provenance['calculatedSovTivUsd'] = {
      documentName: sovDoc.filename,
      location: `Sheet1 (${locations.length} rows summed)`,
      snippet: `Summed Building + Contents + BI across ${locations.length} locations = $${calculatedSovTivUsd.toLocaleString()}`,
      confidence: 0.99,
    };
  }

  const allText = orderedSources.map((s) => s.text).join('\n');
  const signedMatch = matchField(allText, [/Applicant Signature:\s*([^\n]+)/i, /ACORD 125 Signed:\s*([^\n]+)/i]);
  const acordSigned = signedMatch
    ? !/unsigned|missing|pending|no\b/i.test(signedMatch.value)
    : true;
  provenance['acordSigned'] = {
    documentName: appDoc?.filename || 'Application',
    location: 'Signature Block',
    snippet: signedMatch ? signedMatch.snippet : 'Assumed signed unless flagged unsigned',
    confidence: signedMatch ? 0.95 : 0.6,
  };

  if (lossDoc) {
    provenance['lossRunsValuationDate'] = {
      documentName: lossDoc.filename,
      location: 'Header',
      snippet: `Valuation Date: ${lossValuationDate} (${lossYearsProvided} years provided)`,
      confidence: 0.95,
    };
  }

  // Cross-document Discrepancy Detection!
  const discrepancies: DiscrepancyItem[] = [];

  // 1. Cover Note / Application Reported TIV vs. Calculated SOV TIV
  if (reportedTivUsd > 0 && calculatedSovTivUsd > 0) {
    const diff = Math.abs(calculatedSovTivUsd - reportedTivUsd);
    const pctDiff = (diff / Math.max(reportedTivUsd, 1)) * 100;
    if (pctDiff >= 5 || diff >= 500_000) {
      discrepancies.push({
        id: 'DISC-TIV-01',
        field: 'Total Insured Value (TIV)',
        severity: 'HIGH',
        sourceA: coverDoc?.filename || 'Broker Email / Application',
        valueA: `$${reportedTivUsd.toLocaleString()}`,
        sourceB: sovDoc?.filename || 'SOV Spreadsheet',
        valueB: `$${calculatedSovTivUsd.toLocaleString()}`,
        summary: `SOV schedule sums to $${calculatedSovTivUsd.toLocaleString()}, which is ${calculatedSovTivUsd > reportedTivUsd ? '+' : '-'}$${diff.toLocaleString()} (${pctDiff.toFixed(1)}%) vs. the $${reportedTivUsd.toLocaleString()} TIV stated in the cover note/application.`,
        resolved: false,
      });
    }
  }

  // 2. Application / Cover Note "no losses" or "no losses over $X" vs. actual Loss Run claims
  const coverAndEmailText = `${emailBody}\n${coverDoc?.extractedText ?? ''}\n${appDoc?.extractedText ?? ''}`;
  const claimsZeroLosses = /no\s+losses\s+(in\s+the\s+last|reported|over\s+5\s+years)|loss\s+history:\s*none|0\s+claims/i.test(
    coverAndEmailText
  );
  const claimsCapMatch = coverAndEmailText.match(/no\s+(?:individual\s+)?(?:losses|claims)\s+(?:over|exceeding|above)\s+\$?([\d,]+k?)/i);

  const totalIncurred = lossRuns.reduce((s, l) => s + l.totalIncurred, 0);
  const maxClaim = lossRuns.reduce((m, l) => Math.max(m, l.totalIncurred), 0);

  if (claimsZeroLosses && lossRuns.length > 0 && totalIncurred > 0) {
    discrepancies.push({
      id: 'DISC-LOSS-01',
      field: 'Loss History Representation',
      severity: 'HIGH',
      sourceA: coverDoc?.filename || 'Broker Cover Note',
      valueA: 'Stated no losses / clean loss history',
      sourceB: lossDoc?.filename || 'Carrier Loss Runs',
      valueB: `${lossRuns.length} claim(s) totaling $${totalIncurred.toLocaleString()} incurred`,
      summary: `Cover note/application states no losses, but attached carrier loss runs disclose ${lossRuns.length} claim(s) totaling $${totalIncurred.toLocaleString()}.`,
      resolved: false,
    });
  } else if (claimsCapMatch) {
    const capVal = parseCurrency(claimsCapMatch[1]);
    if (capVal > 0 && maxClaim > capVal) {
      const offending = lossRuns.find((l) => l.totalIncurred === maxClaim);
      discrepancies.push({
        id: 'DISC-LOSS-02',
        field: 'Large Loss Disclosure',
        severity: 'HIGH',
        sourceA: coverDoc?.filename || 'Broker Cover Note',
        valueA: `Claimed no losses over $${capVal.toLocaleString()}`,
        sourceB: lossDoc?.filename || 'Carrier Loss Runs',
        valueB: `${offending?.claimNumber ?? 'Claim'} — $${maxClaim.toLocaleString()} (${offending?.description ?? 'Loss'})`,
        summary: `Cover note represents no losses over $${capVal.toLocaleString()}, contradicted by carrier loss run claim ${offending?.claimNumber ?? ''} incurred at $${maxClaim.toLocaleString()}.`,
        resolved: false,
      });
    }
  }

  return {
    extracted: {
      namedInsured,
      fein,
      naicsCode,
      naicsDescription,
      operationsSummary,
      headquartersState,
      effectiveDate,
      expirationDate,
      requestedLines,
      propertyLimitRequested: calculatedSovTivUsd || reportedTivUsd,
      glLimitRequested,
      deductibleRequested: parseCurrency(deductibleStr) || 25_000,
      targetPremiumUsd: parseCurrency(targetPremStr) || 75_000,
      annualRevenueUsd: parseCurrency(revenueStr) || 20_000_000,
      employeeCount: parseInt(empStr, 10) || 100,
      reportedTivUsd: reportedTivUsd || calculatedSovTivUsd,
      calculatedSovTivUsd: calculatedSovTivUsd || reportedTivUsd,
      lossRunsYearsProvided: lossYearsProvided,
      lossRunsValuationDate: lossValuationDate,
      acordSigned,
      provenance,
    },
    discrepancies,
  };
}
