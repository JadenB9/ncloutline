"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { applyTheme, deviceTheme, readTheme, savedTheme, setTheme, THEME_KEY, type Theme } from "@/lib/theme";

// sun/moon button. the icons swap with css off the html attribute rather than
// react state, so the server html and a light-mode first paint already agree.
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setThemeState] = useState<Theme | null>(null);

  useEffect(() => {
    setThemeState(readTheme());

    // nothing saved yet: keep following the device while the tab is open
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onDevice = () => {
      if (savedTheme()) return;
      const next = deviceTheme();
      applyTheme(next);
      setThemeState(next);
    };
    mq.addEventListener("change", onDevice);

    // picked a theme in another tab (or on the j4den.com home page)
    const onStorage = (e: StorageEvent) => {
      if (e.key !== THEME_KEY) return;
      const next = savedTheme() ?? deviceTheme();
      applyTheme(next);
      setThemeState(next);
    };
    window.addEventListener("storage", onStorage);

    return () => {
      mq.removeEventListener("change", onDevice);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  function toggle() {
    const next: Theme = readTheme() === "light" ? "dark" : "light";
    setTheme(next);
    setThemeState(next);
  }

  const label = theme ? `Switch to ${theme === "light" ? "dark" : "light"} theme` : "Switch theme";

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      data-theme-toggle
      className={cn(
        "h-8 w-8 inline-flex items-center justify-center rounded-md text-text-secondary transition-colors hover:text-text-primary hover:bg-bg-elevated",
        className
      )}
    >
      <Sun size={15} className="light:hidden" aria-hidden />
      <Moon size={15} className="hidden light:block" aria-hidden />
    </button>
  );
}
