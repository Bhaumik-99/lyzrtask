'use client';

import React from 'react';

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'navy';

const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-[#F0F0EC] text-[#3E434D] border-[#D4D4CE]',
  green: 'bg-[#ECF6F0] text-[#14532D] border-[#B8DEC6]',
  amber: 'bg-[#FDF6E7] text-[#7C3A06] border-[#EED39C]',
  red: 'bg-[#FCEEEE] text-[#841C1C] border-[#ECC2C2]',
  navy: 'bg-[#EEF3F9] text-[#1B365D] border-[#C1D2E7]',
};

export function StatusBadge({
  label,
  tone = 'neutral',
  mono = true,
}: {
  label: string;
  tone?: Tone;
  mono?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium leading-none border rounded-[3px] whitespace-nowrap ${
        TONE_CLASSES[tone]
      } ${mono ? 'font-mono-num tracking-tight' : ''}`}
    >
      {label}
    </span>
  );
}

export function toneForDisposition(disp?: string | null): Tone {
  switch (disp) {
    case 'QUOTE':
    case 'QUOTED':
    case 'PREFERRED':
    case 'PASS':
    case 'CLEAR':
      return 'green';
    case 'DECLINE':
    case 'DECLINED':
    case 'PROHIBITED':
    case 'FAIL':
    case 'BROKER_CONFLICT':
    case 'HIGH':
      return 'red';
    case 'REFER':
    case 'REFERRED':
    case 'RESTRICTED':
    case 'WARN':
    case 'NEEDS_UA_REVIEW':
    case 'PRIOR_DECLINATION':
    case 'MEDIUM':
      return 'amber';
    case 'REQUEST_INFO':
    case 'AWAITING_RFI':
    case 'READY_FOR_UW':
    case 'STANDARD':
      return 'navy';
    default:
      return 'neutral';
  }
}

export function formatUsd(amount?: number | null): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  return '$' + Math.round(amount).toLocaleString('en-US');
}

export function formatShortUsd(amount?: number | null): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `$${Math.round(amount / 1_000)}K`;
  return `$${amount}`;
}
