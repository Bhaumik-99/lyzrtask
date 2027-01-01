import { NextResponse } from 'next/server';
import {
  appendAuditEvent,
  getAgentRunsForSubmission,
  getAuditEvents,
  getSubmissionById,
  listPasAccounts,
  upsertPasAccount,
  upsertSubmission,
} from '@/lib/db';
import { canPersonaApproveQuote, getPersonaById } from '@/lib/domain/authority';
import { ensureSeeded } from '@/lib/seed';
import type { AuthorityTier, UnderwriterDecision } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const { id } = await context.params;
  const submission = getSubmissionById(id);
  if (!submission) {
    return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
  }

  const body = (await req.json()) as {
    actorId: string;
    disposition: 'QUOTE' | 'DECLINE' | 'REFER';
    rationale: string;
    reasonCodes?: string[];
    overrideJustification?: string;
    referredToTier?: AuthorityTier;
    quotedPremiumUsd?: number;
    deductibleUsd?: number;
    subjectivities?: string[];
  };

  const actor = getPersonaById(body.actorId || '');
  if (!actor.canDecide) {
    return NextResponse.json(
      {
        error: `${actor.name} (${actor.title}) does not hold underwriting decision authority. Switch to an Underwriter, Senior Underwriter, or CUO.`,
      },
      { status: 403 }
    );
  }

  if (!body.rationale || body.rationale.trim().length < 12) {
    return NextResponse.json(
      { error: 'Regulatory compliance requires a written decision rationale (minimum 12 characters).' },
      { status: 400 }
    );
  }

  const effectiveTiv = Math.max(
    submission.extractedData?.calculatedSovTivUsd || 0,
    submission.extractedData?.reportedTivUsd || 0
  );

  // Enforce authority limits for QUOTE decisions
  if (body.disposition === 'QUOTE') {
    const authCheck = canPersonaApproveQuote(actor, submission.requiredAuthorityTier, effectiveTiv);
    if (!authCheck.allowed) {
      return NextResponse.json({ error: authCheck.reason }, { status: 403 });
    }
  }

  const agentRec = submission.recommendation?.disposition ?? null;
  const humanOverrodeAgent = agentRec !== null && agentRec !== body.disposition;

  if (humanOverrodeAgent && (!body.overrideJustification || body.overrideJustification.trim().length < 10)) {
    return NextResponse.json(
      {
        error: `Decision (${body.disposition}) differs from agent recommendation (${agentRec}). Compliance requires an explicit override justification.`,
      },
      { status: 400 }
    );
  }

  const decision: UnderwriterDecision = {
    disposition: body.disposition,
    decidedById: actor.id,
    decidedByName: actor.name,
    decidedByRole: actor.role,
    decidedAt: new Date().toISOString(),
    rationale: body.rationale.trim(),
    reasonCodes: body.reasonCodes ?? [],
    humanOverrodeAgent,
    overrideJustification: body.overrideJustification?.trim() || undefined,
    referredToTier: body.disposition === 'REFER' ? body.referredToTier || 'SENIOR_UW' : undefined,
    quoteTerms:
      body.disposition === 'QUOTE'
        ? {
            quotedPremiumUsd: body.quotedPremiumUsd,
            deductibleUsd: body.deductibleUsd,
            subjectivities: body.subjectivities ?? [],
          }
        : undefined,
    agentRecommendationAtDecision: agentRec,
  };

  submission.decision = decision;
  if (body.disposition === 'QUOTE') {
    submission.status = 'QUOTED';
  } else if (body.disposition === 'DECLINE') {
    submission.status = 'DECLINED';
  } else {
    submission.status = 'REFERRED';
    submission.requiredAuthorityTier = body.referredToTier || 'SENIOR_UW';
    submission.assignedUwId =
      submission.requiredAuthorityTier === 'CUO' ? 'cuo-dana' : 'suw-marcus';
  }

  upsertSubmission(submission);

  // Mirror decision status to PAS stand-in if already synced
  if (submission.pasSync.synced && submission.pasSync.pasSubmissionId) {
    const pasAccounts = listPasAccounts();
    const linked = pasAccounts.find((a) => a.linkedSubmissionId === submission.id);
    if (linked) {
      linked.status =
        body.disposition === 'QUOTE'
          ? 'QUOTED'
          : body.disposition === 'DECLINE'
            ? 'DECLINED'
            : 'REFERRED';
      if (body.disposition === 'QUOTE' && body.quotedPremiumUsd) {
        linked.premiumUsd = body.quotedPremiumUsd;
      }
      linked.notes = `Updated by ${actor.name} (${actor.role}): ${body.disposition} — ${body.rationale.trim().slice(0, 140)}`;
      linked.updatedAt = decision.decidedAt;
      upsertPasAccount(linked);
    }
  }

  appendAuditEvent({
    submissionId: id,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    actorType: 'HUMAN',
    eventType: 'HUMAN_DECISION_RECORDED',
    summary: `${actor.name} (${actor.role}) signed off ${body.disposition}${
      humanOverrodeAgent ? ` [OVERRIDE vs Agent ${agentRec}]` : ''
    }.`,
    details: {
      disposition: body.disposition,
      reasonCodes: decision.reasonCodes,
      rationale: decision.rationale,
      humanOverrodeAgent,
      agentRecommendationAtDecision: agentRec,
      overrideJustification: decision.overrideJustification ?? null,
      referredToTier: decision.referredToTier ?? null,
      quoteTerms: decision.quoteTerms ?? null,
      effectiveTivUsd: effectiveTiv,
      requiredAuthorityTier: submission.requiredAuthorityTier,
      latestAgentRunId: submission.latestAgentRunId,
    },
  });

  return NextResponse.json({
    submission: getSubmissionById(id),
    agentRuns: getAgentRunsForSubmission(id),
    auditEvents: getAuditEvents(id, 200),
  });
}
