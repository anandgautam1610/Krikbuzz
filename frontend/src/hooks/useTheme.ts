"use client";

import { useCallback, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "krikbuzz_theme";

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>("light");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const isDark =
        saved === "dark" ||
        (saved === null && document.documentElement.classList.contains("dark"));
      const resolved: ThemeMode = isDark ? "dark" : "light";
      document.documentElement.classList.toggle("dark", isDark);
      document.documentElement.style.colorScheme = resolved;
      setTheme(resolved);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      const isDark = next === "dark";
      document.documentElement.classList.toggle("dark", isDark);
      document.documentElement.style.colorScheme = next;
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage failures
      }
      return next;
    });
  }, []);

  return { theme, toggleTheme };
}
