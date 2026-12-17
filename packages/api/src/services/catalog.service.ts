import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { activeCatalogItemWhere } from "../lib/catalog-item";

export async function listCatalogItems(departmentId?: string, includeInactive = false) {
  return prisma.serviceCatalogItem.findMany({
    where: {
      ...(includeInactive ? {} : { isActive: true }),
      ...(departmentId ? { departmentId } : {}),
    },
    include: { department: { select: { id: true, slug: true, displayName: true, icon: true } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function getCatalogItem(id: string) {
  const item = await prisma.serviceCatalogItem.findFirst({
    where:   activeCatalogItemWhere(id),
    include: { department: { select: { id: true, slug: true, displayName: true } } },
  });
  if (!item) throw new AppError("Catalog item not found", 404);
  return item;
}

export async function createCatalogItem(departmentId: string, data: {
  slug:            string;
  name:            string;
  description?:    string;
  icon?:           string;
  category:        string;
  defaultPriority: string;
  formSchema:      unknown[];
  requiresApproval: boolean;
  sortOrder:       number;
}) {
  const dept = await prisma.department.findUnique({ where: { id: departmentId } });
  if (!dept) throw new AppError("Department not found", 404);

  const exists = await prisma.serviceCatalogItem.findUnique({ where: { departmentId_slug: { departmentId, slug: data.slug } } });
  if (exists) throw new AppError("Slug already exists in this department", 400);

  return prisma.serviceCatalogItem.create({
    data: { ...data, departmentId, formSchema: data.formSchema as any },
  });
}

export async function updateCatalogItem(id: string, data: Partial<{
  name:            string;
  description:     string;
  icon:            string;
  category:        string;
  defaultPriority: string;
  formSchema:      unknown[];
  requiresApproval: boolean;
  sortOrder:       number;
  isActive:        boolean;
}>) {
  const item = await prisma.serviceCatalogItem.findUnique({ where: { id } });
  if (!item) throw new AppError("Catalog item not found", 404);

  return prisma.serviceCatalogItem.update({
    where: { id },
    data:  {
      ...data,
      ...(data.formSchema !== undefined && { formSchema: data.formSchema as any }),
    },
  });
}

export async function deleteCatalogItem(id: string) {
  const item = await prisma.serviceCatalogItem.findUnique({ where: { id } });
  if (!item) throw new AppError("Catalog item not found", 404);
  return prisma.serviceCatalogItem.update({ where: { id }, data: { isActive: false } });
}
