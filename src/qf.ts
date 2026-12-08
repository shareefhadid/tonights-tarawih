// Quran Foundation Content API: just the two ayahs a night page shows.
export interface QfEnv {
  QF_CLIENT_ID: string;
  QF_CLIENT_SECRET: string;
  QF_AUTH_BASE: string; // https://oauth2.quran.foundation
  QF_API_BASE: string; // https://apis.quran.foundation
  QF_TRANSLATION_ID: string;
}
export type Ayah = { key: string; arabic: string; translation: string };

let token: { value: Promise<string>; exp: number } | null = null; // per isolate; a shared promise avoids parallel token calls

function getToken(env: QfEnv, force = false): Promise<string> {
  if (!force && token && token.exp > Date.now()) return token.value;
  const t = { value: fetchToken(env), exp: Date.now() + 50 * 60 * 1000 }; // tokens last 1h
  token = t;
  t.value.catch(() => { if (token === t) token = null; });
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
  });
  if (!res.ok) throw new Error(`QF token ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Drop footnote <sup>…</sup> elements entirely, then any other tags; result is plain text. */
export function plainTranslation(html: string): string {
  return html
    .replace(/<sup\b[^>]*>.*?<\/sup>/gis, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function getAyah(env: QfEnv, key: string): Promise<Ayah> {
  const url = `${env.QF_API_BASE}/content/api/v4/verses/by_key/${key}?fields=text_uthmani&translations=${env.QF_TRANSLATION_ID}&words=false`;
  for (const force of [false, true]) {
    const res = await fetch(url, {
      headers: { "x-auth-token": await getToken(env, force), "x-client-id": env.QF_CLIENT_ID },
      signal: AbortSignal.timeout(4000),
    });
    if (res.status === 401 && !force) continue; // token expired early: refetch once
    if (!res.ok) throw new Error(`QF verse ${res.status}`);
    const { verse } = (await res.json()) as { verse: { text_uthmani: string; translations?: { text: string }[] } };
    return { key, arabic: verse.text_uthmani, translation: plainTranslation(verse.translations?.[0]?.text ?? "") };
  }
  throw new Error("QF verse 401");
}

export const _resetToken = () => (token = null);
