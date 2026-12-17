import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";

export interface RoomFilters {
  minCapacity?: number;
  roomType?: string;
  status?: string;
  amenities?: string[];
}

/** List active meeting rooms, optionally filtered by capacity / type / amenities. */
export async function listRooms(filters: RoomFilters = {}) {
  const where: Prisma.RoomWhereInput = { isActive: true };
  if (filters.status) where.status = filters.status;
  if (filters.roomType) {
    if (filters.roomType === "VIP") {
      where.OR = [{ roomType: "VIP" }, { requiresApproval: true }];
    } else if (filters.roomType === "Normal") {
      where.roomType = "Normal";
      where.requiresApproval = false;
    } else {
      where.roomType = filters.roomType;
    }
  }
  if (typeof filters.minCapacity === "number") where.capacity = { gte: filters.minCapacity };
  if (filters.amenities && filters.amenities.length > 0) where.amenities = { hasEvery: filters.amenities };

  return prisma.room.findMany({
    where,
    orderBy: [{ floor: "asc" }, { name: "asc" }],
  });
}
