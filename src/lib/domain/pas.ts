import type { PasAccountRecord, PasClearanceResult } from '@/lib/types';

export const SEED_PAS_ACCOUNTS: PasAccountRecord[] = [
  {
    accountId: 'PAS-ACCT-10482',
    insuredName: 'Red Oak Logistics & Distribution LLC',
    fein: '35-2948104',
    naicsCode: '493110',
    state: 'IN',
    recordType: 'OPEN_SUBMISSION',
    policyOrRefNumber: 'PAS-SUB-88391',
    brokerFirm: 'Arthur J. Gallagher & Co.',
    brokerContact: 'Derek Halvorsen',
    tivUsd: 9_400_000,
    premiumUsd: 68_500,
    effectiveDate: '2026-06-01',
    status: 'UNDERWRITING_REVIEW',
    notes: 'First-in broker submission received 11 days prior. Cleared to Gallagher; no Broker of Record letter on file for any other producer.',
    updatedAt: '2026-04-04T15:10:00Z',
  },
  {
    accountId: 'PAS-ACCT-09214',
    insuredName: 'Great Lakes Specialty Foods Inc.',
    fein: '39-4410829',
    naicsCode: '311421',
    state: 'WI',
    recordType: 'SYNCED_INTAKE',
    policyOrRefNumber: 'PAS-SUB-88412',
    brokerFirm: 'Aon Commercial Risk',
    brokerContact: 'Claire Donovan',
    tivUsd: 11_200_000,
    premiumUsd: 82_000,
    effectiveDate: '2026-05-15',
    status: 'QUOTED',
    notes: 'Synced from Tarnfield Underwriting Workbench; Quote released by Marcus Vance (Senior UW).',
    linkedSubmissionId: 'SUB-2026-0423',
    updatedAt: '2026-04-13T17:42:00Z',
  },
  {
    accountId: 'PAS-ACCT-07833',
    insuredName: 'Midwest Stamping & Tooling Inc.',
    fein: '34-1820441',
    naicsCode: '332710',
    state: 'OH',
    recordType: 'ACTIVE_POLICY',
    policyOrRefNumber: 'TCI-PKG-2025-44109',
    brokerFirm: 'Marsh & McLennan Agency',
    brokerContact: 'Sarah Jenkins',
    tivUsd: 6_900_000,
    premiumUsd: 54_200,
    effectiveDate: '2025-09-01',
    status: 'IN_FORCE',
    notes: 'Clean renewal account; 0 claims in 3 policy terms.',
    updatedAt: '2025-09-01T12:00:00Z',
  },
  {
    accountId: 'PAS-ACCT-06519',
    insuredName: 'Lone Star Pyrotechnics Group LLC',
    fein: '74-9012883',
    naicsCode: '325998',
    state: 'TX',
    recordType: 'PRIOR_DECLINATION',
    policyOrRefNumber: 'PAS-DEC-2024-1192',
    brokerFirm: 'USI Insurance Services',
    brokerContact: 'Raymond Castillo',
    tivUsd: 4_500_000,
    premiumUsd: null,
    effectiveDate: '2024-07-01',
    status: 'DECLINED',
    notes: 'Declined 2024 — prohibited explosives/pyrotechnics class (APP-PROH-03).',
    updatedAt: '2024-06-12T10:20:00Z',
  },
  {
    accountId: 'PAS-ACCT-08104',
    insuredName: 'Blue Ridge Packaging Solutions Corp.',
    fein: '56-3109482',
    naicsCode: '322211',
    state: 'NC',
    recordType: 'ACTIVE_POLICY',
    policyOrRefNumber: 'TCI-PKG-2025-51208',
    brokerFirm: 'Brown & Brown Commercial',
    brokerContact: 'Nadia Al-Mansoor',
    tivUsd: 13_400_000,
    premiumUsd: 112_800,
    effectiveDate: '2025-11-01',
    status: 'IN_FORCE',
    notes: 'Sprinklered corrugated packaging plant; $50k wind/hail deductible.',
    updatedAt: '2025-11-01T09:00:00Z',
  },
];

function normalizeName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\b(llc|inc|corp|corporation|lp|ltd|co|company|group|partners)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function checkPasClearance(
  insuredName: string,
  fein: string | undefined,
  brokerFirm: string,
  submissionId: string,
  pasRecords: PasAccountRecord[]
): PasClearanceResult {
  const normInsured = normalizeName(insuredName);
  const cleanFein = (fein || '').replace(/\D/g, '');
  const normBroker = normalizeName(brokerFirm);

  for (const rec of pasRecords) {
    // Skip record already linked to this exact submission
    if (rec.linkedSubmissionId && rec.linkedSubmissionId === submissionId) {
      continue;
    }

    const recFein = (rec.fein || '').replace(/\D/g, '');
    const recName = normalizeName(rec.insuredName);

    const feinMatch = cleanFein.length >= 9 && recFein === cleanFein;
    const nameMatch = normInsured.length >= 6 && (recName === normInsured || recName.includes(normInsured) || normInsured.includes(recName));

    if (!feinMatch && !nameMatch) continue;

    if (rec.recordType === 'OPEN_SUBMISSION') {
      const sameBroker = normalizeName(rec.brokerFirm) === normBroker;
      if (!sameBroker) {
        return {
          status: 'BROKER_CONFLICT',
          matchedAccountId: rec.accountId,
          matchedPolicyNumber: rec.policyOrRefNumber,
          matchedBrokerFirm: rec.brokerFirm,
          matchedDate: rec.updatedAt,
          ruleCitation: 'PAS-CLR-01',
          summary: `Competing open submission (${rec.policyOrRefNumber}) already registered in PAS by ${rec.brokerFirm} (${rec.brokerContact}) on ${rec.updatedAt.slice(0, 10)}. Cannot quote ${brokerFirm} without a signed Broker of Record (BOR) letter.`,
        };
      }
    }

    if (rec.recordType === 'PRIOR_DECLINATION') {
      return {
        status: 'PRIOR_DECLINATION',
        matchedAccountId: rec.accountId,
        matchedPolicyNumber: rec.policyOrRefNumber,
        matchedBrokerFirm: rec.brokerFirm,
        matchedDate: rec.updatedAt,
        ruleCitation: 'PAS-CLR-02',
        summary: `Account matches prior declination ${rec.policyOrRefNumber} (${rec.notes}). Requires Senior UW review before re-underwriting.`,
      };
    }

    if (rec.recordType === 'ACTIVE_POLICY') {
      return {
        status: 'RENEWAL_MATCH',
        matchedAccountId: rec.accountId,
        matchedPolicyNumber: rec.policyOrRefNumber,
        matchedBrokerFirm: rec.brokerFirm,
        matchedDate: rec.effectiveDate,
        ruleCitation: 'PAS-CLR-03',
        summary: `Matched active Tarnfield policy ${rec.policyOrRefNumber} via ${rec.brokerFirm}. Treat as renewal/remarket check.`,
      };
    }
  }

  return {
    status: 'CLEAR',
    ruleCitation: 'PAS-CLR-01',
    summary: 'Clear in Tarnfield Policy Admin System — no competing open submissions, active policies, or prior declinations matched by FEIN or Legal Name.',
  };
}
