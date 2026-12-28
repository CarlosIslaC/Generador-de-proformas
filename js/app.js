import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, EMPRESA, NOTA_TOTAL_POR_DEFECTO } from './config.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const BORRADOR_KEY = 'proforma-borrador-v1';

let db = null;

/* =========================================================
   Utilidades
   ========================================================= */
const escapar = (txt) =>
  String(txt ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function fechaLarga(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const txt = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
    .format(new Date(y, m - 1, d))
    .replace(',', '');
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

function fechaCorta(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const formatoMonto = (n) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);

function leerMonto(txt) {
  let limpio = String(txt ?? '').replace(/[^\d.,-]/g, '');
  // "8000,50" o "8.000,50" (coma decimal) → 8000.50 ; "8,000.50" → 8000.50
  if (/,\d{1,2}$/.test(limpio)) limpio = limpio.replace(/\./g, '').replace(',', '.');
  else limpio = limpio.replace(/,/g, '');
  const n = Number.parseFloat(limpio);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

const numeroProforma = (n) => (n ? String(n).padStart(5, '0') : '—');

// Quita caracteres que rompen los filtros .or() de PostgREST
const limpiarBusqueda = (q) => q.replace(/[,()%*\\:"']/g, ' ').trim();

function mensaje(el, texto, tipo = '') {
  el.textContent = texto;
  el.className = `msg ${tipo}`;
}

function debounce(fn, ms = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

const textoNull = (v) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
};

/* =========================================================
   Estado del editor
   ========================================================= */
function proformaVacia() {
  return {
    id: null,
    numero: null,
    basada_en: null,
    basada_en_numero: null,
    cliente_id: null,
    cliente_nombre: '',
    cliente_documento: '',
    cliente_telefono: '',
    cliente_direccion: '',
    fecha: hoyISO(),
    trabajo: '',
    area: '',
    items: [{ titulo: '', descripcion: '' }],
    total: '',
    nota_total: NOTA_TOTAL_POR_DEFECTO,
  };
}

let actual = proformaVacia();

const campos = {
  cliente_nombre: $('#cli-nombre'),
  cliente_documento: $('#cli-documento'),
  cliente_telefono: $('#cli-telefono'),
  cliente_direccion: $('#cli-direccion'),
  fecha: $('#pf-fecha'),
  trabajo: $('#pf-trabajo'),
  area: $('#pf-area'),
  total: $('#pf-total'),
  nota_total: $('#pf-nota'),
};

// true cuando hay cambios sin guardar (o es una proforma nueva)
let modificado = false;

function pintarBotones() {
  const guardada = Boolean(actual.id) && !modificado;
  $('#btn-imprimir').hidden = !guardada;
  $('#btn-guardar-imprimir').hidden = guardada;
  $('#btn-guardar').hidden = guardada;
  $('#btn-guardar-imprimir').textContent = actual.id ? 'Guardar como nueva e imprimir' : 'Guardar e imprimir';
}

function cargarEnFormulario(p) {
  actual = { ...proformaVacia(), ...p };
  modificado = !actual.id;
  if (!actual.items?.length) actual.items = [{ titulo: '', descripcion: '' }];
  for (const [k, el] of Object.entries(campos)) {
    el.value = k === 'total' && actual.total !== '' && actual.total != null ? formatoMonto(actual.total) : actual[k] ?? '';
  }
  for (const el of Object.values(campos)) el.removeAttribute('aria-invalid');
  pintarItems();
  pintarEstadoEditor();
  pintarBotones();
  pintarClienteVinculado();
  renderPreview();
  cargarPreviasCliente();
  guardarBorrador();
}

function leerFormulario() {
  for (const [k, el] of Object.entries(campos)) actual[k] = el.value;
  actual.items = $$('#items .item').map((li) => ({
    titulo: $('.it-titulo', li).value,
    descripcion: $('.it-desc', li).value,
  }));
}

function pintarEstadoEditor() {
  const titulo = $('#editor-titulo');
  const estado = $('#editor-estado');
  if (actual.id) {
    titulo.textContent = `Proforma N.° ${numeroProforma(actual.numero)}`;
    estado.hidden = false;
    estado.textContent =
      'Estás viendo una proforma guardada. Puedes reimprimirla. Si cambias algo y guardas, se crea una proforma nueva; esta no se modifica.';
  } else {
    titulo.textContent = 'Nueva proforma';
    if (actual.basada_en) {
      estado.hidden = false;
      estado.textContent = `Usando como plantilla la proforma N.° ${numeroProforma(actual.basada_en_numero)}. Edita lo que necesites y guárdala: tendrá un número nuevo y la original no cambia.`;
    } else {
      estado.hidden = true;
    }
  }
}

/* ---------- Ítems ---------- */
function pintarItems() {
  const ol = $('#items');
  ol.replaceChildren(
    ...actual.items.map((it, i) => {
      const li = document.createElement('li');
      li.className = 'item';
      li.innerHTML = `
        <div class="campos">
          <label class="visually-hidden" for="it-t-${i}">Título del ítem ${i + 1}</label>
          <input id="it-t-${i}" class="it-titulo" placeholder="Título (ej.: Postes)" autocomplete="off">
          <label class="visually-hidden" for="it-d-${i}">Descripción del ítem ${i + 1}</label>
          <textarea id="it-d-${i}" class="it-desc" rows="2" placeholder="Descripción (Enter para nueva línea)"></textarea>
        </div>
        <div class="botones">
          <button type="button" data-mover="-1" aria-label="Subir ítem ${i + 1}" title="Subir">↑</button>
          <button type="button" data-mover="1" aria-label="Bajar ítem ${i + 1}" title="Bajar">↓</button>
          <button type="button" data-quitar aria-label="Quitar ítem ${i + 1}" title="Quitar">✕</button>
        </div>`;
      $('.it-titulo', li).value = it.titulo ?? '';
      $('.it-desc', li).value = it.descripcion ?? '';
      return li;
    }),
  );
}

$('#btn-agregar-item').addEventListener('click', () => {
  leerFormulario();
  actual.items.push({ titulo: '', descripcion: '' });
  pintarItems();
  renderPreview();
  $$('#items .it-titulo').at(-1)?.focus();
});

$('#items').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  leerFormulario();
  const idx = $$('#items .item').indexOf(btn.closest('.item'));
  if (btn.dataset.quitar !== undefined) {
    actual.items.splice(idx, 1);
    if (!actual.items.length) actual.items.push({ titulo: '', descripcion: '' });
  } else if (btn.dataset.mover) {
    const dest = idx + Number(btn.dataset.mover);
    if (dest < 0 || dest >= actual.items.length) return;
    [actual.items[idx], actual.items[dest]] = [actual.items[dest], actual.items[idx]];
  }
  pintarItems();
  renderPreview();
  guardarBorrador();
});

/* ---------- Vista previa ---------- */
function renderPreview() {
  leerFormulario();
  const p = actual;
  const items = p.items.filter((it) => it.titulo.trim() || it.descripcion.trim());
  const monto = leerMonto(p.total);
  const vacio = (txt, ph) => (String(txt).trim() ? escapar(txt) : `<span class="vacio">${ph}</span>`);

  const datosCliente = [
    p.cliente_documento.trim() && `<span><b>DNI/RUC</b>${escapar(p.cliente_documento)}</span>`,
    p.cliente_telefono.trim() && `<span><b>Celular</b>${escapar(p.cliente_telefono)}</span>`,
    p.cliente_direccion.trim() && `<span><b>Dirección</b>${escapar(p.cliente_direccion)}</span>`,
  ].filter(Boolean);

  $('#preview').innerHTML = `
  <article class="hoja">
    <header class="cab">
      <div class="cab-logo"><img src="${escapar(EMPRESA.logo)}" alt=""></div>
      <div class="cab-centro">
        <div>
          <div class="empresa">${escapar(EMPRESA.nombre)}</div>
          <div class="barra"></div>
          <div class="lema">${escapar(EMPRESA.lema)}</div>
        </div>
        <div class="desc">${escapar(EMPRESA.descripcion)}</div>
        <b class="espec">${escapar(EMPRESA.especialidad)}</b>
      </div>
      <div class="cab-datos">
        <div><div class="et">Oficina</div><div class="val">${escapar(EMPRESA.oficina)}</div></div>
        <div><div class="et">Celular</div><div class="val">${escapar(EMPRESA.celular)}</div></div>
        <div><div class="et">E-mail</div><div class="val">${escapar(EMPRESA.email)}</div></div>
      </div>
    </header>
    <div class="franja"></div>

    <div class="cuerpo">
      <div class="titulo-fila">
        <div>
          <div class="titulo">Proforma</div>
          <div class="subtitulo">Propuesta comercial de fabricación</div>
        </div>
        <div class="meta">
          <div><div class="et">N.°</div><div class="val nro">${p.numero ? numeroProforma(p.numero) : '<span class="vacio">al guardar</span>'}</div></div>
          <div><div class="et">Fecha</div><div class="val">${vacio(fechaLarga(p.fecha), 'Fecha')}</div></div>
          <div><div class="et">Cliente</div><div class="val">${vacio(p.cliente_nombre, 'Nombre del cliente')}</div></div>
        </div>
      </div>
      ${datosCliente.length ? `<div class="cliente-datos">${datosCliente.join('')}</div>` : ''}

      <div class="proyecto">
        <div class="proyecto-txt">
          <div class="et-osc">Detalle del proyecto — Trabajo</div>
          <div class="trabajo">${vacio(p.trabajo, 'Descripción del trabajo')}</div>
        </div>
        ${p.area.trim() ? `<div class="area"><div class="et-osc">Área</div><div class="area-val">${escapar(p.area)}</div></div>` : ''}
      </div>

      <div class="seccion">
        <div class="seccion-t">Descripción técnica y alcance</div>
        <div class="seccion-l"></div>
        <div class="seccion-d">Fabricación e instalación</div>
      </div>
      <div class="tabla-items">
        ${
          items.length
            ? items
                .map(
                  (it, i) => `
          <div class="fila">
            <div class="fila-n">${String(i + 1).padStart(2, '0')}</div>
            <div class="fila-t">${escapar(it.titulo)}</div>
            <div class="fila-d">${escapar(it.descripcion.trim())}</div>
          </div>`,
                )
                .join('')
            : '<div class="fila"><div></div><div class="vacio">Agrega ítems</div><div></div></div>'
        }
      </div>

      <div class="inversion">
        <div class="inversion-txt">
          <div class="inversion-t">Inversión total</div>
          ${p.nota_total.trim() ? `<div class="inversion-n">${escapar(p.nota_total)}</div>` : ''}
        </div>
        <div class="inversion-monto">
          <div class="monto"><span class="s">S/</span><span class="v">${Number.isNaN(monto) ? '0.00' : formatoMonto(monto)}</span></div>
        </div>
      </div>

      <div class="relleno"></div>

      <div class="firmas">
        <div>
          <div class="firma-esp"></div>
          <div class="firma-l">
            <div class="firma-t">Contratista</div>
            <div class="firma-s">Nombre y firma</div>
            <div class="firma-dni">DNI: ${escapar(EMPRESA.dniContratista)}</div>
          </div>
        </div>
        <div>
          <div class="firma-esp"></div>
          <div class="firma-l">
            <div class="firma-t">Cliente</div>
            <div class="firma-s">${p.cliente_nombre.trim() ? escapar(p.cliente_nombre) : 'Nombre y firma'}</div>
            <div class="firma-dni">DNI: ${p.cliente_documento.trim() ? escapar(p.cliente_documento) : '______________________'}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="pie-franja"></div>
    <footer class="pie">
      <div class="pie-1">${escapar(EMPRESA.nombre)}</div>
      <div class="pie-2">${escapar(EMPRESA.lema)}</div>
      <div>${escapar(EMPRESA.celular)} · ${escapar(EMPRESA.email)} · ${escapar(EMPRESA.ciudad)}</div>
    </footer>
  </article>`;
}

/* ---------- Borrador local (para no perder lo escrito) ---------- */
function guardarBorrador() {
  try {
    leerFormulario();
    localStorage.setItem(BORRADOR_KEY, JSON.stringify(actual));
  } catch {
    /* sin espacio o modo privado: no pasa nada */
  }
}
function leerBorrador() {
  try {
    return JSON.parse(localStorage.getItem(BORRADOR_KEY) || 'null');
  } catch {
    return null;
  }
}

const alEditar = debounce(() => {
  renderPreview();
  guardarBorrador();
}, 120);
$('#form-proforma').addEventListener('input', (e) => {
  if (e.target.id === 'buscar-cliente' || e.target.id === 'buscar-plantilla') return;
  if (!modificado) {
    modificado = true;
    pintarBotones();
  }
  alEditar();
});

$('#btn-nueva').addEventListener('click', () => {
  cargarEnFormulario(proformaVacia());
  mensaje($('#editor-msg'), '');
  $('#buscar-cliente').focus();
});

// Atajos: Ctrl+S guarda, Ctrl+P guarda (si hace falta) e imprime
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || $('#tab-editor').hidden || $('#vista-app').hidden || dlg.open || dlgWpp.open) return;
  const tecla = e.key.toLowerCase();
  if (tecla === 's') {
    e.preventDefault();
    if (modificado) $('#form-proforma').requestSubmit($('#btn-guardar'));
  } else if (tecla === 'p') {
    e.preventDefault();
    if (modificado) $('#form-proforma').requestSubmit($('#btn-guardar-imprimir'));
    else imprimir();
  }
});

/* =========================================================
   Clientes: búsqueda y autollenado en el editor
   ========================================================= */
async function buscarClientes(q, limite = 8) {
  const t = limpiarBusqueda(q);
  let consulta = db.from('clientes').select('*').order('nombre').limit(limite);
  if (t) consulta = consulta.or(`nombre.ilike.%${t}%,documento.ilike.${t}%`);
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

const inputBuscar = $('#buscar-cliente');
const listaRes = $('#resultados-cliente');

function cerrarResultados() {
  listaRes.hidden = true;
  inputBuscar.setAttribute('aria-expanded', 'false');
}

const alBuscarCliente = debounce(async () => {
  const q = inputBuscar.value.trim();
  if (q.length < 2) return cerrarResultados();
  try {
    const clientes = await buscarClientes(q);
    if (!clientes.length) {
      listaRes.innerHTML = '<li><button type="button" data-nuevo><strong>No está registrado: registrarlo ahora</strong><small>También puedes llenar sus datos abajo y se registra al guardar la proforma.</small></button></li>';
    } else {
      listaRes.innerHTML = clientes
        .map(
          (c) => `<li role="option"><button type="button" data-id="${escapar(c.id)}">
            <strong>${escapar(c.nombre)}</strong>
            <small>${escapar([c.documento && `DNI/RUC ${c.documento}`, c.telefono, c.direccion].filter(Boolean).join(' · ') || 'Sin más datos')}</small>
          </button></li>`,
        )
        .join('');
      listaRes._clientes = clientes;
    }
    listaRes.hidden = false;
    inputBuscar.setAttribute('aria-expanded', 'true');
  } catch (err) {
    mensaje($('#editor-msg'), `No se pudo buscar: ${err.message}`, 'error');
  }
}, 250);

inputBuscar.addEventListener('input', alBuscarCliente);
inputBuscar.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') cerrarResultados();
  if (e.key === 'ArrowDown' && !listaRes.hidden) {
    e.preventDefault();
    $('button', listaRes)?.focus();
  }
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    $('button', listaRes)?.click();
  }
});
listaRes.addEventListener('keydown', (e) => {
  const botones = $$('button', listaRes);
  const i = botones.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); botones[i + 1]?.focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); (botones[i - 1] ?? inputBuscar).focus(); }
  if (e.key === 'Escape') { cerrarResultados(); inputBuscar.focus(); }
});
listaRes.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.nuevo !== undefined) {
    $('#btn-registrar-cliente').click();
    return;
  }
  const c = listaRes._clientes?.find((x) => x.id === btn.dataset.id);
  if (c) seleccionarCliente(c);
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.buscador')) cerrarResultados();
});

function seleccionarCliente(c) {
  leerFormulario();
  actual.cliente_id = c.id;
  campos.cliente_nombre.value = c.nombre ?? '';
  campos.cliente_documento.value = c.documento ?? '';
  campos.cliente_telefono.value = c.telefono ?? '';
  campos.cliente_direccion.value = c.direccion ?? '';
  inputBuscar.value = '';
  $('#buscar-plantilla').value = '';
  $('#previas-det').open = true;
  cerrarResultados();
  pintarClienteVinculado();
  renderPreview();
  guardarBorrador();
  cargarPreviasCliente();
  campos.trabajo.focus();
}

function pintarClienteVinculado() {
  const chip = $('#cliente-vinculado');
  if (actual.cliente_id) {
    chip.hidden = false;
    chip.innerHTML = `✓ Cliente registrado <button type="button" aria-label="Desvincular cliente" title="Desvincular">✕</button>`;
  } else {
    chip.hidden = true;
  }
}
$('#cliente-vinculado').addEventListener('click', (e) => {
  if (!e.target.closest('button')) return;
  actual.cliente_id = null;
  pintarClienteVinculado();
  $('#previas-cliente').hidden = true;
  guardarBorrador();
});

// Si escribe un DNI/RUC completo a mano, busca si ya existe y autollena
campos.cliente_documento.addEventListener('change', async () => {
  const doc = campos.cliente_documento.value.trim();
  if (!db || actual.cliente_id || !/^\d{8}$|^\d{11}$/.test(doc)) return;
  const { data } = await db.from('clientes').select('*').eq('documento', doc).maybeSingle();
  if (data) {
    seleccionarCliente(data);
    mensaje($('#editor-msg'), `Cliente encontrado: ${data.nombre}. Se llenaron sus datos.`, 'ok');
  }
});

const COLUMNAS_LISTA = 'id, numero, fecha, cliente_nombre, cliente_id, trabajo, area, total, items';

function resumenItems(items) {
  const titulos = (Array.isArray(items) ? items : []).map((it) => it.titulo).filter(Boolean);
  return titulos.length ? titulos.join(' · ') : '';
}

async function cargarPreviasCliente() {
  const box = $('#previas-cliente');
  if (!db || !actual.cliente_id) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const q = limpiarBusqueda($('#buscar-plantilla').value);
  let consulta = db.from('proformas').select(COLUMNAS_LISTA).order('numero', { ascending: false });
  if (q) {
    consulta = consulta.or(`trabajo.ilike.%${q}%,cliente_nombre.ilike.%${q}%`).limit(20);
  } else {
    consulta = consulta.eq('cliente_id', actual.cliente_id).limit(20);
  }
  const { data, error } = await consulta;
  const lista = (data ?? []).filter((p) => p.id !== actual.id);
  const vacio = $('#previas-vacio');
  $('#previas-titulo').textContent = q ? 'Plantillas encontradas' : `Historial de ${actual.cliente_nombre || 'este cliente'}`;
  if (error) {
    $('#lista-previas').innerHTML = '';
    vacio.hidden = false;
    vacio.textContent = `No se pudo cargar el historial: ${error.message}`;
    return;
  }
  vacio.hidden = lista.length > 0;
  vacio.textContent = q
    ? 'Ninguna proforma coincide. Usa + Proforma nueva.'
    : 'Este cliente todavía no tiene proformas. Busca una plantilla arriba o usa + Proforma nueva.';
  $('#lista-previas').innerHTML = lista
    .map(
      (p) => `<li>
        <div class="info"><strong>N.° ${numeroProforma(p.numero)}</strong> · ${escapar(p.trabajo)}${p.area ? ` · ${escapar(p.area)}` : ''}<br>
          <span>${fechaCorta(p.fecha)} · S/ ${formatoMonto(p.total)}${q && p.cliente_id !== actual.cliente_id ? ` · ${escapar(p.cliente_nombre)}` : ''}</span>
          ${resumenItems(p.items) ? `<span class="items-resumen">${escapar(resumenItems(p.items))}</span>` : ''}</div>
        <div class="acc-mini">
          <button type="button" class="btn btn-sm btn-primary" data-plantilla="${escapar(p.id)}">Usar como plantilla</button>
        </div>
      </li>`,
    )
    .join('');
}
$('#lista-previas').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-plantilla]');
  if (!btn) return;
  $('#previas-det').open = false;
  usarComoPlantilla(btn.dataset.plantilla, { mantenerCliente: true });
});
$('#buscar-plantilla').addEventListener('input', debounce(() => {
  $('#previas-det').open = true;
  cargarPreviasCliente();
}, 300));
$('#buscar-plantilla').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) e.preventDefault();
});

// Proforma nueva en blanco para el cliente ya elegido
$('#btn-proforma-nueva-cliente').addEventListener('click', () => {
  leerFormulario();
  const cliente = {
    cliente_id: actual.cliente_id,
    cliente_nombre: actual.cliente_nombre,
    cliente_documento: actual.cliente_documento,
    cliente_telefono: actual.cliente_telefono,
    cliente_direccion: actual.cliente_direccion,
  };
  cargarEnFormulario({ ...proformaVacia(), ...cliente });
  mensaje($('#editor-msg'), 'Proforma nueva en blanco para este cliente.', 'ok');
  campos.trabajo.focus();
});

// Registrar cliente desde el editor
$('#btn-registrar-cliente').addEventListener('click', () => {
  const q = inputBuscar.value.trim();
  cerrarResultados();
  abrirDialogoCliente(null, {
    desdeEditor: true,
    inicial: /^\d{8,11}$/.test(q) ? { documento: q } : { nombre: q },
  });
});

/* =========================================================
   Guardar proforma
   ========================================================= */
async function asegurarCliente() {
  const datos = {
    nombre: actual.cliente_nombre.trim(),
    documento: textoNull(actual.cliente_documento),
    telefono: textoNull(actual.cliente_telefono),
    direccion: textoNull(actual.cliente_direccion),
  };

  if (actual.cliente_id) {
    const { data, error } = await db.from('clientes').update(datos).eq('id', actual.cliente_id).select('id');
    if (error) throw error;
    if (data?.length) return actual.cliente_id;
    actual.cliente_id = null; // el cliente fue borrado: se vuelve a registrar
  }

  if (datos.documento) {
    const { data: existente, error } = await db.from('clientes').select('id').eq('documento', datos.documento).maybeSingle();
    if (error) throw error;
    if (existente) {
      const { error: e2 } = await db.from('clientes').update(datos).eq('id', existente.id);
      if (e2) throw e2;
      return existente.id;
    }
  }

  const { data, error } = await db.from('clientes').insert(datos).select('id').single();
  if (error) throw error;
  return data.id;
}

function validar() {
  const form = $('#form-proforma');
  const errores = [];
  const requeridos = [campos.cliente_nombre, campos.fecha, campos.trabajo, campos.total];
  for (const el of requeridos) {
    el.setCustomValidity('');
    if (!el.value.trim()) {
      el.setCustomValidity('Este dato es obligatorio.');
      errores.push(el);
    }
  }
  if (campos.total.value.trim() && Number.isNaN(leerMonto(campos.total.value))) {
    campos.total.setCustomValidity('Escribe un monto, por ejemplo 8000.00');
    errores.push(campos.total);
  }
  const doc = campos.cliente_documento.value.trim();
  campos.cliente_documento.setCustomValidity('');
  if (doc && !/^\d{8}$|^\d{11}$/.test(doc)) {
    campos.cliente_documento.setCustomValidity('El DNI tiene 8 dígitos y el RUC 11.');
    errores.push(campos.cliente_documento);
  }
  for (const el of Object.values(campos)) el.setAttribute('aria-invalid', String(errores.includes(el)));
  if (errores.length) {
    form.reportValidity();
    errores[0].focus();
    return false;
  }
  return true;
}
for (const el of Object.values(campos)) {
  el.addEventListener('input', () => {
    el.setCustomValidity('');
    el.removeAttribute('aria-invalid');
  });
}

let wppPendiente = false;

$('#form-proforma').addEventListener('submit', async (e) => {
  e.preventDefault();
  const yImprimir = e.submitter?.dataset.imprimir !== undefined;
  const yWhatsapp = wppPendiente;
  wppPendiente = false;
  leerFormulario();
  if (!validar()) return;

  const msg = $('#editor-msg');
  const botones = $$('#form-proforma .acciones button');
  botones.forEach((b) => (b.disabled = true));
  mensaje(msg, 'Guardando…');

  try {
    const clienteId = await asegurarCliente();
    const total = leerMonto(actual.total);
    const registro = {
      cliente_id: clienteId || null,
      cliente_nombre: String(actual.cliente_nombre ?? '').trim(),
      cliente_documento: textoNull(actual.cliente_documento),
      cliente_telefono: textoNull(actual.cliente_telefono),
      cliente_direccion: textoNull(actual.cliente_direccion),
      fecha: actual.fecha || hoyISO(),
      trabajo: String(actual.trabajo ?? '').trim(),
      area: textoNull(actual.area),
      items: (actual.items ?? [])
        .map((it) => ({ titulo: String(it?.titulo ?? '').trim(), descripcion: String(it?.descripcion ?? '').trim() }))
        .filter((it) => it.titulo || it.descripcion),
      total: Number.isFinite(total) ? total : 0,
      nota_total: textoNull(actual.nota_total),
    };
    if (!registro.cliente_nombre || !registro.trabajo) throw new Error('Falta el nombre del cliente o el trabajo.');

    // Siempre se crea una proforma nueva: las guardadas no se modifican.
    registro.basada_en = actual.id || actual.basada_en || null;
    const { data: guardada, error } = await db.from('proformas').insert(registro).select().single();
    if (error) throw error;
    mensaje(msg, `Proforma N.° ${numeroProforma(guardada.numero)} guardada.`, 'ok');
    cargarEnFormulario(desdeDB(guardada));
    if (yImprimir) imprimir();
    if (yWhatsapp) abrirWhatsapp();
  } catch (err) {
    console.error(err);
    mensaje(msg, `No se pudo guardar: ${explicarError(err)}`, 'error');
  } finally {
    botones.forEach((b) => (b.disabled = false));
  }
});

const NOMBRES_CAMPO = {
  nombre: 'nombre del cliente',
  cliente_nombre: 'nombre del cliente',
  trabajo: 'trabajo',
  fecha: 'fecha',
  total: 'total',
  items: 'ítems',
};
// Traduce los errores de la base de datos a algo entendible
function explicarError(err) {
  const texto = `${err?.message ?? err}`;
  if (err?.code === '23505') return 'ya existe otro cliente con ese DNI/RUC.';
  if (err?.code === '23502' || /null value/i.test(texto)) {
    const col = /column "([^"]+)"/.exec(texto)?.[1];
    return `falta el dato "${NOMBRES_CAMPO[col] ?? col ?? 'obligatorio'}". Revísalo y vuelve a guardar. (${texto})`;
  }
  if (err?.code === '23503') return 'el cliente elegido ya no existe. Vuelve a buscarlo o regístralo.';
  if (err?.code === '42501' || /row-level security/i.test(texto)) return 'la sesión no es válida para guardar. Sal y vuelve a iniciar sesión.';
  if (/Failed to fetch|NetworkError/i.test(texto)) revisarBase();
  if (/Failed to fetch|NetworkError/i.test(texto)) return 'no hay conexión a internet. Revisa la conexión y vuelve a intentar.';
  if (/JWT|session|401/i.test(texto)) return 'la sesión venció. Sal y vuelve a iniciar sesión.';
  return texto;
}

function desdeDB(p, extra = {}) {
  return {
    ...proformaVacia(),
    ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ''])),
    total: p.total,
    items: Array.isArray(p.items) ? p.items : [],
    basada_en: p.basada_en || null,
    ...extra,
  };
}

/* ---------- Imprimir ---------- */
function imprimir() {
  renderPreview();
  // deja que el navegador pinte la hoja con el número antes de abrir el diálogo
  requestAnimationFrame(() => setTimeout(() => window.print(), 50));
}
$('#btn-imprimir').addEventListener('click', imprimir);

/* ---------- WhatsApp (PDF) ---------- */
const dlgWpp = $('#dlg-wpp');
let pdfBlob = null;
let pdfPromesa = null;

function puedeCompartirArchivos() {
  try {
    const f = new File([new Blob(['x'], { type: 'application/pdf' })], 'x.pdf', { type: 'application/pdf' });
    return Boolean(navigator.canShare && navigator.share && navigator.canShare({ files: [f] }));
  } catch {
    return false;
  }
}

function nombreArchivoPdf() {
  const cliente = (actual.cliente_nombre || 'cliente').replace(/[\\/:*?"<>|]/g, '').trim() || 'cliente';
  return `Proforma ${numeroProforma(actual.numero)} - ${cliente}.pdf`;
}

function numeroWhatsapp(tel) {
  let d = String(tel ?? '').replace(/\D/g, '');
  if (/^9\d{8}$/.test(d)) d = `51${d}`; // celular peruano sin código de país
  return d;
}

function mensajeWhatsapp() {
  const lineas = [
    `Buen día ${actual.cliente_nombre || ''},`,
    '',
    `Le envío la proforma N.° ${numeroProforma(actual.numero)} de ${EMPRESA.nombre.toUpperCase()}:`,
    '',
    `• Trabajo: ${actual.trabajo || ''}`,
    actual.area ? `• Área: ${actual.area}` : null,
    `• Inversión total: S/ ${formatoMonto(leerMonto(actual.total))}`,
    `• Fecha: ${fechaLarga(actual.fecha)}`,
    '',
    'Adjunto el detalle en PDF. Cualquier consulta quedo atento.',
    EMPRESA.celular,
  ];
  return lineas.filter((l) => l !== null).join('\n');
}

async function construirPdf() {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/+esm'),
    import('https://cdn.jsdelivr.net/npm/jspdf@2.5.2/+esm'),
  ]);
  renderPreview();
  const ANCHO = 794; // 210 mm a 96 dpi
  const ALTO = 1123; // 297 mm a 96 dpi
  const jaula = document.createElement('div');
  jaula.style.cssText = `position:fixed;left:-10000px;top:0;width:${ANCHO}px;background:#fff;z-index:-1`;
  const hoja = $('#preview .hoja').cloneNode(true);
  hoja.style.width = `${ANCHO}px`;
  hoja.style.minHeight = `${ALTO}px`;
  hoja.style.boxShadow = 'none';
  jaula.append(hoja);
  document.body.append(jaula);
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    await Promise.all([...hoja.querySelectorAll('img')].map((img) => (img.complete ? null : img.decode().catch(() => null))));
    hoja.style.height = `${Math.ceil(hoja.scrollHeight / ALTO) * ALTO}px`;
    const lienzo = await html2canvas(hoja, { scale: 2, backgroundColor: '#ffffff', useCORS: true, windowWidth: ANCHO });
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
    const anchoPag = pdf.internal.pageSize.getWidth();
    const altoPag = pdf.internal.pageSize.getHeight();
    const altoImg = (lienzo.height * anchoPag) / lienzo.width;
    const datos = lienzo.toDataURL('image/jpeg', 0.92);
    let restante = altoImg;
    let y = 0;
    while (restante > 20) {
      pdf.addImage(datos, 'JPEG', 0, y, anchoPag, altoImg);
      restante -= altoPag;
      if (restante > 20) {
        y -= altoPag;
        pdf.addPage();
      }
    }
    return pdf.output('blob');
  } finally {
    jaula.remove();
  }
}

// El PDF se prepara al abrir el diálogo, para que "Enviar" pueda compartirlo
// dentro del mismo toque del usuario (el celular lo exige).
function prepararPdf() {
  const estado = $('#wpp-estado');
  pdfBlob = null;
  mensaje(estado, 'Preparando el PDF…');
  pdfPromesa = construirPdf()
    .then((blob) => {
      pdfBlob = blob;
      mensaje(estado, 'PDF listo para enviar.', 'ok');
      return blob;
    })
    .catch((err) => {
      console.error(err);
      mensaje(estado, `No se pudo generar el PDF: ${explicarError(err)}`, 'error');
      return null;
    });
  return pdfPromesa;
}

function abrirWhatsapp() {
  $('#wpp-numero').value = numeroWhatsapp(actual.cliente_telefono);
  $('#wpp-numero').setCustomValidity('');
  $('#wpp-mensaje').value = mensajeWhatsapp();
  const celular = puedeCompartirArchivos();
  $('#wpp-nota').hidden = celular;
  $('#wpp-nota-celular').hidden = !celular;
  $('#btn-wpp-texto').hidden = !celular;
  $('#wpp-estado').textContent = '';
  dlgWpp.showModal();
  if (!$('#wpp-numero').value) $('#wpp-numero').focus();
  else $('#btn-wpp-enviar').focus();
  prepararPdf();
}

function descargarPdf() {
  if (!pdfBlob) return false;
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivoPdf();
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

$('#btn-whatsapp').addEventListener('click', () => {
  if (modificado) {
    // primero se guarda (sale con su número) y luego se abre el envío
    wppPendiente = true;
    $('#form-proforma').requestSubmit($('#btn-guardar'));
  } else {
    abrirWhatsapp();
  }
});

$('#form-wpp').addEventListener('submit', (e) => {
  e.preventDefault();
  const inputNum = $('#wpp-numero');
  const num = numeroWhatsapp(inputNum.value);
  inputNum.setCustomValidity(num.length < 10 ? 'Escribe el número con código de país, ej.: 51947959199' : '');
  if (!inputNum.reportValidity()) return;
  if (!pdfBlob) {
    mensaje($('#wpp-estado'), 'El PDF todavía se está preparando. Espera un segundo y vuelve a pulsar.', 'error');
    return;
  }
  const texto = $('#wpp-mensaje').value;
  const archivo = new File([pdfBlob], nombreArchivoPdf(), { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [archivo] })) {
    // En el celular se comparte SOLO el archivo: si va junto con texto,
    // WhatsApp (Android e iPhone) suele mandar únicamente el texto y descarta el PDF.
    // El mensaje se copia para pegarlo en el chat, o se manda con "Enviar mensaje".
    navigator.clipboard?.writeText(texto).catch(() => {});
    navigator
      .share({ files: [archivo] })
      .then(() => {
        mensaje(
          $('#wpp-estado'),
          'PDF compartido. El mensaje quedó copiado: pégalo en el chat, o pulsa «Enviar mensaje al número».',
          'ok',
        );
      })
      .catch((err) => {
        if (err?.name === 'AbortError') {
          mensaje($('#wpp-estado'), 'Envío cancelado. Vuelve a pulsar «Enviar PDF por WhatsApp» y elige WhatsApp.', 'error');
          return;
        }
        console.error(err);
        descargarPdf();
        mensaje(
          $('#wpp-estado'),
          `El celular no dejó compartir el PDF (${err?.message || err}). Se descargó: adjúntalo en WhatsApp con el clip 📎.`,
          'error',
        );
      });
    return;
  }
  descargarPdf();
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  mensaje($('#wpp-estado'), 'PDF descargado. En el chat que se abrió, adjúntalo con el clip 📎 y envía.', 'ok');
});
$('#btn-wpp-texto').addEventListener('click', () => {
  const inputNum = $('#wpp-numero');
  const num = numeroWhatsapp(inputNum.value);
  inputNum.setCustomValidity(num.length < 10 ? 'Escribe el número con código de país, ej.: 51947959199' : '');
  if (!inputNum.reportValidity()) return;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent($('#wpp-mensaje').value)}`, '_blank', 'noopener');
});
$('#wpp-numero').addEventListener('input', (e) => e.target.setCustomValidity(''));
$('#btn-wpp-descargar').addEventListener('click', async () => {
  if (!pdfBlob) await pdfPromesa;
  descargarPdf();
});
$('#btn-wpp-cerrar').addEventListener('click', () => dlgWpp.close());

/* =========================================================
   Historial
   ========================================================= */
async function cargarHistorial() {
  const msg = $('#historial-msg');
  const q = limpiarBusqueda($('#buscar-historial').value);
  let consulta = db
    .from('proformas')
    .select('id, numero, fecha, cliente_nombre, cliente_documento, trabajo, total, basada_en')
    .order('numero', { ascending: false })
    .limit(100);
  if (q) {
    const filtros = [`cliente_nombre.ilike.%${q}%`, `trabajo.ilike.%${q}%`, `cliente_documento.ilike.${q}%`];
    if (/^\d{1,9}$/.test(q)) filtros.push(`numero.eq.${Number(q)}`);
    consulta = consulta.or(filtros.join(','));
  }
  mensaje(msg, 'Cargando…');
  const { data, error } = await consulta;
  if (error) return mensaje(msg, `No se pudo cargar: ${error.message}`, 'error');
  $('#tbody-historial').innerHTML = data
    .map(
      (p) => `<tr>
      <td class="nro">${numeroProforma(p.numero)}</td>
      <td>${fechaCorta(p.fecha)}</td>
      <td>${escapar(p.cliente_nombre)}${p.cliente_documento ? `<small>${escapar(p.cliente_documento)}</small>` : ''}</td>
      <td>${escapar(p.trabajo)}</td>
      <td class="num">S/ ${formatoMonto(p.total)}</td>
      <td class="acc">
        <button type="button" class="btn btn-sm btn-primary" data-plantilla="${escapar(p.id)}">Usar como plantilla</button>
        <button type="button" class="btn btn-sm" data-abrir="${escapar(p.id)}">Ver</button>
        <button type="button" class="btn btn-sm" data-imprimir="${escapar(p.id)}">Imprimir</button>
        <button type="button" class="btn btn-sm btn-wpp" data-wpp="${escapar(p.id)}">WhatsApp</button>
        <button type="button" class="btn btn-sm btn-peligro" data-borrar="${escapar(p.id)}" data-num="${p.numero}" aria-label="Eliminar proforma ${numeroProforma(p.numero)}">Eliminar</button>
      </td>
    </tr>`,
    )
    .join('');
  mensaje(msg, data.length ? `${data.length} proforma(s)${data.length === 100 ? ' (las 100 más recientes)' : ''}.` : 'No hay proformas que coincidan.');
}

async function traerProforma(id) {
  const { data, error } = await db.from('proformas').select('*').eq('id', id).single();
  if (error) throw error;
  return data;
}

async function usarComoPlantilla(id, { mantenerCliente = false } = {}) {
  try {
    const p = await traerProforma(id);
    leerFormulario();
    const extra = {
      id: null,
      numero: null,
      basada_en: p.id,
      basada_en_numero: p.numero,
      fecha: hoyISO(),
    };
    // Desde el editor se conserva el cliente elegido: de la plantilla solo se copia el trabajo
    if (mantenerCliente && actual.cliente_id) {
      Object.assign(extra, {
        cliente_id: actual.cliente_id,
        cliente_nombre: actual.cliente_nombre,
        cliente_documento: actual.cliente_documento,
        cliente_telefono: actual.cliente_telefono,
        cliente_direccion: actual.cliente_direccion,
      });
    }
    cargarEnFormulario(desdeDB(p, extra));
    irATab('editor');
    mensaje($('#editor-msg'), `Plantilla N.° ${numeroProforma(p.numero)} copiada. Edita y guarda: saldrá con número nuevo.`, 'ok');
    campos.trabajo.focus();
  } catch (err) {
    alert(`No se pudo abrir: ${err.message}`);
  }
}

async function abrirProforma(id, conImpresion = false) {
  try {
    const p = await traerProforma(id);
    cargarEnFormulario(desdeDB(p));
    irATab('editor');
    mensaje($('#editor-msg'), '');
    if (conImpresion) imprimir();
  } catch (err) {
    alert(`No se pudo abrir: ${err.message}`);
  }
}

$('#tbody-historial').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.plantilla) return usarComoPlantilla(b.dataset.plantilla);
  if (b.dataset.abrir) return abrirProforma(b.dataset.abrir);
  if (b.dataset.imprimir) return abrirProforma(b.dataset.imprimir, true);
  if (b.dataset.wpp) {
    await abrirProforma(b.dataset.wpp);
    return abrirWhatsapp();
  }
  if (b.dataset.borrar) {
    if (!confirm(`¿Eliminar la proforma N.° ${numeroProforma(b.dataset.num)}? No se puede deshacer.`)) return;
    const { error } = await db.from('proformas').delete().eq('id', b.dataset.borrar);
    if (error) return mensaje($('#historial-msg'), `No se pudo eliminar: ${error.message}`, 'error');
    if (actual.id === b.dataset.borrar) cargarEnFormulario(proformaVacia());
    cargarHistorial();
  }
});
$('#buscar-historial').addEventListener('input', debounce(cargarHistorial, 300));
$('#form-buscar-historial').addEventListener('submit', (e) => {
  e.preventDefault();
  cargarHistorial();
});

/* =========================================================
   Clientes (pestaña)
   ========================================================= */
let clientesCache = [];

async function cargarClientes() {
  const msg = $('#clientes-msg');
  mensaje(msg, 'Cargando…');
  try {
    clientesCache = await buscarClientes($('#buscar-clientes').value, 200);
  } catch (err) {
    return mensaje(msg, `No se pudo cargar: ${explicarError(err)}`, 'error');
  }
  $('#tbody-clientes').innerHTML = clientesCache
    .map(
      (c) => `<tr>
      <td><strong>${escapar(c.nombre)}</strong></td>
      <td>${escapar(c.documento ?? '')}</td>
      <td>${escapar(c.telefono ?? '')}</td>
      <td>${escapar(c.direccion ?? '')}</td>
      <td class="acc">
        <button type="button" class="btn btn-sm btn-primary" data-proforma="${escapar(c.id)}">Nueva proforma</button>
        <button type="button" class="btn btn-sm" data-historial="${escapar(c.documento || c.nombre)}">Sus proformas</button>
        <button type="button" class="btn btn-sm" data-editar="${escapar(c.id)}">Editar</button>
        <button type="button" class="btn btn-sm btn-peligro" data-borrar="${escapar(c.id)}" aria-label="Eliminar a ${escapar(c.nombre)}">Eliminar</button>
      </td>
    </tr>`,
    )
    .join('');
  mensaje(msg, clientesCache.length ? `${clientesCache.length} cliente(s).` : 'No hay clientes que coincidan.');
}

const dlg = $('#dlg-cliente');
const formCli = $('#form-cliente');
let clienteEditando = null;
let clienteDesdeEditor = false;

function abrirDialogoCliente(c = null, { desdeEditor = false, inicial = {} } = {}) {
  clienteEditando = c;
  clienteDesdeEditor = desdeEditor;
  $('#dlg-cliente-titulo').textContent = c ? 'Editar cliente' : 'Registrar cliente';
  const base = c ?? inicial;
  for (const k of ['nombre', 'documento', 'telefono', 'direccion', 'email', 'notas']) formCli.elements[k].value = base?.[k] ?? '';
  mensaje($('#dlg-cliente-msg'), '');
  dlg.showModal();
}

$('#btn-nuevo-cliente').addEventListener('click', () => abrirDialogoCliente());
$('#btn-cerrar-cliente').addEventListener('click', () => dlg.close());

formCli.addEventListener('submit', async (e) => {
  e.preventDefault();
  const docEl = formCli.elements.documento;
  docEl.setCustomValidity('');
  if (docEl.value.trim() && !/^\d{8}$|^\d{11}$/.test(docEl.value.trim())) docEl.setCustomValidity('El DNI tiene 8 dígitos y el RUC 11.');
  if (!formCli.reportValidity()) return;
  const datos = Object.fromEntries(
    ['nombre', 'documento', 'telefono', 'direccion', 'email', 'notas'].map((k) => [k, textoNull(formCli.elements[k].value)]),
  );
  const res = clienteEditando
    ? await db.from('clientes').update(datos).eq('id', clienteEditando.id).select().single()
    : await db.from('clientes').insert(datos).select().single();
  if (res.error) {
    const dup = res.error.code === '23505';
    return mensaje($('#dlg-cliente-msg'), dup ? 'Ya existe otro cliente con ese DNI/RUC. Búscalo en "Buscar cliente".' : `No se pudo guardar: ${res.error.message}`, 'error');
  }
  dlg.close();
  if (clienteDesdeEditor) {
    seleccionarCliente(res.data);
    mensaje($('#editor-msg'), `Cliente ${res.data.nombre} registrado y elegido para esta proforma.`, 'ok');
  } else {
    cargarClientes();
  }
});

$('#tbody-clientes').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const c = clientesCache.find((x) => x.id === (b.dataset.editar || b.dataset.proforma || b.dataset.borrar));
  if (b.dataset.editar) return abrirDialogoCliente(c);
  if (b.dataset.proforma) {
    cargarEnFormulario(proformaVacia());
    seleccionarCliente(c);
    irATab('editor');
    return;
  }
  if (b.dataset.historial) {
    $('#buscar-historial').value = b.dataset.historial;
    irATab('historial');
    return;
  }
  if (b.dataset.borrar) {
    if (!confirm(`¿Eliminar a ${c.nombre}? Sus proformas se conservan.`)) return;
    const { error } = await db.from('clientes').delete().eq('id', c.id);
    if (error) return mensaje($('#clientes-msg'), `No se pudo eliminar: ${error.message}`, 'error');
    cargarClientes();
  }
});
$('#buscar-clientes').addEventListener('input', debounce(cargarClientes, 300));
$('#form-buscar-clientes').addEventListener('submit', (e) => {
  e.preventDefault();
  cargarClientes();
});

/* =========================================================
   Pestañas
   ========================================================= */
function irATab(nombre) {
  for (const t of $$('.tab')) {
    if (t.dataset.tab === nombre) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  }
  for (const p of $$('.tab-panel')) p.hidden = p.id !== `tab-${nombre}`;
  if (nombre === 'historial') cargarHistorial();
  if (nombre === 'clientes') cargarClientes();
}
for (const t of $$('.tab')) t.addEventListener('click', () => irATab(t.dataset.tab));

/* =========================================================
   Sesión
   ========================================================= */
function mostrar(vista) {
  for (const id of ['vista-login', 'vista-config', 'vista-app', 'vista-nueva-clave']) $(`#${id}`).hidden = id !== vista;
}

async function iniciarApp() {
  mostrar('vista-app');
  const borrador = leerBorrador();
  cargarEnFormulario(borrador ? { ...proformaVacia(), ...borrador } : proformaVacia());
  if (!actual.cliente_nombre) $('#buscar-cliente').focus();
  // Comprobar que el usuario tiene permiso (RLS devuelve vacío o error si no)
  const { error } = await db.from('clientes').select('id', { head: true, count: 'exact' });
  if (error) {
    const ok = await revisarBase();
    mensaje($('#editor-msg'), ok ? `Sin acceso a la base de datos: ${error.message}` : 'La base de datos está en pausa: pulsa «Reactivar base de datos» arriba.', 'error');
  }
}

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  if (!f.reportValidity()) return;
  const msg = $('#login-msg');
  mensaje(msg, 'Entrando…');
  const { error } = await db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
  if (error) {
    if (esErrorDeConexion(error) || error.status >= 500 || !(await revisarBase())) {
      return mensaje(msg, 'No se pudo conectar con la base de datos. Si arriba dice que está en pausa, pulsa «Reactivar base de datos».', 'error');
    }
    return mensaje(msg, 'Correo o contraseña incorrectos.', 'error');
  }
  mensaje(msg, '');
});

const urlApp = () => location.origin + location.pathname;

$('#btn-registrarse').addEventListener('click', async (e) => {
  const f = $('#form-login');
  if (!f.reportValidity()) return;
  const msg = $('#login-msg');
  // evita doble clic (cada clic manda otro correo y anula el enlace anterior)
  const btn = e.currentTarget;
  btn.disabled = true;
  setTimeout(() => (btn.disabled = false), 5000);
  const { data, error } = await db.auth.signUp({
    email: f.email.value.trim(),
    password: f.password.value,
    options: { emailRedirectTo: urlApp() },
  });
  if (error) return mensaje(msg, `No se pudo crear la cuenta: ${error.message}`, 'error');
  mensaje(
    msg,
    data.session ? 'Cuenta creada.' : 'Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.',
    'ok',
  );
});

$('#btn-olvide').addEventListener('click', async () => {
  const email = $('#login-email');
  const msg = $('#login-msg');
  email.setCustomValidity('');
  if (!email.value.trim() || !email.checkValidity()) {
    email.setCustomValidity('Escribe tu correo para enviarte el enlace.');
    email.reportValidity();
    email.focus();
    return;
  }
  mensaje(msg, 'Enviando…');
  const { error } = await db.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: urlApp() });
  if (error) return mensaje(msg, `No se pudo enviar: ${error.message}`, 'error');
  mensaje(msg, 'Te enviamos un correo. Abre el enlace (el último que llegue) para poner una contraseña nueva.', 'ok');
});
$('#login-email').addEventListener('input', (e) => e.target.setCustomValidity(''));

let recuperando = false;
$('#form-nueva-clave').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  if (!f.reportValidity()) return;
  const msg = $('#nueva-clave-msg');
  mensaje(msg, 'Guardando…');
  const { error } = await db.auth.updateUser({ password: f.password.value });
  if (error) return mensaje(msg, `No se pudo cambiar: ${error.message}`, 'error');
  recuperando = false;
  f.reset();
  mensaje(msg, '');
  iniciarApp();
});

// Errores que Supabase devuelve en la URL al abrir un enlace del correo
function errorDeEnlace() {
  const datos = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
  const codigo = datos.get('error_code');
  if (!codigo) return null;
  history.replaceState(null, '', urlApp());
  if (codigo === 'otp_expired') {
    return 'Ese enlace ya no sirve (venció o se envió uno más nuevo). Usa el último correo que te llegó, o intenta iniciar sesión: si ya confirmaste, tu cuenta está activa.';
  }
  return `El enlace del correo dio un error: ${datos.get('error_description') || codigo}`;
}


/* ---------- Base de datos en pausa ---------- */
// Supabase (plan gratis) pausa la base tras días sin uso. Si no responde, se muestra
// un aviso con un botón que la reactiva mediante la función /api/reactivar-base.
async function baseResponde() {
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: SUPABASE_KEY },
      signal: AbortSignal.timeout(10000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function revisarBase() {
  const ok = await baseResponde();
  $('#aviso-pausa').hidden = ok;
  if (!ok && !reactivando) {
    // si alguien ya la está reactivando, mostrar el avance sin pulsar nada
    estadoBase('GET')
      .then((estado) => {
        if (estado === 'RESTORING' || estado === 'COMING_UP') seguirReactivacion(false);
      })
      .catch(() => {});
  }
  return ok;
}

const esErrorDeConexion = (err) => /Failed to fetch|NetworkError|Load failed|fetch failed|timeout/i.test(`${err?.message ?? err}`);

async function estadoBase(metodo = 'GET') {
  const r = await fetch('/api/reactivar-base', { method: metodo, cache: 'no-store' });
  let datos = {};
  try {
    datos = await r.json();
  } catch {
    // En GitHub Pages no hay funciones: la reactiva sola el flujo de GitHub Actions.
    const e = new Error('Desde esta página no se puede reactivar con el botón, pero la base se reactiva sola en menos de 1 hora. Espera y recarga la página.');
    e.sinFuncion = true;
    throw e;
  }
  if (!r.ok) throw new Error(datos.mensaje || `Error ${r.status}`);
  return datos.estado;
}

// Supabase no da un porcentaje real: se estima por la etapa en que está
// (pausada → restaurando → encendiendo → lista) y el tiempo que lleva en ella.
const ETAPAS = {
  INACTIVE: [0, 5],
  PAUSED: [0, 5],
  RESTORING: [5, 70],
  COMING_UP: [70, 95],
  ACTIVE_HEALTHY: [95, 100],
};
const NOMBRE_ETAPA = {
  INACTIVE: 'En pausa',
  PAUSED: 'En pausa',
  RESTORING: 'Restaurando los datos',
  COMING_UP: 'Encendiendo',
  ACTIVE_HEALTHY: 'Casi lista',
};

function pintarAvance(pct, texto) {
  const barra = $('#reactivar-progreso');
  barra.hidden = false;
  barra.value = pct;
  $('#reactivar-pct').textContent = `${Math.round(pct)} %`;
  $('#reactivar-pct').hidden = false;
  mensaje($('#reactivar-msg'), texto);
}

let reactivando = false;
async function seguirReactivacion(pedirReactivar) {
  if (reactivando) return;
  reactivando = true;
  const btn = $('#btn-reactivar');
  const msg = $('#reactivar-msg');
  btn.disabled = true;
  let pct = 0;
  try {
    if (pedirReactivar) {
      pintarAvance(1, 'Pidiendo a Supabase que la encienda…');
      await estadoBase('POST');
    }
    const inicio = Date.now();
    let etapa = '';
    let inicioEtapa = Date.now();
    while (Date.now() - inicio < 30 * 60 * 1000) {
      const estado = await estadoBase('GET').catch(() => etapa || 'RESTORING');
      if (estado !== etapa) {
        etapa = estado;
        inicioEtapa = Date.now();
      }
      if (estado === 'ACTIVE_HEALTHY' && (await baseResponde())) {
        pintarAvance(100, 'Lista. Recargando…');
        msg.className = 'msg ok';
        setTimeout(() => location.reload(), 1200);
        return;
      }
      const [desde, hasta] = ETAPAS[estado] ?? [5, 95];
      const seg = (Date.now() - inicioEtapa) / 1000;
      // avanza rápido al principio y más lento después, sin llegar al tope de la etapa
      const estimado = desde + (hasta - desde) * (1 - Math.exp(-seg / 150));
      pct = Math.min(99, Math.max(pct, estimado));
      const min = Math.floor((Date.now() - inicio) / 60000);
      pintarAvance(pct, `${NOMBRE_ETAPA[estado] ?? 'Encendiendo'}… suele tardar de 3 a 10 minutos (${min} min). No cierres esta página.`);
      await new Promise((r) => setTimeout(r, 10000));
    }
    mensaje(msg, 'Está tardando más de lo normal. Espera unos minutos y recarga la página.', 'error');
  } catch (err) {
    mensaje(msg, `No se pudo reactivar: ${err.message || err}`, 'error');
  }
  btn.disabled = false;
  reactivando = false;
}

$('#btn-reactivar').addEventListener('click', () => seguirReactivacion(true));

$('#btn-salir').addEventListener('click', () => db.auth.signOut());

async function arrancar() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    mostrar('vista-config');
    return;
  }
  db = createClient(SUPABASE_URL, SUPABASE_KEY);
  revisarBase();
  let enApp = false;
  const errEnlace = errorDeEnlace();
  db.auth.onAuthStateChange((evento, sesion) => {
    if (evento === 'PASSWORD_RECOVERY') {
      recuperando = true;
      mostrar('vista-nueva-clave');
      setTimeout(() => $('#nueva-clave').focus(), 0);
      return;
    }
    if (recuperando) return;
    if (sesion && !enApp) {
      enApp = true;
      // fuera del callback para no bloquear el cliente de auth
      setTimeout(iniciarApp, 0);
    } else if (!sesion) {
      enApp = false;
      mostrar('vista-login');
      if (errEnlace) mensaje($('#login-msg'), errEnlace, 'error');
    }
  });
}

arrancar();
