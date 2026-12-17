/**
 * ============================================================================
 * MODELO / REPOSITORIO DE RECINTOS (TABLA: recinto)
 * ============================================================================
 * Encapsula todas las operaciones de acceso a datos (SQL) para los lugares físicos
 * donde se realizan los eventos.
 *
 * Características clave:
 * - Normalización geográfica (FNBC): La ubicación geográfica se divide en
 *   `comuna` -> `ciudad` mediante `com_id`, evitando almacenar ciudades duplicadas
 *   o inconsistentes en la tabla `recinto`.
 * - Conteo de eventos asociados mediante LEFT JOIN.
 * - Borrado lógico (soft-delete) y reactivación mediante `rec_activo` para
 *   conservar el historial de eventos pasados sin romper claves foráneas.
 */

const db = require('../config/db');

/**
 * Obtiene el listado de recintos ordenados por estado (activos primero) y nombre.
 * Incluye la comuna y ciudad (vía INNER JOIN con `comuna`) y el total de eventos
 * realizados o planificados en cada recinto.
 *
 * @param {Object} [opciones={}]
 * @param {boolean} [opciones.incluirBajas=false] - Si es true, incluye recintos dados de baja.
 * @returns {Promise<Array<Object>>} Lista de registros de recintos.
 */
async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT r.rec_id,
            r.rec_nombre,
            r.rec_tipo,
            c.com_nombre,
            c.com_ciudad,
            r.rec_capacidad,
            r.rec_activo,
            r.rec_fecha_baja,
            COUNT(e.eve_codigo)::int AS eventos -- Casteo a int porque COUNT en Postgres retorna bigint (string en JS)
       FROM recinto r
      INNER JOIN comuna c USING (com_id)
       LEFT JOIN evento e USING (rec_id)
      WHERE ($1::boolean OR r.rec_activo)      -- Si $1 es true muestra todos; si es false filtra solo rec_activo = true
      GROUP BY r.rec_id, c.com_nombre, c.com_ciudad
      ORDER BY r.rec_activo DESC, r.rec_nombre`,
    [incluirBajas]
  );
  return rows;
}

/**
 * Busca un recinto específico por su clave primaria.
 *
 * @param {number|string} id - Identificador único del recinto (`rec_id`).
 * @returns {Promise<Object|null>} Objeto con los datos del recinto o `null` si no existe.
 */
async function obtener(id) {
  const { rows } = await db.query(
    'SELECT * FROM recinto WHERE rec_id = $1',
    [id]
  );
  return rows[0] || null;
}

/**
 * Inserta un nuevo recinto en la base de datos.
 *
 * @param {Object} d - Datos sanitizados del formulario.
 * @param {string} d.rec_nombre - Nombre oficial del recinto.
 * @param {string} d.rec_tipo - Tipo (TEATRO, CENTRO_EVENTOS, ESTADIO, PARQUE, ARENA).
 * @param {string} d.rec_calle - Nombre de la calle o avenida.
 * @param {string|null} d.rec_numero - Numeración municipal (puede ser null si es S/N).
 * @param {number|string} d.com_id - Clave foránea hacia la tabla `comuna`.
 * @param {number|string} d.rec_capacidad - Aforo máximo permitido en el recinto.
 * @returns {Promise<{rec_id: number}>} Objeto con el ID generado (`RETURNING rec_id`).
 */
async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO recinto (rec_nombre, rec_tipo, rec_calle, rec_numero, com_id, rec_capacidad)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING rec_id`,
    [d.rec_nombre, d.rec_tipo, d.rec_calle, d.rec_numero, d.com_id, d.rec_capacidad]
  );
  return rows[0];
}

/**
 * Actualiza los datos de un recinto existente.
 * Nota: La clave primaria (`rec_id`) es inmutable y solo se usa para ubicar el registro.
 *
 * @param {number|string} id - ID del recinto a modificar.
 * @param {Object} d - Nuevos valores de los campos editables.
 * @returns {Promise<{rec_id: number}|null>} ID actualizado o `null` si el registro no existe.
 */
async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE recinto
        SET rec_nombre = $2,
            rec_tipo = $3,
            rec_calle = $4,
            rec_numero = $5,
            com_id = $6,
            rec_capacidad = $7
      WHERE rec_id = $1
      RETURNING rec_id`,
    [id, d.rec_nombre, d.rec_tipo, d.rec_calle, d.rec_numero, d.com_id, d.rec_capacidad]
  );
  return rows[0] || null;
}

/**
 * Realiza un borrado lógico (soft-delete) del recinto, marcándolo como inactivo
 * sin eliminar físicamente la fila para no romper el historial de eventos asociados.
 *
 * @param {number|string} id - ID del recinto a dar de baja.
 * @returns {Promise<{rec_id: number}|null>} ID dado de baja o `null` si no existía o ya estaba inactivo.
 */
async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE recinto
        SET rec_activo = FALSE,
            rec_fecha_baja = NOW()
      WHERE rec_id = $1
        AND rec_activo
      RETURNING rec_id`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Reactiva un recinto previamente dado de baja, limpiando su fecha de baja.
 *
 * @param {number|string} id - ID del recinto a reactivar.
 * @returns {Promise<{rec_id: number}|null>} ID reactivado o `null` si no existía o ya estaba activo.
 */
async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE recinto
        SET rec_activo = TRUE,
            rec_fecha_baja = NULL
      WHERE rec_id = $1
        AND NOT rec_activo
      RETURNING rec_id`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Devuelve los recintos activos formateados como `{ value, label }` para poblar
 * selectores (dropdowns) en los formularios de creación/edición de eventos.
 *
 * @returns {Promise<Array<{value: number, label: string}>>} Opciones (ej. "Teatro Caupolicán (Santiago)").
 */
async function opciones() {
  const { rows } = await db.query(
    `SELECT rec_id AS value,
            rec_nombre || ' (' || com_nombre || ')' AS label
       FROM recinto
      INNER JOIN comuna USING (com_id)
      WHERE rec_activo
      ORDER BY rec_nombre`
  );
  return rows;
}

/**
 * Devuelve el catálogo completo de comunas formateado como `{ value, label }`
 * para poblar el selector geográfico en el formulario de recintos.
 * Nota (FNBC): Al elegir la comuna, la ciudad queda determinada automáticamente.
 *
 * @returns {Promise<Array<{value: number, label: string}>>} Opciones (ej. "Providencia, Santiago").
 */
async function opcionesComuna() {
  const { rows } = await db.query(
    `SELECT com_id AS value,
            com_nombre || ', ' || com_ciudad AS label
       FROM comuna
      ORDER BY com_nombre`
  );
  return rows;
}

module.exports = {
  opcionesComuna,
  listar,
  obtener,
  crear,
  actualizar,
  darDeBaja,
  reactivar,
  opciones
};