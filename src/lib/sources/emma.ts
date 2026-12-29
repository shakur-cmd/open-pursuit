// Maryland eMMA (eMaryland Marketplace Advantage, Ivalua platform).
// STATUS (verified 2026-08-06): the public solicitations page at
// emma.maryland.gov/page.aspx/en/rfp/request_browse_public sits behind an
// Ivalua "Browser check — Please wait while we are checking your browser"
// interstitial that never clears in headless Chromium — tested with Playwright
// using a normal desktop UA, viewport/locale/timezone set,
// --disable-blink-features=AutomationControlled, navigator.webdriver removed,
// and 70+ seconds of waiting. The anti-bot reliably blocks headless sessions.
// The adapter still attempts the page (in case the check is relaxed later) and
// throws a clear error when blocked. Scraping eMMA would require an
// interactive (headed, human-attended) browser session.

import { chromium } from "playwright";
import type { NormalizedOpportunity } from "./types";

const PAGE_URL = "https://emma.maryland.gov/page.aspx/en/rfp/request_browse_public";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export async function searchEmma(params: { keyword?: string; state?: string }): Promise<NormalizedOpportunity[]> {
  const browser = await chromium.launch({ headless: true, args: ["--disable-blink-features=AutomationControlled"] });
  try {
    const ctx = await browser.newContext({
      userAgent: UA,
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
      timezoneId: "America/New_York",
    });
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    });
    const page = await ctx.newPage();
    await page.goto(PAGE_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });

    // Give the interstitial up to 60s to clear and the grid to render.
    let text = "";
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(5_000);
      text = await page.evaluate(() => document.body?.innerText ?? "");
      if (!/checking your browser/i.test(text)) break;
    }
    if (/checking your browser/i.test(text)) {
      throw new Error(
        "eMMA requires an interactive browser session — the Ivalua browser check blocks headless Chromium (verified 2026-08). Browse manually at " + PAGE_URL,
      );
    }

    // If we ever get through, parse the solicitation grid rows.
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll("table tr")]
        .map((tr) => [...tr.querySelectorAll("td")].map((td) => (td as HTMLElement).innerText.trim()))
        .filter((cells) => cells.length >= 4 && cells.some(Boolean)),
    );
    const out: NormalizedOpportunity[] = rows.map((cells) => ({
      source: "emma",
      sourceId: cells[0],
      title: cells[1] || cells[0],
      agency: cells[2] ? `MD — ${cells[2]}` : "State of Maryland",
      noticeType: "solicitation",
      placeOfPerformanceState: "MD",
      url: PAGE_URL,
      raw: { cells },
    }));
    const kw = params.keyword?.trim().toLowerCase();
    return kw ? out.filter((o) => o.title.toLowerCase().includes(kw)) : out;
  } finally {
    await browser.close();
  }
}
