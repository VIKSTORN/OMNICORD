// Google Translate, no API key. The old "gtx" client gets blocked by Google (HTTP 429), "at" and
// "dict-chrome-ex" (fallback) return the same JSON. POST, so long messages have no URL length limit.
const CLIENTS = ["at", "dict-chrome-ex"];

async function google(client: string, text: string, target: string, source: string) {
    const params = `client=${client}&dt=t&dj=1&sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(target)}`;
    const res = await fetch(`https://translate.googleapis.com/translate_a/single?${params}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "q=" + encodeURIComponent(text),
    });
    if (!res.ok) throw new Error(`Google Translate HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.sentences)) throw new Error("Google Translate: bad response");
    return {
        src: String(data.src ?? source),
        text: data.sentences.map((s: any) => s.trans ?? "").join("") as string,
    };
}

export async function translate(text: string, target: string, source = "auto") {
    let error: unknown;
    for (const client of CLIENTS) {
        try { return await google(client, text, target, source); } catch (e) { error = e; }
    }
    throw error;
}

// Keep mentions, channels, custom emojis, links and code untouched.
const PROTECT = /<a?:\w+:\d+>|<@[!&]?\d+>|<#\d+>|<\/[\w -]+:\d+>|https?:\/\/\S+|```[\s\S]*?```|`[^`]*`/g;

export async function translateSafe(text: string, target: string) {
    const kept: string[] = [];
    const masked = text.replace(PROTECT, m => (kept.push(m), ` [[${kept.length - 1}]] `));
    const r = await translate(masked, target);
    r.text = r.text.replace(/\[\[\s*(\d+)\s*\]\]/g, (_: string, i: string) => kept[+i] ?? "").replace(/ {2,}/g, " ").trim();
    return r;
}
