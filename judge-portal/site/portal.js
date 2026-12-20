'use strict';
(() => {
  const origin = 'https://d4i3q6neejv3w.cloudfront.net';
  const nonceKey = 'traceboard.judgePortal.request.v1';
  // This random retry key belongs only to this browser and issuer. It is
  // not a name, a cross-site identity, or a repository access credential.
  // Generate only after a click. Keep it on success so retries and reloads
  // cannot silently reserve fresh seats. Never persist the actual demo URL.
  async function requestId() {
    const readOrCreate = () => {
      const current = localStorage.getItem(nonceKey);
      if (current !== null) {
        if (!/^[A-Za-z0-9_-]{43}$/.test(current)) throw new Error('storage');
        return current;
      }
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const value = btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      localStorage.setItem(nonceKey,value);
      if (localStorage.getItem(nonceKey) !== value) throw new Error('storage');
      return value;
    };
    return navigator.locks ? navigator.locks.request(nonceKey,readOrCreate) : readOrCreate();
  }
  const get = (id) => document.getElementById(id);
  const submit = get('submit'), form = get('issue'), error = get('error'), status = get('status');
  let busy = false;
  function fail(message) {error.textContent = message; error.hidden = false;}
  function clearError() {error.hidden = true; error.textContent = '';}
  function serverFailure(response, data) {
    if (response.status === 429 || data?.code === 'JUDGE_SEATS') return 'The demo has reached its access limit. Try again later.';
    if (response.status === 410) return 'This event’s demo has ended.';
    if (response.status === 503) return 'The demo is temporarily unavailable. Please try again shortly.';
    return 'Could not create your link. Try again shortly.';
  }
  function safeLink(raw) {
    if (typeof raw !== 'string' || raw.length > 700) return null;
    let url; try { url = new URL(raw); } catch { return null; }
    return url.origin === origin && !url.username && !url.password && !url.search && /^\/judge\/?$/.test(url.pathname) && /^#invite=[A-Za-z0-9_-]{43}$/.test(url.hash) ? url.href : null;
  }
  // The public portal never accepts a credential or a return target in its address.
  if (location.search || location.hash) history.replaceState(null,'',location.pathname);
  submit.disabled = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    clearError(); busy = true; submit.disabled = true; form.setAttribute('aria-busy','true'); status.textContent = 'Creating your link…';
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 18000);
    try {
      let key;
      try { key = await requestId(); } catch { fail('Allow this site to store its retry key, then try again. It prevents duplicate demo seats.'); return; }
      // Same-origin POSTs use the selected policy to derive the Origin header.
      // Preserve the origin without sending the page path; never send cookies.
      const response = await fetch(origin + '/api/judge-link', {method:'POST', mode:'cors', credentials:'omit', referrerPolicy:location.origin===origin?'origin':'no-referrer', redirect:'error', cache:'no-store', headers:{'Content-Type':'application/json'}, body:JSON.stringify({requestId:key}), signal:controller.signal});
      const data = await response.json().catch(() => null);
      if (response.status === 409 && data?.code === 'JUDGE_LINK_USED') {
        get('input-pane').hidden = true; get('used').hidden = false; get('used-title').focus(); return;
      }
      if (!response.ok) { fail(serverFailure(response,data)); return; }
      const link = safeLink(data?.url);
      if (!link) { fail('Could not verify the workspace link. Try again later.'); return; }
      get('result').value = link; get('open').href = link;
      get('input-pane').hidden = true; get('ready').hidden = false; get('ready-title').focus();
    } catch { fail('Could not reach Traceboard. Check your connection and try again.'); }
    finally {
      clearTimeout(timer); busy = false; submit.disabled = false; form.removeAttribute('aria-busy'); status.textContent = '';
      if (!get('input-pane').hidden) submit.focus();
    }
  });
  get('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(get('result').value); status.textContent = 'Link copied.'; }
    catch { get('result').focus(); get('result').select(); status.textContent = 'Link selected. Use your device’s Copy command.'; }
  });
  window.addEventListener('pagehide', () => { get('result').value = ''; get('open').removeAttribute('href'); });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) { get('input-pane').hidden = false; get('ready').hidden = true; get('used').hidden = true; clearError(); status.textContent = ''; }
  });
})();
