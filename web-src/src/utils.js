/*
* <license header>
*/

/* global fetch */

const ACTION_PACKAGE = 'agentic-how-to-content-fragments';

/**
 * Builds the URL for an App Builder web action.
 */
export function getActionUrl(actionName) {
  const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  if (isLocalDev) {
    return `${window.location.origin}/api/v1/web/${ACTION_PACKAGE}/${actionName}`;
  }

  try {
    const config = require('./config.json');
    const url = config[actionName] || config[`${ACTION_PACKAGE}/${actionName}`];
    if (url && typeof url === 'string') {
      if (window.location.protocol === 'https:' && url.startsWith('http://')) {
        return url.replace(/^http:\/\//, 'https://');
      }
      return url;
    }
  } catch (e) {
    /* config.json not present, use fallback */
  }
  return `${window.location.origin}/api/v1/web/default/${ACTION_PACKAGE}/${actionName}`;
}

/**
 * Invokes a web action
 */
async function actionWebInvoke(actionUrl, headers = {}, params = {}, options = { method: 'POST' }) {
  const actionHeaders = {
    'Content-Type': 'application/json',
    ...headers
  };

  const fetchConfig = {
    headers: actionHeaders
  };

  if (window.location.hostname === 'localhost') {
    actionHeaders['x-ow-extra-logging'] = 'on';
  }

  fetchConfig.method = options.method.toUpperCase();

  if (fetchConfig.method === 'GET') {
    actionUrl = new URL(actionUrl);
    Object.keys(params).forEach(key => actionUrl.searchParams.append(key, params[key]));
  } else if (fetchConfig.method === 'POST') {
    fetchConfig.body = JSON.stringify(params);
  }

  const response = await fetch(actionUrl, fetchConfig);
  let content = await response.text();

  const safeParse = (str, fallback) => {
    if (!str || typeof str !== 'string') return fallback;
    try {
      return JSON.parse(str);
    } catch (e) {
      return fallback;
    }
  };

  if (!response.ok) {
    const parsed = safeParse(content, { error: content || `Request failed with status ${response.status}` });
    return parsed;
  }
  return safeParse(content, content || {});
}

export default actionWebInvoke;
