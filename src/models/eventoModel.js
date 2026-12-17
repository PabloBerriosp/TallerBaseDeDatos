/**
 * ============================================================================
 * MODELO / REPOSITORIO DE EVENTOS Y PROYECTOS (TABLA: evento)
 * ============================================================================
 * Gestiona la entidad central del negocio (shows, conciertos, festivales, etc.).
 *
 * Características clave:
 * - Clave primaria natural (`eve_codigo`, ej. 'PRJ-2026-001'): se normaliza a
 *   mayúsculas al crear y permanece inmutable en las ediciones posteriores.
 * - Control de solapamiento de recintos (`eve_periodo_uso`): calcula automáticamente
 *   un rango de tiempo (`tstzrange`) que abarca desde las 08:00 del día anterior
 *   (montaje) hasta las 04:00 del día siguiente (desmontaje). PostgreSQL usa una
 *   restricción `EXCLUDE` sobre este rango para impedir reservas superpuestas.
 * - Cierre contable/operativo (Tarea T10) delegado al procedimiento almacenado
 *   `sp_cerrar_evento`.
 */

const db = require('../config/db');

/**
 * Obtiene el listado de eventos ordenados por estado activo y fecha más reciente.
 * Incluye el nombre del recinto y concatena en una sola cadena los artistas
 * participantes respetando su orden de presentación (`eva_orden_presentacion`).
 *
 * @param {Object} [opciones={}]
 * @param {boolean} [opciones.incluirBajas=false] - Si es true, incluye eventos dados de baja.
 * @returns {Promise<Array<Object>>} Lista de eventos con recinto y lineup de artistas.
 */
async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT e.eve_codigo,
            e.eve_nombre,
            e.eve_tipo_show,
            e.eve_fecha_show,
            r.rec_nombre,
            e.eve_aforo_plan,
            e.eve_estado,
            e.eve_activo,
            e.eve_fecha_baja,
            -- Agrupa los nombres artísticos separados por coma según el orden del lineup
            STRING_AGG(a.art_nombre_artistico, ', ' ORDER BY ea.eva_orden_presentacion) AS artistas
       FROM evento e
      INNER JOIN recinto r USING (rec_id)
       LEFT JOIN evento_artista ea USING (eve_codigo)
       LEFT JOIN artista a USING (art_id)
      WHERE ($1::boolean OR e.eve_activo)
      GROUP BY e.eve_codigo, r.rec_nombre
      ORDER BY e.eve_activo DESC, e.eve_fecha_show DESC`,
    [incluirBajas]
  );
  return rows;
}

/**
 * Busca un evento específico por su código de proyecto.
 *
 * @param {string} codigo - Código único del evento (`eve_codigo`, ej. 'PRJ-2026-001').
 * @returns {Promise<Object|null>} Registro del evento o `null` si no existe.
 */
async function obtener(codigo) {
  const { rows } = await db.query(
    'SELECT * FROM evento WHERE eve_codigo = $1',
    [codigo]
  );
  return rows[0] || null;
}

/**
 * Crea un nuevo evento en la base de datos.
 * Calcula en SQL el rango `eve_periodo_uso` (día anterior 08:00 a día siguiente 04:00).
 * Si el recinto ya está ocupado en ese intervalo, PostgreSQL lanzará un error de
 * exclusión (código 23P01) que el controlador traducirá al usuario.
 *
 * @param {Object} d - Datos sanitizados del formulario.
 * @returns {Promise<{eve_codigo: string}>} Código del evento creado en mayúsculas.
 */
async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO evento (
        eve_codigo,
        rec_id,
        eve_nombre,
        eve_tipo_show,
        eve_fecha_show,
        eve_aforo_plan,
        eve_estado,
        eve_periodo_uso
     )
     VALUES (
        UPPER($1),
        $2,
        $3,
        $4,
        $5,
        $6,
        COALESCE($7, 'PLANIFICADO'),
        -- Rango de ocupación del recinto: desde 08:00 del día previo hasta 04:00 del día posterior
        tstzrange((($5::date - 1) + TIME '08:00')::timestamptz, (($5::date + 1) + TIME '04:00')::timestamptz)
     )
     RETURNING eve_codigo`,
    [
      d.eve_codigo,
      d.rec_id,
      d.eve_nombre,
      d.eve_tipo_show,
      d.eve_fecha_show,
      d.eve_aforo_plan,
      d.eve_estado
    ]
  );
  return rows[0];
}

/**
 * Actualiza los datos de un evento existente y recalcula su `eve_periodo_uso`
 * en caso de que haya cambiado la fecha del show o el recinto.
 * Nota: `eve_codigo` es inmutable y solo se usa como filtro en la cláusula WHERE.
 *
 * @param {string} codigo - Código del evento a editar.
 * @param {Object} d - Nuevos valores de los campos editables.
 * @returns {Promise<{eve_codigo: string}|null>} Código actualizado o `null` si no existe.
 */
async function actualizar(codigo, d) {
  const { rows } = await db.query(
    `UPDATE evento
        SET rec_id = $2,
            eve_nombre = $3,
            eve_tipo_show = $4,
            eve_fecha_show = $5,
            eve_aforo_plan = $6,
            eve_estado = $7,
            eve_periodo_uso = tstzrange((($5::date - 1) + TIME '08:00')::timestamptz, (($5::date + 1) + TIME '04:00')::timestamptz)
      WHERE eve_codigo = $1
      RETURNING eve_codigo`,
    [
      codigo,
      d.rec_id,
      d.eve_nombre,
      d.eve_tipo_show,
      d.eve_fecha_show,
      d.eve_aforo_plan,
      d.eve_estado
    ]
  );
  return rows[0] || null;
}

/**
 * Realiza un borrado lógico (soft-delete) del evento.
 * Solo afecta eventos que actualmente estén activos (`AND eve_activo`).
 *
 * @param {string} codigo - Código del evento a dar de baja.
 * @returns {Promise<{eve_codigo: string}|null>} Código dado de baja o `null` si no existía o ya estaba inactivo.
 */
async function darDeBaja(codigo) {
  const { rows } = await db.query(
    `UPDATE evento
        SET eve_activo = FALSE,
            eve_fecha_baja = NOW()
      WHERE eve_codigo = $1
        AND eve_activo
      RETURNING eve_codigo`,
    [codigo]
  );
  return rows[0] || null;
}

/**
 * Reactiva un evento previamente dado de baja, limpiando su fecha de baja.
 *
 * @param {string} codigo - Código del evento a reactivar.
 * @returns {Promise<{eve_codigo: string}|null>} Código reactivado o `null` si no existía o ya estaba activo.
 */
async function reactivar(codigo) {
  const { rows } = await db.query(
    `UPDATE evento
        SET eve_activo = TRUE,
            eve_fecha_baja = NULL
      WHERE eve_codigo = $1
        AND NOT eve_activo
      RETURNING eve_codigo`,
    [codigo]
  );
  return rows[0] || null;
}

/**
 * Devuelve los eventos activos formateados como `{ value, label }` para poblar
 * selectores (dropdowns) en filtros y formularios de gastos, documentos o presupuestos.
 *
 * @returns {Promise<Array<{value: string, label: string}>>} Opciones ordenadas por fecha descendente.
 */
async function opciones() {
  const { rows } = await db.query(
    `SELECT eve_codigo AS value,
            eve_codigo || ' · ' || eve_nombre AS label
       FROM evento
      WHERE eve_activo
      ORDER BY eve_fecha_show DESC`
  );
  return rows;
}

/**
 * Ejecuta el procedimiento almacenado de cierre operativo/contable del evento (Tarea T10).
 * El segundo argumento (`NULL`) corresponde al parámetro de salida `OUT p_resultado` en PostgreSQL.
 *
 * @param {string} codigo - Código del evento que se desea cerrar.
 * @returns {Promise<string>} Resultado del cierre ('CERRADO' o mensaje de rechazo por pendientes).
 */
async function cerrar(codigo) {
  const { rows } = await db.query('CALL sp_cerrar_evento($1, NULL)', [codigo]);
  return rows[0].p_resultado;
}

module.exports = {
  cerrar,
  listar,
  obtener,
  crear,
  actualizar,
  darDeBaja,
  reactivar,
  opciones
};