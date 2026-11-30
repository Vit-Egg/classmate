/**
 * Bezpečné odchozí HTTPS požadavky na adresy zadané uživatelem (osobní kalendář, Bakaláři, ...).
 *
 * Běžný `fetch` přeloží jméno na IP znovu při otevření spojení, takže kontrola provedená dřív (DNS rebinding) ničemu nepomůže.
 * Tady se jméno přeloží jednou, všechny nalezené adresy se zkontrolují a spojení se připne právě na ověřenou adresu.
 * TLS dál ověřuje jméno hostitele (SNI a certifikát), jen se nehledá znovu v DNS. Přesměrování se nesleduje samo:
 * volající dostane odpověď 3xx a každý další krok znovu projde stejnou kontrolou.
 */
import https from "node:https";
import { lookup } from "node:dns/promises";
import { internalHost } from "./net";

export class UnsafeTargetError extends Error {}

/** Je přeložená adresa veřejná (globální unicast)? Přijímá IPv4 i IPv6, mapované IPv4 v IPv6 se posuzují jako IPv4. */
export function publicIp(address: string): boolean {
  const a = address.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return publicIp(mapped[1]);
  if (a.includes(":")) {
    const first = parseInt(a.split(":")[0] || "0", 16);
    // jen globální unicast 2000::/3 bez dokumentačního rozsahu a převodních mechanismů (6to4, Teredo)
    return first >= 0x2000 && first <= 0x3fff && !a.startsWith("2001:db8") && !a.startsWith("2002:") && !a.startsWith("2001:0:") && !a.startsWith("2001::");
  }
  return !internalHost(a);
}

export type PinnedInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | URLSearchParams | null;
  timeoutMs?: number;
  /** Největší povolená odpověď; po překročení se spojení přeruší. */
  maxBytes?: number;
};

const NO_BODY = new Set([101, 204, 205, 304]);

/** Přeloží jméno, ověří všechny adresy a vrátí první veřejnou (IPv4 přednostně). */
export async function resolvePublic(hostname: string): Promise<{ address: string; family: number }> {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addrs = await lookup(host, { all: true, verbatim: true }).catch(() => []);
  if (!addrs.length) throw new UnsafeTargetError("Server se nepodařilo najít.");
  if (addrs.some((a) => !publicIp(a.address))) throw new UnsafeTargetError("Adresa musí mířit na veřejný server.");
  return [...addrs].sort((x, y) => x.family - y.family)[0];
}

/**
 * Jedno HTTPS volání bez sledování přesměrování a s připnutou IP. Vrací běžnou `Response` (včetně 3xx).
 * Jiné protokoly než https se odmítají (v lokálním vývoji projde `http://localhost` přes běžný fetch).
 */
export async function pinnedFetch(rawUrl: string, init: PinnedInit = {}): Promise<Response> {
  const url = new URL(rawUrl);
  if (process.env.NODE_ENV !== "production" && url.protocol === "http:" && url.hostname === "localhost") {
    return fetch(rawUrl, { method: init.method, headers: init.headers, body: init.body ?? undefined, redirect: "manual", signal: AbortSignal.timeout(init.timeoutMs ?? 15_000), cache: "no-store" });
  }
  if (url.protocol !== "https:") throw new UnsafeTargetError("Povolené je jen https.");
  if (url.username || url.password) throw new UnsafeTargetError("Adresa nesmí obsahovat jméno ani heslo.");
  if (internalHost(url.hostname)) throw new UnsafeTargetError("Adresa musí mířit na veřejný server.");
  const target = await resolvePublic(url.hostname);
  const body = init.body == null ? undefined : typeof init.body === "string" ? init.body : init.body.toString();
  const maxBytes = init.maxBytes ?? 20 * 1024 * 1024;
  const timeoutMs = init.timeoutMs ?? 15_000;

  return new Promise<Response>((resolve, reject) => {
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn();
    };
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (body !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === "content-length")) headers["Content-Length"] = String(Buffer.byteLength(body));
    const req = https.request(
      {
        protocol: "https:",
        host: url.hostname.replace(/^\[|\]$/g, ""),
        servername: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || 443,
        path: url.pathname + url.search,
        method: init.method ?? "GET",
        headers,
        // jméno už je přeložené a ověřené, spojení jde na stejnou adresu
        lookup: ((_h: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) => (opts && opts.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family))) as never,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            finish(() => reject(new UnsafeTargetError("Odpověď je moc velká.")));
            req.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on("end", () =>
          finish(() => {
            const h = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              if (Array.isArray(v)) v.forEach((x) => h.append(k, x));
              else if (v !== undefined) h.set(k, v);
            }
            const status = res.statusCode ?? 502;
            resolve(new Response(NO_BODY.has(status) ? null : new Uint8Array(Buffer.concat(chunks)), { status, statusText: res.statusMessage, headers: h }));
          }),
        );
        res.on("error", (e) => finish(() => reject(e)));
      },
    );
    const timer = setTimeout(() => {
      finish(() => reject(new Error("Časový limit vypršel.")));
      req.destroy();
    }, timeoutMs);
    req.on("error", (e) => finish(() => reject(e)));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** Stejný původ (schéma, hostitel, port)? */
export const sameOrigin = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

/** Stejná „registrovaná“ doména (poslední dvě jména, např. skola.cz): povolí www. a bakalari. poddomény téže školy, ne cizí web. */
export const sameSite = (a: string, b: string) => {
  try {
    const last2 = (h: string) => h.toLowerCase().split(".").slice(-2).join(".");
    return last2(new URL(a).hostname) === last2(new URL(b).hostname);
  } catch {
    return false;
  }
};

/**
 * GET s přesměrováním: každý krok projde kontrolou. `follow` rozhodne o každém dalším cíli (u požadavků s tajemstvím jen stejný původ).
 */
export async function pinnedGet(rawUrl: string, init: PinnedInit & { maxRedirects?: number; follow?: (from: string, to: string) => boolean } = {}): Promise<Response> {
  let current = rawUrl;
  const max = init.maxRedirects ?? 4;
  for (let hop = 0; ; hop++) {
    const res = await pinnedFetch(current, { ...init, method: "GET", body: undefined });
    const loc = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !loc) return res;
    if (hop >= max) throw new UnsafeTargetError("Příliš mnoho přesměrování.");
    const next = new URL(loc, current).toString();
    if (init.follow && !init.follow(current, next)) throw new UnsafeTargetError("Přesměrování na nepovolenou adresu.");
    current = next;
  }
}
