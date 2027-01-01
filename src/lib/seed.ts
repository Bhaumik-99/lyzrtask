import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runUnderwritingAgentPipeline } from '@/lib/agents/orchestrator';
import {
  appendAuditEvent,
  getDb,
  getSubmissionById,
  insertDocument,
  listSubmissions,
  upsertSubmission,
} from '@/lib/db';
import {
  classifyDocumentType,
  extractTextFromPdfBuffer,
  parseSovSpreadsheetBuffer,
  sha256Buffer,
} from '@/lib/domain/parsers';
import type { SubmissionDocument, SubmissionRecord } from '@/lib/types';

interface SeedMeta {
  id: string;
  folder: string;
  receivedAt: string;
  slaDueAt: string;
  brokerName: string;
  brokerFirm: string;
  brokerEmail: string;
  emailSubject: string;
  emailBody: string;
  assignedUaId: string;
  assignedUwId: string;
  preDecide?: boolean;
}

const SEED_METAS: SeedMeta[] = [
  {
    id: 'SUB-2026-0418',
    folder: 'SUB-2026-0418',
    receivedAt: '2026-04-15T13:12:00Z',
    slaDueAt: '2026-04-16T13:12:00Z',
    brokerName: 'Sarah Jenkins',
    brokerFirm: 'Marsh & McLennan Agency',
    brokerEmail: 'sarah.jenkins@marshmma.com',
    emailSubject: 'New Submission: Heartland Precision Machining LLC - Property & GL (Eff 06/01/2026)',
    emailBody:
      'Hi Tarnfield Underwriting Team,\n\nPlease find attached our complete Property and General Liability submission for Heartland Precision Machining LLC. Two modern, 100% sprinklered CNC machining plants in Columbus and Dayton, OH. Reported TIV: $7,800,000. Target Premium: $62,000. All 5-year currently valued loss runs, signed ACORD 125/140, and SOV workbook are attached.\n\nThanks, Sarah Jenkins, CPCU - Marsh & McLennan Agency',
    assignedUaId: 'ua-priya',
    assignedUwId: 'uw-elena',
  },
  {
    id: 'SUB-2026-0419',
    folder: 'SUB-2026-0419',
    receivedAt: '2026-04-15T11:40:00Z',
    slaDueAt: '2026-04-16T11:40:00Z',
    brokerName: 'Kevin Albright',
    brokerFirm: 'Willis Towers Watson',
    brokerEmail: 'kevin.albright@wtwco.com',
    emailSubject: 'Urgent Market Quote: Coastal Cold Storage Partners LP - Property/GL ($18.5M TIV)',
    emailBody:
      'Team,\n\nSubmitting Coastal Cold Storage Partners LP for a 06/15/2026 effective date. Three temperature-controlled food distribution warehouses in Charleston SC and Savannah GA. Reported TIV: $18,500,000. Target Premium: $148,000. Account has clean housekeeping and no losses over $25,000 in the past five years per client representation.\n\nBest, Kevin Albright - WTW',
    assignedUaId: 'ua-priya',
    assignedUwId: 'suw-marcus',
  },
  {
    id: 'SUB-2026-0420',
    folder: 'SUB-2026-0420',
    receivedAt: '2026-04-15T09:22:00Z',
    slaDueAt: '2026-04-16T09:22:00Z',
    brokerName: 'Tessa Lindholm',
    brokerFirm: 'HUB International',
    brokerEmail: 'tessa.lindholm@hubinternational.com',
    emailSubject: 'Submission: Summit Hospitality Group Inc. - Colorado Boutique Hotels',
    emailBody:
      'Hello Tarnfield,\n\nAttached is the submission for Summit Hospitality Group Inc. covering 4 boutique interior-corridor hotels in Denver and Boulder, CO. Reported TIV: $9,800,000. Target Premium: $84,000. Note: Client is still pulling 2021-2022 loss runs from prior carrier, so 3 years are attached for now. Also awaiting final signature on ACORD 125.\n\nRegards, Tessa Lindholm - HUB International',
    assignedUaId: 'ua-priya',
    assignedUwId: 'uw-elena',
  },
  {
    id: 'SUB-2026-0421',
    folder: 'SUB-2026-0421',
    receivedAt: '2026-04-15T08:05:00Z',
    slaDueAt: '2026-04-16T08:05:00Z',
    brokerName: 'Raymond Castillo',
    brokerFirm: 'USI Insurance Services',
    brokerEmail: 'raymond.castillo@usi.com',
    emailSubject: 'New Business: Apex Pyrotechnics & Event Staging Corp. - Property & GL',
    emailBody:
      'Hi Tarnfield,\n\nTesting market appetite for Apex Pyrotechnics & Event Staging Corp. based in Austin, TX. They store commercial display fireworks and execute outdoor municipal pyrotechnic shows. Reported TIV: $5,400,000. Target Premium: $135,000.\n\nRaymond Castillo - USI',
    assignedUaId: 'ua-priya',
    assignedUwId: 'cuo-dana',
  },
  {
    id: 'SUB-2026-0422',
    folder: 'SUB-2026-0422',
    receivedAt: '2026-04-14T16:50:00Z',
    slaDueAt: '2026-04-15T16:50:00Z',
    brokerName: 'Jordan Vance-Keller',
    brokerFirm: 'Lockton Companies',
    brokerEmail: 'jvancekeller@lockton.com',
    emailSubject: 'New Submission: Red Oak Logistics & Distribution LLC (IN/KY Warehouses)',
    emailBody:
      'Hi Tarnfield Team,\n\nPlease find attached Property & GL submission for Red Oak Logistics & Distribution LLC (FEIN 35-2948104). Two clean, sprinklered regional distribution warehouses in Indianapolis, IN and Louisville, KY. Reported TIV: $9,400,000. Target Premium: $68,000.\n\nThanks, Jordan - Lockton Companies',
    assignedUaId: 'ua-priya',
    assignedUwId: 'suw-marcus',
  },
  {
    id: 'SUB-2026-0423',
    folder: 'SUB-2026-0423',
    receivedAt: '2026-04-13T10:15:00Z',
    slaDueAt: '2026-04-14T10:15:00Z',
    brokerName: 'Claire Donovan',
    brokerFirm: 'Aon Commercial Risk',
    brokerEmail: 'claire.donovan@aon.com',
    emailSubject: 'Submission: Great Lakes Specialty Foods Inc. - Property & GL ($11.2M TIV)',
    emailBody:
      'Hi Tarnfield,\n\nSubmitting Great Lakes Specialty Foods Inc. (Milwaukee, WI) for 05/15/2026 effective date. FDA-audited dry pasta, sauce, and specialty baking mix facility. Fully sprinklered, updated roof in 2022. Reported TIV: $11,200,000. Target Premium: $82,000.\n\nBest, Claire Donovan - Aon Commercial Risk',
    assignedUaId: 'ua-priya',
    assignedUwId: 'suw-marcus',
    preDecide: true,
  },
];

let seedPromise: Promise<void> | null = null;

async function ingestFolderDocuments(submissionId: string, folderPath: string): Promise<SubmissionDocument[]> {
  if (!fs.existsSync(folderPath)) return [];
  const files = fs.readdirSync(folderPath).sort();
  const docs: SubmissionDocument[] = [];

  for (const filename of files) {
    const fullPath = path.join(folderPath, filename);
    if (!fs.statSync(fullPath).isFile()) continue;
    const buf = fs.readFileSync(fullPath);
    const sha256 = sha256Buffer(buf);
    const lower = filename.toLowerCase();

    let extractedText = '';
    let pageOrRowCount = 1;
    let mimeType = 'application/octet-stream';

    if (lower.endsWith('.pdf')) {
      mimeType = 'application/pdf';
      const pdfRes = await extractTextFromPdfBuffer(buf);
      extractedText = pdfRes.text;
      pageOrRowCount = pdfRes.pages;
    } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
      mimeType = lower.endsWith('.csv')
        ? 'text/csv'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const sovRes = parseSovSpreadsheetBuffer(buf, filename);
      extractedText = sovRes.textSummary;
      pageOrRowCount = sovRes.rowCount;
    } else {
      mimeType = 'text/plain';
      extractedText = buf.toString('utf8');
      pageOrRowCount = 1;
    }

    const doc: SubmissionDocument = {
      id: `DOC-${crypto.createHash('md5').update(`${submissionId}:${filename}`).digest('hex').slice(0, 8).toUpperCase()}`,
      submissionId,
      filename,
      mimeType,
      docType: classifyDocumentType(filename, extractedText),
      sizeBytes: buf.length,
      sha256,
      storagePath: fullPath,
      extractedText,
      pageOrRowCount,
      uploadedAt: new Date().toISOString(),
    };
    insertDocument(doc);
    docs.push(doc);
  }
  return docs;
}

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    getDb();
    const existing = listSubmissions();
    if (existing.length > 0) return;

    const sampleRoot = path.join(process.cwd(), 'sample-data');

    for (const meta of SEED_METAS) {
      const sub: SubmissionRecord = {
        id: meta.id,
        receivedAt: meta.receivedAt,
        slaDueAt: meta.slaDueAt,
        status: 'RECEIVED',
        assignedUaId: meta.assignedUaId,
        assignedUwId: meta.assignedUwId,
        requiredAuthorityTier: 'UW',
        brokerName: meta.brokerName,
        brokerFirm: meta.brokerFirm,
        brokerEmail: meta.brokerEmail,
        emailSubject: meta.emailSubject,
        emailBody: meta.emailBody,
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
        submissionId: meta.id,
        actorId: 'shared-inbox-listener',
        actorName: 'Tarnfield Broker Inbox',
        actorRole: 'SYSTEM',
        actorType: 'SYSTEM',
        eventType: 'SUBMISSION_RECEIVED',
        summary: `Received broker email "${meta.emailSubject}" from ${meta.brokerName} (${meta.brokerFirm}).`,
        details: { brokerEmail: meta.brokerEmail, brokerFirm: meta.brokerFirm },
        timestamp: meta.receivedAt,
      });

      const docs = await ingestFolderDocuments(meta.id, path.join(sampleRoot, meta.folder));
      appendAuditEvent({
        submissionId: meta.id,
        actorId: 'shared-inbox-listener',
        actorName: 'Tarnfield Document Ingest',
        actorRole: 'SYSTEM',
        actorType: 'SYSTEM',
        eventType: 'DOCUMENT_INGESTED',
        summary: `Ingested and hashed ${docs.length} attachment(s): ${docs.map((d) => d.filename).join(', ')}.`,
        details: {
          documents: docs.map((d) => ({
            filename: d.filename,
            docType: d.docType,
            sha256: d.sha256,
            sizeBytes: d.sizeBytes,
          })),
        },
        timestamp: meta.receivedAt,
      });

      // Run the 4-agent pipeline deterministically on initial seed so cold starts stay <300ms
      // and never hit LLM rate limits; live user Re-Runs and new ingests use the configured LLM provider.
      await runUnderwritingAgentPipeline(
        meta.id,
        {
          id: 'system-intake',
          name: 'Auto-Intake Trigger',
          role: 'SYSTEM',
        },
        { forceDeterministic: true }
      );

      // For SUB-2026-0423 (Great Lakes Specialty Foods), add realistic completed PAS sync + Senior UW Quote sign-off
      // so Compliance Lead & CUO can inspect a full end-to-end closed audit record immediately.
      if (meta.preDecide) {
        const current = getSubmissionById(meta.id);
        if (current) {
          current.pasSync = {
            synced: true,
            pasSubmissionId: 'PAS-SUB-88412',
            syncedAt: '2026-04-13T14:20:00Z',
            syncedByName: 'Priya Patel',
            lastPayloadHash: crypto.createHash('sha256').update(current.id).digest('hex').slice(0, 16),
          };
          appendAuditEvent({
            submissionId: meta.id,
            actorId: 'ua-priya',
            actorName: 'Priya Patel',
            actorRole: 'UA',
            actorType: 'HUMAN',
            eventType: 'PAS_SYNCED',
            summary: 'Verified extracted intake fields and synced record to Tarnfield PAS as PAS-SUB-88412.',
            details: { pasSubmissionId: 'PAS-SUB-88412', tivUsd: 11_200_000 },
            timestamp: '2026-04-13T14:20:00Z',
          });

          current.status = 'QUOTED';
          current.decision = {
            disposition: 'QUOTE',
            decidedById: 'suw-marcus',
            decidedByName: 'Marcus Vance',
            decidedByRole: 'SENIOR_UW',
            decidedAt: '2026-04-13T17:42:00Z',
            rationale:
              'Preferred SQF Level 3 food processor with 100% sprinklered masonry/tilt-up facilities, 2021-2022 roofs, and clean 4.1% 5-yr loss ratio. Referred to Senior UW solely due to $11.2M TIV exceeding $10M Line UW cap. Approved quote at $84,500 with $25k AOP deductible.',
            reasonCodes: ['APP-PREF-02', 'AUTH-TIV-01'],
            humanOverrodeAgent: false,
            quoteTerms: {
              quotedPremiumUsd: 84_500,
              deductibleUsd: 25_000,
              subjectivities: [
                'Confirm no known or reported losses since 2026-03-31 loss run valuation date.',
                'Provide copy of current SQF Level 3 audit certificate prior to binding.',
              ],
            },
            agentRecommendationAtDecision: current.recommendation?.disposition ?? 'REFER',
          };
          upsertSubmission(current);

          appendAuditEvent({
            submissionId: meta.id,
            actorId: 'suw-marcus',
            actorName: 'Marcus Vance',
            actorRole: 'SENIOR_UW',
            actorType: 'HUMAN',
            eventType: 'HUMAN_DECISION_RECORDED',
            summary: 'Senior Underwriter Marcus Vance signed off QUOTE at $84,500 ($25,000 AOP deductible).',
            details: {
              disposition: 'QUOTE',
              quotedPremiumUsd: 84_500,
              deductibleUsd: 25_000,
              humanOverrodeAgent: false,
              agentRecommendationAtDecision: current.recommendation?.disposition ?? 'REFER',
              rationale: current.decision.rationale,
            },
            timestamp: '2026-04-13T17:42:00Z',
          });
        }
      }
    }
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}
