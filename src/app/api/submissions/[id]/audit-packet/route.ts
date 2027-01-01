import { NextResponse } from 'next/server';
import { buildRegulatoryAuditPdf } from '@/lib/audit-packet';
import {
  getAgentRunsForSubmission,
  getAuditEvents,
  getSubmissionById,
  verifyAuditLedgerIntegrity,
} from '@/lib/db';
import { ensureSeeded } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const { id } = await context.params;
  const submission = getSubmissionById(id);
  if (!submission) {
    return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
  }

  const { searchParams } = new URL(req.url);
  const format = (searchParams.get('format') || 'pdf').toLowerCase();

  const agentRuns = getAgentRunsForSubmission(id);
  const auditEvents = getAuditEvents(id, 500);
  const chainStatus = verifyAuditLedgerIntegrity();

  if (format === 'json') {
    const packet = {
      schemaVersion: 'tarnfield-audit-packet/1.0',
      generatedAt: new Date().toISOString(),
      ledgerIntegrity: chainStatus,
      submission,
      agentRuns,
      auditEvents,
    };
    return new NextResponse(JSON.stringify(packet, null, 2), {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="${id}_Regulatory_Audit_Packet.json"`,
      },
    });
  }

  const pdfBytes = await buildRegulatoryAuditPdf({
    submission,
    agentRuns,
    auditEvents,
    chainStatus,
  });

  return new NextResponse(Buffer.from(pdfBytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${id}_Regulatory_Audit_Packet.pdf"`,
    },
  });
}
