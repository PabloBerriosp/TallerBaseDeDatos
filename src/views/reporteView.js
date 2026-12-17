/**
 * ============================================================================
 * VISTAS DE REPORTES ANALÍTICOS Y KPIs (HTML)
 * ============================================================================
 * Genera las interfaces visuales para explorar las consultas analíticas y vistas
 * SQL (`vw_*`) definidas en PostgreSQL:
 * 1. `indice`   : Grilla con tarjetas descriptivas de todos los reportes y acceso
 *                 a la consulta especial de división relacional.
 * 2. `reporte`  : Vista dinámica para cualquier reporte registrado en `REPORTES`,
 *                 con atajos de períodos, formulario de filtros, enlace a API JSON
 *                 y tabla formateada con resaltado visual (semáforos y negativos).
 * 3. `division` : Formulario específico para ejecutar la división relacional Q4
 *                 parametrizada (`fn_q4_contrapartes_todos`).
 *
 * Seguridad: Todas las interpolaciones de datos pasan por `esc()` o `formatear()`
 * para prevenir inyección de código (XSS).
 */

const { esc, formatear } = require('../utils/format');
const { layout } = require('./layout');

// ----------------------------------------------------------------------------
// CATÁLOGOS ESTÁTICOS PARA CONTROLES DE FILTRO
// ----------------------------------------------------------------------------
const TIPOS_SHOW = ['CONCIERTO', 'FESTIVAL', 'STANDUP', 'TRIBUTO'];
const SEMAFOROS = ['OK', 'ALERTA', 'PROVISIONAL', 'SIN BASE'];

// ----------------------------------------------------------------------------
// 1. ÍNDICE / CATÁLOGO PRINCIPAL DE REPORTES (GET /reportes)
// ----------------------------------------------------------------------------

/**
 * Renderiza la grilla principal con tarjetas de acceso rápido a cada reporte
 * analítico disponible en `reporteModel.REPORTES`, más la tarjeta especial de
 * división relacional parametrizada.
 *
 * @param {Object} reportes - Diccionario de definiciones de reportes (`REPORTES`).
 * @returns {string} HTML completo envuelto en el layout principal.
 */
function indice(reportes) {
  const items = Object.entries(reportes).map(([k, r]) => `
    <a class="tarjeta-reporte" href="/reportes/${k}">
      <strong>${esc(r.titulo)}</strong>
      <span>${esc(r.descripcion)}</span>
      <code>${esc(r.vista)}</code>
    </a>`).join('');

  const contenido = `
  <p>Cada reporte ejecuta <code>SELECT * FROM vw_…</code> sobre una vista creada en PostgreSQL.
  Los filtros se envían como parámetros ($1, $2…). También disponibles como JSON en <code>/api/reportes/&lt;clave&gt;</code>.</p>
  <div class="grilla">
    ${items}
    <a class="tarjeta-reporte" href="/reportes/division">
      <strong>Q4 · División con parámetros completos (t, d1, d2)</strong>
      <span>Ejecuta la función fn_q4_contrapartes_todos($1,$2,$3).</span>
      <code>fn_q4_contrapartes_todos</code>
    </a>
  </div>`;

  return layout({ titulo: 'Reportes analíticos', contenido, ruta: '/reportes' });
}

// ----------------------------------------------------------------------------
// 2. HELPERS DE RENDERIZADO DE FILTROS, PERÍODOS Y TABLAS DE RESULTADOS
// ----------------------------------------------------------------------------

/**
 * Construye el control HTML adecuado (`<select>` o `<input type="date">`) según
 * el tipo de filtro configurado en la definición del reporte.
 *
 * @param {Object} f - Metadatos del filtro (`nombre`, `etiqueta`, `tipo`).
 * @param {string} valor - Valor actual recibido en `req.query` para mantener selección.
 * @param {Array<{value: string, label: string}>} eventos - Catálogo de eventos activos.
 * @returns {string} Control HTML listo para insertar dentro de un `<label>`.
 */
function controlFiltro(f, valor, eventos) {
  // Convierte tanto arreglos de strings simples como objetos { value, label } en <option>
  const opts = (arr) => arr.map((o) => {
    const v = typeof o === 'string' ? o : o.value;
    const l = typeof o === 'string' ? o : o.label;
    return `<option value="${esc(v)}" ${String(v) === String(valor ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
  }).join('');

  if (f.tipo === 'evento') return `<select name="${f.nombre}"><option value="">Todos</option>${opts(eventos)}</select>`;
  if (f.tipo === 'tipo_show') return `<select name="${f.nombre}"><option value="">Todos</option>${opts(TIPOS_SHOW)}</select>`;
  if (f.tipo === 'semaforo') return `<select name="${f.nombre}"><option value="">Todos</option>${opts(SEMAFOROS)}</select>`;

  // Por defecto asume filtro de fecha ('date')
  return `<input type="date" name="${f.nombre}" value="${esc(valor)}">`;
}

/**
 * Genera una tabla HTML dinámica a partir de los nombres de columnas devueltos
 * por PostgreSQL, aplicando formato visual y clases CSS contextuales (semáforos
 * de alerta y números negativos en rojo).
 *
 * @param {Array<string>} columnas - Lista ordenada de nombres de columna SQL.
 * @param {Array<Object>} filas - Filas resultantes de la consulta.
 * @param {Object} formatos - Diccionario columna -> tipo de formato ('clp', 'pct', 'fecha', etc.).
 * @returns {string} Tabla HTML completa (`<table>...</table>`).
 */
function tabla(columnas, filas, formatos) {
  const thead = columnas.map((c) => `<th>${esc(c)}</th>`).join('');

  const tbody = filas.map((f) => `<tr>${columnas.map((c) => {
    const tipo = formatos[c];
    let clase = tipo === 'clp' || tipo === 'pct' ? 'num' : '';

    // Clases semánticas para colorear estados de semáforo (ej. 'sem-ok', 'sem-alerta', 'sem-sin-base')
    if (c === 'semaforo') clase += ` sem-${String(f[c]).replace(' ', '-').toLowerCase()}`;

    // Destaca pérdidas o resultados económicos negativos
    if (c === 'resultado_economico' && Number(f[c]) < 0) clase += ' negativo';

    // Porcentaje NULL = denominador cero (evento sin presupuesto o sin gastos): "sin base", no 0 % ni 100 %
    const sinBase = tipo === 'pct' && f[c] === null;
    return `<td class="${clase}">${sinBase ? '<span class="nulo">sin base</span>' : formatear(f[c], tipo)}</td>`;
  }).join('')}</tr>`).join('');

  return `<table><thead><tr>${thead}</tr></thead><tbody>${tbody || `<tr><td colspan="${columnas.length}">Sin resultados</td></tr>`}</tbody></table>`;
}

/**
 * Genera enlaces rápidos de rangos de fechas predefinidos (este mes, últimos 3 meses,
 * semestres y año actual) usando intervalos semiabiertos `[d1, d2)` en UTC,
 * preservando cualquier otro filtro activo en la URL.
 *
 * @param {string} clave - Clave del reporte actual (ej. 'kpi1').
 * @param {Object} valores - Parámetros actuales de `req.query`.
 * @returns {string} Barra de enlaces rápidos de períodos.
 */
function periodos(clave, valores) {
  const hoy = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const y = hoy.getUTCFullYear();
  const m = hoy.getUTCMonth();

  // Intervalos semiabiertos [d1, d2): d1 inclusive, d2 exclusivo (primer día del período siguiente)
  const lista = [
    ['Este mes', iso(new Date(Date.UTC(y, m, 1))), iso(new Date(Date.UTC(y, m + 1, 1)))],
    ['Últimos 3 meses', iso(new Date(Date.UTC(y, m - 2, 1))), iso(new Date(Date.UTC(y, m + 1, 1)))],
    ['Primer semestre ' + y, `${y}-01-01`, `${y}-07-01`],
    ['Segundo semestre ' + y, `${y}-07-01`, `${y + 1}-01-01`],
    ['Año ' + y, `${y}-01-01`, `${y + 1}-01-01`],
  ];

  return `<p class="periodos">Períodos: ${lista.map(([t, d1, d2]) => {
    const qs = new URLSearchParams({ ...valores, d1, d2 }).toString();
    const activo = valores.d1 === d1 && valores.d2 === d2;
    return `<a class="${activo ? 'activo' : ''}" href="/reportes/${clave}?${qs}">${esc(t)}</a>`;
  }).join(' · ')}</p>`;
}

// ----------------------------------------------------------------------------
// 3. VISTA DE REPORTE INDIVIDUAL (GET /reportes/:clave)
// ----------------------------------------------------------------------------

/**
 * Renderiza la pantalla completa de un reporte específico: descripción, fuente SQL,
 * enlace directo a su equivalente JSON con los mismos filtros aplicados, atajos de
 * período (si filtra por `d1`), formulario de filtros y tabla de resultados.
 *
 * @param {string} clave - Clave identificadora del reporte.
 * @param {Object} resultado - Objeto devuelto por `reporteModel.consultar` (`def`, `rows`, `columnas`).
 * @param {Object} valores - Filtros recibidos en `req.query`.
 * @param {Array<Object>} eventos - Lista de eventos para el selector de filtro.
 * @returns {string} HTML completo envuelto en el layout principal.
 */
function reporte(clave, { def, rows, columnas }, valores, eventos) {
  const filtros = def.filtros
    .map((f) => `<label>${esc(f.etiqueta)} ${controlFiltro(f, valores[f.nombre], eventos)}</label>`)
    .join('');

  // Reconstruye la query string limpia (sin parámetros vacíos) para el enlace "Ver JSON"
  const qs = new URLSearchParams(Object.entries(valores).filter(([, v]) => v)).toString();

  const contenido = `
  <p>${esc(def.descripcion)}</p>
  <p class="nota">Fuente: <code>SELECT * FROM ${esc(def.vista)}</code>${def.filtros.length ? ' con filtros parametrizados' : ''}.
  <a href="/api/reportes/${clave}${qs ? `?${qs}` : ''}">Ver JSON</a></p>

  ${def.filtros.some((f) => f.nombre === 'd1') ? periodos(clave, valores) : ''}

  ${filtros
    ? `<form method="get" class="filtros">${filtros}<button class="btn">Aplicar</button><a href="/reportes/${clave}">Limpiar</a></form>`
    : ''}

  <p class="contador">${rows.length} filas</p>
  ${tabla(columnas, rows, def.formatos)}
  <p><a href="/reportes">← Todos los reportes</a></p>`;

  return layout({ titulo: def.titulo, contenido, ruta: '/reportes' });
}

// ----------------------------------------------------------------------------
// 4. VISTA DE DIVISIÓN RELACIONAL PARAMETRIZADA (GET /reportes/division)
// ----------------------------------------------------------------------------

/**
 * Renderiza el formulario y tabla de resultados para la consulta de división
 * relacional Q4 (`fn_q4_contrapartes_todos(t, d1, d2)`).
 * Solo renderiza la tabla si `consultado` es true (evita mostrar "Sin resultados"
 * antes de que el usuario presione "Calcular R ÷ S").
 *
 * @param {Object} params - Parámetros de búsqueda (`tipo`, `d1`, `d2`).
 * @param {Array<Object>} filas - Contrapartes resultantes de la división.
 * @param {boolean} consultado - Indica si la consulta ya fue ejecutada por el usuario.
 * @returns {string} HTML completo envuelto en el layout principal.
 */
function division({ tipo, d1, d2 }, filas, consultado) {
  const contenido = `
  <p>Contrapartes con al menos un gasto validado en <strong>todos</strong> los eventos cerrados del tipo <em>t</em>
  realizados en [d1, d2). Si no hay eventos comparables, el resultado es vacío.</p>
  <form method="get" class="filtros">
    <label>Tipo (t) <select name="tipo" required>${TIPOS_SHOW.map((t) => `<option ${t === tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>d1 <input type="date" name="d1" value="${esc(d1)}" required></label>
    <label>d2 <input type="date" name="d2" value="${esc(d2)}" required></label>
    <button class="btn">Calcular R ÷ S</button>
  </form>
  ${consultado ? tabla(['con_id', 'con_nombre'], filas, {}) : ''}
  <p><a href="/reportes">← Todos los reportes</a></p>`;

  return layout({ titulo: 'Q4 · División relacional parametrizada', contenido, ruta: '/reportes' });
}

module.exports = { indice, reporte, division };