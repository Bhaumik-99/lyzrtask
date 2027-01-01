import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_APPETITE_GUIDE, type AppetiteGuideConfig } from '@/lib/domain/appetite';
import { SEED_PAS_ACCOUNTS } from '@/lib/domain/pas';
import type {
  AgentRunRecord,
  AuditEvent,
  PasAccountRecord,
  SubmissionDocument,
  SubmissionRecord,
} from '@/lib/types';

let _db: DatabaseSync | null = null;
let _resolvedDbPath: string | null = null;

function resolveDbPath(): string {
  if (_resolvedDbPath) return _resolvedDbPath;
  if (process.env.TARNFIELD_DB_PATH) {
    const dir = path.dirname(process.env.TARNFIELD_DB_PATH);
    fs.mkdirSync(dir, { recursive: true });
    _resolvedDbPath = process.env.TARNFIELD_DB_PATH;
    return _resolvedDbPath;
  }

  if (process.env.VERCEL) {
    const tmpDir = path.join(os.tmpdir(), 'tarnfield-data');
    fs.mkdirSync(tmpDir, { recursive: true });
    _resolvedDbPath = path.join(tmpDir, 'tarnfield.sqlite');
    return _resolvedDbPath;
  }

  const localDir = path.join(process.cwd(), 'data');
  try {
    fs.mkdirSync(localDir, { recursive: true });
    const testPath = path.join(localDir, '.write-check');
    fs.writeFileSync(testPath, 'ok');
    fs.unlinkSync(testPath);
    _resolvedDbPath = path.join(localDir, 'tarnfield.sqlite');
    return _resolvedDbPath;
  } catch {
    const tmpDir = path.join(os.tmpdir(), 'tarnfield-data');
    fs.mkdirSync(tmpDir, { recursive: true });
    _resolvedDbPath = path.join(tmpDir, 'tarnfield.sqlite');
    return _resolvedDbPath;
  }
}

export function getStorageDir(): string {
  const dbPath = resolveDbPath();
  const dir = path.join(path.dirname(dbPath), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const dbPath = resolveDbPath();
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA journal_mode = WAL;');
  } catch {
    // Fallback to default journal mode on filesystems without WAL support
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      received_at TEXT NOT NULL,
      sla_due_at TEXT NOT NULL,
      status TEXT NOT NULL,
      assigned_ua_id TEXT NOT NULL,
      assigned_uw_id TEXT NOT NULL,
      required_authority_tier TEXT NOT NULL,
      broker_name TEXT NOT NULL,
      broker_firm TEXT NOT NULL,
      broker_email TEXT NOT NULL,
      email_subject TEXT NOT NULL,
      email_body TEXT NOT NULL,
      extracted_json TEXT,
      locations_json TEXT NOT NULL DEFAULT '[]',
      loss_runs_json TEXT NOT NULL DEFAULT '[]',
      discrepancies_json TEXT NOT NULL DEFAULT '[]',
      appetite_json TEXT,
      completeness_json TEXT,
      pas_clearance_json TEXT,
      recommendation_json TEXT,
      decision_json TEXT,
      rfi_history_json TEXT NOT NULL DEFAULT '[]',
      pas_sync_json TEXT NOT NULL DEFAULT '{}',
      latest_agent_run_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      extracted_text TEXT NOT NULL,
      page_or_row_count INTEGER NOT NULL DEFAULT 1,
      uploaded_at TEXT NOT NULL,
      FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      engine_mode TEXT NOT NULL,
      provider TEXT NOT NULL,
      model_id TEXT NOT NULL,
      appetite_guide_version TEXT NOT NULL,
      status TEXT NOT NULL,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      input_doc_hashes_json TEXT NOT NULL DEFAULT '[]',
      steps_json TEXT NOT NULL DEFAULT '[]',
      error_message TEXT,
      FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      submission_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      actor_type TEXT NOT NULL,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      details_json TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      event_hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pas_accounts (
      account_id TEXT PRIMARY KEY,
      insured_name TEXT NOT NULL,
      fein TEXT NOT NULL,
      naics_code TEXT NOT NULL,
      state TEXT NOT NULL,
      record_type TEXT NOT NULL,
      policy_or_ref_number TEXT NOT NULL,
      broker_firm TEXT NOT NULL,
      broker_contact TEXT NOT NULL,
      tiv_usd INTEGER NOT NULL,
      premium_usd INTEGER,
      effective_date TEXT NOT NULL,
      status TEXT NOT NULL,
      notes TEXT NOT NULL,
      linked_submission_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appetite_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Seed default appetite guide if empty
  const cfgRow = db.prepare('SELECT id FROM appetite_config WHERE id = 1').get();
  if (!cfgRow) {
    db.prepare('INSERT INTO appetite_config (id, config_json, updated_at) VALUES (1, ?, ?)').run(
      JSON.stringify(DEFAULT_APPETITE_GUIDE),
      new Date().toISOString()
    );
  }

  // Seed PAS accounts if empty
  const pasCount = db.prepare('SELECT COUNT(*) as c FROM pas_accounts').get() as { c: number };
  if (pasCount.c === 0) {
    const insertPas = db.prepare(`
      INSERT INTO pas_accounts (
        account_id, insured_name, fein, naics_code, state, record_type,
        policy_or_ref_number, broker_firm, broker_contact, tiv_usd,
        premium_usd, effective_date, status, notes, linked_submission_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const acc of SEED_PAS_ACCOUNTS) {
      insertPas.run(
        acc.accountId,
        acc.insuredName,
        acc.fein,
        acc.naicsCode,
        acc.state,
        acc.recordType,
        acc.policyOrRefNumber,
        acc.brokerFirm,
        acc.brokerContact,
        acc.tivUsd,
        acc.premiumUsd,
        acc.effectiveDate,
        acc.status,
        acc.notes,
        acc.linkedSubmissionId ?? null,
        acc.updatedAt
      );
    }
  }

  _db = db;
  return db;
}

function parseJson<T>(str: string | null | undefined, fallback: T): T {
  if (!str) return fallback;
  try {
    return JSON.parse(str) as T;
  } catch {
    return fallback;
  }
}

function mapSubmissionRow(row: Record<string, unknown>): SubmissionRecord {
  return {
    id: String(row.id),
    receivedAt: String(row.received_at),
    slaDueAt: String(row.sla_due_at),
    status: String(row.status) as SubmissionRecord['status'],
    assignedUaId: String(row.assigned_ua_id),
    assignedUwId: String(row.assigned_uw_id),
    requiredAuthorityTier: String(row.required_authority_tier) as SubmissionRecord['requiredAuthorityTier'],
    brokerName: String(row.broker_name),
    brokerFirm: String(row.broker_firm),
    brokerEmail: String(row.broker_email),
    emailSubject: String(row.email_subject),
    emailBody: String(row.email_body),
    extractedData: parseJson(row.extracted_json as string | null, null),
    locations: parseJson(row.locations_json as string | null, []),
    lossRuns: parseJson(row.loss_runs_json as string | null, []),
    discrepancies: parseJson(row.discrepancies_json as string | null, []),
    appetiteEvaluation: parseJson(row.appetite_json as string | null, null),
    completenessCheck: parseJson(row.completeness_json as string | null, null),
    pasClearance: parseJson(row.pas_clearance_json as string | null, null),
    recommendation: parseJson(row.recommendation_json as string | null, null),
    decision: parseJson(row.decision_json as string | null, null),
    rfiHistory: parseJson(row.rfi_history_json as string | null, []),
    pasSync: parseJson(row.pas_sync_json as string | null, {
      synced: false,
      pasSubmissionId: null,
      syncedAt: null,
      syncedByName: null,
      lastPayloadHash: null,
    }),
    latestAgentRunId: (row.latest_agent_run_id as string | null) ?? null,
  };
}

export function listSubmissions(): SubmissionRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM submissions ORDER BY received_at DESC')
    .all() as Record<string, unknown>[];
  return rows.map((r) => {
    const sub = mapSubmissionRow(r);
    sub.documents = getDocumentsForSubmission(sub.id);
    return sub;
  });
}

export function getSubmissionById(id: string): SubmissionRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const sub = mapSubmissionRow(row);
  sub.documents = getDocumentsForSubmission(sub.id);
  return sub;
}

export function upsertSubmission(sub: SubmissionRecord): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO submissions (
      id, received_at, sla_due_at, status, assigned_ua_id, assigned_uw_id,
      required_authority_tier, broker_name, broker_firm, broker_email,
      email_subject, email_body, extracted_json, locations_json, loss_runs_json,
      discrepancies_json, appetite_json, completeness_json, pas_clearance_json,
      recommendation_json, decision_json, rfi_history_json, pas_sync_json,
      latest_agent_run_id, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      assigned_ua_id = excluded.assigned_ua_id,
      assigned_uw_id = excluded.assigned_uw_id,
      required_authority_tier = excluded.required_authority_tier,
      broker_name = excluded.broker_name,
      broker_firm = excluded.broker_firm,
      broker_email = excluded.broker_email,
      email_subject = excluded.email_subject,
      email_body = excluded.email_body,
      extracted_json = excluded.extracted_json,
      locations_json = excluded.locations_json,
      loss_runs_json = excluded.loss_runs_json,
      discrepancies_json = excluded.discrepancies_json,
      appetite_json = excluded.appetite_json,
      completeness_json = excluded.completeness_json,
      pas_clearance_json = excluded.pas_clearance_json,
      recommendation_json = excluded.recommendation_json,
      decision_json = excluded.decision_json,
      rfi_history_json = excluded.rfi_history_json,
      pas_sync_json = excluded.pas_sync_json,
      latest_agent_run_id = excluded.latest_agent_run_id,
      updated_at = excluded.updated_at
  `).run(
    sub.id,
    sub.receivedAt,
    sub.slaDueAt,
    sub.status,
    sub.assignedUaId,
    sub.assignedUwId,
    sub.requiredAuthorityTier,
    sub.brokerName,
    sub.brokerFirm,
    sub.brokerEmail,
    sub.emailSubject,
    sub.emailBody,
    sub.extractedData ? JSON.stringify(sub.extractedData) : null,
    JSON.stringify(sub.locations ?? []),
    JSON.stringify(sub.lossRuns ?? []),
    JSON.stringify(sub.discrepancies ?? []),
    sub.appetiteEvaluation ? JSON.stringify(sub.appetiteEvaluation) : null,
    sub.completenessCheck ? JSON.stringify(sub.completenessCheck) : null,
    sub.pasClearance ? JSON.stringify(sub.pasClearance) : null,
    sub.recommendation ? JSON.stringify(sub.recommendation) : null,
    sub.decision ? JSON.stringify(sub.decision) : null,
    JSON.stringify(sub.rfiHistory ?? []),
    JSON.stringify(sub.pasSync),
    sub.latestAgentRunId,
    new Date().toISOString()
  );
}

export function insertDocument(doc: SubmissionDocument): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO documents (
      id, submission_id, filename, mime_type, doc_type, size_bytes,
      sha256, storage_path, extracted_text, page_or_row_count, uploaded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    doc.id,
    doc.submissionId,
    doc.filename,
    doc.mimeType,
    doc.docType,
    doc.sizeBytes,
    doc.sha256,
    doc.storagePath,
    doc.extractedText,
    doc.pageOrRowCount,
    doc.uploadedAt
  );
}

export function getDocumentsForSubmission(submissionId: string): SubmissionDocument[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM documents WHERE submission_id = ? ORDER BY uploaded_at ASC')
    .all(submissionId) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    submissionId: String(r.submission_id),
    filename: String(r.filename),
    mimeType: String(r.mime_type),
    docType: String(r.doc_type) as SubmissionDocument['docType'],
    sizeBytes: Number(r.size_bytes),
    sha256: String(r.sha256),
    storagePath: String(r.storage_path),
    extractedText: String(r.extracted_text),
    pageOrRowCount: Number(r.page_or_row_count),
    uploadedAt: String(r.uploaded_at),
  }));
}

export function getDocumentById(docId: string): SubmissionDocument | null {
  const db = getDb();
  const r = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    submissionId: String(r.submission_id),
    filename: String(r.filename),
    mimeType: String(r.mime_type),
    docType: String(r.doc_type) as SubmissionDocument['docType'],
    sizeBytes: Number(r.size_bytes),
    sha256: String(r.sha256),
    storagePath: String(r.storage_path),
    extractedText: String(r.extracted_text),
    pageOrRowCount: Number(r.page_or_row_count),
    uploadedAt: String(r.uploaded_at),
  };
}

export function saveAgentRun(run: AgentRunRecord): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO agent_runs (
      id, submission_id, started_at, completed_at, duration_ms, engine_mode,
      provider, model_id, appetite_guide_version, status, total_tokens,
      input_doc_hashes_json, steps_json, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    run.id,
    run.submissionId,
    run.startedAt,
    run.completedAt,
    run.durationMs,
    run.engineMode,
    run.provider,
    run.modelId,
    run.appetiteGuideVersion,
    run.status,
    run.totalTokens,
    JSON.stringify(run.inputDocumentHashes),
    JSON.stringify(run.steps),
    run.errorMessage ?? null
  );
}

export function getAgentRunsForSubmission(submissionId: string): AgentRunRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM agent_runs WHERE submission_id = ? ORDER BY started_at DESC')
    .all(submissionId) as Record<string, unknown>[];
  return rows.map(mapAgentRunRow);
}

export function listAllAgentRuns(limit = 30): AgentRunRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM agent_runs ORDER BY started_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map(mapAgentRunRow);
}

function mapAgentRunRow(r: Record<string, unknown>): AgentRunRecord {
  return {
    id: String(r.id),
    submissionId: String(r.submission_id),
    startedAt: String(r.started_at),
    completedAt: String(r.completed_at),
    durationMs: Number(r.duration_ms),
    engineMode: String(r.engine_mode) as AgentRunRecord['engineMode'],
    provider: String(r.provider),
    modelId: String(r.model_id),
    appetiteGuideVersion: String(r.appetite_guide_version),
    status: String(r.status) as AgentRunRecord['status'],
    totalTokens: Number(r.total_tokens),
    inputDocumentHashes: parseJson(r.input_doc_hashes_json as string, []),
    steps: parseJson(r.steps_json as string, []),
    errorMessage: (r.error_message as string | null) ?? undefined,
  };
}

function computeAuditHash(payload: {
  id: string;
  submissionId: string;
  timestamp: string;
  actorId: string;
  eventType: string;
  detailsJson: string;
  prevHash: string;
}): string {
  const canonical = [
    payload.id,
    payload.submissionId,
    payload.timestamp,
    payload.actorId,
    payload.eventType,
    payload.detailsJson,
    payload.prevHash,
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function appendAuditEvent(params: {
  submissionId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  actorType: AuditEvent['actorType'];
  eventType: AuditEvent['eventType'];
  summary: string;
  details?: Record<string, unknown>;
  timestamp?: string;
}): AuditEvent {
  const db = getDb();
  const lastRow = db
    .prepare('SELECT event_hash FROM audit_events ORDER BY seq DESC LIMIT 1')
    .get() as { event_hash: string } | undefined;

  const prevHash = lastRow?.event_hash ?? 'GENESIS_TARNFIELD_LEDGER_2026';
  const id = `AUD-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const timestamp = params.timestamp ?? new Date().toISOString();
  const detailsJson = JSON.stringify(params.details ?? {});
  const eventHash = computeAuditHash({
    id,
    submissionId: params.submissionId,
    timestamp,
    actorId: params.actorId,
    eventType: params.eventType,
    detailsJson,
    prevHash,
  });

  const res = db
    .prepare(`
      INSERT INTO audit_events (
        id, submission_id, timestamp, actor_id, actor_name, actor_role,
        actor_type, event_type, summary, details_json, prev_hash, event_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      params.submissionId,
      timestamp,
      params.actorId,
      params.actorName,
      params.actorRole,
      params.actorType,
      params.eventType,
      params.summary,
      detailsJson,
      prevHash,
      eventHash
    );

  return {
    seq: Number(res.lastInsertRowid),
    id,
    submissionId: params.submissionId,
    timestamp,
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    actorType: params.actorType,
    eventType: params.eventType,
    summary: params.summary,
    details: params.details ?? {},
    prevHash,
    eventHash,
  };
}

export function getAuditEvents(submissionId?: string, limit = 300): AuditEvent[] {
  const db = getDb();
  const rows = submissionId
    ? (db
        .prepare('SELECT * FROM audit_events WHERE submission_id = ? ORDER BY seq ASC LIMIT ?')
        .all(submissionId, limit) as Record<string, unknown>[])
    : (db
        .prepare('SELECT * FROM audit_events ORDER BY seq DESC LIMIT ?')
        .all(limit) as Record<string, unknown>[]);

  return rows.map((r) => ({
    seq: Number(r.seq),
    id: String(r.id),
    submissionId: String(r.submission_id),
    timestamp: String(r.timestamp),
    actorId: String(r.actor_id),
    actorName: String(r.actor_name),
    actorRole: String(r.actor_role),
    actorType: String(r.actor_type) as AuditEvent['actorType'],
    eventType: String(r.event_type) as AuditEvent['eventType'],
    summary: String(r.summary),
    details: parseJson(r.details_json as string, {}),
    prevHash: String(r.prev_hash),
    eventHash: String(r.event_hash),
  }));
}

export function verifyAuditLedgerIntegrity(): {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
  headHash: string;
} {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM audit_events ORDER BY seq ASC').all() as Record<string, unknown>[];
  let expectedPrev = 'GENESIS_TARNFIELD_LEDGER_2026';

  for (const r of rows) {
    const prevHash = String(r.prev_hash);
    if (prevHash !== expectedPrev) {
      return { valid: false, checkedCount: rows.length, brokenAtSeq: Number(r.seq), headHash: prevHash };
    }
    const recomputed = computeAuditHash({
      id: String(r.id),
      submissionId: String(r.submission_id),
      timestamp: String(r.timestamp),
      actorId: String(r.actor_id),
      eventType: String(r.event_type),
      detailsJson: String(r.details_json),
      prevHash,
    });
    if (recomputed !== String(r.event_hash)) {
      return { valid: false, checkedCount: rows.length, brokenAtSeq: Number(r.seq), headHash: recomputed };
    }
    expectedPrev = recomputed;
  }

  return {
    valid: true,
    checkedCount: rows.length,
    brokenAtSeq: null,
    headHash: expectedPrev,
  };
}

export function listPasAccounts(): PasAccountRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM pas_accounts ORDER BY updated_at DESC').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    accountId: String(r.account_id),
    insuredName: String(r.insured_name),
    fein: String(r.fein),
    naicsCode: String(r.naics_code),
    state: String(r.state),
    recordType: String(r.record_type) as PasAccountRecord['recordType'],
    policyOrRefNumber: String(r.policy_or_ref_number),
    brokerFirm: String(r.broker_firm),
    brokerContact: String(r.broker_contact),
    tivUsd: Number(r.tiv_usd),
    premiumUsd: r.premium_usd !== null && r.premium_usd !== undefined ? Number(r.premium_usd) : null,
    effectiveDate: String(r.effective_date),
    status: String(r.status),
    notes: String(r.notes),
    linkedSubmissionId: (r.linked_submission_id as string | null) ?? undefined,
    updatedAt: String(r.updated_at),
  }));
}

export function upsertPasAccount(acc: PasAccountRecord): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO pas_accounts (
      account_id, insured_name, fein, naics_code, state, record_type,
      policy_or_ref_number, broker_firm, broker_contact, tiv_usd,
      premium_usd, effective_date, status, notes, linked_submission_id, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      insured_name = excluded.insured_name,
      fein = excluded.fein,
      naics_code = excluded.naics_code,
      state = excluded.state,
      record_type = excluded.record_type,
      policy_or_ref_number = excluded.policy_or_ref_number,
      broker_firm = excluded.broker_firm,
      broker_contact = excluded.broker_contact,
      tiv_usd = excluded.tiv_usd,
      premium_usd = excluded.premium_usd,
      effective_date = excluded.effective_date,
      status = excluded.status,
      notes = excluded.notes,
      linked_submission_id = excluded.linked_submission_id,
      updated_at = excluded.updated_at
  `).run(
    acc.accountId,
    acc.insuredName,
    acc.fein,
    acc.naicsCode,
    acc.state,
    acc.recordType,
    acc.policyOrRefNumber,
    acc.brokerFirm,
    acc.brokerContact,
    acc.tivUsd,
    acc.premiumUsd,
    acc.effectiveDate,
    acc.status,
    acc.notes,
    acc.linkedSubmissionId ?? null,
    acc.updatedAt
  );
}

export function getAppetiteGuide(): AppetiteGuideConfig {
  const db = getDb();
  const row = db.prepare('SELECT config_json FROM appetite_config WHERE id = 1').get() as
    | { config_json: string }
    | undefined;
  return parseJson(row?.config_json, DEFAULT_APPETITE_GUIDE);
}

export function saveAppetiteGuide(config: AppetiteGuideConfig): void {
  const db = getDb();
  db.prepare('UPDATE appetite_config SET config_json = ?, updated_at = ? WHERE id = 1').run(
    JSON.stringify(config),
    new Date().toISOString()
  );
}
