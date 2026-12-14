// Vistas genéricas de mantenedor: listado (R) y formulario (C/U).
const { esc, formatear, fecha } = require('../utils/format');
const { layout } = require('./layout');

function listado(cfg, filas, { incluirBajas, aviso, error }) {
  const thead = cfg.columnas.map((c) => `<th>${esc(c.etiqueta)}</th>`).join('') + '<th>Vigencia</th><th></th>';
  const tbody = filas.map((f) => {
    const id = f[cfg.pk];
    const activo = f[cfg.campoActivo];
    const celdas = cfg.columnas.map((c) => `<td class="${c.tipo === 'clp' || c.tipo === 'num' ? 'num' : ''}">${formatear(f[c.campo], c.tipo)}</td>`).join('');
    const acciones = activo
      ? `<a class="btn chico" href="${cfg.ruta}/${encodeURIComponent(id)}/editar">Editar</a>
         <form method="post" action="${cfg.ruta}/${encodeURIComponent(id)}/baja" class="inline"
               onsubmit="return confirm('¿Dar de baja este registro? Se conservará en la base de datos.')">
           <button class="btn chico peligro">Dar de baja</button></form>`
      : `<form method="post" action="${cfg.ruta}/${encodeURIComponent(id)}/reactivar" class="inline">
           <button class="btn chico">Reactivar</button></form>`;
    const extra = activo && cfg.accionExtra ? cfg.accionExtra(f) : '';
    const estado = activo ? '<span class="tag ok">Activo</span>'
      : `<span class="tag baja">Baja ${fecha(f[cfg.campoBaja])}</span>`;
    return `<tr class="${activo ? '' : 'inactivo'}">${celdas}<td>${estado}</td><td class="acciones">${acciones}${extra}</td></tr>`;
  }).join('');
  const contenido = `
  <div class="barra">
    <a class="btn" href="${cfg.ruta}/nuevo">+ Nuevo</a>
    <a href="${cfg.ruta}${incluirBajas ? '' : '?bajas=1'}">${incluirBajas ? 'Ocultar dados de baja' : 'Mostrar dados de baja'}</a>
    <span class="contador">${filas.length} registros</span>
  </div>
  <table><thead><tr>${thead}</tr></thead><tbody>${tbody || '<tr><td colspan="99">Sin registros</td></tr>'}</tbody></table>`;
  return layout({ titulo: cfg.titulo, contenido, aviso, error, ruta: cfg.ruta });
}

function campoHtml(c, valor, esEdicion) {
  const v = valor === null || valor === undefined ? '' : valor;
  const soloLectura = esEdicion && c.inmutable;
  const req = c.requerido ? 'required' : '';
  const ayuda = c.ayuda ? `<small>${esc(c.ayuda)}</small>` : '';
  if (c.soloCrear && esEdicion) return '';
  let control;
  if (c.tipo === 'select') {
    const opts = (c.opciones || []).map((o) =>
      `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    control = `<select name="${c.campo}" ${req} ${soloLectura ? 'disabled' : ''}><option value="">— Seleccione —</option>${opts}</select>`;
    if (soloLectura) control += `<input type="hidden" name="${c.campo}" value="${esc(v)}">`;
  } else if (c.tipo === 'textarea') {
    control = `<textarea name="${c.campo}" ${req} maxlength="${c.max || 250}">${esc(v)}</textarea>`;
  } else {
    const tipo = c.tipo === 'fecha' ? 'date' : c.tipo === 'num' || c.tipo === 'clp' ? 'number' : 'text';
    const valorInput = c.tipo === 'fecha' ? fecha(v) : v;
    const extra = tipo === 'number' ? `min="${c.min ?? 0}" step="1"` : `maxlength="${c.max || 150}"`;
    control = `<input type="${tipo}" name="${c.campo}" value="${esc(valorInput)}" ${req} ${extra}
               ${c.patron ? `pattern="${esc(c.patron)}"` : ''} ${soloLectura ? 'readonly' : ''}>`;
  }
  return `<label class="${c.grupo ? `grupo-${c.grupo}` : ''}"><span>${esc(c.etiqueta)}${c.requerido ? ' *' : ''}</span>${control}${ayuda}</label>`;
}

function formulario(cfg, valores, { esEdicion, id, error }) {
  const accion = esEdicion ? `${cfg.ruta}/${encodeURIComponent(id)}` : cfg.ruta;
  const campos = cfg.campos.map((c) => campoHtml(c, valores[c.campo], esEdicion)).join('');
  const nota = esEdicion
    ? `<p class="nota">La clave primaria (${esc(cfg.pk)} = ${esc(id)}) es inmutable y no se envía en la actualización.</p>` : '';
  const contenido = `
  ${nota}
  <form method="post" action="${accion}" class="formulario">
    ${campos}
    <div class="botones"><button class="btn">${esEdicion ? 'Guardar cambios' : 'Crear'}</button>
    <a href="${cfg.ruta}">Cancelar</a></div>
  </form>
  ${cfg.scriptFormulario || ''}`;
  return layout({ titulo: `${esEdicion ? 'Editar' : 'Nuevo'} · ${cfg.singular}`, contenido, error, ruta: cfg.ruta });
}

module.exports = { listado, formulario };
