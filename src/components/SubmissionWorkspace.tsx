'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  Edit3,
  FileText,
  Lock,
  Mail,
  Play,
  ShieldAlert,
} from 'lucide-react';
import { usePersona } from '@/components/PersonaContext';
import {
  formatUsd,
  StatusBadge,
  toneForDisposition,
} from '@/components/StatusBadge';
import {
  canPersonaApproveQuote,
  DECLINATION_REASON_CODES,
} from '@/lib/domain/authority';
import type {
  AgentRunRecord,
  AuditEvent,
  AuthorityTier,
  SubmissionRecord,
} from '@/lib/types';

type TabKey = 'brief' | 'data' | 'docs' | 'trace' | 'audit';

export function SubmissionWorkspace({ submissionId }: { submissionId: string }) {
  const { persona } = usePersona();
  const [submission, setSubmission] = useState<SubmissionRecord | null>(null);
  const [agentRuns, setAgentRuns] = useState<AgentRunRecord[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>('brief');

  // Action states
  const [runningAgents, setRunningAgents] = useState(false);
  const [syncingPas, setSyncingPas] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; msg: string } | null>(null);

  // Decision form state
  const [disposition, setDisposition] = useState<'QUOTE' | 'DECLINE' | 'REFER'>('QUOTE');
  const [rationale, setRationale] = useState('');
  const [overrideJustification, setOverrideJustification] = useState('');
  const [selectedReasonCodes, setSelectedReasonCodes] = useState<string[]>([]);
  const [referredToTier, setReferredToTier] = useState<AuthorityTier>('SENIOR_UW');
  const [quotedPremium, setQuotedPremium] = useState('');
  const [quotedDeductible, setQuotedDeductible] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);

  // Field edit state
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editReason, setEditReason] = useState('');

  // RFI composer state
  const [rfiTo, setRfiTo] = useState('');
  const [rfiSubject, setRfiSubject] = useState('');
  const [rfiBody, setRfiBody] = useState('');
  const [sendingRfi, setSendingRfi] = useState(false);

  // Expanders
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [expandedToolIds, setExpandedToolIds] = useState<Record<string, boolean>>({});

  const loadSubmission = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/submissions/${submissionId}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Submission not found');
      const data = await res.json();
      const sub: SubmissionRecord = data.submission;
      setSubmission(sub);
      setAgentRuns(data.agentRuns || []);
      setAuditEvents(data.auditEvents || []);

      // Initialize form defaults sensibly
      setRfiTo(sub.brokerEmail);
      setRfiSubject(sub.completenessCheck?.draftRfiSubject || `Missing Info — ${sub.id}`);
      setRfiBody(sub.completenessCheck?.draftRfiBody || '');
      if (sub.extractedData) {
        setQuotedPremium(String(sub.extractedData.targetPremiumUsd || 75000));
        setQuotedDeductible(String(sub.extractedData.deductibleRequested || 25000));
      }
      if (sub.recommendation) {
        if (sub.recommendation.disposition === 'DECLINE') {
          setDisposition('DECLINE');
          if (sub.recommendation.declinationReasonCode) {
            setSelectedReasonCodes([sub.recommendation.declinationReasonCode]);
          }
        } else if (sub.recommendation.disposition === 'REFER') {
          setDisposition('REFER');
          setReferredToTier(
            sub.requiredAuthorityTier === 'CUO' ? 'CUO' : 'SENIOR_UW'
          );
        } else {
          setDisposition('QUOTE');
        }
      }
    } catch (err) {
      setFeedback({ tone: 'err', msg: err instanceof Error ? err.message : 'Load error' });
    } finally {
      setLoading(false);
    }
  }, [submissionId]);

  useEffect(() => {
    loadSubmission();
  }, [loadSubmission]);

  const showNotice = (tone: 'ok' | 'err', msg: string) => {
    setFeedback({ tone, msg });
  };

  const handleRunAgents = async () => {
    setRunningAgents(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/submissions/${submissionId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actorId: persona.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent run failed');
      setSubmission(data.submission);
      setAgentRuns(data.agentRuns || []);
      setAuditEvents(data.auditEvents || []);
      showNotice(
        'ok',
        `Completed 4-agent triage run ${data.run.id} (${data.run.engineMode}) in ${data.run.durationMs}ms.`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Agent run failed');
    } finally {
      setRunningAgents(false);
    }
  };

  const handlePasSync = async () => {
    setSyncingPas(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/submissions/${submissionId}/pas-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actorId: persona.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'PAS sync failed');
      setSubmission(data.submission);
      setAuditEvents(data.auditEvents || []);
      showNotice(
        'ok',
        `Synced verified intake data to Tarnfield PAS as ${data.pasRecord.policyOrRefNumber}.`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'PAS sync failed');
    } finally {
      setSyncingPas(false);
    }
  };

  const handleSaveFieldEdit = async (fieldKey: string) => {
    try {
      const res = await fetch(`/api/submissions/${submissionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId: persona.id,
          action: 'EDIT_FIELD',
          fieldKey,
          newValue: editValue,
          reason: editReason || 'Verified against source document',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');
      setSubmission(data.submission);
      setAuditEvents(data.auditEvents || []);
      setEditingField(null);
      setEditReason('');
      showNotice('ok', `Updated field "${fieldKey}" and logged change in audit trail.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Edit failed');
    }
  };

  const handleResolveDiscrepancy = async (discrepancyId: string) => {
    const res = await fetch(`/api/submissions/${submissionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actorId: persona.id,
        action: 'RESOLVE_DISCREPANCY',
        discrepancyId,
        reason: `Reconciled by ${persona.name} (${persona.role})`,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setSubmission(data.submission);
      setAuditEvents(data.auditEvents || []);
      showNotice('ok', `Marked discrepancy ${discrepancyId} resolved.`);
    }
  };

  const handleRouteToUw = async () => {
    const res = await fetch(`/api/submissions/${submissionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actorId: persona.id,
        action: 'ROUTE_TO_UW',
        reason: 'UA intake check complete; ready for underwriter decision',
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setSubmission(data.submission);
      setAuditEvents(data.auditEvents || []);
      showNotice('ok', 'Submission routed to Underwriter queue (READY_FOR_UW).');
    }
  };

  const handleSendRfi = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingRfi(true);
    try {
      const res = await fetch(`/api/submissions/${submissionId}/rfi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId: persona.id,
          toEmail: rfiTo,
          subject: rfiSubject,
          body: rfiBody,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record RFI');
      setSubmission(data.submission);
      setAuditEvents(data.auditEvents || []);
      showNotice('ok', `Recorded & dispatched Broker RFI ${data.rfi.id} to ${rfiTo}.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'RFI failed');
    } finally {
      setSendingRfi(false);
    }
  };

  const handleRecordDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingDecision(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/submissions/${submissionId}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId: persona.id,
          disposition,
          rationale,
          reasonCodes: selectedReasonCodes,
          overrideJustification: overrideJustification || undefined,
          referredToTier: disposition === 'REFER' ? referredToTier : undefined,
          quotedPremiumUsd: disposition === 'QUOTE' ? Number(quotedPremium) || undefined : undefined,
          deductibleUsd: disposition === 'QUOTE' ? Number(quotedDeductible) || undefined : undefined,
          subjectivities: submission?.recommendation?.recommendedTerms.subjectivities || [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Decision failed');
      setSubmission(data.submission);
      setAuditEvents(data.auditEvents || []);
      setRationale('');
      setOverrideJustification('');
      showNotice(
        'ok',
        `Human decision (${disposition}) recorded by ${persona.name} and sealed in immutable audit ledger.`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Decision failed');
    } finally {
      setSubmittingDecision(false);
    }
  };

  if (loading && !submission) {
    return (
      <div className="max-w-[1440px] mx-auto py-12 text-center text-[#596170]">
        Loading submission workspace...
      </div>
    );
  }

  if (!submission) {
    return (
      <div className="max-w-[1440px] mx-auto py-12 text-center">
        <p className="text-[#841C1C]">Submission {submissionId} not found.</p>
        <Link href="/" className="text-[#1B365D] underline mt-2 inline-block">
          Return to Inbox Queue
        </Link>
      </div>
    );
  }

  const ext = submission.extractedData;
  const effectiveTiv = Math.max(ext?.calculatedSovTivUsd || 0, ext?.reportedTivUsd || 0);
  const authQuoteCheck = canPersonaApproveQuote(
    persona,
    submission.requiredAuthorityTier,
    effectiveTiv
  );
  const agentRecDisp = submission.recommendation?.disposition ?? null;
  const willOverrideAgent = agentRecDisp !== null && agentRecDisp !== disposition;
  const isFinalDecided = submission.status === 'QUOTED' || submission.status === 'DECLINED';

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      {/* Sticky Submission Header */}
      <div className="bg-white border border-[#DCDCD6] rounded-[3px] px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[11.5px] text-[#596170] mb-1">
              <Link href="/" className="inline-flex items-center gap-1 hover:text-[#17191C]">
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Queue</span>
              </Link>
              <span>/</span>
              <span className="font-mono-num font-semibold text-[#17191C]">{submission.id}</span>
              <span>&middot;</span>
              <span>
                Broker: {submission.brokerName} ({submission.brokerFirm})
              </span>
              <span>&middot;</span>
              <span className="font-mono-num">Eff {ext?.effectiveDate || 'TBD'}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[18px] font-semibold tracking-tight text-[#17191C]">
                {ext?.namedInsured || submission.emailSubject}
              </h1>
              <StatusBadge
                label={submission.status.replace(/_/g, ' ')}
                tone={toneForDisposition(submission.status)}
              />
              {submission.appetiteEvaluation && (
                <StatusBadge
                  label={`APPETITE: ${submission.appetiteEvaluation.overallTier}`}
                  tone={toneForDisposition(submission.appetiteEvaluation.overallTier)}
                />
              )}
              <StatusBadge
                label={`AUTH: ${submission.requiredAuthorityTier.replace('_', ' ')}`}
                tone={submission.requiredAuthorityTier === 'UW' ? 'neutral' : 'amber'}
              />
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-4 text-[12px] text-[#4C525D] font-mono-num">
              <span>TIV: {formatUsd(effectiveTiv)}</span>
              <span>NAICS: {ext?.naicsCode || '—'}</span>
              <span>Target Prem: {formatUsd(ext?.targetPremiumUsd)}</span>
              <span>
                5-Yr LR: {submission.appetiteEvaluation?.lossMetrics.fiveYearLossRatioPct ?? 0}%
              </span>
              <span>
                PAS:{' '}
                {submission.pasSync.synced
                  ? submission.pasSync.pasSubmissionId
                  : 'Unsynced'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRunAgents}
              disabled={runningAgents}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-[#C4C4BC] rounded-[3px] text-[12px] font-medium text-[#17191C] hover:bg-[#F5F5F2] disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningAgents ? 'Running 4 Agents...' : 'Re-Run Agents'}</span>
            </button>

            <button
              type="button"
              onClick={handlePasSync}
              disabled={syncingPas || !persona.canSyncPas}
              title={
                persona.canSyncPas
                  ? 'Push verified intake fields to Tarnfield Policy Admin System'
                  : 'Current role has read-only PAS access'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-[#C4C4BC] rounded-[3px] text-[12px] font-medium text-[#17191C] hover:bg-[#F5F5F2] disabled:opacity-50 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>
                {syncingPas
                  ? 'Syncing...'
                  : submission.pasSync.synced
                    ? 'Update PAS'
                    : 'Sync to PAS'}
              </span>
            </button>

            <a
              href={`/api/submissions/${submission.id}/audit-packet?format=pdf`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#1B365D] text-white rounded-[3px] text-[12px] font-medium hover:bg-[#142847]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Audit Packet (PDF)</span>
            </a>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-3 pt-2 border-t border-[#E7E7E2] flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['brief', 'Brief & Decision'],
              ['data', `Extracted Data & SOV (${submission.locations.length})`],
              [
                'docs',
                `Documents & RFI (${submission.documents?.length || 0})`,
              ],
              ['trace', `Agent Trace (${agentRuns.length})`],
              ['audit', `Audit Record (${auditEvents.length})`],
            ] as Array<[TabKey, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-[3px] cursor-pointer whitespace-nowrap ${
                tab === k
                  ? 'bg-[#171C24] text-white'
                  : 'text-[#4C525D] hover:bg-[#EFEFEB] hover:text-[#17191C]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2 border rounded-[3px] text-[12px] flex items-center justify-between ${
            feedback.tone === 'ok'
              ? 'bg-[#ECF6F0] border-[#B8DEC6] text-[#14532D]'
              : 'bg-[#FCEEEE] border-[#ECC2C2] text-[#841C1C]'
          }`}
        >
          <span>{feedback.msg}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline text-[11px] ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: BRIEF & HUMAN DECISION                                       */}
      {/* =================================================================== */}
      {tab === 'brief' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left 7 cols: Evidence, Alerts, Agent Recommendation, Rule Scorecard */}
          <div className="lg:col-span-7 space-y-4">
            {/* Cross-Document Discrepancy Alerts */}
            {submission.discrepancies.length > 0 && (
              <div className="bg-[#FCEEEE] border border-[#E4B4B4] rounded-[3px] p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-[#841C1C] font-semibold text-[12.5px]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Cross-Document Discrepancies Detected ({submission.discrepancies.length})
                  </span>
                </div>
                {submission.discrepancies.map((d) => (
                  <div
                    key={d.id}
                    className="bg-white border border-[#ECC2C2] rounded-[3px] p-2.5 text-[12px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-[#17191C]">
                        <span className="font-mono-num text-[#841C1C] mr-1.5">[{d.id}]</span>
                        {d.field}
                      </div>
                      {d.resolved ? (
                        <StatusBadge label="RECONCILED" tone="green" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleResolveDiscrepancy(d.id)}
                          className="text-[11px] px-2 py-0.5 bg-[#FAF9F7] border border-[#C4C4BC] rounded-[2px] text-[#17191C] hover:bg-[#EFEFEB] cursor-pointer"
                        >
                          Mark Reconciled
                        </button>
                      )}
                    </div>
                    <p className="text-[#4C525D]">{d.summary}</p>
                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono-num">
                      <div className="bg-[#FAF9F7] p-1.5 rounded-[2px] border border-[#E7E7E2]">
                        <span className="text-[#767D8A] block">{d.sourceA}</span>
                        <span className="text-[#17191C]">{d.valueA}</span>
                      </div>
                      <div className="bg-[#FAF9F7] p-1.5 rounded-[2px] border border-[#E7E7E2]">
                        <span className="text-[#767D8A] block">{d.sourceB}</span>
                        <span className="text-[#841C1C] font-medium">{d.valueB}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* PAS Clearance Banner */}
            {submission.pasClearance && (
              <div
                className={`border rounded-[3px] px-3.5 py-2.5 flex items-start justify-between gap-3 ${
                  submission.pasClearance.status === 'CLEAR'
                    ? 'bg-white border-[#DCDCD6]'
                    : 'bg-[#FDF6E7] border-[#E8C988]'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#596170]">
                      Policy System (PAS) Clearance Check
                    </span>
                    <StatusBadge
                      label={submission.pasClearance.status.replace('_', ' ')}
                      tone={toneForDisposition(submission.pasClearance.status)}
                    />
                    <span className="font-mono-num text-[11px] text-[#767D8A]">
                      {submission.pasClearance.ruleCitation}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#17191C]">{submission.pasClearance.summary}</p>
                </div>
                <Link
                  href="/pas"
                  className="text-[11.5px] text-[#1B365D] hover:underline whitespace-nowrap shrink-0"
                >
                  Open PAS &rarr;
                </Link>
              </div>
            )}

            {/* Agent Recommendation Brief */}
            {submission.recommendation && (
              <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
                <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#596170]">
                      Agent Triage Recommendation
                    </span>
                    <StatusBadge
                      label={submission.recommendation.disposition.replace('_', ' ')}
                      tone={toneForDisposition(submission.recommendation.disposition)}
                    />
                  </div>
                  <span className="text-[11px] font-mono-num text-[#767D8A]">
                    NON-BINDING &middot; RUN {submission.recommendation.agentRunId}
                  </span>
                </div>

                <div className="p-3.5 space-y-3">
                  <div>
                    <div className="font-semibold text-[13.5px] text-[#17191C]">
                      {submission.recommendation.headline}
                    </div>
                    <p className="text-[12.5px] text-[#3E434D] mt-1 leading-relaxed">
                      {submission.recommendation.executiveSummary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div className="border border-[#E7E7E2] rounded-[3px] p-2.5 bg-[#FAFBF9]">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#14532D] mb-1.5">
                        Underwriting Strengths
                      </div>
                      {submission.recommendation.keyPositives.length === 0 ? (
                        <div className="text-[11.5px] text-[#767D8A]">None noted.</div>
                      ) : (
                        <ul className="space-y-1 text-[12px] text-[#17191C] list-disc pl-4">
                          {submission.recommendation.keyPositives.map((p, i) => (
                            <li key={i}>{p}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="border border-[#E7E7E2] rounded-[3px] p-2.5 bg-[#FDFBF9]">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#841C1C] mb-1.5">
                        Risk Concerns &amp; Escalation Triggers
                      </div>
                      {submission.recommendation.keyConcerns.length === 0 ? (
                        <div className="text-[11.5px] text-[#767D8A]">No material concerns flagged.</div>
                      ) : (
                        <ul className="space-y-1 text-[12px] text-[#17191C] list-disc pl-4">
                          {submission.recommendation.keyConcerns.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  {submission.recommendation.recommendedTerms.indicativePremiumRange && (
                    <div className="border-t border-[#E7E7E2] pt-2.5 grid grid-cols-3 gap-3 text-[12px]">
                      <div>
                        <span className="block text-[10.5px] uppercase text-[#767D8A] font-semibold">
                          Indicative Premium
                        </span>
                        <span className="font-mono-num font-medium text-[#17191C]">
                          {submission.recommendation.recommendedTerms.indicativePremiumRange}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10.5px] uppercase text-[#767D8A] font-semibold">
                          AOP Deductible
                        </span>
                        <span className="font-mono-num font-medium text-[#17191C]">
                          {submission.recommendation.recommendedTerms.recommendedDeductible}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10.5px] uppercase text-[#767D8A] font-semibold">
                          Wind / Hail Terms
                        </span>
                        <span className="font-mono-num font-medium text-[#17191C]">
                          {submission.recommendation.recommendedTerms.windHailSublimit}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Appetite & Authority Scorecard */}
            {submission.appetiteEvaluation && (
              <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
                <div className="px-3.5 py-2 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#596170]">
                    Appetite &amp; Guideline Rule Checks ({submission.appetiteEvaluation.guideVersion})
                  </span>
                  <span className="font-mono-num text-[11.5px] font-semibold text-[#17191C]">
                    Fit Score: {submission.appetiteEvaluation.score} / 100
                  </span>
                </div>
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#E7E7E2] bg-[#F7F7F4] text-[10.5px] uppercase text-[#596170]">
                      <th className="py-1.5 px-3">Rule</th>
                      <th className="py-1.5 px-3">Check &amp; Observed Value</th>
                      <th className="py-1.5 px-3 text-right">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEFEB]">
                    {submission.appetiteEvaluation.ruleChecks.map((rc) => (
                      <tr key={rc.ruleId + rc.title}>
                        <td className="py-2 px-3 align-top font-mono-num text-[11px] text-[#596170] whitespace-nowrap">
                          {rc.ruleId}
                        </td>
                        <td className="py-2 px-3 align-top">
                          <div className="font-medium text-[#17191C]">{rc.title}</div>
                          <div className="font-mono-num text-[11.5px] text-[#3E434D] mt-0.5">
                            {rc.actualValue}
                          </div>
                          <div className="text-[11px] text-[#767D8A] mt-0.5">
                            {rc.detail} ({rc.citation})
                          </div>
                        </td>
                        <td className="py-2 px-3 align-top text-right">
                          <StatusBadge
                            label={rc.status}
                            tone={toneForDisposition(rc.status)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right 5 cols: Human Underwriter Decision & Governance Panel */}
          <div className="lg:col-span-5 space-y-4">
            {/* Existing Human Decision Record (if already decided) */}
            {submission.decision && (
              <div className="bg-white border-2 border-[#1B365D] rounded-[3px]">
                <div className="px-3.5 py-2.5 bg-[#1B365D] text-white flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-[12.5px]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Recorded Human Decision</span>
                  </div>
                  <span className="font-mono-num text-[11px] opacity-90">
                    {submission.decision.disposition}
                  </span>
                </div>
                <div className="p-3.5 space-y-2.5 text-[12px]">
                  <div className="grid grid-cols-2 gap-2 pb-2 border-b border-[#EFEFEB]">
                    <div>
                      <span className="block text-[10.5px] uppercase text-[#767D8A]">Decided By</span>
                      <span className="font-semibold text-[#17191C]">
                        {submission.decision.decidedByName} ({submission.decision.decidedByRole})
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10.5px] uppercase text-[#767D8A]">Timestamp</span>
                      <span className="font-mono-num text-[#17191C]">
                        {submission.decision.decidedAt.replace('T', ' ').slice(0, 19)}Z
                      </span>
                    </div>
                  </div>

                  {submission.decision.humanOverrodeAgent && (
                    <div className="p-2 bg-[#FDF6E7] border border-[#EED39C] rounded-[3px] text-[11.5px] text-[#7C3A06]">
                      <div className="font-semibold">
                        Human Overrode Agent Recommendation (Agent: {submission.decision.agentRecommendationAtDecision})
                      </div>
                      <div className="mt-0.5">{submission.decision.overrideJustification}</div>
                    </div>
                  )}

                  <div>
                    <span className="block text-[10.5px] uppercase text-[#767D8A] mb-0.5">
                      Underwriter Rationale
                    </span>
                    <p className="text-[#17191C] leading-relaxed">{submission.decision.rationale}</p>
                  </div>

                  {submission.decision.quoteTerms?.quotedPremiumUsd && (
                    <div className="grid grid-cols-2 gap-2 bg-[#F7F7F4] p-2 rounded-[3px] border border-[#E7E7E2] font-mono-num">
                      <div>
                        <span className="block text-[10px] uppercase text-[#767D8A]">Quoted Premium</span>
                        <span className="font-semibold text-[#14532D]">
                          {formatUsd(submission.decision.quoteTerms.quotedPremiumUsd)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-[#767D8A]">Deductible</span>
                        <span className="font-semibold text-[#17191C]">
                          {formatUsd(submission.decision.quoteTerms.deductibleUsd)}
                        </span>
                      </div>
                    </div>
                  )}

                  {submission.decision.reasonCodes.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {submission.decision.reasonCodes.map((c) => (
                        <StatusBadge key={c} label={c} tone="neutral" />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Active Human Decision Form (shown if not final QUOTED/DECLINED) */}
            {!isFinalDecided && (
              <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
                <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#17191C]">
                    Human Underwriting Decision
                  </span>
                  <span className="text-[11px] font-mono-num text-[#596170]">
                    {persona.name} ({persona.role})
                  </span>
                </div>

                {!persona.canDecide ? (
                  <div className="p-4 space-y-3">
                    <div className="flex items-start gap-2.5 p-3 bg-[#F7F7F4] border border-[#DCDCD6] rounded-[3px] text-[12px] text-[#3E434D]">
                      <Lock className="w-4 h-4 text-[#596170] shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-[#17191C]">
                          Decision Controls Locked for {persona.title}
                        </div>
                        <p className="mt-1">
                          Only credentialed Underwriters, Senior Underwriters, or the CUO may sign off a Quote, Decline, or Referral decision. Switch active operator role in the left rail to test underwriter sign-off.
                        </p>
                      </div>
                    </div>

                    {persona.role === 'UA' && (
                      <div className="space-y-2 pt-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#596170]">
                          Underwriting Assistant Actions
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={handleRouteToUw}
                            className="px-3 py-1.5 bg-[#1B365D] text-white rounded-[3px] text-[12px] font-medium hover:bg-[#142847] cursor-pointer"
                          >
                            Mark Ready for Underwriter
                          </button>
                          <button
                            type="button"
                            onClick={() => setTab('docs')}
                            className="px-3 py-1.5 bg-white border border-[#C4C4BC] rounded-[3px] text-[12px] text-[#17191C] hover:bg-[#F5F5F2] cursor-pointer"
                          >
                            Review / Send Broker RFI
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleRecordDecision} className="p-3.5 space-y-3">
                    {/* Authority Guardrail Notice */}
                    {!authQuoteCheck.allowed && (
                      <div className="p-2.5 bg-[#FDF6E7] border border-[#E8C988] rounded-[3px] text-[11.5px] text-[#7C3A06] flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-semibold">Authority Guardrail Active: </span>
                          {authQuoteCheck.reason}
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#596170] mb-1.5">
                        Disposition
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['QUOTE', 'REFER', 'DECLINE'] as const).map((d) => {
                          const disabled = d === 'QUOTE' && !authQuoteCheck.allowed;
                          return (
                            <button
                              key={d}
                              type="button"
                              disabled={disabled}
                              onClick={() => setDisposition(d)}
                              className={`py-2 px-2 text-[12px] font-semibold rounded-[3px] border text-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                disposition === d
                                  ? d === 'QUOTE'
                                    ? 'bg-[#14532D] text-white border-[#14532D]'
                                    : d === 'DECLINE'
                                      ? 'bg-[#841C1C] text-white border-[#841C1C]'
                                      : 'bg-[#7C3A06] text-white border-[#7C3A06]'
                                  : 'bg-white text-[#3E434D] border-[#C4C4BC] hover:bg-[#F5F5F2]'
                              }`}
                            >
                              {d}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {disposition === 'QUOTE' && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                            Quoted Premium (USD)
                          </label>
                          <input
                            type="number"
                            value={quotedPremium}
                            onChange={(e) => setQuotedPremium(e.target.value)}
                            className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                            AOP Deductible (USD)
                          </label>
                          <input
                            type="number"
                            value={quotedDeductible}
                            onChange={(e) => setQuotedDeductible(e.target.value)}
                            className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-num"
                          />
                        </div>
                      </div>
                    )}

                    {disposition === 'REFER' && (
                      <div>
                        <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                          Escalate to Authority Tier
                        </label>
                        <select
                          value={referredToTier}
                          onChange={(e) => setReferredToTier(e.target.value as AuthorityTier)}
                          className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] bg-white"
                        >
                          <option value="SENIOR_UW">Senior Underwriter (Marcus Vance · $25M Auth)</option>
                          <option value="CUO">Chief Underwriting Officer (Dana Whitfield · $100M Auth)</option>
                        </select>
                      </div>
                    )}

                    {disposition === 'DECLINE' && (
                      <div>
                        <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                          Standardized Declination Reason Code (Compliance)
                        </label>
                        <select
                          value={selectedReasonCodes[0] || 'DEC-01'}
                          onChange={(e) => setSelectedReasonCodes([e.target.value])}
                          className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] bg-white"
                        >
                          {DECLINATION_REASON_CODES.map((rc) => (
                            <option key={rc.code} value={rc.code}>
                              {rc.code} — {rc.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                        Written Underwriting Rationale (Required for Audit)
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={rationale}
                        onChange={(e) => setRationale(e.target.value)}
                        placeholder="Document the underwriting reasoning, risk controls, or referral instructions..."
                        className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px]"
                      />
                    </div>

                    {willOverrideAgent && (
                      <div className="p-2.5 bg-[#FDF6E7] border border-[#E8C988] rounded-[3px] space-y-1.5">
                        <div className="text-[11.5px] font-semibold text-[#7C3A06]">
                          Agent Override Detected (Agent recommended {agentRecDisp})
                        </div>
                        <label className="block text-[11px] text-[#7C3A06]">
                          Compliance requires documented justification when overriding the agent recommendation:
                        </label>
                        <textarea
                          rows={2}
                          required
                          value={overrideJustification}
                          onChange={(e) => setOverrideJustification(e.target.value)}
                          placeholder="Explain why human judgment departs from agent recommendation..."
                          className="w-full bg-white border border-[#D8B46C] rounded-[3px] px-2 py-1.5 text-[12px]"
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submittingDecision || (disposition === 'QUOTE' && !authQuoteCheck.allowed)}
                      className="w-full py-2 bg-[#1B365D] text-white rounded-[3px] text-[12.5px] font-semibold hover:bg-[#142847] disabled:opacity-45 cursor-pointer"
                    >
                      {submittingDecision
                        ? 'Recording Decision...'
                        : `Sign Off ${disposition} as ${persona.name}`}
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Quick Missing Info / Completeness Card */}
            {submission.completenessCheck && (
              <div className="bg-white border border-[#DCDCD6] rounded-[3px] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#596170]">
                    Submission Completeness
                  </span>
                  <span className="font-mono-num text-[12px] font-semibold text-[#17191C]">
                    {submission.completenessCheck.completenessPct}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#EFEFEB] rounded-[2px] overflow-hidden">
                  <div
                    className={`h-full ${
                      submission.completenessCheck.completeForQuoting
                        ? 'bg-[#14532D]'
                        : 'bg-[#B45309]'
                    }`}
                    style={{ width: `${submission.completenessCheck.completenessPct}%` }}
                  />
                </div>
                <div className="text-[11.5px] text-[#4C525D] flex justify-between pt-0.5">
                  <span>
                    Hard Blockers:{' '}
                    <strong className="font-mono-num">
                      {submission.completenessCheck.hardBlockers.length}
                    </strong>
                  </span>
                  <span>
                    Subjectivities:{' '}
                    <strong className="font-mono-num">
                      {submission.completenessCheck.subjectivities.length}
                    </strong>
                  </span>
                </div>
                {submission.completenessCheck.hardBlockers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab('docs')}
                    className="w-full mt-1 py-1.5 border border-[#C4C4BC] rounded-[3px] text-[12px] text-[#1B365D] font-medium hover:bg-[#F5F5F2] cursor-pointer"
                  >
                    Review Missing Items &amp; Broker RFI Draft &rarr;
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: EXTRACTED DATA, PROVENANCE, SOV & LOSS RUNS                  */}
      {/* =================================================================== */}
      {tab === 'data' && ext && (
        <div className="space-y-4">
          {/* Structured Extracted Fields with Inline Provenance & Human Edit */}
          <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
            <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between">
              <div>
                <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
                  Extracted Underwriting Fields &amp; Source Provenance
                </span>
                <p className="text-[11px] text-[#596170]">
                  Click Edit to verify or correct any agent-extracted value. All edits are permanently attributed in the audit ledger.
                </p>
              </div>
            </div>

            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10.5px] uppercase text-[#596170]">
                  <th className="py-2 px-3 w-48">Field</th>
                  <th className="py-2 px-3">Extracted Value</th>
                  <th className="py-2 px-3">Source Citation &amp; Provenance</th>
                  <th className="py-2 px-3 text-right w-28">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEB]">
                {(
                  [
                    ['namedInsured', 'Named Insured', ext.namedInsured],
                    ['fein', 'FEIN', ext.fein || '—'],
                    ['naicsCode', 'NAICS Code', ext.naicsCode],
                    ['naicsDescription', 'NAICS Description', ext.naicsDescription],
                    ['operationsSummary', 'Operations Summary', ext.operationsSummary],
                    ['effectiveDate', 'Effective Date', ext.effectiveDate],
                    ['reportedTivUsd', 'Cover-Reported TIV', formatUsd(ext.reportedTivUsd)],
                    ['calculatedSovTivUsd', 'SOV-Computed TIV', formatUsd(ext.calculatedSovTivUsd)],
                    ['glLimitRequested', 'GL Limits Requested', ext.glLimitRequested],
                    ['deductibleRequested', 'Property Deductible', formatUsd(ext.deductibleRequested)],
                    ['targetPremiumUsd', 'Target / Expiring Premium', formatUsd(ext.targetPremiumUsd)],
                    ['annualRevenueUsd', 'Annual Revenue', formatUsd(ext.annualRevenueUsd)],
                    ['employeeCount', 'Employee Count', String(ext.employeeCount)],
                  ] as Array<[string, string, string]>
                ).map(([key, label, displayVal]) => {
                  const prov = ext.provenance?.[key];
                  const isEditing = editingField === key;
                  const rawRecord = ext as unknown as Record<string, unknown>;

                  return (
                    <tr key={key}>
                      <td className="py-2 px-3 font-medium text-[#3E434D] align-top">{label}</td>
                      <td className="py-2 px-3 align-top">
                        {isEditing ? (
                          <div className="space-y-1.5 max-w-md">
                            <input
                              type="text"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              className="w-full border border-[#1B365D] rounded-[3px] px-2 py-1 text-[12px] font-mono-num"
                            />
                            <input
                              type="text"
                              value={editReason}
                              onChange={(e) => setEditReason(e.target.value)}
                              placeholder="Audit reason for edit (e.g., Confirmed on ACORD p.2)"
                              className="w-full border border-[#C4C4BC] rounded-[3px] px-2 py-1 text-[11.5px]"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSaveFieldEdit(key)}
                                className="px-2.5 py-1 bg-[#1B365D] text-white rounded-[2px] text-[11px] cursor-pointer"
                              >
                                Save Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingField(null)}
                                className="px-2.5 py-1 border border-[#C4C4BC] rounded-[2px] text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <span className="font-mono-num text-[#17191C]">{displayVal}</span>
                            {prov?.editedByHuman && (
                              <div className="mt-0.5 text-[10.5px] text-[#14532D]">
                                Verified/edited by {prov.editedByHuman.actorName} (was:{' '}
                                {prov.editedByHuman.previousValue}) &mdash; {prov.editedByHuman.reason}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 align-top text-[11px] text-[#596170]">
                        {prov ? (
                          <div>
                            <span className="font-mono-num text-[#1B365D]">
                              {prov.documentName} &middot; {prov.location}
                            </span>
                            <span className="ml-2 font-mono-num text-[#767D8A]">
                              ({Math.round(prov.confidence * 100)}%)
                            </span>
                            <div className="text-[#767D8A] truncate max-w-md mt-0.5">
                              &ldquo;{prov.snippet}&rdquo;
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2 px-3 align-top text-right">
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingField(key);
                              setEditValue(String(rawRecord[key] ?? ''));
                            }}
                            className="inline-flex items-center gap-1 text-[11px] text-[#4C525D] hover:text-[#1B365D] cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Statement of Values (SOV) Schedule */}
          <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
            <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between">
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
                Statement of Values (SOV) &mdash; COPE Schedule ({submission.locations.length} Locations)
              </span>
              <span className="font-mono-num text-[12px] font-semibold text-[#17191C]">
                Computed Total TIV: {formatUsd(submission.locations.reduce((s, l) => s + l.totalValue, 0))}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11.5px]">
                <thead>
                  <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10px] uppercase text-[#596170]">
                    <th className="py-2 px-2.5">#</th>
                    <th className="py-2 px-2.5">Location &amp; Address</th>
                    <th className="py-2 px-2.5 text-right">Building</th>
                    <th className="py-2 px-2.5 text-right">Contents</th>
                    <th className="py-2 px-2.5 text-right">BI</th>
                    <th className="py-2 px-2.5 text-right">Total TIV</th>
                    <th className="py-2 px-2.5">Construction</th>
                    <th className="py-2 px-2.5">Built / Roof</th>
                    <th className="py-2 px-2.5">Sprink / PC</th>
                    <th className="py-2 px-2.5">CAT &amp; Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEB]">
                  {submission.locations.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-[#767D8A]">
                        No SOV spreadsheet rows parsed for this submission.
                      </td>
                    </tr>
                  ) : (
                    submission.locations.map((loc) => (
                      <tr key={loc.locationNumber + loc.name}>
                        <td className="py-2 px-2.5 font-mono-num">{loc.locationNumber}</td>
                        <td className="py-2 px-2.5">
                          <div className="font-medium text-[#17191C]">{loc.name}</div>
                          <div className="text-[11px] text-[#767D8A]">
                            {loc.address}, {loc.city}, {loc.state} {loc.zip}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-num">
                          {formatUsd(loc.buildingValue)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-num">
                          {formatUsd(loc.contentsValue)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-num">
                          {formatUsd(loc.biValue)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-num font-semibold text-[#17191C]">
                          {formatUsd(loc.totalValue)}
                        </td>
                        <td className="py-2 px-2.5">{loc.construction}</td>
                        <td className="py-2 px-2.5 font-mono-num">
                          {loc.yearBuilt ?? <span className="text-[#841C1C]">MISS</span>} /{' '}
                          {loc.roofYear ?? <span className="text-[#841C1C] font-semibold">MISS</span>}
                        </td>
                        <td className="py-2 px-2.5 font-mono-num">
                          {loc.sprinklered === null ? (
                            <span className="text-[#841C1C] font-semibold">MISS</span>
                          ) : loc.sprinklered ? (
                            'Yes'
                          ) : (
                            <span className="text-[#841C1C]">No</span>
                          )}{' '}
                          / PC {loc.protectionClass ?? '—'}
                        </td>
                        <td className="py-2 px-2.5">
                          <div className="flex flex-wrap gap-1">
                            <span className="text-[10.5px] text-[#4C525D]">{loc.catZone}</span>
                            {loc.riskFlags.map((f) => (
                              <StatusBadge
                                key={f}
                                label={f}
                                tone={
                                  f.includes('MISSING') || f.includes('TIER_1') || f.includes('UNSPRINKLERED')
                                    ? 'red'
                                    : 'amber'
                                }
                              />
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 5-Year Loss Run Ledger */}
          <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
            <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between">
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
                Carrier Loss Runs ({ext.lossRunsYearsProvided} Years Provided &middot; Valued{' '}
                {ext.lossRunsValuationDate || 'N/A'})
              </span>
              <span className="font-mono-num text-[12px] font-semibold text-[#17191C]">
                Total Incurred:{' '}
                {formatUsd(submission.lossRuns.reduce((s, l) => s + l.totalIncurred, 0))}
              </span>
            </div>
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10.5px] uppercase text-[#596170]">
                  <th className="py-2 px-3">Claim #</th>
                  <th className="py-2 px-3">Date of Loss</th>
                  <th className="py-2 px-3">Line</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Paid</th>
                  <th className="py-2 px-3 text-right">Reserve</th>
                  <th className="py-2 px-3 text-right">Total Incurred</th>
                  <th className="py-2 px-3">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEB]">
                {submission.lossRuns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-5 text-center text-[#767D8A]">
                      No claims listed in parsed loss run documents.
                    </td>
                  </tr>
                ) : (
                  submission.lossRuns.map((l) => (
                    <tr key={l.claimNumber}>
                      <td className="py-2 px-3 font-mono-num font-medium">{l.claimNumber}</td>
                      <td className="py-2 px-3 font-mono-num">{l.dateOfLoss}</td>
                      <td className="py-2 px-3">{l.lineOfBusiness}</td>
                      <td className="py-2 px-3">
                        <StatusBadge
                          label={l.status.toUpperCase()}
                          tone={l.status === 'Open' ? 'amber' : 'neutral'}
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">{formatUsd(l.paid)}</td>
                      <td className="py-2 px-3 text-right font-mono-num">{formatUsd(l.reserved)}</td>
                      <td className="py-2 px-3 text-right font-mono-num font-semibold">
                        {formatUsd(l.totalIncurred)}
                      </td>
                      <td className="py-2 px-3 text-[#3E434D]">{l.description}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: SOURCE DOCUMENTS & BROKER RFI COMPOSER                       */}
      {/* =================================================================== */}
      {tab === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Source Documents */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
              <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7]">
                <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
                  Ingested Source Documents (SHA-256 Verified)
                </span>
              </div>
              <div className="divide-y divide-[#EFEFEB]">
                {(submission.documents || []).map((doc) => {
                  const isOpen = expandedDocId === doc.id;
                  return (
                    <div key={doc.id} className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-[#596170] shrink-0" />
                            <span className="font-medium text-[#17191C] truncate">
                              {doc.filename}
                            </span>
                            <StatusBadge label={doc.docType} tone="navy" />
                          </div>
                          <div className="mt-1 text-[10.5px] font-mono-num text-[#767D8A] break-all">
                            {(doc.sizeBytes / 1024).toFixed(1)} KB &middot; {doc.pageOrRowCount}{' '}
                            {doc.docType === 'SOV' ? 'rows' : 'page(s)'} &middot; SHA-256:{' '}
                            {doc.sha256.slice(0, 24)}...
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setExpandedDocId(isOpen ? null : doc.id)}
                            className="text-[11.5px] text-[#1B365D] hover:underline cursor-pointer"
                          >
                            {isOpen ? 'Hide Text' : 'Inspect Text'}
                          </button>
                          <a
                            href={`/api/submissions/${submission.id}/documents/${doc.id}`}
                            className="text-[11.5px] px-2 py-0.5 border border-[#C4C4BC] rounded-[2px] text-[#3E434D] hover:bg-[#F5F5F2]"
                          >
                            Download
                          </a>
                        </div>
                      </div>
                      {isOpen && (
                        <pre className="mt-2.5 p-2.5 bg-[#F7F7F4] border border-[#E7E7E2] rounded-[3px] text-[11px] font-mono-num whitespace-pre-wrap max-h-64 overflow-y-auto text-[#17191C]">
                          {doc.extractedText}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Missing Information Checklist */}
            {submission.completenessCheck && (
              <div className="bg-white border border-[#DCDCD6] rounded-[3px] p-3.5 space-y-3">
                <div className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
                  Completeness Audit Checklist
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-[#841C1C] mb-1">
                    Hard Blockers (Required Before Quote — {submission.completenessCheck.hardBlockers.length})
                  </div>
                  {submission.completenessCheck.hardBlockers.length === 0 ? (
                    <div className="text-[12px] text-[#14532D]">
                      None &mdash; all mandatory underwriting documents are on file.
                    </div>
                  ) : (
                    <ul className="space-y-1.5">
                      {submission.completenessCheck.hardBlockers.map((hb) => (
                        <li
                          key={hb.id}
                          className="p-2 bg-[#FCEEEE] border border-[#ECC2C2] rounded-[3px] text-[12px]"
                        >
                          <div className="font-semibold text-[#841C1C]">{hb.field}</div>
                          <div className="text-[#3E434D] mt-0.5">{hb.reason}</div>
                          <div className="text-[10.5px] font-mono-num text-[#767D8A] mt-0.5">
                            {hb.ruleCitation}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-[#7C3A06] mb-1">
                    Binding Subjectivities ({submission.completenessCheck.subjectivities.length})
                  </div>
                  {submission.completenessCheck.subjectivities.length === 0 ? (
                    <div className="text-[12px] text-[#596170]">No extra binding subjectivities flagged.</div>
                  ) : (
                    <ul className="space-y-1.5">
                      {submission.completenessCheck.subjectivities.map((s) => (
                        <li
                          key={s.id}
                          className="p-2 bg-[#FDF6E7] border border-[#EED39C] rounded-[3px] text-[12px]"
                        >
                          <div className="font-semibold text-[#7C3A06]">{s.field}</div>
                          <div className="text-[#3E434D] mt-0.5">{s.reason}</div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Broker RFI Composer */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
              <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#596170]" />
                  <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
                    Broker RFI Composer (Agent Draft &mdash; Human Review Required)
                  </span>
                </div>
              </div>

              <form onSubmit={handleSendRfi} className="p-3.5 space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                    To (Broker)
                  </label>
                  <input
                    type="email"
                    required
                    value={rfiTo}
                    onChange={(e) => setRfiTo(e.target.value)}
                    className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={rfiSubject}
                    onChange={(e) => setRfiSubject(e.target.value)}
                    className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
                    Message Body
                  </label>
                  <textarea
                    rows={11}
                    required
                    value={rfiBody}
                    onChange={(e) => setRfiBody(e.target.value)}
                    className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-2 text-[12px] font-mono-num leading-relaxed"
                  />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[#767D8A]">
                    Agents never email brokers autonomously. Sending logs to audit trail.
                  </span>
                  <button
                    type="submit"
                    disabled={sendingRfi || !persona.canSendRfi}
                    className="px-3.5 py-1.5 bg-[#1B365D] text-white rounded-[3px] text-[12px] font-medium hover:bg-[#142847] disabled:opacity-45 cursor-pointer"
                  >
                    {sendingRfi ? 'Recording...' : `Send & Record RFI as ${persona.name.split(' ')[0]}`}
                  </button>
                </div>
              </form>
            </div>

            {submission.rfiHistory.length > 0 && (
              <div className="bg-white border border-[#DCDCD6] rounded-[3px] p-3.5 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#596170]">
                  Sent RFI History ({submission.rfiHistory.length})
                </div>
                {submission.rfiHistory.map((r) => (
                  <div
                    key={r.id}
                    className="p-2.5 bg-[#F7F7F4] border border-[#E7E7E2] rounded-[3px] text-[12px]"
                  >
                    <div className="flex justify-between font-mono-num text-[11px] text-[#596170]">
                      <span>
                        {r.id} &middot; To: {r.toEmail}
                      </span>
                      <span>
                        {r.sentAt.replace('T', ' ').slice(0, 16)}Z by {r.sentByName}
                      </span>
                    </div>
                    <div className="font-medium text-[#17191C] mt-1">{r.subject}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: GLASS-BOX 4-AGENT EXECUTION TRACE                            */}
      {/* =================================================================== */}
      {tab === 'trace' && (
        <div className="space-y-4">
          {agentRuns.length === 0 ? (
            <div className="bg-white border border-[#DCDCD6] rounded-[3px] p-8 text-center text-[#596170]">
              No agent runs recorded yet. Click &ldquo;Re-Run Agents&rdquo; above to execute the 4-agent pipeline.
            </div>
          ) : (
            agentRuns.map((run, runIdx) => (
              <div key={run.id} className="bg-white border border-[#DCDCD6] rounded-[3px]">
                <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num font-semibold text-[#17191C]">{run.id}</span>
                    {runIdx === 0 && <StatusBadge label="LATEST RUN" tone="navy" />}
                    <StatusBadge
                      label={run.engineMode}
                      tone={run.engineMode === 'LIVE_LLM' ? 'green' : 'amber'}
                    />
                    <span className="font-mono-num text-[11.5px] text-[#596170]">
                      {run.provider} / {run.modelId}
                    </span>
                  </div>
                  <div className="font-mono-num text-[11.5px] text-[#596170]">
                    {run.durationMs}ms &middot; {run.totalTokens} tokens &middot; Guide{' '}
                    {run.appetiteGuideVersion}
                  </div>
                </div>

                <div className="divide-y divide-[#EFEFEB]">
                  {run.steps.map((step, idx) => (
                    <div key={step.agentId + idx} className="p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-[11px] px-1.5 py-0.5 bg-[#EFEFEB] text-[#3E434D] rounded-[2px]">
                            AGENT {idx + 1}
                          </span>
                          <span className="font-semibold text-[13px] text-[#17191C]">
                            {step.agentTitle}
                          </span>
                          <span className="font-mono-num text-[11px] text-[#767D8A]">
                            ({step.agentId})
                          </span>
                        </div>
                        <span className="font-mono-num text-[11px] text-[#596170]">
                          {step.durationMs}ms &middot; {step.toolCalls.length} tool call(s)
                        </span>
                      </div>

                      <p className="text-[12px] text-[#17191C]">{step.summary}</p>
                      <p className="text-[12px] text-[#4C525D] bg-[#F7F7F4] border border-[#E7E7E2] rounded-[3px] p-2">
                        {step.reasoning}
                      </p>

                      <div className="space-y-1.5 pt-1">
                        {step.toolCalls.map((tc) => {
                          const tcKey = `${run.id}-${tc.id}`;
                          const expanded = Boolean(expandedToolIds[tcKey]);
                          return (
                            <div
                              key={tcKey}
                              className="border border-[#E2E2DC] rounded-[3px] bg-white"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedToolIds((prev) => ({
                                    ...prev,
                                    [tcKey]: !prev[tcKey],
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 flex items-center justify-between text-left hover:bg-[#FAF9F7] cursor-pointer"
                              >
                                <div className="flex items-center gap-2 font-mono-num text-[11.5px]">
                                  {expanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-[#596170]" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-[#596170]" />
                                  )}
                                  <span className="font-semibold text-[#1B365D]">
                                    {tc.toolName}()
                                  </span>
                                  <StatusBadge
                                    label={tc.status}
                                    tone={tc.status === 'OK' ? 'green' : 'red'}
                                  />
                                </div>
                                <span className="font-mono-num text-[11px] text-[#767D8A]">
                                  {tc.durationMs}ms
                                </span>
                              </button>
                              {expanded && (
                                <div className="px-3 pb-2.5 pt-1 border-t border-[#EFEFEB] grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono-num">
                                  <div>
                                    <div className="text-[10px] uppercase text-[#767D8A] mb-1">
                                      Tool Input
                                    </div>
                                    <pre className="bg-[#F7F7F4] p-2 rounded-[2px] overflow-x-auto max-h-48">
                                      {JSON.stringify(tc.input, null, 2)}
                                    </pre>
                                  </div>
                                  <div>
                                    <div className="text-[10px] uppercase text-[#767D8A] mb-1">
                                      Tool Output
                                    </div>
                                    <pre className="bg-[#F7F7F4] p-2 rounded-[2px] overflow-x-auto max-h-48">
                                      {JSON.stringify(tc.output, null, 2)}
                                    </pre>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: IMMUTABLE REGULATORY AUDIT RECORD                            */}
      {/* =================================================================== */}
      {tab === 'audit' && (
        <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
          <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7] flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
                Immutable Hash-Chained Audit Trail &mdash; {submission.id}
              </span>
              <p className="text-[11px] text-[#596170]">
                Complete record of source documents used, agent recommendations, human edits, PAS syncs, and final underwriter decision.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`/api/submissions/${submission.id}/audit-packet?format=json`}
                className="px-2.5 py-1 bg-white border border-[#C4C4BC] rounded-[3px] text-[11.5px] text-[#17191C] hover:bg-[#F5F5F2]"
              >
                Export JSON Packet
              </a>
              <a
                href={`/api/submissions/${submission.id}/audit-packet?format=pdf`}
                className="px-2.5 py-1 bg-[#1B365D] text-white rounded-[3px] text-[11.5px] font-medium hover:bg-[#142847]"
              >
                Export PDF Packet
              </a>
            </div>
          </div>

          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10.5px] uppercase text-[#596170]">
                <th className="py-2 px-3">Seq</th>
                <th className="py-2 px-3">Timestamp (UTC)</th>
                <th className="py-2 px-3">Event Type</th>
                <th className="py-2 px-3">Actor</th>
                <th className="py-2 px-3">Summary</th>
                <th className="py-2 px-3">Event SHA-256</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEB]">
              {auditEvents.map((ev) => (
                <tr key={ev.id}>
                  <td className="py-2 px-3 font-mono-num text-[#767D8A]">#{ev.seq}</td>
                  <td className="py-2 px-3 font-mono-num text-[11px] whitespace-nowrap">
                    {ev.timestamp.replace('T', ' ').slice(0, 19)}Z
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
                    <span className="font-medium text-[#17191C]">{ev.actorName}</span>
                    <span className="text-[11px] text-[#767D8A] ml-1">({ev.actorRole})</span>
                  </td>
                  <td className="py-2 px-3 text-[#3E434D]">{ev.summary}</td>
                  <td className="py-2 px-3 font-mono-num text-[11px] text-[#767D8A]">
                    {ev.eventHash.slice(0, 16)}&hellip;
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
