import type { MetadataRoute } from "next";

function baseUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export default function sitemap(): MetadataRoute.Sitemap {
  const base = baseUrl();
  return [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/datenschutz`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/impressum`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
