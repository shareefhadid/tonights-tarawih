// Quran Foundation Content API: surah introductions (chapter info) for the night page.
export interface QfEnv {
  QF_CLIENT_ID: string;
  QF_CLIENT_SECRET: string;
  QF_AUTH_BASE: string; // https://oauth2.quran.foundation
  QF_API_BASE: string; // https://apis.quran.foundation
}

let token: { value: Promise<string>; exp: number; born: number; done?: boolean } | null = null; // per isolate; a shared promise avoids parallel token calls

/** `stale` is the token a request just got a 401 with; only that one is replaced, so parallel 401s share one refresh. */
function getToken(env: QfEnv, stale?: Promise<string>): Promise<string> {
  // A pending token older than its 4 s timeout belongs to a cancelled request and will never settle: replace it.
  if (token && token.value !== stale && token.exp > Date.now() && (token.done || Date.now() - token.born < 5000)) return token.value;
  const t: NonNullable<typeof token> = { value: fetchToken(env), exp: Date.now() + 50 * 60 * 1000, born: Date.now() }; // tokens last 1h
  token = t;
  t.value.then(() => { t.done = true; }, () => { if (token === t) token = null; });
  return t.value;
}

async function fetchToken(env: QfEnv): Promise<string> {
  const res = await fetch(`${env.QF_AUTH_BASE}/oauth2/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${btoa(`${env.QF_CLIENT_ID}:${env.QF_CLIENT_SECRET}`)}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials&scope=content.quran.read",
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`QF token ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Bound this request's wait on a shared token, which another (possibly cancelled) request may own. */
const withTimeout = <T>(p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("QF token wait timed out")), 4500))]);

/** GET a Content API path with the cached token; one refresh on an early 401. */
async function qfGet<T>(env: QfEnv, path: string): Promise<T> {
  let stale: Promise<string> | undefined;
  for (const retry of [false, true]) {
    const tok = getToken(env, stale);
    const res = await fetch(`${env.QF_API_BASE}/content/api/v4/${path}`, {
      headers: { "x-auth-token": await withTimeout(tok), "x-client-id": env.QF_CLIENT_ID },
      signal: AbortSignal.timeout(4000),
    });
    if (res.status === 401 && !retry) { stale = tok; continue; }
    if (!res.ok) throw new Error(`QF ${path} ${res.status}`);
    return (await res.json()) as T;
  }
  throw new Error(`QF ${path} 401`);
}

const decode = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;/g, "—").replace(/&hellip;/g, "…").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&ndash;/g, "–").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"); // &amp; last, so "&amp;lt;" stays "&lt;"

/** A surah's introduction (QF chapter info) as plain-text paragraphs; headings become their own short paragraphs. */
// Intros don't change: keep them per isolate, so even a 48-surah night (the most a 1,000-ayah range touches)
// stays inside the Worker subrequest limit after its first load.
// Only resolved values are shared across requests: a request cancelled mid-fetch must not leave a pending promise behind.
const intros = new Map<number, { paras: string[]; source: string }>();
export async function getSurahIntro(env: QfEnv, s: number): Promise<{ paras: string[]; source: string }> {
  const hit = intros.get(s);
  if (hit) return hit;
  const v = await fetchSurahIntro(env, s);
  intros.set(s, v);
  return v;
}
async function fetchSurahIntro(env: QfEnv, s: number): Promise<{ paras: string[]; source: string }> {
  const { chapter_info: ci } = await qfGet<{ chapter_info: { text: string; source: string } }>(env, `chapters/${s}/info`);
  const paras = [...ci.text.matchAll(/<(p|h\d|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((m) => decode(m[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return { paras, source: ci.source };
}

export const _resetToken = () => { token = null; intros.clear(); };
