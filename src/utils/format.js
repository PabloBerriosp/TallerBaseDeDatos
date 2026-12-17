/**
 * ============================================================================
 * UTILIDADES DE FORMATEO, ESCAPE HTML Y SANITIZACIÓN DE ENTRADAS
 * ============================================================================
 * Provee funciones transversales utilizadas tanto por los controladores
 * (para limpiar formularios) como por las vistas (para renderizar datos de
 * forma segura y con formato local chileno).
 *
 * Responsabilidades principales:
 * - Prevención de XSS (Cross-Site Scripting) mediante escape de caracteres HTML (`esc`).
 * - Formateo de monedas (CLP), porcentajes, números, fechas y booleanos (`formatear`).
 * - Sanitización de payloads HTTP aplicando lista blanca y normalizando vacíos a `null` (`limpiar`).
 * - Abreviación visual de identificadores UUID (`idCorto`).
 */

// Formateadores locales (es-CL): separador de miles con punto (.) y decimales con coma (,)
const clp = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0 // El peso chileno no utiliza centavos en presentación habitual
});

const num = new Intl.NumberFormat('es-CL', {
  maximumFractionDigits: 2
});

/**
 * Escapa caracteres especiales de HTML para prevenir inyección de código (XSS)
 * al interpolar texto proveniente de la base de datos o del usuario en plantillas HTML.
 *
 * @param {any} valor - Dato a escapar.
 * @returns {string} Cadena segura para insertar en el DOM; devuelve '' si es null o undefined.
 */
function esc(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Convierte un objeto `Date` o cadena de fecha válida al formato estándar ISO corto `YYYY-MM-DD`.
 * Si el valor no es una fecha interpretable, lo devuelve escapado como texto plano.
 *
 * @param {Date|string|null} valor - Fecha a formatear.
 * @returns {string} Fecha en formato 'YYYY-MM-DD' o cadena vacía si no hay valor.
 */
function fecha(valor) {
  if (!valor) return '';
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return esc(valor);
  return d.toISOString().slice(0, 10);
}

/**
 * Formatea un valor según el tipo de dato indicado para su despliegue en tablas o fichas.
 * Si el valor es nulo o vacío, renderiza un guion estilizado (`<span class="nulo">—</span>`).
 *
 * @param {any} valor - Valor crudo proveniente de la consulta SQL.
 * @param {'clp'|'pct'|'num'|'fecha'|'bool'|string} [tipo] - Tipo de formato visual deseado.
 * @returns {string} HTML o texto formateado listo para mostrar en la vista.
 */
function formatear(valor, tipo) {
  if (valor === null || valor === undefined || valor === '') {
    return '<span class="nulo">—</span>';
  }

  switch (tipo) {
    case 'clp':   // Moneda chilena (ej. $150.000)
      return clp.format(Number(valor));
    case 'pct':   // Porcentaje con hasta 2 decimales (ej. 12,5 %)
      return `${num.format(Number(valor))} %`;
    case 'num':   // Número con separador de miles (ej. 1.500)
      return num.format(Number(valor));
    case 'fecha': // Fecha ISO corta (ej. 2026-12-16)
      return fecha(valor);
    case 'bool':  // Soporta booleanos nativos de JS y representaciones string de PostgreSQL ('t', 'true')
      return valor === true || valor === 't' || valor === 'true' ? 'Sí' : 'No';
    default:      // Cualquier otro texto se escapa por seguridad contra XSS
      return esc(valor);
  }
}

/**
 * Filtra un objeto (`req.body` o `req.query`) conservando únicamente los campos
 * declarados en la lista blanca (`campos`), recortando espacios en los extremos
 * y transformando cadenas vacías o indefinidas en `null` para PostgreSQL.
 *
 * @param {Object} body - Objeto de entrada sin sanitizar.
 * @param {Array<string>} campos - Lista blanca de nombres de propiedades permitidas.
 * @returns {Object} Nuevo objeto limpio listo para pasar al modelo.
 */
function limpiar(body, campos) {
  const datos = {};
  for (const c of campos) {
    const v = body[c];
    datos[c] = v === undefined || (typeof v === 'string' && v.trim() === '')
      ? null
      : String(v).trim();
  }
  return datos;
}

/**
 * Acorta un identificador UUID mostrando únicamente sus primeros 8 caracteres
 * para mantener limpias las tablas HTML (el enlace subyacente sigue usando el UUID completo).
 *
 * @param {string|number|null} id - Identificador UUID completo.
 * @returns {string} Primeros 8 caracteres escapados de forma segura.
 */
function idCorto(id) {
  return esc(String(id ?? '').slice(0, 8));
}

module.exports = {
  idCorto,
  esc,
  fecha,
  formatear,
  limpiar
};