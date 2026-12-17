/**
 * ============================================================================
 * VISTAS GENÉRICAS DE MANTENEDORES (HTML PARA CRUD MAESTRO)
 * ============================================================================
 * Genera dinámicamente las interfaces HTML de listado (Lectura) y formularios
 * (Creación / Edición) para cualquier entidad configurada en `maestrosController.js`.
 *
 * Características clave:
 * - Renderizado impulsado por metadatos (`cfg.columnas` y `cfg.campos`).
 * - Soporte nativo para borrado lógico (dar de baja con confirmación JS y reactivar).
 * - Manejo de campos inmutables en modo edición (`readonly` en inputs y `disabled`
 *   + `<input type="hidden">` en selectores para preservar su valor).
 * - Inyección opcional de botones de acción extra por fila (`cfg.accionExtra`) y
 *   scripts de comportamiento dinámico en cliente (`cfg.scriptFormulario`).
 */

const { esc, formatear, fecha } = require('../utils/format');
const { layout } = require('./layout');

// ----------------------------------------------------------------------------
// 1. VISTA DE LISTADO GENÉRICO (GET {cfg.ruta})
// ----------------------------------------------------------------------------

/**
 * Renderiza la tabla principal de un mantenedor maestro junto con la barra
 * de acciones superiores (botón "+ Nuevo", alternador de bajas y contador).
 *
 * @param {Object} cfg - Configuración declarativa del mantenedor (columnas, rutas, pk, etc.).
 * @param {Array<Object>} filas - Registros obtenidos desde el modelo correspondiente.
 * @param {Object} opciones - Estado del filtro de bajas (`incluirBajas`) y mensajes flash (`aviso`, `error`).
 * @returns {string} HTML completo envuelto en el layout principal.
 */
function listado(cfg, filas, { incluirBajas, aviso, error }) {
  // Cabeceras dinámicas definidas en cfg.columnas + columnas fijas de vigencia y acciones
  const thead =
    cfg.columnas.map((c) => `<th>${esc(c.etiqueta)}</th>`).join('') +
    '<th>Vigencia</th><th></th>';

  const tbody = filas.map((f) => {
    const id = f[cfg.pk];
    const activo = f[cfg.campoActivo];

    // Renderiza cada celda aplicando formato numérico/moneda/fecha según c.tipo
    const celdas = cfg.columnas
      .map((c) => `<td class="${c.tipo === 'clp' || c.tipo === 'num' ? 'num' : ''}">${formatear(f[c.campo], c.tipo)}</td>`)
      .join('');

    // Botones estándar: si está activo permite Editar o Dar de baja; si está inactivo permite Reactivar
    const acciones = activo
      ? `<a class="btn chico" href="${cfg.ruta}/${encodeURIComponent(id)}/editar">Editar</a>
         <form method="post" action="${cfg.ruta}/${encodeURIComponent(id)}/baja" class="inline"
               onsubmit="return confirm('¿Dar de baja este registro? Se conservará en la base de datos.')">
           <button class="btn chico peligro">Dar de baja</button>
         </form>`
      : `<form method="post" action="${cfg.ruta}/${encodeURIComponent(id)}/reactivar" class="inline">
           <button class="btn chico">Reactivar</button>
         </form>`;

    // Acción personalizada opcional por fila (ej. botón "Cerrar" en Eventos activos)
    const extra = activo && cfg.accionExtra ? cfg.accionExtra(f) : '';

    // Etiqueta visual de estado activo o fecha en que fue dado de baja
    const estado = activo
      ? '<span class="tag ok">Activo</span>'
      : `<span class="tag baja">Baja ${fecha(f[cfg.campoBaja])}</span>`;

    return `<tr class="${activo ? '' : 'inactivo'}">${celdas}<td>${estado}</td><td class="acciones">${acciones}${extra}</td></tr>`;
  }).join('');

  const contenido = `
  <div class="barra">
    <a class="btn" href="${cfg.ruta}/nuevo">+ Nuevo</a>
    <a href="${cfg.ruta}${incluirBajas ? '' : '?bajas=1'}">${incluirBajas ? 'Ocultar dados de baja' : 'Mostrar dados de baja'}</a>
    <span class="contador">${filas.length} registros</span>
  </div>
  <table>
    <thead><tr>${thead}</tr></thead>
    <tbody>${tbody || '<tr><td colspan="99">Sin registros</td></tr>'}</tbody>
  </table>`;

  return layout({ titulo: cfg.titulo, contenido, aviso, error, ruta: cfg.ruta });
}

// ----------------------------------------------------------------------------
// 2. HELPER DE RENDERIZADO DE CONTROLES DE FORMULARIO (<input>, <select>, <textarea>)
// ----------------------------------------------------------------------------

/**
 * Construye el HTML de un campo individual del formulario (`<label>` + control + ayuda)
 * a partir de su definición declarativa.
 *
 * @param {Object} c - Definición del campo (campo, etiqueta, tipo, requerido, max, min, patron, inmutable, grupo).
 * @param {any} valor - Valor actual del campo (para edición o repoblado tras error 422).
 * @param {boolean} esEdicion - Indica si el formulario está en modo edición (`true`) o creación (`false`).
 * @returns {string} Bloque HTML `<label>...</label>` o cadena vacía si es exclusivo de creación.
 */
function campoHtml(c, valor, esEdicion) {
  const v = valor === null || valor === undefined ? '' : valor;
  const soloLectura = esEdicion && c.inmutable;
  const req = c.requerido ? 'required' : '';
  const ayuda = c.ayuda ? `<small>${esc(c.ayuda)}</small>` : '';

  // Omite el campo si fue marcado exclusivamente para el alta inicial
  if (c.soloCrear && esEdicion) return '';

  let control;
  if (c.tipo === 'select') {
    const opts = (c.opciones || [])
      .map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`)
      .join('');

    control = `<select name="${c.campo}" ${req} ${soloLectura ? 'disabled' : ''}><option value="">— Seleccione —</option>${opts}</select>`;
    // Un <select disabled> no se envía en el POST; se agrega un input oculto para conservar el dato en pantalla si falla la validación
    if (soloLectura) control += `<input type="hidden" name="${c.campo}" value="${esc(v)}">`;
  } else if (c.tipo === 'textarea') {
    control = `<textarea name="${c.campo}" ${req} maxlength="${c.max || 250}">${esc(v)}</textarea>`;
  } else {
    // Mapea tipos lógicos ('fecha', 'num', 'clp') a atributos nativos de <input> HTML5
    const tipo = c.tipo === 'fecha' ? 'date' : c.tipo === 'num' || c.tipo === 'clp' ? 'number' : 'text';
    const valorInput = c.tipo === 'fecha' ? fecha(v) : v;
    const extra = tipo === 'number' ? `min="${c.min ?? 0}" step="1"` : `maxlength="${c.max || 150}"`;

    control = `<input type="${tipo}" name="${c.campo}" value="${esc(valorInput)}" ${req} ${extra}
               ${c.patron ? `pattern="${esc(c.patron)}"` : ''} ${soloLectura ? 'readonly' : ''}>`;
  }

  // La clase `grupo-*` permite ocultar/mostrar dinámicamente bloques de campos vía JS (ej. PN vs OR en Contrapartes)
  return `<label class="${c.grupo ? `grupo-${c.grupo}` : ''}"><span>${esc(c.etiqueta)}${c.requerido ? ' *' : ''}</span>${control}${ayuda}</label>`;
}

// ----------------------------------------------------------------------------
// 3. VISTA DE FORMULARIO GENÉRICO (GET {cfg.ruta}/nuevo | {cfg.ruta}/:id/editar)
// ----------------------------------------------------------------------------

/**
 * Renderiza el formulario completo de creación o edición para una entidad maestra,
 * incluyendo notas sobre inmutabilidad de clave primaria y scripts dinámicos opcionales.
 *
 * @param {Object} cfg - Configuración del mantenedor con `campos` hidratados.
 * @param {Object} valores - Objeto con los datos del registro o valores iniciales.
 * @param {Object} estado - Indica `esEdicion`, `id` del registro y mensaje de `error` opcional.
 * @returns {string} HTML completo envuelto en el layout principal.
 */
function formulario(cfg, valores, { esEdicion, id, error }) {
  const accion = esEdicion ? `${cfg.ruta}/${encodeURIComponent(id)}` : cfg.ruta;
  const campos = cfg.campos.map((c) => campoHtml(c, valores[c.campo], esEdicion)).join('');
  const nota = esEdicion
    ? `<p class="nota">La clave primaria (${esc(cfg.pk)} = ${esc(id)}) es inmutable y no se envía en la actualización.</p>`
    : '';

  const contenido = `
  ${nota}
  <form method="post" action="${accion}" class="formulario">
    ${campos}
    <div class="botones">
      <button class="btn">${esEdicion ? 'Guardar cambios' : 'Crear'}</button>
      <a href="${cfg.ruta}">Cancelar</a>
    </div>
  </form>
  ${cfg.scriptFormulario || ''}`;

  return layout({
    titulo: `${esEdicion ? 'Editar' : 'Nuevo'} · ${cfg.singular}`,
    contenido,
    error,
    ruta: cfg.ruta
  });
}

module.exports = { listado, formulario };