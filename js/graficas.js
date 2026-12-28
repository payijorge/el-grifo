// Dibujos hechos con código: las gotas del año y las barras de los meses.
import * as L from './logica.js';

export const gota = (x, y, r) => { const f = (n) => n.toFixed(1); return `M${f(x)} ${f(y - 1.7 * r)}C${f(x + 0.5 * r)} ${f(y - 0.95 * r)} ${f(x + r)} ${f(y - 0.45 * r)} ${f(x + r)} ${f(y + 0.1 * r)}A${f(r)} ${f(r)} 0 1 1 ${f(x - r)} ${f(y + 0.1 * r)}C${f(x - r)} ${f(y - 0.45 * r)} ${f(x - 0.5 * r)} ${f(y - 0.95 * r)} ${f(x)} ${f(y - 1.7 * r)}Z`; };

// Un año de cobros: cada gota es un pago, en su fecha y con su tamaño.
export function goteo(e, lista, desde) {
  const W = 343, m = 14, total = 366, por = new Map();
  for (const p of lista) {
    const v = L.importe(e, p);
    if (v <= 0) continue;
    const k = p.fecha + p.estado, g = por.get(k) ?? { fecha: p.fecha, estado: p.estado, v: 0 };
    g.v += v; por.set(k, g);
  }
  const gs = [...por.values()], max = Math.max(1, ...gs.map((g) => g.v)), puestas = [];
  for (const g of gs) { g.r = Math.max(2.6, Math.sqrt(g.v / max) * 17); g.x = m + (L.diasEntre(desde, g.fecha) / total) * (W - 2 * m); }
  gs.sort((a, b) => b.r - a.r);
  for (const g of gs) {
    g.x = Math.max(g.r + 1, Math.min(W - g.r - 1, g.x));
    let y = 12 + g.r * 1.9;
    // Baja hasta encontrar hueco, para que ninguna tape a otra.
    for (let i = 0; i < 80 && puestas.some((q) => Math.hypot(q.x - g.x, (q.y - y) * 0.82) < q.r + g.r + 2.5); i++) y += 2.5;
    g.y = y; puestas.push(g);
  }
  const alto = Math.ceil(Math.max(70, ...puestas.map((g) => g.y + g.r + 4))), meses = [];
  const lugar = (f) => m + (Math.min(total, Math.max(0, L.diasEntre(desde, f))) / total) * (W - 2 * m);
  for (let i = 0; i < 13; i++) {
    const f = L.sumarMeses(`${desde.slice(0, 7)}-01`, i), x = lugar(f), fin = lugar(L.sumarMeses(f, 1));
    if (fin - x < 12) continue; // El primer mes y el último pueden quedar a medias: sin sitio, sin letra.
    meses.push(`<path class="g-tic" d="M${x.toFixed(1)} 6v5"/><text x="${((x + fin) / 2).toFixed(1)}" y="0">${L.MES[Number(f.slice(5, 7)) - 1][0].toUpperCase()}</text>`);
  }
  puestas.sort((a, b) => a.x - b.x);
  return `<svg class="goteo" viewBox="0 -9 ${W} ${alto + 9}" role="img" aria-label="${gs.length} días de cobro repartidos por el año">${meses.join('')}<path class="g-linea" d="M${m} 11H${W - m}"/>
  <path class="g-hilo" d="${puestas.map((g) => `M${g.x.toFixed(1)} 11V${(g.y - 1.7 * g.r).toFixed(1)}`).join('')}"/>${puestas.map((g, i) => `<g class="g g-${g.estado}" style="--i:${i}"><path d="${gota(g.x, g.y, g.r)}"/></g>`).join('')}</svg>`;
}

export function barras(e, meses, elegido, texto, anterior) {
  const max = Math.max(1, ...meses.map((m) => Math.max(m.total, 0)), ...(anterior ?? []).map((m) => m.total)), pc = (v) => `${Math.max(0, (v / max) * 100).toFixed(2)}%`;
  const mejor = meses.reduce((a, b) => (b.total > a.total ? b : a), meses[0]);
  return `<div class="barras" style="--n:${meses.length}" role="group" aria-label="Cobros por mes">${meses.map((m, i) => {
    const n = L.MES[Number(m.mes.slice(5)) - 1], marcado = elegido === m.mes, rotulo = marcado || (!elegido && m === mejor && m.total > 0);
    return `<button data-h="mes" data-v="${m.mes}" aria-pressed="${marcado}" class="${elegido && !marcado ? 'apagada' : ''}" aria-label="${n}: ${texto(m.total)}">
      <span class="b-hueco">${anterior ? `<i class="b-antes" style="bottom:${pc(anterior[i].total)}"></i>` : ''}<span class="b-pila" style="height:${pc(m.total)}">${rotulo ? `<em class="${i < 2 ? 'izq' : i > 9 ? 'der' : ''}">${texto(m.total)}</em>` : ''}
      ${['previsto', 'confirmado', 'cobrado'].map((x) => (m[x] > 0 ? `<i class="e-${x}" style="flex:${m[x].toFixed(2)}"></i>` : '')).join('')}</span></span><span>${n[0].toUpperCase()}</span></button>`;
  }).join('')}</div>`;
}

// Evolución de la cartera. Se recorre con el dedo (el movimiento lo lleva app.js).
export const RANGOS = [['1M', 31], ['3M', 92], ['6M', 183], ['1A', 366], ['5A', 1830], ['Todo', 1e5]];
export function linea(historia, rango, hoy, aria, { moneda = '', marcas = [] } = {}) {
  const dias = RANGOS.find((r) => r[0] === rango)?.[1] ?? 366, p = historia.filter(([f, v]) => v > 0 && L.diasEntre(f, hoy) <= dias);
  if (p.length < 5) return '';
  const W = 343, H = 132, t0 = p[0][0], T = Math.max(1, L.diasEntre(t0, p.at(-1)[0])), vs = p.map((x) => x[1]), min = Math.min(...vs), max = Math.max(...vs), alto = max - min || max * 0.01 || 1;
  const xy = p.map(([f, v]) => [(L.diasEntre(t0, f) / T) * (W - 8) + 4, H - 10 - ((v - min) / alto) * (H - 24)]), d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''), [ux, uy] = xy.at(-1), clase = vs.at(-1) >= vs[0] ? 'sube' : 'baja';
  return `<svg class="linea-g ${clase}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${aria}" data-moneda="${moneda}" data-linea='${JSON.stringify(p.map(([f, v], i) => [f, Math.round(v * 1000) / 1000, Math.round(xy[i][0]), Math.round(xy[i][1])]))}'>
  <defs><linearGradient id="bajo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
  <path fill="url(#bajo)" d="${d}L${ux.toFixed(1)} ${H}L4 ${H}Z"/><path class="trazo" d="${d}"/>${marcas.filter((m) => m[0] >= t0 && m[0] <= p.at(-1)[0]).map(([f, compra]) => { const i = p.findIndex((x) => x[0] >= f); return `<circle class="marca-op ${compra ? 'compra' : 'venta'}" cx="${xy[i][0].toFixed(1)}" cy="${xy[i][1].toFixed(1)}" r="4.5"/>`; }).join('')}<circle class="punta" cx="${ux.toFixed(1)}" cy="${uy.toFixed(1)}" r="4"/><g class="cursor" hidden><path d="M0 0V${H}"/><circle r="5"/></g></svg>`;
}
