import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { requireRole } from "../middleware/auth";
import { generateReport } from "../lib/report-generator";
import { handleError } from "../lib/handle-error";
import { calcNextRun, validateReportFilters } from "../lib/report-utils";

export const reportSchedulesRouter = Router();

// Field-level schema without cross-field rules — used for PATCH partial parsing
const recipientSchema = z.string().trim().email().transform((email) => email.toLowerCase());
const scheduleFieldsSchema = z.object({
  name:        z.string().min(1).max(200).trim(),
  reportType:  z.enum(["INCIDENT_SUMMARY", "SLA_PERFORMANCE", "ASSET_INVENTORY", "CSAT_SUMMARY"]),
  frequency:   z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  dayOfWeek:   z.number().int().min(0).max(6).optional(),  // 0=Sun
  dayOfMonth:  z.number().int().min(1).max(28).optional(),
  hour:        z.number().int().min(0).max(23).default(8),
  recipients:  z.array(recipientSchema).min(1).max(20).transform((emails) => Array.from(new Set(emails))),
  filters:     z.record(z.string(), z.unknown()).nullable().optional(),
  isActive:    z.boolean().default(true),
});

// Full schema with cross-field validation — used for POST
const createScheduleSchema = scheduleFieldsSchema.superRefine((d, ctx) => {
  if (d.frequency === "WEEKLY" && d.dayOfWeek === undefined) {
    ctx.addIssue({ code: "custom", path: ["dayOfWeek"], message: "dayOfWeek is required for WEEKLY frequency" });
  }
  if (d.frequency === "MONTHLY" && d.dayOfMonth === undefined) {
    ctx.addIssue({ code: "custom", path: ["dayOfMonth"], message: "dayOfMonth is required for MONTHLY frequency" });
  }
  if (d.frequency === "DAILY" && (d.dayOfWeek !== undefined || d.dayOfMonth !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["frequency"], message: "DAILY schedule does not accept dayOfWeek or dayOfMonth" });
  }
});

// GET /api/report-schedules
reportSchedulesRouter.get("/", requireRole("ADMIN"), async (_req, res) => {
  try {
    const schedules = await prisma.reportSchedule.findMany({
      orderBy: { createdAt: "desc" },
    });
    res.json(schedules);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/report-schedules
reportSchedulesRouter.post("/", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = createScheduleSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const userId = req.user!.id;
    const nextRunAt = calcNextRun(body.data);

    const { filters: rawFilters, ...scheduleRest } = body.data;
    const filters = await validateReportFilters(rawFilters ?? {});
    if (!filters.ok) return res.status(400).json({ error: filters.error });
    const schedule = await prisma.reportSchedule.create({
      data: {
        ...scheduleRest,
        filters: rawFilters != null ? filters.json as unknown as Prisma.InputJsonValue : undefined,
        createdById: userId,
        nextRunAt,
      },
    });
    res.status(201).json(schedule);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/report-schedules/generate  — on-demand generate & return CSV
// Declared before /:id so "generate" is not matched as a dynamic id param
reportSchedulesRouter.post("/generate", requireRole("ADMIN"), async (req, res) => {
  try {
    const schema = z.object({
      reportType:   z.enum(["INCIDENT_SUMMARY", "SLA_PERFORMANCE", "ASSET_INVENTORY", "CSAT_SUMMARY"]),
      from:         z.string().datetime().optional(),
      to:           z.string().datetime().optional(),
      departmentId: z.string().cuid().optional(),
      format:       z.enum(["json", "csv"]).default("csv"),
    });
    const body = schema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const { reportType, from, to, departmentId, format } = body.data;
    const filters = await validateReportFilters({ from, to, departmentId });
    if (!filters.ok) return res.status(400).json({ error: filters.error });

    const result = await generateReport(reportType, filters.filters);

    if (format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${reportType.toLowerCase()}.csv"`);
      res.send("﻿" + result.csv); // UTF-8 BOM for Excel
    } else {
      res.json(result.data);
    }
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/report-schedules/:id
reportSchedulesRouter.get("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    const s = await prisma.reportSchedule.findUnique({ where: { id: req.params.id } });
    if (!s) return res.status(404).json({ error: "Not found" });
    res.json(s);
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/report-schedules/:id
reportSchedulesRouter.patch("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    // Field-level validation only — cross-field check runs on the merged state below
    const body = scheduleFieldsSchema.partial().safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const existing = await prisma.reportSchedule.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Not found" });

    // Derive effective values after frequency change (auto-clear incompatible scheduling fields)
    const effectiveFreq      = body.data.frequency ?? existing.frequency;
    const effectiveDayOfWeek = (effectiveFreq === "DAILY" || effectiveFreq === "MONTHLY")
      ? undefined : (body.data.dayOfWeek ?? existing.dayOfWeek ?? undefined);
    const effectiveDayOfMonth = (effectiveFreq === "DAILY" || effectiveFreq === "WEEKLY")
      ? undefined : (body.data.dayOfMonth ?? existing.dayOfMonth ?? undefined);

    // Cross-field validation on the effective merged state
    if (effectiveFreq === "WEEKLY" && effectiveDayOfWeek === undefined) {
      return res.status(400).json({ error: { fieldErrors: { dayOfWeek: ["dayOfWeek is required for WEEKLY frequency"] }, formErrors: [] } });
    }
    if (effectiveFreq === "MONTHLY" && effectiveDayOfMonth === undefined) {
      return res.status(400).json({ error: { fieldErrors: { dayOfMonth: ["dayOfMonth is required for MONTHLY frequency"] }, formErrors: [] } });
    }

    const effectiveMerged = {
      ...existing, ...body.data,
      frequency: effectiveFreq, dayOfWeek: effectiveDayOfWeek, dayOfMonth: effectiveDayOfMonth,
    };
    const SCHEDULING_FIELDS = new Set(["frequency", "dayOfWeek", "dayOfMonth", "hour"]);
    const schedulingChanged = Object.keys(body.data).some((k) => SCHEDULING_FIELDS.has(k));
    const nextRunAt = schedulingChanged ? calcNextRun(effectiveMerged) : existing.nextRunAt;

    const { filters: patchFilters, dayOfWeek: _dow, dayOfMonth: _dom, frequency: _freq, ...patchRest } = body.data;
    const parsedPatchFilters = patchFilters === undefined
      ? undefined
      : await validateReportFilters(patchFilters ?? {});
    if (parsedPatchFilters && !parsedPatchFilters.ok) return res.status(400).json({ error: parsedPatchFilters.error });
    const filtersUpdate: Prisma.InputJsonValue | undefined = patchFilters === undefined
      ? undefined
      : patchFilters === null ? Prisma.DbNull as unknown as Prisma.InputJsonValue
      : parsedPatchFilters!.json as unknown as Prisma.InputJsonValue;

    const schedule = await prisma.reportSchedule.update({
      where: { id: req.params.id },
      data:  {
        ...patchRest,
        frequency:  effectiveFreq,
        dayOfWeek:  effectiveDayOfWeek  ?? null,
        dayOfMonth: effectiveDayOfMonth ?? null,
        ...(filtersUpdate !== undefined ? { filters: filtersUpdate } : {}),
        nextRunAt,
      },
    });
    res.json(schedule);
  } catch (err) {
    handleError(err, res, req);
  }
});

// DELETE /api/report-schedules/:id
reportSchedulesRouter.delete("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    await prisma.reportSchedule.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    handleError(err, res, req);
  }
});
