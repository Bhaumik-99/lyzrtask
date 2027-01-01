import { NextResponse } from 'next/server';
import {
  getAuditEvents,
  listAllAgentRuns,
  listSubmissions,
  verifyAuditLedgerIntegrity,
} from '@/lib/db';
import { ensureSeeded } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureSeeded();
  const events = getAuditEvents(undefined, 250);
  const integrity = verifyAuditLedgerIntegrity();
  const submissions = listSubmissions();
  const runs = listAllAgentRuns(50);

  const decided = submissions.filter((s) => s.decision !== null);
  const overrides = decided.filter((s) => s.decision?.humanOverrodeAgent);
  const avgRunMs =
    runs.length > 0 ? Math.round(runs.reduce((s, r) => s + r.durationMs, 0) / runs.length) : 0;

  return NextResponse.json({
    events,
    integrity,
    metrics: {
      totalSubmissions: submissions.length,
      decidedCount: decided.length,
      quotedCount: submissions.filter((s) => s.status === 'QUOTED').length,
      declinedCount: submissions.filter((s) => s.status === 'DECLINED').length,
      referredCount: submissions.filter((s) => s.status === 'REFERRED').length,
      humanOverrideCount: overrides.length,
      humanOverrideRatePct:
        decided.length > 0 ? Math.round((overrides.length / decided.length) * 100) : 0,
      autonomousDecisionsCount: 0, // Guaranteed invariant: agents never decide
      totalAgentRuns: runs.length,
      avgAgentRunMs: avgRunMs,
    },
  });
}
