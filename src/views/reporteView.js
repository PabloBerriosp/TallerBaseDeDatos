// Vistas de reportes analíticos (consumen las vistas vw_* de la BD).
const { esc, formatear } = require('../utils/format');
const { layout } = require('./layout');

const TIPOS_SHOW = ['CONCIERTO', 'FESTIVAL', 'STANDUP', 'TRIBUTO'];
const SEMAFOROS = ['OK', 'ALERTA', 'PROVISIONAL', 'SIN BASE'];

function indice(reportes) {
  const items = Object.entries(reportes).map(([k, r]) => `
    <a class="tarjeta-reporte" href="/reportes/${k}">
      <strong>${esc(r.titulo)}</strong><span>${esc(r.descripcion)}</span><code>${esc(r.vista)}</code></a>`).join('');
  const contenido = `<p>Cada reporte ejecuta <code>SELECT * FROM vw_…</code> sobre una vista creada en PostgreSQL.
  Los filtros se envían como parámetros ($1, $2…). También disponibles como JSON en <code>/api/reportes/&lt;clave&gt;</code>.</p>
  <div class="grilla">${items}<a class="tarjeta-reporte" href="/reportes/division">
  <strong>Q4 · División con parámetros completos (t, d1, d2)</strong><span>Ejecuta la función fn_q4_contrapartes_todos($1,$2,$3).</span>
  <code>fn_q4_contrapartes_todos</code></a></div>`;
  return layout({ titulo: 'Reportes analíticos', contenido, ruta: '/reportes' });
}

function controlFiltro(f, valor, eventos) {
  const opts = (arr) => arr.map((o) => {
    const v = typeof o === 'string' ? o : o.value;
    const l = typeof o === 'string' ? o : o.label;
    return `<option value="${esc(v)}" ${String(v) === String(valor ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
  }).join('');
  if (f.tipo === 'evento') return `<select name="${f.nombre}"><option value="">Todos</option>${opts(eventos)}</select>`;
  if (f.tipo === 'tipo_show') return `<select name="${f.nombre}"><option value="">Todos</option>${opts(TIPOS_SHOW)}</select>`;
  if (f.tipo === 'semaforo') return `<select name="${f.nombre}"><option value="">Todos</option>${opts(SEMAFOROS)}</select>`;
  return `<input type="date" name="${f.nombre}" value="${esc(valor)}">`;
}

function tabla(columnas, filas, formatos) {
  const thead = columnas.map((c) => `<th>${esc(c)}</th>`).join('');
  const tbody = filas.map((f) => `<tr>${columnas.map((c) => {
    const tipo = formatos[c];
    let clase = tipo === 'clp' || tipo === 'pct' ? 'num' : '';
    if (c === 'semaforo') clase += ` sem-${String(f[c]).replace(' ', '-').toLowerCase()}`;
    if (c === 'resultado_economico' && Number(f[c]) < 0) clase += ' negativo';
    // Porcentaje NULL = denominador cero (evento sin presupuesto o sin gastos): "sin base", no 0 % ni 100 %
    const sinBase = tipo === 'pct' && f[c] === null;
    return `<td class="${clase}">${sinBase ? '<span class="nulo">sin base</span>' : formatear(f[c], tipo)}</td>`;
  }).join('')}</tr>`).join('');
  return `<table><thead><tr>${thead}</tr></thead><tbody>${tbody || `<tr><td colspan="${columnas.length}">Sin resultados</td></tr>`}</tbody></table>`;
}

// Períodos predefinidos: el usuario elige, no escribe; las fechas viajan como parámetros
function periodos(clave, valores) {
  const hoy = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const y = hoy.getUTCFullYear(), m = hoy.getUTCMonth();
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

function reporte(clave, { def, rows, columnas }, valores, eventos) {
  const filtros = def.filtros.map((f) => `<label>${esc(f.etiqueta)} ${controlFiltro(f, valores[f.nombre], eventos)}</label>`).join('');
  const qs = new URLSearchParams(Object.entries(valores).filter(([, v]) => v)).toString();
  const contenido = `
  <p>${esc(def.descripcion)}</p>
  <p class="nota">Fuente: <code>SELECT * FROM ${esc(def.vista)}</code>${def.filtros.length ? ' con filtros parametrizados' : ''}.
  <a href="/api/reportes/${clave}${qs ? `?${qs}` : ''}">Ver JSON</a></p>
  ${def.filtros.some((f) => f.nombre === 'd1') ? periodos(clave, valores) : ''}
  ${filtros ? `<form method="get" class="filtros">${filtros}<button class="btn">Aplicar</button><a href="/reportes/${clave}">Limpiar</a></form>` : ''}
  <p class="contador">${rows.length} filas</p>
  ${tabla(columnas, rows, def.formatos)}
  <p><a href="/reportes">← Todos los reportes</a></p>`;
  return layout({ titulo: def.titulo, contenido, ruta: '/reportes' });
}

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
