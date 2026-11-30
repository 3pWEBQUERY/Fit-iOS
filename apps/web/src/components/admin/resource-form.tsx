"use client";

import { useActionState, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FoodPicker } from "@/components/admin/food-picker";
import { ImageField } from "@/components/admin/image-field";
import { NativeSelect } from "@/components/admin/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveResource, type FormState } from "@/lib/admin/resource-actions";
import type { FieldDef, FormValues } from "@/lib/admin/resources/types";
import { cn } from "@/lib/utils";

const INITIAL: FormState = { status: "idle" };

export function ResourceForm({
  slug,
  id,
  fields,
  initialValues,
  relationLabels,
  ownerUserId,
  submitLabel,
}: {
  slug: string;
  id: string | null;
  fields: FieldDef[];
  initialValues: FormValues;
  /** Anzeigetexte für Verknüpfungsfelder (Feldname → Text). */
  relationLabels: Record<string, string>;
  ownerUserId: string | null;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(saveResource.bind(null, slug, id), INITIAL);
  // Merkt sich, bei welchem Formularstand zuletzt etwas geändert wurde. Liefert
  // die Action einen neuen Stand, gilt das Formular wieder als unverändert.
  const [changedAt, setChangedAt] = useState<FormState | null>(null);
  const dirty = changedAt === state || state.status === "error";
  const markDirty = () => setChangedAt(state);

  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
  }, [state]);

  // Warnung vor dem Verlassen der Seite mit ungespeicherten Änderungen.
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const values = state.status === "error" ? state.values : initialValues;
  const errors = state.status === "error" ? state.fieldErrors : {};
  // Nach einem Fehler die Felder mit den eingegebenen Werten neu aufbauen.
  const formKey = state.status === "error" ? JSON.stringify(state.values) : "initial";

  return (
    <form
      key={formKey}
      action={formAction}
      noValidate
      onChange={() => markDirty()}
      className="space-y-6"
    >
      {state.status === "error" ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {state.message}
        </p>
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2">
        {fields.map((field) => {
          const error = errors[field.name];
          const inputId = `field-${field.name}`;
          const describedBy =
            [error ? `${inputId}-error` : null, field.help ? `${inputId}-help` : null]
              .filter(Boolean)
              .join(" ") || undefined;
          const wide =
            field.wide ??
            ["textarea", "markdown", "lines", "image", "food", "multiselect"].includes(field.type);
          const value = values[field.name];
          const common = {
            id: inputId,
            name: field.name,
            "aria-invalid": error ? true : undefined,
            "aria-describedby": describedBy,
          } as const;

          let control;
          switch (field.type) {
            case "text":
              control = (
                <Input
                  {...common}
                  type="text"
                  defaultValue={typeof value === "string" ? value : ""}
                  maxLength={field.maxLength}
                  placeholder={field.placeholder}
                  required={field.required}
                  className="h-9"
                />
              );
              break;
            case "textarea":
            case "markdown":
              control = (
                <Textarea
                  {...common}
                  defaultValue={typeof value === "string" ? value : ""}
                  rows={field.rows ?? (field.type === "markdown" ? 16 : 4)}
                  required={field.required}
                  className={cn(field.type === "markdown" && "font-mono text-[13px]")}
                />
              );
              break;
            case "number":
              control = (
                <div className="relative">
                  <Input
                    {...common}
                    type="text"
                    inputMode={field.integer ? "numeric" : "decimal"}
                    defaultValue={typeof value === "string" ? value : ""}
                    required={field.required}
                    className={cn("h-9 tabular-nums", field.unit && "pr-12")}
                  />
                  {field.unit ? (
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                      {field.unit}
                    </span>
                  ) : null}
                </div>
              );
              break;
            case "date":
            case "datetime":
              control = (
                <Input
                  {...common}
                  type={field.type === "date" ? "date" : "datetime-local"}
                  defaultValue={typeof value === "string" ? value : ""}
                  required={field.required}
                  className="h-9"
                />
              );
              break;
            case "select":
              control = (
                <NativeSelect
                  {...common}
                  defaultValue={typeof value === "string" ? value : ""}
                  required={field.required}
                >
                  {field.required ? null : <option value="">Keine Angabe</option>}
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </NativeSelect>
              );
              break;
            case "multiselect":
              control = (
                <fieldset aria-describedby={describedBy} className="flex flex-wrap gap-x-5 gap-y-2">
                  <legend className="sr-only">{field.label}</legend>
                  {field.options.map((option) => (
                    <label key={option.value} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        name={field.name}
                        value={option.value}
                        defaultChecked={Array.isArray(value) && value.includes(option.value)}
                        className="size-4 accent-[var(--primary)]"
                      />
                      {option.label}
                    </label>
                  ))}
                </fieldset>
              );
              break;
            case "boolean":
              control = (
                <label className="flex items-center gap-2.5 text-sm">
                  <input
                    {...common}
                    type="checkbox"
                    defaultChecked={value === true}
                    className="size-4 accent-[var(--primary)]"
                  />
                  {field.label}
                </label>
              );
              break;
            case "lines":
              control = (
                <Textarea
                  {...common}
                  defaultValue={Array.isArray(value) ? value.join("\n") : ""}
                  rows={4}
                />
              );
              break;
            case "image":
              control = (
                <ImageField
                  name={field.name}
                  label={field.label}
                  initialId={typeof value === "string" && value ? value : null}
                  onChange={() => markDirty()}
                />
              );
              break;
            case "food":
              control = (
                <FoodPicker
                  name={field.name}
                  label={field.label}
                  initialId={typeof value === "string" && value ? value : null}
                  initialLabel={relationLabels[field.name] ?? null}
                  ownerUserId={ownerUserId}
                  required={field.required}
                  invalid={Boolean(error)}
                  onChange={() => markDirty()}
                />
              );
              break;
          }

          const ownLabel = ["boolean", "image", "food"].includes(field.type);
          return (
            <div key={field.name} className={cn("space-y-1.5", wide && "sm:col-span-2")}>
              {ownLabel ? null : (
                <Label htmlFor={field.type === "multiselect" ? undefined : inputId}>
                  {field.label}
                  {field.required ? (
                    <span className="text-muted-foreground" aria-hidden="true">
                      {" "}
                      *
                    </span>
                  ) : null}
                </Label>
              )}
              {control}
              {field.help ? (
                <p id={`${inputId}-help`} className="text-xs text-muted-foreground">
                  {field.help}
                </p>
              ) : null}
              {error ? (
                <p id={`${inputId}-error`} className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-3 border-t border-border pt-5">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {pending ? "Wird gespeichert" : submitLabel}
        </Button>
        <p className="text-xs text-muted-foreground">* Pflichtfeld</p>
      </div>
    </form>
  );
}
