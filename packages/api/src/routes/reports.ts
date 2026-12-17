import { Router } from "express";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { exportCasesCSV } from "../services/reports.service";
import { reportQuerySchema } from "../schemas";
import { AppError } from "../lib/app-error";
import { parseReportIds, validateReportFilters } from "../lib/report-utils";

const router = Router();
router.use(requireAuth);

// GET /api/admin/reports/cases?from=&to=&departmentId=&ids=&format=csv
router.get("/cases", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = reportQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError("Invalid query", 400);

    const { from, to, departmentId, format, ids } = parsed.data;
    const filters = await validateReportFilters({ from, to, departmentId });
    if (!filters.ok) throw new AppError(filters.error, 400);
    const selectedIds = parseReportIds(ids);
    if (!selectedIds.ok) throw new AppError(selectedIds.error, 400);

    if (format === "csv") {
      await exportCasesCSV(res, {
        ...filters.filters,
        ids: selectedIds.ids,
      });
    } else {
      throw new AppError("Only CSV format supported. Add ?format=csv", 400);
    }
  } catch (err) {
    handleError(err, res);
  }
});

export { router as reportsRouter };
