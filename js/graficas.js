// Dibujos hechos con código: la gota, las barras de los meses y la evolución.
import * as L from './logica.js';

export const gota = (x, y, r) => { const f = (n) => n.toFixed(1); return `M${f(x)} ${f(y - 1.7 * r)}C${f(x + 0.5 * r)} ${f(y - 0.95 * r)} ${f(x + r)} ${f(y - 0.45 * r)} ${f(x + r)} ${f(y + 0.1 * r)}A${f(r)} ${f(r)} 0 1 1 ${f(x - r)} ${f(y + 0.1 * r)}C${f(x - r)} ${f(y - 0.45 * r)} ${f(x - 0.5 * r)} ${f(y - 0.95 * r)} ${f(x)} ${f(y - 1.7 * r)}Z`; };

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
