// light/dark theme, on the j4den.com contract: <html data-theme="light"> marks
// light, dark is the default with no attribute, and the choice lives in
// localStorage.theme so it carries across the whole site. app/layout.tsx has
// the matching pre-paint script.

export type Theme = "light" | "dark";

export const THEME_KEY = "theme";

// what the browser chrome is tinted with (the <meta name="theme-color"> tags)
export const THEME_COLOR: Record<Theme, string> = {
  dark: "#0C0D11",
  light: "#EEF0F4",
};

export function readTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

export function savedTheme(): Theme | null {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    // private windows refuse localStorage; nothing saved then
    return null;
  }
}

// which theme applies when nothing has been chosen: the device's
export function deviceTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyTheme(theme: Theme) {
  if (theme === "light") {
    document.documentElement.setAttribute("data-theme", "light");
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
  // the browser bar follows the page, not the device, when the two disagree
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute("content", THEME_COLOR[theme]);
  });
}

export function setTheme(theme: Theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // still applied for this page
  }
}
