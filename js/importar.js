// Lee el informe de actividad (CSV en inglés) de Interactive Brokers. Todo pasa en el móvil: no sale nada.
export function leerCSV(texto) {
  const filas = [];
  let fila = [], campo = '', dentro = false;
  const t = texto.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else dentro = false; } else campo += c;
    } else if (c === '"') dentro = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n') { fila.push(campo.replace(/\r$/, '')); filas.push(fila); fila = []; campo = ''; }
    else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

const num = (s) => { const n = Number(String(s ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const dia = (s) => String(s ?? '').slice(0, 10);
const MESES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const fechaLarga = (s) => {
  const m = /([A-Za-z]+) (\d+), (\d{4})/.exec(s ?? ''), i = m ? MESES.indexOf(m[1].toLowerCase()) : -1;
  return i < 0 ? null : `${m[3]}-${String(i + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
};
const redondo = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

const SOBRA = /[\s,-]+(inc|corp|co|co\/the|plc|ltd|limited|sa|s\.a|ag|ag-reg|reg|nv|se|spa|cdi|adr|sp adr|spon adr|spons adr|a\/s|cl [abc]|b|the|holdings?|group holding|companies|company)\.?$/i;
export function nombreBonito(s) {
  let n = String(s ?? '').trim().replace(/[\s&-]+$/, '');
  for (let i = 0; i < 4; i++) { const m = n.replace(SOBRA, ''); if (m === n || m.length < 3) break; n = m.replace(/[\s&-]+$/, ''); }
  return n.split(/(\s+|-|\/)/).map((p) => (/^[A-Z]{1,4}$/.test(p) && !/[AEIOU]/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())).join('');
}

export const MERCADOS = {
  NYSE: 'EE. UU.', NASDAQ: 'EE. UU.', ARCA: 'EE. UU.', AMEX: 'EE. UU.', BATS: 'EE. UU.', PINK: 'EE. UU.', SEHK: 'Hong Kong', LSE: 'Londres', LSEETF: 'Londres',
  BM: 'España', IBIS: 'Alemania', IBIS2: 'Alemania', FWB: 'Alemania', SBF: 'Francia', AEB: 'Países Bajos', ASX: 'Australia', BVME: 'Italia', EBS: 'Suiza',
  TSE: 'Canadá', TSEJ: 'Japón', SGX: 'Singapur', CPH: 'Dinamarca', SFB: 'Suecia', OSE: 'Noruega', HEX: 'Finlandia', 'ENEXT.BE': 'Bélgica', BVL: 'Portugal', WSE: 'Polonia',
};

export function leerInforme(texto) {
  const filas = leerCSV(texto), sec = {};
  let cab = {};
  for (const [s, clase, ...v] of filas) {
    if (clase === 'Header') { cab[s] = v; continue; }
    if (!cab[s]) continue;
    const o = { _: clase };
    cab[s].forEach((k, i) => { if (k && !(k in o)) o[k] = v[i]; });
    (sec[s] ??= []).push(o);
  }
  const de = (s) => sec[s] ?? [], campo = (s, k) => de(s).find((r) => r['Field Name'] === k)?.['Field Value'];
  const [desde, hasta] = (campo('Statement', 'Period') ?? '').split(' - ').map(fechaLarga);
  if (!desde || !sec['Financial Instrument Information']) {
    throw new Error(/^\uFEFF?(Statement|Extracto|Informe|Estado),/.test(texto)
      ? 'El informe no trae lo necesario. Descárgalo en inglés, en CSV, y del tipo "Activity Statement" con un año entero.'
      : 'Este archivo no es un informe de actividad de Interactive Brokers en CSV.');
  }
  const fin = hasta ?? desde, base = campo('Account Information', 'Base Currency') || 'EUR';

  // Empresas. Los símbolos cambian de un sitio a otro (BATS y BATSl): se unen por su código internacional.
  const empresas = {}, porSimbolo = {}, madre = {};
  const limpio = (s) => String(s ?? '').trim().replace(/^\d{14}(?=[A-Z])/, '');
  for (const r of de('Financial Instrument Information')) {
    if (r['Asset Category'] !== 'Stocks' || !r['Security ID']) continue;
    const id = r['Security ID'], simbolos = r.Symbol.split(',').map(limpio), corto = limpio(r.Underlying) || simbolos[0];
    empresas[id] = { id, simbolo: corto, nombre: r.Type === 'ETF' ? r.Description.trim() : nombreBonito(r.Description), tipo: r.Type, bolsa: r['Listing Exch'], mercado: MERCADOS[r['Listing Exch']] ?? 'Otros' };
    for (const s of [...simbolos, corto]) porSimbolo[s] ??= id;
  }
  // Los derechos de dividendo cuentan como dividendo de su empresa.
  for (const r of de('Corporate Actions')) {
    const m = /^([^()\s]+)\s*\((\w{12})\).*\(([^,()]+),.*,\s*(\w{12})\)/.exec(r.Description ?? '');
    if (m && m[2] !== m[4] && empresas[m[2]]) { madre[m[4]] = m[2]; porSimbolo[limpio(m[3])] = m[2]; }
  }
  const idDe = (codigo, simbolo) => {
    const s = limpio(simbolo);
    let id = madre[codigo] ?? (empresas[codigo] ? codigo : null) ?? Object.keys(empresas).find((k) => codigo?.length === 9 && k.slice(2, 11) === codigo) ?? porSimbolo[s];
    if (!id && s.includes('.')) id = porSimbolo[s.split('.')[0]];
    if (id && madre[id]) id = madre[id];
    if (!id && codigo) { id = codigo; empresas[id] = { id, simbolo: s, nombre: s, tipo: '', bolsa: '', mercado: 'Otros' }; porSimbolo[s] = id; }
    return id;
  };
  const accion = (r) => r['Asset Category'] === 'Stocks';

  // Cambios de divisa a la moneda de la cuenta.
  const cambios = { [base]: 1 };
  let previo = null;
  for (const r of de('Open Positions')) {
    if (r._ !== 'Total') continue;
    if (previo && r.Currency === base && previo.Currency !== base && num(previo.Value)) cambios[previo.Currency] = num(r.Value) / num(previo.Value);
    previo = r;
  }
  for (const r of de('Forex Balances')) if (r['Asset Category'] === 'Forex' && num(r['Close Price'])) cambios[r.Description] = num(r['Close Price']);
  // En los cobros se usa el cambio que aplicó el bróker, para que los totales cuadren con su informe.
  const cambioDe = (s) => {
    const c = {};
    let total = 0, mon = null;
    for (const r of de(s)) {
      if (r.Currency === 'Total') total = num(r.Amount);
      else if (r.Currency === `Total in ${base}`) { if (mon && total) c[mon] = num(r.Amount) / total; }
      else if (/^[A-Z]{3}$/.test(r.Currency)) mon = r.Currency;
    }
    return (m) => c[m] ?? cambios[m] ?? 1;
  };

  // Posiciones de hoy.
  const latente = {}, realizado = {};
  for (const r of de('Realized & Unrealized Performance Summary')) {
    if (!accion(r)) continue;
    const id = idDe(null, r.Symbol);
    if (!id) continue;
    latente[id] = (latente[id] ?? 0) + num(r['Unrealized Total']);
    if (num(r['Realized Total'])) realizado[id] = redondo((realizado[id] ?? 0) + num(r['Realized Total']));
  }
  const antes = new Set(de('Mark-to-Market Performance Summary').filter((r) => accion(r) && num(r['Prior Quantity']) > 0).map((r) => idDe(null, r.Symbol)));
  const posiciones = {};
  for (const r of de('Open Positions')) {
    if (r._ !== 'Data' || r.DataDiscriminator !== 'Summary' || !accion(r)) continue;
    const id = idDe(null, r.Symbol), moneda = r.Currency, valor = num(r.Value) * (cambios[moneda] ?? 1);
    if (!id) continue;
    posiciones[id] = { cant: num(r.Quantity), precio: num(r['Close Price']), moneda, coste: num(r['Cost Basis']), costeBase: redondo(valor - (latente[id] ?? 0)), veterana: antes.has(id) };
  }

  const operaciones = [];
  for (const r of de('Trades')) {
    if (r._ !== 'Data' || r.DataDiscriminator !== 'Order' || !accion(r)) continue;
    const id = idDe(null, r.Symbol);
    if (id) operaciones.push({ empresa: id, fecha: dia(r['Date/Time']), hora: r['Date/Time'].slice(12, 20), cant: num(r.Quantity), precio: num(r['T. Price']), moneda: r.Currency, comision: Math.abs(num(r['Comm/Fee'])), ganado: num(r['Realized P/L']) });
  }

  // Cambios de moneda hechos por él, por si Hacienda pregunta.
  const divisas = de('Trades').filter((r) => r._ === 'Data' && r.DataDiscriminator === 'Order' && r['Asset Category'] === 'Forex').map((r) => ({ fecha: dia(r['Date/Time']), par: r.Symbol, cant: num(r.Quantity), precio: num(r['T. Price']), moneda: r.Currency }));
  // Splits y acciones recibidas gratis: cambian cuántas hay sin haberlas comprado.
  const eventos = [];
  for (const r of de('Corporate Actions')) {
    if (r._ !== 'Data' || !accion(r) || !num(r.Quantity) || num(r.Proceeds)) continue;
    const id = /,\s*(\w{12})\)\s*$/.exec(r.Description ?? '')?.[1];
    if (empresas[id] && !madre[id]) eventos.push({ empresa: id, fecha: dia(r['Date/Time'] || r['Report Date']), cant: num(r.Quantity), texto: r.Description.trim() });
  }
  const intereses = [...de('Interest'), ...de('Broker Interest Paid'), ...de('Broker Interest Received')].filter((r) => r._ === 'Data' && /^[A-Z]{3}$/.test(r.Currency) && num(r.Amount)).map((r) => ({ fecha: dia(r.Date), moneda: r.Currency, importe: num(r.Amount), concepto: r.Description?.trim() ?? '' }));

  // Fechas de corte de cada pago, y dividendos anunciados que aún no han llegado.
  const grupos = new Map();
  for (const r of de('Change in Dividend Accruals')) {
    if (!accion(r) || /ADR/.test(r.Code ?? '')) continue;
    const id = idDe(null, r.Symbol), pago = dia(r['Pay Date']);
    if (!id || !pago) continue;
    const k = `${id}|${pago}|${r.Currency}`, g = grupos.get(k) ?? { empresa: id, pago, ex: '', moneda: r.Currency, bruto: 0, ret: 0, tasa: 0, cant: 0, porAccion: 0 };
    g.bruto += num(r['Gross Amount']); g.ret += num(r.Tax); g.tasa += num(r.Fee);
    if (num(r['Gross Amount']) > 0) { g.ex = dia(r['Ex Date']); g.cant = num(r.Quantity); g.porAccion = num(r['Gross Rate']); } else g.ex ||= dia(r['Ex Date']);
    grupos.set(k, g);
  }
  const anunciados = [...grupos.values()].filter((g) => g.pago >= fin && g.bruto > 0.03).map((g) => ({ ...g, bruto: redondo(g.bruto), ret: redondo(g.ret), tasa: redondo(g.tasa) }));

  // Cobros con su retención.
  const cobros = new Map(), cd = cambioDe('Dividends'), cr = cambioDe('Withholding Tax'), ct = cambioDe('Fees');
  const partir = (s) => { const m = /^(\S+?)\s*\((\w+)\)\s*(.*)$/.exec(s ?? ''); return m && { id: idDe(m[2], m[1]), resto: m[3], porAccion: num(/ [A-Z]{3} ([\d.]+)/.exec(m[3])?.[1]) }; };
  const clave = (p, f) => `${p.id}|${f}|${p.porAccion}`;
  for (const r of de('Dividends')) {
    const p = /^[A-Z]{3}$/.test(r.Currency) && partir(r.Description);
    if (!p) continue;
    const k = clave(p, r.Date), c = cobros.get(k);
    if (c) { c.bruto = redondo(c.bruto + num(r.Amount)); continue; }
    cobros.set(k, { empresa: p.id, fecha: r.Date, ex: [...grupos.values()].find((g) => g.empresa === p.id && g.pago === r.Date)?.ex ?? '', moneda: r.Currency, porAccion: p.porAccion, bruto: num(r.Amount), ret: 0, tasa: 0, cambio: cd(r.Currency), cambioRet: cr(r.Currency), extra: /bonus|special/i.test(p.resto), pais: p.id.slice(0, 2) });
  }
  const restar = (s, que, cambio) => {
    for (const r of de(s)) {
      const p = /^[A-Z]{3}$/.test(r.Currency) && partir(r.Description);
      if (!p || (s === 'Fees' && !/Cash Dividend/.test(p.resto))) continue;
      const k = clave(p, r.Date), pais = /- ([A-Z]{2}) tax/i.exec(p.resto)?.[1];
      let c = cobros.get(k);
      // Regularizaciones de pagos de otros años: sin dividendo, solo el ajuste de retención.
      if (!c) cobros.set(k, c = { empresa: p.id, fecha: r.Date < desde ? desde : r.Date, ex: '', moneda: r.Currency, porAccion: 0, bruto: 0, ret: 0, tasa: 0, cambio: cambio(r.Currency), cambioRet: cambio(r.Currency), ajuste: true, pais: p.id.slice(0, 2) });
      c[que] = redondo(c[que] - num(r.Amount));
      if (pais) c.pais = pais;
    }
  };
  restar('Withholding Tax', 'ret', cr);
  restar('Fees', 'tasa', ct);

  const nav = (k) => num(campo('Change in NAV', k)), total = de('Net Asset Value').find((r) => r['Asset Class']?.trim() === 'Stock');
  return {
    desde, hasta: fin, base, empresas, posiciones, operaciones, eventos, divisas, intereses, anunciados, cobros: [...cobros.values()].filter((c) => c.bruto || c.ret || c.tasa), cambios,
    efectivo: num(de('Net Asset Value').find((r) => r['Asset Class']?.trim() === 'Cash')?.['Current Total']),
    historia: total ? [[desde, num(total['Prior Total'])], [fin, num(total['Current Total'])]].filter((h) => h[1]) : [],
    resumen: { desde, hasta: fin, realizado, valorInicial: num(total?.['Prior Total']), valor: num(total?.['Current Total']), aportado: nav('Deposits & Withdrawals'), comisiones: 0 - nav('Commissions'), dividendos: nav('Dividends'), retenido: 0 - nav('Withholding Tax') },
  };
}
