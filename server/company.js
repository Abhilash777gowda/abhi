import { load } from 'cheerio';
import { EnvHttpProxyAgent, fetch } from 'undici';

export const origin = 'https://krishiabhidrones.in/';
const agent = new EnvHttpProxyAgent();
const hosts = ['krishiabhidrones.in', 'www.krishiabhidrones.in'];
function official(input, base) {
  try {
    const url = new URL(input, base);
    if (
      url.protocol === 'https:' &&
      hosts.includes(url.hostname) &&
      !url.port &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    /* Ignore malformed links. */
  }
}

export function extract(html, base) {
  const $ = load(html);
  const clean = (str) => str?.replace(/\s+/g, ' ').trim() || '';
  const title = clean($('meta[property="og:title"]').attr('content') || $('title').first().text());
  const description = clean(
    $('meta[name="description"],meta[property="og:description"]').first().attr('content'),
  );
  const links = new Map();
  $('a[href]').each((_, el) => {
    const href = official($(el).attr('href'), base);
    const name = clean($(el).text());
    if (href && href !== base && name && name.length < 55 && !links.has(href)) links.set(href, name);
  });
  $('style,script,noscript,nav,form,footer,header,svg').remove();
  const sections = new Set();
  if (description) sections.add(description.slice(0, 600));
  $('h1,h2,h3,p').each((_, el) => {
    const line = clean($(el).text());
    if (line.length > 5 && line.length < 1000 && line !== title) sections.add(line);
  });
  if (!sections.size && !links.size) throw Error('No public text found');
  return {
    title: title.slice(0, 150),
    sections: [...sections].slice(0, 15),
    links: [...links].slice(0, 12).map(([href, name]) => ({ href, name })),
  };
}

async function download() {
  let url = origin;
  const signal = AbortSignal.timeout(9000);
  for (let i = 0; i < 4; i++) {
    const res = await fetch(url, {
      dispatcher: agent,
      signal,
      redirect: 'manual',
      headers: { accept: 'text/html' },
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      const next = official(res.headers.get('location') || '', url);
      if (!next) break;
      url = next;
      continue;
    }
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) {
      await res.body?.cancel();
      throw Error('Website response ' + res.status);
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of res.body) {
      length += chunk.length;
      if (length > 3000000) throw Error('Page too large');
      chunks.push(chunk);
    }
    return extract(Buffer.concat(chunks).toString(), url);
  }
  throw Error('Unexpected website redirect');
}

export function companyHandler(db) {
  let pending;
  let retryAfter = 0;
  return async (req, res) => {
    const row = db.prepare('SELECT * FROM website WHERE id=1').get();
    const cached = row ? { ...JSON.parse(row.content), updated: row.updated } : null;
    if (cached && Date.now() - row.updated < 3600000 && req.query.refresh !== '1')
      return res.json(cached);
    if (Date.now() >= retryAfter) {
      try {
        pending ??= download().finally(() => {
          pending = undefined;
        });
        const content = await pending;
        const updated = Date.now();
        db.prepare('INSERT OR REPLACE INTO website VALUES (1,?,?)').run(
          JSON.stringify(content),
          updated,
        );
        return res.json({ ...content, updated });
      } catch (error) {
        console.warn('Company site unavailable:', error.cause?.message || error.message);
        retryAfter = Date.now() + 15000;
      }
    }
    res.json({ ...cached, unavailable: true });
  };
}
