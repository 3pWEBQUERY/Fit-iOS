"use client";

import Link from "next/link";
import { useActionState } from "react";
import { CircleCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { joinWaitlist, type WaitlistState } from "@/lib/site/waitlist-action";

const INITIAL: WaitlistState = { status: "idle" };

export function WaitlistForm() {
  const [state, formAction, pending] = useActionState(joinWaitlist, INITIAL);

  if (state.status === "success") {
    return (
      <div
        role="status"
        className="flex items-start gap-3 rounded-2xl border border-border bg-card p-5 text-left"
      >
        <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
        <div>
          <p className="font-medium">Du stehst auf der Warteliste.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Wir melden uns genau einmal: sobald die App im App Store verfügbar ist.
          </p>
        </div>
      </div>
    );
  }

  const errors = state.status === "error" ? state.fieldErrors : undefined;
  const values = state.status === "error" ? state.values : undefined;

  return (
    <form action={formAction} noValidate className="space-y-4 text-left">
      <div className="space-y-2">
        <Label htmlFor="waitlist-email">E-Mail-Adresse</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="waitlist-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            placeholder="name@beispiel.ch"
            defaultValue={values?.email}
            aria-invalid={errors?.email ? true : undefined}
            aria-describedby={errors?.email ? "waitlist-email-error" : undefined}
            className="h-11 flex-1 rounded-xl text-base"
          />
          <Button type="submit" disabled={pending} className="h-11 rounded-xl px-5 text-base">
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {pending ? "Wird eingetragen" : "Auf die Warteliste"}
          </Button>
        </div>
        {errors?.email ? (
          <p id="waitlist-email-error" className="text-sm text-destructive">
            {errors.email}
          </p>
        ) : null}
      </div>

      {/* Honeypot gegen automatische Einträge */}
      <div className="hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="space-y-1.5">
        <label className="flex items-start gap-3 text-sm leading-relaxed text-muted-foreground">
          <input
            type="checkbox"
            name="consent"
            required
            defaultChecked={values?.consent}
            aria-invalid={errors?.consent ? true : undefined}
            aria-describedby={errors?.consent ? "waitlist-consent-error" : undefined}
            className="mt-1 size-4 shrink-0 rounded border-input accent-[var(--primary)]"
          />
          <span>
            Ich bin einverstanden, dass meine E-Mail-Adresse gespeichert wird, um mich einmalig über
            den Start der App zu informieren. Details stehen in der{" "}
            <Link href="/datenschutz" className="text-foreground underline underline-offset-4">
              Datenschutzerklärung
            </Link>
            .
          </span>
        </label>
        {errors?.consent ? (
          <p id="waitlist-consent-error" className="text-sm text-destructive">
            {errors.consent}
          </p>
        ) : null}
      </div>

      <p role="alert" aria-live="polite" className="min-h-5 text-sm text-destructive">
        {state.status === "error" && !errors?.email && !errors?.consent ? state.message : ""}
      </p>
    </form>
  );
}
