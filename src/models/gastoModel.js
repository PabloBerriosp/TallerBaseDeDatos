/**
 * ============================================================================
 * MODELO / REPOSITORIO DE GASTOS Y PAGOS (TABLAS: gasto, pago_gasto)
 * ============================================================================
 * Gestiona las operaciones financieras de costos incurridos en eventos y sus
 * respectivos abonos o pagos (Tareas T06, T08, T09 y T11 del flujo BPMN).
 *
 * Reglas de negocio e integridad aplicadas:
 * - Inmutabilidad histórica: Los gastos son información contable, por lo que
 *   nunca se eliminan físicamente (DELETE); se anulan lógicamente conservando
 *   su motivo y trazabilidad.
 * - Segregación de funciones (RGN04): La restricción `ck_gasto_revision` en BD
 *   impide que la misma persona que preparó un gasto (`gas_preparado_por`)
 *   sea quien lo valide (`gas_revisado_por`).
 * - Control de concurrencia y saldo en pagos (RGN06): El procedimiento almacenado
 *   `sp_registrar_pago` bloquea la fila (`SELECT ... FOR UPDATE`) para evitar
 *   sobrepagos simultáneos, respaldado por el trigger `tg_rgn06_pago`.
 * - Auditoría automática: Cada cambio sobre `gasto` es capturado en JSONB por
 *   el trigger `tg_auditar_gasto` en la tabla `auditoria_gasto`.
 */

const db = require('../config/db');

/**
 * Lista los gastos registrados aplicando filtros opcionales por evento y estado.
 * Calcula dinámicamente el monto total pagado (`pagado_clp`) y el saldo pendiente
 * (`saldo_clp`) mediante una subconsulta agregada sobre `pago_gasto`.
 *
 * @param {Object} [filtros={}]
 * @param {string|null} [filtros.eve_codigo=null] - Código del evento para filtrar.
 * @param {string|null} [filtros.estado=null] - Estado del gasto (PENDIENTE, VALIDADO, ANULADO, etc.).
 * @returns {Promise<Array<Object>>} Listado enriquecido de gastos ordenados por fecha descendente.
 */
async function listar({ eve_codigo = null, estado = null } = {}) {
  const { rows } = await db.query(
    `SELECT g.gas_id,
            g.eve_codigo,
            e.eve_nombre,
            c.con_nombre,
            cat.cat_codigo,
            cat.cat_nombre,
            g.gas_fecha_incurrido,
            g.gas_tipo,
            g.gas_descripcion,
            g.gas_monto_clp,
            g.gas_estado,
            g.gas_preparado_por,
            g.gas_revisado_por,
            COALESCE(p.pagado, 0)                   AS pagado_clp,
            g.gas_monto_clp - COALESCE(p.pagado, 0) AS saldo_clp
       FROM gasto g
      INNER JOIN evento      e   USING (eve_codigo)
      INNER JOIN contraparte c   USING (con_id)
      INNER JOIN categoria   cat USING (cat_id)
       LEFT JOIN (
         SELECT gas_id, SUM(pag_monto_clp) AS pagado
           FROM pago_gasto
          GROUP BY gas_id
       ) p USING (gas_id)
      WHERE ($1::varchar IS NULL OR g.eve_codigo = $1)
        AND ($2::varchar IS NULL OR g.gas_estado = $2)
      ORDER BY g.gas_fecha_incurrido DESC, g.gas_id DESC`,
    [eve_codigo, estado]
  );
  return rows;
}

/**
 * Obtiene la ficha detallada de un gasto específico por su ID, incluyendo
 * los nombres descriptivos del evento, contraparte y categoría asociados.
 *
 * @param {number|string} id - Identificador único del gasto (`gas_id`).
 * @returns {Promise<Object|null>} Registro del gasto o `null` si no existe.
 */
async function obtener(id) {
  const { rows } = await db.query(
    `SELECT g.*,
            e.eve_nombre,
            c.con_nombre,
            cat.cat_codigo,
            cat.cat_nombre
       FROM gasto g
      INNER JOIN evento      e   USING (eve_codigo)
      INNER JOIN contraparte c   USING (con_id)
      INNER JOIN categoria   cat USING (cat_id)
      WHERE g.gas_id = $1`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Obtiene todos los documentos de respaldo (`registro_origen`) vinculados
 * a un gasto determinado.
 *
 * @param {number|string} id - ID del gasto (`gas_id`).
 * @returns {Promise<Array<Object>>} Lista de documentos conciliados contra este gasto.
 */
async function documentos(id) {
  const { rows } = await db.query(
    `SELECT reg_id,
            reg_fuente,
            reg_id_externo,
            reg_nro_linea,
            reg_referencia_documento,
            reg_fecha_documento,
            reg_monto_documentado_clp,
            reg_estado
       FROM registro_origen
      WHERE gas_id = $1
      ORDER BY reg_fuente`,
    [id]
  );
  return rows;
}

/**
 * Obtiene el detalle cronológico de todos los pagos o abonos registrados
 * contra un gasto específico.
 *
 * @param {number|string} id - ID del gasto (`gas_id`).
 * @returns {Promise<Array<Object>>} Lista de pagos ordenados por fecha y ID.
 */
async function pagos(id) {
  const { rows } = await db.query(
    `SELECT pag_id,
            pag_fecha,
            pag_monto_clp,
            pag_referencia,
            pag_registrado_por
       FROM pago_gasto
      WHERE gas_id = $1
      ORDER BY pag_fecha, pag_id`,
    [id]
  );
  return rows;
}

/**
 * Consulta la pista de auditoría de un gasto (`auditoria_gasto`), extrayendo
 * desde columnas JSONB (`aud_antes` y `aud_despues`) los cambios de estado,
 * monto y usuario revisor registrados por el trigger `tg_auditar_gasto`.
 *
 * @param {number|string} id - ID del gasto (`gas_id`).
 * @returns {Promise<Array<Object>>} Línea de tiempo de modificaciones del registro.
 */
async function historial(id) {
  const { rows } = await db.query(
    `SELECT aud_instante,
            aud_operacion,
            aud_usuario,
            aud_antes->>'gas_estado'         AS estado_antes,
            aud_despues->>'gas_estado'       AS estado_despues,
            aud_antes->>'gas_monto_clp'      AS monto_antes,
            aud_despues->>'gas_monto_clp'    AS monto_despues,
            aud_despues->>'gas_revisado_por' AS revisado_por
       FROM auditoria_gasto
      WHERE gas_id = $1
      ORDER BY aud_instante, aud_id`,
    [id]
  );
  return rows;
}

/**
 * Registra un nuevo gasto en la base de datos (nace por defecto en estado 'PENDIENTE').
 *
 * @param {Object} d - Datos sanitizados del formulario de creación.
 * @returns {Promise<{gas_id: number}>} Objeto con el ID generado (`RETURNING gas_id`).
 */
async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO gasto (
        eve_codigo,
        con_id,
        cat_id,
        gas_fecha_incurrido,
        gas_monto_clp,
        gas_tipo,
        gas_referencia_contrato,
        gas_descripcion,
        gas_preparado_por
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING gas_id`,
    [
      d.eve_codigo,
      d.con_id,
      d.cat_id,
      d.gas_fecha_incurrido,
      d.gas_monto_clp,
      d.gas_tipo,
      d.gas_referencia_contrato,
      d.gas_descripcion,
      d.gas_preparado_por
    ]
  );
  return rows[0];
}

/**
 * Actualiza los datos de un gasto existente.
 * Regla de negocio: solo permite modificar gastos que aún no han sido validados
 * ni anulados (`gas_estado IN ('PENDIENTE', 'OBSERVADO')`), y mantiene inmutable
 * el evento (`eve_codigo`) y el preparador original.
 *
 * @param {number|string} id - ID del gasto a editar.
 * @param {Object} d - Nuevos valores editables.
 * @returns {Promise<{gas_id: number}|null>} ID actualizado o `null` si el estado no permite edición.
 */
async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE gasto
        SET con_id = $2,
            cat_id = $3,
            gas_fecha_incurrido = $4,
            gas_monto_clp = $5,
            gas_tipo = $6,
            gas_referencia_contrato = $7,
            gas_descripcion = $8
      WHERE gas_id = $1
        AND gas_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING gas_id`,
    [
      id,
      d.con_id,
      d.cat_id,
      d.gas_fecha_incurrido,
      d.gas_monto_clp,
      d.gas_tipo,
      d.gas_referencia_contrato,
      d.gas_descripcion
    ]
  );
  return rows[0] || null;
}

/**
 * Aprueba/valida un gasto pendiente u observado (Tarea T08), habilitándolo para recibir pagos.
 * Nota (RGN04): Si `$2` (revisor) coincide con `gas_preparado_por`, PostgreSQL lanzará
 * una violación de restricción CHECK (`ck_gasto_revision`) que el controlador traducirá.
 *
 * @param {number|string} id - ID del gasto a validar.
 * @param {string|null} revisor - Identificador del usuario que aprueba el gasto.
 * @returns {Promise<{gas_id: number}|null>} ID validado o `null` si no estaba en estado validable.
 */
async function validar(id, revisor) {
  const { rows } = await db.query(
    `UPDATE gasto
        SET gas_estado = 'VALIDADO',
            gas_revisado_por = $2,
            gas_fecha_revision = NOW()
      WHERE gas_id = $1
        AND gas_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING gas_id`,
    [id, revisor]
  );
  return rows[0] || null;
}

/**
 * Realiza una anulación lógica del gasto conservando el motivo de anulación.
 * Condiciones de seguridad:
 * - El gasto no debe estar anulado previamente (`gas_estado <> 'ANULADO'`).
 * - El gasto no debe tener ningún pago registrado (`NOT EXISTS ... pago_gasto`).
 *
 * @param {number|string} id - ID del gasto a anular.
 * @param {string|null} motivo - Justificación de la anulación.
 * @param {string|null} revisor - Usuario que ejecuta la anulación (si aún no tenía revisor).
 * @returns {Promise<{gas_id: number}|null>} ID anulado o `null` si no cumple las condiciones.
 */
async function anular(id, motivo, revisor) {
  const { rows } = await db.query(
    `UPDATE gasto
        SET gas_estado = 'ANULADO',
            gas_motivo_anulacion = $2,
            gas_revisado_por = COALESCE(gas_revisado_por, $3),
            gas_fecha_revision = COALESCE(gas_fecha_revision, NOW())
      WHERE gas_id = $1
        AND gas_estado <> 'ANULADO'
        AND NOT EXISTS (SELECT 1 FROM pago_gasto WHERE gas_id = $1)
      RETURNING gas_id`,
    [id, motivo, revisor]
  );
  return rows[0] || null;
}

/**
 * Registra un pago o abono parcial contra un gasto validado (Tarea T09) invocando
 * el procedimiento almacenado `sp_registrar_pago`.
 * El sexto argumento (`NULL`) corresponde al parámetro de salida `OUT p_pag_id`.
 *
 * @param {number|string} id - ID del gasto que se está pagando (`gas_id`).
 * @param {Object} d - Datos del pago (fecha, monto en CLP, referencia bancaria y registrador).
 * @returns {Promise<number>} ID del pago generado (`p_pag_id`).
 */
async function registrarPago(id, d) {
  const { rows } = await db.query(
    'CALL sp_registrar_pago($1, $2, $3, $4, $5, NULL)',
    [id, d.pag_fecha, d.pag_monto_clp, d.pag_referencia, d.pag_registrado_por]
  );
  return rows[0].p_pag_id;
}

module.exports = {
  historial,
  listar,
  obtener,
  documentos,
  pagos,
  crear,
  actualizar,
  validar,
  anular,
  registrarPago
};