// Modelo (Repository) de EVENTO. La PK es el código común de proyecto
// (natural): se ingresa al crear y queda inmutable en la edición.
const db = require('../config/db');

// eve_periodo_uso: montaje desde las 08:00 del día anterior hasta las 04:00 del
// día siguiente, calculado en SQL a partir de la fecha ($5). La restricción
// EXCLUDE rechaza dos montajes solapados en el mismo recinto.

async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT e.eve_codigo, e.eve_nombre, e.eve_tipo_show, e.eve_fecha_show,
            r.rec_nombre, e.eve_aforo_plan, e.eve_estado, e.eve_activo, e.eve_fecha_baja,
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

async function obtener(codigo) {
  const { rows } = await db.query('SELECT * FROM evento WHERE eve_codigo = $1', [codigo]);
  return rows[0] || null;
}

async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO evento (eve_codigo, rec_id, eve_nombre, eve_tipo_show, eve_fecha_show, eve_aforo_plan, eve_estado,
                         eve_periodo_uso)
     VALUES (UPPER($1), $2, $3, $4, $5, $6, COALESCE($7, 'PLANIFICADO'), tstzrange((($5::date - 1) + TIME '08:00')::timestamptz, (($5::date + 1) + TIME '04:00')::timestamptz))
     RETURNING eve_codigo`,
    [d.eve_codigo, d.rec_id, d.eve_nombre, d.eve_tipo_show, d.eve_fecha_show, d.eve_aforo_plan, d.eve_estado]
  );
  return rows[0];
}

async function actualizar(codigo, d) {
  const { rows } = await db.query(
    `UPDATE evento
        SET rec_id = $2, eve_nombre = $3, eve_tipo_show = $4, eve_fecha_show = $5,
            eve_aforo_plan = $6, eve_estado = $7, eve_periodo_uso = tstzrange((($5::date - 1) + TIME '08:00')::timestamptz, (($5::date + 1) + TIME '04:00')::timestamptz)
      WHERE eve_codigo = $1
      RETURNING eve_codigo`,
    [codigo, d.rec_id, d.eve_nombre, d.eve_tipo_show, d.eve_fecha_show, d.eve_aforo_plan, d.eve_estado]
  );
  return rows[0] || null;
}

async function darDeBaja(codigo) {
  const { rows } = await db.query(
    `UPDATE evento SET eve_activo = FALSE, eve_fecha_baja = NOW()
      WHERE eve_codigo = $1 AND eve_activo RETURNING eve_codigo`,
    [codigo]
  );
  return rows[0] || null;
}

async function reactivar(codigo) {
  const { rows } = await db.query(
    `UPDATE evento SET eve_activo = TRUE, eve_fecha_baja = NULL
      WHERE eve_codigo = $1 AND NOT eve_activo RETURNING eve_codigo`,
    [codigo]
  );
  return rows[0] || null;
}

async function opciones() {
  const { rows } = await db.query(
    `SELECT eve_codigo AS value, eve_codigo || ' · ' || eve_nombre AS label
       FROM evento WHERE eve_activo ORDER BY eve_fecha_show DESC`
  );
  return rows;
}

// T10: cierre mediante el procedimiento almacenado sp_cerrar_evento
async function cerrar(codigo) {
  const { rows } = await db.query('CALL sp_cerrar_evento($1, NULL)', [codigo]);
  return rows[0].p_resultado;
}

module.exports = { cerrar, listar, obtener, crear, actualizar, darDeBaja, reactivar, opciones };
