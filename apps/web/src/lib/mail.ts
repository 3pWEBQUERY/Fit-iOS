import { env } from "@/lib/env";

export type Mail = { to: string; subject: string; text: string };

/** `true`, wenn der E-Mail-Versand eingerichtet ist (RESEND_API_KEY und MAIL_FROM). */
export function isMailConfigured(): boolean {
  const config = env();
  return Boolean(config.RESEND_API_KEY && config.MAIL_FROM);
}

/**
 * Versand über die HTTPS-API von Resend. Railway sperrt ausgehendes SMTP
 * unterhalb des Pro-Plans, darum kein SMTP.
 * Als Objekt exportiert, damit Tests den Versand ersetzen können.
 */
export const mailer = {
  async send(mail: Mail): Promise<void> {
    const config = env();
    if (!config.RESEND_API_KEY || !config.MAIL_FROM) {
      throw new Error("E-Mail-Versand ist nicht eingerichtet.");
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.MAIL_FROM,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`E-Mail-Versand fehlgeschlagen (${response.status}): ${detail}`);
    }
  },
};
