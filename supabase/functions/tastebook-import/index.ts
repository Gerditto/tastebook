// Tastebook import: MCP-kiszolgáló két csak olvasó eszközzel (receptoldal és receptfotó letöltése).
// A hívó az URL-ben kapott kulccsal azonosítja magát; csak a kulcs SHA-256 lenyomata van a kódban.
import { addresses, isPrivate, parsePage } from "./parse.ts";

const KEY_SHA256 = "444d6d1678c1e8ae70f63fae01af7ac789aeaf79ab385a90be2c7fa4a4c06e60";
const UA = "Mozilla/5.0 (compatible; TastebookImport/1.0)";
const HTML_MAX = 4_000_000, IMAGE_MAX = 4_000_000;

const TOOLS = [
  { name: "import_recipe", title: "Recept beolvasása", description: "Letölt egy nyilvános receptoldalt, és visszaadja a receptet egységes szerkezetben, vagy ha nincs benne gépi adat, az oldal szövegét.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "A receptoldal címe" } }, required: ["url"] }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: "fetch_image", title: "Receptfotó letöltése", description: "Letölt egy nyilvános receptfotót, és base64 formában adja vissza.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "A kép címe" } }, required: ["url"] }, annotations: { readOnlyHint: true, openWorldHint: true } },
];

async function check(url: URL) {
  if (!["http:", "https:"].includes(url.protocol) || url.username || (url.port && !["80", "443"].includes(url.port))) throw new Error("Nem támogatott cím.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isPrivate(host) || !host.includes(".")) throw new Error("Nem nyilvános cím.");
  if (addresses(host)) return;
  const found = (await Promise.all((["A", "AAAA"] as const).map((t) => Deno.resolveDns(host, t).catch(() => [] as string[])))).flat();
  if (found.some(isPrivate)) throw new Error("Nem nyilvános cím.");
}

async function get(raw: string, accept: string, max: number) {
  let url = new URL(raw);
  const signal = AbortSignal.timeout(20_000);
  for (let hop = 0; hop < 6; hop++) {
    await check(url);
    const res = await fetch(url, { redirect: "manual", signal, headers: { "user-agent": UA, accept, "accept-language": "hu,en;q=0.7" } });
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) { await res.body?.cancel(); url = new URL(to, url); continue; }
    if (!res.ok) { await res.body?.cancel(); throw new Error(`Az oldal hibát adott: ${res.status}.`); }
    const parts: Uint8Array[] = []; let size = 0;
    for await (const chunk of res.body!) { size += chunk.length; if (size > max) throw new Error("Túl nagy a letöltendő fájl."); parts.push(chunk); }
    const bytes = new Uint8Array(size); let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.length; }
    return { url, bytes, type: (res.headers.get("content-type") ?? "").toLowerCase() };
  }
  throw new Error("Túl sok átirányítás.");
}

function decode(bytes: Uint8Array, type: string) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 3000));
  const name = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? "utf-8";
  try { return new TextDecoder(name).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

async function run(name: string, args: Record<string, unknown>) {
  const url = String(args?.url ?? "");
  if (name === "import_recipe") {
    const page = await get(url, "text/html,application/xhtml+xml", HTML_MAX);
    if (!/html|xml/.test(page.type)) throw new Error("Ez a cím nem weboldal.");
    return parsePage(decode(page.bytes, page.type), page.url.href);
  }
  if (name === "fetch_image") {
    const img = await get(url, "image/jpeg,image/png,image/webp", IMAGE_MAX);
    const mime = /image\/(jpeg|png|webp|gif)/.exec(img.type)?.[0];
    if (!mime) throw new Error("Ez a cím nem használható kép.");
    let bin = ""; for (let i = 0; i < img.bytes.length; i += 32768) bin += String.fromCharCode(...img.bytes.subarray(i, i + 32768));
    return { mime, data: btoa(bin) };
  }
  throw new Error("Ismeretlen eszköz.");
}

const ORIGIN = "https://gerditto.github.io";
const CORS = { "access-control-allow-origin": ORIGIN, "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST", vary: "Origin" };

// A webhelyről bejelentkezett tag hív, a Claude-csatlakozó pedig a kulccsal.
async function member(auth: string | null) {
  if (!auth?.startsWith("Bearer ")) return false;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/tastebook_allowed`, { method: "POST", headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, authorization: auth, "content-type": "application/json" }, body: "{}" });
  return (await res.text()).trim() === "true" && res.ok;
}

async function allowed(req: Request) {
  if (await member(req.headers.get("authorization"))) return true;
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("") === KEY_SHA256;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (!(await allowed(req))) return json({ error: "not found" }, 404);
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  let msg; try { msg = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  if (msg?.id === undefined) return new Response(null, { status: 202 });
  const ok = (result: unknown) => json({ jsonrpc: "2.0", id: msg.id, result });
  switch (msg.method) {
    case "initialize": return ok({ protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "Tastebook import", version: "1.0.0" } });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call":
      try { return ok({ content: [{ type: "text", text: JSON.stringify(await run(msg.params?.name, msg.params?.arguments ?? {})) }] }); }
      catch (e) { return ok({ isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : "Hiba történt." }] }); }
    default: return json({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
  }
});
