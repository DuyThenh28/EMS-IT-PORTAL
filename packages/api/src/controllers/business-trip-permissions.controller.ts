import { Request, Response } from "express";
import { AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { resolveUserBtPermissions } from "../policies/business-trip.policy";
import { BUSINESS_TRIP_PERMISSIONS } from "../constants/business-trip-permissions";

export async function getMyBusinessTripPermissions(req: Request, res: Response) {
  try {
    const user = (req as AuthRequest).user as (AuthRequest["user"] & { btPermissions?: string[] }) | undefined;
    if (!user?.id) throw new AppError("Chưa xác thực người dùng", 401);
    const permissions = [...resolveUserBtPermissions({
      id: user.id,
      role: user.role,
      extraRoles: user.extraRoles || [],
      btPermissions: user.btPermissions,
      email: user.email,
      name: user.name,
      departmentId: user.departmentId,
    })];
    res.json({
      permissions,
      isSuperAdmin: permissions.includes(BUSINESS_TRIP_PERMISSIONS.SUPER_ADMIN),
    });
  } catch (err) {
    handleError(err, res, req);
  }
}
