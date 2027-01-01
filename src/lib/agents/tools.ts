import fs from 'node:fs';
import {
  evaluateAppetiteAndAuthority,
  type AppetiteGuideConfig,
} from '@/lib/domain/appetite';
import { checkPasClearance } from '@/lib/domain/pas';
import {
  extractStructuredSubmission,
  parseLossRunsFromText,
  parseSovSpreadsheetBuffer,
} from '@/lib/domain/parsers';
import type {
  AgentRecommendation,
  AppetiteEvaluation,
  CompletenessCheck,
  DiscrepancyItem,
  Disposition,
  ExtractedSubmissionData,
  LossRecord,
  MissingInfoItem,
  PasAccountRecord,
  PasClearanceResult,
  SovLocation,
  SubmissionDocument,
  SubmissionRecord,
} from '@/lib/types';

export interface PipelineWorkspace {
  submission: SubmissionRecord;
  documents: SubmissionDocument[];
  appetiteGuide: AppetiteGuideConfig;
  pasAccounts: PasAccountRecord[];
  extracted?: ExtractedSubmissionData;
  locations: SovLocation[];
  lossRuns: LossRecord[];
  lossYearsProvided: number;
  lossValuationDate: string;
  discrepancies: DiscrepancyItem[];
  pasClearance?: PasClearanceResult;
  appetiteEvaluation?: AppetiteEvaluation;
  completenessCheck?: CompletenessCheck;
  recommendation?: AgentRecommendation;
}

export function toolParseSubmissionDocuments(ctx: PipelineWorkspace) {
  const summaries = ctx.documents.map((d) => ({
    filename: d.filename,
    docType: d.docType,
    sha256: d.sha256.slice(0, 16) + '...',
    sizeBytes: d.sizeBytes,
    pageOrRowCount: d.pageOrRowCount,
    excerpt: d.extractedText.slice(0, 320),
  }));

  const lossDocs = ctx.documents.filter((d) => d.docType === 'LOSS_RUN');
  const combinedLossText = lossDocs.map((d) => d.extractedText).join('\n');
  const parsedLoss = parseLossRunsFromText(combinedLossText);
  ctx.lossRuns = parsedLoss.lossRuns;
  ctx.lossYearsProvided = parsedLoss.yearsProvided;
  ctx.lossValuationDate = parsedLoss.valuationDate;

  return {
    documentCount: ctx.documents.length,
    documents: summaries,
    lossRunClaimsParsed: ctx.lossRuns.length,
    lossYearsProvided: ctx.lossYearsProvided,
    lossValuationDate: ctx.lossValuationDate,
  };
}

export function toolParseSovWorkbook(ctx: PipelineWorkspace) {
  const sovDocs = ctx.documents.filter((d) => d.docType === 'SOV');
  let allLocations: SovLocation[] = [];

  for (const doc of sovDocs) {
    if (doc.storagePath && fs.existsSync(doc.storagePath)) {
      const buf = fs.readFileSync(doc.storagePath);
      const parsed = parseSovSpreadsheetBuffer(buf, doc.filename);
      allLocations = allLocations.concat(parsed.locations);
    }
  }

  ctx.locations = allLocations;
  const totalTiv = allLocations.reduce((s, l) => s + l.totalValue, 0);
  const flaggedLocations = allLocations
    .filter((l) => l.riskFlags.length > 0)
    .map((l) => ({
      locationNumber: l.locationNumber,
      name: l.name,
      state: l.state,
      tiv: l.totalValue,
      flags: l.riskFlags,
    }));

  return {
    sovFilesParsed: sovDocs.map((d) => d.filename),
    locationCount: allLocations.length,
    computedTotalTivUsd: totalTiv,
    flaggedLocations,
  };
}

export function toolExtractAndReconcile(ctx: PipelineWorkspace) {
  const { extracted, discrepancies } = extractStructuredSubmission(
    ctx.documents.map((d) => ({
      filename: d.filename,
      docType: d.docType,
      extractedText: d.extractedText,
    })),
    ctx.locations,
    ctx.lossRuns,
    ctx.lossYearsProvided,
    ctx.lossValuationDate,
    ctx.submission.emailSubject,
    ctx.submission.emailBody
  );

  // Preserve any prior human edits on re-run
  if (ctx.submission.extractedData?.provenance) {
    for (const [key, prov] of Object.entries(ctx.submission.extractedData.provenance)) {
      if (prov.editedByHuman) {
        const oldRecord = ctx.submission.extractedData as unknown as Record<string, unknown>;
        const newRecord = extracted as unknown as Record<string, unknown>;
        newRecord[key] = oldRecord[key];
        extracted.provenance[key] = prov;
      }
    }
  }

  ctx.extracted = extracted;
  ctx.discrepancies = discrepancies;

  return {
    namedInsured: extracted.namedInsured,
    fein: extracted.fein,
    naicsCode: extracted.naicsCode,
    reportedTivUsd: extracted.reportedTivUsd,
    calculatedSovTivUsd: extracted.calculatedSovTivUsd,
    targetPremiumUsd: extracted.targetPremiumUsd,
    acordSigned: extracted.acordSigned,
    discrepanciesDetected: discrepancies.map((d) => ({
      id: d.id,
      severity: d.severity,
      field: d.field,
      summary: d.summary,
    })),
  };
}

export function toolQueryPolicyAdminSystem(ctx: PipelineWorkspace) {
  const extracted = ctx.extracted;
  if (!extracted) {
    throw new Error('Extraction must run before PAS clearance');
  }
  const clearance = checkPasClearance(
    extracted.namedInsured,
    extracted.fein,
    ctx.submission.brokerFirm,
    ctx.submission.id,
    ctx.pasAccounts
  );
  ctx.pasClearance = clearance;
  return clearance;
}

export function toolEvaluateAppetiteAndAuthority(ctx: PipelineWorkspace) {
  const extracted = ctx.extracted;
  if (!extracted) {
    throw new Error('Extraction must run before appetite evaluation');
  }
  const highDisc = ctx.discrepancies.filter((d) => d.severity === 'HIGH' && !d.resolved).length;
  const evaluation = evaluateAppetiteAndAuthority(
    extracted,
    ctx.locations,
    ctx.lossRuns,
    ctx.pasClearance ?? null,
    highDisc,
    ctx.appetiteGuide
  );
  ctx.appetiteEvaluation = evaluation;
  return {
    guideVersion: evaluation.guideVersion,
    overallTier: evaluation.overallTier,
    naicsLabel: evaluation.naicsLabel,
    score: evaluation.score,
    requiredAuthorityTier: evaluation.requiredAuthorityTier,
    authorityTriggers: evaluation.authorityTriggers,
    lossMetrics: evaluation.lossMetrics,
    sovMetrics: evaluation.sovMetrics,
    failedOrReferRules: evaluation.ruleChecks.filter((r) => r.status !== 'PASS'),
  };
}

export function toolCheckCompletenessAndDraftRfi(ctx: PipelineWorkspace) {
  const extracted = ctx.extracted;
  const guide = ctx.appetiteGuide;
  if (!extracted) {
    throw new Error('Extraction must run before completeness check');
  }

  const hardBlockers: MissingInfoItem[] = [];
  const subjectivities: MissingInfoItem[] = [];

  const hasApp = ctx.documents.some((d) => d.docType === 'APPLICATION');
  const hasSov = ctx.documents.some((d) => d.docType === 'SOV');
  const hasLossRun = ctx.documents.some((d) => d.docType === 'LOSS_RUN');

  if (!hasApp) {
    hardBlockers.push({
      id: 'MISS-APP-01',
      field: 'ACORD 125 / 140 Application',
      severity: 'HARD_BLOCKER',
      reason: 'Completed commercial insurance application is missing from submission package.',
      ruleCitation: `${guide.version} §1.1 (Intake Minimums)`,
    });
  }
  if (!hasSov || ctx.locations.length === 0) {
    hardBlockers.push({
      id: 'MISS-SOV-01',
      field: 'Statement of Values (SOV)',
      severity: 'HARD_BLOCKER',
      reason: 'Itemized schedule of locations and values is required for property rating.',
      ruleCitation: `${guide.version} §1.1 (Intake Minimums)`,
    });
  }
  if (!hasLossRun || extracted.lossRunsYearsProvided < guide.requiredLossRunYears) {
    hardBlockers.push({
      id: 'MISS-LOSS-01',
      field: '5-Year Currently Valued Carrier Loss Runs',
      severity: 'HARD_BLOCKER',
      reason:
        extracted.lossRunsYearsProvided > 0
          ? `Only ${extracted.lossRunsYearsProvided} years of loss history provided; Tarnfield requires ${guide.requiredLossRunYears} full years valued within ${guide.maxLossRunValuationAgeDays} days.`
          : `No carrier loss runs attached; Tarnfield requires ${guide.requiredLossRunYears} years currently valued within ${guide.maxLossRunValuationAgeDays} days.`,
      ruleCitation: `${guide.version} §5.1 (LOSS-LR-01)`,
    });
  }

  // Missing COPE details on locations
  const missingRoofLocs = ctx.locations.filter((l) => l.roofYear === null);
  if (missingRoofLocs.length > 0) {
    hardBlockers.push({
      id: 'MISS-COPE-ROOF',
      field: 'Roof Update Year (COPE)',
      severity: 'HARD_BLOCKER',
      reason: `Roof replacement/installation year missing for ${missingRoofLocs
        .map((l) => `Loc #${l.locationNumber} (${l.name})`)
        .join(', ')}. Required to assess wind/hail eligibility.`,
      ruleCitation: `${guide.version} §3.4 (PROP-COPE-02)`,
    });
  }

  const missingSprinklerLocs = ctx.locations.filter((l) => l.sprinklered === null);
  if (missingSprinklerLocs.length > 0) {
    hardBlockers.push({
      id: 'MISS-COPE-SPRK',
      field: 'Automatic Sprinkler Verification',
      severity: 'HARD_BLOCKER',
      reason: `Sprinkler protection status missing for ${missingSprinklerLocs
        .map((l) => `Loc #${l.locationNumber} (${l.name})`)
        .join(', ')}.`,
      ruleCitation: `${guide.version} §3.4 (PROP-COPE-02)`,
    });
  }

  if (ctx.pasClearance?.status === 'BROKER_CONFLICT') {
    hardBlockers.push({
      id: 'MISS-BOR-01',
      field: 'Signed Broker of Record (BOR) Letter',
      severity: 'HARD_BLOCKER',
      reason: `Competing submission already registered by ${ctx.pasClearance.matchedBrokerFirm} (${ctx.pasClearance.matchedPolicyNumber}). Signed BOR letter on insured letterhead required to clear market.`,
      ruleCitation: `${guide.version} §6.1 (PAS-CLR-01)`,
    });
  }

  // Unresolved discrepancies require broker explanation
  for (const disc of ctx.discrepancies.filter((d) => !d.resolved)) {
    hardBlockers.push({
      id: `MISS-${disc.id}`,
      field: `Reconciliation: ${disc.field}`,
      severity: 'HARD_BLOCKER',
      reason: disc.summary,
      ruleCitation: `${guide.version} §1.4 (DATA-RECON-01)`,
    });
  }

  // Subjectivities (can quote subject to bind)
  if (!extracted.acordSigned) {
    subjectivities.push({
      id: 'SUBJ-SIGN-01',
      field: 'Signed & Dated ACORD 125/140',
      severity: 'SUBJECTIVITY',
      reason: 'Application is currently unsigned; signed copy required prior to binding.',
      ruleCitation: `${guide.version} §1.2 (Binding Subjectivities)`,
    });
  }

  const totalChecks = 6;
  const passedChecks = Math.max(0, totalChecks - hardBlockers.length);
  const completenessPct = Math.round((passedChecks / totalChecks) * 100);

  const bulletLines = [
    ...hardBlockers.map((h, i) => `${i + 1}. [Required before Quote] ${h.field}: ${h.reason}`),
    ...subjectivities.map(
      (s, i) => `${hardBlockers.length + i + 1}. [Subjectivity prior to Bind] ${s.field}: ${s.reason}`
    ),
  ];

  const draftRfiSubject = `Action Required: Missing Information — ${extracted.namedInsured} (${ctx.submission.id})`;
  const draftRfiBody =
    bulletLines.length > 0
      ? [
          `Hi ${ctx.submission.brokerName},`,
          '',
          `Thank you for sending the Property & General Liability submission for ${extracted.namedInsured} (Target Effective Date: ${extracted.effectiveDate}).`,
          '',
          `We completed our initial underwriting intake review. To move this file forward to formal pricing/underwriter sign-off, please provide the following items:`,
          '',
          ...bulletLines,
          '',
          `Once received, we will prioritize underwriting review and respond promptly.`,
          '',
          `Best regards,`,
          `Underwriting Operations`,
          `Tarnfield Commercial Insurance`,
        ].join('\n')
      : `Hi ${ctx.submission.brokerName},\n\nSubmission ${ctx.submission.id} for ${extracted.namedInsured} passed initial intake completeness checks with no missing hard-blocker items. It has been routed directly to an Underwriter for decision.\n\nBest regards,\nUnderwriting Operations — Tarnfield Commercial Insurance`;

  const completenessCheck: CompletenessCheck = {
    completeForQuoting: hardBlockers.length === 0,
    completenessPct,
    hardBlockers,
    subjectivities,
    draftRfiSubject,
    draftRfiBody,
  };
  ctx.completenessCheck = completenessCheck;

  return {
    completeForQuoting: completenessCheck.completeForQuoting,
    completenessPct,
    hardBlockerCount: hardBlockers.length,
    subjectivityCount: subjectivities.length,
    hardBlockers,
    subjectivities,
  };
}

export function toolSynthesizeRecommendation(ctx: PipelineWorkspace, agentRunId: string): AgentRecommendation {
  const extracted = ctx.extracted!;
  const appetite = ctx.appetiteEvaluation!;
  const completeness = ctx.completenessCheck!;
  const clearance = ctx.pasClearance!;

  let disposition: Disposition = 'QUOTE';
  let declinationReasonCode: string | undefined;
  const referralReasons: string[] = [...appetite.authorityTriggers];

  if (appetite.overallTier === 'PROHIBITED') {
    disposition = 'DECLINE';
    declinationReasonCode = 'DEC-01';
  } else if (clearance.status === 'BROKER_CONFLICT') {
    disposition = 'REFER';
  } else if (ctx.discrepancies.some((d) => d.severity === 'HIGH' && !d.resolved)) {
    disposition = 'REFER';
  } else if (
    !completeness.completeForQuoting &&
    appetite.requiredAuthorityTier === 'UW'
  ) {
    disposition = 'REQUEST_INFO';
  } else if (appetite.requiredAuthorityTier !== 'UW') {
    disposition = 'REFER';
  } else if (!completeness.completeForQuoting) {
    disposition = 'REQUEST_INFO';
  } else {
    disposition = 'QUOTE';
  }

  const assignedUwSuggestionId =
    appetite.requiredAuthorityTier === 'CUO'
      ? 'cuo-dana'
      : appetite.requiredAuthorityTier === 'SENIOR_UW'
        ? 'suw-marcus'
        : 'uw-elena';

  const keyPositives: string[] = [];
  const keyConcerns: string[] = [];

  if (appetite.naicsTier === 'PREFERRED') {
    keyPositives.push(`Preferred NAICS class (${extracted.naicsCode} — ${appetite.naicsLabel}).`);
  } else if (appetite.naicsTier === 'STANDARD') {
    keyPositives.push(`Standard in-appetite class (${extracted.naicsCode} — ${appetite.naicsLabel}).`);
  } else if (appetite.naicsTier === 'RESTRICTED') {
    keyConcerns.push(`Restricted NAICS class (${extracted.naicsCode} — ${appetite.naicsLabel}) requiring Senior UW sign-off.`);
  } else {
    keyConcerns.push(`PROHIBITED class (${extracted.naicsCode} — ${appetite.naicsLabel}) under treaty exclusion.`);
  }

  if (appetite.sovMetrics.sprinkleredTivPct >= 90) {
    keyPositives.push(`${appetite.sovMetrics.sprinkleredTivPct}% of Total Insured Value is fully sprinklered.`);
  } else if (appetite.sovMetrics.locationCount > 0 && appetite.sovMetrics.sprinkleredTivPct < 75) {
    keyConcerns.push(`Only ${appetite.sovMetrics.sprinkleredTivPct}% of TIV confirmed sprinklered.`);
  }

  if (appetite.lossMetrics.fiveYearLossRatioPct <= 25 && extracted.lossRunsYearsProvided >= 5) {
    keyPositives.push(
      `Strong 5-year loss experience (${appetite.lossMetrics.totalClaimsCount} claim(s), $${appetite.lossMetrics.totalIncurredUsd.toLocaleString()} incurred, ${appetite.lossMetrics.fiveYearLossRatioPct}% loss ratio).`
    );
  } else if (appetite.lossMetrics.fiveYearLossRatioPct > 45 || appetite.lossMetrics.largestClaimUsd >= 150_000) {
    keyConcerns.push(
      `Adverse loss severity: $${appetite.lossMetrics.totalIncurredUsd.toLocaleString()} incurred across ${appetite.lossMetrics.totalClaimsCount} claim(s) (${appetite.lossMetrics.fiveYearLossRatioPct}% LR; largest $${appetite.lossMetrics.largestClaimUsd.toLocaleString()}).`
    );
  }

  if (clearance.status === 'CLEAR') {
    keyPositives.push('Clean PAS clearance — no competing broker submissions or prior declinations.');
  } else {
    keyConcerns.push(clearance.summary);
  }

  for (const d of ctx.discrepancies) {
    keyConcerns.push(`Cross-document discrepancy (${d.field}): ${d.summary}`);
  }
  for (const hb of completeness.hardBlockers) {
    if (!hb.id.startsWith('MISS-DISC-') && !hb.id.startsWith('MISS-BOR-')) {
      keyConcerns.push(`Missing required item: ${hb.field} — ${hb.reason}`);
    }
  }

  const tiv = Math.max(extracted.calculatedSovTivUsd, extracted.reportedTivUsd);
  const lowPrem = Math.round((extracted.targetPremiumUsd * 0.95) / 500) * 500;
  const highPrem = Math.round((extracted.targetPremiumUsd * 1.12) / 500) * 500;

  const subjectivities = [
    ...completeness.subjectivities.map((s) => `${s.field}: ${s.reason}`),
    'Confirm no known or reported losses between loss run valuation date and effective date.',
    ...(appetite.sovMetrics.tier1CoastalTivUsd > 0
      ? ['5% Named Storm / Coastal Wind deductible endorsement required on Tier 1 locations.']
      : []),
    ...(ctx.locations.some((l) => l.riskFlags.includes('HAIL_CORRIDOR'))
      ? ['2% Wind/Hail deductible + roof condition verification prior to bind.']
      : []),
  ];

  const headlineMap: Record<Disposition, string> = {
    QUOTE: `Recommend QUOTE — In-Appetite ${appetite.naicsTier} Risk ($${(tiv / 1e6).toFixed(2)}M TIV, Within Line UW Authority)`,
    REQUEST_INFO: `Recommend REQUEST INFO — ${completeness.hardBlockers.length} Hard Blocker(s) Required Before Pricing`,
    REFER: `Recommend REFER to ${appetite.requiredAuthorityTier.replace('_', ' ')} — ${referralReasons.length || 1} Escalation Trigger(s)`,
    DECLINE: `Recommend DECLINE (${declinationReasonCode}) — Prohibited Class Outside Tarnfield Treaty Appetite`,
  };

  const executiveSummary =
    disposition === 'QUOTE'
      ? `${extracted.namedInsured} fits Tarnfield's ${appetite.naicsTier} appetite (${extracted.naicsCode}) with $${tiv.toLocaleString()} TIV across ${appetite.sovMetrics.locationCount} location(s), ${appetite.sovMetrics.sprinkleredTivPct}% sprinklered, clean PAS clearance, and ${appetite.lossMetrics.fiveYearLossRatioPct}% 5-year loss ratio. All mandatory intake documents are verified; ready for Line Underwriter quote sign-off.`
      : disposition === 'DECLINE'
        ? `${extracted.namedInsured} operates in a prohibited class (${extracted.naicsCode} — ${appetite.naicsLabel}) excluded under ${appetite.guideVersion} (${appetite.ruleChecks[0]?.ruleId}). Agent recommends formal declination (${declinationReasonCode}) upon human underwriter sign-off.`
        : disposition === 'REQUEST_INFO'
          ? `${extracted.namedInsured} ($${tiv.toLocaleString()} TIV) is within Tarnfield's ${appetite.naicsTier} appetite, but cannot be priced until ${completeness.hardBlockers.length} missing hard-blocker item(s) are received from ${ctx.submission.brokerFirm}. A broker RFI email has been drafted for Underwriting Assistant review.`
          : `${extracted.namedInsured} ($${tiv.toLocaleString()} TIV) triggers ${appetite.requiredAuthorityTier.replace('_', ' ')} referral under ${appetite.guideVersion}: ${referralReasons.slice(0, 3).join('; ')}. Human underwriter review and decision required.`;

  const recommendation: AgentRecommendation = {
    disposition,
    confidence: disposition === 'DECLINE' || disposition === 'QUOTE' ? 0.93 : 0.88,
    requiredAuthorityTier: appetite.requiredAuthorityTier,
    assignedUwSuggestionId,
    headline: headlineMap[disposition],
    executiveSummary,
    keyPositives,
    keyConcerns,
    recommendedTerms: {
      indicativePremiumRange:
        disposition === 'DECLINE' ? undefined : `$${lowPrem.toLocaleString()} – $${highPrem.toLocaleString()}`,
      recommendedDeductible:
        disposition === 'DECLINE' ? undefined : `$${extracted.deductibleRequested.toLocaleString()} AOP`,
      windHailSublimit:
        appetite.sovMetrics.tier1CoastalTivUsd > 0
          ? '5% Named Storm Deductible ($100k min)'
          : ctx.locations.some((l) => l.riskFlags.includes('HAIL_CORRIDOR'))
            ? '2% Wind/Hail Deductible ($25k min)'
            : 'Standard AOP Deductible',
      subjectivities,
    },
    referralReasons,
    declinationReasonCode,
    generatedAt: new Date().toISOString(),
    agentRunId,
  };

  ctx.recommendation = recommendation;
  return recommendation;
}
