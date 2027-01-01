import { NextResponse } from 'next/server';
import { getLlmRuntimeConfig } from '@/lib/agents/llm';
import { getDb, verifyAuditLedgerIntegrity } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    getDb();
    const integrity = verifyAuditLedgerIntegrity();
    const llm = getLlmRuntimeConfig();
    return NextResponse.json({
      status: 'ok',
      service: 'tarnfield-underwriting-workbench',
      nodeVersion: process.version,
      ledgerValid: integrity.valid,
      ledgerEvents: integrity.checkedCount,
      engineMode: llm.hasApiKey ? 'LIVE_LLM' : 'DETERMINISTIC_FALLBACK',
      provider: llm.provider,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: 'error',
        error: err instanceof Error ? err.message : 'Health check failed',
      },
      { status: 500 }
    );
  }
}
