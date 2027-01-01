import { NextResponse } from 'next/server';
import { runUnderwritingAgentPipeline } from '@/lib/agents/orchestrator';
import { getAgentRunsForSubmission, getAuditEvents, getSubmissionById } from '@/lib/db';
import { getPersonaById } from '@/lib/domain/authority';
import { ensureSeeded } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const { id } = await context.params;
  let actorId = 'ua-priya';
  try {
    const body = (await req.json()) as { actorId?: string };
    if (body.actorId) actorId = body.actorId;
  } catch {
    // optional JSON body
  }
  const actor = getPersonaById(actorId);

  try {
    const { run } = await runUnderwritingAgentPipeline(id, {
      id: actor.id,
      name: actor.name,
      role: actor.role,
    });
    return NextResponse.json({
      run,
      submission: getSubmissionById(id),
      agentRuns: getAgentRunsForSubmission(id),
      auditEvents: getAuditEvents(id, 200),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Agent run failed' },
      { status: 500 }
    );
  }
}
