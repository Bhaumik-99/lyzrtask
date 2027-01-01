import assert from 'node:assert/strict';
import { buildRegulatoryAuditPdf } from '../src/lib/audit-packet';
import {
  getAgentRunsForSubmission,
  getAuditEvents,
  getSubmissionById,
  listSubmissions,
  verifyAuditLedgerIntegrity,
} from '../src/lib/db';
import { canPersonaApproveQuote, getPersonaById } from '../src/lib/domain/authority';
import { ensureSeeded } from '../src/lib/seed';

async function main() {
  console.log('1. Seeding database from real PDF/XLSX packages in sample-data/...');
  await ensureSeeded();

  const all = listSubmissions();
  assert.equal(all.length >= 6, true, `Expected >= 6 seeded submissions, got ${all.length}`);
  console.log(`   OK: ${all.length} submissions loaded.`);

  // Verify SUB-2026-0418: Heartland Precision Machining (Clean Quote Candidate)
  const heartland = getSubmissionById('SUB-2026-0418')!;
  assert.equal(heartland.extractedData?.calculatedSovTivUsd, 7_800_000);
  assert.equal(heartland.appetiteEvaluation?.overallTier, 'PREFERRED');
  assert.equal(heartland.recommendation?.disposition, 'QUOTE');
  assert.equal(heartland.requiredAuthorityTier, 'UW');
  console.log('   OK: SUB-2026-0418 (Heartland) -> PREFERRED, $7.8M TIV, QUOTE, Line UW authority.');

  // Verify SUB-2026-0419: Coastal Cold Storage (Hidden TIV & Loss Discrepancies + Tier 1 Coastal + Authority Refer)
  const coastal = getSubmissionById('SUB-2026-0419')!;
  assert.equal(coastal.extractedData?.reportedTivUsd, 18_500_000);
  assert.equal(coastal.extractedData?.calculatedSovTivUsd, 22_650_000);
  assert.equal(coastal.discrepancies.length, 2, 'Expected 2 cross-doc discrepancies (TIV + Loss)');
  assert.equal(coastal.recommendation?.disposition, 'REFER');
  assert.equal(coastal.requiredAuthorityTier, 'SENIOR_UW');
  // Authority guardrail check: Line UW Elena blocked from Quoting; Senior UW Marcus allowed
  const elena = getPersonaById('uw-elena');
  const marcus = getPersonaById('suw-marcus');
  assert.equal(canPersonaApproveQuote(elena, coastal.requiredAuthorityTier, 22_650_000).allowed, false);
  assert.equal(canPersonaApproveQuote(marcus, coastal.requiredAuthorityTier, 22_650_000).allowed, true);
  console.log('   OK: SUB-2026-0419 (Coastal) -> Caught $18.5M vs $22.65M TIV + $185K claim discrepancies & Authority Guardrail.');

  // Verify SUB-2026-0420: Summit Hospitality (Missing 5-yr loss runs + COPE fields -> REQUEST_INFO)
  const summit = getSubmissionById('SUB-2026-0420')!;
  assert.equal(summit.recommendation?.disposition, 'REQUEST_INFO');
  assert.equal((summit.completenessCheck?.hardBlockers.length || 0) >= 3, true);
  console.log('   OK: SUB-2026-0420 (Summit) -> REQUEST_INFO with hard blockers & drafted broker RFI.');

  // Verify SUB-2026-0421: Apex Pyrotechnics (Prohibited class -> DECLINE)
  const apex = getSubmissionById('SUB-2026-0421')!;
  assert.equal(apex.appetiteEvaluation?.overallTier, 'PROHIBITED');
  assert.equal(apex.recommendation?.disposition, 'DECLINE');
  assert.equal(apex.recommendation?.declinationReasonCode, 'DEC-01');
  console.log('   OK: SUB-2026-0421 (Apex) -> PROHIBITED class (APP-PROH-03) -> DECLINE (DEC-01).');

  // Verify SUB-2026-0422: Red Oak Logistics (PAS Broker Clearance Conflict)
  const redOak = getSubmissionById('SUB-2026-0422')!;
  assert.equal(redOak.pasClearance?.status, 'BROKER_CONFLICT');
  assert.equal(redOak.recommendation?.disposition, 'REFER');
  console.log('   OK: SUB-2026-0422 (Red Oak) -> PAS BROKER_CONFLICT against Gallagher filing.');

  // Verify SUB-2026-0423: Great Lakes Specialty Foods (Decided + Audit PDF Packet)
  const greatLakes = getSubmissionById('SUB-2026-0423')!;
  assert.equal(greatLakes.status, 'QUOTED');
  assert.equal(greatLakes.decision?.decidedByName, 'Marcus Vance');
  const integrity = verifyAuditLedgerIntegrity();
  assert.equal(integrity.valid, true, 'Audit SHA-256 hash chain must verify valid');
  const pdfBytes = await buildRegulatoryAuditPdf({
    submission: greatLakes,
    agentRuns: getAgentRunsForSubmission(greatLakes.id),
    auditEvents: getAuditEvents(greatLakes.id, 200),
    chainStatus: integrity,
  });
  assert.equal(Buffer.from(pdfBytes).subarray(0, 5).toString('ascii'), '%PDF-');
  console.log(
    `   OK: SUB-2026-0423 (Great Lakes) -> Audit chain verified (${integrity.checkedCount} events), Audit Packet PDF generated (${pdfBytes.length} bytes).`
  );

  console.log('\nALL END-TO-END VERIFICATION CHECKS PASSED.');
}

main().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
