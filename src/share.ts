// Native share sheet wrapper for community-challenge deep links.
//
// Web Share API works inside iOS WKWebView and any modern Safari /
// Chrome on mobile. On desktop browsers (where navigator.share isn't
// implemented) we fall back to copying the URL to the clipboard so
// the player still gets *something* shareable.

const SITE_BASE = "https://hexrain.xyz";

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export function challengeShareUrl(recordName: string): string {
  // Query-param shape works with GH Pages' static hosting today (no
  // SPA fallback needed). Universal Links / path-based routes
  // (/c/{recordName}) would be a follow-up — see notes in CLAUDE.md.
  return `${SITE_BASE}/?challenge=${encodeURIComponent(recordName)}`;
}

export async function shareChallenge(name: string, recordName: string): Promise<ShareOutcome> {
  const url = challengeShareUrl(recordName);
  const text = `Check out this Hex Rain challenge: ${name}`;
  return shareData({ title: name, text, url }, url);
}

export function dailyShareUrl(day: string): string {
  return `${SITE_BASE}/?daily=${encodeURIComponent(day)}`;
}

export interface DailyShare {
  day: string;
  /** "Tue 15 Dec" */
  dayLabel: string;
  name: string;
  score: number;
  /** 0..3; only meaningful when completed. */
  stars: number;
  completed: boolean;
  /** 0-100 reached, shown when the run did not finish. */
  pct: number;
}

/** The text of a shared daily result. No spoilers to give away — the
 *  rain is the same for everyone — so it carries the score outright. */
export function dailyShareText(r: DailyShare): string {
  const result = r.completed
    ? `${"★".repeat(r.stars)}${"☆".repeat(3 - r.stars)} · ${r.score} pts`
    : `${r.pct}% · ${r.score} pts`;
  return `Hex Rain daily · ${r.dayLabel}\n${r.name} — ${result}`;
}

export async function shareDailyResult(r: DailyShare): Promise<ShareOutcome> {
  return shareData({ title: `Hex Rain daily · ${r.dayLabel}`, text: dailyShareText(r), url: dailyShareUrl(r.day) });
}

// `clip` is what lands on the clipboard when there is no share sheet.
// A result defaults to message + link, so a pasted one still says what
// it is; a bare challenge link stays a bare link.
async function shareData(
  data: { title: string; text: string; url: string },
  clip = `${data.text}\n${data.url}`,
): Promise<ShareOutcome> {
  const { url } = data;
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(data);
      return "shared";
    } catch (err) {
      // User cancellation throws AbortError. Anything else is a real
      // failure — fall through to clipboard so the URL is at least
      // recoverable.
      if ((err as Error).name === "AbortError") return "cancelled";
    }
  }
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(clip);
      return "copied";
    } catch {
      /* fall through */
    }
  }
  // Final fallback: prompt() at least lets the user copy by hand.
  if (typeof window !== "undefined" && typeof window.prompt === "function") {
    window.prompt("Copy this link:", url);
    return "copied";
  }
  return "failed";
}
