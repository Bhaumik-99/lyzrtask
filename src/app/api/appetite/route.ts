import { NextResponse } from 'next/server';
import { appendAuditEvent, getAppetiteGuide, saveAppetiteGuide } from '@/lib/db';
import type { AppetiteGuideConfig } from '@/lib/domain/appetite';
import { AUTHORITY_MATRIX, DECLINATION_REASON_CODES, getPersonaById } from '@/lib/domain/authority';
import { ensureSeeded } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureSeeded();
  return NextResponse.json({
    guide: getAppetiteGuide(),
    authorityMatrix: AUTHORITY_MATRIX,
    declinationCodes: DECLINATION_REASON_CODES,
  });
}

export async function PATCH(req: Request) {
  await ensureSeeded();
  const body = (await req.json()) as {
    actorId?: string;
    updates: Partial<AppetiteGuideConfig>;
  };

  const actor = getPersonaById(body.actorId || 'cuo-dana');
  if (actor.role !== 'CUO' && actor.role !== 'SENIOR_UW') {
    return NextResponse.json(
      { error: 'Only CUO or Senior Underwriter may modify Appetite Guide parameters.' },
      { status: 403 }
    );
  }

  const current = getAppetiteGuide();
  const next: AppetiteGuideConfig = {
    ...current,
    ...body.updates,
  };
  saveAppetiteGuide(next);

  appendAuditEvent({
    submissionId: 'GLOBAL-GOVERNANCE',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    actorType: 'HUMAN',
    eventType: 'APPETITE_GUIDE_UPDATED',
    summary: `Updated Tarnfield Appetite Guide (${next.version}) thresholds.`,
    details: { updatedKeys: Object.keys(body.updates || {}), version: next.version },
  });

  return NextResponse.json({ guide: next });
}
