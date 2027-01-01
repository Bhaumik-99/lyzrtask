import crypto from 'node:crypto';
import {
  getResolvedLlmCredentials,
  runLlmToolLoop,
  type AgentToolDef,
} from '@/lib/agents/llm';
import {
  toolCheckCompletenessAndDraftRfi,
  toolEvaluateAppetiteAndAuthority,
  toolExtractAndReconcile,
  toolParseSovWorkbook,
  toolParseSubmissionDocuments,
  toolQueryPolicyAdminSystem,
  toolSynthesizeRecommendation,
  type PipelineWorkspace,
} from '@/lib/agents/tools';
import {
  appendAuditEvent,
  getAppetiteGuide,
  getDocumentsForSubmission,
  getSubmissionById,
  listPasAccounts,
  saveAgentRun,
  upsertSubmission,
} from '@/lib/db';
import type { AgentRunRecord, AgentStepTrace, ToolCallTrace } from '@/lib/types';

function makeToolTrace(
  toolName: string,
  input: Record<string, unknown>,
  fn: () => unknown
): { trace: ToolCallTrace; result: unknown } {
  const t0 = Date.now();
  const result = fn();
  return {
    result,
    trace: {
      id: `tc-${crypto.randomBytes(4).toString('hex')}`,
      toolName,
      input,
      output: result,
      durationMs: Math.max(1, Date.now() - t0),
      status: 'OK',
    },
  };
}

export async function runUnderwritingAgentPipeline(
  submissionId: string,
  triggeredBy: { id: string; name: string; role: string },
  options?: { forceDeterministic?: boolean }
): Promise<{ run: AgentRunRecord; submissionId: string }> {
  const submission = getSubmissionById(submissionId);
  if (!submission) {
    throw new Error(`Submission ${submissionId} not found`);
  }

  const documents = getDocumentsForSubmission(submissionId);
  const appetiteGuide = getAppetiteGuide();
  const pasAccounts = listPasAccounts();

  const runId = `RUN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const runStart = Date.now();
  const startedAtIso = new Date().toISOString();

  const creds = getResolvedLlmCredentials();
  const useLiveLlm = !options?.forceDeterministic && creds.provider !== 'none' && Boolean(creds.apiKey);

  appendAuditEvent({
    submissionId,
    actorId: triggeredBy.id,
    actorName: triggeredBy.name,
    actorRole: triggeredBy.role,
    actorType: triggeredBy.role === 'SYSTEM' ? 'SYSTEM' : 'HUMAN',
    eventType: 'AGENT_RUN_STARTED',
    summary: `Initiated 4-agent underwriting triage pipeline (${runId}) using ${
      useLiveLlm ? `Live LLM (${creds.provider}/${creds.modelId})` : 'Deterministic Fallback Engine'
    }`,
    details: {
      runId,
      engineMode: useLiveLlm ? 'LIVE_LLM' : 'DETERMINISTIC_FALLBACK',
      provider: creds.provider,
      modelId: creds.modelId,
      appetiteGuideVersion: appetiteGuide.version,
      documentHashes: documents.map((d) => ({ filename: d.filename, sha256: d.sha256 })),
    },
  });

  const ctx: PipelineWorkspace = {
    submission,
    documents,
    appetiteGuide,
    pasAccounts,
    locations: [],
    lossRuns: [],
    lossYearsProvided: 0,
    lossValuationDate: '',
    discrepancies: [],
  };

  const steps: AgentStepTrace[] = [];
  let totalTokens = 0;
  let actualEngineMode: AgentRunRecord['engineMode'] = useLiveLlm ? 'LIVE_LLM' : 'DETERMINISTIC_FALLBACK';
  let actualProvider = useLiveLlm ? creds.provider : 'local-deterministic';
  let actualModelId = useLiveLlm ? creds.modelId : `tarnfield-rules-${appetiteGuide.version}`;
  let llmFallbackNote = '';

  const runAgentStep = async (params: {
    agentId: AgentStepTrace['agentId'];
    agentTitle: string;
    systemPrompt: string;
    userPrompt: string;
    tools: AgentToolDef[];
    deterministicRun: () => { summary: string; reasoning: string; toolCalls: ToolCallTrace[] };
    executeTool: (name: string, input: Record<string, unknown>) => Promise<unknown>;
    ensurePopulated: () => void;
    summarizeDeterministic: () => string;
  }) => {
    const s0 = Date.now();
    const sStart = new Date().toISOString();

    if (useLiveLlm && actualEngineMode === 'LIVE_LLM') {
      try {
        const res = await runLlmToolLoop({
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          tools: params.tools,
          executeTool: params.executeTool,
          maxSteps: 4,
        });
        totalTokens += res.totalTokens;
        // Guarantee workspace artifacts are populated even if LLM skipped an optional call
        params.ensurePopulated();
        steps.push({
          agentId: params.agentId,
          agentTitle: params.agentTitle,
          startedAt: sStart,
          completedAt: new Date().toISOString(),
          durationMs: Math.max(1, Date.now() - s0),
          summary: params.summarizeDeterministic(),
          reasoning: res.finalText || params.summarizeDeterministic(),
          toolCalls: res.toolCalls,
        });
        return;
      } catch (err) {
        // Transparently fall back if API key is invalid or rate-limited
        llmFallbackNote = `Live LLM call failed (${err instanceof Error ? err.message : String(err)}); completed via Deterministic Fallback.`;
        actualEngineMode = 'DETERMINISTIC_FALLBACK';
        actualProvider = 'local-deterministic (fallback)';
        actualModelId = `tarnfield-rules-${appetiteGuide.version}`;
      }
    }

    const det = params.deterministicRun();
    steps.push({
      agentId: params.agentId,
      agentTitle: params.agentTitle,
      startedAt: sStart,
      completedAt: new Date().toISOString(),
      durationMs: Math.max(1, Date.now() - s0),
      summary: det.summary,
      reasoning: llmFallbackNote ? `${det.reasoning} [${llmFallbackNote}]` : det.reasoning,
      toolCalls: det.toolCalls,
    });
  };

  // =========================================================================
  // AGENT 1: Intake & Document Extraction Agent
  // =========================================================================
  await runAgentStep({
    agentId: 'intake-extractor',
    agentTitle: 'Intake & Extraction Agent',
    systemPrompt:
      'You are Tarnfield Commercial Insurance Intake & Extraction Agent. Always invoke parse_submission_documents, parse_sov_workbook, and extract_and_reconcile_fields. Then write a crisp 2-3 sentence plain-text summary (no markdown tables) of extracted insured details, computed SOV TIV, and discrepancies. Never fabricate values.',
    userPrompt: `Process submission ${submission.id} from ${submission.brokerName} (${submission.brokerFirm}). Email subject: "${submission.emailSubject}". Documents attached: ${documents.map((d) => d.filename).join(', ')}.`,
    tools: [
      {
        name: 'parse_submission_documents',
        description: 'Reads attached PDF/text submission files, extracts ACORD fields and loss runs, and verifies SHA-256 hashes.',
        parameters: { type: 'object', properties: {} },
      },
      {
        name: 'parse_sov_workbook',
        description: 'Parses attached XLSX/CSV Statement of Values workbook into structured locations with COPE flags and true summed TIV.',
        parameters: { type: 'object', properties: {} },
      },
      {
        name: 'extract_and_reconcile_fields',
        description: 'Extracts normalized fields with document provenance and cross-checks Cover Note vs SOV vs Loss Runs for discrepancies.',
        parameters: { type: 'object', properties: {} },
      },
    ],
    executeTool: async (name) => {
      if (name === 'parse_submission_documents') return toolParseSubmissionDocuments(ctx);
      if (name === 'parse_sov_workbook') return toolParseSovWorkbook(ctx);
      if (name === 'extract_and_reconcile_fields') return toolExtractAndReconcile(ctx);
      throw new Error(`Unknown tool ${name}`);
    },
    ensurePopulated: () => {
      if (!ctx.extracted) {
        if (ctx.locations.length === 0) toolParseSovWorkbook(ctx);
        if (ctx.lossRuns.length === 0 && ctx.lossYearsProvided === 0) toolParseSubmissionDocuments(ctx);
        toolExtractAndReconcile(ctx);
      }
    },
    summarizeDeterministic: () =>
      `Extracted ${ctx.extracted?.namedInsured} (NAICS ${ctx.extracted?.naicsCode}), ${ctx.locations.length} SOV location(s) totaling $${(ctx.extracted?.calculatedSovTivUsd ?? 0).toLocaleString()}, ${ctx.lossRuns.length} loss run claim(s), and ${ctx.discrepancies.length} cross-document discrepancy(ies).`,
    deterministicRun: () => {
      const t1 = makeToolTrace('parse_submission_documents', { submissionId }, () =>
        toolParseSubmissionDocuments(ctx)
      );
      const t2 = makeToolTrace('parse_sov_workbook', { submissionId }, () => toolParseSovWorkbook(ctx));
      const t3 = makeToolTrace('extract_and_reconcile_fields', { submissionId }, () =>
        toolExtractAndReconcile(ctx)
      );
      const summary = `Extracted ${ctx.extracted?.namedInsured} (NAICS ${ctx.extracted?.naicsCode}), ${ctx.locations.length} SOV location(s) totaling $${(ctx.extracted?.calculatedSovTivUsd ?? 0).toLocaleString()}, ${ctx.lossRuns.length} claim(s), and ${ctx.discrepancies.length} discrepancy(ies).`;
      const reasoning =
        ctx.discrepancies.length > 0
          ? `Cross-document reconciliation flagged ${ctx.discrepancies.length} material discrepancy(ies): ${ctx.discrepancies
              .map((d) => `${d.field} (${d.valueA} vs ${d.valueB})`)
              .join('; ')}.`
          : `All attached PDFs and SOV workbook reconciled cleanly with source provenance attached to every extracted field.`;
      return { summary, reasoning, toolCalls: [t1.trace, t2.trace, t3.trace] };
    },
  });

  // =========================================================================
  // AGENT 2: Appetite, PAS Clearance & Hazard Agent
  // =========================================================================
  await runAgentStep({
    agentId: 'appetite-evaluator',
    agentTitle: 'Appetite, PAS & Hazard Agent',
    systemPrompt:
      'You are Tarnfield Appetite & Hazard Evaluation Agent. Call query_policy_admin_system and evaluate_appetite_and_authority. Then write a crisp 2-3 sentence plain-text summary (no markdown tables) citing exact rule IDs and required authority tier.',
    userPrompt: `Evaluate PAS clearance, NAICS appetite, COPE/CAT hazards, 5-year loss ratio, and underwriting authority tier for ${ctx.extracted?.namedInsured} (FEIN ${ctx.extracted?.fein}, NAICS ${ctx.extracted?.naicsCode}).`,
    tools: [
      {
        name: 'query_policy_admin_system',
        description: 'Queries Tarnfield Policy Admin System (PAS) by FEIN and Insured Name for broker clearance conflicts, active policies, or prior declinations.',
        parameters: { type: 'object', properties: {} },
      },
      {
        name: 'evaluate_appetite_and_authority',
        description: 'Evaluates NAICS appetite tier, TIV authority limits, COPE/CAT rules, and 5-year loss metrics against active Tarnfield Appetite Guide.',
        parameters: { type: 'object', properties: {} },
      },
    ],
    executeTool: async (name) => {
      if (name === 'query_policy_admin_system') return toolQueryPolicyAdminSystem(ctx);
      if (name === 'evaluate_appetite_and_authority') return toolEvaluateAppetiteAndAuthority(ctx);
      throw new Error(`Unknown tool ${name}`);
    },
    ensurePopulated: () => {
      if (!ctx.pasClearance) toolQueryPolicyAdminSystem(ctx);
      if (!ctx.appetiteEvaluation) toolEvaluateAppetiteAndAuthority(ctx);
    },
    summarizeDeterministic: () =>
      `PAS Clearance: ${ctx.pasClearance?.status}. Appetite: ${ctx.appetiteEvaluation?.overallTier} (Fit Score ${ctx.appetiteEvaluation?.score}/100). Required Authority: ${ctx.appetiteEvaluation?.requiredAuthorityTier}.`,
    deterministicRun: () => {
      const t1 = makeToolTrace(
        'query_policy_admin_system',
        { insuredName: ctx.extracted?.namedInsured, fein: ctx.extracted?.fein, brokerFirm: submission.brokerFirm },
        () => toolQueryPolicyAdminSystem(ctx)
      );
      const t2 = makeToolTrace(
        'evaluate_appetite_and_authority',
        { guideVersion: appetiteGuide.version, naicsCode: ctx.extracted?.naicsCode },
        () => toolEvaluateAppetiteAndAuthority(ctx)
      );
      const ev = ctx.appetiteEvaluation!;
      const summary = `PAS Clearance: ${ctx.pasClearance?.status}. Appetite: ${ev.overallTier} (Score ${ev.score}/100). Required Authority: ${ev.requiredAuthorityTier}.`;
      const reasoning =
        ev.authorityTriggers.length > 0
          ? `Triggered ${ev.authorityTriggers.length} escalation rule(s) under ${ev.guideVersion}: ${ev.authorityTriggers.join(' | ')}.`
          : `Passed all ${ev.guideVersion} appetite, COPE, loss ratio (${ev.lossMetrics.fiveYearLossRatioPct}%), and PAS clearance rules within Line Underwriter authority.`;
      return { summary, reasoning, toolCalls: [t1.trace, t2.trace] };
    },
  });

  // =========================================================================
  // AGENT 3: Completeness & Broker RFI Agent
  // =========================================================================
  await runAgentStep({
    agentId: 'completeness-checker',
    agentTitle: 'Completeness & Broker RFI Agent',
    systemPrompt:
      'You are Tarnfield Submission Completeness & Broker RFI Agent. Call check_completeness_and_draft_rfi to separate Hard Blockers from Binding Subjectivities. Respond in 2 concise plain-text sentences summarizing missing items and noting the RFI draft awaits Underwriting Assistant review.',
    userPrompt: `Check intake completeness for ${ctx.extracted?.namedInsured} (${submission.id}) and prepare a broker RFI if any hard blockers or discrepancies exist.`,
    tools: [
      {
        name: 'check_completeness_and_draft_rfi',
        description: 'Audits mandatory underwriting documents, 5-year loss run completeness, COPE fields, BOR letters, and drafts a broker follow-up email.',
        parameters: { type: 'object', properties: {} },
      },
    ],
    executeTool: async (name) => {
      if (name === 'check_completeness_and_draft_rfi') return toolCheckCompletenessAndDraftRfi(ctx);
      throw new Error(`Unknown tool ${name}`);
    },
    ensurePopulated: () => {
      if (!ctx.completenessCheck) toolCheckCompletenessAndDraftRfi(ctx);
    },
    summarizeDeterministic: () =>
      `Completeness ${ctx.completenessCheck?.completenessPct}% — ${ctx.completenessCheck?.hardBlockers.length} hard blocker(s), ${ctx.completenessCheck?.subjectivities.length} binding subjectivity(ies).`,
    deterministicRun: () => {
      const t1 = makeToolTrace('check_completeness_and_draft_rfi', { submissionId }, () =>
        toolCheckCompletenessAndDraftRfi(ctx)
      );
      const cc = ctx.completenessCheck!;
      const summary = `Completeness ${cc.completenessPct}% — ${cc.hardBlockers.length} hard blocker(s), ${cc.subjectivities.length} binding subjectivity(ies).`;
      const reasoning = cc.completeForQuoting
        ? `Submission meets all mandatory Tarnfield intake standards for formal underwriting decision.`
        : `Drafted broker RFI to ${submission.brokerEmail} requesting ${cc.hardBlockers
            .map((h) => h.field)
            .join(', ')}. Held for Underwriting Assistant review before sending.`;
      return { summary, reasoning, toolCalls: [t1.trace] };
    },
  });

  // =========================================================================
  // AGENT 4: Underwriting Triage & Recommendation Agent
  // =========================================================================
  await runAgentStep({
    agentId: 'triage-synthesizer',
    agentTitle: 'Underwriting Triage & Recommendation Agent',
    systemPrompt:
      'You are Tarnfield Underwriting Triage & Recommendation Agent. Call synthesize_underwriting_brief, then write a crisp 3-sentence plain-text underwriting memo (no markdown tables) explaining recommended disposition, authority tier, and top risk factors. You only recommend; a human underwriter decides.',
    userPrompt: `Synthesize the final Underwriting Decision Brief and recommendation for ${ctx.extracted?.namedInsured} (${submission.id}).`,
    tools: [
      {
        name: 'synthesize_underwriting_brief',
        description: 'Compiles the structured Underwriting Decision Brief, recommended disposition, authority routing, and indicative terms/subjectivities.',
        parameters: { type: 'object', properties: {} },
      },
    ],
    executeTool: async (name) => {
      if (name === 'synthesize_underwriting_brief') return toolSynthesizeRecommendation(ctx, runId);
      throw new Error(`Unknown tool ${name}`);
    },
    ensurePopulated: () => {
      if (!ctx.recommendation) toolSynthesizeRecommendation(ctx, runId);
    },
    summarizeDeterministic: () =>
      `Issued recommendation: ${ctx.recommendation?.disposition} (Authority: ${ctx.recommendation?.requiredAuthorityTier}, Confidence ${Math.round((ctx.recommendation?.confidence ?? 0) * 100)}%).`,
    deterministicRun: () => {
      const t1 = makeToolTrace('synthesize_underwriting_brief', { submissionId, runId }, () =>
        toolSynthesizeRecommendation(ctx, runId)
      );
      const rec = ctx.recommendation!;
      return {
        summary: `Issued recommendation: ${rec.disposition} (Authority: ${rec.requiredAuthorityTier}).`,
        reasoning: rec.executiveSummary,
        toolCalls: [t1.trace],
      };
    },
  });

  // If Live LLM produced a rich executive memo on step 4, attach it to executiveSummary while preserving structured data
  const step4 = steps[steps.length - 1];
  if (actualEngineMode === 'LIVE_LLM' && step4?.reasoning && step4.reasoning.length > 40 && ctx.recommendation) {
    ctx.recommendation.executiveSummary = step4.reasoning;
  }

  const completedAtIso = new Date().toISOString();
  const runRecord: AgentRunRecord = {
    id: runId,
    submissionId,
    startedAt: startedAtIso,
    completedAt: completedAtIso,
    durationMs: Math.max(1, Date.now() - runStart),
    engineMode: actualEngineMode,
    provider: actualProvider,
    modelId: actualModelId,
    appetiteGuideVersion: appetiteGuide.version,
    status: 'COMPLETED',
    totalTokens,
    inputDocumentHashes: documents.map((d) => ({ filename: d.filename, sha256: d.sha256 })),
    steps,
  };

  saveAgentRun(runRecord);

  // Determine next workflow status (NEVER auto-quote or auto-decline!)
  let nextStatus = submission.status;
  if (submission.status !== 'QUOTED' && submission.status !== 'DECLINED') {
    if (ctx.recommendation?.disposition === 'REQUEST_INFO' || ctx.discrepancies.length > 0) {
      nextStatus = 'NEEDS_UA_REVIEW';
    } else {
      nextStatus = 'READY_FOR_UW';
    }
  }

  const updatedSubmission = {
    ...submission,
    status: nextStatus,
    assignedUwId: ctx.recommendation?.assignedUwSuggestionId ?? submission.assignedUwId,
    requiredAuthorityTier: ctx.appetiteEvaluation?.requiredAuthorityTier ?? 'UW',
    extractedData: ctx.extracted ?? submission.extractedData,
    locations: ctx.locations,
    lossRuns: ctx.lossRuns,
    discrepancies: ctx.discrepancies,
    appetiteEvaluation: ctx.appetiteEvaluation ?? null,
    completenessCheck: ctx.completenessCheck ?? null,
    pasClearance: ctx.pasClearance ?? null,
    recommendation: ctx.recommendation ?? null,
    latestAgentRunId: runId,
  };

  upsertSubmission(updatedSubmission);

  appendAuditEvent({
    submissionId,
    actorId: 'tarnfield-agent-pipeline',
    actorName: 'Tarnfield 4-Agent Triage Pipeline',
    actorRole: 'AGENT',
    actorType: 'AGENT',
    eventType: 'AGENT_RECOMMENDATION_ISSUED',
    summary: `Agent recommendation issued: ${ctx.recommendation?.disposition} (Authority: ${ctx.recommendation?.requiredAuthorityTier}, Appetite: ${ctx.appetiteEvaluation?.overallTier}, Score: ${ctx.appetiteEvaluation?.score}/100). Awaiting human decision.`,
    details: {
      runId,
      engineMode: actualEngineMode,
      modelId: actualModelId,
      appetiteGuideVersion: appetiteGuide.version,
      recommendedDisposition: ctx.recommendation?.disposition,
      requiredAuthorityTier: ctx.recommendation?.requiredAuthorityTier,
      authorityTriggers: ctx.appetiteEvaluation?.authorityTriggers ?? [],
      discrepancyIds: ctx.discrepancies.map((d) => d.id),
      hardBlockerIds: ctx.completenessCheck?.hardBlockers.map((h) => h.id) ?? [],
      pasClearanceStatus: ctx.pasClearance?.status,
    },
  });

  return { run: runRecord, submissionId };
}
