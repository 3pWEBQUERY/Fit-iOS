"use client";

import { useActionState, useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/admin/resource-actions";

/** Kleines Formular in einer Tabellenzeile; das Ergebnis erscheint als Hinweis. */
export function InlineForm({
  action,
  children,
  className,
  label,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
  label: string;
}) {
  const [state, formAction, pending] = useActionState(
    async (_previous: (ActionResult & { at: number }) | null, formData: FormData) => ({
      ...(await action(formData)),
      at: Date.now(),
    }),
    null,
  );

  useEffect(() => {
    if (!state) return;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
  }, [state]);

  return (
    <form action={formAction} aria-label={label} noValidate>
      <fieldset disabled={pending} className={className}>
        {children}
      </fieldset>
    </form>
  );
}
