/**
 * ============================================================================
 * MODELO / REPOSITORIO DE CONTRAPARTES (SUPERTIPO / SUBTIPOS)
 * ============================================================================
 * Gestiona la tabla padre `contraparte` junto con sus dos tablas hijas exclusivas:
 * - `persona_natural` (con_tipo = 'PN')
 * - `organizacion`    (con_tipo = 'OR')
 *
 * Características clave:
 * - Atomicidad sin transacciones manuales: las inserciones y actualizaciones
 *   utilizan CTEs de modificación (`WITH ... AS`) para afectar el supertipo y
 *   el subtipo dentro de una única sentencia SQL atómica.
 * - Normalización de datos: identificadores y países a mayúsculas (`UPPER`),
 *   correos electrónicos a minúsculas (`LOWER`).
 * - Borrado lógico mediante bandera `con_activo`.
 */

const db = require('../config/db');

/**
 * Obtiene el listado general de contrapartes (activas o todas) combinando
 * datos de sus subtipos para mostrar una etiqueta legible (`tipo_detalle`)
 * y el conteo de gastos asociados.
 *
 * @param {Object} [opciones={}]
 * @param {boolean} [opciones.incluirBajas=false] - Si es true, incluye contrapartes dadas de baja.
 * @returns {Promise<Array<Object>>} Lista de registros ordenados por estado y nombre.
 */
async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT c.con_id,
            c.con_tipo,
            c.con_nombre,
            c.con_identificador,
            c.con_pais,
            c.con_email,
            -- Determina la descripción amigable del subtipo (distinguiendo si la organización es ticketera)
            CASE c.con_tipo
              WHEN 'PN' THEN 'Persona natural'
              ELSE CASE
                     WHEN o.org_es_ticketera THEN 'Organización (ticketera)'
                     ELSE 'Organización'
                   END
            END AS tipo_detalle,
            c.con_activo,
            c.con_fecha_baja,
            -- Subconsulta correlacionada para contar cuántos gastos tiene vinculados esta contraparte
            (SELECT COUNT(*) FROM gasto g WHERE g.con_id = c.con_id)::int AS gastos
       FROM contraparte c
       LEFT JOIN persona_natural p USING (con_id)
       LEFT JOIN organizacion    o USING (con_id)
      WHERE ($1::boolean OR c.con_activo)
      ORDER BY c.con_activo DESC, c.con_nombre`,
    [incluirBajas]
  );
  return rows;
}

/**
 * Busca una contraparte por su ID trayendo en una sola fila tanto los atributos
 * del supertipo como los campos específicos de ambos subtipos (uno vendrá con datos y el otro en NULL).
 *
 * @param {number|string} id - Identificador único de la contraparte (`con_id`).
 * @returns {Promise<Object|null>} Registro completo o `null` si no existe.
 */
async function obtener(id) {
  const { rows } = await db.query(
    `SELECT c.*,
            p.pna_nombres,
            p.pna_apellidos,
            o.org_razon_social,
            o.org_es_ticketera
       FROM contraparte c
       LEFT JOIN persona_natural p USING (con_id)
       LEFT JOIN organizacion    o USING (con_id)
      WHERE c.con_id = $1`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Crea una nueva contraparte insertando de forma atómica en el supertipo `contraparte`
 * y en su tabla hija correspondiente (`persona_natural` u `organizacion`) mediante un CTE.
 *
 * @param {Object} d - Datos sanitizados del formulario.
 * @returns {Promise<{con_id: number}>} Objeto con el ID generado (`RETURNING con_id`).
 */
async function crear(d) {
  // Rama 1: Persona Natural ('PN') -> El nombre general se construye concatenando nombres + apellidos
  if (d.con_tipo === 'PN') {
    const { rows } = await db.query(
      `WITH nueva AS (
          INSERT INTO contraparte (con_tipo, con_nombre, con_identificador, con_pais, con_email)
          VALUES ('PN', $1 || ' ' || $2, UPPER($3), UPPER($4), LOWER($5))
          RETURNING con_id
       )
       INSERT INTO persona_natural (con_id, pna_nombres, pna_apellidos)
       SELECT con_id, $1, $2 FROM nueva
       RETURNING con_id`,
      [d.pna_nombres, d.pna_apellidos, d.con_identificador, d.con_pais, d.con_email]
    );
    return rows[0];
  }

  // Rama 2: Organización ('OR') -> Si no se especifica razón social, usa el nombre de fantasía como respaldo
  const { rows } = await db.query(
    `WITH nueva AS (
        INSERT INTO contraparte (con_tipo, con_nombre, con_identificador, con_pais, con_email)
        VALUES ('OR', $1, UPPER($2), UPPER($3), LOWER($4))
        RETURNING con_id
     )
     INSERT INTO organizacion (con_id, org_razon_social, org_es_ticketera)
     SELECT con_id, $5, $6 FROM nueva
     RETURNING con_id`,
    [
      d.con_nombre,
      d.con_identificador,
      d.con_pais,
      d.con_email,
      d.org_razon_social || d.con_nombre,
      d.org_es_ticketera === 'true' // Convierte string del select HTML a booleano real
    ]
  );
  return rows[0];
}

/**
 * Actualiza simultáneamente el supertipo y los subtipos mediante CTEs encadenados.
 * Nota: El discriminador `con_tipo` ('PN'/'OR') y la PK son inmutables.
 * Solo la tabla hija que posea una fila con ese `con_id` ejecutará el UPDATE;
 * la otra tabla hija simplemente actualizará 0 filas sin generar error.
 *
 * @param {number|string} id - ID de la contraparte a editar.
 * @param {Object} d - Datos enviados desde el formulario de edición.
 * @returns {Promise<{con_id: number}|null>} ID actualizado o `null` si el registro no existe.
 */
async function actualizar(id, d) {
  const { rows } = await db.query(
    `WITH sup AS (
        UPDATE contraparte
           SET con_nombre = CASE WHEN con_tipo = 'PN' THEN $5 || ' ' || $6 ELSE $2 END,
               con_identificador = UPPER($3),
               con_pais = UPPER($4),
               con_email = LOWER($9)
         WHERE con_id = $1
         RETURNING con_id
     ),
     pn AS (
        UPDATE persona_natural
           SET pna_nombres = $5,
               pna_apellidos = $6
         WHERE con_id = (SELECT con_id FROM sup)
         RETURNING con_id
     ),
     org AS (
        UPDATE organizacion
           SET org_razon_social = COALESCE($7, org_razon_social),
               org_es_ticketera = $8
         WHERE con_id = (SELECT con_id FROM sup)
         RETURNING con_id
     )
     SELECT con_id FROM sup`,
    [
      id,
      d.con_nombre,
      d.con_identificador,
      d.con_pais,
      d.pna_nombres,
      d.pna_apellidos,
      d.org_razon_social,
      d.org_es_ticketera === 'true',
      d.con_email
    ]
  );
  return rows[0] || null;
}

/**
 * Realiza un borrado lógico (soft-delete) de la contraparte.
 * Solo afecta registros actualmente activos (`AND con_activo`).
 *
 * @param {number|string} id - ID de la contraparte a dar de baja.
 * @returns {Promise<{con_id: number}|null>} ID dado de baja o `null` si no existía o ya estaba inactiva.
 */
async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE contraparte
        SET con_activo = FALSE,
            con_fecha_baja = NOW()
      WHERE con_id = $1
        AND con_activo
      RETURNING con_id`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Reactiva una contraparte previamente dada de baja, limpiando su fecha de baja.
 *
 * @param {number|string} id - ID de la contraparte a reactivar.
 * @returns {Promise<{con_id: number}|null>} ID reactivado o `null` si no existía o ya estaba activa.
 */
async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE contraparte
        SET con_activo = TRUE,
            con_fecha_baja = NULL
      WHERE con_id = $1
        AND NOT con_activo
      RETURNING con_id`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Devuelve las contrapartes activas formateadas como `{ value, label }` para poblar
 * selectores (dropdowns) en formularios de gastos o documentos.
 * Añade la aclaración "(persona natural)" cuando corresponde para evitar ambigüedades.
 *
 * @returns {Promise<Array<{value: number, label: string}>>} Opciones ordenadas alfabéticamente.
 */
async function opciones() {
  const { rows } = await db.query(
    `SELECT con_id AS value,
            con_nombre || CASE con_tipo WHEN 'PN' THEN ' (persona natural)' ELSE '' END AS label
       FROM contraparte
      WHERE con_activo
      ORDER BY con_nombre`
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