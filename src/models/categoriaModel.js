/**
 * ============================================================================
 * MODELO / REPOSITORIO DE CATEGORÍAS CONTABLES (TABLA: categoria)
 * ============================================================================
 * Encapsula las operaciones de acceso a datos (SQL) para las categorías de
 * ingresos y costos del proyecto. Implementa:
 * - Consultas parametrizadas ($1, $2...) mediante `db.query` (anti SQL Injection).
 * - Conteo de gastos vinculados mediante LEFT JOIN.
 * - Normalización del código de categoría a mayúsculas (`UPPER`).
 * - Borrado lógico (soft-delete) y reactivación mediante bandera `cat_activo`.
 * - Generación de opciones para selectores HTML filtrables por naturaleza.
 */

const db = require('../config/db');

/**
 * Obtiene el listado de categorías ordenadas por estado (activas primero) y código.
 * Incluye el total de gastos asociados a cada categoría.
 *
 * @param {Object} [opciones={}]
 * @param {boolean} [opciones.incluirBajas=false] - Si es true, incluye categorías dadas de baja.
 * @returns {Promise<Array<Object>>} Lista de registros de categorías.
 */
async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT c.cat_id,
            c.cat_codigo,
            c.cat_nombre,
            c.cat_naturaleza,
            c.cat_activo,
            c.cat_fecha_baja,
            COUNT(g.gas_id)::int AS gastos     -- Casteo a int porque COUNT en Postgres retorna bigint (string en JS)
       FROM categoria c
       LEFT JOIN gasto g USING (cat_id)
      WHERE ($1::boolean OR c.cat_activo)      -- Si $1 es true muestra todas; si es false filtra solo cat_activo = true
      GROUP BY c.cat_id
      ORDER BY c.cat_activo DESC, c.cat_codigo`,
    [incluirBajas]
  );
  return rows;
}

/**
 * Busca una categoría específica por su clave primaria.
 *
 * @param {number|string} id - Identificador único de la categoría (`cat_id`).
 * @returns {Promise<Object|null>} Objeto con los datos de la categoría o `null` si no existe.
 */
async function obtener(id) {
  const { rows } = await db.query(
    'SELECT * FROM categoria WHERE cat_id = $1',
    [id]
  );
  return rows[0] || null;
}

/**
 * Inserta una nueva categoría contable en la base de datos.
 * Convierte automáticamente el código (ej. 'cos-01' -> 'COS-01') a mayúsculas.
 *
 * @param {Object} d - Datos sanitizados del formulario.
 * @param {string} d.cat_codigo - Código identificador (ej. COS-01, ING-01).
 * @param {string} d.cat_nombre - Nombre descriptivo de la categoría.
 * @param {'COSTO'|'INGRESO'} d.cat_naturaleza - Naturaleza contable de la partida.
 * @returns {Promise<{cat_id: number}>} Objeto con el ID generado (`RETURNING cat_id`).
 */
async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO categoria (cat_codigo, cat_nombre, cat_naturaleza)
     VALUES (UPPER($1), $2, $3)
     RETURNING cat_id`,
    [d.cat_codigo, d.cat_nombre, d.cat_naturaleza]
  );
  return rows[0];
}

/**
 * Actualiza los datos de una categoría existente.
 *
 * @param {number|string} id - ID de la categoría a modificar.
 * @param {Object} d - Nuevos valores de los campos editables.
 * @returns {Promise<{cat_id: number}|null>} ID actualizado o `null` si el registro no existe.
 */
async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE categoria
        SET cat_codigo = UPPER($2),
            cat_nombre = $3,
            cat_naturaleza = $4
      WHERE cat_id = $1
      RETURNING cat_id`,
    [id, d.cat_codigo, d.cat_nombre, d.cat_naturaleza]
  );
  return rows[0] || null;
}

/**
 * Realiza un borrado lógico (soft-delete) de la categoría.
 * Solo afecta registros que actualmente estén activos (`AND cat_activo`).
 *
 * @param {number|string} id - ID de la categoría a dar de baja.
 * @returns {Promise<{cat_id: number}|null>} ID dado de baja o `null` si no existía o ya estaba inactiva.
 */
async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE categoria
        SET cat_activo = FALSE,
            cat_fecha_baja = NOW()
      WHERE cat_id = $1
        AND cat_activo
      RETURNING cat_id`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Reactiva una categoría previamente dada de baja, limpiando su fecha de baja.
 *
 * @param {number|string} id - ID de la categoría a reactivar.
 * @returns {Promise<{cat_id: number}|null>} ID reactivado o `null` si no existía o ya estaba activa.
 */
async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE categoria
        SET cat_activo = TRUE,
            cat_fecha_baja = NULL
      WHERE cat_id = $1
        AND NOT cat_activo
      RETURNING cat_id`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Devuelve las categorías activas formateadas como `{ value, label }` para poblar
 * selectores (dropdowns) en los formularios de gastos, ingresos o presupuestos.
 *
 * @param {'COSTO'|'INGRESO'|null} [naturaleza] - Filtro opcional por naturaleza. Si se omite, trae todas.
 * @returns {Promise<Array<{value: number, label: string}>>} Opciones ordenadas por código (ej. "COS-01 · Sonido").
 */
async function opciones(naturaleza) {
  const { rows } = await db.query(
    `SELECT cat_id AS value,
            cat_codigo || ' · ' || cat_nombre AS label
       FROM categoria
      WHERE cat_activo
        AND ($1::varchar IS NULL OR cat_naturaleza = $1)
      ORDER BY cat_codigo`,
    [naturaleza || null]
  );
  return rows;
}

module.exports = {
  listar,
  obtener,
  crear,
  actualizar,
  darDeBaja,
  reactivar,
  opciones
};