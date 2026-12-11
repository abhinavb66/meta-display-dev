// Browser-safe: no Node-only imports. Storage keys: ha.url, ha.token.
const URL_KEY = 'ha.url';
const TOKEN_KEY = 'ha.token';

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function normalise(url, token) {
  const trimmed = url.replace(/\/+$/, '');
  return isHttpsUrl(trimmed) && token ? { url: trimmed, token } : null;
}

function safeGet(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage blocked: the setup still works for this page load.
  }
}

export function readSetup(loc, storage, replaceState) {
  const params = new URLSearchParams(loc.hash.slice(1));
  const hashUrl = params.get('url');
  const hashToken = params.get('token');

  if (hashUrl !== null || hashToken !== null) {
    // Strip the fragment so the token does not stay in the address bar.
    replaceState(`${loc.pathname ?? ''}${loc.search ?? ''}`);
    const setup = normalise(hashUrl ?? '', hashToken ?? '');
    if (setup) {
      safeSet(storage, URL_KEY, setup.url);
      safeSet(storage, TOKEN_KEY, setup.token);
    }
    return setup;
  }

  return normalise(safeGet(storage, URL_KEY) ?? '', safeGet(storage, TOKEN_KEY) ?? '');
}

export function clearSetup(storage) {
  for (const key of [URL_KEY, TOKEN_KEY]) {
    try {
      storage.removeItem(key);
    } catch {
      // Storage blocked: nothing to clear.
    }
  }
}
