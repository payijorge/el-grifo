// Cálculos puros: sin pantalla ni guardado, para poder probarlos.
export const VERSION_DATOS = 1;
export const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/* ---------- Fechas: siempre texto AAAA-MM-DD ---------- */
const MS = 86400000;
const ut = (f) => Date.parse(`${f}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const sumarDias = (f, n) => iso(ut(f) + n * MS);
export const diasEntre = (a, b) => Math.round((ut(b) - ut(a)) / MS);
export function sumarMeses(f, n) {
  const [a, m, d] = f.split('-').map(Number), t = a * 12 + m - 1 + n, aa = Math.floor(t / 12), mm = t % 12;
  return iso(Date.UTC(aa, mm, Math.min(d, new Date(Date.UTC(aa, mm + 1, 0)).getUTCDate())));
}
export const hoyLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// La bolsa no paga en fin de semana: se pasa al lunes.
const laborable = (f) => { const d = new Date(ut(f)).getUTCDay(); return d === 6 ? sumarDias(f, 2) : d === 0 ? sumarDias(f, 1) : f; };
export const esFecha = (f) => /^\d{4}-\d{2}-\d{2}$/.test(f ?? '') && !Number.isNaN(ut(f)) && iso(ut(f)) === f;

/* ---------- Estado ---------- */
export const estadoInicial = () => ({
  v: VERSION_DATOS, base: 'EUR', desde: null, hasta: null, efectivo: 0, empresas: {}, posiciones: {}, operaciones: [], cobros: [], anunciados: [],
  cambios: { EUR: 1 }, cambiosHoy: null, informes: [], manuales: [], precios: {}, planes: {}, nombres: {}, siglas: {}, otc: {}, webs: {},
  vivo: null, oficiales: {}, noticias: null, novedades: [], historia: [], mirado: {},
  // Para Hacienda: cambio oficial de cada día usado, acciones gratis o splits, intereses, cambios de moneda y la foto de fin de año.
  bce: {}, eventos: [], intereses: [], divisas: [], descartados: [], cierres: {},
  ajustes: { neto: true, oculto: false, meta: null, btc: 'USD', fuera: [] }, copia: null, btc: null,
});
export function sanear(x) {
  const e = estadoInicial();
  if (!x || typeof x !== 'object' || !x.empresas || typeof x.empresas !== 'object' || !x.posiciones) throw new Error('No es una copia de esta app.');
  if (x.v > VERSION_DATOS) throw new Error('La copia es de una versión más nueva de la app.');
  for (const k of Object.keys(e)) {
    if (x[k] === undefined || x[k] === null) continue;
    if (Array.isArray(e[k])) { if (Array.isArray(x[k])) e[k] = x[k]; } else if (e[k] !== null && typeof e[k] === 'object') { if (typeof x[k] === 'object') e[k] = { ...e[k], ...x[k] }; } else e[k] = x[k];
  }
  e.v = VERSION_DATOS;
  return e;
}

/* ---------- Unir informes ---------- */
// Una empresa apuntada a mano que luego sale en el informe es la misma: se juntan para no contarla dos veces.
function adoptar(e, inf) {
  const igual = (a, b) => a.replace(/^0+|[ .]/g, '').toUpperCase() === b.replace(/^0+|[ .]/g, '').toUpperCase();
  for (const x of Object.values(e.empresas)) {
    if (!deMano(x.id)) continue;
    const n = Object.values(inf.empresas).find((y) => igual(y.simbolo, x.simbolo) && (x.bolsa ? y.mercado === x.mercado : y.nombre.toLowerCase() === x.nombre.toLowerCase()));
    if (!n) continue;
    for (const k of ['manuales', 'cobros', 'descartados', 'novedades']) for (const o of e[k]) if (o.empresa === x.id) o.empresa = n.id;
    for (const m of [e.planes, e.nombres, e.siglas, e.otc, e.webs, e.oficiales, e.precios, e.vivo?.precios ?? {}]) if (x.id in m) { m[n.id] ??= m[x.id]; delete m[x.id]; }
    delete e.empresas[x.id];
  }
}
// El informe nuevo manda en sus fechas; lo de antes se conserva. Lo apuntado a mano que ya sale en el informe se quita.
export function fusionar(viejo, inf) {
  const e = structuredClone(viejo);
  if (e.informes.length && e.base !== inf.base) throw new Error(`Este informe está en ${inf.base} y tu cartera en ${e.base}.`);
  if (e.informes.some((i) => i.desde <= inf.desde && i.hasta >= inf.hasta && !(i.desde === inf.desde && i.hasta === inf.hasta))) return { estado: e, repetido: true, quitadas: 0, reciente: false };
  const fuera = (f) => f < inf.desde || f > inf.hasta;
  adoptar(e, inf);
  e.base = inf.base;
  e.empresas = { ...inf.empresas, ...e.empresas, ...(!e.hasta || inf.hasta >= e.hasta ? inf.empresas : {}) };
  // Lo que la app había calculado deja sitio al dato exacto del informe.
  e.cobros = [...e.cobros.filter((c) => fuera(c.fecha) || (c.mano && !inf.empresas[c.empresa])), ...inf.cobros].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  e.operaciones = [...e.operaciones.filter((o) => fuera(o.fecha)), ...inf.operaciones].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  for (const k of ['eventos', 'intereses', 'divisas']) e[k] = [...e[k].filter((x) => fuera(x.fecha)), ...(inf[k] ?? [])].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  if (inf.hasta.endsWith('-12-31')) e.cierres[inf.hasta.slice(0, 4)] = { fecha: inf.hasta, exacto: true, lista: Object.entries(inf.posiciones).map(([id, p]) => ({ empresa: id, cant: p.cant, precio: p.precio, moneda: p.moneda })) };
  e.informes = [...e.informes.filter((i) => !(i.desde >= inf.desde && i.hasta <= inf.hasta)), inf.resumen].sort((a, b) => (a.desde < b.desde ? -1 : 1));
  e.desde = !e.desde || inf.desde < e.desde ? inf.desde : e.desde;
  const reciente = !e.hasta || inf.hasta >= e.hasta;
  let quitadas = 0;
  if (reciente) {
    Object.assign(e, { hasta: inf.hasta, posiciones: inf.posiciones, anunciados: inf.anunciados, cambios: inf.cambios, efectivo: inf.efectivo });
    const antes = e.manuales.length;
    // Lo de empresas que el bróker no conoce (otro bróker, por ejemplo) se queda.
    e.manuales = e.manuales.filter((m) => m.fecha > inf.hasta || !inf.empresas[m.empresa]);
    quitadas = antes - e.manuales.length;
    for (const [id, p] of Object.entries(e.precios)) if (p.fecha <= inf.hasta && inf.posiciones[id]) delete e.precios[id];
  }
  const h = new Map(e.historia);
  for (const [f, v] of inf.historia ?? []) h.set(f, v);
  e.historia = [...h].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { estado: e, repetido: false, quitadas, reciente };
}

/* ---------- Cartera ---------- */
export const cambio = (e, moneda) => {
  if (moneda === e.base) return 1;
  const h = e.cambiosHoy;
  if (e.vivo?.cambios?.[moneda]) return e.vivo.cambios[moneda];
  return (h && (!e.hasta || h.fecha > e.hasta) && h.tasas?.[moneda]) || e.cambios[moneda] || h?.tasas?.[moneda] || 1;
};
// El cambio oficial del Banco Central Europeo de ese día si ya se guardó; si no, el de hoy.
export const cambioEn = (e, moneda, fecha) => { const x = moneda !== e.base && e.base === 'EUR' && e.bce[`${moneda}|${fecha}`]; return x ? 1 / x[0] : cambio(e, moneda); };
export const deMano = (id) => id.startsWith('mano-');
// De la A a la Z, sin que importen mayúsculas ni tildes.
export const alfabetico = (a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
// Primero las que tienen un número por sigla, como las de Hong Kong; dentro de cada grupo, por nombre.
const conNumero = (x) => /^\d/.test(x.simbolo);
export const ordenEmpresas = (a, b) => conNumero(b) - conNumero(a) || alfabetico(a.nombre, b.nombre);
export const porNombre = (e, id = (x) => x) => (a, b) => ordenEmpresas(empresa(e, id(a)), empresa(e, id(b)));
export const empresa = (e, id) => { const x = e.empresas[id]; return x && { ...x, nombre: e.nombres[id] || x.nombre }; };

export function cartera(e) {
  const m = new Map();
  for (const [id, p] of Object.entries(e.posiciones)) m.set(id, { id, ...p, fechaPrecio: e.hasta });
  for (const o of [...e.manuales].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))) {
    const p = m.get(o.empresa) ?? { id: o.empresa, cant: 0, precio: o.precio, moneda: o.moneda, coste: 0, costeBase: 0, veterana: false, fechaPrecio: o.fecha };
    const total = o.cant * o.precio + (o.comision || 0);
    if (o.cant > 0) {
      p.coste += total; p.costeBase += total * cambioEn(e, o.moneda, o.fecha);
    } else if (p.cant > 0) {
      const queda = Math.max(0, (p.cant + o.cant) / p.cant);
      p.coste *= queda; p.costeBase *= queda;
    }
    p.cant = Math.max(0, Math.round((p.cant + o.cant) * 1e6) / 1e6);
    m.set(o.empresa, p);
  }
  const lista = [];
  for (const p of m.values()) {
    if (!(p.cant > 0) || !e.empresas[p.id]) continue;
    const pr = e.precios[p.id];
    if (pr && pr.fecha >= (p.fechaPrecio ?? '')) { p.precio = pr.precio; p.fechaPrecio = pr.fecha; }
    const v = e.vivo?.precios?.[p.id];
    if (v && v.f >= (p.fechaPrecio ?? '') && !(pr && pr.fecha > v.f)) {
      p.precio = v.p; p.fechaPrecio = v.f; p.horaPrecio = v.h; p.vivo = true;
      p.diaPct = v.c ? v.p / v.c - 1 : 0;
      p.dia = v.c ? p.cant * (v.p - v.c) * cambio(e, p.moneda) : 0;
    }
    p.valor = p.cant * p.precio * cambio(e, p.moneda);
    p.gana = p.valor - p.costeBase;
    p.ganaPct = p.costeBase ? p.gana / p.costeBase : 0;
    lista.push(p);
  }
  return lista;
}
// Lo que se ha movido la cartera en la última sesión. Las bolsas que hoy no abrieron no cuentan.
export function movimiento(lista) {
  const v = lista.filter((p) => p.vivo), fecha = v.reduce((m, p) => (p.fechaPrecio > m ? p.fechaPrecio : m), ''), hoy = v.filter((p) => p.fechaPrecio === fecha), dia = hoy.reduce((t, p) => t + p.dia, 0), total = lista.reduce((t, p) => t + p.valor, 0);
  return v.length ? { fecha, dia, pct: total - dia ? dia / (total - dia) : 0, lista: hoy } : null;
}
// Acciones que había al acabar un día: se deshacen las operaciones posteriores del informe y se suman las apuntadas a mano.
export function cantidadEn(e, id, fecha) {
  let n = e.posiciones[id]?.cant ?? 0;
  for (const o of [...e.operaciones, ...e.eventos]) if (o.empresa === id && o.fecha > fecha) n -= o.cant;
  for (const o of e.manuales) if (o.empresa === id && o.fecha <= fecha) n += o.cant;
  return Math.max(0, Math.round(n * 1e6) / 1e6);
}
// Desde qué día hay que llevar los cobros por nuestra cuenta: hasta ahí llega el informe.
function finInforme(e, id) {
  if (e.hasta && !deMano(id)) return e.hasta;
  const f = e.manuales.filter((m) => m.empresa === id).map((m) => m.fecha).sort()[0];
  return f ? sumarDias(f, -1) : '9999-12-31';
}

/* ---------- Dividendos ---------- */
const RETENCION = { US: 0.15, ES: 0.19, FR: 0.25, DE: 0.26375, NL: 0.15, IT: 0.26, CH: 0.35, DK: 0.27, SE: 0.3, NO: 0.25, FI: 0.35, BE: 0.3, PT: 0.25, CA: 0.15, JP: 0.15, AU: 0.15, CN: 0.1 };
export function retencionDe(e, id) {
  const c = e.cobros.filter((x) => x.empresa === id && x.bruto > 0).at(-1);
  return c ? Math.max(0, Math.min(0.6, (c.ret * c.cambioRet) / (c.bruto * c.cambio))) : RETENCION[paisDe(e, id)] ?? 0;
}
const paisDe = (e, id) => e.empresas[id]?.pais || id.slice(0, 2);

// Dividendos que ha anunciado la propia empresa, según las fuentes automáticas.
const oficiales = (e, id) => (e.oficiales[id]?.lista ?? []).filter((d) => d.pago);
// Pagos normales ya vistos de una empresa, uno por fecha, con lo que pagó cada acción.
function vistos(e, id) {
  const m = new Map();
  const mete = (fecha, ex, tasa) => { const v = m.get(fecha); if (v) v.tasa += tasa; else m.set(fecha, { fecha, ex, tasa }); };
  for (const c of e.cobros) {
    if (c.empresa !== id || !(c.bruto > 0) || c.extra) continue;
    const n = c.porAccion || c.bruto / (cantidadEn(e, id, c.ex || c.fecha) || Infinity);
    if (n > 0) mete(c.fecha, c.ex, n);
  }
  for (const a of e.anunciados) if (a.empresa === id) mete(a.pago, a.ex, a.porAccion || a.bruto / a.cant);
  return [...m.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
}

// Adivina el próximo año a partir de lo que ya pagó. seguro: false cuando hay poco historial.
export function patron(e, p) {
  const plan = e.planes[p.id], ofi = oficiales(e, p.id).filter((d) => !d.extra && (!e.hasta || diasEntre(d.pago, e.hasta) < 400));
  // Lo que rellené yo de antemano (provisional) deja paso al dato de la empresa; lo escrito a mano, no.
  if (plan && !(plan.provisional && ofi.length)) return { origen: plan.no ? 'no' : 'mano', plan, seguro: true, veces: plan.no ? 0 : plan.pagos.length };
  const deEmpresa = ofi.map((d) => ({ fecha: d.pago, ex: d.ex, tasa: (d.tasa * cambio(e, d.moneda)) / cambio(e, p.moneda) }));
  const vis = vistos(e, p.id), v = deEmpresa.length >= vis.length && deEmpresa.length ? deEmpresa : vis, oficial = v === deEmpresa;
  if (!v.length) return { origen: p.veterana ? 'sin' : 'falta', seguro: false, veces: 0 };
  const ult = v.at(-1);
  if (e.hasta && diasEntre(ult.fecha, e.hasta) > 400) return { origen: 'sin', seguro: false, veces: 0 };
  let base = v.filter((x) => diasEntre(x.fecha, ult.fecha) < 350);
  const saltos = base.slice(1).map((x, i) => diasEntre(base[i].fecha, x.fecha)), tasas = base.map((x) => x.tasa);
  const parecidas = Math.max(...tasas) <= Math.min(...tasas) * 1.15;
  // Comprada hace poco y ya con ritmo trimestral: se completan los pagos que aún no se han visto.
  if (!oficial && !p.veterana && base.length > 1 && base.length < 4 && parecidas && saltos.every((s) => s >= 75 && s <= 105)) {
    base = [9, 6, 3, 0].map((n) => ({ fecha: sumarMeses(ult.fecha, -n), ex: ult.ex && sumarMeses(ult.ex, -n), tasa: ult.tasa }));
    return { origen: 'ritmo', base, seguro: true, veces: 4 };
  }
  // Si paga siempre lo mismo, cuenta lo último; si cada pago es distinto, se repite el de su época.
  if (base.length >= 3 && Math.max(...tasas) <= Math.min(...tasas) * 1.3) base = base.map((x) => ({ ...x, tasa: ult.tasa }));
  return { origen: oficial ? 'oficial' : 'historial', base, seguro: oficial || p.veterana || base.length > 1, veces: base.length };
}

// Dos fechas que hablan del mismo pago: la prevista casi nunca clava el día.
const cerca = (a, b, n) => Math.abs(diasEntre(a, b)) < n;
const llegado = (e, id, f, n) => e.cobros.some((c) => c.empresa === id && c.bruto > 0 && !c.extra && cerca(c.fecha, f, n)) || e.descartados.some((d) => d.empresa === id && cerca(d.fecha, f, n));
export function previstos(e, p, tope) {
  const pt = patron(e, p), desde = finInforme(e, p.id), salida = [];
  const mete = (fecha, ex, tasa, ret) => {
    if (fecha <= desde || fecha > tope) return;
    if (e.anunciados.some((a) => a.empresa === p.id && cerca(a.pago, fecha, 25)) || oficiales(e, p.id).some((d) => cerca(d.pago, fecha, 25)) || llegado(e, p.id, fecha, 20)) return;
    // Cobra quien ya tenía la acción antes de la fecha de corte.
    const cant = cantidadEn(e, p.id, ex ? sumarDias(ex, -1) : fecha);
    if (!(cant > 0)) return;
    const enMoneda = cant * tasa, bruto = enMoneda * cambio(e, p.moneda);
    salida.push({ empresa: p.id, fecha, ex, estado: 'previsto', porAccion: tasa, moneda: p.moneda, cant, bruto, ret: bruto * ret, neto: bruto * (1 - ret), seguro: pt.seguro, suyo: { bruto: enMoneda, ret: enMoneda * ret, tasa: 0 } });
  };
  if (pt.origen === 'mano') {
    const { pagos: suyos, ret } = pt.plan;
    for (let a = Number(desde.slice(0, 4)); a <= Number(tope.slice(0, 4)); a++) for (const x of suyos) { const mes = `${a}-${String(x.mes).padStart(2, '0')}-01`; mete(laborable(sumarDias(mes, Math.min(x.dia, diasEntre(mes, sumarMeses(mes, 1))) - 1)), '', x.tasa, ret ?? retencionDe(e, p.id)); }
  } else if (pt.base) {
    const ret = retencionDe(e, p.id);
    // Si ya tocaba repetir un pago y no llegó, se deja de esperar en los años siguientes.
    const fallo = (b) => { const f = sumarMeses(b.fecha, 12); return sumarDias(f, 25) <= desde && !llegado(e, p.id, f, 25) && !oficiales(e, p.id).some((d) => cerca(d.pago, f, 25)); };
    for (const b of pt.base.filter((x) => !fallo(x))) for (const k of [12, 24, 36]) mete(laborable(sumarMeses(b.fecha, k)), b.ex ? laborable(sumarMeses(b.ex, k)) : '', b.tasa, ret);
  }
  return salida;
}

// Todo junto: cobrado, confirmado y previsto, en la moneda de la cuenta y ordenado por fecha.
export function pagos(e, hoy) {
  const tope = `${Number(hoy.slice(0, 4)) + 1}-12-31`, salida = [];
  for (const c of e.cobros) {
    // En los del informe se respeta el cambio del bróker, para que los totales cuadren con él.
    const k = c.mano ? cambioEn(e, c.moneda, c.fecha) : c.cambio, bruto = c.bruto * k, ret = c.ret * (c.mano ? k : c.cambioRet) + c.tasa * k;
    salida.push({ empresa: c.empresa, fecha: c.fecha, ex: c.ex, estado: 'cobrado', porAccion: c.porAccion, moneda: c.moneda, bruto, ret, neto: bruto - ret, seguro: true, ajuste: !!c.ajuste, pais: c.pais, mano: c.mano, calculado: c.calculado });
  }
  for (const a of e.anunciados) {
    const k = cambio(e, a.moneda), bruto = a.bruto * k, ret = (a.ret + a.tasa) * k;
    if (!e.cobros.some((c) => c.empresa === a.empresa && (c.fecha === a.pago || (c.mano && cerca(c.fecha, a.pago, 10)))) && !e.descartados.some((d) => d.empresa === a.empresa && cerca(d.fecha, a.pago, 10))) salida.push({ empresa: a.empresa, fecha: a.pago, ex: a.ex, estado: 'confirmado', porAccion: a.porAccion, moneda: a.moneda, cant: a.cant, bruto, ret, neto: bruto - ret, seguro: true, suyo: { bruto: a.bruto, ret: a.ret, tasa: a.tasa } });
  }
  // También cuentan las que ya vendió: si las tenía antes del corte, cobra igual.
  const cart = new Map(cartera(e).map((p) => [p.id, p]));
  for (const m of e.manuales) if (!cart.has(m.empresa) && e.empresas[m.empresa]) cart.set(m.empresa, { id: m.empresa, cant: 0, moneda: m.moneda, veterana: false });
  for (const p of cart.values()) {
    const desde = finInforme(e, p.id);
    for (const d of oficiales(e, p.id)) {
      if (d.pago < desde || d.pago > tope) continue;
      if (e.anunciados.some((a) => a.empresa === p.id && cerca(a.pago, d.pago, 25)) || llegado(e, p.id, d.pago, 10)) continue;
      const cant = cantidadEn(e, p.id, sumarDias(d.ex, -1));
      if (!(cant > 0)) continue;
      const tipo = e.planes[p.id]?.ret ?? retencionDe(e, p.id), enMoneda = cant * d.tasa, bruto = enMoneda * cambio(e, d.moneda), ret = bruto * tipo;
      salida.push({ empresa: p.id, fecha: d.pago, ex: d.ex, estado: 'confirmado', porAccion: d.tasa, moneda: d.moneda, cant, bruto, ret, neto: bruto - ret, seguro: true, dicho: d.dicho, suyo: { bruto: enMoneda, ret: enMoneda * tipo, tasa: 0 } });
    }
    salida.push(...previstos(e, p, tope));
  }
  return salida.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : b.bruto - a.bruto));
}

/* ---------- Cobros que se apuntan solos ---------- */
export function apuntarCobro(e, p, mas = {}) {
  e.cobros.push({ empresa: p.empresa, fecha: p.fecha, ex: p.ex || '', moneda: p.moneda, porAccion: p.porAccion || 0, ...p.suyo, cambio: 1, cambioRet: 1, extra: false, pais: paisDe(e, p.empresa), mano: true, ...mas });
  e.cobros.sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
}
// Un dividendo anunciado cuyo día ya pasó se da por cobrado. Los que solo eran previsión esperan a que él diga si llegaron.
export function pasarACobrados(e, hoy) {
  const l = pagos(e, hoy).filter((p) => p.estado === 'confirmado' && p.fecha < hoy && (deMano(p.empresa) || p.fecha > (e.hasta ?? '')));
  for (const p of l) apuntarCobro(e, p, { calculado: true });
  return l;
}
// Si cambia una compra o una venta, lo que la app había calculado se rehace con las acciones que tenía de verdad ese día.
export function rehacerCobros(e, id) {
  e.novedades = e.novedades.filter((n) => n.tipo !== 'cobro' || n.empresa !== id);
  e.cobros = e.cobros.filter((c) => {
    if (c.empresa !== id || !c.calculado || !c.ex || !(c.porAccion > 0)) return true;
    const bruto = cantidadEn(e, id, sumarDias(c.ex, -1)) * c.porAccion, tipo = c.bruto ? c.ret / c.bruto : 0;
    c.bruto = bruto; c.ret = bruto * tipo;
    return bruto > 0;
  });
}
export const porComprobar = (lista, hoy) => lista.filter((p) => p.estado === 'previsto' && p.fecha < hoy);

export const importe = (e, p) => (e.ajustes.neto ? p.neto : p.bruto);
export const suma = (e, l) => l.reduce((t, p) => t + importe(e, p), 0);
export const futuros = (lista, hoy) => lista.filter((p) => p.estado !== 'cobrado' && p.fecha >= hoy);
// Periodo que se mira: 'doce' (los próximos doce meses) o un año.
export function enPeriodo(lista, per, hoy) {
  if (per === 'doce') { const fin = sumarMeses(hoy, 12); return futuros(lista, hoy).filter((p) => p.fecha < fin); }
  return lista.filter((p) => p.fecha.startsWith(per));
}
// Doce meses desde hoy tocan trece meses del calendario: el primero y el último van a medias y solo salen si tienen cobros.
export function mesesDe(per, hoy, lista = []) {
  if (per !== 'doce') return Array.from({ length: 12 }, (_, i) => `${per}-${String(i + 1).padStart(2, '0')}`);
  const m = Array.from({ length: 13 }, (_, i) => sumarMeses(`${hoy.slice(0, 7)}-01`, i).slice(0, 7)), hay = (x) => lista.some((p) => p.fecha.startsWith(x));
  if (!hay(m[12])) m.pop();
  if (m.length > 12 && !hay(m[0])) m.shift();
  return m;
}
export function porMeses(e, lista, meses) {
  return meses.map((m) => {
    const l = lista.filter((p) => p.fecha.startsWith(m)), s = (x) => suma(e, l.filter((p) => p.estado === x));
    return { mes: m, lista: l, cobrado: s('cobrado'), confirmado: s('confirmado'), previsto: s('previsto'), total: suma(e, l) };
  });
}
export function porEmpresa(e, lista) {
  const m = new Map();
  for (const p of lista) { const v = m.get(p.empresa) ?? { empresa: p.empresa, total: 0, veces: 0, seguro: true }; v.total += importe(e, p); if (!p.ajuste) v.veces++; v.seguro &&= p.seguro; m.set(p.empresa, v); }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export const anios = (e, hoy) => { const s = new Set(e.cobros.map((c) => c.fecha.slice(0, 4))); s.add(hoy.slice(0, 4)); s.add(String(Number(hoy.slice(0, 4)) + 1)); return [...s].sort().reverse(); };

export function reparto(e, lista, por) {
  const m = new Map(), total = lista.reduce((t, p) => t + p.valor, 0);
  for (const p of lista) { const k = por === 'moneda' ? p.moneda : empresa(e, p.id).mercado; m.set(k, (m.get(k) ?? 0) + p.valor); }
  return [...m].map(([nombre, valor]) => ({ nombre, valor, parte: total ? valor / total : 0 })).sort((a, b) => b.valor - a.valor);
}

export const leerNumero = (s) => { const t = String(s ?? '').trim().replace(/\s/g, ''); const n = Number(/,\d*$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t); return t && Number.isFinite(n) ? n : null; };
export const copia = (e) => JSON.stringify({ app: 'goteo', ...e, noticias: null, vivo: null, btc: null });
export function leerCopia(t) { let x; try { x = JSON.parse(t); } catch { throw new Error('Este archivo no se puede leer.'); } if (x?.app !== 'goteo') throw new Error('No es una copia de esta app.'); return sanear(x); }
