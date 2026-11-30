"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      aria-label="Zwischen hellem und dunklem Design wechseln"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Sun className="hidden size-[1.15rem] dark:block" aria-hidden="true" />
      <Moon className="size-[1.15rem] dark:hidden" aria-hidden="true" />
    </Button>
  );
}
