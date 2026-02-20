/*
 * <license header>
 * Fetches content fragment references from AEM via Assets HTTP API.
 * See docs/UE_CONTENT_FRAGMENTS_PANEL_PLAN.md
 */

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

/**
 * Extract base URL from connection value. Handles formats like:
 * - xwalk:https://author-xxx.adobeaemcloud.com
 * - aem:https://author-xxx.adobeaemcloud.com
 * - https://author-xxx.adobeaemcloud.com
 */
function extractAemBaseUrl(val) {
  if (!val || typeof val !== 'string') return '';
  const s = val.trim();
  const m = s.match(/https?:\/\/[^\s]+/);
  if (m) return m[0].replace(/\/+$/, '');
  const withoutPrefix = s.replace(/^(aem|xwalk|link):/i, '').trim();
  if (withoutPrefix.startsWith('http')) return withoutPrefix.replace(/\/+$/, '');
  return withoutPrefix ? `https://${withoutPrefix}` : '';
}

/**
 * Normalize fragment path for Assets API.
 * - /content/dam/foo/bar -> foo/bar
 * - /content/dam/foo/bar/jcr:content/data/master -> foo/bar (strip jcr:content and below)
 * The Assets API expects the fragment asset path, not the data/variation node.
 */
function toApiPath(path) {
  if (!path || typeof path !== 'string') return '';
  let p = path.replace(/^\/+/, '').replace(/\/+$/, '');
  if (p.includes('/jcr:content')) p = p.split('/jcr:content')[0];
  if (p.startsWith('content/dam/')) p = p.replace(/^content\/dam\/?/, '') || p;
  return p;
}

/**
 * Recursively extract content paths (/content/dam/..., /content/sites/...) from JSON.
 * Used to find reference fields in Content Fragment SIREN/JSON response.
 */
function extractReferences(obj, seen = new Set()) {
  const refs = [];
  if (!obj || seen.has(obj)) return refs;
  if (typeof obj === 'string') {
    const s = obj.trim();
    if ((s.startsWith('/content/dam/') || s.startsWith('/content/sites/')) && s.length > 1) {
      return [{ type: 'content', path: s }];
    }
    return refs;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      refs.push(...extractReferences(item, seen));
    }
    return refs;
  }
  if (typeof obj === 'object') {
    seen.add(obj);
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'value' && typeof v === 'string') {
        const s = v.trim();
        if (s.startsWith('/content/dam/') || s.startsWith('/content/sites/')) {
          refs.push({ type: 'content', path: s });
          continue;
        }
      }
      refs.push(...extractReferences(v, seen));
    }
  }
  return refs;
}

/**
 * Deduplicate by path
 */
function dedupeRefs(refs) {
  const seen = new Set();
  return refs.filter((r) => {
    if (seen.has(r.path)) return false;
    seen.add(r.path);
    return true;
  });
}

async function main(params) {
  const { fragment_path, aem_host, token } = params;
  if (!fragment_path || !aem_host) {
    return { statusCode: 400, headers: HEADERS, body: { error: 'fragment_path and aem_host required' } };
  }

  const baseUrl = extractAemBaseUrl(aem_host);
  if (!baseUrl || !baseUrl.startsWith('http')) {
    return {
      statusCode: 200,
      headers: HEADERS,
      body: { references: [], error: 'Invalid aem_host: could not extract base URL' },
    };
  }
  const apiPath = toApiPath(fragment_path);
  const url = `${baseUrl}/api/assets/${encodeURIComponent(apiPath)}.json`;

  try {
    const fetchOpts = {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { ...fetchOpts, signal: controller.signal });
    clearTimeout(timeout);

    if (res.status === 404) {
      return { statusCode: 200, headers: HEADERS, body: { references: [], error: 'Fragment not found' } };
    }
    if (!res.ok) {
      const text = await res.text();
      return {
        statusCode: 200,
        headers: HEADERS,
        body: { references: [], error: `AEM API error ${res.status}: ${text.slice(0, 200)}` },
      };
    }

    const json = await res.json();
    const rawRefs = extractReferences(json);
    const references = dedupeRefs(rawRefs);

    return { statusCode: 200, headers: HEADERS, body: { references } };
  } catch (err) {
    console.error('[get-fragment-references] error', err);
    return {
      statusCode: 200,
      headers: HEADERS,
      body: {
        references: [],
        error: err.name === 'AbortError' ? 'Request timed out' : String(err.message),
      },
    };
  }
}

module.exports = { main };
