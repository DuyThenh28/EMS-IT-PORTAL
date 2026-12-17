import { Prisma } from "@prisma/client";

type TxClient = Prisma.TransactionClient;

interface AuditEntry {
  requestId: string;
  actorId?: string | null;
  action: string;
  fromValue?: string | null;
  toValue?: string | null;
  meta?: Record<string, unknown> | null;
}

export async function logAudit(tx: TxClient, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      requestId: entry.requestId,
      actorId:   entry.actorId ?? null,
      action:    entry.action,
      fromValue: entry.fromValue ?? null,
      toValue:   entry.toValue   ?? null,
      meta:      entry.meta as unknown as import("@prisma/client").Prisma.InputJsonValue ?? undefined,
    },
  });
}
