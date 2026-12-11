// Language: English or European Portuguese.
// Order: ?lang=pt|en in the link (remembered), then a choice made with the EN/PT switch (remembered),
// then the browser's language list: any Portuguese entry (pt, pt-PT, pt-BR) picks Portuguese.
export type Lang = "en" | "pt";
const KEY = "kristin-lang";

function detect(): Lang {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "pt" || q === "en") { try { localStorage.setItem(KEY, q); } catch { /* private mode */ } return q; }
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  if (saved === "pt" || saved === "en") return saved;
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language];
  return prefs.some((l) => l?.toLowerCase().startsWith("pt")) ? "pt" : "en";
}

export const LANG: Lang = detect();
export const PT = LANG === "pt";
/** Number and date locale for toLocaleString. */
export const LOCALE = PT ? "pt-PT" : "en-GB";

/** The text in the current language: tr("English", "Português"). */
export function tr(en: string, pt: string): string { return PT ? pt : en; }

/** Format a number in the current language (pt-PT: 5463, 14 803). */
export function num(v: number): string { return Math.round(v).toLocaleString(LOCALE); }

/** Switch language: remember it and reload, without a ?lang= in the address so the choice is the one that sticks. */
export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* private mode */ }
  const u = new URL(location.href); u.searchParams.delete("lang");
  location.replace(u.toString());
}

/** Static page text: elements carry their Portuguese in data-pt (HTML allowed), and data-pt-title / data-pt-label for attributes. */
export function translateStatic() {
  document.documentElement.lang = PT ? "pt-PT" : "en";
  if (!PT) return;
  document.title = "Kristin · Tempestade e cheias no centro de Portugal, jan–abr 2026";
  document.querySelectorAll<HTMLElement>("[data-pt]").forEach((el) => { el.innerHTML = el.dataset.pt!; });
  document.querySelectorAll<HTMLElement>("[data-pt-label]").forEach((el) => el.setAttribute("aria-label", el.dataset.ptLabel!));
}
