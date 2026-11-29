import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

export default function Page() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">{APP_NAME}</h1>
      <p className="text-muted-foreground">{APP_TAGLINE}</p>
    </main>
  );
}
