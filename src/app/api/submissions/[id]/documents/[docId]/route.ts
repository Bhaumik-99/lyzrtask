import fs from 'node:fs';
import { NextResponse } from 'next/server';
import { getDocumentById } from '@/lib/db';
import { ensureSeeded } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; docId: string }> }
) {
  await ensureSeeded();
  const { id, docId } = await context.params;
  const doc = getDocumentById(docId);
  if (!doc || doc.submissionId !== id) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }
  if (!fs.existsSync(doc.storagePath)) {
    return NextResponse.json({ error: 'File no longer on disk' }, { status: 404 });
  }
  const bytes = fs.readFileSync(doc.storagePath);
  return new NextResponse(bytes, {
    headers: {
      'Content-Type': doc.mimeType,
      'Content-Disposition': `attachment; filename="${doc.filename}"`,
    },
  });
}
