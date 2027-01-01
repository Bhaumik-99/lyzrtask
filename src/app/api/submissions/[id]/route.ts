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

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const { id } = await context.params;
  const submission = getSubmissionById(id);
  if (!submission) {
    return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
  }
  const agentRuns = getAgentRunsForSubmission(id);
  const auditEvents = getAuditEvents(id, 200);
  return NextResponse.json({ submission, agentRuns, auditEvents });
}

export async function PATCH(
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
    action: 'EDIT_FIELD' | 'RESOLVE_DISCREPANCY' | 'ROUTE_TO_UW';
    fieldKey?: string;
    newValue?: string | number | boolean;
    reason?: string;
    discrepancyId?: string;
    assignedUwId?: string;
  };

  const actor = getPersonaById(body.actorId || 'ua-priya');

  if (body.action === 'EDIT_FIELD' && body.fieldKey && submission.extractedData) {
    const key = body.fieldKey;
    const record = submission.extractedData as unknown as Record<string, unknown>;
    const prevValue = record[key];
    const numericFields = new Set([
      'propertyLimitRequested',
      'deductibleRequested',
      'targetPremiumUsd',
      'annualRevenueUsd',
      'employeeCount',
      'reportedTivUsd',
      'calculatedSovTivUsd',
      'lossRunsYearsProvided',
    ]);
    const parsedNew = numericFields.has(key) ? Number(body.newValue) : body.newValue;
    record[key] = parsedNew;

    const existingProv = submission.extractedData.provenance[key] ?? {
      documentName: 'Manual Entry',
      location: 'Workbench',
      snippet: 'Updated by user',
      confidence: 1,
    };
    submission.extractedData.provenance[key] = {
      ...existingProv,
      confidence: 1,
      editedByHuman: {
        actorName: actor.name,
        editedAt: new Date().toISOString(),
        previousValue: String(prevValue ?? ''),
        reason: body.reason || 'Verified against source documentation',
      },
    };

    upsertSubmission(submission);
    appendAuditEvent({
      submissionId: id,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      actorType: 'HUMAN',
      eventType: 'FIELD_EDITED_BY_HUMAN',
      summary: `Updated extracted field "${key}" from "${String(prevValue ?? '')}" to "${String(parsedNew ?? '')}".`,
      details: {
        fieldKey: key,
        previousValue: prevValue,
        newValue: parsedNew,
        reason: body.reason || 'Verified against source documentation',
      },
    });
  } else if (body.action === 'RESOLVE_DISCREPANCY' && body.discrepancyId) {
    const disc = submission.discrepancies.find((d) => d.id === body.discrepancyId);
    if (disc) {
      disc.resolved = true;
      upsertSubmission(submission);
      appendAuditEvent({
        submissionId: id,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        actorType: 'HUMAN',
        eventType: 'FIELD_EDITED_BY_HUMAN',
        summary: `Marked discrepancy ${disc.id} (${disc.field}) resolved: ${body.reason || 'Reconciled with broker'}`,
        details: { discrepancyId: disc.id, reason: body.reason || 'Reconciled with broker' },
      });
    }
  } else if (body.action === 'ROUTE_TO_UW') {
    if (body.assignedUwId) {
      submission.assignedUwId = body.assignedUwId;
    }
    if (submission.status !== 'QUOTED' && submission.status !== 'DECLINED') {
      submission.status = 'READY_FOR_UW';
    }
    upsertSubmission(submission);
    appendAuditEvent({
      submissionId: id,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      actorType: 'HUMAN',
      eventType: 'ROUTED_TO_UNDERWRITER',
      summary: `Routed submission to underwriter (${submission.assignedUwId}) as READY_FOR_UW.`,
      details: { assignedUwId: submission.assignedUwId, note: body.reason || '' },
    });
  }

  return NextResponse.json({
    submission: getSubmissionById(id),
    agentRuns: getAgentRunsForSubmission(id),
    auditEvents: getAuditEvents(id, 200),
  });
}
