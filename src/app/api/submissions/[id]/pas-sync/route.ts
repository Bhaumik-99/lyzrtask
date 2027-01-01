import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  appendAuditEvent,
  getAgentRunsForSubmission,
  getAuditEvents,
  getSubmissionById,
  upsertPasAccount,
  upsertSubmission,
} from '@/lib/db';
import { getPersonaById } from '@/lib/domain/authority';
import { ensureSeeded } from '@/lib/seed';
import type { PasAccountRecord } from '@/lib/types';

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

  const body = (await req.json()) as { actorId?: string };
  const actor = getPersonaById(body.actorId || 'ua-priya');
  if (!actor.canSyncPas) {
    return NextResponse.json({ error: `${actor.title} does not have PAS write access.` }, { status: 403 });
  }

  const ext = submission.extractedData;
  if (!ext) {
    return NextResponse.json({ error: 'Run intake extraction before syncing to PAS.' }, { status: 400 });
  }

  const pasSubmissionId =
    submission.pasSync.pasSubmissionId || `PAS-SUB-${88420 + Math.floor(Math.random() * 500)}`;
  const now = new Date().toISOString();
  const tivUsd = Math.max(ext.calculatedSovTivUsd || 0, ext.reportedTivUsd || 0);

  const payloadHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ insured: ext.namedInsured, fein: ext.fein, tivUsd, naics: ext.naicsCode }))
    .digest('hex')
    .slice(0, 16);

  const pasRecord: PasAccountRecord = {
    accountId: `PAS-ACCT-${submission.id.slice(-4)}`,
    insuredName: ext.namedInsured,
    fein: ext.fein || 'PENDING',
    naicsCode: ext.naicsCode,
    state: ext.headquartersState,
    recordType: 'SYNCED_INTAKE',
    policyOrRefNumber: pasSubmissionId,
    brokerFirm: submission.brokerFirm,
    brokerContact: submission.brokerName,
    tivUsd,
    premiumUsd: submission.decision?.quoteTerms?.quotedPremiumUsd ?? ext.targetPremiumUsd,
    effectiveDate: ext.effectiveDate,
    status: submission.status,
    notes: `Synced from Tarnfield Underwriting Workbench by ${actor.name} (${actor.role}). ${submission.locations.length} location(s), ${submission.lossRuns.length} loss record(s).`,
    linkedSubmissionId: submission.id,
    updatedAt: now,
  };

  upsertPasAccount(pasRecord);

  submission.pasSync = {
    synced: true,
    pasSubmissionId,
    syncedAt: now,
    syncedByName: actor.name,
    lastPayloadHash: payloadHash,
  };
  upsertSubmission(submission);

  appendAuditEvent({
    submissionId: id,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    actorType: 'HUMAN',
    eventType: 'PAS_SYNCED',
    summary: `Synced verified underwriting intake record to Tarnfield Policy Admin System (${pasSubmissionId}).`,
    details: {
      pasSubmissionId,
      accountId: pasRecord.accountId,
      tivUsd,
      payloadHash,
    },
  });

  return NextResponse.json({
    pasRecord,
    submission: getSubmissionById(id),
    agentRuns: getAgentRunsForSubmission(id),
    auditEvents: getAuditEvents(id, 200),
  });
}
