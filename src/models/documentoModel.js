/**
 * ============================================================================
 * MODELO / REPOSITORIO DE DOCUMENTOS DE ORIGEN (TABLA: registro_origen)
 * ============================================================================
 * Gestiona la ingesta, clasificación y conciliación de documentos de respaldo
 * (facturas, boletas, cartolas, etc.) correspondientes a las tareas T03, T04,
 * T06 y T11 del flujo BPMN.
 *
 * Características clave:
 * - La resolución inicial del código de proyecto recibido (`reg_codigo_recibido` -> `eve_codigo`)
 *   la realiza automáticamente un trigger en BD (`tg_rgn01_registro`) al insertar.
 * - Las operaciones transaccionales complejas (conciliación con gasto existente o
 *   creación de gasto nuevo desde un documento) se delegan a procedimientos almacenados (`CALL sp_...`).
 * - Implementa estados lógicos (PENDIENTE, OBSERVADO, VINCULADO, DESCARTADO) sin
 *   borrado físico para garantizar trazabilidad contable.
 */

const db = require('../config/db');

/**
 * Obtiene el listado de documentos aplicando filtros opcionales por evento y estado.
 * Prioriza en el ordenamiento los documentos que requieren atención manual:
 * primero 'PENDIENTE', luego 'OBSERVADO', y finalmente los ya resueltos.
 *
 * @param {Object} [filtros={}]
 * @param {string|null} [filtros.eve_codigo=null] - Código de evento para filtrar.
 * @param {string|null} [filtros.estado=null] - Estado del documento (ej. 'PENDIENTE', 'OBSERVADO').
 * @returns {Promise<Array<Object>>} Lista de documentos con datos de su evento y gasto vinculado.
 */
async function listar({ eve_codigo = null, estado = null } = {}) {
  const { rows } = await db.query(
    `SELECT r.reg_id,
            r.reg_fuente,
            r.reg_id_externo,
            r.reg_nro_linea,
            r.reg_codigo_recibido,
            r.eve_codigo,
            e.eve_nombre,
            r.reg_fecha_documento,
            r.reg_monto_documentado_clp,
            r.reg_referencia_documento,
            r.reg_estado,
            r.reg_observacion,
            r.gas_id,
            g.gas_descripcion
       FROM registro_origen r
       LEFT JOIN evento e USING (eve_codigo)
       LEFT JOIN gasto  g USING (gas_id)
      WHERE ($1::varchar IS NULL OR r.eve_codigo = $1)
        AND ($2::varchar IS NULL OR r.reg_estado = $2)
      -- Orden de prioridad operativa: pendientes -> observados -> conciliados/descartados
      ORDER BY CASE r.reg_estado
                 WHEN 'PENDIENTE' THEN 0
                 WHEN 'OBSERVADO' THEN 1
                 ELSE 2
               END,
               r.reg_fecha_documento DESC,
               r.reg_id DESC`,
    [eve_codigo, estado]
  );
  return rows;
}

/**
 * Busca un documento específico por su ID, incluyendo información enriquecida
 * del evento asociado y del gasto al que fue vinculado (si existe).
 *
 * @param {number|string} id - Identificador único del registro (`reg_id`).
 * @returns {Promise<Object|null>} Ficha completa del documento o `null` si no existe.
 */
async function obtener(id) {
  const { rows } = await db.query(
    `SELECT r.*,
            e.eve_nombre,
            g.gas_descripcion,
            g.gas_monto_clp,
            g.gas_estado
       FROM registro_origen r
       LEFT JOIN evento e USING (eve_codigo)
       LEFT JOIN gasto  g USING (gas_id)
      WHERE r.reg_id = $1`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Inserta un nuevo documento recibido desde una fuente externa.
 * Nota: Al ejecutarse el INSERT, el trigger `tg_rgn01_registro` en PostgreSQL
 * valida `reg_codigo_recibido`: si coincide con un evento válido, asigna `eve_codigo`
 * y lo deja en 'PENDIENTE'; si no existe, lo deja en 'OBSERVADO' ('PROYECTO_INVALIDO').
 *
 * @param {Object} d - Datos sanitizados del formulario de carga.
 * @returns {Promise<{reg_id: number, reg_estado: string}>} ID generado y estado asignado por el trigger.
 */
async function cargar(d) {
  const { rows } = await db.query(
    `INSERT INTO registro_origen (
        reg_fuente,
        reg_id_externo,
        reg_nro_linea,
        reg_codigo_recibido,
        reg_fecha_documento,
        reg_monto_documentado_clp,
        reg_referencia_documento,
        reg_cargado_por,
        reg_metadata
     )
     VALUES ($1, UPPER($2), $3, $4, $5, $6, $7, $8, $9::jsonb)
     RETURNING reg_id, reg_estado`,
    [
      d.reg_fuente,
      d.reg_id_externo,
      d.reg_nro_linea,
      d.reg_codigo_recibido,
      d.reg_fecha_documento,
      d.reg_monto_documentado_clp,
      d.reg_referencia_documento,
      d.reg_cargado_por,
      d.reg_metadata
    ]
  );
  return rows[0];
}

/**
 * Obtiene los gastos activos (no anulados) pertenecientes a un evento específico,
 * formateados como `{ value, label }` para poblar el selector de conciliación.
 *
 * @param {string} eveCodigo - Código del evento del documento.
 * @returns {Promise<Array<{value: number, label: string}>>} Lista de gastos candidatos.
 */
async function gastosCandidatos(eveCodigo) {
  const { rows } = await db.query(
    `SELECT gas_id AS value,
            TO_CHAR(gas_fecha_incurrido, 'YYYY-MM-DD') || ' · ' || gas_descripcion
              || ' · $' || TO_CHAR(gas_monto_clp, 'FM999G999G999G999') || ' (' || gas_estado || ')' AS label
       FROM gasto
      WHERE eve_codigo = $1
        AND gas_estado <> 'ANULADO'
      ORDER BY gas_fecha_incurrido DESC`,
    [eveCodigo]
  );
  return rows;
}

/**
 * Invoca el procedimiento almacenado que concilia (vincula) un documento con un gasto existente.
 * El cuarto argumento (`NULL`) corresponde al parámetro de salida `OUT p_resultado` en PostgreSQL.
 *
 * @param {number|string} regId - ID del documento (`reg_id`).
 * @param {number|string} gasId - ID del gasto con el que se desea vincular (`gas_id`).
 * @param {string} revisor - Nombre o identificador de quien ejecuta la conciliación.
 * @returns {Promise<string>} Código de resultado del SP (ej. 'VINCULADO' o motivo de rechazo).
 */
async function conciliar(regId, gasId, revisor) {
  const { rows } = await db.query(
    'CALL sp_conciliar_registro($1, $2, $3, NULL)',
    [regId, gasId, revisor]
  );
  return rows[0].p_resultado;
}

/**
 * Invoca el procedimiento almacenado que crea un nuevo registro en la tabla `gasto`
 * tomando la fecha y monto desde el documento de origen, dejándolos vinculados entre sí.
 * El octavo argumento (`NULL`) corresponde al parámetro de salida `OUT p_gas_id`.
 *
 * @param {number|string} regId - ID del documento fuente (`reg_id`).
 * @param {Object} d - Datos complementarios requeridos para crear el gasto (contraparte, categoría, tipo, etc.).
 * @returns {Promise<number>} ID del nuevo gasto creado (`p_gas_id`).
 */
async function crearGasto(regId, d) {
  const { rows } = await db.query(
    'CALL sp_crear_gasto_desde_registro($1, $2, $3, $4, $5, $6, $7, NULL)',
    [
      regId,
      d.con_id,
      d.cat_id,
      d.gas_tipo,
      d.gas_referencia_contrato,
      d.gas_descripcion,
      d.gas_preparado_por
    ]
  );
  return rows[0].p_gas_id;
}

/**
 * Marca un documento como 'OBSERVADO' con un motivo explícito (Reglas de negocio RGN01, RGN03),
 * excluyéndolo de los reportes consolidados hasta su resolución.
 *
 * @param {number|string} regId - ID del documento.
 * @param {string} motivo - Razón de la observación.
 * @param {string} revisor - Usuario que registra la observación.
 * @returns {Promise<{reg_id: number}|null>} ID actualizado o `null` si el estado actual no permite observarlo.
 */
async function observar(regId, motivo, revisor) {
  const { rows } = await db.query(
    `UPDATE registro_origen
        SET reg_estado = 'OBSERVADO',
            reg_observacion = $2,
            reg_revisado_por = $3
      WHERE reg_id = $1
        AND reg_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING reg_id`,
    [regId, motivo, revisor]
  );
  return rows[0] || null;
}

/**
 * Descarta lógicamente un documento (ej. cuando llega duplicado o corresponde a un gasto ya respaldado),
 * conservando la fila en la BD para mantener auditoría completa.
 *
 * @param {number|string} regId - ID del documento.
 * @param {string} motivo - Justificación del descarte.
 * @param {string} revisor - Usuario que ejecuta el descarte.
 * @returns {Promise<{reg_id: number}|null>} ID actualizado o `null` si ya estaba vinculado o descartado.
 */
async function descartar(regId, motivo, revisor) {
  const { rows } = await db.query(
    `UPDATE registro_origen
        SET reg_estado = 'DESCARTADO',
            reg_observacion = $2,
            reg_revisado_por = $3
      WHERE reg_id = $1
        AND reg_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING reg_id`,
    [regId, motivo, revisor]
  );
  return rows[0] || null;
}

/**
 * Corrige el código de evento asignado a un documento previamente marcado como 'OBSERVADO'
 * (habitualmente por código de proyecto inválido) y lo devuelve a estado 'PENDIENTE'
 * limpiando su observación anterior. Solo opera si aún no tiene un gasto vinculado (`gas_id IS NULL`).
 *
 * @param {number|string} regId - ID del documento.
 * @param {string} eveCodigo - Código válido del evento al que pertenece.
 * @returns {Promise<{reg_id: number}|null>} ID actualizado o `null` si no cumple las condiciones.
 */
async function asignarEvento(regId, eveCodigo) {
  const { rows } = await db.query(
    `UPDATE registro_origen
        SET eve_codigo = $2,
            reg_estado = 'PENDIENTE',
            reg_observacion = NULL
      WHERE reg_id = $1
        AND reg_estado = 'OBSERVADO'
        AND gas_id IS NULL
      RETURNING reg_id`,
    [regId, eveCodigo]
  );
  return rows[0] || null;
}

module.exports = {
  listar,
  obtener,
  cargar,
  gastosCandidatos,
  conciliar,
  crearGasto,
  observar,
  descartar,
  asignarEvento
};