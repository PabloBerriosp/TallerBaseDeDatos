// Vistas de gastos: listado con cruce de FKs, formulario, detalle y acciones de revisión.
const { esc, formatear, fecha, idCorto } = require('../utils/format');
const { layout } = require('./layout');

const USUARIOS = ['rpinto.contab', 'ngarrido.tesoreria', 'acastro.finanzas', 'mlopez.booking'];
const ESTADOS = ['PENDIENTE', 'VALIDADO', 'OBSERVADO', 'ANULADO'];
const TIPOS = ['COMPRA', 'RENDICION', 'TARJETA', 'HONORARIOS', 'SERV_EXTRANJERO'];

const opcion = (v, l, sel) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
const select = (name, items, sel, req = true) =>
  `<select name="${name}" ${req ? 'required' : ''}><option value="">— Seleccione —</option>${items.map((o) => opcion(o.value, o.label, sel)).join('')}</select>`;
const simples = (arr) => arr.map((v) => ({ value: v, label: v.replace(/_/g, ' ') }));

function listado(filas, { eventos, filtros, aviso, error }) {
  const total = filas.reduce((s, f) => s + (f.gas_estado === 'VALIDADO' ? Number(f.gas_monto_clp) : 0), 0);
  const tbody = filas.map((f) => `
    <tr class="estado-${esc(f.gas_estado)}">
      <td><a href="/gastos/${esc(f.gas_id)}"><code>${idCorto(f.gas_id)}</code></a></td>
      <td title="${esc(f.eve_codigo)}">${esc(f.eve_nombre)}</td>
      <td>${esc(f.con_nombre)}</td>
      <td>${esc(f.cat_codigo)} · ${esc(f.cat_nombre)}</td>
      <td>${fecha(f.gas_fecha_incurrido)}</td>
      <td>${esc(f.gas_descripcion)}</td>
      <td class="num">${formatear(f.gas_monto_clp, 'clp')}</td>
      <td class="num">${formatear(f.saldo_clp, 'clp')}</td>
      <td><span class="tag ${esc(f.gas_estado).toLowerCase()}">${esc(f.gas_estado)}</span></td>
    </tr>`).join('');
  const contenido = `
  <form method="get" action="/gastos" class="filtros">
    <label>Evento ${select('eve_codigo', eventos, filtros.eve_codigo, false)}</label>
    <label>Estado ${select('estado', simples(ESTADOS), filtros.estado, false)}</label>
    <button class="btn">Filtrar</button>
    <a class="btn" href="/gastos/nuevo">+ Registrar gasto</a>
  </form>
  <p class="contador">${filas.length} gastos · costo incurrido validado del filtro: <strong>${formatear(total, 'clp')}</strong></p>
  <table><thead><tr><th>ID</th><th>Evento</th><th>Contraparte</th><th>Categoría</th><th>Fecha</th>
  <th>Descripción</th><th>Monto</th><th>Saldo</th><th>Estado</th></tr></thead>
  <tbody>${tbody || '<tr><td colspan="9">Sin gastos para el filtro</td></tr>'}</tbody></table>`;
  return layout({ titulo: 'Gastos', contenido, aviso, error, ruta: '/gastos' });
}

function formulario(v, { eventos, contrapartes, categorias, error, id }) {
  const esEdicion = Boolean(id);
  const contenido = `
  <form method="post" action="${esEdicion ? `/gastos/${id}` : '/gastos'}" class="formulario">
    ${esEdicion
    ? `<label><span>Evento</span><input value="${esc(v.eve_codigo)}" readonly></label>`
    : `<label><span>Evento *</span>${select('eve_codigo', eventos, v.eve_codigo)}</label>`}
    <label><span>Contraparte *</span>${select('con_id', contrapartes, v.con_id)}</label>
    <label><span>Categoría de costo *</span>${select('cat_id', categorias, v.cat_id)}</label>
    <label><span>Tipo de gasto *</span>${select('gas_tipo', simples(TIPOS), v.gas_tipo)}</label>
    <label><span>Fecha incurrido *</span><input type="date" name="gas_fecha_incurrido" value="${fecha(v.gas_fecha_incurrido)}" required></label>
    <label><span>Monto CLP neto *</span><input type="number" name="gas_monto_clp" min="1" step="1" value="${esc(v.gas_monto_clp)}" required></label>
    <label><span>Referencia de contrato</span><input name="gas_referencia_contrato" maxlength="30" value="${esc(v.gas_referencia_contrato)}">
      <small>Obligatoria para HONORARIOS (RGN07)</small></label>
    <label><span>Descripción *</span><input name="gas_descripcion" maxlength="200" value="${esc(v.gas_descripcion)}" required></label>
    ${esEdicion ? '' : `<label><span>Preparado por *</span>${select('gas_preparado_por', USUARIOS.map((u) => ({ value: u, label: u })), v.gas_preparado_por)}</label>`}
    <div class="botones"><button class="btn">${esEdicion ? 'Guardar' : 'Registrar como PENDIENTE'}</button><a href="/gastos">Cancelar</a></div>
  </form>`;
  return layout({ titulo: esEdicion ? `Editar gasto ${idCorto(id)}` : 'Registrar gasto', contenido, error, ruta: '/gastos' });
}

function detalle(g, { documentos, pagos, historial = [], aviso, error }) {
  const pagado = pagos.reduce((s, p) => s + Number(p.pag_monto_clp), 0);
  const filaDoc = documentos.map((d) => `<tr><td>${esc(d.reg_fuente)}</td><td>${esc(d.reg_id_externo)} / ${d.reg_nro_linea}</td>
    <td>${esc(d.reg_referencia_documento)}</td><td>${fecha(d.reg_fecha_documento)}</td>
    <td class="num">${formatear(d.reg_monto_documentado_clp, 'clp')}</td><td>${esc(d.reg_estado)}</td></tr>`).join('');
  const filaPago = pagos.map((p) => `<tr><td>${fecha(p.pag_fecha)}</td><td>${esc(p.pag_referencia)}</td>
    <td class="num">${formatear(p.pag_monto_clp, 'clp')}</td><td>${esc(p.pag_registrado_por)}</td></tr>`).join('');
  const usuarios = USUARIOS.map((u) => ({ value: u, label: u }));
  const editable = ['PENDIENTE', 'OBSERVADO'].includes(g.gas_estado);
  const contenido = `
  <dl class="ficha">
    <dt>Evento</dt><dd>${esc(g.eve_codigo)} · ${esc(g.eve_nombre)}</dd>
    <dt>Contraparte</dt><dd>${esc(g.con_nombre)}</dd>
    <dt>Categoría</dt><dd>${esc(g.cat_codigo)} · ${esc(g.cat_nombre)}</dd>
    <dt>Tipo</dt><dd>${esc(g.gas_tipo)} ${g.gas_referencia_contrato ? `(contrato ${esc(g.gas_referencia_contrato)})` : ''}</dd>
    <dt>Descripción</dt><dd>${esc(g.gas_descripcion)}</dd>
    <dt>Monto</dt><dd>${formatear(g.gas_monto_clp, 'clp')} · pagado ${formatear(pagado, 'clp')} · saldo ${formatear(Number(g.gas_monto_clp) - pagado, 'clp')}</dd>
    <dt>Estado</dt><dd><span class="tag ${esc(g.gas_estado).toLowerCase()}">${esc(g.gas_estado)}</span>
      preparado por ${esc(g.gas_preparado_por)}${g.gas_revisado_por ? `, revisado por ${esc(g.gas_revisado_por)}` : ''}
      ${g.gas_motivo_anulacion ? `<br>Motivo de anulación: ${esc(g.gas_motivo_anulacion)}` : ''}</dd>
  </dl>
  <div class="acciones-gasto">
    ${editable ? `<a class="btn" href="/gastos/${esc(g.gas_id)}/editar">Editar</a>
    <form method="post" action="/gastos/${esc(g.gas_id)}/validar" class="tarjeta">
      <strong>Validar (T08)</strong> Revisor ${select('revisor', usuarios, '')}<button class="btn">Validar</button></form>` : ''}
    ${g.gas_estado !== 'ANULADO' && pagos.length === 0 ? `
    <form method="post" action="/gastos/${esc(g.gas_id)}/anular" class="tarjeta">
      <strong>Anular (T11)</strong> <input name="motivo" placeholder="Motivo de anulación" maxlength="200" required>
      Revisor ${select('revisor', usuarios, '')}<button class="btn peligro">Anular</button></form>` : ''}
    ${g.gas_estado === 'VALIDADO' ? `
    <form method="post" action="/gastos/${esc(g.gas_id)}/pagos" class="tarjeta">
      <strong>Registrar pago (T09)</strong>
      <input type="date" name="pag_fecha" required> <input type="number" name="pag_monto_clp" min="1" step="1" placeholder="Monto" required>
      <input name="pag_referencia" placeholder="Referencia TRF" maxlength="30" required>
      ${select('pag_registrado_por', usuarios, 'ngarrido.tesoreria')}<button class="btn">Pagar</button></form>` : ''}
  </div>
  <h2>Documentos de origen</h2>
  <table><thead><tr><th>Fuente</th><th>Documento / línea</th><th>Referencia</th><th>Fecha</th><th>Monto</th><th>Estado</th></tr></thead>
  <tbody>${filaDoc || '<tr><td colspan="6">Sin documentos vinculados</td></tr>'}</tbody></table>
  <h2>Pagos</h2>
  <table><thead><tr><th>Fecha</th><th>Referencia</th><th>Monto</th><th>Registrado por</th></tr></thead>
  <tbody>${filaPago || '<tr><td colspan="4">Sin pagos</td></tr>'}</tbody></table>
  <h2>Historial (auditoría por trigger)</h2>
  <table><thead><tr><th>Instante</th><th>Operación</th><th>Usuario BD</th><th>Estado</th><th>Monto</th><th>Revisor</th></tr></thead>
  <tbody>${historial.map((h) => `<tr><td>${esc(String(h.aud_instante).slice(0, 19).replace('T', ' '))}</td><td>${esc(h.aud_operacion)}</td>
    <td>${esc(h.aud_usuario)}</td><td>${h.estado_antes ? `${esc(h.estado_antes)} → ` : ''}${esc(h.estado_despues)}</td>
    <td class="num">${h.monto_antes && h.monto_antes !== h.monto_despues ? `${formatear(h.monto_antes, 'clp')} → ` : ''}${formatear(h.monto_despues, 'clp')}</td>
    <td>${esc(h.revisado_por) || '<span class="nulo">—</span>'}</td></tr>`).join('') || '<tr><td colspan="6">Sin registros</td></tr>'}</tbody></table>
  <p><a href="/gastos?eve_codigo=${encodeURIComponent(g.eve_codigo)}">← Volver a los gastos del evento</a></p>`;
  return layout({ titulo: `Gasto ${idCorto(g.gas_id)}`, contenido, aviso, error, ruta: '/gastos' });
}

module.exports = { listado, formulario, detalle };
