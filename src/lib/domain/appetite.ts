import type {
  AppetiteEvaluation,
  AppetiteTier,
  AuthorityTier,
  ExtractedSubmissionData,
  LossMetrics,
  LossRecord,
  PasClearanceResult,
  RuleCheckResult,
  SovLocation,
  SovMetrics,
} from '@/lib/types';

export interface NaicsRule {
  prefix: string;
  label: string;
  tier: AppetiteTier;
  ruleId: string;
  notes: string;
}

export interface AppetiteGuideConfig {
  version: string;
  effectiveDate: string;
  approvedBy: string;
  maxTivLineUwUsd: number;
  maxTivSeniorUwUsd: number;
  maxTivCompanyCapacityUsd: number;
  maxSingleLocationLineUwUsd: number;
  maxRoofAgeYearsStandard: number;
  minSprinkleredPctPreferred: number;
  maxFiveYearLossRatioLineUwPct: number;
  maxFiveYearLossRatioSeniorUwPct: number;
  requiredLossRunYears: number;
  maxLossRunValuationAgeDays: number;
  tier1CoastalStates: string[];
  hailCorridorStates: string[];
  naicsRules: NaicsRule[];
}

export const DEFAULT_APPETITE_GUIDE: AppetiteGuideConfig = {
  version: 'UW-GUIDE-2026.2',
  effectiveDate: '2026-01-15',
  approvedBy: 'Chief Underwriting Officer — Tarnfield Commercial Insurance',
  maxTivLineUwUsd: 10_000_000,
  maxTivSeniorUwUsd: 25_000_000,
  maxTivCompanyCapacityUsd: 50_000_000,
  maxSingleLocationLineUwUsd: 6_000_000,
  maxRoofAgeYearsStandard: 20,
  minSprinkleredPctPreferred: 75,
  maxFiveYearLossRatioLineUwPct: 45,
  maxFiveYearLossRatioSeniorUwPct: 65,
  requiredLossRunYears: 5,
  maxLossRunValuationAgeDays: 90,
  tier1CoastalStates: ['FL', 'LA', 'SC', 'GA', 'TX', 'NC', 'MS', 'AL'],
  hailCorridorStates: ['CO', 'TX', 'OK', 'KS', 'NE'],
  naicsRules: [
    {
      prefix: '3327',
      label: 'Precision Metal & Machine Shops',
      tier: 'PREFERRED',
      ruleId: 'APP-PREF-01',
      notes: 'Target middle-market manufacturing with strong housekeeping and CNC automation.',
    },
    {
      prefix: '3114',
      label: 'Specialty Food Manufacturing & Packaging',
      tier: 'PREFERRED',
      ruleId: 'APP-PREF-02',
      notes: 'Preferred when sprinklered and FDA/USDA compliant; exclude raw meat rendering.',
    },
    {
      prefix: '49311',
      label: 'General Warehousing & Distribution',
      tier: 'STANDARD',
      ruleId: 'APP-STD-01',
      notes: 'Standard appetite for non-hazardous storage; verify rack sprinklers for >20ft storage.',
    },
    {
      prefix: '49312',
      label: 'Refrigerated Warehousing & Cold Storage',
      tier: 'RESTRICTED',
      ruleId: 'APP-REST-02',
      notes: 'Restricted due to insulated metal panel (IMP) combustibility, ammonia refrigeration, and spoilage severity. Requires Senior UW review.',
    },
    {
      prefix: '7211',
      label: 'Hotels & Boutique Hospitality',
      tier: 'STANDARD',
      ruleId: 'APP-STD-04',
      notes: 'Standard for interior-corridor, sprinklered properties; hail/roof inspection required in Front Range/Plains.',
    },
    {
      prefix: '423',
      label: 'Wholesale Durable Goods Distribution',
      tier: 'PREFERRED',
      ruleId: 'APP-PREF-03',
      notes: 'Preferred middle-market wholesale distribution.',
    },
    {
      prefix: '541',
      label: 'Professional & Technical Services (Office)',
      tier: 'PREFERRED',
      ruleId: 'APP-PREF-04',
      notes: 'Low-hazard premises GL & BPP exposure.',
    },
    {
      prefix: '325998',
      label: 'Pyrotechnics, Explosives & Chemical Specialties',
      tier: 'PROHIBITED',
      ruleId: 'APP-PROH-03',
      notes: 'Strictly prohibited under Tarnfield treaty exclusions (explosives, fireworks, energetic materials).',
    },
    {
      prefix: '7113',
      label: 'Live Event Pyrotechnic Staging & Promoters',
      tier: 'PROHIBITED',
      ruleId: 'APP-PROH-04',
      notes: 'Prohibited GL crowd-crush and pyrotechnic severity class.',
    },
    {
      prefix: '211',
      label: 'Oil & Gas Extraction',
      tier: 'PROHIBITED',
      ruleId: 'APP-PROH-01',
      notes: 'Excluded under energy & pollution treaty.',
    },
    {
      prefix: '3211',
      label: 'Sawmills & Unprotected Wood Preservation',
      tier: 'PROHIBITED',
      ruleId: 'APP-PROH-02',
      notes: 'High-combustibility frame / dust explosion hazard.',
    },
  ],
};

export function lookupNaicsAppetite(
  naicsCode: string,
  operationsSummary: string,
  guide: AppetiteGuideConfig = DEFAULT_APPETITE_GUIDE
): { tier: AppetiteTier; label: string; ruleId: string; notes: string } {
  const cleanCode = (naicsCode || '').replace(/\D/g, '');
  // Match longest prefix first
  const sorted = [...guide.naicsRules].sort((a, b) => b.prefix.length - a.prefix.length);
  for (const rule of sorted) {
    if (cleanCode.startsWith(rule.prefix)) {
      return {
        tier: rule.tier,
        label: rule.label,
        ruleId: rule.ruleId,
        notes: rule.notes,
      };
    }
  }

  // Keyword backstop for prohibited hazards even if NAICS is misclassified
  const opsLower = (operationsSummary || '').toLowerCase();
  if (
    opsLower.includes('pyrotechnic') ||
    opsLower.includes('firework') ||
    opsLower.includes('explosive') ||
    opsLower.includes('ammunition')
  ) {
    return {
      tier: 'PROHIBITED',
      label: 'Pyrotechnics / Explosives (Operations Keyword Match)',
      ruleId: 'APP-PROH-03',
      notes: 'Operations description triggers prohibited explosives/pyrotechnics exclusion.',
    };
  }

  return {
    tier: 'STANDARD',
    label: `General Commercial Class (NAICS ${cleanCode || 'Unspecified'})`,
    ruleId: 'APP-STD-99',
    notes: 'Not explicitly restricted or prohibited; subject to standard COPE and loss review.',
  };
}

export function calculateSovMetrics(locations: SovLocation[], referenceYear = 2026): SovMetrics {
  if (!locations.length) {
    return {
      locationCount: 0,
      totalTivUsd: 0,
      maxSingleLocationTivUsd: 0,
      maxSingleLocationPct: 0,
      sprinkleredTivPct: 0,
      avgBuildingAgeYears: null,
      oldestRoofAgeYears: null,
      tier1CoastalTivUsd: 0,
      missingCopeFieldsCount: 0,
    };
  }

  let totalTivUsd = 0;
  let maxSingleLocationTivUsd = 0;
  let sprinkleredTiv = 0;
  let buildingAgeSum = 0;
  let buildingAgeCount = 0;
  let oldestRoofAgeYears: number | null = null;
  let tier1CoastalTivUsd = 0;
  let missingCopeFieldsCount = 0;

  for (const loc of locations) {
    const locTiv = loc.totalValue || loc.buildingValue + loc.contentsValue + loc.biValue;
    totalTivUsd += locTiv;
    if (locTiv > maxSingleLocationTivUsd) {
      maxSingleLocationTivUsd = locTiv;
    }
    if (loc.sprinklered === true) {
      sprinkleredTiv += locTiv;
    }
    if (loc.yearBuilt) {
      buildingAgeSum += Math.max(0, referenceYear - loc.yearBuilt);
      buildingAgeCount += 1;
    } else {
      missingCopeFieldsCount += 1;
    }
    if (loc.roofYear) {
      const roofAge = Math.max(0, referenceYear - loc.roofYear);
      if (oldestRoofAgeYears === null || roofAge > oldestRoofAgeYears) {
        oldestRoofAgeYears = roofAge;
      }
    } else {
      missingCopeFieldsCount += 1;
    }
    if (loc.sprinklered === null || loc.sprinklered === undefined) {
      missingCopeFieldsCount += 1;
    }
    if (!loc.construction || loc.construction.toLowerCase() === 'unknown') {
      missingCopeFieldsCount += 1;
    }
    if (loc.protectionClass === null || loc.protectionClass === undefined) {
      missingCopeFieldsCount += 1;
    }
    if (
      (loc.catZone && loc.catZone.toUpperCase().includes('TIER 1')) ||
      (loc.distanceToCoastMiles !== null && loc.distanceToCoastMiles <= 5)
    ) {
      tier1CoastalTivUsd += locTiv;
    }
  }

  return {
    locationCount: locations.length,
    totalTivUsd,
    maxSingleLocationTivUsd,
    maxSingleLocationPct: totalTivUsd > 0 ? Math.round((maxSingleLocationTivUsd / totalTivUsd) * 1000) / 10 : 0,
    sprinkleredTivPct: totalTivUsd > 0 ? Math.round((sprinkleredTiv / totalTivUsd) * 1000) / 10 : 0,
    avgBuildingAgeYears: buildingAgeCount > 0 ? Math.round((buildingAgeSum / buildingAgeCount) * 10) / 10 : null,
    oldestRoofAgeYears,
    tier1CoastalTivUsd,
    missingCopeFieldsCount,
  };
}

export function calculateLossMetrics(
  lossRuns: LossRecord[],
  targetPremiumUsd: number,
  yearsProvided: number,
  valuationDateStr: string,
  referenceDateIso = '2026-04-15'
): LossMetrics {
  const totalClaimsCount = lossRuns.length;
  const openClaimsCount = lossRuns.filter((l) => l.status === 'Open').length;
  const totalPaidUsd = lossRuns.reduce((sum, l) => sum + (l.paid || 0), 0);
  const totalReservedUsd = lossRuns.reduce((sum, l) => sum + (l.reserved || 0), 0);
  const totalIncurredUsd = lossRuns.reduce((sum, l) => sum + (l.totalIncurred || l.paid + l.reserved), 0);
  const largestClaimUsd = lossRuns.reduce((max, l) => Math.max(max, l.totalIncurred || 0), 0);

  const effectiveYears = Math.max(1, yearsProvided || 5);
  const impliedFiveYearPremium = Math.max(1, targetPremiumUsd * effectiveYears);
  const fiveYearLossRatioPct = Math.round((totalIncurredUsd / impliedFiveYearPremium) * 1000) / 10;

  let valuationAgeDays = 0;
  if (valuationDateStr) {
    const valMs = Date.parse(valuationDateStr);
    const refMs = Date.parse(referenceDateIso);
    if (!Number.isNaN(valMs) && !Number.isNaN(refMs)) {
      valuationAgeDays = Math.max(0, Math.round((refMs - valMs) / (1000 * 60 * 60 * 24)));
    }
  }

  return {
    totalClaimsCount,
    openClaimsCount,
    totalPaidUsd,
    totalReservedUsd,
    totalIncurredUsd,
    largestClaimUsd,
    fiveYearLossRatioPct,
    yearsCovered: yearsProvided,
    valuationAgeDays,
  };
}

export function evaluateAppetiteAndAuthority(
  extracted: ExtractedSubmissionData,
  locations: SovLocation[],
  lossRuns: LossRecord[],
  pasClearance: PasClearanceResult | null,
  discrepancyCountHigh: number,
  guide: AppetiteGuideConfig = DEFAULT_APPETITE_GUIDE
): AppetiteEvaluation {
  const naicsMatch = lookupNaicsAppetite(extracted.naicsCode, extracted.operationsSummary, guide);
  const sovMetrics = calculateSovMetrics(locations);
  const effectiveTiv = Math.max(extracted.calculatedSovTivUsd || 0, sovMetrics.totalTivUsd || 0, extracted.reportedTivUsd || 0);
  const lossMetrics = calculateLossMetrics(
    lossRuns,
    extracted.targetPremiumUsd || 75_000,
    extracted.lossRunsYearsProvided || 0,
    extracted.lossRunsValuationDate || ''
  );

  const ruleChecks: RuleCheckResult[] = [];
  const authorityTriggers: string[] = [];
  let requiredAuthorityTier: AuthorityTier = 'UW';

  const escalateTo = (tier: AuthorityTier, reason: string) => {
    const rank: Record<AuthorityTier, number> = { UW: 1, SENIOR_UW: 2, CUO: 3 };
    if (rank[tier] > rank[requiredAuthorityTier]) {
      requiredAuthorityTier = tier;
    }
    authorityTriggers.push(reason);
  };

  // 1. NAICS Appetite Class
  ruleChecks.push({
    ruleId: naicsMatch.ruleId,
    category: 'APPETITE',
    title: 'Class of Business / NAICS Eligibility',
    status:
      naicsMatch.tier === 'PROHIBITED'
        ? 'FAIL'
        : naicsMatch.tier === 'RESTRICTED'
          ? 'REFER'
          : 'PASS',
    actualValue: `${extracted.naicsCode} — ${naicsMatch.label} (${naicsMatch.tier})`,
    threshold: 'Preferred or Standard for Line UW; Restricted requires Sr UW; Prohibited declined',
    citation: `${guide.version} §2.1 (${naicsMatch.ruleId})`,
    detail: naicsMatch.notes,
  });

  if (naicsMatch.tier === 'RESTRICTED') {
    escalateTo('SENIOR_UW', `${naicsMatch.ruleId}: Restricted class (${naicsMatch.label}) requires Senior UW approval`);
  } else if (naicsMatch.tier === 'PROHIBITED') {
    escalateTo('CUO', `${naicsMatch.ruleId}: Prohibited class (${naicsMatch.label}) — outside treaty appetite`);
  }

  // 2. Total Insured Value (TIV) Authority
  let tivStatus: RuleCheckResult['status'] = 'PASS';
  if (effectiveTiv > guide.maxTivCompanyCapacityUsd) {
    tivStatus = 'FAIL';
    escalateTo('CUO', `AUTH-TIV-03: TIV $${effectiveTiv.toLocaleString()} exceeds $50M company capacity`);
  } else if (effectiveTiv > guide.maxTivSeniorUwUsd) {
    tivStatus = 'REFER';
    escalateTo('CUO', `AUTH-TIV-02: TIV $${effectiveTiv.toLocaleString()} exceeds Senior UW $25M limit`);
  } else if (effectiveTiv > guide.maxTivLineUwUsd) {
    tivStatus = 'REFER';
    escalateTo('SENIOR_UW', `AUTH-TIV-01: TIV $${effectiveTiv.toLocaleString()} exceeds Line UW $10M limit`);
  }

  ruleChecks.push({
    ruleId: 'AUTH-TIV-01',
    category: 'AUTHORITY',
    title: 'Total Insured Value (TIV) Authority Limit',
    status: tivStatus,
    actualValue: `$${effectiveTiv.toLocaleString()}`,
    threshold: `Line UW ≤ $${(guide.maxTivLineUwUsd / 1e6).toFixed(0)}M | Sr UW ≤ $${(guide.maxTivSeniorUwUsd / 1e6).toFixed(0)}M`,
    citation: `${guide.version} §1.3 (Authority Matrix)`,
    detail:
      tivStatus === 'PASS'
        ? 'Within Line Underwriter TIV authority.'
        : 'Exceeds Line Underwriter TIV authority; requires referral sign-off.',
  });

  // 3. Single-Location Concentration
  if (sovMetrics.maxSingleLocationTivUsd > guide.maxSingleLocationLineUwUsd) {
    ruleChecks.push({
      ruleId: 'PROP-CONC-01',
      category: 'PROPERTY_COPE',
      title: 'Single-Location TIV Concentration',
      status: 'REFER',
      actualValue: `$${sovMetrics.maxSingleLocationTivUsd.toLocaleString()} (${sovMetrics.maxSingleLocationPct}% of schedule)`,
      threshold: `Line UW ≤ $${(guide.maxSingleLocationLineUwUsd / 1e6).toFixed(0)}M per location`,
      citation: `${guide.version} §3.2 (PROP-CONC-01)`,
      detail: 'Single-location exposure exceeds $6M line UW cap; requires PML review by Senior UW.',
    });
    escalateTo(
      'SENIOR_UW',
      `PROP-CONC-01: Max single location $${sovMetrics.maxSingleLocationTivUsd.toLocaleString()} > $6M`
    );
  } else {
    ruleChecks.push({
      ruleId: 'PROP-CONC-01',
      category: 'PROPERTY_COPE',
      title: 'Single-Location TIV Concentration',
      status: 'PASS',
      actualValue: `$${sovMetrics.maxSingleLocationTivUsd.toLocaleString()} (${sovMetrics.maxSingleLocationPct}% of schedule)`,
      threshold: `Line UW ≤ $${(guide.maxSingleLocationLineUwUsd / 1e6).toFixed(0)}M per location`,
      citation: `${guide.version} §3.2 (PROP-CONC-01)`,
      detail: 'Single-location PML concentration within standard guidelines.',
    });
  }

  // 4. Catastrophe / Coastal Wind Exposure
  if (sovMetrics.tier1CoastalTivUsd > 0) {
    ruleChecks.push({
      ruleId: 'CAT-WIND-01',
      category: 'CAT_EXPOSURE',
      title: 'Tier 1 Coastal Wind / Named Storm Exposure',
      status: 'REFER',
      actualValue: `$${sovMetrics.tier1CoastalTivUsd.toLocaleString()} in Tier 1 Coastal Zone`,
      threshold: '0% Tier 1 Coastal for Line UW; Sr UW required with 5% Named Storm deductible',
      citation: `${guide.version} §4.1 (CAT-WIND-01)`,
      detail: 'Location(s) within 5 miles of Tier 1 coast require catastrophe modeling and Senior UW referral.',
    });
    escalateTo(
      'SENIOR_UW',
      `CAT-WIND-01: $${sovMetrics.tier1CoastalTivUsd.toLocaleString()} TIV in Tier 1 Coastal wind zone`
    );
  } else {
    const hailLocs = locations.filter((l) => guide.hailCorridorStates.includes(l.state));
    ruleChecks.push({
      ruleId: 'CAT-WIND-01',
      category: 'CAT_EXPOSURE',
      title: 'Catastrophe Zone Exposure (Wind / Hail)',
      status: hailLocs.length > 0 ? 'WARN' : 'PASS',
      actualValue:
        hailLocs.length > 0
          ? `${hailLocs.length} location(s) in Convective Hail Corridor (${[...new Set(hailLocs.map((l) => l.state))].join(', ')})`
          : 'No Tier 1 Coastal or Severe Hail Corridor locations',
      threshold: 'No Tier 1 Coastal for Line UW; roof verification required in hail states',
      citation: `${guide.version} §4.1 (CAT-WIND-01)`,
      detail:
        hailLocs.length > 0
          ? 'Severe convective storm/hail states require roof age verification and 2% wind/hail deductible.'
          : 'Benign catastrophe footprint.',
    });
  }

  // 5. Sprinkler & Roof Protection (COPE)
  const roofAlert =
    sovMetrics.oldestRoofAgeYears !== null && sovMetrics.oldestRoofAgeYears > guide.maxRoofAgeYearsStandard;
  const sprinklerAlert = sovMetrics.locationCount > 0 && sovMetrics.sprinkleredTivPct < guide.minSprinkleredPctPreferred;
  ruleChecks.push({
    ruleId: 'PROP-COPE-02',
    category: 'PROPERTY_COPE',
    title: 'Fire Protection & Roof Age (COPE)',
    status: roofAlert || sprinklerAlert ? 'WARN' : 'PASS',
    actualValue: `${sovMetrics.sprinkleredTivPct}% TIV sprinklered | Oldest known roof: ${sovMetrics.oldestRoofAgeYears !== null ? `${sovMetrics.oldestRoofAgeYears} yrs` : 'Unknown'}`,
    threshold: `≥ ${guide.minSprinkleredPctPreferred}% sprinklered preferred | Roof ≤ ${guide.maxRoofAgeYearsStandard} yrs`,
    citation: `${guide.version} §3.4 (PROP-COPE-02)`,
    detail:
      sovMetrics.missingCopeFieldsCount > 0
        ? `${sovMetrics.missingCopeFieldsCount} COPE field(s) missing across SOV locations.`
        : 'All buildings meet Tarnfield protection and roof age standards.',
  });

  // 6. Five-Year Loss History & Loss Ratio
  let lossStatus: RuleCheckResult['status'] = 'PASS';
  if (lossMetrics.fiveYearLossRatioPct > guide.maxFiveYearLossRatioSeniorUwPct) {
    lossStatus = 'FAIL';
    escalateTo(
      'CUO',
      `LOSS-LR-02: 5-yr loss ratio ${lossMetrics.fiveYearLossRatioPct}% exceeds Senior UW 65% threshold`
    );
  } else if (lossMetrics.fiveYearLossRatioPct > guide.maxFiveYearLossRatioLineUwPct || lossMetrics.largestClaimUsd >= 150_000) {
    lossStatus = 'REFER';
    escalateTo(
      'SENIOR_UW',
      `LOSS-LR-01: Loss ratio ${lossMetrics.fiveYearLossRatioPct}% or single claim $${lossMetrics.largestClaimUsd.toLocaleString()} ≥ $150k`
    );
  } else if (extracted.lossRunsYearsProvided < guide.requiredLossRunYears) {
    lossStatus = 'WARN';
  }

  ruleChecks.push({
    ruleId: 'LOSS-LR-01',
    category: 'LOSS_HISTORY',
    title: '5-Year Loss Experience & Severity',
    status: lossStatus,
    actualValue: `${lossMetrics.totalClaimsCount} claim(s) | $${lossMetrics.totalIncurredUsd.toLocaleString()} incurred | ${lossMetrics.fiveYearLossRatioPct}% LR (${extracted.lossRunsYearsProvided} yrs provided)`,
    threshold: `5 yrs valued ≤ 90d | Line UW LR ≤ ${guide.maxFiveYearLossRatioLineUwPct}% | Single claim < $150k`,
    citation: `${guide.version} §5.1 (LOSS-LR-01)`,
    detail:
      lossMetrics.openClaimsCount > 0
        ? `${lossMetrics.openClaimsCount} open claim(s) totaling $${lossMetrics.totalReservedUsd.toLocaleString()} in reserves.`
        : 'Loss experience reviewed against target premium.',
  });

  // 7. PAS Clearance & Material Discrepancies
  if (pasClearance && pasClearance.status !== 'CLEAR') {
    ruleChecks.push({
      ruleId: pasClearance.ruleCitation,
      category: 'CLEARANCE',
      title: 'Policy Admin System (PAS) Clearance',
      status: pasClearance.status === 'BROKER_CONFLICT' || pasClearance.status === 'PRIOR_DECLINATION' ? 'REFER' : 'WARN',
      actualValue: pasClearance.status.replace('_', ' '),
      threshold: 'No competing open broker submission without BOR letter',
      citation: `${guide.version} §6.1 (${pasClearance.ruleCitation})`,
      detail: pasClearance.summary,
    });
    if (pasClearance.status === 'BROKER_CONFLICT' || pasClearance.status === 'PRIOR_DECLINATION') {
      escalateTo('SENIOR_UW', `${pasClearance.ruleCitation}: ${pasClearance.summary}`);
    }
  } else {
    ruleChecks.push({
      ruleId: 'PAS-CLR-01',
      category: 'CLEARANCE',
      title: 'Policy Admin System (PAS) Clearance',
      status: 'PASS',
      actualValue: 'CLEAR — No prior or competing submissions',
      threshold: 'Unique FEIN / Insured clearance in Tarnfield PAS',
      citation: `${guide.version} §6.1 (PAS-CLR-01)`,
      detail: 'No duplicate broker filings, active policies, or prior declinations in PAS.',
    });
  }

  if (discrepancyCountHigh > 0) {
    escalateTo(
      'SENIOR_UW',
      `DATA-RECON-01: ${discrepancyCountHigh} material cross-document discrepancy(ies) detected between cover note, SOV, and loss runs`
    );
  }

  // Compute transparent 0-100 underwriting fit score
  let score = 90;
  if (naicsMatch.tier === 'PROHIBITED') score = 8;
  else {
    if (naicsMatch.tier === 'PREFERRED') score += 5;
    if (naicsMatch.tier === 'RESTRICTED') score -= 18;
    if (tivStatus === 'REFER') score -= 8;
    if (tivStatus === 'FAIL') score -= 30;
    if (sovMetrics.tier1CoastalTivUsd > 0) score -= 14;
    if (lossMetrics.fiveYearLossRatioPct > 65) score -= 30;
    else if (lossMetrics.fiveYearLossRatioPct > 45) score -= 16;
    if (discrepancyCountHigh > 0) score -= 15 * discrepancyCountHigh;
    if (pasClearance?.status === 'BROKER_CONFLICT') score -= 20;
    if (sovMetrics.missingCopeFieldsCount > 0) score -= Math.min(15, sovMetrics.missingCopeFieldsCount * 4);
    if (extracted.lossRunsYearsProvided < guide.requiredLossRunYears) score -= 12;
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    guideVersion: guide.version,
    overallTier: naicsMatch.tier,
    naicsTier: naicsMatch.tier,
    naicsLabel: naicsMatch.label,
    ruleChecks,
    lossMetrics,
    sovMetrics,
    requiredAuthorityTier,
    authorityTriggers,
    score,
  };
}
