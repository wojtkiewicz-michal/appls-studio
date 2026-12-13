// Applies the Studio theme (light by default) and follows changes made in another window.
import "./theme.css";
export type Theme = "light" | "dark";
export const getTheme = (): Theme => (localStorage.getItem("studio.theme") === "dark" ? "dark" : "light");
export function applyTheme(t: Theme = getTheme()) {
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t === "dark" ? "#141413" : "#FFFFFF");
}
export function setTheme(t: Theme) { localStorage.setItem("studio.theme", t); applyTheme(t); }
applyTheme();
window.addEventListener("storage", (e) => { if (e.key === "studio.theme") applyTheme(); });
