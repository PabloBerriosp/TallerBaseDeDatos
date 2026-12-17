/**
 * ============================================================================
 * MODELO / REPOSITORIO DE REPORTES ANALÍTICOS Y KPIs (VISTAS SQL)
 * ============================================================================
 * Centraliza el catálogo declarativo de reportes, consultas de álgebra relacional
 * (Q1–Q4) e indicadores de gestión (KPI 1, KPI 2, alertas RGN10 y resultado).
 *
 * Arquitectura y seguridad:
 * - Separación SQL/App: Toda la lógica de agregación, joins complejos y división
 *   relacional vive en PostgreSQL (`sql/views.sql`) como vistas (`vw_...`) o
 *   funciones (`fn_...`).
 * - Prevención estricta de SQL Injection: Tanto el nombre de la vista (`def.vista`),
 *   las cláusulas de filtro (`f.sql`) y el ordenamiento (`def.orden`) provienen
 *   exclusivamente del diccionario interno `REPORTES` (lista blanca), nunca de
 *   parámetros arbitrarios enviados por el cliente. Los valores de filtro se
 *   enlazan siempre mediante marcadores posicionales ($1, $2...).
 */

const db = require('../config/db');

/**
 * Catálogo maestro de reportes disponibles en el sistema.
 * Cada entrada define:
 * - `titulo` y `descripcion`: Metadatos mostrados en el índice y cabecera del reporte.
 * - `vista`: Nombre exacto de la vista SQL en PostgreSQL.
 * - `filtros`: Arreglo de filtros permitidos en la query string (con placeholder `?`
 *              que luego se transforma dinámicamente a `$1`, `$2`, etc.).
 * - `orden`: Cláusula `ORDER BY` por defecto.
 * - `formatos`: Mapa columna -> tipo de formateo visual en la vista ('clp', 'fecha', 'pct', 'bool').
 */
const REPORTES = {
  q1: {
    titulo: 'Q1 · Gastos fuera del canal de compras',
    descripcion: 'Gastos validados acreditados por Rinde Gastos o tarjeta corporativa. Cada gasto aparece una vez aunque tenga varios documentos.',
    vista: 'vw_q1_gasto_fuera_compras',
    filtros: [{ nombre: 'eve_codigo', etiqueta: 'Evento (p)', tipo: 'evento', sql: 'eve_codigo = ?' }],
    orden: 'eve_codigo, gas_id',
    formatos: { gas_monto_clp: 'clp' },
  },
  q2: {
    titulo: 'Q2 · Gastos validados sin ningún pago',
    descripcion: 'Diferencia relacional implementada con LEFT JOIN ... IS NULL. Un pago parcial basta para excluir el gasto.',
    vista: 'vw_q2_gasto_sin_pago',
    filtros: [{ nombre: 'eve_codigo', etiqueta: 'Evento (p)', tipo: 'evento', sql: 'eve_codigo = ?' }],
    orden: 'eve_codigo, gas_id',
    formatos: { gas_monto_clp: 'clp', gas_fecha_incurrido: 'fecha' },
  },
  q3: {
    titulo: 'Q3 · Honorarios en conciertos de estadio',
    descripcion: 'Personas naturales con honorarios validados en shows realizados en estadios dentro del intervalo [d1, d2).',
    vista: 'vw_q3_honorarios_estadio',
    filtros: [
      { nombre: 'd1', etiqueta: 'Desde (d1)', tipo: 'date', sql: 'eve_fecha_show >= ?' },
      { nombre: 'd2', etiqueta: 'Hasta, excluido (d2)', tipo: 'date', sql: 'eve_fecha_show < ?' },
    ],
    orden: 'eve_fecha_show, pna_apellidos',
    formatos: { gas_monto_clp: 'clp', eve_fecha_show: 'fecha' },
  },
  q4: {
    titulo: 'Q4 · Contrapartes presentes en TODOS los shows cerrados de un tipo (÷)',
    descripcion: 'División relacional con doble NOT EXISTS: contrapartes con gasto validado en cada evento cerrado del tipo de show.',
    vista: 'vw_q4_contraparte_todos_eventos',
    filtros: [{ nombre: 'eve_tipo_show', etiqueta: 'Tipo de show (t)', tipo: 'tipo_show', sql: 'eve_tipo_show = ?' }],
    orden: 'eve_tipo_show, con_nombre',
    formatos: {},
  },
  q4c: {
    titulo: 'Q4 · Verificación por conteo estricto (HAVING COUNT)',
    descripcion: 'Cobertura de cada contraparte sobre los eventos cerrados de su tipo; cubre_todos = Sí coincide con la división.',
    vista: 'vw_q4_cobertura_contraparte',
    filtros: [{ nombre: 'eve_tipo_show', etiqueta: 'Tipo de show (t)', tipo: 'tipo_show', sql: 'eve_tipo_show = ?' }],
    orden: 'eve_tipo_show, eventos_con_gasto DESC, con_nombre',
    formatos: { cubre_todos: 'bool' },
  },
  kpi1: {
    titulo: 'KPI 1 · Desviación del costo incurrido',
    descripcion: '100 × (costo incurrido − presupuesto original) / presupuesto original. Umbral de alerta: 5 %.',
    vista: 'vw_kpi1_desviacion_costo',
    filtros: [
      { nombre: 'd1', etiqueta: 'Shows desde', tipo: 'date', sql: 'eve_fecha_show >= ?' },
      { nombre: 'd2', etiqueta: 'hasta (excluido)', tipo: 'date', sql: 'eve_fecha_show < ?' },
      { nombre: 'semaforo', etiqueta: 'Semáforo', tipo: 'semaforo', sql: 'semaforo = ?' }
    ],
    orden: 'eve_codigo',
    formatos: {
      eve_fecha_show: 'fecha',
      presupuesto_original: 'clp',
      estimacion_revisada: 'clp',
      costo_incurrido: 'clp',
      desviacion_pct: 'pct'
    },
  },
  alertas: {
    titulo: 'RGN10 · Categorías con sobrecosto sobre 5 %',
    descripcion: 'Agrupa los gastos validados por evento y categoría y filtra con HAVING los que superan la línea base.',
    vista: 'vw_alerta_sobrecosto_categoria',
    filtros: [
      { nombre: 'd1', etiqueta: 'Shows desde', tipo: 'date', sql: 'eve_fecha_show >= ?' },
      { nombre: 'd2', etiqueta: 'hasta (excluido)', tipo: 'date', sql: 'eve_fecha_show < ?' },
      { nombre: 'eve_codigo', etiqueta: 'Evento', tipo: 'evento', sql: 'eve_codigo = ?' }
    ],
    orden: 'sobrecosto_pct DESC',
    formatos: {
      eve_fecha_show: 'fecha',
      presupuesto_original: 'clp',
      costo_incurrido: 'clp',
      sobrecosto_clp: 'clp',
      sobrecosto_pct: 'pct'
    },
  },
  kpi2: {
    titulo: 'KPI 2 · Cobertura documental del gasto validado',
    descripcion: 'Porcentaje de gastos validados con al menos un documento vinculado del mismo evento y revisión independiente. Sin gastos se informa "sin base".',
    vista: 'vw_kpi2_cobertura_documental',
    filtros: [
      { nombre: 'd1', etiqueta: 'Shows desde', tipo: 'date', sql: 'eve_fecha_show >= ?' },
      { nombre: 'd2', etiqueta: 'hasta (excluido)', tipo: 'date', sql: 'eve_fecha_show < ?' },
    ],
    orden: 'cobertura_pct NULLS LAST, eve_codigo',
    formatos: { cobertura_pct: 'pct', eve_fecha_show: 'fecha' },
  },
  resultado: {
    titulo: 'Seguimiento económico por evento',
    descripcion: 'Ticketing neto (liquidación o último corte) + otros ingresos validados − costo incurrido.',
    vista: 'vw_resultado_economico',
    filtros: [
      { nombre: 'd1', etiqueta: 'Shows desde', tipo: 'date', sql: 'eve_fecha_show >= ?' },
      { nombre: 'd2', etiqueta: 'hasta (excluido)', tipo: 'date', sql: 'eve_fecha_show < ?' },
      { nombre: 'eve_tipo_show', etiqueta: 'Tipo de show', tipo: 'tipo_show', sql: 'eve_tipo_show = ?' }
    ],
    orden: 'eve_codigo',
    formatos: {
      eve_fecha_show: 'fecha',
      ticketing_neto: 'clp',
      otros_ingresos: 'clp',
      ingreso_economico: 'clp',
      costo_incurrido: 'clp',
      resultado_economico: 'clp'
    },
  },
};

/**
 * Ejecuta dinámicamente un reporte registrado en `REPORTES` aplicando solo los
 * filtros declarados en su definición que vengan con valor no vacío en `valores`.
 *
 * @param {string} clave - Identificador del reporte (ej. 'q1', 'kpi1', 'resultado').
 * @param {Object} [valores={}] - Parámetros recibidos desde `req.query`.
 * @returns {Promise<{def: Object, rows: Array<Object>, columnas: Array<string>}|null>}
 *          Definición, filas resultantes y nombres de columnas devueltos por PostgreSQL,
 *          o `null` si la clave no existe.
 */
async function consultar(clave, valores = {}) {
  const def = REPORTES[clave];
  if (!def) return null;

  const condiciones = [];
  const parametros = [];

  // Recorre únicamente los filtros permitidos para este reporte (lista blanca)
  for (const f of def.filtros) {
    const v = valores[f.nombre];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      parametros.push(String(v).trim());
      // Reemplaza el placeholder genérico '?' por el índice posicional de Postgres ($1, $2...)
      condiciones.push(f.sql.replace('?', `$${parametros.length}`));
    }
  }

  const where = condiciones.length ? ` WHERE ${condiciones.join(' AND ')}` : '';
  const { rows, fields } = await db.query(
    `SELECT * FROM ${def.vista}${where} ORDER BY ${def.orden}`,
    parametros
  );

  return {
    def,
    rows,
    // Extrae el orden exacto de columnas retornado por el motor para renderizar la tabla
    columnas: fields.map((f) => f.name)
  };
}

/**
 * Ejecuta la consulta de división relacional Q4 parametrizada por tipo de show
 * y rango de fechas [d1, d2) invocando la función almacenada `fn_q4_contrapartes_todos`.
 *
 * @param {string} tipo - Tipo de show (ej. 'CONCIERTO', 'FESTIVAL').
 * @param {string} d1 - Fecha inicial inclusive (YYYY-MM-DD).
 * @param {string} d2 - Fecha final exclusiva (YYYY-MM-DD).
 * @returns {Promise<Array<{con_id: number, con_nombre: string}>>} Contrapartes presentes en todos los eventos del rango.
 */
async function divisionParametrizada(tipo, d1, d2) {
  const { rows } = await db.query(
    'SELECT con_id, con_nombre FROM fn_q4_contrapartes_todos($1, $2, $3)',
    [tipo, d1, d2]
  );
  return rows;
}

module.exports = {
  REPORTES,
  consultar,
  divisionParametrizada
};