import type { AuthorityTier, UserPersona } from '@/lib/types';

export const TARNFIELD_PERSONAS: UserPersona[] = [
  {
    id: 'ua-priya',
    name: 'Priya Patel',
    title: 'Underwriting Assistant',
    role: 'UA',
    email: 'p.patel@tarnfieldins.com',
    tivAuthorityUsd: 0,
    maxLossRatioPct: 0,
    canDecide: false,
    canOverrideRestricted: false,
    canSyncPas: true,
    canSendRfi: true,
  },
  {
    id: 'uw-elena',
    name: 'Elena Rostova',
    title: 'Commercial Underwriter',
    role: 'UW',
    email: 'e.rostova@tarnfieldins.com',
    tivAuthorityUsd: 10_000_000,
    maxLossRatioPct: 45,
    canDecide: true,
    canOverrideRestricted: false,
    canSyncPas: true,
    canSendRfi: true,
  },
  {
    id: 'suw-marcus',
    name: 'Marcus Vance',
    title: 'Senior Underwriter',
    role: 'SENIOR_UW',
    email: 'm.vance@tarnfieldins.com',
    tivAuthorityUsd: 25_000_000,
    maxLossRatioPct: 65,
    canDecide: true,
    canOverrideRestricted: true,
    canSyncPas: true,
    canSendRfi: true,
  },
  {
    id: 'cuo-dana',
    name: 'Dana Whitfield',
    title: 'Head of Underwriting Ops / CUO Delegate',
    role: 'CUO',
    email: 'd.whitfield@tarnfieldins.com',
    tivAuthorityUsd: 100_000_000,
    maxLossRatioPct: 100,
    canDecide: true,
    canOverrideRestricted: true,
    canSyncPas: true,
    canSendRfi: true,
  },
  {
    id: 'comp-david',
    name: 'David Okonkwo',
    title: 'VP Compliance & Internal Audit',
    role: 'COMPLIANCE',
    email: 'd.okonkwo@tarnfieldins.com',
    tivAuthorityUsd: 0,
    maxLossRatioPct: 0,
    canDecide: false,
    canOverrideRestricted: false,
    canSyncPas: false,
    canSendRfi: false,
  },
];

export const AUTHORITY_MATRIX = [
  {
    tier: 'UW' as AuthorityTier,
    label: 'Line Underwriter',
    maxTivUsd: 10_000_000,
    maxSingleLocationTivUsd: 6_000_000,
    maxFiveYearLossRatioPct: 45,
    allowedAppetiteTiers: ['PREFERRED', 'STANDARD'],
    coastalTier1Allowed: false,
    notes: 'Standard Property & GL within appetite, clean clearance, complete 5-yr loss runs.',
  },
  {
    tier: 'SENIOR_UW' as AuthorityTier,
    label: 'Senior Underwriter',
    maxTivUsd: 25_000_000,
    maxSingleLocationTivUsd: 15_000_000,
    maxFiveYearLossRatioPct: 65,
    allowedAppetiteTiers: ['PREFERRED', 'STANDARD', 'RESTRICTED'],
    coastalTier1Allowed: true,
    notes: 'TIV $10M-$25M, restricted classes, Tier 1 coastal with wind/hail sublimit, or broker clearance resolution.',
  },
  {
    tier: 'CUO' as AuthorityTier,
    label: 'Chief Underwriting Officer',
    maxTivUsd: 100_000_000,
    maxSingleLocationTivUsd: 50_000_000,
    maxFiveYearLossRatioPct: 100,
    allowedAppetiteTiers: ['PREFERRED', 'STANDARD', 'RESTRICTED'],
    coastalTier1Allowed: true,
    notes: 'TIV > $25M, loss ratio > 65%, unresolved material misrepresentation, or exception to appetite.',
  },
];

export const DECLINATION_REASON_CODES = [
  { code: 'DEC-01', label: 'Prohibited Class of Business (Outside Appetite Guide)' },
  { code: 'DEC-02', label: 'Adverse Loss History / Unacceptable Loss Ratio' },
  { code: 'DEC-03', label: 'Catastrophe / Coastal Concentration Outside Capacity' },
  { code: 'DEC-04', label: 'Unprotected / Deficient Building Construction or Roof Age' },
  { code: 'DEC-05', label: 'Material Discrepancy or Unresolved Submission Misrepresentation' },
  { code: 'DEC-06', label: 'Broker Clearance Conflict — Prior Market Commitment' },
  { code: 'DEC-07', label: 'Incomplete Submission — Required Information Not Received' },
];

export function getPersonaById(id: string): UserPersona {
  return TARNFIELD_PERSONAS.find((p) => p.id === id) ?? TARNFIELD_PERSONAS[1];
}

export function canPersonaApproveQuote(
  persona: UserPersona,
  requiredTier: AuthorityTier,
  tivUsd: number
): { allowed: boolean; reason?: string } {
  if (!persona.canDecide) {
    return {
      allowed: false,
      reason: `${persona.title} (${persona.role}) does not hold underwriting decision authority. Route to an Underwriter.`,
    };
  }

  const tierRank: Record<AuthorityTier, number> = {
    UW: 1,
    SENIOR_UW: 2,
    CUO: 3,
  };

  const personaRank: Record<string, number> = {
    UW: 1,
    SENIOR_UW: 2,
    CUO: 3,
  };

  const myRank = personaRank[persona.role] ?? 0;
  const reqRank = tierRank[requiredTier];

  if (myRank < reqRank) {
    return {
      allowed: false,
      reason: `Submission requires ${requiredTier.replace('_', ' ')} authority (triggers exceeded). You may Decline or Refer to ${requiredTier.replace('_', ' ')}, but cannot Quote directly.`,
    };
  }

  if (tivUsd > persona.tivAuthorityUsd) {
    return {
      allowed: false,
      reason: `Total Insured Value ($${tivUsd.toLocaleString()}) exceeds your $${persona.tivAuthorityUsd.toLocaleString()} TIV authority limit. Must Refer to higher authority.`,
    };
  }

  return { allowed: true };
}
