import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Prisma } from "@prisma/client";
import { AppError } from "./app-error";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { redis } from "./redis";
import { UPLOAD_DIR } from "./upload-dir";

const uploadDir = UPLOAD_DIR;
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PENDING_MAX_AGE_MS = 45 * 60 * 1000;
const FINALIZING_RECONCILE_AFTER_MS = 60 * 1000;
const REAPER_INTERVAL_MS = 60 * 1000;
const CREATED_AT_FUTURE_GRACE_MS = 60_000;
const UPLOAD_URL_RE = /^\/uploads\/[0-9a-f]{32}$/;
const REAPER_LOCK_KEY = "upload:lifecycle-reaper-lock";
const REAPER_LOCK_TTL_MS = REAPER_INTERVAL_MS - 5_000;
const ORPHAN_FILE_MIN_AGE_MS = TOKEN_TTL_MS + PENDING_MAX_AGE_MS;
const ORPHAN_CANDIDATE_TTL_MS = 24 * 60 * 60 * 1000;
const FINALIZATION_BATCH_SIZE = 50;
const FINALIZATION_PROCESSING_MAX_AGE_MS = 60 * 1000;

type UploadState =
  | { state: "pending"; files: UploadFileRef[]; createdAt: number }
  | { state: "finalizing"; files: UploadFileRef[]; createdAt: number; owner: string; claimedAt?: number }
  | { state: "committed"; files: UploadFileRef[]; createdAt: number; requestId: string; committedAt: number }
  | { state: "rolledback"; files: UploadFileRef[]; createdAt: number; rolledBackAt: number };

export interface UploadFileRef {
  url: string;
  path: string;
}

export interface UploadClaim {
  token: string;
  owner: string;
  files: UploadFileRef[];
}

export function isUploadToken(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function attachmentUrlsMatch(files: Array<{ url: string }>, attachments: Array<{ url: string }> = []): boolean {
  const a = canonicalAttachmentUrlList(files);
  const b = canonicalAttachmentUrlList(attachments);
  if (!a || !b) return false;
  return a.length === b.length && a.every((url, i) => url === b[i]);
}

function lifecycleKey(token: string) {
  return `upload:lifecycle:${token}`;
}

function orphanCandidateKey(filename: string) {
  return `upload:orphan-candidate:${filename}`;
}

function fileRefFromUrl(url: string): UploadFileRef | null {
  if (!UPLOAD_URL_RE.test(url)) return null;
  return { url, path: path.join(uploadDir, path.basename(url)) };
}

export function canonicalStoredUploadUrl(url: string): string | null {
  return url.match(/^(\/uploads\/[0-9a-f]{32})(?:[?#].*)?$/)?.[1] ?? null;
}

export function canonicalAttachmentUrlList(files: Array<{ url: string }>): string[] | null {
  const urls = files.map((f) => canonicalStoredUploadUrl(f.url));
  return urls.some((url) => !url) ? null : (urls as string[]).sort();
}

function fileRefFromStoredUrl(url: string): UploadFileRef | null {
  const canonical = canonicalStoredUploadUrl(url);
  return canonical ? fileRefFromUrl(canonical) : null;
}

async function countAttachedUploadFile(filename: string): Promise<number> {
  const url = `/uploads/${filename}`;
  const [reqCount, btFormCount, btTicketCount] = await Promise.all([
    prisma.requestAttachment.count({
      where: { OR: [{ url }, { url: { startsWith: `${url}?` } }, { url: { startsWith: `${url}#` } }] },
    }),
    prisma.businessTripRequest.count({
      where: {
        OR: [
          { foreignTripFormUrl: url },
          { foreignTripFormUrl: { startsWith: `${url}?` } },
          { foreignTripFormUrl: { startsWith: `${url}#` } },
        ],
      },
    }),
    prisma.businessTripItinerary.count({
      where: {
        OR: [{ ticketFileUrl: url }, { ticketAttachmentUrl: url }],
      },
    }),
  ]);
  return reqCount + btFormCount + btTicketCount;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= Date.now() + CREATED_AT_FUTURE_GRACE_MS;
}

function parseFileRef(value: unknown): UploadFileRef | null {
  if (!isRecord(value) || typeof value.url !== "string" || typeof value.path !== "string") return null;
  const ref = fileRefFromUrl(value.url);
  if (!ref) return null;
  if (path.resolve(value.path) !== path.resolve(ref.path)) return null;
  return ref;
}

function uploadFinalizationManifest(files: UploadFileRef[]): Prisma.InputJsonObject {
  return { files: files.map((f) => ({ url: f.url, path: f.path })) };
}

function parseUploadFinalizationManifest(value: Prisma.JsonValue | null): UploadFileRef[] | null {
  if (value === null) return null;
  if (!isRecord(value) || !Array.isArray(value.files)) return null;
  const files = value.files.map(parseFileRef);
  return files.some((f) => !f) ? null : files as UploadFileRef[];
}

export function parseUploadLifecycleState(raw: string | null): UploadState | null {
  if (!raw) return null;
  try {
    const state = JSON.parse(raw) as unknown;
    if (!isRecord(state) || !Array.isArray(state.files) || state.files.length === 0 || !isValidTimestamp(state.createdAt)) return null;
    const files = state.files.map(parseFileRef);
    if (files.some((f) => !f)) return null;
    const refs = files as UploadFileRef[];

    if (state.state === "pending") return { state: "pending", files: refs, createdAt: state.createdAt };
    if (state.state === "finalizing") {
      if (typeof state.owner !== "string" || !isUploadToken(state.owner)) return null;
      if (state.claimedAt !== undefined && !isValidTimestamp(state.claimedAt)) return null;
      return { state: "finalizing", files: refs, createdAt: state.createdAt, owner: state.owner, claimedAt: state.claimedAt };
    }
    if (state.state === "committed") {
      if (typeof state.requestId !== "string" || !state.requestId || !isValidTimestamp(state.committedAt)) return null;
      return { state: "committed", files: refs, createdAt: state.createdAt, requestId: state.requestId, committedAt: state.committedAt };
    }
    if (state.state === "rolledback") {
      if (!isValidTimestamp(state.rolledBackAt)) return null;
      return { state: "rolledback", files: refs, createdAt: state.createdAt, rolledBackAt: state.rolledBackAt };
    }
    return null;
  } catch {
    return null;
  }
}

async function unlinkFiles(files: UploadFileRef[], tag: string) {
  await Promise.allSettled(files.map((file) =>
    fs.promises.unlink(file.path).catch((err) => {
      if (err.code !== "ENOENT") logger.warn({ path: file.path, err: err.message }, `[UploadLifecycle] cleanup failed - ${tag}`);
    })
  ));
}

async function unlinkUnattachedFiles(files: UploadFileRef[], tag: string) {
  const stillOrphaned = [];
  for (const file of files) {
    if (await countAttachedUploadFile(path.basename(file.path)) === 0) stillOrphaned.push(file);
  }
  await unlinkFiles(stillOrphaned, tag);
}

async function allFilesCommitted(files: UploadFileRef[]): Promise<boolean> {
  const filenames = [...new Set(files.map((f) => path.basename(f.path)))];
  if (!filenames.length) return false;
  const counts = await Promise.all(filenames.map(countAttachedUploadFile));
  return counts.every((count) => count > 0);
}

export async function createPendingUpload(files: Array<{ url: string }>): Promise<string> {
  const refs = files.map((f) => fileRefFromUrl(f.url));
  if (!refs.length || refs.some((f) => !f)) throw new AppError("Upload file không hợp lệ", 400);

  const token = crypto.randomUUID();
  const state: UploadState = { state: "pending", files: refs as UploadFileRef[], createdAt: Date.now() };
  const saved = await redis.set(lifecycleKey(token), JSON.stringify(state), "PX", TOKEN_TTL_MS, "NX");
  if (saved !== "OK") throw new AppError("Không thể tạo upload token", 503);
  return token;
}

export async function claimPendingUpload(token: string | undefined, attachments: Array<{ url: string }> = []): Promise<UploadClaim | null> {
  if (!token) {
    if (attachments.length) throw new AppError("Upload token là bắt buộc khi có tệp đính kèm", 400);
    return null;
  }
  if (!isUploadToken(token)) throw new AppError("Upload token không hợp lệ", 400);

  const key = lifecycleKey(token);
  const state = parseUploadLifecycleState(await redis.get(key));
  if (!state) throw new AppError("Upload token không hợp lệ hoặc đã hết hạn", 400);
  if (state.state !== "pending") throw new AppError("Upload token đã được sử dụng", 409);
  const expectedUrls = canonicalAttachmentUrlList(attachments);
  if (!expectedUrls || !attachmentUrlsMatch(state.files, attachments)) throw new AppError("Danh sách file không khớp với upload", 400);

  const owner = crypto.randomUUID();
  const finalizing: UploadState = { ...state, state: "finalizing", owner, claimedAt: Date.now() };
  const claimed = await redis.eval(
    "local cur=redis.call('GET', KEYS[1]); if not cur then return 0 end; local ok,obj=pcall(cjson.decode,cur); if not ok then return -1 end; if obj.state ~= 'pending' then return 0 end; local ok2,expected=pcall(cjson.decode,ARGV[2]); if not ok2 or type(expected) ~= 'table' then return -1 end; local actual={}; if type(obj.files) ~= 'table' then return -1 end; for i,f in ipairs(obj.files) do if type(f) ~= 'table' or type(f.url) ~= 'string' then return -1 end; actual[i]=f.url end; table.sort(actual); if #actual ~= #expected then return -2 end; for i=1,#actual do if actual[i] ~= expected[i] then return -2 end end; redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[3]); return 1",
    1,
    key,
    JSON.stringify(finalizing),
    JSON.stringify(expectedUrls),
    String(TOKEN_TTL_MS)
  );
  if (claimed === -1) throw new AppError("Upload token không hợp lệ hoặc đã hết hạn", 400);
  if (claimed === -2) throw new AppError("Danh sách file không khớp với upload", 400);
  if (claimed !== 1) throw new AppError("Upload token đang được xử lý", 409);
  return { token, owner, files: state.files };
}

export async function commitPendingUpload(claim: UploadClaim | null, requestId: string): Promise<boolean> {
  if (!claim) return true;
  try {
    const changed = await redis.eval(
      "local cur=redis.call('GET', KEYS[1]); if not cur then return 0 end; local ok,obj=pcall(cjson.decode,cur); if not ok then return 0 end; if obj.state == 'committed' and obj.requestId == ARGV[2] then return 1 end; if obj.state == 'finalizing' and obj.owner == ARGV[1] then obj.state='committed'; obj.requestId=ARGV[2]; obj.committedAt=tonumber(ARGV[3]); obj.owner=nil; redis.call('SET', KEYS[1], cjson.encode(obj), 'PX', ARGV[4]); return 1 end; return 0",
      1,
      lifecycleKey(claim.token),
      claim.owner,
      requestId,
      String(Date.now()),
      String(TOKEN_TTL_MS)
    );
    return changed === 1 || await allFilesCommitted(claim.files);
  } catch (err) {
    logger.warn({ err, token: claim.token, requestId }, "[UploadLifecycle] commit failed; reaper will reconcile DB attachments");
    return false;
  }
}

export async function createUploadFinalization(tx: Prisma.TransactionClient, claim: UploadClaim | null, requestId: string) {
  if (!claim) return;
  await tx.uploadFinalization.create({
    data: { token: claim.token, owner: claim.owner, requestId, manifest: uploadFinalizationManifest(claim.files) },
  });
}

export async function commitUploadFinalization(claim: UploadClaim | null, requestId: string): Promise<boolean> {
  const committed = await commitPendingUpload(claim, requestId);
  if (!claim) return committed;
  try {
    await prisma.uploadFinalization.updateMany({
      where: { token: claim.token, requestId, status: { not: "COMMITTED" } },
      data: {
        status:    committed ? "COMMITTED" : "PENDING",
        attempts:  { increment: 1 },
        lastError: committed ? null : "Redis lifecycle commit deferred",
      },
    });
  } catch (err) {
    logger.warn({ err, token: claim.token, requestId }, "[UploadLifecycle] finalization outbox update failed");
  }
  return committed;
}

export async function rollbackPendingUpload(claim: UploadClaim | null) {
  if (!claim) return;
  const changed = await redis.eval(
    "local cur=redis.call('GET', KEYS[1]); if not cur then return 0 end; local ok,obj=pcall(cjson.decode,cur); if not ok then return 0 end; if obj.state == 'finalizing' and obj.owner == ARGV[1] then obj.state='rolledback'; obj.rolledBackAt=tonumber(ARGV[2]); obj.owner=nil; redis.call('SET', KEYS[1], cjson.encode(obj), 'PX', ARGV[3]); return 1 end; return 0",
    1,
    lifecycleKey(claim.token),
    claim.owner,
    String(Date.now()),
    String(TOKEN_TTL_MS)
  );
  if (changed === 1) await unlinkUnattachedFiles(claim.files, "rollback");
}

function stateAgeMs(state: UploadState): number | null {
  const now = Date.now();
  if (!Number.isFinite(state.createdAt) || state.createdAt <= 0 || state.createdAt > now + CREATED_AT_FUTURE_GRACE_MS) return null;
  return now - state.createdAt;
}

function finalizingAgeMs(state: Extract<UploadState, { state: "finalizing" }>): number | null {
  const now = Date.now();
  const startedAt = state.claimedAt ?? state.createdAt;
  if (!Number.isFinite(startedAt) || startedAt <= 0 || startedAt > now + CREATED_AT_FUTURE_GRACE_MS) return null;
  return now - startedAt;
}

export function uploadLifecycleReapDelayMs(state: Pick<UploadState, "state">): number | null {
  if (state.state === "pending") return PENDING_MAX_AGE_MS;
  if (state.state === "finalizing") return FINALIZING_RECONCILE_AFTER_MS;
  return null;
}

async function setStateIfUnchanged(key: string, expectedRaw: string, state: UploadState): Promise<boolean> {
  const changed = await redis.eval(
    "local cur=redis.call('GET', KEYS[1]); if cur ~= ARGV[1] then return 0 end; redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3]); return 1",
    1,
    key,
    expectedRaw,
    JSON.stringify(state),
    String(TOKEN_TTL_MS)
  );
  return changed === 1;
}

async function sweepOrphanUploadFiles() {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(uploadDir, { withFileTypes: true });
  } catch (err: any) {
    if (err?.code !== "ENOENT") logger.warn({ err }, "[UploadLifecycle] orphan sweep failed to read upload dir");
    return;
  }

  const now = Date.now();
  for (const entry of entries) {
    if (!entry.isFile() || !/^[0-9a-f]{32}$/.test(entry.name)) continue;

    const filePath = path.join(uploadDir, entry.name);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      continue;
    }
    if (now - stat.mtimeMs < ORPHAN_FILE_MIN_AGE_MS) continue;

    const url = `/uploads/${entry.name}`;
    const attached = await countAttachedUploadFile(entry.name);
    const candidateKey = orphanCandidateKey(entry.name);
    if (attached === 0) {
      const seen = await redis.get(candidateKey);
      if (seen === "1") {
        await unlinkFiles([{ url, path: filePath }], "orphan-sweep");
        await redis.del(candidateKey).catch(() => undefined);
      } else {
        await redis.set(candidateKey, "1", "PX", ORPHAN_CANDIDATE_TTL_MS, "NX");
      }
    } else {
      await redis.del(candidateKey).catch(() => undefined);
    }
  }
}

async function reconcileUploadFinalizations() {
  const staleProcessingBefore = new Date(Date.now() - FINALIZATION_PROCESSING_MAX_AGE_MS);
  await prisma.uploadFinalization.updateMany({
    where: { status: "PROCESSING", updatedAt: { lte: staleProcessingBefore } },
    data:  { status: "PENDING", lastError: "Upload finalization retry resumed after stale processing state" },
  });

  const rows = await prisma.uploadFinalization.findMany({
    where: {
      status:    "PENDING",
      updatedAt: { lte: new Date(Date.now() - FINALIZING_RECONCILE_AFTER_MS) },
    },
    orderBy: { updatedAt: "asc" },
    take:    FINALIZATION_BATCH_SIZE,
    include: { request: { select: { attachments: { select: { url: true } } } } },
  });

  for (const row of rows) {
    const claimed = await prisma.uploadFinalization.updateMany({
      where: { id: row.id, status: "PENDING" },
      data:  { status: "PROCESSING" },
    });
    if (claimed.count !== 1) continue;

    const files = parseUploadFinalizationManifest(row.manifest) ?? row.request.attachments.map((a) => fileRefFromStoredUrl(a.url));
    if (!files.length || files.some((f) => !f)) {
      await prisma.uploadFinalization.updateMany({
        where: { id: row.id, status: "PROCESSING" },
        data:  { status: "PENDING", attempts: { increment: 1 }, lastError: "Request attachments are missing or invalid" },
      });
      continue;
    }
    await commitUploadFinalization({ token: row.token, owner: row.owner, files: files as UploadFileRef[] }, row.requestId);
  }
}

async function reapExpiredUploads() {
  const lockId = crypto.randomUUID();
  const locked = await redis.set(REAPER_LOCK_KEY, lockId, "PX", REAPER_LOCK_TTL_MS, "NX");
  if (locked !== "OK") return;
  let cursor = "0";
  try {
    await reconcileUploadFinalizations();
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", "upload:lifecycle:*", "COUNT", 100);
      cursor = next;
      for (const key of keys) {
        const raw = await redis.get(key);
        if (!raw) continue;
        const state = parseUploadLifecycleState(raw);
        if (!state) {
          logger.warn({ key }, "[UploadLifecycle] invalid state; skipping reaper action");
          continue;
        }
        if (state.state !== "pending" && state.state !== "finalizing") continue;
        const age = state.state === "finalizing" ? finalizingAgeMs(state) : stateAgeMs(state);
        const reapAfterMs = uploadLifecycleReapDelayMs(state);
        if (age === null) {
          logger.warn({ key }, "[UploadLifecycle] invalid lifecycle timestamp; skipping destructive reaper action");
          continue;
        }
        if (reapAfterMs === null || age < reapAfterMs) continue;
        if (await allFilesCommitted(state.files)) {
          await setStateIfUnchanged(key, raw, { state: "committed", files: state.files, createdAt: state.createdAt, requestId: "reaper-detected", committedAt: Date.now() });
          continue;
        }
        if (state.state === "finalizing") {
          logger.warn({ key }, "[UploadLifecycle] stale finalizing upload not committed yet; leaving files for transaction safety");
          continue;
        }
        const rolledBack = await setStateIfUnchanged(key, raw, { state: "rolledback", files: state.files, createdAt: state.createdAt, rolledBackAt: Date.now() });
        if (rolledBack) await unlinkUnattachedFiles(state.files, "expired");
      }
    } while (cursor !== "0");
    await sweepOrphanUploadFiles();
  } finally {
    await redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0",
      1,
      REAPER_LOCK_KEY,
      lockId
    ).catch((err) => logger.warn({ err }, "[UploadLifecycle] reaper lock release failed"));
  }
}

export function startUploadLifecycleReaper() {
  const run = () => reapExpiredUploads().catch((err) => logger.warn({ err }, "[UploadLifecycle] reaper failed"));
  const timer = setInterval(run, REAPER_INTERVAL_MS);
  timer.unref();
  run();
}
