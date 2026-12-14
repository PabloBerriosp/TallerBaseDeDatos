// Vistas de presupuestos versionados (cambiar presupuesto, RGN05).
const { esc, formatear, fecha } = require('../utils/format');
const { layout } = require('./layout');

const USUARIOS = ['acastro.finanzas', 'rpinto.contab', 'mlopez.booking', 'ngarrido.tesoreria'];
const opcion = (v, l, sel) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
const select = (name, items, sel, req = true) =>
  `<select name="${name}" ${req ? 'required' : ''}><option value="">— Seleccione —</option>${items.map((o) => opcion(o.value, o.label, sel)).join('')}</select>`;
const usuarios = USUARIOS.map((u) => ({ value: u, label: u }));

function listado(versiones, { eventos, eveCodigo, aviso, error }) {
  const tbody = versiones.map((v) => `
    <tr>
      <td><a href="/presupuestos/${v.ver_id}">${esc(v.eve_codigo)} · v${v.ver_numero}</a></td>
      <td>${esc(v.eve_nombre)}</td>
      <td>${fecha(v.ver_fecha_corte)}</td>
      <td class="num">${formatear(v.costos_clp, 'clp')}</td>
      <td class="num">${formatear(v.ingresos_clp, 'clp')}</td>
      <td class="num">${v.lineas}</td>
      <td><span class="tag ${v.ver_estado === 'VALIDADA' ? 'validado' : v.ver_estado === 'BORRADOR' ? 'pendiente' : 'anulado'}">${esc(v.ver_estado)}</span></td>
      <td>${esc(v.ver_preparado_por)}${v.ver_validado_por ? ` / ${esc(v.ver_validado_por)}` : ''}</td>
    </tr>`).join('');
  const contenido = `
  <p class="nota">La versión 1 validada es la línea base; nunca se modifica. Cambiar el presupuesto crea una
  revisión en BORRADOR (procedimiento <code>sp_nueva_revision_presupuesto</code>) que copia la última versión validada.</p>
  <form method="get" action="/presupuestos" class="filtros">
    <label>Evento ${select('eve_codigo', eventos, eveCodigo, false)}</label><button class="btn">Filtrar</button>
  </form>
  <form method="post" action="/presupuestos/revision" class="filtros tarjeta">
    <strong>Nueva revisión</strong> Evento ${select('eve_codigo', eventos, eveCodigo)}
    Preparada por ${select('preparador', usuarios, '')}
    Fecha de corte <input type="date" name="fecha_corte" required>
    <button class="btn">Crear borrador</button>
  </form>
  <table><thead><tr><th>Versión</th><th>Evento</th><th>Corte</th><th>Costos</th><th>Ingresos</th><th>Líneas</th>
  <th>Estado</th><th>Preparó / validó</th></tr></thead><tbody>${tbody}</tbody></table>`;
  return layout({ titulo: 'Presupuestos', contenido, aviso, error, ruta: '/presupuestos' });
}

function detalle(v, lineas, { categorias, aviso, error }) {
  const borrador = v.ver_estado === 'BORRADOR';
  const tot = (n) => lineas.filter((l) => l.cat_naturaleza === n).reduce((s, l) => s + Number(l.lin_monto_clp), 0);
  const tbody = lineas.map((l) => `
    <tr><td>${l.lin_nro}</td><td>${esc(l.cat_codigo)} · ${esc(l.cat_nombre)}</td><td>${esc(l.cat_naturaleza)}</td>
    <td>${borrador ? `<form method="post" action="/presupuestos/${v.ver_id}/lineas/${l.lin_nro}" class="inline">
        <input name="lin_descripcion" value="${esc(l.lin_descripcion)}" maxlength="200" size="40">
        <input type="number" name="lin_monto_clp" value="${esc(l.lin_monto_clp)}" min="0" step="1">
        <button class="btn chico">Guardar</button></form>`
    : `${esc(l.lin_descripcion)}`}</td>
    <td class="num">${formatear(l.lin_monto_clp, 'clp')}</td></tr>`).join('');
  const contenido = `
  <dl class="ficha">
    <dt>Evento</dt><dd>${esc(v.eve_codigo)} · ${esc(v.eve_nombre)}</dd>
    <dt>Versión</dt><dd>${v.ver_numero} · corte ${fecha(v.ver_fecha_corte)} · <strong>${esc(v.ver_estado)}</strong></dd>
    <dt>Totales</dt><dd>Costos ${formatear(tot('COSTO'), 'clp')} · Ingresos ${formatear(tot('INGRESO'), 'clp')}</dd>
    <dt>Responsables</dt><dd>preparó ${esc(v.ver_preparado_por)}${v.ver_validado_por ? `, validó ${esc(v.ver_validado_por)}` : ''}</dd>
  </dl>
  ${borrador ? `
  <div class="acciones-gasto">
    <form method="post" action="/presupuestos/${v.ver_id}/lineas" class="tarjeta">
      <strong>Agregar línea</strong> ${select('cat_id', categorias, '')}
      <input name="lin_descripcion" placeholder="Descripción" maxlength="200" required>
      <input type="number" name="lin_monto_clp" min="0" step="1" placeholder="Monto CLP" required>
      <button class="btn">Agregar</button></form>
    <form method="post" action="/presupuestos/${v.ver_id}/validar" class="tarjeta">
      <strong>Validar revisión</strong> (queda inmutable; el validador debe ser distinto de quien la preparó)
      ${select('validador', usuarios, '')}<button class="btn">Validar</button></form>
  </div>` : '<p class="nota">Versión validada: sus líneas son de solo lectura (trigger RGN05).</p>'}
  <table><thead><tr><th>N°</th><th>Categoría</th><th>Naturaleza</th><th>Descripción</th><th>Monto</th></tr></thead>
  <tbody>${tbody}</tbody></table>
  <p><a href="/presupuestos?eve_codigo=${encodeURIComponent(v.eve_codigo)}">← Versiones del evento</a></p>`;
  return layout({ titulo: `Presupuesto ${v.eve_codigo} v${v.ver_numero}`, contenido, aviso, error, ruta: '/presupuestos' });
}

module.exports = { listado, detalle };
