/**
 * ============================================================================
 * MODELO / REPOSITORIO DE PRESUPUESTOS Y PARTIDAS (VERSION_PRESUPUESTO / LINEA_PRESUPUESTO)
 * ============================================================================
 * Gestiona el control de versiones presupuestarias de los eventos y el detalle
 * de sus líneas de ingresos y costos proyectados.
 *
 * Reglas de negocio e integridad aplicadas:
 * - Inmutabilidad de versiones validadas (RGN05): Una versión en estado 'VALIDADA'
 *   no puede editarse ni recibir nuevas líneas (protegida a nivel de motor por el
 *   trigger `tg_rgn05_linea`). Cualquier modificación exige crear una nueva
 *   revisión en estado 'BORRADOR' mediante `sp_nueva_revision_presupuesto`.
 * - Segregación de funciones: La restricción CHECK `ck_version_validacion` exige
 *   que el usuario validador (`ver_validado_por`) sea distinto del preparador
 *   (`ver_preparado_por`).
 */

const db = require('../config/db');

/**
 * Obtiene el listado de versiones presupuestarias, filtrables opcionalmente por evento.
 * Calcula dinámicamente los totales proyectados de costos e ingresos mediante
 * agregaciones condicionales (`SUM(...) FILTER (WHERE ...)`), además del conteo de líneas.
 *
 * @param {string|null} [eveCodigo=null] - Código del evento para filtrar; si es null, lista todas.
 * @returns {Promise<Array<Object>>} Lista de versiones ordenadas por evento y número de revisión descendente.
 */
async function listarVersiones(eveCodigo = null) {
  const { rows } = await db.query(
    `SELECT v.ver_id,
            v.eve_codigo,
            e.eve_nombre,
            v.ver_numero,
            v.ver_fecha_corte,
            v.ver_estado,
            v.ver_preparado_por,
            v.ver_validado_por,
            -- Suma condicional de partidas según naturaleza contable de la categoría
            COALESCE(SUM(l.lin_monto_clp) FILTER (WHERE c.cat_naturaleza = 'COSTO'), 0)   AS costos_clp,
            COALESCE(SUM(l.lin_monto_clp) FILTER (WHERE c.cat_naturaleza = 'INGRESO'), 0) AS ingresos_clp,
            COUNT(l.lin_nro)::int AS lineas
       FROM version_presupuesto v
      INNER JOIN evento e USING (eve_codigo)
       LEFT JOIN linea_presupuesto l USING (ver_id)
       LEFT JOIN categoria c USING (cat_id)
      WHERE ($1::varchar IS NULL OR v.eve_codigo = $1)
      GROUP BY v.ver_id, e.eve_nombre
      ORDER BY v.eve_codigo, v.ver_numero DESC`,
    [eveCodigo]
  );
  return rows;
}

/**
 * Obtiene el encabezado completo de una versión de presupuesto específica,
 * incluyendo el nombre descriptivo del evento asociado.
 *
 * @param {number|string} verId - Identificador único de la versión (`ver_id`).
 * @returns {Promise<Object|null>} Datos de la versión o `null` si no existe.
 */
async function obtenerVersion(verId) {
  const { rows } = await db.query(
    `SELECT v.*, e.eve_nombre
       FROM version_presupuesto v
      INNER JOIN evento e USING (eve_codigo)
      WHERE v.ver_id = $1`,
    [verId]
  );
  return rows[0] || null;
}

/**
 * Obtiene todas las partidas (líneas de detalle) pertenecientes a una versión
 * de presupuesto, ordenadas por naturaleza (COSTO / INGRESO) y número correlativo.
 *
 * @param {number|string} verId - ID de la versión de presupuesto (`ver_id`).
 * @returns {Promise<Array<Object>>} Lista de líneas con código y nombre de categoría.
 */
async function lineas(verId) {
  const { rows } = await db.query(
    `SELECT l.lin_nro,
            l.cat_id,
            c.cat_codigo,
            c.cat_nombre,
            c.cat_naturaleza,
            l.lin_descripcion,
            l.lin_monto_clp
       FROM linea_presupuesto l
      INNER JOIN categoria c USING (cat_id)
      WHERE l.ver_id = $1
      ORDER BY c.cat_naturaleza, l.lin_nro`,
    [verId]
  );
  return rows;
}

/**
 * Invoca el procedimiento almacenado que crea una nueva revisión presupuestaria
 * en estado 'BORRADOR' para un evento, clonando automáticamente las líneas
 * de su última versión validada (si existe).
 * El cuarto argumento (`NULL`) corresponde al parámetro de salida `OUT p_ver_id`.
 *
 * @param {string} eveCodigo - Código del evento al que pertenece el presupuesto.
 * @param {string} preparador - Usuario que inicia la nueva revisión.
 * @param {string} fechaCorte - Fecha de corte o vigencia de la revisión (YYYY-MM-DD).
 * @returns {Promise<number>} ID de la nueva versión generada (`p_ver_id`).
 */
async function nuevaRevision(eveCodigo, preparador, fechaCorte) {
  const { rows } = await db.query(
    'CALL sp_nueva_revision_presupuesto($1, $2, $3, NULL)',
    [eveCodigo, preparador, fechaCorte]
  );
  return rows[0].p_ver_id;
}

/**
 * Actualiza el monto y/o descripción de una línea existente dentro de una versión.
 * Nota (RGN05): Solo prospera si la versión está en 'BORRADOR'; si ya está
 * 'VALIDADA', el trigger `tg_rgn05_linea` abortará la operación con error.
 *
 * @param {number|string} verId - ID de la versión (`ver_id`).
 * @param {number|string} linNro - Número correlativo de la línea dentro de la versión (`lin_nro`).
 * @param {number|string} monto - Nuevo monto proyectado en CLP.
 * @param {string|null} descripcion - Nueva descripción opcional (si es null conserva la actual).
 * @returns {Promise<{lin_nro: number}|null>} Número de línea actualizado o `null` si no existe.
 */
async function actualizarLinea(verId, linNro, monto, descripcion) {
  const { rows } = await db.query(
    `UPDATE linea_presupuesto
        SET lin_monto_clp = $3,
            lin_descripcion = COALESCE($4, lin_descripcion)
      WHERE ver_id = $1
        AND lin_nro = $2
      RETURNING lin_nro`,
    [verId, linNro, monto, descripcion]
  );
  return rows[0] || null;
}

/**
 * Agrega una nueva partida a una versión en borrador, calculando automáticamente
 * el siguiente número correlativo (`COALESCE(MAX(lin_nro), 0) + 1`) dentro de esa versión.
 * También protegido por el trigger `tg_rgn05_linea` contra modificaciones en versiones validadas.
 *
 * @param {number|string} verId - ID de la versión (`ver_id`).
 * @param {Object} d - Datos de la nueva partida (`cat_id`, `lin_descripcion`, `lin_monto_clp`).
 * @returns {Promise<{lin_nro: number}>} Objeto con el correlativo asignado (`RETURNING lin_nro`).
 */
async function agregarLinea(verId, d) {
  const { rows } = await db.query(
    `INSERT INTO linea_presupuesto (ver_id, lin_nro, cat_id, lin_descripcion, lin_monto_clp)
     SELECT $1,
            COALESCE(MAX(lin_nro), 0) + 1,
            $2,
            $3,
            $4
       FROM linea_presupuesto
      WHERE ver_id = $1
     RETURNING lin_nro`,
    [verId, d.cat_id, d.lin_descripcion, d.lin_monto_clp]
  );
  return rows[0];
}

/**
 * Aprueba oficialmente una revisión presupuestaria en 'BORRADOR', cambiando su
 * estado a 'VALIDADA' y congelando sus líneas (inmutable en adelante).
 * Nota: La restricción CHECK `ck_version_validacion` en BD rechazará la operación
 * si `$2` (validador) es igual a `ver_preparado_por`.
 *
 * @param {number|string} verId - ID de la versión a validar (`ver_id`).
 * @param {string} validador - Usuario que aprueba el presupuesto.
 * @returns {Promise<{ver_id: number}|null>} ID validado o `null` si la versión no estaba en borrador.
 */
async function validar(verId, validador) {
  const { rows } = await db.query(
    `UPDATE version_presupuesto
        SET ver_estado = 'VALIDADA',
            ver_validado_por = $2,
            ver_fecha_validacion = NOW()
      WHERE ver_id = $1
        AND ver_estado = 'BORRADOR'
      RETURNING ver_id`,
    [verId, validador]
  );
  return rows[0] || null;
}

module.exports = {
  listarVersiones,
  obtenerVersion,
  lineas,
  nuevaRevision,
  actualizarLinea,
  agregarLinea,
  validar
};