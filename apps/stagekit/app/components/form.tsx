import type { ComponentProps, ReactNode } from "react";
import { StudioMark, errorText, inputClass } from "../admin/ui";

export function FormShell({ title, description, formErrors, children }: { title: string; description?: string; formErrors?: string[]; children: ReactNode }) {
  return (
    <div className="admin-root grid min-h-screen place-items-center bg-[#f5f5f5] p-4 text-[#111111]">
      <main className="flex w-full max-w-100 flex-col gap-5 rounded-xl border border-[#e5e5e5] bg-white p-6 sm:p-8">
        <StudioMark />
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[22px] font-bold">{title}</h1>
          {description ? <p className="m-0 text-[13px] text-[#666666]">{description}</p> : null}
        </div>
        {formErrors?.length ? (
          <p role="alert" className="m-0 rounded-lg border border-[#C2341F] bg-[#FDF1EE] p-3 text-[13px] text-[#B42A16]">
            {formErrors.join(" ")}
          </p>
        ) : null}
        {children}
      </main>
    </div>
  );
}

type FieldProps = { name: string; label: string; errors?: string[]; multiline?: boolean } & Omit<ComponentProps<"input">, "name">;

export function Field({ name, label, errors, multiline, ...input }: FieldProps) {
  const Control = (multiline ? "textarea" : "input") as "input";
  const errorId = `${name}-error`;
  const common = {
    id: name,
    name,
    "aria-invalid": errors?.length ? (true as const) : undefined,
    "aria-describedby": errors?.length ? errorId : undefined,
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-[13px] font-semibold">
        {label}
      </label>
      <Control {...common} {...input} {...(multiline ? { rows: 3 } : {})} className={`${inputClass} ${multiline ? "resize-y py-2.5" : ""}`} />
      {errors?.length ? (
        <p id={errorId} className={`m-0 ${errorText}`}>
          {errors.join(" ")}
        </p>
      ) : null}
    </div>
  );
}
