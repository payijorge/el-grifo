// Datos que llegan solos: a quién pedirlos y cómo guardarlos. Sin pantalla, para poder probarlo.
import * as L from './logica.js';

const GOOGLE = { NYSE: 'NYSE', NASDAQ: 'NASDAQ', ARCA: 'NYSEARCA', AMEX: 'NYSEAMERICAN', BATS: 'BATS', PINK: 'OTCMKTS', SEHK: 'HKG', LSE: 'LON', LSEETF: 'LON', BM: 'BME', IBIS: 'ETR', FWB: 'FRA', SBF: 'EPA', AEB: 'AMS', ASX: 'ASX', BVME: 'BIT', EBS: 'SWX', TSE: 'TSE', TSEJ: 'TYO', SGX: 'SGX', CPH: 'CPH', SFB: 'STO', HEX: 'HEL', 'ENEXT.BE': 'EBR', BVL: 'ELI', WSE: 'WSE' };
export const codigo = (x) => (x.bolsa === 'SEHK' ? x.simbolo.padStart(4, '0') : x.simbolo.replace(/[ /]/g, '.'));

// Bolsas para apuntar una empresa nueva: con cuál cotiza ya se sabe su país, su moneda y de dónde sale el precio.
export const BOLSAS = [['NASDAQ', 'Nasdaq (EE. UU.)', 'USD', 'US'], ['NYSE', 'Nueva York, NYSE', 'USD', 'US'], ['ARCA', 'NYSE Arca (ETF de EE. UU.)', 'USD', 'US'], ['BM', 'Madrid', 'EUR', 'ES'], ['SEHK', 'Hong Kong', 'HKD', 'HK'], ['LSE', 'Londres', 'GBP', 'GB'], ['SBF', 'París', 'EUR', 'FR'], ['IBIS', 'Alemania, Xetra', 'EUR', 'DE'], ['AEB', 'Ámsterdam', 'EUR', 'NL'], ['ASX', 'Australia', 'AUD', 'AU'], ['BVME', 'Milán', 'EUR', 'IT'], ['EBS', 'Suiza', 'CHF', 'CH'], ['BVL', 'Lisboa', 'EUR', 'PT'], ['ENEXT.BE', 'Bruselas', 'EUR', 'BE'], ['TSE', 'Toronto', 'CAD', 'CA'], ['CPH', 'Copenhague', 'DKK', 'DK'], ['SFB', 'Estocolmo', 'SEK', 'SE'], ['HEX', 'Helsinki', 'EUR', 'FI'], ['TSEJ', 'Tokio', 'JPY', 'JP'], ['SGX', 'Singapur', 'SGD', 'SG']];

/* ---------- Horario de las bolsas ---------- */
const HORAS = { 'EE. UU.': ['America/New_York', 570, 960], 'Hong Kong': ['Asia/Hong_Kong', 570, 960], Londres: ['Europe/London', 480, 990], España: ['Europe/Madrid', 540, 1050], Alemania: ['Europe/Berlin', 540, 1050], Francia: ['Europe/Paris', 540, 1050], 'Países Bajos': ['Europe/Amsterdam', 540, 1050], Italia: ['Europe/Rome', 540, 1050], Suiza: ['Europe/Zurich', 540, 1050], Bélgica: ['Europe/Brussels', 540, 1050], Portugal: ['Europe/Lisbon', 480, 990], Australia: ['Australia/Sydney', 600, 960], Canadá: ['America/Toronto', 570, 960], Japón: ['Asia/Tokyo', 540, 930], Singapur: ['Asia/Singapore', 540, 1020], Dinamarca: ['Europe/Copenhagen', 540, 1020], Suecia: ['Europe/Stockholm', 540, 1050], Finlandia: ['Europe/Helsinki', 600, 1110] };
const relojes = {};
export function abierta(mercado, ahora) {
  const h = HORAS[mercado];
  if (!h) return false;
  relojes[mercado] ??= new Intl.DateTimeFormat('en-GB', { timeZone: h[0], weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(relojes[mercado].formatToParts(ahora).map((x) => [x.type, x.value])), m = Number(p.hour) * 60 + Number(p.minute);
  return !['Sat', 'Sun'].includes(p.weekday) && m >= h[1] && m < h[2];
}
// Bolsas de su cartera que están abiertas. Si ya debería haber precios de hoy y no los hay, es festivo.
export function abiertas(e, ahora) {
  const m = new Map(), hoy = L.hoyLocal(new Date(ahora));
  for (const p of L.cartera(e)) { const k = e.empresas[p.id].mercado; m.set(k, (m.get(k) ?? false) || (p.vivo && p.fechaPrecio >= hoy)); }
  return [...m].filter(([k, deHoy]) => abierta(k, ahora) && (deHoy || !abierta(k, ahora - 40 * 6e4))).map(([k]) => k);
}

// Siglas de Google Finance por orden de preferencia. Los ETF alemanes suelen salir solo por Londres.
export function siglasDe(e, id) {
  const x = e.empresas[id], suya = e.siglas[id];
  if (suya) return [suya];
  if (!x) return [];
  if (x.bolsa === 'IBIS2') return [`ETR:${codigo(x)}`, `LON:${codigo(x)}`];
  return GOOGLE[x.bolsa] ? [`${GOOGLE[x.bolsa]}:${codigo(x)}`] : [];
}
export function siglas(e) {
  const c = L.cartera(e), monedas = new Set([...c.map((p) => p.moneda), ...Object.keys(e.cambios)]);
  if (c.some((p) => siglasDe(e, p.id).some((s) => s.startsWith('LON:')))) monedas.add('GBP');
  monedas.delete(e.base);
  return [...new Set([...c.flatMap((p) => siglasDe(e, p.id)), ...[...monedas].filter((m) => /^[A-Z]{3}$/.test(m)).map((m) => `CURRENCY:${m}${e.base}`)])].sort();
}
// Devuelve qué empresas han subido o bajado desde la última vez, para que se vea el movimiento.
export function guardarPrecios(e, r) {
  const antes = e.vivo?.precios ?? {}, precios = { ...antes }, cambios = { ...e.vivo?.cambios }, movidas = {};
  for (const [s, d] of Object.entries(r.datos ?? {})) if (s.startsWith('CURRENCY:') && !s.includes('BTC') && d[0] > 0) cambios[s.slice(9, 12)] = d[0];
  e.vivo = { hora: r.hora, precios, cambios };
  for (const p of L.cartera(e)) {
    const s = siglasDe(e, p.id).find((x) => r.datos?.[x]);
    if (!s) continue;
    let [precio, moneda, cierre, hora] = r.datos[s], k = 1;
    // Londres cotiza en peniques.
    if (/^GB[Xp]$/.test(moneda)) { k = 0.01; moneda = 'GBP'; }
    if (moneda && moneda !== p.moneda) k *= L.cambio(e, moneda) / L.cambio(e, p.moneda);
    precio *= k; cierre = cierre > 0 ? cierre * k : null;
    // Un precio recién llegado al instante es más nuevo que el de Google, que va con retraso.
    if (antes[p.id]?.d > r.hora - 12e4) { antes[p.id].c = cierre ?? antes[p.id].c; continue; }
    const de = antes[p.id]?.p;
    if (de && Math.abs(de - precio) > de * 1e-6) movidas[p.id] = precio > de ? 'sube' : 'baja';
    precios[p.id] = { p: precio, c: cierre, f: hora?.slice(0, 10) || L.hoyLocal(new Date(r.hora)), h: hora?.slice(11, 16) ?? '' };
  }
  return movidas;
}

// Operaciones que llegan al instante de la bolsa de EE. UU. Solo cuentan las del horario normal.
export const alInstante = (e) => L.cartera(e).filter((p) => e.empresas[p.id].mercado === 'EE. UU.' && p.moneda === 'USD').map((p) => codigo(e.empresas[p.id])).slice(0, 50);
export function guardarOperaciones(e, ultimas) {
  const movidas = {};
  if (!e.vivo) return movidas;
  for (const p of L.cartera(e)) {
    const x = e.empresas[p.id], t = x.mercado === 'EE. UU.' && ultimas.get(codigo(x)), v = e.vivo.precios[p.id];
    if (!t || !(t.p > 0) || !v || !abierta('EE. UU.', t.t) || t.t <= (v.d ?? 0)) continue;
    const d = new Date(t.t);
    // El primer precio de un día nuevo: el último de ayer pasa a ser el cierre anterior.
    if (L.hoyLocal(d) > v.f) { v.c = v.p; v.f = L.hoyLocal(d); }
    if (t.p !== v.p) movidas[p.id] = t.p > v.p ? 'sube' : 'baja';
    v.p = t.p; v.d = t.t; v.h = d.toTimeString().slice(0, 5);
  }
  return movidas;
}
/* ---------- Bitcoin ---------- */
export const siglasBTC = (e) => (e.ajustes.btc === 'EUR' ? { moneda: 'EUR', directo: 'BINANCE:BTCEUR', google: 'CURRENCY:BTCEUR' } : { moneda: 'USD', directo: 'BINANCE:BTCUSDT', google: 'CURRENCY:BTCUSD' });
// d: llegó al instante. El de Google va con retraso y no lo pisa hasta pasados dos minutos.
export function guardarBTC(e, { p, ant, t, d = false }) {
  const { moneda } = siglasBTC(e), v = e.btc?.moneda === moneda ? e.btc : null;
  if (!(p > 0) || (v && (v.t > t || (!d && v.d && t - v.t < 12e4)))) return '';
  e.btc = { moneda, p, ant: ant > 0 ? ant : v?.ant ?? null, t, d };
  return !v || p === v.p ? '' : p > v.p ? 'sube' : 'baja';
}

// La historia viene en la moneda de su sigla: se pasa a la de la empresa.
export function enSuMoneda(e, p, sigla, dias) {
  const k = sigla.startsWith('LON:') ? 0.01 * (L.cambio(e, 'GBP') / L.cambio(e, p.moneda)) : 1;
  return dias.map(([f, v]) => [f, v * k]);
}

/* ---------- Dividendos anunciados ---------- */
// Las de fuera se piden con la sigla que tiene su acción original en EE. UU. (e.otc): así llega el importe en su moneda de verdad.
export const siglaDividendo = (e, id) => (e.empresas[id].mercado === 'EE. UU.' ? codigo(e.empresas[id]) : e.otc[id] || '');
export const pedirDividendos = (e, hoy) => ({ desde: L.sumarDias(hoy, -400), eeuu: [...new Set(L.cartera(e).filter((p) => e.empresas[p.id].bolsa || e.otc[p.id]).map((p) => siglaDividendo(e, p.id)).filter(Boolean))] });
// Las que reparten y nadie avisa de cuándo. Leer la página de la empresa necesita el motor nuevo.
export const queReparten = (e) => L.cartera(e).filter((p) => !e.planes[p.id]?.no).map((p) => p.id);
export const sinAnuncios = (e, motorNuevo) => queReparten(e).filter((id) => !siglaDividendo(e, id) && !(motorNuevo && e.webs[id]));
export const porBuscar = (e) => L.cartera(e).filter((p) => !siglaDividendo(e, p.id) && !e.webs[p.id] && !L.deMano(p.id)).map((p) => p.id);
const raiz = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').split(' ').filter((x) => x.length > 2 && !/^(the|china|group|holdings?|international|inc|ltd|plc)$/.test(x))[0] ?? '';
// De lo que encuentra Massive, la acción original: los ADR pagan en dólares y en otra proporción.
export function elegirSigla(x, r) {
  const vale = (l) => (l ?? []).filter((t) => /^[A-Z]{4,5}$/.test(t.ticker) && !/ADR|GDR|PFD|WARRANT|RIGHT|UNIT/i.test(t.type ?? '') && !/Y$/.test(t.ticker) && !/\bADR\b|depositary/i.test(t.name ?? '')), porCodigo = vale(r.codigo), n = raiz(x.nombre), porNombre = vale(r.nombre).filter((t) => n && raiz(t.name ?? '') === n && /F$/.test(t.ticker));
  return porCodigo.length === 1 ? porCodigo[0].ticker : porNombre.length === 1 ? porNombre[0].ticker : '';
}
function guardarLista(e, id, lista, hoy, nuevos) {
  const antes = e.oficiales[id];
  lista = lista.filter((d) => d.tasa > 0 && L.esFecha(d.ex)).sort((a, b) => (a.ex < b.ex ? -1 : 1));
  if (antes) for (const d of lista) if (d.ex >= hoy && !antes.lista.some((x) => x.ex === d.ex)) nuevos.push({ tipo: 'anuncio', empresa: id, ...d, visto: hoy });
  e.oficiales[id] = { mirado: hoy, lista };
}
export function guardarDividendos(e, r, hoy) {
  const nuevos = [], ids = L.cartera(e).map((p) => p.id), mete = (id, lista) => guardarLista(e, id, lista, hoy, nuevos);
  const penique = (d) => (/^GB[Xp]$/.test(d.moneda) ? { ...d, moneda: 'GBP', tasa: d.tasa / 100 } : d);
  if (r.eeuu) for (const id of ids) {
    const sigla = siglaDividendo(e, id);
    if (sigla) mete(id, r.eeuu.filter((d) => d.ticker === sigla).map((d) => penique({ ex: d.ex_dividend_date, pago: d.pay_date || '', tasa: d.cash_amount, moneda: d.currency, dicho: d.declaration_date || '', extra: ['special', 'supplemental'].includes(d.distribution_type) })));
  }
  return nuevos;
}

/* ---------- La página de dividendos de la propia empresa ---------- */
export const pedirPaginas = (e) => queReparten(e).filter((id) => e.webs[id] && !siglaDividendo(e, id)).map((id) => ({ id, url: e.webs[id] }));
const habilesAntes = (f, n) => { while (n) { f = L.sumarDias(f, -1); if (![0, 6].includes(new Date(`${f}T00:00:00Z`).getUTCDay())) n--; } return f; };
// Cada fila con una fecha de pago y un importe es un dividendo. Si salen el bruto y el neto, el bruto es el mayor.
export function leerPagina(texto, x, moneda, hoy) {
  const lista = [], desde = L.sumarDias(hoy, -400), hasta = L.sumarDias(hoy, 400);
  for (const fila of String(texto ?? '').split('\n')) {
    const f = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d)\b/.exec(fila);
    if (!f) continue;
    const pago = `${f[3]}-${f[2].padStart(2, '0')}-${f[1].padStart(2, '0')}`, cifras = (fila.slice(f.index + f[0].length).match(/(?<![\d.,])\d{1,3}[.,]\d{2,6}(?![\d.,]*\d)/g) ?? []).slice(0, 2).map((n) => Number(n.replace(',', '.')));
    if (!L.esFecha(pago) || pago < desde || pago > hasta || !cifras.length || lista.some((d) => d.pago === pago)) continue;
    // La web dice cuándo paga, no el corte: en la Europa continental es dos días hábiles antes.
    lista.push({ ex: ['EE. UU.', 'Hong Kong', 'Australia', 'Londres'].includes(x.mercado) ? L.sumarDias(pago, -20) : habilesAntes(pago, 2), pago, tasa: Math.max(...cifras), moneda, dicho: '', extra: /extraord|especial|special/i.test(fila) });
  }
  return lista;
}
export function guardarPaginas(e, r, hoy) {
  const nuevos = [];
  // Si la página no contesta o cambia de forma, se queda lo que ya se sabía.
  for (const p of L.cartera(e)) { const l = r.paginas?.[p.id] ? leerPagina(r.paginas[p.id], e.empresas[p.id], p.moneda, hoy) : []; if (l.length) guardarLista(e, p.id, l, hoy, nuevos); }
  return nuevos;
}

/* ---------- Noticias ---------- */
// ajustes.fuera: palabras que confunden a sus empresas con otra cosa, como un equipo con el mismo nombre.
export function pedirNoticias(e) {
  const no = ['fútbol', 'ciclismo', ...e.ajustes.fuera].map((x) => ` -${x}`).join(''), nope = ['football', 'cycling', ...e.ajustes.fuera].map((x) => ` -${x}`).join('');
  return L.cartera(e).filter((p) => e.empresas[p.id].tipo !== 'ETF').flatMap((p) => { const n = L.empresa(e, p.id).nombre.replace(/"/g, ''); return [{ id: p.id, q: `"${n}" (acciones OR bolsa OR dividendo OR resultados OR inversores OR beneficio)${no} when:21d`, en: false }, { id: p.id, q: `"${n}" (stock OR shares OR dividend OR earnings)${nope} when:21d`, en: true }]; });
}
// Páginas de cotización que Google cuela como si fueran noticias.
const PAJA = /historical (prices|data)|stock price,? (quote|news)|share price (today|live)|cotizaci[oó]n (hoy|en tiempo real)|(price|precio) chart|gr[aá]fico y cotizaci[oó]n|market cap|ciclis(ta|mo)|cyclist/i;
export function guardarNoticias(e, r, ahora) {
  const m = new Map();
  for (const n of [...Object.entries(r.noticias ?? {}).flatMap(([id, l]) => l.map((x) => ({ ...x, id }))), ...(e.noticias?.lista ?? [])]) {
    if (!n.t || !/^https:\/\//.test(n.l) || !(n.f > ahora - 30 * 864e5) || PAJA.test(n.t) || e.ajustes.fuera.some((x) => n.t.toLowerCase().includes(x.toLowerCase()))) continue;
    const k = n.t.toLowerCase().replace(/\W+/g, '').slice(0, 70);
    if (!m.has(k)) m.set(k, n);
  }
  const porEmpresa = {};
  e.noticias = { hora: ahora, lista: [...m.values()].sort((a, b) => b.f - a.f).filter((n) => (porEmpresa[n.id] = (porEmpresa[n.id] ?? 0) + 1) <= 10).slice(0, 220) };
}
export const deDividendo = (n) => /divid|payout|distribuci/i.test(n.t);
