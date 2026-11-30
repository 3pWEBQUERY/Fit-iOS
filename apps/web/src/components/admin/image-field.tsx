"use client";

import { useRef, useState } from "react";
import { ImageOff, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminConfirmUpload, adminPresignUpload } from "@/lib/admin/upload-actions";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/heic"];
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Bild hochladen, ersetzen oder entfernen. Der Upload geht direkt in den
 * privaten Bucket (presigned PUT) und wird danach bestätigt. Gespeichert wird
 * die Zuordnung erst mit dem Formular.
 */
export function ImageField({
  name,
  label,
  initialId,
  onChange,
}: {
  name: string;
  label: string;
  initialId: string | null;
  onChange?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mediaId, setMediaId] = useState<string | null>(initialId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [previewFailed, setPreviewFailed] = useState(false);

  async function upload(file: File) {
    setError(null);
    if (!ACCEPTED.includes(file.type)) {
      setError("Erlaubt sind nur JPEG, PNG, WebP und HEIC.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Das Bild darf höchstens 10 MB gross sein.");
      return;
    }
    setBusy(true);
    setStatus("Bild wird hochgeladen");
    try {
      const ticket = await adminPresignUpload({ contentType: file.type, sizeBytes: file.size });
      if (!ticket.ok) {
        setError(ticket.message);
        return;
      }
      const response = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: ticket.headers,
        body: file,
      });
      if (!response.ok) {
        setError("Der Upload wurde vom Speicher abgelehnt. Bitte versuche es erneut.");
        return;
      }
      const confirmed = await adminConfirmUpload(ticket.mediaId);
      if (!confirmed.ok) {
        setError(confirmed.message);
        return;
      }
      setPreviewFailed(false);
      setMediaId(confirmed.mediaId);
      setStatus("Bild hochgeladen. Mit «Speichern» wird es übernommen.");
      onChange?.();
    } catch {
      setError("Der Upload ist fehlgeschlagen. Prüfe die Verbindung und versuche es erneut.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <input type="hidden" name={name} value={mediaId ?? ""} />
      <div className="flex flex-wrap items-start gap-4">
        <div className="grid size-32 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-muted">
          {mediaId && !previewFailed ? (
            // Die Route leitet auf eine kurzlebige signierte URL um; next/image passt hier nicht.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/media/${mediaId}`}
              alt={`Aktuelles Bild: ${label}`}
              className="size-full object-cover"
              onError={() => setPreviewFailed(true)}
            />
          ) : (
            <span className="flex flex-col items-center gap-1 px-2 text-center text-xs text-muted-foreground">
              <ImageOff className="size-5" aria-hidden="true" />
              {mediaId ? "Keine Vorschau für dieses Format" : "Kein Bild"}
            </span>
          )}
        </div>
        <div className="space-y-2">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED.join(",")}
            className="sr-only"
            aria-label={`${label} auswählen`}
            data-testid={`image-input-${name}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {busy ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Upload aria-hidden="true" />
              )}
              {mediaId ? "Bild ersetzen" : "Bild hochladen"}
            </Button>
            {mediaId ? (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setMediaId(null);
                  setStatus("Bild entfernt. Mit «Speichern» wird es gelöscht.");
                  onChange?.();
                }}
              >
                <Trash2 aria-hidden="true" />
                Bild entfernen
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">JPEG, PNG, WebP oder HEIC, höchstens 10 MB.</p>
          <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
            {status}
          </p>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
