import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { runUnderwritingAgentPipeline } from '@/lib/agents/orchestrator';
import {
  appendAuditEvent,
  getStorageDir,
  getSubmissionById,
  insertDocument,
  listSubmissions,
  upsertSubmission,
} from '@/lib/db';
import { getPersonaById } from '@/lib/domain/authority';
import {
  classifyDocumentType,
  extractTextFromPdfBuffer,
  parseSovSpreadsheetBuffer,
  sha256Buffer,
} from '@/lib/domain/parsers';
import { ensureSeeded } from '@/lib/seed';
import type { SubmissionDocument, SubmissionRecord } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  await ensureSeeded();
  const submissions = listSubmissions();
  return NextResponse.json({ submissions });
}

export async function POST(req: Request) {
  await ensureSeeded();
  const formData = await req.formData();

  const brokerName = String(formData.get('brokerName') || 'Independent Producer').trim();
  const brokerFirm = String(formData.get('brokerFirm') || 'Brokerage Partner').trim();
  const brokerEmail = String(formData.get('brokerEmail') || 'broker@example.com').trim();
  const emailSubject = String(formData.get('emailSubject') || 'New Commercial Submission').trim();
  const emailBody = String(formData.get('emailBody') || '').trim();
  const actorId = String(formData.get('actorId') || 'ua-priya');
  const autoRun = String(formData.get('autoRun') || 'true') !== 'false';

  const actor = getPersonaById(actorId);
  const seqNum = 424 + Math.floor(Math.random() * 500);
  const id = `SUB-2026-${seqNum}`;
  const now = new Date();
  const slaDue = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const sub: SubmissionRecord = {
    id,
    receivedAt: now.toISOString(),
    slaDueAt: slaDue.toISOString(),
    status: 'RECEIVED',
    assignedUaId: 'ua-priya',
    assignedUwId: 'uw-elena',
    requiredAuthorityTier: 'UW',
    brokerName,
    brokerFirm,
    brokerEmail,
    emailSubject,
    emailBody,
    extractedData: null,
    locations: [],
    lossRuns: [],
    discrepancies: [],
    appetiteEvaluation: null,
    completenessCheck: null,
    pasClearance: null,
    recommendation: null,
    decision: null,
    rfiHistory: [],
    pasSync: {
      synced: false,
      pasSubmissionId: null,
      syncedAt: null,
      syncedByName: null,
      lastPayloadHash: null,
    },
    latestAgentRunId: null,
  };

  upsertSubmission(sub);
  appendAuditEvent({
    submissionId: id,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    actorType: 'HUMAN',
    eventType: 'SUBMISSION_RECEIVED',
    summary: `Ingested new broker submission "${emailSubject}" from ${brokerName} (${brokerFirm}).`,
    details: { brokerName, brokerFirm, brokerEmail },
  });

  const files = formData.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  const subDir = path.join(getStorageDir(), id);
  fs.mkdirSync(subDir, { recursive: true });

  const savedDocs: SubmissionDocument[] = [];

  for (const file of files) {
    const arrayBuf = await file.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = path.join(subDir, safeName);
    fs.writeFileSync(storagePath, buf);

    const sha256 = sha256Buffer(buf);
    const lower = safeName.toLowerCase();
    let extractedText = '';
    let pageOrRowCount = 1;

    if (lower.endsWith('.pdf')) {
      const pdfRes = await extractTextFromPdfBuffer(buf);
      extractedText = pdfRes.text;
      pageOrRowCount = pdfRes.pages;
    } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
      const sovRes = parseSovSpreadsheetBuffer(buf, safeName);
      extractedText = sovRes.textSummary;
      pageOrRowCount = sovRes.rowCount;
    } else {
      extractedText = buf.toString('utf8');
    }

    const doc: SubmissionDocument = {
      id: `DOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      submissionId: id,
      filename: safeName,
      mimeType: file.type || 'application/octet-stream',
      docType: classifyDocumentType(safeName, extractedText),
      sizeBytes: buf.length,
      sha256,
      storagePath,
      extractedText,
      pageOrRowCount,
      uploadedAt: new Date().toISOString(),
    };
    insertDocument(doc);
    savedDocs.push(doc);
  }

  // Also persist cover email as a searchable document if emailBody provided
  if (emailBody) {
    const coverBuf = Buffer.from(
      `From: ${brokerName} <${brokerEmail}>\nOrganization: ${brokerFirm}\nSubject: ${emailSubject}\n\n${emailBody}`,
      'utf8'
    );
    const coverPath = path.join(subDir, 'Broker_Cover_Email.txt');
    fs.writeFileSync(coverPath, coverBuf);
    const coverDoc: SubmissionDocument = {
      id: `DOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      submissionId: id,
      filename: 'Broker_Cover_Email.txt',
      mimeType: 'text/plain',
      docType: 'COVER_NOTE',
      sizeBytes: coverBuf.length,
      sha256: sha256Buffer(coverBuf),
      storagePath: coverPath,
      extractedText: coverBuf.toString('utf8'),
      pageOrRowCount: 1,
      uploadedAt: new Date().toISOString(),
    };
    insertDocument(coverDoc);
    savedDocs.push(coverDoc);
  }

  appendAuditEvent({
    submissionId: id,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    actorType: 'HUMAN',
    eventType: 'DOCUMENT_INGESTED',
    summary: `Uploaded and SHA-256 hashed ${savedDocs.length} document(s).`,
    details: {
      documents: savedDocs.map((d) => ({
        filename: d.filename,
        docType: d.docType,
        sha256: d.sha256,
        sizeBytes: d.sizeBytes,
      })),
    },
  });

  if (autoRun) {
    await runUnderwritingAgentPipeline(id, {
      id: actor.id,
      name: actor.name,
      role: actor.role,
    });
  }

  const finalSub = getSubmissionById(id);
  return NextResponse.json({ submission: finalSub }, { status: 201 });
}
