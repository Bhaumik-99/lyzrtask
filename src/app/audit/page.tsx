'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { StatusBadge } from '@/components/StatusBadge';
import type { AuditEvent } from '@/lib/types';

interface AuditResponse {
  events: AuditEvent[];
  integrity: {
    valid: boolean;
    checkedCount: number;
    brokenAtSeq: number | null;
    headHash: string;
  };
  metrics: {
    totalSubmissions: number;
    decidedCount: number;
    quotedCount: number;
    declinedCount: number;
    referredCount: number;
    humanOverrideCount: number;
    humanOverrideRatePct: number;
    autonomousDecisionsCount: number;
    totalAgentRuns: number;
    avgAgentRunMs: number;
  };
}

export default function AuditCompliancePage() {
  const [data, setData] = useState<AuditResponse | null>(null);
  const [filterSub, setFilterSub] = useState('');

  useEffect(() => {
    fetch('/api/audit', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setData(d));
  }, []);

  if (!data) {
    return <div className="py-10 text-center text-[#767D8A]">Verifying immutable audit ledger...</div>;
  }

  const filteredEvents = data.events.filter((e) =>
    filterSub.trim()
      ? e.submissionId.toLowerCase().includes(filterSub.toLowerCase()) ||
        e.eventType.toLowerCase().includes(filterSub.toLowerCase()) ||
        e.actorName.toLowerCase().includes(filterSub.toLowerCase())
      : true
  );

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-[#17191C]">
            Regulatory Audit &amp; Underwriting Compliance Ledger
          </h1>
          <p className="text-[12.5px] text-[#596170] mt-0.5">
            Append-only SHA-256 hash-chained record of all source documents, agent recommendations, human edits, broker RFIs, PAS syncs, and binding decisions.
          </p>
        </div>

        <div
          className={`px-3 py-1.5 border rounded-[3px] flex items-center gap-2 text-[12px] font-medium ${
            data.integrity.valid
              ? 'bg-[#ECF6F0] border-[#B8DEC6] text-[#14532D]'
              : 'bg-[#FCEEEE] border-[#ECC2C2] text-[#841C1C]'
          }`}
        >
          {data.integrity.valid ? (
            <CheckCircle2 className="w-4 h-4" />
          ) : (
            <ShieldAlert className="w-4 h-4" />
          )}
          <span className="font-mono-num">
            {data.integrity.valid
              ? `HASH CHAIN VERIFIED (${data.integrity.checkedCount} EVENTS)`
              : `CHAIN TAMPER ALERT AT SEQ #${data.integrity.brokenAtSeq}`}
          </span>
        </div>
      </div>

      {/* Compliance KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase font-semibold text-[#767D8A]">
            Autonomous Decisions
          </div>
          <div className="text-[20px] font-semibold font-mono-num text-[#14532D] mt-1">
            {data.metrics.autonomousDecisionsCount}
          </div>
          <div className="text-[11px] text-[#596170]">100% Human Sign-Off</div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase font-semibold text-[#767D8A]">
            Human Decisions Logged
          </div>
          <div className="text-[20px] font-semibold font-mono-num text-[#17191C] mt-1">
            {data.metrics.decidedCount}
          </div>
          <div className="text-[11px] font-mono-num text-[#596170]">
            {data.metrics.quotedCount} Quoted &middot; {data.metrics.declinedCount} Declined
          </div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase font-semibold text-[#767D8A]">
            Human Override Rate
          </div>
          <div className="text-[20px] font-semibold font-mono-num text-[#1B365D] mt-1">
            {data.metrics.humanOverrideRatePct}%
          </div>
          <div className="text-[11px] text-[#596170]">
            {data.metrics.humanOverrideCount} override(s) documented
          </div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase font-semibold text-[#767D8A]">
            Avg Agent First-Read
          </div>
          <div className="text-[20px] font-semibold font-mono-num text-[#17191C] mt-1">
            {data.metrics.avgAgentRunMs}ms
          </div>
          <div className="text-[11px] text-[#596170]">vs. 3 working days baseline</div>
        </div>

        <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-3.5 py-2.5">
          <div className="text-[10.5px] uppercase font-semibold text-[#767D8A]">
            Ledger Head SHA-256
          </div>
          <div className="text-[12px] font-mono-num text-[#17191C] mt-2 break-all">
            {data.integrity.headHash.slice(0, 20)}&hellip;
          </div>
        </div>
      </div>

      {/* Global Audit Table */}
      <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
        <div className="px-3.5 py-2 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
            Global Event Ledger ({filteredEvents.length} shown)
          </span>
          <input
            type="text"
            value={filterSub}
            onChange={(e) => setFilterSub(e.target.value)}
            placeholder="Filter by Submission ID, event type, or actor..."
            className="w-72 border border-[#C4C4BC] rounded-[3px] px-2.5 py-1 text-[12px] bg-white"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10.5px] uppercase text-[#596170]">
                <th className="py-2 px-3">Seq</th>
                <th className="py-2 px-3">UTC Timestamp</th>
                <th className="py-2 px-3">Submission</th>
                <th className="py-2 px-3">Event Type</th>
                <th className="py-2 px-3">Actor</th>
                <th className="py-2 px-3">Summary</th>
                <th className="py-2 px-3">Packet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEB]">
              {filteredEvents.map((ev) => (
                <tr key={ev.id}>
                  <td className="py-2 px-3 font-mono-num text-[#767D8A]">#{ev.seq}</td>
                  <td className="py-2 px-3 font-mono-num text-[11px] whitespace-nowrap">
                    {ev.timestamp.replace('T', ' ').slice(0, 19)}Z
                  </td>
                  <td className="py-2 px-3 font-mono-num whitespace-nowrap">
                    {ev.submissionId.startsWith('SUB-') ? (
                      <Link
                        href={`/submissions/${ev.submissionId}`}
                        className="text-[#1B365D] font-medium hover:underline"
                      >
                        {ev.submissionId}
                      </Link>
                    ) : (
                      <span className="text-[#596170]">{ev.submissionId}</span>
                    )}
                  </td>
                  <td className="py-2 px-3">
                    <StatusBadge
                      label={ev.eventType}
                      tone={
                        ev.eventType === 'HUMAN_DECISION_RECORDED'
                          ? 'green'
                          : ev.actorType === 'AGENT'
                            ? 'navy'
                            : 'neutral'
                      }
                    />
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    {ev.actorName}{' '}
                    <span className="text-[11px] text-[#767D8A]">({ev.actorRole})</span>
                  </td>
                  <td className="py-2 px-3 text-[#3E434D]">{ev.summary}</td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    {ev.submissionId.startsWith('SUB-') && (
                      <a
                        href={`/api/submissions/${ev.submissionId}/audit-packet?format=pdf`}
                        className="text-[11px] text-[#1B365D] hover:underline font-mono-num"
                      >
                        PDF
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
