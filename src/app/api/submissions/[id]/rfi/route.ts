import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  appendAuditEvent,
  getAgentRunsForSubmission,
  getAuditEvents,
  getSubmissionById,
  upsertSubmission,
} from '@/lib/db';
import { getPersonaById } from '@/lib/domain/authority';
import { ensureSeeded } from '@/lib/seed';
import type { RfiRecord } from '@/lib/types';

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
    toEmail: string;
    subject: string;
    body: string;
    itemsRequested?: string[];
  };

  const actor = getPersonaById(body.actorId || 'ua-priya');
  if (!actor.canSendRfi) {
    return NextResponse.json({ error: `${actor.title} cannot send broker RFIs.` }, { status: 403 });
  }

  const rfi: RfiRecord = {
    id: `RFI-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    sentAt: new Date().toISOString(),
    sentById: actor.id,
    sentByName: actor.name,
    toEmail: body.toEmail || submission.brokerEmail,
    subject: body.subject,
    body: body.body,
    itemsRequested:
      body.itemsRequested ??
      submission.completenessCheck?.hardBlockers.map((h) => h.field) ??
      [],
  };

  submission.rfiHistory = [rfi, ...(submission.rfiHistory ?? [])];
  if (submission.status !== 'QUOTED' && submission.status !== 'DECLINED') {
    submission.status = 'AWAITING_RFI';
  }
  upsertSubmission(submission);

  appendAuditEvent({
    submissionId: id,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    actorType: 'HUMAN',
    eventType: 'RFI_SENT_TO_BROKER',
    summary: `Sent broker RFI (${rfi.id}) to ${rfi.toEmail} requesting ${rfi.itemsRequested.length} item(s).`,
    details: {
      rfiId: rfi.id,
      toEmail: rfi.toEmail,
      subject: rfi.subject,
      itemsRequested: rfi.itemsRequested,
    },
  });

  return NextResponse.json({
    rfi,
    submission: getSubmissionById(id),
    agentRuns: getAgentRunsForSubmission(id),
    auditEvents: getAuditEvents(id, 200),
  });
}
