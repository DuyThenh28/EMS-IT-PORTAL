"use client";

export interface FormFieldSchema {
  key:       string;
  label:     string;
  type:      "text" | "textarea" | "select" | "checkbox" | "date";
  options?:  string[];   // for select
  required?: boolean;
  placeholder?: string;
}

interface DynamicFormFieldProps {
  field:    FormFieldSchema;
  value:    unknown;
  onChange: (key: string, value: unknown) => void;
  disabled?: boolean;
}

const inputClass =
  "w-full px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main transition-all outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 placeholder:text-muted";

export function DynamicFormField({ field, value, onChange, disabled }: DynamicFormFieldProps) {
  const id = `dff-${field.key}`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[11px] font-semibold text-muted uppercase tracking-wider">
        {field.label}
        {field.required && <span className="text-red-500 ml-0.5">*</span>}
      </label>

      {field.type === "text" && (
        <input
          id={id}
          type="text"
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          placeholder={field.placeholder ?? ""}
          required={field.required}
          disabled={disabled}
          className={inputClass}
        />
      )}

      {field.type === "textarea" && (
        <textarea
          id={id}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          placeholder={field.placeholder ?? ""}
          required={field.required}
          disabled={disabled}
          rows={3}
          className={inputClass + " resize-none"}
        />
      )}

      {field.type === "select" && (
        <select
          id={id}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          required={field.required}
          disabled={disabled}
          className={inputClass}
        >
          <option value="">-- Chọn --</option>
          {(field.options ?? []).map((opt) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      )}

      {field.type === "checkbox" && (
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            id={id}
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => onChange(field.key, e.target.checked)}
            disabled={disabled}
            className="rounded border-border text-turquoise focus:ring-turquoise/30 w-4 h-4"
          />
          <span className="text-sm text-main">{field.placeholder ?? field.label}</span>
        </label>
      )}

      {field.type === "date" && (
        <input
          id={id}
          type="date"
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          required={field.required}
          disabled={disabled}
          className={inputClass}
        />
      )}
    </div>
  );
}
