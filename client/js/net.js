// Set window.GOLI_SERVER (in config.js) when the server is on another domain.
export function createNet({ profile, onMessage, onStatus }) {
  let ws = null, wanted = false, queue = [], retry = 0, timer = null, ready = false;
  const auth = () => { try { return JSON.parse(localStorage.getItem('goli.auth')) || {}; } catch { return {}; } };
  function open() {
    clearTimeout(timer);
    const url = window.GOLI_SERVER || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    ws = new WebSocket(url); ready = false;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', ...auth(), profile: profile() }));
    ws.onmessage = e => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'welcome') {
        try { localStorage.setItem('goli.auth', JSON.stringify({ id: msg.id, token: msg.token })); } catch {}
        ready = true; retry = 0; onStatus('online'); queue.splice(0).forEach(m => ws.send(JSON.stringify(m)));
      }
      onMessage(msg);
    };
    ws.onclose = e => {
      ready = false;
      if (e.code === 4000) wanted = false;
      if (!wanted) return;
      onStatus('offline');
      if (retry < 14) /* free hosts can take a minute to wake */ timer = setTimeout(open, Math.min(8000, 500 * 2 ** retry++)); else { wanted = false; queue = []; onStatus('failed'); }
    };
  }
  return {
    send(msg) {
      if (ready) return ws.send(JSON.stringify(msg));
      if (msg.type === 'input') return;
      queue.push(msg); wanted = true; retry = 0;
      if (!ws || ws.readyState > 1) open();
    },
    close() { if (ready) ws.send(JSON.stringify({ type: 'leave' })); wanted = false; queue = []; clearTimeout(timer); ws?.close(); ws = null; ready = false; },
  };
}
