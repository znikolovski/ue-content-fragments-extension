/*
 * <license header>
 * Finds pages and content fragments that reference a given content fragment (incoming references).
 * Uses Query Builder only. OpenAPI (/cf/fragments/referencedBy) commented out for now.
 */

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

function extractAemBaseUrl(val) {
  if (!val || typeof val !== 'string') return '';
  const s = val.trim();
  const m = s.match(/https?:\/\/[^\s]+/);
  if (m) return m[0].replace(/\/+$/, '');
  const withoutPrefix = s.replace(/^(aem|xwalk|link):/i, '').trim();
  if (withoutPrefix.startsWith('http')) return withoutPrefix.replace(/\/+$/, '');
  return withoutPrefix ? `https://${withoutPrefix}` : '';
}

function toCanonicalPath(path) {
  if (!path || typeof path !== 'string') return '';
  let p = path.replace(/^\/+/, '').replace(/\/+$/, '');
  if (p.includes('/jcr:content')) p = p.split('/jcr:content')[0];
  return p ? `/${p}` : '';
}

function mapReferrerType(apiType) {
  if (!apiType) return 'unknown';
  const t = String(apiType).toLowerCase();
  if (t === 'page') return 'page';
  if (t === 'content-fragment') return 'content_fragment';
  if (t === 'experience-fragment') return 'experience_fragment';
  return 'unknown';
}

function getReferrerTypeFromPath(path) {
  if (!path) return 'unknown';
  if (path.startsWith('/content/sites/')) return 'page';
  if (path.startsWith('/content/dam/')) return 'content_fragment';
  if (path.startsWith('/content/experience-fragments/')) return 'experience_fragment';
  return 'unknown';
}

function getOwningPath(hitPath) {
  if (!hitPath || typeof hitPath !== 'string') return '';
  const p = hitPath.replace(/\/+$/, '');
  const jcrIdx = p.indexOf('/jcr:content');
  if (jcrIdx > 0) return p.slice(0, jcrIdx);
  return p;
}

/** Derive query path from fragment: /content/dam/securbank/... → /content/securbank */
function getQueryPath(canonicalPath) {
  const m = canonicalPath.match(/^\/content\/dam\/([^/]+)/);
  return m ? `/content/${m[1]}` : '/content';
}

/**
 * Query Builder search (matches user's working query):
 * path=/content/securbank, offerpath like %/content/dam/...%, depth=3
 */
async function fetchReferrersViaQueryBuilder(baseUrl, canonicalPath, token) {
  const likeValue = `%${canonicalPath}%`;
  const queryPath = getQueryPath(canonicalPath);
  const params = new URLSearchParams({
    path: queryPath,
    'group.p.or': 'true',
    'group.1_property': 'offerpath',
    'group.1_property.value': likeValue,
    'group.1_property.operation': 'like',
    'group.1_property.depth': '3',
    'p.limit': '50',
    'p.guessTotal': '50',
    'p.hits': 'selective',
    'p.properties': 'path',
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let res;
  try {
    res = await fetch(`${baseUrl}/bin/querybuilder.json?${params}`, {
      method: 'GET',
      headers: { Accept: 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) return null;
  const json = await res.json();
  const hits = json.hits || [];
  const seen = new Set();
  const referrers = [];

  for (const hit of hits) {
    const hitPath = hit.path || hit['jcr:path'] || '';
    const owning = getOwningPath(hitPath);
    if (!owning || seen.has(owning) || owning === canonicalPath || owning.startsWith(canonicalPath + '/'))
      continue;
    seen.add(owning);
    referrers.push({
      path: owning,
      type: getReferrerTypeFromPath(owning),
      title: owning.split('/').filter(Boolean).pop() || owning,
    });
  }
  return referrers;
}

async function main(inputParams) {
  const { fragment_path, aem_host, token } = inputParams;
  if (!fragment_path || !aem_host) {
    return { statusCode: 400, headers: HEADERS, body: { referrers: [], error: 'fragment_path and aem_host required' } };
  }

  const baseUrl = extractAemBaseUrl(aem_host);
  if (!baseUrl || !baseUrl.startsWith('http')) {
    return {
      statusCode: 200,
      headers: HEADERS,
      body: { referrers: [], error: 'Invalid aem_host: could not extract base URL' },
    };
  }

  const canonicalPath = toCanonicalPath(fragment_path);
  if (!canonicalPath) {
    return { statusCode: 200, headers: HEADERS, body: { referrers: [], error: 'Invalid fragment path' } };
  }

  try {
    const referrers = await fetchReferrersViaQueryBuilder(baseUrl, canonicalPath, token);
    return {
      statusCode: 200,
      headers: HEADERS,
      body: { referrers: referrers || [] },
    };
  } catch (err) {
    console.error('[get-fragment-referrers] error', err);
    return {
      statusCode: 200,
      headers: HEADERS,
      body: {
        referrers: [],
        error: err.name === 'AbortError' ? 'Request timed out' : String(err.message),
      },
    };
  }
}

module.exports = { main };
