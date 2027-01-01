'use client';

import React, { useEffect, useState } from 'react';
import { usePersona } from '@/components/PersonaContext';
import { formatUsd, StatusBadge, toneForDisposition } from '@/components/StatusBadge';
import type { AppetiteGuideConfig } from '@/lib/domain/appetite';

interface AuthorityRow {
  tier: string;
  label: string;
  maxTivUsd: number;
  maxSingleLocationTivUsd: number;
  maxFiveYearLossRatioPct: number;
  allowedAppetiteTiers: string[];
  coastalTier1Allowed: boolean;
  notes: string;
}

export default function AppetiteAuthorityPage() {
  const { persona } = usePersona();
  const [guide, setGuide] = useState<AppetiteGuideConfig | null>(null);
  const [matrix, setMatrix] = useState<AuthorityRow[]>([]);
  const [declinationCodes, setDeclinationCodes] = useState<Array<{ code: string; label: string }>>([]);
  const [lineUwCap, setLineUwCap] = useState('');
  const [lineUwLr, setLineUwLr] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/appetite', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setGuide(d.guide);
        setMatrix(d.authorityMatrix || []);
        setDeclinationCodes(d.declinationCodes || []);
        if (d.guide) {
          setLineUwCap(String(d.guide.maxTivLineUwUsd));
          setLineUwLr(String(d.guide.maxFiveYearLossRatioLineUwPct));
        }
      });
  }, []);

  const canEdit = persona.role === 'CUO' || persona.role === 'SENIOR_UW';

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch('/api/appetite', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId: persona.id,
          updates: {
            maxTivLineUwUsd: Number(lineUwCap),
            maxFiveYearLossRatioLineUwPct: Number(lineUwLr),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      setGuide(data.guide);
      setMsg('Updated Appetite Guide thresholds and recorded change in global compliance audit ledger.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (!guide) {
    return <div className="py-10 text-center text-[#767D8A]">Loading Appetite Guide...</div>;
  }

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-[#17191C]">
            Underwriting Appetite Guide &amp; Authority Matrix
          </h1>
          <p className="text-[12.5px] text-[#596170] mt-0.5">
            Live structured rules evaluated deterministically by Agent 2 on every submission. Version{' '}
            <span className="font-mono-num font-semibold text-[#17191C]">{guide.version}</span>{' '}
            (Effective {guide.effectiveDate}).
          </p>
        </div>
        <StatusBadge label={`ACTIVE: ${guide.version}`} tone="navy" />
      </div>

      {/* Authority Matrix */}
      <div className="bg-white border border-[#DCDCD6] rounded-[3px]">
        <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7]">
          <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
            Underwriting Authority Matrix (Enforced at Decision Sign-Off)
          </span>
        </div>
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10.5px] uppercase text-[#596170]">
              <th className="py-2 px-3">Tier</th>
              <th className="py-2 px-3 text-right">Max TIV</th>
              <th className="py-2 px-3 text-right">Max Single Loc</th>
              <th className="py-2 px-3 text-right">Max 5-Yr LR</th>
              <th className="py-2 px-3">Tier 1 Coastal</th>
              <th className="py-2 px-3">Allowed Classes</th>
              <th className="py-2 px-3">Scope</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEFEB]">
            {matrix.map((row) => (
              <tr key={row.tier}>
                <td className="py-2 px-3 font-semibold text-[#17191C]">
                  {row.label} <span className="font-mono-num text-[11px] text-[#767D8A]">({row.tier})</span>
                </td>
                <td className="py-2 px-3 text-right font-mono-num">{formatUsd(row.maxTivUsd)}</td>
                <td className="py-2 px-3 text-right font-mono-num">
                  {formatUsd(row.maxSingleLocationTivUsd)}
                </td>
                <td className="py-2 px-3 text-right font-mono-num">
                  {row.maxFiveYearLossRatioPct}%
                </td>
                <td className="py-2 px-3 font-mono-num">
                  {row.coastalTier1Allowed ? 'Yes (w/ sublimit)' : 'Refer Only'}
                </td>
                <td className="py-2 px-3">
                  <div className="flex flex-wrap gap-1">
                    {row.allowedAppetiteTiers.map((t) => (
                      <StatusBadge key={t} label={t} tone={toneForDisposition(t)} />
                    ))}
                  </div>
                </td>
                <td className="py-2 px-3 text-[#4C525D]">{row.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* CUO Editable Thresholds */}
      <div className="bg-white border border-[#DCDCD6] rounded-[3px] p-3.5">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
            Live Guideline Thresholds (CUO / Senior UW Controlled)
          </span>
          {!canEdit && (
            <span className="text-[11px] text-[#767D8A]">
              Read-only for {persona.role} &mdash; switch to CUO or Senior UW to edit.
            </span>
          )}
        </div>
        <form onSubmit={handleSaveThresholds} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] text-[#596170] mb-1">Line UW Max TIV (USD)</label>
            <input
              type="number"
              disabled={!canEdit}
              value={lineUwCap}
              onChange={(e) => setLineUwCap(e.target.value)}
              className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 font-mono-num text-[12px] disabled:bg-[#F5F5F2]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#596170] mb-1">Line UW Max 5-Yr Loss Ratio (%)</label>
            <input
              type="number"
              disabled={!canEdit}
              value={lineUwLr}
              onChange={(e) => setLineUwLr(e.target.value)}
              className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 font-mono-num text-[12px] disabled:bg-[#F5F5F2]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#596170] mb-1">Required Loss Run History</label>
            <div className="border border-[#E7E7E2] bg-[#FAF9F7] rounded-[3px] px-2.5 py-1.5 font-mono-num text-[12px] text-[#3E434D]">
              {guide.requiredLossRunYears} yrs (valued &le; {guide.maxLossRunValuationAgeDays}d)
            </div>
          </div>
          <div>
            <button
              type="submit"
              disabled={!canEdit || saving}
              className="w-full py-1.5 bg-[#1B365D] text-white rounded-[3px] text-[12px] font-medium hover:bg-[#142847] disabled:opacity-45 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Thresholds'}
            </button>
          </div>
        </form>
        {msg && <div className="mt-2 text-[12px] text-[#14532D]">{msg}</div>}
      </div>

      {/* NAICS Appetite Rules Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 bg-white border border-[#DCDCD6] rounded-[3px]">
          <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7]">
            <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
              NAICS Class Eligibility Rules ({guide.naicsRules.length})
            </span>
          </div>
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#E7E7E2] bg-[#F5F5F2] text-[10.5px] uppercase text-[#596170]">
                <th className="py-2 px-3">Rule ID</th>
                <th className="py-2 px-3">NAICS Prefix</th>
                <th className="py-2 px-3">Class</th>
                <th className="py-2 px-3">Tier</th>
                <th className="py-2 px-3">Underwriting Guidance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEB]">
              {guide.naicsRules.map((r) => (
                <tr key={r.ruleId + r.prefix}>
                  <td className="py-2 px-3 font-mono-num text-[11px] text-[#596170]">{r.ruleId}</td>
                  <td className="py-2 px-3 font-mono-num font-semibold">{r.prefix}</td>
                  <td className="py-2 px-3 font-medium text-[#17191C]">{r.label}</td>
                  <td className="py-2 px-3">
                    <StatusBadge label={r.tier} tone={toneForDisposition(r.tier)} />
                  </td>
                  <td className="py-2 px-3 text-[#4C525D]">{r.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-4 bg-white border border-[#DCDCD6] rounded-[3px]">
          <div className="px-3.5 py-2.5 border-b border-[#E7E7E2] bg-[#FAF9F7]">
            <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[#17191C]">
              Standardized Declination Reason Codes
            </span>
          </div>
          <div className="divide-y divide-[#EFEFEB]">
            {declinationCodes.map((dc) => (
              <div key={dc.code} className="px-3 py-2 text-[12px]">
                <span className="font-mono-num font-semibold text-[#841C1C] mr-2">{dc.code}</span>
                <span className="text-[#17191C]">{dc.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
