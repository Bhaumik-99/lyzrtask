import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { AgentRunRecord, AuditEvent, SubmissionRecord } from '@/lib/types';

function sanitizeWinAnsi(input: string): string {
  return (input || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u00B7/g, '|')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = sanitizeWinAnsi(text);
  const out: string[] = [];
  for (const paragraph of clean.split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (const w of words) {
      if ((line + ' ' + w).trim().length > maxChars) {
        if (line) out.push(line);
        line = w;
      } else {
        line = (line + ' ' + w).trim();
      }
    }
    if (line) out.push(line);
  }
  return out;
}

export async function buildRegulatoryAuditPdf(params: {
  submission: SubmissionRecord;
  agentRuns: AgentRunRecord[];
  auditEvents: AuditEvent[];
  chainStatus: { valid: boolean; checkedCount: number; headHash: string };
}): Promise<Uint8Array> {
  const { submission, agentRuns, auditEvents, chainStatus } = params;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdf.embedFont(StandardFonts.Courier);

  let page = pdf.addPage([612, 792]);
  let y = 748;
  const left = 46;

  const ensureSpace = (needed: number) => {
    if (y - needed < 54) {
      page = pdf.addPage([612, 792]);
      y = 748;
    }
  };

  const drawHeading = (title: string) => {
    ensureSpace(34);
    y -= 10;
    page.drawRectangle({ x: left, y: y - 4, width: 520, height: 18, color: rgb(0.94, 0.95, 0.96) });
    page.drawText(sanitizeWinAnsi(title), {
      x: left + 6,
      y: y,
      size: 10,
      font: fontBold,
      color: rgb(0.09, 0.14, 0.22),
    });
    y -= 20;
  };

  const drawKV = (label: string, value: string, mono = false) => {
    const lines = wrapText(value, mono ? 68 : 74);
    ensureSpace(14 * Math.max(1, lines.length));
    page.drawText(sanitizeWinAnsi(label + ':'), {
      x: left,
      y,
      size: 8.5,
      font: fontBold,
      color: rgb(0.25, 0.28, 0.33),
    });
    lines.forEach((line, idx) => {
      page.drawText(line, {
        x: left + 135,
        y: y - idx * 12,
        size: 8.5,
        font: mono ? fontMono : font,
        color: rgb(0.1, 0.12, 0.15),
      });
    });
    y -= Math.max(14, lines.length * 12 + 3);
  };

  const drawParagraph = (text: string, mono = false) => {
    const lines = wrapText(text, mono ? 86 : 94);
    for (const line of lines) {
      ensureSpace(12);
      page.drawText(line, {
        x: left,
        y,
        size: 8.3,
        font: mono ? fontMono : font,
        color: rgb(0.12, 0.14, 0.18),
      });
      y -= 11.5;
    }
    y -= 3;
  };

  // Document Header
  page.drawText('TARNFIELD COMMERCIAL INSURANCE', {
    x: left,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.09, 0.14, 0.22),
  });
  y -= 15;
  page.drawText('REGULATORY & INTERNAL AUDIT UNDERWRITING RECORD', {
    x: left,
    y,
    size: 9.5,
    font: fontBold,
    color: rgb(0.32, 0.36, 0.42),
  });
  y -= 13;
  page.drawText(
    `Generated: ${new Date().toISOString()}   |   Submission: ${submission.id}   |   Ledger Integrity: ${
      chainStatus.valid ? 'VERIFIED' : 'ALERT'
    } (${chainStatus.checkedCount} events)`,
    { x: left, y, size: 7.5, font: fontMono, color: rgb(0.4, 0.44, 0.5) }
  );
  y -= 12;
  page.drawLine({
    start: { x: left, y },
    end: { x: left + 520, y },
    thickness: 1,
    color: rgb(0.75, 0.78, 0.82),
  });
  y -= 12;

  // Section 1: Submission Identification
  drawHeading('1. SUBMISSION & ACCOUNT SUMMARY');
  const ext = submission.extractedData;
  drawKV('Submission ID', submission.id, true);
  drawKV('Named Insured', ext?.namedInsured || submission.emailSubject);
  drawKV('FEIN / NAICS', `${ext?.fein || 'N/A'}  |  NAICS ${ext?.naicsCode || 'N/A'} (${ext?.naicsDescription || ''})`, true);
  drawKV('Broker / Producer', `${submission.brokerName} (${submission.brokerFirm}) <${submission.brokerEmail}>`);
  drawKV('Effective Term', `${ext?.effectiveDate || 'N/A'} to ${ext?.expirationDate || 'N/A'}`, true);
  drawKV('Requested Lines', (ext?.requestedLines || []).join(', ') || 'Property, GL');
  drawKV(
    'Total Insured Value',
    `SOV Computed: $${(ext?.calculatedSovTivUsd || 0).toLocaleString()} | Cover Reported: $${(ext?.reportedTivUsd || 0).toLocaleString()}`,
    true
  );
  drawKV('Current Status', submission.status, true);
  drawKV(
    'PAS Sync Record',
    submission.pasSync.synced
      ? `${submission.pasSync.pasSubmissionId} (Synced ${submission.pasSync.syncedAt} by ${submission.pasSync.syncedByName})`
      : 'Not yet synced to PAS'
  );

  // Section 2: Human Underwriting Decision
  drawHeading('2. HUMAN UNDERWRITING DECISION & GOVERNANCE');
  if (submission.decision) {
    const dec = submission.decision;
    drawKV('Final Disposition', dec.disposition, true);
    drawKV('Decided By', `${dec.decidedByName} (${dec.decidedByRole})`);
    drawKV('Decision Timestamp', dec.decidedAt, true);
    drawKV(
      'Agent Alignment',
      dec.humanOverrodeAgent
        ? `HUMAN OVERRODE AGENT (Agent recommended ${dec.agentRecommendationAtDecision || 'N/A'})`
        : `ALIGNED WITH AGENT RECOMMENDATION (${dec.agentRecommendationAtDecision || 'N/A'})`
    );
    if (dec.reasonCodes.length > 0) {
      drawKV('Reason Codes', dec.reasonCodes.join(', '), true);
    }
    drawKV('Underwriter Rationale', dec.rationale);
    if (dec.overrideJustification) {
      drawKV('Override Justification', dec.overrideJustification);
    }
  } else {
    drawParagraph('PENDING HUMAN DECISION. No binding quote, declination, or referral decision has been signed off by a human underwriter yet.');
  }

  // Section 3: Agent Recommendation & Appetite Evaluation
  drawHeading('3. AGENT RECOMMENDATION & RULE CITATIONS');
  const latestRun = agentRuns[0];
  if (submission.recommendation && latestRun) {
    drawKV('Agent Run ID', `${latestRun.id} (${latestRun.engineMode} | ${latestRun.modelId})`, true);
    drawKV('Appetite Guide Ver.', latestRun.appetiteGuideVersion, true);
    drawKV(
      'Recommended Action',
      `${submission.recommendation.disposition} | Required Authority: ${submission.recommendation.requiredAuthorityTier}`,
      true
    );
    drawKV('Executive Summary', submission.recommendation.executiveSummary);
    if (submission.appetiteEvaluation) {
      for (const rc of submission.appetiteEvaluation.ruleChecks) {
        drawParagraph(
          `[${rc.status}] ${rc.ruleId} (${rc.citation}) - ${rc.title}: ${rc.actualValue} | ${rc.detail}`,
          true
        );
      }
    }
  } else {
    drawParagraph('No agent triage run recorded for this submission.');
  }

  // Section 4: Source Documents & Cryptographic Provenance
  drawHeading('4. SOURCE DOCUMENTS USED (SHA-256 PROVENANCE)');
  for (const doc of submission.documents ?? []) {
    drawParagraph(
      `${doc.filename} [${doc.docType}] | ${doc.sizeBytes} bytes | SHA-256: ${doc.sha256}`,
      true
    );
  }
  if (submission.discrepancies.length > 0) {
    drawParagraph('Cross-Document Discrepancies Flagged:');
    for (const d of submission.discrepancies) {
      drawParagraph(`- [${d.severity}] ${d.field}: ${d.summary}`);
    }
  }

  // Section 5: Immutable Audit Ledger
  drawHeading('5. IMMUTABLE HASH-CHAINED AUDIT TRAIL');
  drawParagraph(`Chain Head SHA-256: ${chainStatus.headHash}`, true);
  for (const ev of auditEvents) {
    drawParagraph(
      `#${ev.seq} | ${ev.timestamp} | ${ev.eventType} | ${ev.actorName} (${ev.actorRole}) | ${ev.summary} | Hash: ${ev.eventHash.slice(0, 16)}...`,
      true
    );
  }

  return pdf.save();
}
