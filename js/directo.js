// Precios al instante de EE. UU. (Finnhub). Va del móvil a Finnhub: solo se mandan las siglas, nunca acciones ni importes.
const URL_WS = 'wss://ws.finnhub.io';
export async function probarClave(clave, pide = fetch) {
  let r;
  try { r = await pide(`https://finnhub.io/api/v1/quote?symbol=AAPL&token=${encodeURIComponent(clave)}`, { credentials: 'omit', signal: AbortSignal.timeout(20000) }); } catch { throw new Error('No se puede hablar con Finnhub. Prueba otra vez.'); }
  if (r.status === 401 || r.status === 403) throw new Error('Finnhub no reconoce esa clave. Cópiala otra vez.');
  if (!r.ok) throw new Error(`Finnhub ha contestado ${r.status}. Prueba en un rato.`);
}
// Junta lo que llega y avisa como mucho una vez por segundo: hay empresas con cientos de operaciones por segundo.
export function crearDirecto({ alLlegar, alCambiar = () => {}, Socket = globalThis.WebSocket, cada = 1000 }) {
  let ws = null, clave = '', siglas = [], ultimas = new Map(), espera = 2000, reintento, tic, vivo = false;
  const estado = (v) => { if (v !== vivo) { vivo = v; alCambiar(v); } };
  const manda = (type, symbol) => ws.send(JSON.stringify({ type, symbol }));
  const soltar = () => { tic = null; if (!ultimas.size) return; const u = ultimas; ultimas = new Map(); alLlegar(u); };
  function abrir() {
    clearTimeout(reintento);
    const mio = ws = new Socket(`${URL_WS}?token=${encodeURIComponent(clave)}`);
    mio.onopen = () => { if (mio !== ws) return; espera = 2000; siglas.forEach((s) => manda('subscribe', s)); estado(true); };
    mio.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (mio !== ws || m.type !== 'trade' || !Array.isArray(m.data)) return;
      for (const x of m.data) if (x.p > 0 && !(ultimas.get(x.s)?.t > x.t)) ultimas.set(x.s, { p: x.p, t: x.t });
      tic ??= setTimeout(soltar, cada);
    };
    mio.onclose = () => { if (mio !== ws) return; ws = null; estado(false); reintento = setTimeout(abrir, espera); espera = Math.min(espera * 2, 3e5); };
    mio.onerror = () => {};
  }
  return {
    get vivo() { return vivo; },
    poner(c, lista) {
      const nuevas = [...new Set(lista)].sort();
      if (!c || !nuevas.length) return this.parar();
      if (ws && c === clave) {
        if (vivo) { siglas.filter((s) => !nuevas.includes(s)).forEach((s) => manda('unsubscribe', s)); nuevas.filter((s) => !siglas.includes(s)).forEach((s) => manda('subscribe', s)); }
        siglas = nuevas;
        return;
      }
      if (ws) this.parar();
      clave = c; siglas = nuevas; abrir();
    },
    parar() { clearTimeout(reintento); clearTimeout(tic); tic = null; const x = ws; ws = null; x?.close(); estado(false); },
  };
}
