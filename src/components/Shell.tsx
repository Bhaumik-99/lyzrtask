'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Cpu,
  Database,
  FileCheck2,
  Inbox,
  ShieldCheck,
} from 'lucide-react';
import { usePersona } from '@/components/PersonaContext';
import type { LlmRuntimeConfig } from '@/lib/types';

const NAV_ITEMS = [
  { href: '/', label: 'Inbox & Queue', icon: Inbox },
  { href: '/pas', label: 'Policy System (PAS)', icon: Database },
  { href: '/appetite', label: 'Appetite & Authority', icon: BookOpen },
  { href: '/audit', label: 'Audit & Compliance', icon: ShieldCheck },
  { href: '/agents', label: 'Agent Runtime', icon: Cpu },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { persona, setPersonaId, allPersonas } = usePersona();
  const [llmConfig, setLlmConfig] = useState<LlmRuntimeConfig | null>(null);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((d) => {
        if (d.config) setLlmConfig(d.config);
      })
      .catch(() => {});
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F5F2] text-[#17191C]">
      {/* Top institutional utility bar */}
      <header className="h-10 bg-[#171C24] text-[#E6E8EC] border-b border-[#2A313D] px-4 flex items-center justify-between shrink-0 sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 text-white font-semibold tracking-tight text-[13px]">
            <span className="inline-block w-2.5 h-2.5 bg-[#C59B43] rounded-[1px]" />
            <span>TARNFIELD COMMERCIAL</span>
          </Link>
          <span className="text-[#566070]">|</span>
          <span className="text-[11.5px] text-[#A2AAB8]">
            Property &amp; General Liability Underwriting Workbench
          </span>
        </div>

        <div className="flex items-center gap-4 text-[11.5px]">
          <Link
            href="/agents"
            className="flex items-center gap-1.5 text-[#C3CAD6] hover:text-white font-mono-num"
            title="Inspect or configure Agent LLM Engine"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                llmConfig?.hasApiKey ? 'bg-[#4ADE80]' : 'bg-[#D9A74A]'
              }`}
            />
            <span>
              {llmConfig?.hasApiKey
                ? `LIVE LLM: ${llmConfig.provider.toUpperCase()} (${llmConfig.modelId})`
                : 'ENGINE: DETERMINISTIC FALLBACK'}
            </span>
          </Link>
          <span className="text-[#464F5E]">|</span>
          <div className="flex items-center gap-1.5 text-[#A2AAB8]">
            <FileCheck2 className="w-3.5 h-3.5 text-[#91A3B8]" />
            <span>Human-Decision Enforced</span>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Left Navigation Rail */}
        <aside className="w-[224px] bg-[#EFEFEB] border-r border-[#DCDCD6] flex flex-col justify-between shrink-0">
          <div>
            <nav className="p-2 space-y-0.5">
              <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#767D8A]">
                Operations
              </div>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/'
                    ? pathname === '/' || pathname.startsWith('/submissions')
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[3px] text-[12.5px] font-medium transition-colors ${
                      active
                        ? 'bg-[#FFFFFF] text-[#17191C] border border-[#D4D4CE]'
                        : 'text-[#4C525D] hover:bg-[#E7E7E2] hover:text-[#17191C] border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0 text-[#596170]" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="mx-3 my-3 border-t border-[#DCDCD6]" />

            {/* Active Persona & Authority Switcher */}
            <div className="px-3">
              <label
                htmlFor="persona-select"
                className="block text-[10px] font-semibold uppercase tracking-wider text-[#767D8A] mb-1.5"
              >
                Active Operator Role
              </label>
              <select
                id="persona-select"
                value={persona.id}
                onChange={(e) => setPersonaId(e.target.value)}
                className="w-full bg-white border border-[#C4C4BC] rounded-[3px] px-2 py-1.5 text-[12px] text-[#17191C] focus:outline-none focus:border-[#1B365D]"
              >
                {allPersonas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role})
                  </option>
                ))}
              </select>

              <div className="mt-2 bg-white border border-[#DCDCD6] rounded-[3px] p-2.5 text-[11px] space-y-1">
                <div className="font-semibold text-[#17191C]">{persona.name}</div>
                <div className="text-[#596170]">{persona.title}</div>
                <div className="pt-1 border-t border-[#EFEFEB] flex justify-between text-[#4C525D]">
                  <span>Decision Auth</span>
                  <span className="font-mono-num font-medium">
                    {persona.canDecide ? 'YES' : 'READ-ONLY'}
                  </span>
                </div>
                <div className="flex justify-between text-[#4C525D]">
                  <span>TIV Limit</span>
                  <span className="font-mono-num font-medium">
                    {persona.tivAuthorityUsd > 0
                      ? `$${(persona.tivAuthorityUsd / 1_000_000).toFixed(0)}M`
                      : 'N/A'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-3 border-t border-[#DCDCD6] text-[10.5px] text-[#6B7280] space-y-0.5">
            <div className="font-medium text-[#4C525D]">Appetite Guide: UW-GUIDE-2026.2</div>
            <div>Policy System: Tarnfield PAS v4.8</div>
            <div className="font-mono-num">SLA Target: &lt; 24h First Response</div>
          </div>
        </aside>

        {/* Main Workspace Surface */}
        <main className="flex-1 min-w-0 p-5 overflow-x-auto">{children}</main>
      </div>
    </div>
  );
}
