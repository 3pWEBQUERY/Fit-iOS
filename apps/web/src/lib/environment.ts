/**
 * In welcher Umgebung läuft dieser Dienst? Railway setzt
 * `RAILWAY_ENVIRONMENT_NAME` selbst; lokal fehlt die Variable.
 * `production` und `staging` haben getrennte Datenbanken.
 */
export type DeploymentEnvironment = { name: string; label: string; isProduction: boolean };

export function deploymentEnvironment(): DeploymentEnvironment {
  const name = process.env.RAILWAY_ENVIRONMENT_NAME?.trim().toLowerCase() || "local";
  if (name === "production") return { name, label: "Produktion", isProduction: true };
  if (name === "staging") return { name, label: "Staging · Testdaten", isProduction: false };
  if (name === "local") return { name, label: "Lokal", isProduction: false };
  return { name, label: name, isProduction: false };
}
