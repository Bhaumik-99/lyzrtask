'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { StatusBadge } from '@/components/StatusBadge';
import type { AgentRunRecord, LlmRuntimeConfig } from '@/lib/types';

const AGENT_ARCHITECTURE = [
  {
    id: 'intake-extractor',
    title: '1. Intake & Extraction Agent',
    tools: ['parse_submission_documents', 'parse_sov_workbook', 'extract_and_reconcile_fields'],
    responsibility:
      'Parses attached PDF ACORD applications, carrier loss runs, and XLSX/CSV SOV workbooks. Attaches exact document provenance to every field and cross-checks Cover Note vs. SOV vs. Loss Runs for material discrepancies.',
  },
  {
    id: 'appetite-evaluator',
    title: '2. Appetite, PAS & Hazard Agent',
    tools: ['query_policy_admin_system', 'evaluate_appetite_and_authority'],
    responsibility:
      'Queries Tarnfield PAS by FEIN and normalized insured name for competing broker filings or prior declinations, then evaluates NAICS eligibility, TIV/concentration authority limits, COPE/CAT hazards, and 5-year loss ratios.',
  },
  {
    id: 'completeness-checker',
    title: '3. Completeness & Broker RFI Agent',
    tools: ['check_completeness_and_draft_rfi'],
    responsibility:
      'Audits mandatory intake minimums (5-year loss runs <= 90 days old, complete COPE roof/sprinkler fields, signed ACORD, BOR letters), separates Hard Blockers from Binding Subjectivities, and drafts a broker RFI for human review.',
  },
  {
    id: 'triage-synthesizer',
    title: '4. Underwriting Triage & Recommendation Agent',
    tools: ['synthesize_underwriting_brief'],
    responsibility:
      'Synthesizes all tool outputs into a structured, non-binding Underwriting Decision Brief (QUOTE, REQUEST_INFO, REFER, or DECLINE), authority tier routing, and indicative terms/subjectivities. Never commits a binding decision.',
  },
];

export default function AgentRuntimePage() {
  const [config, setConfig] = useState<LlmRuntimeConfig | null>(null);
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [provider, setProvider] = useState<'none' | 'groq' | 'anthropic' | 'openai' | 'gemini'>('none');
  const [modelId, setModelId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    fetch('/api/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setConfig(d.config);
        setRuns(d.recentRuns || []);
        if (d.config) {
          setProvider(d.config.provider);
          setModelId(d.config.modelId);
        }
      });
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey, modelId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Configuration failed');
      setConfig(data.config);
      setApiKey('');
      setMsg(
        data.config.hasApiKey
          ? `Live LLM tool-calling engine active (${data.config.provider} / ${data.config.modelId}). Re-run any submission to execute live model tool loops.`
          : 'Switched to Deterministic Fallback engine.'
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      <div>
        <h1 className="text-[18px] font-semibold tracking-tight text-[#17191C]">
          Agent Runtime, Tool Registry &amp; LLM Engine
        </h1>
        <p className="text-[12.5px] text-[#596170] mt-0.5">
          Four specialized underwriting preparation agents executing typed TypeScript tools over real PDFs, XLSX spreadsheets, Tarnfield PAS, and the live Appetite Guide.
        </p>
      </div>

      {/* Engine Configuration */}
      <div className="bg-white border border-[#DCDCD6] rounded-[3px] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
              Active Execution Mode
            </span>
            <p className="text-[11.5px] text-[#596170]">
              Supply a Groq, Anthropic, OpenAI, or Gemini key (via <span className="font-mono-num">.env.local</span> or below in server memory) to drive multi-turn LLM tool-calling loops. Without a key, the exact same 4 agents and real parsers run in transparent Deterministic Fallback mode.
            </p>
          </div>
          {config && (
            <StatusBadge
              label={
                config.hasApiKey
                  ? `LIVE LLM: ${config.provider.toUpperCase()} (${config.modelId})`
                  : 'DETERMINISTIC FALLBACK (NO LLM KEY)'
              }
              tone={config.hasApiKey ? 'green' : 'amber'}
            />
          )}
        </div>

        <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end pt-1">
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
              Provider
            </label>
            <select
              value={provider}
              onChange={(e) => {
                const p = e.target.value as 'none' | 'groq' | 'anthropic' | 'openai' | 'gemini';
                setProvider(p);
                if (p === 'groq') setModelId('openai/gpt-oss-120b');
                else if (p === 'anthropic') setModelId('claude-sonnet-4-20250514');
                else if (p === 'openai') setModelId('gpt-4o');
                else if (p === 'gemini') setModelId('gemini-2.5-flash');
                else setModelId('deterministic-rules-v2026.2');
              }}
              className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] bg-white"
            >
              <option value="none">Deterministic Fallback (No Key Required)</option>
              <option value="groq">Groq (openai/gpt-oss-120b Tool Calling)</option>
              <option value="anthropic">Anthropic Claude (Tool Calling)</option>
              <option value="openai">OpenAI GPT-4o (Tool Calling)</option>
              <option value="gemini">Google Gemini (Function Calling)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
              Model ID
            </label>
            <input
              type="text"
              value={modelId}
              disabled={provider === 'none'}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-num disabled:bg-[#F5F5F2]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#596170] mb-1">
              API Key (In-Memory Runtime Only)
            </label>
            <input
              type="password"
              value={apiKey}
              disabled={provider === 'none'}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={provider === 'none' ? 'Not needed' : 'sk-... / AIza...'}
              className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-num disabled:bg-[#F5F5F2]"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="py-1.5 px-3 bg-[#1B365D] text-white rounded-[3px] text-[12px] font-medium hover:bg-[#142847] disabled:opacity-45 cursor-pointer"
          >
            {saving ? 'Applying...' : 'Apply Engine Config'}
          </button>
        </form>
        {msg && <div className="text-[12px] text-[#14532D]">{msg}</div>}
      </div>

      {/* 4-Agent Architecture Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {AGENT_ARCHITECTURE.map((a) => (
          <div key={a.id} className="bg-white border border-[#DCDCD6] rounded-[3px] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[13px] text-[#17191C]">{a.title}</span>
              <span className="font-mono-num text-[11px] text-[#767D8A]">{a.id}</span>
            </div>
            <p className="text-[12px] text-[#4C525D]">{a.responsibility}</p>
            <div className="flex flex-wrap gap-1 pt-1">
              {a.tools.map((t) => (
                <StatusBadge key={t} label={`${t}()`} tone="navy" />
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Recent Runs Log */}
      <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
        <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7]">
          <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
            Recent Agent Pipeline Executions ({runs.length})
          </span>
        </div>
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10.5px] uppercase text-[#596170]">
              <th className="py-2 px-3">Run ID</th>
              <th className="py-2 px-3">Submission</th>
              <th className="py-2 px-3">Engine Mode</th>
              <th className="py-2 px-3">Model / Rules</th>
              <th className="py-2 px-3 text-right">Steps / Tools</th>
              <th className="py-2 px-3 text-right">Latency</th>
              <th className="py-2 px-3 text-right">Tokens</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEFEB]">
            {runs.map((r) => {
              const totalTools = r.steps.reduce((s, st) => s + st.toolCalls.length, 0);
              return (
                <tr key={r.id}>
                  <td className="py-2 px-3 font-mono-num font-medium">{r.id}</td>
                  <td className="py-2 px-3 font-mono-num">
                    <Link
                      href={`/submissions/${r.submissionId}`}
                      className="text-[#1B365D] hover:underline"
                    >
                      {r.submissionId}
                    </Link>
                  </td>
                  <td className="py-2 px-3">
                    <StatusBadge
                      label={r.engineMode}
                      tone={r.engineMode === 'LIVE_LLM' ? 'green' : 'amber'}
                    />
                  </td>
                  <td className="py-2 px-3 font-mono-num text-[11.5px] text-[#4C525D]">
                    {r.modelId}
                  </td>
                  <td className="py-2 px-3 text-right font-mono-num">
                    {r.steps.length} agents / {totalTools} tools
                  </td>
                  <td className="py-2 px-3 text-right font-mono-num">{r.durationMs}ms</td>
                  <td className="py-2 px-3 text-right font-mono-num">{r.totalTokens}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
