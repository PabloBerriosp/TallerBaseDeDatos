// Vistas de documentos de origen: carga (T03), revisión y conciliación (T04, T06, T11).
const { esc, formatear, fecha, idCorto } = require('../utils/format');
const { layout } = require('./layout');

const USUARIOS = ['rpinto.contab', 'ngarrido.tesoreria', 'acastro.finanzas', 'mlopez.booking'];
const FUENTES = ['SAP', 'COMPRAS', 'RINDE_GASTOS', 'TARJETA', 'HONORARIOS'];
const ESTADOS = ['PENDIENTE', 'OBSERVADO', 'VINCULADO', 'DESCARTADO'];
const TIPOS = ['COMPRA', 'RENDICION', 'TARJETA', 'HONORARIOS', 'SERV_EXTRANJERO'];

const opcion = (v, l, sel) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
const select = (name, items, sel, req = true) =>
  `<select name="${name}" ${req ? 'required' : ''}><option value="">— Seleccione —</option>${items.map((o) => opcion(o.value, o.label, sel)).join('')}</select>`;
const simples = (arr) => arr.map((v) => ({ value: v, label: v.replace(/_/g, ' ') }));
const usuarios = USUARIOS.map((u) => ({ value: u, label: u }));

function listado(filas, { eventos, filtros, aviso, error }) {
  const tbody = filas.map((r) => `
    <tr>
      <td><a href="/documentos/${esc(r.reg_id)}"><code>${idCorto(r.reg_id)}</code></a></td>
      <td>${esc(r.reg_fuente)}</td>
      <td>${esc(r.reg_id_externo)} / ${r.reg_nro_linea}</td>
      <td>${r.eve_codigo ? esc(r.eve_nombre) : `<span class="nulo">sin resolver (${esc(r.reg_codigo_recibido)})</span>`}</td>
      <td>${fecha(r.reg_fecha_documento)}</td>
      <td class="num">${formatear(r.reg_monto_documentado_clp, 'clp')}</td>
      <td>${r.gas_id ? `<a href="/gastos/${esc(r.gas_id)}">${esc(r.gas_descripcion)}</a>` : '<span class="nulo">—</span>'}</td>
      <td><span class="tag ${esc(r.reg_estado).toLowerCase()}">${esc(r.reg_estado)}</span>
          ${r.reg_observacion ? `<br><small>${esc(r.reg_observacion)}</small>` : ''}</td>
    </tr>`).join('');
  const contenido = `
  <form method="get" action="/documentos" class="filtros">
    <label>Evento ${select('eve_codigo', eventos, filtros.eve_codigo, false)}</label>
    <label>Estado ${select('estado', simples(ESTADOS), filtros.estado, false)}</label>
    <button class="btn">Filtrar</button>
    <a class="btn" href="/documentos/nuevo">+ Cargar documento</a>
  </form>
  <p class="contador">${filas.length} documentos · los pendientes y observados aparecen primero</p>
  <table><thead><tr><th>ID</th><th>Fuente</th><th>Documento / línea</th><th>Evento</th><th>Fecha</th>
  <th>Monto</th><th>Gasto vinculado</th><th>Estado</th></tr></thead>
  <tbody>${tbody || '<tr><td colspan="8">Sin documentos</td></tr>'}</tbody></table>`;
  return layout({ titulo: 'Documentos de origen', contenido, aviso, error, ruta: '/documentos' });
}

function formulario(v, { error }) {
  const contenido = `
  <p class="nota">El código de proyecto se ingresa tal como viene en el documento. Un trigger lo resuelve:
  si existe el evento lo asigna; si no, el documento queda OBSERVADO con PROYECTO_INVALIDO (RGN01).
  Fuente + N° documento + línea es única (RGN02).</p>
  <form method="post" action="/documentos" class="formulario">
    <label><span>Fuente *</span>${select('reg_fuente', simples(FUENTES), v.reg_fuente)}</label>
    <label><span>N° documento externo *</span><input name="reg_id_externo" maxlength="30" value="${esc(v.reg_id_externo)}" required></label>
    <label><span>Línea *</span><input type="number" name="reg_nro_linea" min="1" step="1" value="${esc(v.reg_nro_linea ?? 1)}" required></label>
    <label><span>Código de proyecto recibido *</span><input name="reg_codigo_recibido" maxlength="20" value="${esc(v.reg_codigo_recibido)}" required></label>
    <label><span>Fecha del documento *</span><input type="date" name="reg_fecha_documento" value="${fecha(v.reg_fecha_documento)}" required></label>
    <label><span>Monto documentado CLP *</span><input type="number" name="reg_monto_documentado_clp" min="1" step="1" value="${esc(v.reg_monto_documentado_clp)}" required></label>
    <label><span>Referencia *</span><input name="reg_referencia_documento" maxlength="60" value="${esc(v.reg_referencia_documento)}" required></label>
    <label><span>Cargado por *</span>${select('reg_cargado_por', usuarios, v.reg_cargado_por)}</label>
    <label><span>Moneda original</span>${select('moneda', simples(['CLP', 'USD', 'EUR']), v.moneda, false)}
      <small>Se guarda en reg_metadata (JSONB). Si no es CLP, indique monto y tipo de cambio.</small></label>
    <label><span>Monto en moneda original</span><input type="number" name="monto_original" min="0" step="0.01" value="${esc(v.monto_original)}"></label>
    <label><span>Tipo de cambio</span><input type="number" name="tipo_cambio" min="0" step="0.01" value="${esc(v.tipo_cambio)}"></label>
    <div class="botones"><button class="btn">Cargar</button><a href="/documentos">Cancelar</a></div>
  </form>`;
  return layout({ titulo: 'Cargar documento (T03)', contenido, error, ruta: '/documentos' });
}

function detalle(r, { candidatos, eventos, contrapartes, categorias, aviso, error }) {
  const abierto = ['PENDIENTE', 'OBSERVADO'].includes(r.reg_estado);
  const acciones = !abierto ? '' : `
  <div class="acciones-gasto">
    ${r.eve_codigo ? `
    <form method="post" action="/documentos/${esc(r.reg_id)}/conciliar" class="tarjeta">
      <strong>Conciliar con gasto existente (T04)</strong>
      ${select('gas_id', candidatos, '')} Revisor ${select('revisor', usuarios, '')}
      <button class="btn">Vincular</button></form>
    <form method="post" action="/documentos/${esc(r.reg_id)}/crear-gasto" class="tarjeta">
      <strong>Crear gasto nuevo desde el documento (T06)</strong>
      Contraparte ${select('con_id', contrapartes, '')} Categoría ${select('cat_id', categorias, '')}
      Tipo ${select('gas_tipo', simples(TIPOS), '')}
      <input name="gas_referencia_contrato" placeholder="Contrato (honorarios)" maxlength="30">
      <input name="gas_descripcion" placeholder="Descripción" maxlength="200" required>
      Preparado por ${select('gas_preparado_por', usuarios, '')}
      <button class="btn">Crear gasto PENDIENTE</button></form>`
    : `
    <form method="post" action="/documentos/${esc(r.reg_id)}/asignar-evento" class="tarjeta">
      <strong>Corregir proyecto</strong> ${select('eve_codigo', eventos, '')}
      <button class="btn">Asignar y dejar PENDIENTE</button></form>`}
    <form method="post" action="/documentos/${esc(r.reg_id)}/observar" class="tarjeta">
      <strong>Rechazar vínculo / dejar pendiente con observación</strong>
      <input name="motivo" placeholder="Motivo, p. ej. falta respaldo" maxlength="250" required>
      Revisor ${select('revisor', usuarios, '')}<button class="btn peligro">Observar</button></form>
    <form method="post" action="/documentos/${esc(r.reg_id)}/descartar" class="tarjeta">
      <strong>Descartar copia duplicada (RGN03)</strong>
      <input name="motivo" placeholder="Duplica el documento N°…" maxlength="250" required>
      Revisor ${select('revisor', usuarios, '')}<button class="btn peligro">Descartar</button></form>
  </div>`;
  const contenido = `
  <dl class="ficha">
    <dt>Fuente</dt><dd>${esc(r.reg_fuente)} · ${esc(r.reg_id_externo)} / línea ${r.reg_nro_linea}</dd>
    <dt>Código recibido</dt><dd>${esc(r.reg_codigo_recibido) || '<span class="nulo">—</span>'}</dd>
    <dt>Evento resuelto</dt><dd>${r.eve_codigo ? `${esc(r.eve_codigo)} · ${esc(r.eve_nombre)}` : '<span class="nulo">sin resolver</span>'}</dd>
    <dt>Documento</dt><dd>${esc(r.reg_referencia_documento)} · ${fecha(r.reg_fecha_documento)} · ${formatear(r.reg_monto_documentado_clp, 'clp')}</dd>
    <dt>Estado</dt><dd><span class="tag ${esc(r.reg_estado).toLowerCase()}">${esc(r.reg_estado)}</span>
      cargado por ${esc(r.reg_cargado_por)}${r.reg_revisado_por ? `, revisado por ${esc(r.reg_revisado_por)}` : ''}
      ${r.reg_observacion ? `<br>${esc(r.reg_observacion)}` : ''}</dd>
    <dt>Gasto</dt><dd>${r.gas_id ? `<a href="/gastos/${esc(r.gas_id)}">${esc(r.gas_descripcion)}</a> (${esc(r.gas_estado)})` : '<span class="nulo">sin vincular</span>'}</dd>
    <dt>Metadatos (JSONB)</dt><dd>${r.reg_metadata ? `<code>${esc(JSON.stringify(typeof r.reg_metadata === 'string' ? JSON.parse(r.reg_metadata) : r.reg_metadata))}</code>` : '<span class="nulo">—</span>'}</dd>
  </dl>
  ${acciones}
  <p><a href="/documentos">← Volver a documentos</a></p>`;
  return layout({ titulo: `Documento ${idCorto(r.reg_id)}`, contenido, aviso, error, ruta: '/documentos' });
}

module.exports = { listado, formulario, detalle };
