'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatUsd, StatusBadge } from '@/components/StatusBadge';
import type { PasAccountRecord } from '@/lib/types';

export default function PasSystemPage() {
  const [accounts, setAccounts] = useState<PasAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/pas', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setAccounts(d.accounts || []))
      .finally(() => setLoading(false));
  }, []);

  const toneForType = (t: PasAccountRecord['recordType']) => {
    if (t === 'ACTIVE_POLICY') return 'green' as const;
    if (t === 'OPEN_SUBMISSION') return 'amber' as const;
    if (t === 'PRIOR_DECLINATION') return 'red' as const;
    return 'navy' as const;
  };

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      <div>
        <h1 className="text-[18px] font-semibold tracking-tight text-[#17191C]">
          Tarnfield Policy Admin System (PAS v4.8 &mdash; Stand-In)
        </h1>
        <p className="text-[12.5px] text-[#596170] mt-0.5">
          Existing system of record queried automatically by Agent 2 for broker clearance conflicts, renewals, and prior declinations, and updated when UAs/UWs click &ldquo;Sync to PAS&rdquo;.
        </p>
      </div>

      <div className="bg-white border border-[#DCDCD6] rounded-[3px] overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="border-b border-[#DCDCD6] bg-[#F5F5F2] text-[10.5px] uppercase tracking-wider text-[#596170] font-semibold">
              <th className="py-2 px-3">PAS Ref / Policy #</th>
              <th className="py-2 px-3">Record Type</th>
              <th className="py-2 px-3">Insured &amp; FEIN</th>
              <th className="py-2 px-3">Broker of Record</th>
              <th className="py-2 px-3 text-right">TIV</th>
              <th className="py-2 px-3 text-right">Premium</th>
              <th className="py-2 px-3">Status</th>
              <th className="py-2 px-3">Notes / Workbench Link</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEFEB]">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-[#767D8A]">
                  Querying Tarnfield PAS...
                </td>
              </tr>
            ) : (
              accounts.map((acc) => (
                <tr key={acc.accountId}>
                  <td className="py-2.5 px-3 align-top font-mono-num">
                    <div className="font-semibold text-[#17191C]">{acc.policyOrRefNumber}</div>
                    <div className="text-[10.5px] text-[#767D8A]">{acc.accountId}</div>
                  </td>
                  <td className="py-2.5 px-3 align-top">
                    <StatusBadge
                      label={acc.recordType.replace(/_/g, ' ')}
                      tone={toneForType(acc.recordType)}
                    />
                  </td>
                  <td className="py-2.5 px-3 align-top">
                    <div className="font-medium text-[#17191C]">{acc.insuredName}</div>
                    <div className="text-[11px] font-mono-num text-[#596170]">
                      FEIN {acc.fein} &middot; NAICS {acc.naicsCode} &middot; {acc.state}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 align-top">
                    <div>{acc.brokerFirm}</div>
                    <div className="text-[11px] text-[#767D8A]">{acc.brokerContact}</div>
                  </td>
                  <td className="py-2.5 px-3 align-top text-right font-mono-num">
                    {formatUsd(acc.tivUsd)}
                  </td>
                  <td className="py-2.5 px-3 align-top text-right font-mono-num">
                    {acc.premiumUsd ? formatUsd(acc.premiumUsd) : '—'}
                  </td>
                  <td className="py-2.5 px-3 align-top">
                    <StatusBadge label={acc.status} tone="neutral" />
                    <div className="text-[10.5px] font-mono-num text-[#767D8A] mt-0.5">
                      Eff {acc.effectiveDate}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 align-top max-w-xs text-[#3E434D]">
                    <div>{acc.notes}</div>
                    {acc.linkedSubmissionId && (
                      <Link
                        href={`/submissions/${acc.linkedSubmissionId}`}
                        className="inline-block mt-1 font-mono-num text-[11px] text-[#1B365D] hover:underline"
                      >
                        Linked Workbench File: {acc.linkedSubmissionId} &rarr;
                      </Link>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
