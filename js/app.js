// Estado, guardado, navegación y botones.
import * as L from './logica.js';
import * as V from './vistas.js';
import * as Vivo from './vivo.js';
import * as H from './hacienda.js';
import { leerInforme, MERCADOS } from './importar.js';
import { crearDirecto, probarClave } from './directo.js';

const CLAVE = 'goteo';
const $ = (id) => document.getElementById(id);
const vista = $('vista'), dialogo = $('dialogo');
const ui = { mes: null, cal: null, reparto: 'mercado', rango: '1A', noticias: 'todas', movidas: null, historia: {} };

/* ---------- Guardado ---------- */
let bloqueado = false;
function cargar() {
  let crudo = null;
  try {
    crudo = localStorage.getItem(CLAVE);
    return crudo ? L.sanear(JSON.parse(crudo)) : L.estadoInicial();
  } catch (err) {
    // Nunca se pisa algo que no se ha podido leer: se aparta para poder rescatarlo.
    console.error(err);
    try { if (crudo) { localStorage.setItem(`${CLAVE}-dañado-${Date.now()}`, crudo); localStorage.removeItem(CLAVE); } } catch { bloqueado = true; }
    setTimeout(() => avisar('No se pudieron leer los datos. Recupera tu copia en Ajustes.', 8000));
    return L.estadoInicial();
  }
}
let e = cargar();
function guardar() {
  if (bloqueado) { avisar('No se puede guardar en este móvil.', 6000); return false; }
  try { localStorage.setItem(CLAVE, JSON.stringify(e)); pendiente = false; return true; } catch (err) {
    console.error(err);
    avisar('No se pudo guardar. Libera espacio en el móvil.', 6000);
    return false;
  }
}
const cambio = () => { asentar(); guardar(); pintar(); };
// Lo que ocurre solo: pasar a cobrado lo que ya tocaba y hacer la foto de fin de año.
function asentar() {
  const hoy = L.hoyLocal();
  for (const p of L.pasarACobrados(e, hoy)) avisarDe({ tipo: 'cobro', empresa: p.empresa, pago: p.fecha, neto: p.neto });
  H.fotoDelAnio(e, hoy);
}

/* ---------- Conexión con el motor: va aparte de la cartera y no entra en las copias ---------- */
const CLAVE_MOTOR = 'goteo-motor';
let motor = null, fallo = '';
try { motor = JSON.parse(localStorage.getItem(CLAVE_MOTOR)); } catch { motor = null; }
const guardarMotor = (m) => { motor = m; if (m) localStorage.setItem(CLAVE_MOTOR, JSON.stringify(m)); else localStorage.removeItem(CLAVE_MOTOR); };
const CLAVE_DIRECTO = 'goteo-directo';
let claveDirecto = localStorage.getItem(CLAVE_DIRECTO) || '';
const estadoVivo = () => ({ conectado: !!motor, tiene: motor?.tiene, error: fallo, red: navigator.onLine, hora: e.vivo?.hora, avisos: e.mirado.avisos, conClave: !!claveDirecto, directo: directo.vivo, abiertas: Vivo.abiertas(e, Date.now()) });
addEventListener('storage', (ev) => { if (ev.key === CLAVE) { e = cargar(); pintar(); } });

/* ---------- Navegación ---------- */
const partes = () => location.hash.replace(/^#\/?/, '').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
const cambiarPor = (r) => { history.replaceState(null, '', '#/' + r); pintar(); };
history.scrollRestoration = 'manual';
let anterior = null, navegado = false;
const alturas = new Map();
function pintar() {
  const [ruta, id] = partes(), hoy = L.hoyLocal(), vacia = !Object.keys(e.empresas).length, vivo = estadoVivo();
  const v = vacia && !['ajustes', 'conectar'].includes(ruta) ? V.bienvenida() : {
    '': () => V.inicio(e, ui, hoy, vivo), dividendos: () => V.dividendos(e, ui, id || 'doce', hoy), calendario: () => V.calendario(e, ui, hoy), cartera: () => V.cartera(e, ui, hoy, vivo), empresa: () => V.ficha(e, id, hoy, vivo, ui), hacienda: () => V.hacienda(e, id, hoy), ajustes: () => V.ajustes(e, hoy, vivo),
    noticias: () => V.noticias(e, ui, vivo), conectar: () => V.conectar(e, vivo),
  }[ruta]?.();
  if (!v) return cambiarPor('');
  const clave = vacia ? 'vacia' : ruta, misma = clave === anterior?.clave && (ruta !== 'empresa' || id === anterior.id);
  if (misma) { const t = document.createElement('main'); t.innerHTML = v; morf(vista, t); } else vista.innerHTML = v;
  vista.classList.toggle('entra', !misma);
  contar(misma);
  $('menu').innerHTML = V.menu(ruta);
  $('menu').hidden = vacia || !['', 'dividendos', 'calendario', 'cartera', 'noticias'].includes(ruta);
  if (!misma) {
    scrollTo(0, alturas.get(`${ruta}/${id ?? ''}`) ?? 0);
    if (anterior) vista.focus({ preventScroll: true });
  }
  anterior = { clave, id, ruta };
  if (ruta === 'empresa' && !vacia) pedirHistoria(id);
}
// Cambia solo lo que es distinto. Así los precios se mueven sin que salte la pantalla ni se pierda un toque a medias.
function morf(a, b) {
  const viejos = [...a.childNodes], nuevos = [...b.childNodes];
  nuevos.forEach((n, i) => {
    const o = viejos[i];
    if (!o) return a.append(n);
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) return o.replaceWith(n);
    if (o.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name) && !(name === 'open' && o.nodeName === 'DETAILS')) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value && !(name === 'open' && o.nodeName === 'DETAILS')) o.setAttribute(name, value);
    morf(o, n);
  });
  viejos.slice(nuevos.length).forEach((x) => x.remove());
}
// Las cifras grandes suben o bajan contando hasta su valor nuevo.
const cifras = new Map(), quieto = matchMedia('(prefers-reduced-motion: reduce)');
function contar(mover) {
  const { dentro } = V.herramientas(e);
  for (const x of vista.querySelectorAll('[data-k]')) {
    const k = `${x.dataset.k}${e.ajustes.neto}`, a = Number(x.dataset.n), de = cifras.get(k)?.v ?? a;
    cancelAnimationFrame(cifras.get(k)?.cuadro);
    const c = { v: a, cuadro: 0 };
    cifras.set(k, c);
    if (!mover || quieto.matches || document.hidden || Math.abs(a - de) < 0.005) continue;
    const t0 = performance.now(), paso = (t) => { const p = Math.min(1, Math.max(0, t - t0) / 700), v = de + (a - de) * (1 - (1 - p) ** 3); if (p < 1) c.v = v; else c.v = a; if (!x.isConnected) return; x.innerHTML = dentro(c.v); if (p < 1) c.cuadro = requestAnimationFrame(paso); };
    x.innerHTML = dentro(de);
    c.cuadro = requestAnimationFrame(paso);
  }
}
addEventListener('hashchange', () => { navegado = true; if (dialogo.open) dialogo.close(); if (partes()[0] !== 'dividendos') ui.mes = null; if (!['cartera', 'empresa'].includes(partes()[0])) ui.orden = null; pintar(); });
addEventListener('scroll', () => { const [r, i] = partes(); if (anterior?.ruta === r) alturas.set(`${r}/${i ?? ''}`, scrollY); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(tic); directo.parar(); if (pendiente) guardar(); } else { asentar(); if (!ocupado()) pintar(); pintarBTC(); enchufar(); bitcoin(); divisas(); latido(); } });
addEventListener('online', () => { enchufar(); latido(); });
addEventListener('offline', () => { if (!ocupado()) pintar(); });

/* ---------- Avisos y ventanas ---------- */
let reloj;
function avisar(texto, ms = 3000) {
  $('aviso').textContent = texto;
  $('aviso').className = 'ver';
  clearTimeout(reloj);
  reloj = setTimeout(() => { $('aviso').className = ''; }, ms);
}
// Abre una ventana y devuelve { boton, datos }. revisar() puede devolver un error para no dejar cerrar.
// La respuesta se recoge al pulsar, no al cerrarse: el aviso de cierre llega tarde y se podría perder lo escrito.
let soltar = () => {};
const abrir = (html, revisar) => new Promise((ok) => {
  soltar();
  dialogo.innerHTML = html;
  const form = dialogo.querySelector('form');
  form.noValidate = true; // Los fallos se explican con nuestras palabras.
  soltar = () => ok({ boton: '', datos: {} });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const boton = ev.submitter?.value ?? 'si', d = new FormData(form), datos = Object.fromEntries(d);
    datos.meses = d.getAll('meses').map(Number);
    const fallo = boton === 'si' && revisar?.(datos);
    if (fallo) { const aviso = form.querySelector('.error'); aviso.textContent = fallo; aviso.scrollIntoView({ block: 'nearest' }); return; }
    ok({ boton, datos });
    dialogo.close();
  });
  if (!dialogo.open) dialogo.showModal();
  dialogo.scrollTop = 0;
  echarCuenta();
});
dialogo.addEventListener('close', () => { if (!dialogo.open) soltar(); });
dialogo.addEventListener('click', (ev) => { if (ev.target === dialogo) dialogo.close(); });
dialogo.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.name === 'empresa') { dialogo.querySelector('.nueva').hidden = !!t.value; const p = L.cartera(e).find((x) => x.id === t.value); dialogo.querySelector('[name="precio"]').value = p ? V.num(Math.round(p.precio * 1e4) / 1e4) : ''; }
  if (t.name === 'tipo') dialogo.querySelector('.conprecio').hidden = t.value === '0';
  if (t.name === 'bolsa') { const b = Vivo.BOLSAS.find((x) => x[0] === t.value); if (b) dialogo.querySelector('[name="moneda"]').value = b[2]; }
  echarCuenta();
  if (t.name !== 'meses') return;
  const fila = dialogo.querySelector(`[data-mes="${t.value}"]`), casilla = fila.querySelector('input');
  // Un mes nuevo empieza con el importe de otro ya escrito: casi todas pagan siempre lo mismo.
  if (t.checked && !casilla.value) casilla.value = [...dialogo.querySelectorAll('[data-mes]:not([hidden]) [name^="tasa"]')].at(-1)?.value ?? '';
  fila.hidden = !t.checked;
});
function echarCuenta() { const c = dialogo.querySelector('.cuenta'); if (c) c.textContent = V.totalOperacion(e, Object.fromEntries(new FormData(dialogo.querySelector('form')))); }
dialogo.addEventListener('input', echarCuenta);
const positivo = (s) => { const n = L.leerNumero(s); return n > 0 ? n : null; };

/* ---------- Archivos ---------- */
$('archivo').addEventListener('change', async (ev) => {
  const archivos = [...ev.target.files];
  ev.target.value = '';
  if (archivos.length) await recibir(archivos);
});
async function recibir(archivos) {
  const antes = structuredClone(e), hechos = [], fallos = [];
  let quitadas = 0;
  for (const a of archivos) {
    try {
      const texto = await a.text();
      if (texto.trimStart().startsWith('{')) {
        const nueva = L.leerCopia(texto);
        if (Object.keys(e.empresas).length && (await abrir(V.pregunta('¿Recuperar esta copia?', 'Se cambiará todo lo que tienes ahora por lo que hay en la copia.', 'Recuperar la copia'))).boton !== 'si') continue;
        e = nueva; hechos.push(conectarDe(texto) ? 'Cartera y conexiones listas.' : 'Copia recuperada.');
      } else {
        const r = L.fusionar(e, leerInforme(texto));
        if (r.repetido) { hechos.push('Ese informe ya estaba incluido en otro más completo.'); continue; }
        e = r.estado; quitadas += r.quitadas;
        hechos.push(r.reciente ? 'Cartera actualizada.' : 'Historial añadido.');
      }
    } catch (err) { console.error(err); fallos.push(err.message); }
  }
  asentar();
  if (hechos.length && !guardar()) { e = antes; pintar(); return; }
  pintar();
  if (fallos.length) avisar(fallos[0], 9000);
  else if (hechos.length) avisar(`${archivos.length > 1 ? `${hechos.length} archivos cargados.` : hechos[0]}${quitadas ? ` ${quitadas} apuntes a mano ya venían en el informe.` : ''}`, 4500);
  divisas();
  latido();
}
// El archivo para otro móvil lleva también las conexiones. Una copia normal no las trae.
function conectarDe(texto) {
  const { motor: m, directo: d } = JSON.parse(texto).conexion ?? {};
  if (/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(m?.url ?? '') && /^[\w-]{24,80}$/.test(m.clave ?? '')) guardarMotor(m);
  if (/^[\w-]{16,80}$/.test(d ?? '')) { localStorage.setItem(CLAVE_DIRECTO, d); claveDirecto = d; }
  if (!m && !d) return false;
  fallo = ''; miradoBTC = 0; e.mirado = { buscadas: e.mirado.buscadas }; enchufar(); bitcoin();
  return true;
}
async function pasarAMovil() {
  if ((await abrir(V.pregunta('Pasar todo a tu móvil', 'Se guarda un archivo con tu cartera y tus claves. Pásalo por cable USB, no por WhatsApp ni por correo, y bórralo del ordenador y del móvil al acabar.', 'Guardar el archivo'))).boton !== 'si') return;
  bajar(JSON.stringify({ ...JSON.parse(L.copia(e)), conexion: { motor, directo: claveDirecto || undefined } }), 'el-grifo-para-mi-movil.json', 'application/json');
  avisar('Guardado en Descargas: el-grifo-para-mi-movil.json', 6000);
}
function bajar(texto, nombre, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function guardarCopia() {
  const hoy = L.hoyLocal();
  bajar(L.copia({ ...e, copia: hoy }), `el-grifo-${hoy}.json`, 'application/json');
  e.copia = hoy;
  cambio();
  avisar('Copia guardada en Descargas.');
}

/* ---------- Cambio de divisas: solo se piden las siglas, nada de la cartera ---------- */
let pidiendo = false;
async function divisas() {
  oficiales();
  const monedas = [...new Set([...Object.keys(e.cambios), ...e.manuales.map((m) => m.moneda)])].filter((m) => m !== e.base && /^[A-Z]{3}$/.test(m));
  if (pidiendo || motor || !monedas.length || !navigator.onLine || (e.cambiosHoy?.mirado === L.hoyLocal() && monedas.every((m) => e.cambiosHoy.tasas[m]))) return;
  pidiendo = true;
  try {
    const r = await fetch(`https://api.frankfurter.dev/v2/rates?base=${e.base}&quotes=${monedas.join(',')}&providers=ECB`, { credentials: 'omit' });
    if (!r.ok) throw new Error(`Cambio de divisas: ${r.status}`);
    const l = await r.json(), tasas = {}, fecha = l[0]?.date;
    for (const x of l) if (x.rate > 0) tasas[x.quote] = 1 / x.rate;
    if (L.esFecha(fecha) && Object.keys(tasas).length) { e.cambiosHoy = { fecha, mirado: L.hoyLocal(), tasas }; guardar(); if (!dialogo.open) pintar(); }
  } catch (err) { console.warn(err); } finally { pidiendo = false; }
}

// Cambio oficial de cada día en que compró, vendió o cobró. Una vez guardado, no se vuelve a pedir.
// Si su servidor no contesta, los mismos datos oficiales se cogen de Frankfurter.
async function tablaBCE(url) {
  try {
    const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error(`Banco Central Europeo: ${r.status}`);
    return H.leerBCE(await r.text());
  } catch (err) {
    console.warn(err);
    const r = await fetch(H.direccionReserva(url), { credentials: 'omit', signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error(`Frankfurter: ${r.status}`);
    return H.leerReserva(await r.json());
  }
}
const intentos = new Map();
let mirandoBCE = false;
async function oficiales() {
  const faltan = H.faltanCambios(e, L.hoyLocal()).filter((k) => Date.now() - (intentos.get(k) ?? 0) > 36e5);
  if (mirandoBCE || !faltan.length || !navigator.onLine) return;
  mirandoBCE = true;
  try {
    for (const url of H.direccionesBCE(faltan)) {
      const anio = /startPeriod=(\d{4})/.exec(url)[1], suyos = faltan.filter((k) => Number(k.slice(4, 8)) === Number(anio) + 1);
      H.guardarBCE(e, await tablaBCE(url), suyos);
      suyos.forEach((k) => intentos.set(k, Date.now()));
    }
    guardar();
    if (!ocupado()) pintar();
  } catch (err) { console.warn(err); } finally { mirandoBCE = false; }
}

/* ---------- Datos en vivo ---------- */
// EE. UU. al segundo: cada tanda mueve precios y totales. Se guarda de vez en cuando para no gastar batería.
let guardado = 0, pendiente = false;
const directo = crearDirecto({
  alLlegar(ultimas) {
    const b = ultimas.get(Vivo.siglasBTC(e).directo);
    if (b) { pintarBTC(Vivo.guardarBTC(e, { ...b, d: true })); pendiente = true; }
    if (ocupado()) return;
    const movidas = Vivo.guardarOperaciones(e, ultimas);
    if (!Object.keys(movidas).length) return;
    ui.movidas = movidas;
    pintar();
    ui.movidas = null;
    pendiente = true;
    if (Date.now() - guardado > 3e4) { guardado = Date.now(); guardar(); }
  },
  alCambiar: () => { if (!ocupado()) pintar(); },
});
// Bitcoin no cierra nunca; las acciones de EE. UU., solo con su bolsa abierta.
const enchufar = () => { if (claveDirecto && navigator.onLine && !document.hidden) directo.poner(claveDirecto, [Vivo.siglasBTC(e).directo, ...(motor && Vivo.abierta('EE. UU.', Date.now()) ? Vivo.alInstante(e) : [])]); else directo.parar(); };
function pintarBTC(mov = '') { const b = $('btc'), v = V.bitcoin(e, Date.now()); b.hidden = !v; if (!v) return; b.innerHTML = v; const x = b.querySelector('b'); if (mov && !quieto.matches) x.classList.add(`late-${mov}`); }
// Precio de ahora y cierre de ayer, para saber cuánto sube o baja hoy.
let miradoBTC = 0;
async function bitcoin() {
  if (!navigator.onLine || Date.now() - miradoBTC < 6e5) return;
  miradoBTC = Date.now();
  const s = Vivo.siglasBTC(e);
  try {
    if (claveDirecto) {
      const q = await (await fetch(`https://finnhub.io/api/v1/quote?symbol=${s.directo}&token=${encodeURIComponent(claveDirecto)}`, { credentials: 'omit', signal: AbortSignal.timeout(20000) })).json();
      pintarBTC(Vivo.guardarBTC(e, { p: q.c, ant: q.pc, t: Date.now(), d: true }));
    } else if (motor?.tiene?.version >= 2) {
      const hoy = L.hoyLocal(), dias = (await pedir('historia', { sigla: s.google, desde: L.sumarDias(hoy, -7) })).dias ?? [], ayer = dias.findLast(([f]) => f < hoy);
      if (ayer && e.btc?.moneda === s.moneda) { e.btc.ant = ayer[1]; pintarBTC(); }
    }
  } catch (err) { console.warn(err); }
}
// La gráfica de una empresa se pide al abrirla y se guarda mientras la app siga abierta.
async function pedirHistoria(id) {
  const p = L.cartera(e).find((x) => x.id === id), v = ui.historia[id];
  if (!p || !motor || !navigator.onLine || v?.pidiendo || (v && Date.now() - v.hora < 36e5)) return;
  if (!(motor.tiene?.version >= 2)) { if (!v) { ui.historia[id] = { antiguo: true, hora: Date.now() }; pintar(); } return; }
  ui.historia[id] = { ...v, pidiendo: true, hora: Date.now() };
  let dias = [];
  try {
    for (const sigla of Vivo.siglasDe(e, id)) { dias = Vivo.enSuMoneda(e, p, sigla, (await pedir('historia', { sigla, desde: `${new Date().getFullYear() - 5}-01-01` })).dias ?? []); if (dias.length) break; }
  } catch (err) { console.warn(err); }
  ui.historia[id] = { dias, hora: Date.now() };
  if (partes()[1] === id && !ocupado()) pintar();
}
let tic, latiendo = false, atareada = false;
// No se repinta mientras se escribe o se pasa el dedo por la gráfica.
const ocupado = () => dialogo.open || ui.arrastra || ['INPUT', 'SELECT'].includes(document.activeElement?.tagName);
async function pedir(que, extra = {}, con = motor) {
  let texto;
  try {
    const r = await fetch(con.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ que, clave: con.clave, ...extra }), credentials: 'omit', signal: AbortSignal.timeout(90000) });
    texto = await r.text();
  } catch (err) { console.warn(err); throw new Error('No se puede hablar con el motor'); }
  let d;
  try { d = JSON.parse(texto); } catch { throw new Error('El motor no contesta bien'); }
  if (d.error) throw Object.assign(new Error(d.error), { codigo: d.codigo });
  return d;
}
const toca = (que, horas) => Date.now() - (e.mirado[que] ?? 0) > horas * 36e5;
const anotar = (texto) => { const linea = `${V.fecha(L.hoyLocal())}: ${texto}`; e.mirado.avisos = [linea, ...(e.mirado.avisos ?? []).filter((x) => x !== linea)].slice(0, 5); };
async function precios() {
  const lista = Vivo.siglas(e);
  if (!lista.length) return;
  const btc = Vivo.siglasBTC(e).google, r = await pedir('precios', { siglas: [...lista, btc] });
  if (r.datos?.[btc]) pintarBTC(Vivo.guardarBTC(e, { p: r.datos[btc][0], t: r.hora }));
  ui.movidas = Vivo.guardarPrecios(e, r);
  // La gráfica va sumando un punto por día.
  const hoy = L.hoyLocal(), h = new Map(e.historia);
  h.set(hoy, L.cartera(e).reduce((t, p) => t + p.valor, 0));
  e.historia = [...h].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
const avisarDe = (n) => { if (!e.novedades.some((x) => x.tipo === n.tipo && x.empresa === n.empresa && x.pago === n.pago)) e.novedades = [n, ...e.novedades].slice(0, 30); };
async function anuncios() {
  if (!motor.tiene?.MASSIVE) return;
  const hoy = L.hoyLocal(), r = await pedir('dividendos', Vivo.pedirDividendos(e, hoy));
  Vivo.guardarDividendos(e, r, hoy).forEach(avisarDe);
  r.fallos?.slice(0, 2).forEach(anotar);
}
// Las que no salen en Massive: se lee la página de dividendos de la propia empresa.
async function paginas() {
  const lista = Vivo.pedirPaginas(e);
  if (!lista.length || !(motor.tiene?.version >= 2)) return;
  const r = await pedir('paginas', { lista });
  Vivo.guardarPaginas(e, r, L.hoyLocal()).forEach(avisarDe);
  r.fallos?.slice(0, 2).forEach(anotar);
}
// Busca en EE. UU. la sigla de una empresa de fuera. De una en una: el plan gratis deja cinco consultas por minuto.
async function buscarSigla() {
  if (!motor.tiene?.MASSIVE || !(motor.tiene.version >= 2)) return;
  const b = e.mirado.buscadas ??= {}, id = Vivo.porBuscar(e).find((x) => Date.now() - (b[x] ?? 0) > 90 * 864e5);
  if (!id) return;
  const r = await pedir('buscar', { isin: id, nombre: L.empresa(e, id).nombre });
  b[id] = Date.now();
  const s = Vivo.elegirSigla(e.empresas[id], r);
  if (s) { e.otc[id] = s; e.mirado.anuncios = 0; }
}
async function titulares() { Vivo.guardarNoticias(e, await pedir('noticias', { consultas: Vivo.pedirNoticias(e) }), Date.now()); }

const ver = () => { asentar(); guardar(); if (!ocupado()) pintar(); };
// Una vuelta: los precios, cada 45 segundos, o cada 5 minutos con todas las bolsas cerradas. Lo demás va por su lado.
async function latido(todo = false) {
  clearTimeout(tic);
  if (!motor || latiendo || document.hidden || !Object.keys(e.empresas).length) return;
  if (!navigator.onLine) { if (!ocupado()) pintar(); return; }
  latiendo = true;
  try {
    try { await precios(); fallo = ''; } catch (err) { console.warn(err); fallo = err.message; }
    ver();
    ui.movidas = null;
    if (!fallo) tareas(todo);
    enchufar();
    bitcoin();
  } finally { latiendo = false; clearTimeout(tic); tic = setTimeout(latido, Vivo.abiertas(e, Date.now()).length ? 45000 : 3e5); }
}
// Dividendos y noticias, cuando les toca. Un fallo en una no para las otras.
async function tareas(todo) {
  if (atareada) return;
  atareada = true;
  try {
    for (const [nombre, hacer, horas] of [['siglas', buscarSigla, 0], ['anuncios', anuncios, 8], ['paginas', paginas, 12], ['titulares', titulares, 0.5]]) {
      if (!(todo || toca(nombre, horas))) continue;
      try { await hacer(); e.mirado[nombre] = Date.now(); } catch (err) {
        console.warn(nombre, err);
        // Se reintenta en unos minutos, no en cada vuelta.
        e.mirado[nombre] = Date.now() - horas * 36e5 + 6e5;
        anotar(`${{ paginas: 'Dividendos', siglas: 'Siglas', anuncios: 'Dividendos', titulares: 'Noticias' }[nombre]}: ${err.message}`);
      }
      ver();
    }
  } finally { atareada = false; }
}
const FORMULARIO = {
  async motor(d) {
    const [url, clave] = d.motor.trim().split('#');
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('Esa dirección no es la del motor. Empieza por https://script.google.com y acaba en /exec.');
    const m = { url, clave: clave || (motor?.url === url && motor.clave) || [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('') };
    try { m.tiene = await pedir('emparejar', { clave: m.clave }, m); } catch (err) {
      throw new Error(err.codigo === 'ocupado' ? 'Ese motor ya está conectado a otra app. En la otra, pulsa «Copiar el código para otro móvil» y pega aquí ese código.' : `${err.message}. Comprueba que en «Quién tiene acceso» pusiste «Cualquier usuario».`);
    }
    guardarMotor(m); fallo = ''; e.mirado = {}; guardar();
    return 'Conectado. Empiezan a llegar los datos.';
  },
  async directo(d) {
    const c = d.clave.trim();
    if (!/^[\w-]{16,80}$/.test(c)) throw new Error('Pega aquí la clave entera.');
    await probarClave(c);
    localStorage.setItem(CLAVE_DIRECTO, c); claveDirecto = c; enchufar();
    return Vivo.abierta('EE. UU.', Date.now()) ? 'Conectado. Verás moverse los precios de EE. UU.' : 'Conectado. Se moverán en cuanto abra la bolsa de EE. UU.';
  },
  async massive(d) { return this.clave('MASSIVE', d); },
  async clave(k, d) {
    if (!d[k].trim()) throw new Error('Pega aquí la clave.');
    guardarMotor({ ...motor, tiene: await pedir('guardar', { claves: { [k]: d[k] } }) });
    await anuncios(); e.mirado.anuncios = Date.now(); guardar();
    return 'Guardada. Los dividendos anunciados saldrán como confirmados.';
  },
};
vista.addEventListener('submit', async (ev) => {
  const f = ev.target, hacer = f.dataset.f;
  if (!FORMULARIO[hacer]) return;
  ev.preventDefault();
  const boton = f.querySelector('button.principal'), aviso = f.querySelector('.error'), texto = boton.textContent;
  boton.disabled = true; boton.textContent = 'Un momento…'; aviso.textContent = '';
  try { const bien = await FORMULARIO[hacer](Object.fromEntries(new FormData(f))); document.activeElement?.blur(); anterior = null; pintar(); avisar(bien, 4500); latido(); } catch (err) { console.warn(err); aviso.textContent = err.message; } finally { boton.disabled = false; boton.textContent = texto; }
});
async function copiar(texto, bien) { try { await navigator.clipboard.writeText(texto); avisar(bien); } catch { const v = abrir(V.formCopiar(texto)); dialogo.querySelector('textarea').select(); await v; } }

/* ---------- Gráfica con el dedo ---------- */
function recorrer(ev) {
  const g = ev.target.closest?.('[data-linea]');
  if (!g) return;
  const p = JSON.parse(g.dataset.linea), caja = g.getBoundingClientRect(), x = ((ev.clientX - caja.left) / caja.width) * 343, d = p.reduce((a, b) => (Math.abs(b[2] - x) < Math.abs(a[2] - x) ? b : a)), c = g.querySelector('.cursor');
  ui.arrastra = true;
  c.removeAttribute('hidden');
  c.querySelector('path').setAttribute('transform', `translate(${d[2]} 0)`);
  c.querySelector('circle').setAttribute('transform', `translate(${d[2]} ${d[3]})`);
  $('lin-texto').innerHTML = `<b>${g.dataset.moneda ? V.mon(d[1], g.dataset.moneda) : V.herramientas(e).eur(d[1])}</b> el ${V.fecha(d[0], true)}`;
}
document.addEventListener('pointerdown', recorrer);
document.addEventListener('pointermove', recorrer);
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { ui.arrastra = false; });

/* ---------- Pasar de mes con el dedo ---------- */
let gesto = null;
const cadaMes = (v) => vista.querySelector(`[data-h="cal"][data-v="${v}"]`);
document.addEventListener('pointerdown', (ev) => {
  const caja = ev.pointerType !== 'mouse' && ev.isPrimary && ev.target.closest?.('.desliza');
  gesto = caja ? { caja, id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: ev.timeStamp, dx: 0, va: false } : null;
});
document.addEventListener('pointermove', (ev) => {
  if (!gesto || ev.pointerId !== gesto.id) return;
  const dx = ev.clientX - gesto.x, dy = ev.clientY - gesto.y;
  if (!gesto.va) {
    if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) { gesto = null; return; } // Está bajando por la página.
    if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    gesto.va = true;
  }
  ui.arrastra = true;
  gesto.dx = dx;
  // Si no hay más meses por ese lado, el calendario se resiste.
  const tope = cadaMes(dx < 0 ? 1 : -1)?.disabled;
  gesto.caja.style.transform = `translateX(${tope ? dx * 0.18 : dx}px)`;
  gesto.caja.style.opacity = tope ? 1 : Math.max(0.35, 1 - Math.abs(dx) / 420);
});
function soltarGesto(ev) {
  const g = gesto;
  if (!g || ev.pointerId !== g.id) return;
  gesto = null;
  if (!g.va) return;
  ui.arrastra = false;
  // El toque que acaba un deslizamiento no abre la empresa que quede debajo del dedo.
  const tragar = (c) => { c.preventDefault(); c.stopPropagation(); };
  document.addEventListener('click', tragar, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', tragar, true), 350);
  const v = g.dx < 0 ? 1 : -1, rapido = Math.abs(g.dx) / Math.max(1, ev.timeStamp - g.t) > 0.45, pasa = ev.type === 'pointerup' && (Math.abs(g.dx) > 70 || (rapido && Math.abs(g.dx) > 28)) && cadaMes(v) && !cadaMes(v).disabled;
  const desde = g.caja.style.transform, op = g.caja.style.opacity;
  g.caja.style.transform = g.caja.style.opacity = '';
  if (pasa) HACER.cal(v);
  if (quieto.matches) return;
  g.caja.animate(pasa ? [{ transform: `translateX(${v * 60}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: desde, opacity: op }, { transform: 'none', opacity: 1 }], { duration: pasa ? 240 : 180, easing: 'cubic-bezier(.2,.8,.3,1)' });
}
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, soltarGesto);

/* ---------- Botones ---------- */
// Acciones un día concreto, dejando ver si saldría en negativo.
const neto = (x, id, f) => L.cantidadEn({ ...x, manuales: [] }, id, f) + x.manuales.reduce((t, m) => t + (m.empresa === id && m.fecha <= f ? m.cant : 0), 0);
const HACER = {
  volver: () => { if (navegado) history.back(); else cambiarPor({ empresa: 'cartera', hacienda: 'ajustes' }[partes()[0]] ?? ''); },
  cargar: () => $('archivo').click(),
  guardarcopia: guardarCopia,
  paramovil: pasarAMovil,
  neto: () => { e.ajustes.neto = !e.ajustes.neto; cambio(); },
  ocultar: () => { e.ajustes.oculto = !e.ajustes.oculto; cambio(); },
  periodo: (v) => { ui.mes = null; cambiarPor(`dividendos/${v}`); },
  mes: (v) => { ui.mes = ui.mes === v ? null : v || null; pintar(); },
  orden: (v) => { ui.orden = v; pintar(); },
  rango: (v) => { ui.rango = v; pintar(); },
  noticias: (v) => { ui.noticias = v; pintar(); },
  btc() { e.ajustes.btc = e.ajustes.btc === 'EUR' ? 'USD' : 'EUR'; miradoBTC = 0; guardar(); pintarBTC(); enchufar(); bitcoin(); if (!claveDirecto) latido(); },
  verhoy: () => { ui.orden = 'hoy'; location.hash = '#/cartera'; },
  visto: () => { e.novedades = []; cambio(); },
  refrescar: () => { avisar('Actualizando…', 1500); latido(true); },
  rangof: (v) => { ui.rangoF = v; pintar(); },
  hacienda: (v) => cambiarPor(`hacienda/${v}`),
  hojahacienda: (v) => { bajar(H.hoja(e, H.resumen(e, v, L.hoyLocal()), V.pais), `hacienda-${v}.csv`, 'text/csv;charset=utf-8'); avisar('Guardado en Descargas. Ábrelo con Excel o con Hojas de cálculo.', 4500); },
  quitardirecto: () => { localStorage.removeItem(CLAVE_DIRECTO); claveDirecto = ''; directo.parar(); pintar(); },
  async mirarmotor() {
    try { guardarMotor({ ...motor, tiene: await pedir('estado') }); } catch (err) { return avisar(err.message, 5000); }
    ui.historia = {}; pintar();
    avisar(motor.tiene.version >= 2 ? 'Motor al día. Ya tienes las gráficas.' : 'Sigue el antiguo. Al implementar, elige «Nueva versión».', 5000);
  },
  llego(v) {
    const [id, f] = v.split('|'), p = L.pagos(e, L.hoyLocal()).find((x) => x.empresa === id && x.fecha === f && x.estado === 'previsto');
    if (!p) return;
    L.apuntarCobro(e, p); cambio(); divisas(); avisar('Apuntado como cobrado.');
  },
  async cobro(v) {
    const [id, f] = v.split('|'), hoy = L.hoyLocal(), previsto = f && L.pagos(e, hoy).find((x) => x.empresa === id && x.fecha === f && x.estado === 'previsto'), deAntes = f && !previsto && e.cobros.find((c) => c.empresa === id && c.fecha === f && c.mano);
    const moneda = deAntes?.moneda ?? previsto?.moneda ?? L.cartera(e).find((p) => p.id === id)?.moneda ?? [...e.operaciones, ...e.manuales, ...e.cobros].findLast((o) => o.empresa === id)?.moneda ?? e.base;
    const r = await abrir(V.formCobro(e, id, hoy, { moneda, fecha: f || undefined, ...previsto?.suyo, ...deAntes, deAntes: !!deAntes, previsto: !!previsto }), (d) => (!L.esFecha(d.fecha) || d.fecha > hoy ? 'Pon una fecha que no sea futura.' : !positivo(d.bruto) ? 'Escribe el bruto.' : [d.ret, d.tasa].some((x) => x.trim() && !(L.leerNumero(x) >= 0)) ? 'La retención o la comisión no es un número.' : (L.leerNumero(d.ret) ?? 0) + (L.leerNumero(d.tasa) ?? 0) > positivo(d.bruto) ? 'Lo quitado no puede ser más que el bruto.' : e.hasta && !L.deMano(id) && d.fecha <= e.hasta && !deAntes ? `Tu informe ya incluye los cobros hasta el ${V.fecha(e.hasta)}.` : ''));
    if (!['si', 'borrar'].includes(r.boton)) return;
    if (deAntes) e.cobros = e.cobros.filter((c) => c !== deAntes);
    if (r.boton === 'borrar') e.descartados.push({ empresa: id, fecha: f });
    else {
      const bruto = positivo(r.datos.bruto), base = previsto || deAntes || {}, cant = L.cantidadEn(e, id, base.ex ? L.sumarDias(base.ex, -1) : r.datos.fecha);
      L.apuntarCobro(e, { empresa: id, fecha: r.datos.fecha, ex: base.ex, moneda, porAccion: cant ? bruto / cant : 0, suyo: { bruto, ret: L.leerNumero(r.datos.ret) ?? 0, tasa: L.leerNumero(r.datos.tasa) ?? 0 } });
      // Si llegó otro día, el previsto de aquel ya no se espera.
      if (f && f !== r.datos.fecha) e.descartados.push({ empresa: id, fecha: f });
    }
    cambio(); divisas();
    avisar(r.boton === 'borrar' ? 'Quitado.' : 'Dividendo apuntado.');
  },
  async copiarmotor() { const r = await fetch('motor.txt'); await copiar(await r.text(), 'Motor copiado. Pégalo en Apps Script.'); },
  copiarcodigo: () => copiar(`${motor.url}#${motor.clave}`, 'Código copiado. Pégalo en el otro móvil, y no se lo pases a nadie.'),
  async desconectar() {
    if ((await abrir(V.pregunta('¿Desconectar?', 'Los precios dejarán de moverse. Tu cartera se queda como está.', 'Desconectar'))).boton !== 'si') return;
    guardarMotor(null); e.vivo = null; fallo = ''; cambio(); divisas();
  },
  reparto: (v) => { ui.reparto = v; pintar(); },
  cal: (v) => { ui.cal = L.sumarMeses(`${ui.cal ?? L.hoyLocal().slice(0, 7)}-01`, Number(v)).slice(0, 7); pintar(); },
  dia: (v) => {
    const f = vista.querySelectorAll(`[data-dia="${v}"]`);
    f.forEach((x) => { x.classList.remove('brilla'); void x.offsetWidth; x.classList.add('brilla'); });
    f[0]?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  },
  async meta() {
    const r = await abrir(V.formUno('Tu meta', '¿Cuánto quieres cobrar al mes en dividendos? Déjalo vacío para quitarla.', 'Euros al mes', e.ajustes.meta, true), (d) => d.v.trim() && !positivo(d.v) && 'Escribe una cantidad mayor que cero.');
    if (r.boton === 'si') { e.ajustes.meta = positivo(r.datos.v); cambio(); }
  },
  async nombre(id) {
    const r = await abrir(V.formUno('Nombre y sigla', '', 'Nombre', L.empresa(e, id).nombre, false, V.campoSigla(Vivo.siglasDe(e, id)[0], e.empresas[id].mercado === 'EE. UU.' ? null : e.otc[id] ?? '', e.webs[id])), (d) => (d.sigla.trim() && !/^[A-Z]{2,14}:[\w.-]{1,14}$/.test(d.sigla.trim().toUpperCase()) ? 'La sigla va con su bolsa delante, como BME:SAN o NASDAQ:AAPL.' : d.otc?.trim() && !/^[A-Z]{3,6}$/.test(d.otc.trim().toUpperCase()) ? 'La sigla de EE. UU. son solo letras, como NSRGF.' : d.web?.trim() && !/^https:\/\/[\w.-]+\.[a-z]{2,}\//i.test(d.web.trim()) ? 'La página tiene que empezar por https://' : ''));
    if (r.boton !== 'si') return;
    const n = r.datos.v.trim();
    if (n && n !== e.empresas[id].nombre) e.nombres[id] = n; else delete e.nombres[id];
    const s = r.datos.sigla.trim().toUpperCase();
    if (s !== (Vivo.siglasDe(e, id)[0] ?? '')) { if (s) e.siglas[id] = s; else delete e.siglas[id]; delete e.vivo?.precios?.[id]; }
    const w = r.datos.web?.trim();
    if (w !== undefined && w !== (e.webs[id] ?? '')) { if (w) e.webs[id] = w; else delete e.webs[id]; e.mirado.paginas = 0; }
    const o = r.datos.otc?.trim().toUpperCase();
    if (o !== undefined && o !== (e.otc[id] ?? '')) { if (o) e.otc[id] = o; else delete e.otc[id]; delete e.oficiales[id]; e.mirado.anuncios = 0; }
    cambio();
    latido();
  },
  async precio(id) {
    const p = L.cartera(e).find((q) => q.id === id);
    const r = await abrir(V.formUno('Precio de hoy', 'Vale hasta que cargues un informe más nuevo.', `Precio por acción (${p.moneda})`, p.precio, true), (d) => !positivo(d.v) && 'Escribe un precio mayor que cero.');
    if (r.boton === 'si') { e.precios[id] = { precio: positivo(r.datos.v), fecha: L.hoyLocal() }; cambio(); }
  },
  async plan(id) {
    const r = await abrir(V.formPlan(e, id, L.hoyLocal()), (d) => (!d.meses.length ? 'Marca al menos un mes.' : d.meses.some((m) => !positivo(d[`tasa${m}`])) ? 'Escribe cuánto paga en cada mes marcado.' : d.meses.some((m) => !(L.leerNumero(d[`dia${m}`]) >= 1 && L.leerNumero(d[`dia${m}`]) <= 31)) ? 'El día tiene que estar entre 1 y 31.' : !(L.leerNumero(d.ret || '0') >= 0 && L.leerNumero(d.ret || '0') < 100) ? 'La retención tiene que estar entre 0 y 99.' : ''));
    if (r.boton === 'si') e.planes[id] = { pagos: r.datos.meses.map((m) => ({ mes: m, dia: Math.round(L.leerNumero(r.datos[`dia${m}`])), tasa: positivo(r.datos[`tasa${m}`]) })), ret: (L.leerNumero(r.datos.ret || '0')) / 100 };
    else if (r.boton === 'no') e.planes[id] = { no: true };
    else if (r.boton === 'auto') delete e.planes[id];
    else return;
    cambio();
  },
  async operacion(v = '') {
    const [id, cual] = v.split('|'), hoy = L.hoyLocal(), vieja = cual && e.manuales.find((m) => m.id === cual), sin = vieja ? { ...e, manuales: e.manuales.filter((m) => m !== vieja) } : e;
    const r = await abrir(V.formOperacion(e, id, hoy, vieja), (d) => {
      if (!d.empresa && !d.nombre.trim()) return 'Escribe el nombre de la empresa.';
      if (!d.empresa && d.bolsa && !/^[\w. -]{1,14}$/.test(d.simbolo.trim())) return 'Escribe el símbolo, como AAPL o SAN.';
      if (!d.empresa && d.tipo !== '1') return 'Primero apunta la compra de esa empresa.';
      if (!positivo(d.cant)) return 'Escribe cuántas acciones.';
      if (d.tipo !== '0' && !positivo(d.precio)) return 'Escribe el precio por acción.';
      if (d.comision.trim() && !(L.leerNumero(d.comision) >= 0)) return 'La comisión no es un número.';
      if (!L.esFecha(d.fecha) || d.fecha > hoy) return 'Pon una fecha que no sea futura.';
      if (d.empresa && !L.deMano(d.empresa) && e.hasta && d.fecha <= e.hasta) return `Tu informe ya incluye las operaciones hasta el ${V.fecha(e.hasta)}.`;
      // Ni ese día ni después puede quedar en negativo.
      const cambia = positivo(d.cant) * (d.tipo === '-1' ? -1 : 1), dias = [d.fecha, ...sin.manuales.filter((m) => m.empresa === d.empresa && m.fecha > d.fecha).map((m) => m.fecha)], justo = Math.min(...dias.map((f) => neto(sin, d.empresa, f)));
      if (d.empresa && justo + cambia < -1e-6) return d.tipo === '-1' ? `Ese día solo tenías ${V.num(Math.max(0, justo))} acciones.` : 'Con esa cantidad no te salen las ventas que apuntaste después.';
      return '';
    });
    if (!['si', 'borrar'].includes(r.boton)) return;
    const d = r.datos;
    if (r.boton === 'borrar') {
      const quedan = e.manuales.filter((m) => m !== vieja), f = quedan.filter((m) => m.empresa === id).map((m) => m.fecha);
      if (f.some((x) => neto({ ...e, manuales: quedan }, id, x) < -1e-6)) return avisar('Antes borra la venta que hiciste después con esas acciones.', 5000);
      e.manuales = quedan;
      L.rehacerCobros(e, id);
      if (L.deMano(id) && !f.length && !e.cobros.some((c) => c.empresa === id)) { delete e.empresas[id]; delete e.planes[id]; delete e.siglas[id]; history.replaceState(null, '', '#/cartera'); }
      cambio(); avisar('Borrada.');
      return;
    }
    let emp = d.empresa;
    const bolsa = Vivo.BOLSAS.find((b) => b[0] === d.bolsa);
    if (!emp) {
      emp = `mano-${Date.now()}`;
      e.empresas[emp] = { id: emp, simbolo: (d.simbolo.trim() || d.nombre.trim().slice(0, 4)).toUpperCase(), nombre: d.nombre.trim(), tipo: d.etf ? 'ETF' : '', bolsa: d.bolsa, mercado: MERCADOS[d.bolsa] ?? 'Otros', pais: bolsa?.[3] ?? '' };
    }
    const moneda = vieja?.moneda ?? (d.empresa ? L.cartera(e).find((p) => p.id === emp)?.moneda ?? [...e.operaciones, ...e.manuales].findLast((o) => o.empresa === emp)?.moneda ?? e.base : d.moneda), gratis = d.tipo === '0';
    const nueva = { id: vieja?.id ?? `op-${Date.now()}`, empresa: emp, fecha: d.fecha, cant: positivo(d.cant) * (d.tipo === '-1' ? -1 : 1), precio: gratis ? 0 : positivo(d.precio), moneda, comision: gratis ? 0 : L.leerNumero(d.comision) ?? 0, ...(gratis && { gratis: true }) };
    e.manuales = vieja ? e.manuales.map((m) => (m === vieja ? nueva : m)) : [...e.manuales, nueva];
    L.rehacerCobros(e, emp);
    cambio();
    avisar(vieja ? 'Cambiada.' : { 1: 'Compra apuntada.', '-1': 'Venta apuntada.', 0: 'Acciones apuntadas.' }[d.tipo]);
    divisas();
    await latido(!d.empresa);
    if (!d.empresa && bolsa && motor && !fallo && navigator.onLine && e.vivo && !e.vivo.precios[emp]) avisar(`No encuentro el precio de ${e.empresas[emp].simbolo} en ${bolsa[1]}. Revisa el símbolo con el lápiz de su página.`, 8000);
  },
  async borrartodo() {
    if ((await abrir(V.pregunta('¿Borrar todo?', 'Se borran tu cartera, tus cobros y lo que hayas apuntado. No se puede deshacer sin una copia.', 'Borrar todo'))).boton !== 'si') return;
    e = L.estadoInicial();
    guardar();
    cambiarPor('');
  },
};
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-h]');
  if (b && !b.disabled) HACER[b.dataset.h]?.(b.dataset.v);
});

asentar();
pintar();
pintarBTC();
enchufar();
bitcoin();
divisas();
latido();
// Pide al móvil que no borre los datos si se queda sin espacio.
navigator.storage?.persist?.().catch(() => {});
// En el ordenador (localhost) no se activa, para ver los cambios al momento. Con ?sw se fuerza.
if ('serviceWorker' in navigator && (location.hostname !== 'localhost' || location.search.includes('sw'))) {
  const sw = navigator.serviceWorker;
  let nueva = false, habia = !!sw.controller;
  // La versión nueva entra sola, pero nunca mientras se escribe.
  const estrenar = () => { if (nueva && !ocupado()) { nueva = false; location.reload(); } };
  sw.addEventListener('controllerchange', () => { nueva = habia; habia = true; estrenar(); });
  addEventListener('hashchange', estrenar);
  sw.register('sw.js', { updateViaCache: 'none' }).then((r) => {
    // Al volver a la app sin haberla cerrado, el móvil no busca cambios: se le pide.
    document.addEventListener('visibilitychange', () => { estrenar(); if (!document.hidden && navigator.onLine) r.update().catch(() => {}); });
  }).catch(console.error);
}
