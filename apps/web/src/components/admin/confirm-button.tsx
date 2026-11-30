"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/admin/resource-actions";

type ButtonVariant = "default" | "outline" | "ghost" | "destructive" | "secondary";

/**
 * Schaltfläche, die eine Server Action ausführt. Mit `confirm` erscheint
 * vorher eine Rückfrage. Das Ergebnis wird als Hinweis eingeblendet.
 */
export function ActionButton({
  action,
  children,
  confirm,
  variant = "outline",
  size = "sm",
  redirectTo,
}: {
  action: () => Promise<ActionResult>;
  children: ReactNode;
  confirm?: { title: string; description: string; confirmLabel: string };
  variant?: ButtonVariant;
  size?: "sm" | "default" | "lg";
  /** Nach Erfolg dorthin wechseln (z. B. zurück zur Liste). */
  redirectTo?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = () => {
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          toast.success(result.message);
          setOpen(false);
          if (redirectTo) router.push(redirectTo);
          else router.refresh();
        } else {
          toast.error(result.message);
        }
      } catch {
        toast.error("Die Aktion ist fehlgeschlagen. Bitte versuche es erneut.");
      }
    });
  };

  if (!confirm) {
    return (
      <Button type="button" variant={variant} size={size} disabled={pending} onClick={run}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {children}
      </Button>
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant={variant} size={size}>
          {children}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
          <AlertDialogDescription>{confirm.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={pending} onClick={run}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {confirm.confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
