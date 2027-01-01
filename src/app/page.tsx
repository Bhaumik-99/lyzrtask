'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Plus, RefreshCw, Search } from 'lucide-react';
import { IngestModal } from '@/components/IngestModal';
import { usePersona } from '@/components/PersonaContext';
import {
  formatShortUsd,
  StatusBadge,
  toneForDisposition,
} from '@/components/StatusBadge';
import { TARNFIELD_PERSONAS } from '@/lib/domain/authority';
import type { SubmissionRecord } from '@/lib/types';

type FilterKey = 'ALL' | 'ACTION_REQUIRED' | 'READY_FOR_UW' | 'NEEDS_UA' | 'DECIDED';

export default function InboxQueuePage() {
  const router = useRouter();
  const { persona } = usePersona();
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [search, setSearch] = useState('');
  const [ingestOpen, setIngestOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/submissions', { cache: 'no-store' });
      const data = await res.json();
      setSubmissions(data.submissions || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    const open = submissions.filter((s) => s.status !== 'QUOTED' && s.status !== 'DECLINED');
    const readyUw = submissions.filter((s) => s.status === 'READY_FOR_UW' || s.status === 'REFERRED');
    const needsUa = submissions.filter(
      (s) => s.status === 'NEEDS_UA_REVIEW' || s.status === 'AWAITING_RFI' || s.status === 'RECEIVED'
    );
    const decided = submissions.filter((s) => s.status === 'QUOTED' || s.status === 'DECLINED');
    const totalTivOpen = open.reduce(
      (sum, s) => sum + Math.max(s.extractedData?.calculatedSovTivUsd || 0, s.extractedData?.reportedTivUsd || 0),
      0
    );
    const discrepanciesOpen = open.reduce(
      (sum, s) => sum + s.discrepancies.filter((d) => !d.resolved).length,
      0
    );
    return {
      total: submissions.length,
      open: open.length,
      readyUw: readyUw.length,
      needsUa: needsUa.length,
      decided: decided.length,
      totalTivOpen,
      discrepanciesOpen,
    };
  }, [submissions]);

  const filtered = useMemo(() => {
    return submissions.filter((s) => {
      if (filter === 'ACTION_REQUIRED' && (s.status === 'QUOTED' || s.status === 'DECLINED')) {
        return false;
      }
      if (filter === 'READY_FOR_UW' && s.status !== 'READY_FOR_UW' && s.status !== 'REFERRED') {
        return false;
      }
      if (
        filter === 'NEEDS_UA' &&
        s.status !== 'NEEDS_UA_REVIEW' &&
        s.status !== 'AWAITING_RFI' &&
        s.status !== 'RECEIVED'
      ) {
        return false;
      }
      if (filter === 'DECIDED' && s.status !== 'QUOTED' && s.status !== 'DECLINED') {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = [
          s.id,
          s.extractedData?.namedInsured || '',
          s.extractedData?.naicsCode || '',
          s.brokerFirm,
          s.brokerName,
          s.emailSubject,
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [submissions, filter, search]);

  const personaName = (id: string) =>
    TARNFIELD_PERSONAS.find((p) => p.id === id)?.name.split(' ')[0] || id;

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      {/* Header Row */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-[#17191C]">
            Submission Intake &amp; Underwriting Triage Queue
          </h1>
          <p className="text-[12.5px] text-[#596170] mt-0.5">
            Shared broker inbox (<span className="font-mono-num">submissions@tarnfieldins.com</span>) &mdash; agents prepare first read, PAS clearance, COPE/loss analysis, and RFI drafts. A human underwriter makes every decision.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-[#C4C4BC] rounded-[3px] text-[12px] text-[#3E434D] hover:bg-[#F5F5F2] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setIngestOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B365D] text-white rounded-[3px] text-[12px] font-medium hover:bg-[#142847] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ingest Submission</span>
          </button>
        </div>
      </div>

      {/* Compact Operational Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#767D8A]">
            Open Queue
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[20px] font-semibold font-mono-num text-[#17191C]">
              {counts.open}
            </span>
            <span className="text-[11px] font-mono-num text-[#596170]">
              {formatShortUsd(counts.totalTivOpen)} TIV
            </span>
          </div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#767D8A]">
            Ready for UW / Referred
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[20px] font-semibold font-mono-num text-[#1B365D]">
              {counts.readyUw}
            </span>
            <span className="text-[11px] text-[#596170]">Awaiting sign-off</span>
          </div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#767D8A]">
            Needs UA Review / RFI
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[20px] font-semibold font-mono-num text-[#7C3A06]">
              {counts.needsUa}
            </span>
            <span className="text-[11px] text-[#596170]">
              {counts.discrepanciesOpen} discrepancy alert(s)
            </span>
          </div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#767D8A]">
            Human Decisions
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[20px] font-semibold font-mono-num text-[#14532D]">
              {counts.decided}
            </span>
            <span className="text-[11px] font-mono-num text-[#596170]">0 auto-decided</span>
          </div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#767D8A]">
            Active Operator View
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[13px] font-semibold text-[#17191C] truncate">
              {persona.name}
            </span>
            <StatusBadge
              label={persona.role}
              tone={persona.canDecide ? 'navy' : 'neutral'}
            />
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
        <div className="px-3 py-2 border-b border-[#DCDCD6] flex flex-wrap items-center justify-between gap-2 bg-[#FAF9F7]">
          <div className="flex items-center gap-1">
            {(
              [
                ['ALL', `All (${counts.total})`],
                ['ACTION_REQUIRED', `Open (${counts.open})`],
                ['READY_FOR_UW', `UW Decision (${counts.readyUw})`],
                ['NEEDS_UA', `UA / RFI (${counts.needsUa})`],
                ['DECIDED', `Decided (${counts.decided})`],
              ] as Array<[FilterKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 text-[12px] rounded-[3px] cursor-pointer transition-colors ${
                  filter === key
                    ? 'bg-[#171C24] text-white font-medium'
                    : 'text-[#4C525D] hover:bg-[#EAEAE5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-72">
            <Search className="w-3.5 h-3.5 text-[#767D8A] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by ID, insured, NAICS, broker..."
              className="w-full pl-8 pr-2.5 py-1 bg-white border border-[#C4C4BC] rounded-[3px] text-[12px] focus:outline-none focus:border-[#1B365D]"
            />
          </div>
        </div>

        {/* Dense Operational Worklist Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DCDCD6] bg-[#F5F5F2] text-[10.5px] uppercase tracking-wider text-[#596170] font-semibold">
                <th className="py-2 px-3">Submission</th>
                <th className="py-2 px-3">Named Insured &amp; Class</th>
                <th className="py-2 px-3">Broker</th>
                <th className="py-2 px-3 text-right">SOV TIV</th>
                <th className="py-2 px-3">Appetite &amp; Clearance</th>
                <th className="py-2 px-3">Agent Rec</th>
                <th className="py-2 px-3">Authority</th>
                <th className="py-2 px-3">Workflow Status</th>
                <th className="py-2 px-3">PAS Sync</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E7E2]">
              {loading && submissions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[#767D8A]">
                    Loading submissions and verifying seeded agent runs...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[#767D8A]">
                    No submissions match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const ext = s.extractedData;
                  const tiv = Math.max(ext?.calculatedSovTivUsd || 0, ext?.reportedTivUsd || 0);
                  const openDisc = s.discrepancies.filter((d) => !d.resolved).length;
                  const blockers = s.completenessCheck?.hardBlockers.length || 0;

                  return (
                    <tr
                      key={s.id}
                      onClick={() => router.push(`/submissions/${s.id}`)}
                      className="hover:bg-[#F7F8FA] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 align-top">
                        <Link
                          href={`/submissions/${s.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono-num font-semibold text-[#1B365D] hover:underline"
                        >
                          {s.id}
                        </Link>
                        <div className="text-[11px] text-[#767D8A] font-mono-num mt-0.5">
                          Eff {ext?.effectiveDate || 'TBD'}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-top max-w-[270px]">
                        <div className="font-medium text-[#17191C] truncate">
                          {ext?.namedInsured || s.emailSubject}
                        </div>
                        <div className="text-[11px] text-[#596170] mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono-num">NAICS {ext?.naicsCode || '—'}</span>
                          <span>&middot;</span>
                          <span>{ext?.headquartersState || '—'}</span>
                          {openDisc > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[#841C1C] font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              {openDisc} mismatch
                            </span>
                          )}
                          {blockers > 0 && openDisc === 0 && (
                            <span className="text-[#7C3A06] font-medium">
                              {blockers} missing
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <div className="text-[#17191C]">{s.brokerFirm}</div>
                        <div className="text-[11px] text-[#767D8A]">{s.brokerName}</div>
                      </td>

                      <td className="py-2.5 px-3 align-top text-right font-mono-num">
                        <div className="font-semibold text-[#17191C]">{formatShortUsd(tiv)}</div>
                        <div className="text-[11px] text-[#767D8A]">
                          {s.locations.length} loc &middot;{' '}
                          {s.appetiteEvaluation?.lossMetrics.fiveYearLossRatioPct ?? 0}% LR
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <div className="flex flex-wrap gap-1">
                          {s.appetiteEvaluation ? (
                            <StatusBadge
                              label={`${s.appetiteEvaluation.overallTier} (${s.appetiteEvaluation.score})`}
                              tone={toneForDisposition(s.appetiteEvaluation.overallTier)}
                            />
                          ) : (
                            <StatusBadge label="UNSCORED" />
                          )}
                          {s.pasClearance && s.pasClearance.status !== 'CLEAR' && (
                            <StatusBadge
                              label={s.pasClearance.status.replace('_', ' ')}
                              tone={toneForDisposition(s.pasClearance.status)}
                            />
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        {s.recommendation ? (
                          <StatusBadge
                            label={s.recommendation.disposition.replace('_', ' ')}
                            tone={toneForDisposition(s.recommendation.disposition)}
                          />
                        ) : (
                          <span className="text-[11px] text-[#767D8A]">Pending</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <div className="font-mono-num text-[11.5px] font-medium text-[#17191C]">
                          {s.requiredAuthorityTier.replace('_', ' ')}
                        </div>
                        <div className="text-[11px] text-[#767D8A]">
                          UW: {personaName(s.assignedUwId)}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <StatusBadge
                          label={s.status.replace(/_/g, ' ')}
                          tone={toneForDisposition(s.status)}
                        />
                        {s.decision && (
                          <div className="text-[10.5px] text-[#596170] mt-0.5">
                            By {s.decision.decidedByName.split(' ')[0]}
                            {s.decision.humanOverrodeAgent ? ' (Override)' : ''}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top font-mono-num text-[11px]">
                        {s.pasSync.synced ? (
                          <span className="text-[#14532D] font-medium">
                            {s.pasSync.pasSubmissionId}
                          </span>
                        ) : (
                          <span className="text-[#767D8A]">Not synced</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <IngestModal
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        onCreated={(newId) => {
          setIngestOpen(false);
          router.push(`/submissions/${newId}`);
        }}
      />
    </div>
  );
}
