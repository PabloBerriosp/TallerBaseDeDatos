/**
 * ============================================================================
 * MODELO / REPOSITORIO DE ARTISTAS (TABLA: artista)
 * ============================================================================
 * Encapsula todas las operaciones de acceso a datos (SQL) para la entidad
 * Artista. Implementa:
 * - Consultas parametrizadas ($1, $2...) mediante `db.query` (anti SQL Injection).
 * - Conteo de eventos asociados mediante LEFT JOIN.
 * - Normalización de código de país ISO a mayúsculas (`UPPER`).
 * - Borrado lógico (soft-delete) y reactivación mediante bandera `art_activo`.
 */

const db = require('../config/db');

/**
 * Obtiene el listado de artistas ordenados por estado (activos primero) y nombre.
 * Incluye el total de eventos en los que participa cada artista.
 *
 * @param {Object} [opciones={}]
 * @param {boolean} [opciones.incluirBajas=false] - Si es true, incluye artistas dados de baja.
 * @returns {Promise<Array<Object>>} Lista de registros de artistas.
 */
async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT a.art_id,
            a.art_nombre_artistico,
            a.art_tipo_acto,
            a.art_pais,
            a.art_activo,
            a.art_fecha_baja,
            COUNT(ea.eve_codigo)::int AS eventos -- Casteo a int porque COUNT en Postgres retorna bigint (string en JS)
       FROM artista a
       LEFT JOIN evento_artista ea USING (art_id)
      WHERE ($1::boolean OR a.art_activo)      -- Si $1 es true muestra todos; si es false filtra solo art_activo = true
      GROUP BY a.art_id
      ORDER BY a.art_activo DESC, a.art_nombre_artistico`,
    [incluirBajas]
  );
  return rows;
}

/**
 * Busca un artista específico por su clave primaria.
 *
 * @param {number|string} id - Identificador único del artista (`art_id`).
 * @returns {Promise<Object|null>} Objeto con los datos del artista o `null` si no existe.
 */
async function obtener(id) {
  const { rows } = await db.query(
    'SELECT * FROM artista WHERE art_id = $1',
    [id]
  );
  return rows[0] || null;
}

/**
 * Inserta un nuevo artista en la base de datos.
 * Convierte automáticamente el código de país (2 letras) a mayúsculas.
 *
 * @param {Object} d - Datos sanitizados del formulario.
 * @param {string} d.art_nombre_artistico - Nombre del artista o banda.
 * @param {string} d.art_tipo_acto - Tipo de acto (SOLISTA, BANDA, DJ, ORQUESTA, COMEDIANTE).
 * @param {string} d.art_pais - Código ISO del país (ej. 'cl' -> 'CL').
 * @returns {Promise<{art_id: number}>} Objeto con el ID generado (`RETURNING art_id`).
 */
async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO artista (art_nombre_artistico, art_tipo_acto, art_pais)
     VALUES ($1, $2, UPPER($3))
     RETURNING art_id`,
    [d.art_nombre_artistico, d.art_tipo_acto, d.art_pais]
  );
  return rows[0];
}

/**
 * Actualiza los datos básicos de un artista existente.
 *
 * @param {number|string} id - ID del artista a modificar.
 * @param {Object} d - Nuevos valores de los campos editables.
 * @returns {Promise<{art_id: number}|null>} ID actualizado o `null` si el registro no existe.
 */
async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE artista
        SET art_nombre_artistico = $2,
            art_tipo_acto = $3,
            art_pais = UPPER($4)
      WHERE art_id = $1
      RETURNING art_id`,
    [id, d.art_nombre_artistico, d.art_tipo_acto, d.art_pais]
  );
  return rows[0] || null;
}

/**
 * Realiza un borrado lógico (soft-delete) del artista.
 * Solo afecta registros que actualmente estén activos (`AND art_activo`).
 *
 * @param {number|string} id - ID del artista a dar de baja.
 * @returns {Promise<{art_id: number}|null>} ID dado de baja o `null` si no existía o ya estaba inactivo.
 */
async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE artista
        SET art_activo = FALSE,
            art_fecha_baja = NOW()
      WHERE art_id = $1
        AND art_activo
      RETURNING art_id`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Reactiva un artista previamente dado de baja, limpiando su fecha de baja.
 *
 * @param {number|string} id - ID del artista a reactivar.
 * @returns {Promise<{art_id: number}|null>} ID reactivado o `null` si no existía o ya estaba activo.
 */
async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE artista
        SET art_activo = TRUE,
            art_fecha_baja = NULL
      WHERE art_id = $1
        AND NOT art_activo
      RETURNING art_id`,
    [id]
  );
  return rows[0] || null;
}

module.exports = {
  listar,
  obtener,
  crear,
  actualizar,
  darDeBaja,
  reactivar
};