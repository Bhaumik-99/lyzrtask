import { NextResponse } from 'next/server';
import { listPasAccounts } from '@/lib/db';
import { ensureSeeded } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureSeeded();
  return NextResponse.json({ accounts: listPasAccounts() });
}
