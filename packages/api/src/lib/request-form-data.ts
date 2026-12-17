import { AppError } from "./app-error";

type FormDataValue = string | number | boolean;
type CatalogField = {
  key: string;
  label?: string;
  type: "text" | "textarea" | "select" | "checkbox" | "date";
  options?: string[];
  required?: boolean;
};

function normalizeOptions(options: string[] | undefined): string[] {
  return [...new Set((options ?? []).map((option) => option.trim()).filter(Boolean))];
}

function labelFor(field: Pick<CatalogField, "key" | "label">) {
  return field.label?.trim() || field.key;
}

function isPlainFormData(value: unknown): value is Record<string, FormDataValue> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseCatalogFields(formSchema: unknown): CatalogField[] {
  if (!Array.isArray(formSchema)) return [];
  return formSchema.filter((field): field is CatalogField => {
    if (!field || typeof field !== "object") return false;
    const f = field as Partial<CatalogField>;
    return typeof f.key === "string"
      && !!f.key.trim()
      && ["text", "textarea", "select", "checkbox", "date"].includes(String(f.type));
  }).map((field) => ({ ...field, options: normalizeOptions(field.options) }));
}

function isBlank(value: unknown) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

function validateDate(value: string, label: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AppError(`${label} phải có định dạng YYYY-MM-DD`, 400);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new AppError(`${label} không hợp lệ`, 400);
  }
  return value;
}

export function validateCatalogFormData(formData: unknown, formSchema: unknown): Record<string, FormDataValue> {
  const fields = parseCatalogFields(formSchema);
  const input = isPlainFormData(formData) ? formData : {};
  const out: Record<string, FormDataValue> = {};
  const byKey = new Map<string, CatalogField>();

  for (const field of fields) {
    const key = field.key.trim();
    if (byKey.has(key)) throw new AppError(`Catalog formSchema trùng field: ${key}`, 400);
    byKey.set(key, { ...field, key });
  }

  for (const key of Object.keys(input)) {
    if (!byKey.has(key)) throw new AppError(`Trường không được phép: ${key}`, 400);
  }

  for (const field of byKey.values()) {
    const label = labelFor(field);
    const value = input[field.key];
    if (field.required && isBlank(value)) throw new AppError(`${label} là bắt buộc`, 400);
    if (isBlank(value)) continue;

    switch (field.type) {
      case "text":
      case "textarea":
        if (typeof value !== "string") throw new AppError(`${label} phải là chuỗi`, 400);
        out[field.key] = value.trim();
        break;
      case "select": {
        if (typeof value !== "string") throw new AppError(`${label} không hợp lệ`, 400);
        const options = field.options ?? [];
        if (!options.includes(value)) throw new AppError(`${label} không nằm trong danh sách cho phép`, 400);
        out[field.key] = value;
        break;
      }
      case "checkbox":
        if (typeof value !== "boolean") throw new AppError(`${label} phải là true/false`, 400);
        out[field.key] = value;
        break;
      case "date":
        if (typeof value !== "string") throw new AppError(`${label} phải là ngày`, 400);
        out[field.key] = validateDate(value, label);
        break;
    }
  }

  return out;
}
