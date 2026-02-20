/*
 * <license header>
 * Content Fragments panel: lists CFs on the page, shows "Used in" (pages/CFs that reference it) on click.
 * Stretch: auto-open detail when a CF is selected in the canvas.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Provider,
  defaultTheme,
  Text,
  Flex,
  ProgressCircle,
  InlineAlert,
  Button,
  Heading,
  View,
  Divider
} from '@adobe/react-spectrum';

const refListStyle = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  maxHeight: 280,
  overflowY: 'auto',
};
const refItemStyle = {
  padding: '8px 0',
  borderBottom: '1px solid var(--spectrum-global-color-gray-200)',
  overflow: 'hidden',
};
const refTitleStyle = { fontSize: 13, fontWeight: 500, display: 'block' };
const refPathStyle = {
  fontSize: 11,
  color: 'var(--spectrum-global-color-gray-600)',
  display: 'block',
  marginTop: 4,
  overflowWrap: 'break-word',
  wordBreak: 'break-word',
};

const cfListStyle = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  maxHeight: 320,
  overflowY: 'auto',
};
const cfItemStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '10px 0',
  borderBottom: '1px solid var(--spectrum-global-color-gray-200)',
  cursor: 'pointer',
  overflow: 'hidden',
};
const cfItemTitleStyle = { fontSize: 13, display: 'block' };
const cfItemPathStyle = {
  fontSize: 11,
  color: 'var(--spectrum-global-color-gray-600)',
  display: 'block',
  marginTop: 2,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
import FileTemplate from '@spectrum-icons/workflow/FileTemplate';
import ChevronLeft from '@spectrum-icons/workflow/ChevronLeft';
import { attach } from '@adobe/uix-guest';
import { extensionId } from './Constants';
import actionWebInvoke, { getActionUrl } from '../utils';

function getPathFromResource(resource) {
  if (!resource || typeof resource !== 'string') return '';
  const m = resource.match(/^urn:[^:]+:(.+)$/);
  return m ? m[1] : resource;
}

function isContentFragmentEditable(editable) {
  const r = (editable?.resource || '').toLowerCase();
  const t = (editable?.type || '').toLowerCase();
  return (
    r.includes('/content/dam/') &&
    (r.includes('fragment') || t.includes('reference') || t.includes('fragment'))
  );
}

function getTitleFromPath(path) {
  if (!path) return 'Unknown';
  const parts = path.split('/').filter(Boolean);
  return parts[parts.length - 1] || path;
}

function getPagePathFromLocation(loc) {
  if (!loc || typeof loc !== 'string') return '';
  const s = loc.trim();
  const contentMatch = s.match(/\/content\/[^\s?#]+/);
  return contentMatch ? contentMatch[0] : s.startsWith('/content') ? s : '';
}

function resolveAemHost(connections) {
  if (!connections || typeof connections !== 'object') return '';
  const val = connections.aemconnection || connections.aem;
  if (typeof val !== 'string') return '';
  const s = val.trim();
  const httpsMatch = s.match(/https?:\/\/[^\s]+/);
  if (httpsMatch) return httpsMatch[0].replace(/\/+$/, '');
  const withoutPrefix = s.replace(/^(aem|xwalk|link):/i, '').trim();
  if (withoutPrefix.startsWith('http')) return withoutPrefix.replace(/\/+$/, '');
  return withoutPrefix ? `https://${withoutPrefix}` : '';
}

function ContentFragmentsPanel() {
  const [connection, setConnection] = useState(null);
  const [theme, setTheme] = useState({ colorScheme: 'light' });
  const [cfEditables, setCfEditables] = useState([]);
  const [selectedEditable, setSelectedEditable] = useState(null);
  const [referrers, setReferrers] = useState([]);
  const [referrersLoading, setReferrersLoading] = useState(false);
  const [referrersError, setReferrersError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [aemHost, setAemHost] = useState('');
  const [currentPagePath, setCurrentPagePath] = useState('');
  const pollRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    let m = true;
    mountedRef.current = true;
    attach({ id: extensionId })
      .then((conn) => {
        if (!m) return;
        setConnection(conn);
        const themeCtx = conn.sharedContext?.get?.('theme');
        if (themeCtx) setTheme((t) => ({ ...t, colorScheme: themeCtx?.colorScheme || t.colorScheme }));
        conn.sharedContext?.subscribe?.('theme', (ctx) => {
          if (ctx?.colorScheme) setTheme((t) => ({ ...t, colorScheme: ctx.colorScheme }));
        });
        return conn.host?.editorState?.get?.();
      })
      .then((state) => {
        if (!m) return;
        const conns = state?.connections || state?.customTokens || {};
        setAemHost(resolveAemHost(conns));
        const loc = getPagePathFromLocation(state?.location);
        if (loc) setCurrentPagePath(loc);
        const editables = state?.editables || [];
        const cfs = editables.filter(isContentFragmentEditable);
        setCfEditables(cfs);
        const sel = state?.selected || {};
        const selectedId = Object.keys(sel).find((id) => sel[id]);
        if (selectedId) {
          const selected = editables.find((e) => e.id === selectedId);
          if (selected && isContentFragmentEditable(selected)) {
            setSelectedEditable(selected);
          }
        }
      })
      .catch((err) => {
        if (m) setError(err?.message || 'Failed to connect to host');
      })
      .finally(() => {
        if (m) setLoading(false);
      });
    return () => {
      m = false;
      mountedRef.current = false;
    };
  }, []);

  const fetchEditables = useCallback(async () => {
    if (!connection?.host?.editorState) return;
    try {
      const state = await connection.host.editorState.get();
      const loc = getPagePathFromLocation(state?.location);
      if (loc) setCurrentPagePath(loc);
      const editables = state?.editables || [];
      const cfs = editables.filter(isContentFragmentEditable);
      setCfEditables(cfs);
      const conns = state?.connections || state?.customTokens || {};
      setAemHost((h) => h || resolveAemHost(conns));
      const sel = state?.selected || {};
      const selectedId = Object.keys(sel).find((id) => sel[id]);
      if (selectedId) {
        const selected = editables.find((e) => e.id === selectedId);
        if (selected && isContentFragmentEditable(selected)) {
          setSelectedEditable((prev) => (prev?.id === selected.id ? prev : selected));
        }
      }
    } catch (e) {
      console.warn('[ContentFragmentsPanel] fetchEditables failed', e);
    }
  }, [connection]);

  useEffect(() => {
    if (!connection) return;
    pollRef.current = setInterval(fetchEditables, 4000);
    fetchEditables();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [connection, fetchEditables]);

  useEffect(() => {
    if (!selectedEditable) return;
    const path = getPathFromResource(selectedEditable.resource);
    if (!path || !aemHost) {
      setReferrers([]);
      setReferrersError(aemHost ? null : 'AEM host not available');
      return;
    }
    setReferrersLoading(true);
    setReferrersError(null);
    const token = connection?.sharedContext?.get?.('token');
    const url = getActionUrl('get-fragment-referrers');
    const timeoutMs = 20000;
    const actionPromise = actionWebInvoke(url, {}, { fragment_path: path, aem_host: aemHost, token }, { method: 'POST' });
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Request timed out. Ensure AEM Content Fragment Management API is enabled.')), timeoutMs)
    );
    Promise.race([actionPromise, timeoutPromise])
      .then((res) => {
        if (!mountedRef.current) return;
        setReferrers(res?.referrers || []);
        setReferrersError(res?.error || null);
      })
      .catch((e) => {
        if (mountedRef.current) {
          setReferrers([]);
          const msg = e?.message || 'Failed to fetch referrers';
          setReferrersError(msg);
        }
      })
      .finally(() => {
        if (mountedRef.current) setReferrersLoading(false);
      });
  }, [selectedEditable, aemHost, connection]);

  const handleBack = () => {
    setSelectedEditable(null);
    setReferrers([]);
    setReferrersError(null);
  };

  const handleSelectInCanvas = useCallback(
    async (editable) => {
      if (connection?.host?.editorActions?.selectEditables) {
        try {
          await connection.host.editorActions.selectEditables([editable]);
        } catch (e) {
          console.warn('[ContentFragmentsPanel] selectEditables failed', e);
        }
      }
      setSelectedEditable(editable);
    },
    [connection]
  );

  if (loading) {
    return (
      <Provider theme={defaultTheme} colorScheme={theme.colorScheme}>
        <Flex alignItems="center" justifyContent="center" minHeight="size-400">
          <ProgressCircle size="S" aria-label="Loading…" isIndeterminate />
        </Flex>
      </Provider>
    );
  }

  if (error) {
    return (
      <Provider theme={defaultTheme} colorScheme={theme.colorScheme}>
        <Flex direction="column" padding="size-200">
          <InlineAlert variant="negative">{error}</InlineAlert>
        </Flex>
      </Provider>
    );
  }

  const detailView = selectedEditable ? (
    <View>
      <Flex alignItems="center" gap="size-100" marginBottom="size-200">
        <Button variant="cta" onPress={handleBack} aria-label="Back to list">
          <ChevronLeft />
        </Button>
        <Heading level={4} margin={0}>
          {getTitleFromPath(getPathFromResource(selectedEditable.resource))}
        </Heading>
      </Flex>
      <Text UNSAFE_style={{ fontSize: 12, color: 'var(--spectrum-global-color-gray-600)', overflowWrap: 'break-word', wordBreak: 'break-word' }}>
        {getPathFromResource(selectedEditable.resource)}
      </Text>
      <Divider marginTop="size-200" marginBottom="size-200" />
      {referrersLoading ? (
        <Flex alignItems="center" justifyContent="center" minHeight="size-600">
          <ProgressCircle size="S" aria-label="Loading referrers…" isIndeterminate />
        </Flex>
      ) : referrersError ? (
        <InlineAlert variant="negative">{referrersError}</InlineAlert>
      ) : (() => {
        const displayReferrers = [...referrers];
        if (currentPagePath && !displayReferrers.some((r) => r.path === currentPagePath)) {
          displayReferrers.unshift({
            path: currentPagePath,
            type: 'page',
            title: getTitleFromPath(currentPagePath),
          });
        }
        return displayReferrers.length === 0 ? (
          <Text>No pages or content fragments reference this fragment.</Text>
        ) : (
        <View>
          <Heading level={5} marginBottom="size-100">
            Used in ({displayReferrers.length})
          </Heading>
          <div role="list" aria-label="Referrers list" style={refListStyle}>
            {displayReferrers.map((item) => (
              <div key={item.path} role="listitem" style={refItemStyle}>
                <span style={refTitleStyle}>
                  {item.title}
                  {item.type === 'page' ? ' (Page)' : item.type === 'content_fragment' ? ' (CF)' : ''}
                </span>
                <span style={refPathStyle}>{item.path}</span>
              </div>
            ))}
          </div>
        </View>
        );
      })()}
    </View>
  ) : (
    <View>
      <Heading level={4} marginTop={0} marginBottom="size-200">
        Content Fragments
      </Heading>
      {cfEditables.length === 0 ? (
        <Text>No content fragments on this page.</Text>
      ) : (
        <div role="list" aria-label="Content fragments list" style={cfListStyle}>
          {cfEditables.map((item) => {
            const path = getPathFromResource(item.resource);
            const title = getTitleFromPath(path);
            return (
              <div
                key={item.id}
                role="listitem"
                style={cfItemStyle}
                onClick={() => handleSelectInCanvas(item)}
                onKeyDown={(e) => e.key === 'Enter' && handleSelectInCanvas(item)}
                tabIndex={0}
              >
                <div style={{ flexShrink: 0 }} aria-hidden><FileTemplate size="S" /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span style={cfItemTitleStyle}>{title}</span>
                  <span style={cfItemPathStyle}>{path}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </View>
  );

  return (
    <Provider theme={defaultTheme} colorScheme={theme.colorScheme}>
      <div style={{ padding: '16px', width: '100%', boxSizing: 'border-box' }}>
        {detailView}
      </div>
    </Provider>
  );
}

export default ContentFragmentsPanel;
