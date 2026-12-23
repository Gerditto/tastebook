// Receptoldal feldolgozása: schema.org/Recipe adat (JSON-LD), ennek hiányában az oldal szövege.
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", frac12: "½", frac14: "¼", frac34: "¾", deg: "°",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", ouml: "ö", uacute: "ú", uuml: "ü", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Ouml: "Ö", Uacute: "Ú", Uuml: "Ü", hellip: "…", rdquo: "”", bdquo: "„" };
const entities = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
  if (e[0] !== "#") return NAMED[e] ?? all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
});
const text = (v: unknown) => entities(entities(String(v ?? "")).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
// deno-lint-ignore no-explicit-any
type Any = any;
const arr = (v: Any): Any[] => v == null ? [] : Array.isArray(v) ? v : [v];

export const minutes = (v: unknown) => {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+)S)?)?/i.exec(String(v ?? "").trim());
  return m ? Math.round(+(m[1] ?? 0) * 1440 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0)) : 0;
};

function findRecipe(node: Any, depth = 0): Any {
  if (!node || typeof node !== "object" || depth > 6) return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findRecipe(n, depth + 1); if (r) return r; } return null; }
  if (arr(node["@type"]).some((t) => /(^|\/)Recipe$/.test(String(t)))) return node;
  for (const k of ["@graph", "mainEntity", "mainEntityOfPage", "itemListElement", "item"]) { const r = findRecipe(node[k], depth + 1); if (r) return r; }
  return null;
}

function steps(v: Any, depth = 0): string[] {
  if (depth > 4) return [];
  if (typeof v === "string") {
    const parts = entities(v).split(/<\/(?:p|li|div)>|<br\s*\/?>|\r?\n+/i).map(text).filter(Boolean);
    return parts.map((s) => s.replace(/^\d{1,2}\s*[.)]\s+/, "")).filter(Boolean);
  }
  return arr(v).flatMap((s) => typeof s === "string" ? steps(s, depth + 1) : s?.itemListElement ? steps(s.itemListElement, depth + 1) : steps(String(s?.text ?? s?.name ?? ""), depth + 1));
}

const imageUrl = (v: Any): string => { for (const i of arr(v)) { const u = typeof i === "string" ? i : i?.url ?? i?.contentUrl; if (typeof u === "string" && u) return entities(u); if (Array.isArray(u) && u[0]) return String(u[0]); } return ""; };
const meta = (html: string, name: string) => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) if (new RegExp(`(?:property|name)=["']${name}["']`, "i").test(tag)) return entities(/content=(["'])([\s\S]*?)\1/i.exec(tag)?.[2] ?? "").trim();
  return "";
};

export function parsePage(html: string, href: string) {
  let found: Any = null;
  for (const m of html.matchAll(/<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = m[1].replace(/^\s*(?:<!--|\/\/<!\[CDATA\[)|(?:-->|\/\/\]\]>)\s*$/g, "").trim();
    for (const s of [raw, raw.replace(/[\u0000-\u001f]+/g, " ")]) { try { found = findRecipe(JSON.parse(s)); break; } catch { /* a következő alak jön */ } }
    if (found) break;
  }
  const host = new URL(href).hostname.replace(/^www\./, "");
  const abs = (u: string) => { try { return u ? new URL(u, href).href : ""; } catch { return ""; } };
  const out: Any = { site: text(meta(html, "og:site_name")) || host, image: abs(imageUrl(found?.image) || meta(html, "og:image")), recipe: null, text: "" };
  if (found) {
    const prep = minutes(found.prepTime), cook = minutes(found.cookTime), total = minutes(found.totalTime);
    const words = (v: Any) => [...new Set(arr(v).flatMap((x) => text(x).split(",")).map((x) => x.trim()).filter((x) => x && x.length < 40))];
    out.recipe = {
      title: text(found.name) || text(meta(html, "og:title")), desc: text(found.description),
      servings: +(/\d+/.exec(arr(found.recipeYield).map(text).join(" "))?.[0] ?? 0), prep, cook: cook || (prep && total > prep ? total - prep : 0), total,
      ings: arr(found.recipeIngredient ?? found.ingredients).map(text).filter(Boolean), steps: steps(found.recipeInstructions),
      cats: words(found.recipeCategory).slice(0, 3), tags: words(found.keywords).slice(0, 6),
    };
  }
  if (!out.recipe?.ings.length || !out.recipe?.steps.length) {
    const body = html.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<(?:br|\/p|\/li|\/div|\/h\d|\/tr)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " ");
    const plain = entities(body).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
    out.text = (text(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]) + "\n" + plain).slice(0, 38000);
  }
  return out;
}

export const addresses = (h: string) => /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":");
export function isPrivate(host: string) {
  const h = host.toLowerCase().replace(/^::ffff:/, "");
  if (/(^|\.)(localhost|local|internal|lan|home|arpa)$/.test(h)) return true;
  if (h.includes(":")) return !/^[23]/.test(h);
  const p = h.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 || a === 100 && b >= 64 && b < 128 || a === 169 && b === 254 || a === 172 && b >= 16 && b < 32 || a === 192 && (b === 168 || b === 0) || a === 198 && (b === 18 || b === 19);
}
