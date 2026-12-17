import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole } from "../middleware/auth";
import { handleError } from "../lib/handle-error";

export const holidaysRouter = Router();

const createHolidaySchema = z.object({
  name:         z.string().min(1).max(100).trim(),
  date:         z.string().refine((d) => {
                  const iso = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;
                  if (!iso.test(d)) return false;
                  const normalized = d.length === 10 ? d + "T00:00:00.000Z" : d;
                  const parsed = new Date(normalized);
                  if (isNaN(parsed.getTime())) return false;
                  // Round-trip: prevent day overflow (e.g. Feb 30 → Mar 2)
                  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
                  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() + 1 === m && parsed.getUTCDate() === day;
                }, { message: "Invalid date — use YYYY-MM-DD or ISO 8601 with valid calendar date" }),
  isRecurring:  z.boolean().default(false),
  departmentId: z.string().cuid().nullable().optional(),
});

function toHolidayDate(date: string) {
  return new Date(date.length === 10 ? `${date}T00:00:00.000Z` : date);
}

async function assertDepartmentExists(departmentId: string | null | undefined) {
  if (!departmentId) return;
  const department = await prisma.department.findUnique({ where: { id: departmentId }, select: { id: true } });
  if (!department) throw Object.assign(new Error("Department not found"), { status: 400 });
}

function handleHolidayPrismaError(err: unknown, res: Parameters<typeof handleError>[1], req: Parameters<typeof handleError>[2]) {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2025") return res.status(404).json({ error: "Not found" });
    if (err.code === "P2003") return res.status(400).json({ error: "Department not found" });
    if (err.code === "P2002") return res.status(409).json({ error: "Holiday already exists for this date and department" });
  }
  handleError(err, res, req);
}

// GET /api/holidays?year=2026
holidaysRouter.get("/", requireAuth, async (req, res) => {
  try {
    const yearSchema = z.coerce.number().int().min(2000).max(2100);
    const yearParsed = yearSchema.safeParse(req.query.year ?? new Date().getUTCFullYear());
    if (!yearParsed.success) return res.status(400).json({ error: "Invalid year — must be 2000–2100" });
    const year = yearParsed.data;
    const from = new Date(`${year}-01-01T00:00:00.000Z`);
    const to   = new Date(`${year}-12-31T23:59:59.999Z`);

    const all = await prisma.holiday.findMany({
      where: {
        OR: [
          { isRecurring: false, date: { gte: from, lte: to } },
          { isRecurring: true },
        ],
      },
      orderBy: { date: "asc" },
    });

    const expanded = all.map((h) => {
      if (!h.isRecurring) return h;
      const orig  = new Date(h.date);
      let month   = orig.getUTCMonth();
      let day     = orig.getUTCDate();
      // Feb 29 recurring → Feb 28 in non-leap years
      if (month === 1 && day === 29) {
        const isLeap = new Date(Date.UTC(year, 2, 0)).getUTCDate() === 29;
        if (!isLeap) day = 28;
      }
      const exp = new Date(Date.UTC(year, month, day));
      return { ...h, date: exp };
    }).filter((h) => h.date >= from && h.date <= to)
      .sort((a, b) => a.date.getTime() - b.date.getTime());

    res.json(expanded);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/holidays  — ADMIN only
holidaysRouter.post("/", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = createHolidaySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const { name, date, isRecurring, departmentId } = body.data;
    const userId = req.user!.id;
    await assertDepartmentExists(departmentId);

    const holiday = await prisma.holiday.create({
      data: {
        name,
        date: toHolidayDate(date),
        isRecurring,
        departmentId: departmentId ?? null,
        createdById: userId,
      },
    });
    res.status(201).json(holiday);
  } catch (err) {
    handleHolidayPrismaError(err, res, req);
  }
});

// PATCH /api/holidays/:id  — ADMIN only
holidaysRouter.patch("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = createHolidaySchema.partial().safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });
    if (Object.keys(body.data).length === 0) return res.status(400).json({ error: "No fields to update" });
    await assertDepartmentExists(body.data.departmentId);

    const holiday = await prisma.holiday.update({
      where: { id: req.params.id },
      data: {
        ...body.data,
        date: body.data.date
          ? toHolidayDate(body.data.date)
          : undefined,
      },
    });
    res.json(holiday);
  } catch (err) {
    handleHolidayPrismaError(err, res, req);
  }
});

// DELETE /api/holidays/:id  — ADMIN only
holidaysRouter.delete("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    await prisma.holiday.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    handleHolidayPrismaError(err, res, req);
  }
});
