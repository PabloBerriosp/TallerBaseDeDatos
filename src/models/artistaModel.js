// Modelo (Repository) de ARTISTA
const db = require('../config/db');

async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT a.art_id, a.art_nombre_artistico, a.art_tipo_acto, a.art_pais,
            a.art_activo, a.art_fecha_baja, COUNT(ea.eve_codigo)::int AS eventos
       FROM artista a
       LEFT JOIN evento_artista ea USING (art_id)
      WHERE ($1::boolean OR a.art_activo)
      GROUP BY a.art_id
      ORDER BY a.art_activo DESC, a.art_nombre_artistico`,
    [incluirBajas]
  );
  return rows;
}

async function obtener(id) {
  const { rows } = await db.query('SELECT * FROM artista WHERE art_id = $1', [id]);
  return rows[0] || null;
}

async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO artista (art_nombre_artistico, art_tipo_acto, art_pais)
     VALUES ($1, $2, UPPER($3))
     RETURNING art_id`,
    [d.art_nombre_artistico, d.art_tipo_acto, d.art_pais]
  );
  return rows[0];
}

async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE artista SET art_nombre_artistico = $2, art_tipo_acto = $3, art_pais = UPPER($4)
      WHERE art_id = $1
      RETURNING art_id`,
    [id, d.art_nombre_artistico, d.art_tipo_acto, d.art_pais]
  );
  return rows[0] || null;
}

async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE artista SET art_activo = FALSE, art_fecha_baja = NOW()
      WHERE art_id = $1 AND art_activo RETURNING art_id`,
    [id]
  );
  return rows[0] || null;
}

async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE artista SET art_activo = TRUE, art_fecha_baja = NULL
      WHERE art_id = $1 AND NOT art_activo RETURNING art_id`,
    [id]
  );
  return rows[0] || null;
}

module.exports = { listar, obtener, crear, actualizar, darDeBaja, reactivar };
