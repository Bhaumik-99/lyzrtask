'use client';

import React, { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { usePersona } from '@/components/PersonaContext';

export function IngestModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (submissionId: string) => void;
}) {
  const { persona } = usePersona();
  const [brokerName, setBrokerName] = useState('Daniel Brooks');
  const [brokerFirm, setBrokerFirm] = useState('Alliant Insurance Services');
  const [brokerEmail, setBrokerEmail] = useState('dbrooks@alliant.com');
  const [emailSubject, setEmailSubject] = useState(
    'New Submission: Valley Forge Metalworks Inc. - Property & GL ($6.4M TIV)'
  );
  const [emailBody, setEmailBody] = useState(
    'Hi Tarnfield Underwriting,\n\nAttached is a new Property & GL submission for Valley Forge Metalworks Inc. (NAICS 332710, FEIN 23-8891204) in King of Prussia, PA.\nReported TIV: $6,400,000. Target Premium: $54,000. Effective Date: 2026-07-01. Expiration Date: 2027-07-01.\nOperations Summary: Precision CNC aerospace and defense fastener manufacturing, 100% wet sprinklered masonry facility, roof replaced 2022.\nGL Limits: $1,000,000 / $2,000,000. Property Deductible: $10,000. Annual Revenue: $18,500,000. Employees: 72.\nACORD 125 Signed: Yes.\n\nPlease advise terms.\nDaniel Brooks - Alliant'
  );
  const [files, setFiles] = useState<File[]>([]);
  const [autoRun, setAutoRun] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('brokerName', brokerName);
      fd.append('brokerFirm', brokerFirm);
      fd.append('brokerEmail', brokerEmail);
      fd.append('emailSubject', emailSubject);
      fd.append('emailBody', emailBody);
      fd.append('actorId', persona.id);
      fd.append('autoRun', String(autoRun));
      for (const file of files) {
        fd.append('files', file);
      }
      const res = await fetch('/api/submissions', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to ingest submission');
      onCreated(data.submission.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white border border-[#C4C4BC] rounded-[3px] w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="px-4 py-3 border-b border-[#DCDCD6] flex items-center justify-between bg-[#F7F7F4]">
          <div>
            <h2 className="text-[14px] font-semibold text-[#17191C]">
              Ingest Broker Submission Package
            </h2>
            <p className="text-[11.5px] text-[#596170]">
              Upload PDF applications, XLSX/CSV SOV workbooks, and carrier loss runs to trigger intake agents.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#596170] hover:text-[#17191C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 overflow-y-auto">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#596170] mb-1">
                Broker Name
              </label>
              <input
                type="text"
                required
                value={brokerName}
                onChange={(e) => setBrokerName(e.target.value)}
                className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12.5px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#596170] mb-1">
                Brokerage Firm
              </label>
              <input
                type="text"
                required
                value={brokerFirm}
                onChange={(e) => setBrokerFirm(e.target.value)}
                className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12.5px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#596170] mb-1">
                Broker Email
              </label>
              <input
                type="email"
                required
                value={brokerEmail}
                onChange={(e) => setBrokerEmail(e.target.value)}
                className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12.5px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#596170] mb-1">
              Email Subject
            </label>
            <input
              type="text"
              required
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12.5px]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#596170] mb-1">
              Covering Note / Email Body
            </label>
            <textarea
              rows={5}
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              className="w-full border border-[#C4C4BC] rounded-[3px] px-2.5 py-1.5 text-[12px] font-mono-num"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#596170] mb-1">
              Attachments (PDF ACORD, XLSX/CSV SOV, PDF Loss Runs)
            </label>
            <label className="flex items-center gap-2 border border-dashed border-[#B6B6AE] rounded-[3px] px-3 py-3 bg-[#FAF9F7] cursor-pointer hover:border-[#1B365D]">
              <Upload className="w-4 h-4 text-[#596170]" />
              <span className="text-[12px] text-[#4C525D]">
                {files.length > 0
                  ? `${files.length} file(s) selected: ${files.map((f) => f.name).join(', ')}`
                  : 'Select PDF, XLSX, CSV, or TXT files (optional — cover email is always parsed)'}
              </span>
              <input
                type="file"
                multiple
                accept=".pdf,.xlsx,.xls,.csv,.txt,.eml"
                className="hidden"
                onChange={(e) => setFiles(Array.from(e.target.files || []))}
              />
            </label>
            <p className="mt-1 text-[11px] text-[#767D8A]">
              Tip: You can upload any files from <span className="font-mono-num">sample-data/</span> or your own ACORD PDFs and SOV Excel spreadsheets. Every file is SHA-256 hashed on ingest.
            </p>
          </div>

          <label className="flex items-center gap-2 text-[12px] text-[#17191C] pt-1">
            <input
              type="checkbox"
              checked={autoRun}
              onChange={(e) => setAutoRun(e.target.checked)}
              className="rounded border-[#C4C4BC]"
            />
            <span>Run 4-Agent Underwriting Intake &amp; Triage Pipeline immediately after ingest</span>
          </label>

          {error && (
            <div className="p-2.5 bg-[#FCEEEE] border border-[#ECC2C2] text-[#841C1C] text-[12px] rounded-[3px]">
              {error}
            </div>
          )}

          <div className="pt-2 border-t border-[#DCDCD6] flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 border border-[#C4C4BC] bg-white rounded-[3px] text-[12px] text-[#3E434D] hover:bg-[#F5F5F2] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-3.5 py-1.5 bg-[#1B365D] text-white rounded-[3px] text-[12px] font-medium hover:bg-[#142847] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Ingesting & Running Agents...' : 'Ingest Submission'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
