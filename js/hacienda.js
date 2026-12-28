// Todo lo que pide la Renta, con el cambio oficial de cada día. Sin pantalla, para poder probarlo.
import * as L from './logica.js';

/* ---------- Cambio oficial: Banco Central Europeo ---------- */
const clave = (m, f) => `${m}|${f}`;
// Euros por cada unidad de la moneda en esa fecha, o null si aún no se tiene.
export const oficial = (e, moneda, fecha) => { if (moneda === 'EUR') return 1; const x = e.bce[clave(moneda, fecha)]; return x ? 1 / x[0] : null; };
export function faltanCambios(e, hoy) {
  const s = new Set(), mira = (m, f) => { if (m !== 'EUR' && /^[A-Z]{3}$/.test(m ?? '') && L.esFecha(f) && f <= hoy && !e.bce[clave(m, f)]) s.add(clave(m, f)); };
  for (const o of [...e.operaciones, ...e.manuales, ...e.cobros, ...e.intereses]) mira(o.moneda, o.fecha);
  for (const c of Object.values(e.cierres)) for (const p of c.lista) mira(p.moneda, c.fecha);
  return [...s].sort();
}
// Se piden años enteros: así nadie puede deducir qué días compró o cobró.
export function direccionesBCE(faltan) {
  const por = new Map();
  for (const k of faltan) { const [m, f] = k.split('|'), a = f.slice(0, 4); por.set(a, (por.get(a) ?? new Set()).add(m)); }
  return [...por].map(([a, ms]) => `https://data-api.ecb.europa.eu/service/data/EXR/D.${[...ms].sort().join('+')}.EUR.SP00.A?startPeriod=${Number(a) - 1}-12-15&endPeriod=${Number(a) + 1}-01-15&format=csvdata&detail=dataonly`);
}
export function leerBCE(csv) {
  const [cab, ...filas] = csv.trim().split(/\r?\n/).map((l) => l.split(',')), n = (k) => cab.indexOf(k), [m, f, v] = [n('CURRENCY'), n('TIME_PERIOD'), n('OBS_VALUE')], t = {};
  if (m < 0 || f < 0 || v < 0) throw new Error('El Banco Central Europeo ha contestado algo que no se entiende.');
  for (const x of filas) if (Number(x[v]) > 0) (t[x[m]] ??= []).push([x[f], Number(x[v])]);
  for (const l of Object.values(t)) l.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return t;
}
export const direccionReserva = (url) => { const [, ms, de, a] = /D\.([A-Z+]+)\.EUR.*startPeriod=([\d-]+)&endPeriod=([\d-]+)/.exec(url); return `https://api.frankfurter.dev/v2/rates?base=EUR&quotes=${ms.replaceAll('+', ',')}&from=${de}&to=${a}&providers=ECB`; };
export function leerReserva(l) {
  const t = {};
  for (const x of l) if (x.base === 'EUR' && x.rate > 0) (t[x.quote] ??= []).push([x.date, x.rate]);
  for (const k of Object.values(t)) k.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return t;
}
// Los días sin mercado valen el último cambio publicado. No se guarda hasta estar seguros de que ese día no va a salir otro.
export function guardarBCE(e, tabla, faltan) {
  let n = 0;
  for (const k of faltan) {
    const [m, f] = k.split('|'), l = tabla[m] ?? [], x = l.findLast((d) => d[0] <= f);
    if (!x || (x[0] !== f && !l.some((d) => d[0] > f))) continue;
    e.bce[k] = [x[1], x[0]]; n++;
  }
  return n;
}

/* ---------- Ventas: salen primero las acciones más antiguas (FIFO) ---------- */
export const esFondo = (e, id) => e.empresas[id]?.tipo === 'ETF';
export function ventas(e) {
  const por = new Map(), mete = (o, clase) => { if (!por.has(o.empresa)) por.set(o.empresa, []); por.get(o.empresa).push({ ...o, clase }); };
  e.eventos.forEach((o) => mete(o, 'gratis'));
  e.operaciones.forEach((o) => mete(o, 'informe'));
  e.manuales.forEach((o) => mete(o, o.gratis ? 'gratis' : 'mano'));
  const salida = [];
  for (const [id, ops] of por) {
    ops.sort((a, b) => (a.fecha !== b.fecha ? (a.fecha < b.fecha ? -1 : 1) : (a.hora ?? '') < (b.hora ?? '') ? -1 : (a.hora ?? '') > (b.hora ?? '') ? 1 : 0));
    // Lo que ya tenía antes del primer informe: no se sabe cuándo ni a cuánto lo compró, pero es lo primero que se vende.
    const inicial = L.cantidadEn(e, id, L.sumarDias(ops[0].fecha, -1)), lotes = inicial > 1e-6 ? [{ fecha: '', queda: inicial }] : [], hay = () => lotes.reduce((t, l) => t + l.queda, 0);
    for (const o of ops) {
      if (o.clase === 'gratis') {
        // Acciones gratis o split: el coste se reparte entre todas y conservan la fecha de las antiguas.
        const antes = hay(), k = antes ? (antes + o.cant) / antes : 1;
        for (const l of lotes) { l.queda *= k; if (l.cant) l.cant *= k; }
        continue;
      }
      if (o.cant > 0) { lotes.push({ fecha: o.fecha, queda: o.cant, cant: o.cant, coste: o.cant * o.precio + (o.comision || 0), moneda: o.moneda }); continue; }
      let resta = -o.cant;
      const partes = [];
      while (resta > 1e-6 && lotes.length) {
        const l = lotes[0], n = Math.min(l.queda, resta);
        partes.push({ fecha: l.fecha, cant: n, coste: l.fecha ? (l.coste * n) / l.cant : null, moneda: l.moneda });
        l.queda -= n; resta -= n;
        if (l.queda < 1e-6) lotes.shift();
      }
      if (resta > 1e-6) partes.push({ fecha: '', cant: resta, coste: null });
      salida.push(cuenta(e, id, o, partes, ops, hay()));
    }
  }
  return salida.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
}
function cuenta(e, id, o, partes, ops, quedan) {
  const v = { empresa: id, fecha: o.fecha, cant: -o.cant, precio: o.precio, moneda: o.moneda, mano: o.clase === 'mano', partes, neto: -o.cant * o.precio - (o.comision || 0), cambio: oficial(e, o.moneda, o.fecha) };
  const sabe = partes.every((p) => p.fecha), igual = partes.every((p) => p.moneda === o.moneda), rc = partes.map((p) => (p.fecha ? oficial(e, p.moneda, p.fecha) : null));
  // Sin el informe del año de la compra, vale lo que ganó según el bróker, que también usa las más antiguas.
  v.coste = sabe && igual ? partes.reduce((t, p) => t + p.coste, 0) : !sabe && typeof o.ganado === 'number' && o.clase === 'informe' ? v.neto - o.ganado : null;
  v.origen = sabe ? 'propio' : v.coste !== null ? 'broker' : 'falta';
  v.transmision = v.cambio ? v.neto * v.cambio : null;
  // Acciones: se resta en su moneda y se pasa a euros con el cambio del día de la venta (DGT V1740-17 y V2422-20).
  v.a = v.cambio && v.coste !== null ? v.coste * v.cambio : null;
  // Fondos y ETF: cada compra con el cambio de su día (DGT V0775-21).
  v.b = sabe && rc.every(Boolean) ? partes.reduce((t, p, i) => t + p.coste * rc[i], 0) : null;
  v.regla = o.moneda !== 'EUR' && (esFondo(e, id) || (sabe && !igual)) ? 'fecha' : 'venta';
  v.adquisicion = v.regla === 'fecha' ? v.b : v.a;
  v.ganancia = v.transmision !== null && v.adquisicion !== null ? v.transmision - v.adquisicion : null;
  if (v.ganancia < 0) {
    // Una pérdida no cuenta todavía si compró de la misma empresa dos meses antes o después y las conserva.
    const de = L.sumarMeses(o.fecha, -2), a = L.sumarMeses(o.fecha, 2), compras = ops.filter((x) => x.clase !== 'gratis' && x.cant > 0 && x.fecha >= de && x.fecha <= a), despues = compras.some((x) => x.fecha > o.fecha), antes = compras.filter((x) => x.fecha <= o.fecha);
    v.dosMeses = despues || (quedan > 1e-6 && antes.length > 0 && (antes.length > 1 || L.cantidadEn(e, id, L.sumarDias(de, -1)) > 0));
  }
  return v;
}

/* ---------- Dividendos ---------- */
// Lo máximo que otro país puede quedarse según su convenio con España. Tabla de la Agencia Tributaria, 15/12/2026.
const CONVENIO = { CN: 0.1, HK: 0.1, JP: 0.1, MX: 0.1, IL: 0.1, SG: 0.05 };
for (const p of ['US', 'GB', 'FR', 'DE', 'NL', 'BE', 'IT', 'CH', 'PT', 'IE', 'LU', 'AT', 'SE', 'NO', 'FI', 'PL', 'CA', 'AU', 'KR', 'BR', 'ZA', 'IN']) CONVENIO[p] = 0.15;
export function dividendos(e, anio) {
  const lista = [], paises = new Map();
  for (const c of e.cobros) {
    if (!c.fecha.startsWith(anio)) continue;
    const k = oficial(e, c.moneda, c.fecha), usa = k ?? (c.mano ? L.cambioEn(e, c.moneda, c.fecha) : c.cambio), pais = c.pais || '';
    const d = { empresa: c.empresa, fecha: c.fecha, pais, moneda: c.moneda, enMoneda: c.bruto, cambio: k, bruto: c.bruto * usa, ret: c.ret * usa, gastos: c.tasa * usa, calculado: !!c.calculado, ajuste: !!c.ajuste };
    lista.push(d);
    const p = paises.get(pais) ?? { pais, bruto: 0, ret: 0, gastos: 0, porEmpresa: new Map() }, x = p.porEmpresa.get(c.empresa) ?? { bruto: 0, ret: 0 };
    p.bruto += d.bruto; p.ret += d.ret; p.gastos += d.gastos; x.bruto += d.bruto; x.ret += d.ret;
    p.porEmpresa.set(c.empresa, x); paises.set(pais, p);
  }
  const porPais = [...paises.values()].map(({ porEmpresa, ...p }) => {
    // En España lo retenido se descuenta entero; fuera, hasta el tope del convenio.
    const tope = CONVENIO[p.pais];
    p.tope = p.pais === 'ES' ? null : tope ?? null;
    p.recupera = p.pais === 'ES' ? 0 : [...porEmpresa.values()].reduce((t, x) => t + Math.max(0, tope === undefined ? x.ret : Math.min(x.ret, x.bruto * tope)), 0);
    return p;
  }).sort((a, b) => b.bruto - a.bruto);
  return { lista, porPais };
}

/* ---------- El año entero ---------- */
const suma = (l, f) => l.reduce((t, x) => t + (f(x) ?? 0), 0);
export const anios = (e, hoy) => [...new Set([...e.cobros, ...e.operaciones, ...e.manuales, ...e.intereses].map((x) => x.fecha.slice(0, 4)).concat(hoy.slice(0, 4)))].filter((a) => a <= hoy.slice(0, 4)).sort().reverse();
export function resumen(e, anio, hoy) {
  const d = dividendos(e, anio), v = ventas(e).filter((x) => x.fecha.startsWith(anio)), i = e.intereses.filter((x) => x.fecha.startsWith(anio)).map((x) => ({ ...x, euros: x.importe * (oficial(e, x.moneda, x.fecha) ?? L.cambio(e, x.moneda)) })), c = e.cierres[anio];
  const cierre = c && { ...c, lista: c.lista.map((p) => ({ ...p, valor: p.cant * p.precio * (oficial(e, p.moneda, c.fecha) ?? L.cambio(e, p.moneda)) })).sort((a, b) => b.valor - a.valor) };
  const fuera = d.porPais.filter((p) => p.pais !== 'ES'), esp = d.porPais.find((p) => p.pais === 'ES');
  // Días del año sin informe del bróker: desde ahí solo hay apuntes de la app.
  let sin = `${anio}-01-01`;
  for (const x of e.informes) if (x.desde <= sin && x.hasta >= sin) sin = L.sumarDias(x.hasta, 1);
  const fin = anio === hoy.slice(0, 4) ? L.sumarDias(hoy, -1) : `${anio}-12-31`;
  return {
    anio, dividendos: d.lista, paises: d.porPais, ventas: v, intereses: i, cierre, divisas: e.divisas.filter((x) => x.fecha.startsWith(anio)),
    bruto: suma(d.porPais, (p) => p.bruto), gastos: suma(d.porPais, (p) => p.gastos), retenidoFuera: suma(fuera, (p) => p.ret), recupera: suma(fuera, (p) => p.recupera), retenidoEspana: esp?.ret ?? 0,
    transmision: suma(v, (x) => (x.ganancia === null ? 0 : x.transmision)), adquisicion: suma(v, (x) => (x.ganancia === null ? 0 : x.adquisicion)), gana: suma(v, (x) => x.ganancia), interes: suma(i, (x) => x.euros), valorCierre: cierre ? suma(cierre.lista, (p) => p.valor) : 0,
    faltan: { cambios: faltanCambios(e, hoy).filter((k) => k.split('|')[1].startsWith(anio)).length, calculados: d.lista.filter((x) => x.calculado).length, ventas: v.filter((x) => x.origen === 'falta').length, broker: v.filter((x) => x.origen === 'broker').length, dosMeses: v.filter((x) => x.dosMeses).length, desde: sin <= fin ? sin : null, fecha: v.some((x) => x.regla === 'fecha' && x.origen !== 'propio') },
  };
}
// La foto de lo que tenía al acabar el año, por si toca el modelo 720. Se va rehaciendo hasta el último día que abra la app.
export function fotoDelAnio(e, hoy) {
  const a = hoy.slice(0, 4), l = L.cartera(e);
  if (e.cierres[a]?.exacto || !l.length) return;
  e.cierres[a] = { fecha: hoy, lista: l.map((p) => ({ empresa: p.id, cant: p.cant, precio: p.precio, moneda: p.moneda })) };
}

/* ---------- Hoja para Excel ---------- */
const n = (x, d = 2) => (x === null || x === undefined ? '' : (Math.round(x * 10 ** d) / 10 ** d).toFixed(d).replace('.', ','));
const t = (s) => { const x = String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/^(?=[=+@-])/, "'"); return /[;"]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
const f = (x) => (x ? x.split('-').reverse().join('/') : '');
export function hoja(e, r, pais = (p) => p) {
  const nom = (id) => t(e.empresas[id] ? L.empresa(e, id).nombre : id), isin = (id) => (/^[A-Z]{2}\w{10}$/.test(id) ? id : ''), diaCambio = (m, d) => f(e.bce[clave(m, d)]?.[1]), l = [];
  const pon = (...x) => l.push(x.join(';')), hueco = () => l.push('');
  pon(`Datos para la Renta de ${r.anio}`); pon('Cambio oficial del Banco Central Europeo. Datos de apoyo: compruébalos antes de presentar.'); hueco();
  pon('RESUMEN', 'Euros'); pon('Dividendos brutos', n(r.bruto)); pon('Comisiones de cobro', n(r.gastos)); pon('Retenido en España', n(r.retenidoEspana)); pon('Retenido en otros países', n(r.retenidoFuera)); pon('De eso, tope por convenio', n(r.recupera)); pon('Intereses', n(r.interes)); pon('Ventas: valor de transmisión', n(r.transmision)); pon('Ventas: valor de adquisición', n(r.adquisicion)); pon('Ventas: ganancia o pérdida', n(r.gana)); hueco();
  pon('DIVIDENDOS POR PAÍS', 'Bruto', 'Retenido', 'Tope del convenio', 'Recuperable como máximo', 'Comisiones'); for (const p of r.paises) pon(t(pais(p.pais)), n(p.bruto), n(p.ret), p.tope === null ? '' : `${p.tope * 100}%`, n(p.recupera), n(p.gastos)); hueco();
  pon('DIVIDENDOS UNO A UNO', 'Empresa', 'ISIN', 'País', 'Moneda', 'Bruto en su moneda', 'Cambio oficial (moneda por euro)', 'Día del cambio', 'Bruto en euros', 'Retenido en euros', 'Comisión en euros', 'Dato'); for (const d of r.dividendos) pon(f(d.fecha), nom(d.empresa), isin(d.empresa), t(pais(d.pais)), d.moneda, n(d.enMoneda), d.cambio ? n(1 / d.cambio, 4) : '', diaCambio(d.moneda, d.fecha), n(d.bruto), n(d.ret), n(d.gastos), d.calculado ? 'Calculado por la app' : d.ajuste ? 'Ajuste de retención' : 'Exacto'); hueco();
  pon('VENTAS', 'Empresa', 'ISIN', 'Acciones', 'Moneda', 'Cobrado en su moneda (ya sin comisión)', 'Coste en su moneda (con comisión)', 'Cambio oficial (moneda por euro)', 'Transmisión en euros', 'Adquisición en euros', 'Ganancia o pérdida', 'Cómo se pasa a euros', 'Adquisición con el cambio de cada compra', 'Aviso'); for (const v of r.ventas) pon(f(v.fecha), nom(v.empresa), isin(v.empresa), n(v.cant, 4), v.moneda, n(v.neto), n(v.coste), v.cambio ? n(1 / v.cambio, 4) : '', n(v.transmision), n(v.adquisicion), n(v.ganancia), v.moneda === 'EUR' ? '' : v.regla === 'fecha' ? 'Cada operación con el cambio de su día' : 'La diferencia, con el cambio del día de la venta', n(v.b), t([v.origen === 'falta' && 'Falta saber cuándo se compró', v.origen === 'broker' && 'Coste según el bróker', v.dosMeses && 'Pérdida con recompra en dos meses: revisar'].filter(Boolean).join('. '))); hueco();
  pon('DE QUÉ COMPRA SALE CADA VENTA', 'Empresa', 'Fecha de compra', 'Acciones', 'Coste en su moneda', 'Cambio oficial de la compra', 'Coste en euros de aquel día'); for (const v of r.ventas) for (const p of v.partes) pon(f(v.fecha), nom(v.empresa), p.fecha ? f(p.fecha) : 'No se sabe', n(p.cant, 4), n(p.coste), p.fecha && e.bce[clave(p.moneda, p.fecha)] ? n(e.bce[clave(p.moneda, p.fecha)][0], 4) : '', p.fecha && oficial(e, p.moneda, p.fecha) ? n(p.coste * oficial(e, p.moneda, p.fecha)) : ''); hueco();
  const compras = [...e.operaciones, ...e.manuales].filter((o) => o.cant > 0 && o.fecha.startsWith(r.anio)).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  pon('COMPRAS', 'Empresa', 'ISIN', 'Acciones', 'Precio', 'Moneda', 'Comisión', 'Cambio oficial (moneda por euro)', 'Total en euros'); for (const o of compras) { const k = oficial(e, o.moneda, o.fecha); pon(f(o.fecha), nom(o.empresa), isin(o.empresa), n(o.cant, 4), n(o.precio, 4), o.moneda, n(o.comision || 0), k ? n(1 / k, 4) : '', k ? n((o.cant * o.precio + (o.comision || 0)) * k) : ''); }
  if (r.intereses.length) { hueco(); pon('INTERESES', 'Concepto', 'Moneda', 'Importe', 'Euros'); for (const x of r.intereses) pon(f(x.fecha), t(x.concepto), x.moneda, n(x.importe), n(x.euros)); }
  if (r.divisas.length) { hueco(); pon('CAMBIOS DE MONEDA (sin calcular ganancia)', 'Par', 'Cantidad', 'Precio'); for (const x of r.divisas) pon(f(x.fecha), t(x.par), n(x.cant), n(x.precio, 5)); }
  if (r.cierre) { hueco(); pon(`ACCIONES EL ${f(r.cierre.fecha)}`, 'ISIN', 'Acciones', 'Precio', 'Moneda', 'Valor en euros'); for (const p of [...r.cierre.lista].sort(L.porNombre(e, (x) => x.empresa))) pon(nom(p.empresa), isin(p.empresa), n(p.cant, 4), n(p.precio, 4), p.moneda, n(p.valor)); pon('Total', '', '', '', '', n(r.valorCierre)); }
  return `\uFEFF${l.join('\r\n')}`;
}
