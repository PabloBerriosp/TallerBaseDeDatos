// Modelo (Repository) de CATEGORIA
const db = require('../config/db');

async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT c.cat_id, c.cat_codigo, c.cat_nombre, c.cat_naturaleza, c.cat_activo, c.cat_fecha_baja,
            COUNT(g.gas_id)::int AS gastos
       FROM categoria c
       LEFT JOIN gasto g USING (cat_id)
      WHERE ($1::boolean OR c.cat_activo)
      GROUP BY c.cat_id
      ORDER BY c.cat_activo DESC, c.cat_codigo`,
    [incluirBajas]
  );
  return rows;
}

async function obtener(id) {
  const { rows } = await db.query('SELECT * FROM categoria WHERE cat_id = $1', [id]);
  return rows[0] || null;
}

async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO categoria (cat_codigo, cat_nombre, cat_naturaleza)
     VALUES (UPPER($1), $2, $3) RETURNING cat_id`,
    [d.cat_codigo, d.cat_nombre, d.cat_naturaleza]
  );
  return rows[0];
}

async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE categoria SET cat_codigo = UPPER($2), cat_nombre = $3, cat_naturaleza = $4
      WHERE cat_id = $1 RETURNING cat_id`,
    [id, d.cat_codigo, d.cat_nombre, d.cat_naturaleza]
  );
  return rows[0] || null;
}

async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE categoria SET cat_activo = FALSE, cat_fecha_baja = NOW()
      WHERE cat_id = $1 AND cat_activo RETURNING cat_id`,
    [id]
  );
  return rows[0] || null;
}

async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE categoria SET cat_activo = TRUE, cat_fecha_baja = NULL
      WHERE cat_id = $1 AND NOT cat_activo RETURNING cat_id`,
    [id]
  );
  return rows[0] || null;
}

async function opciones(naturaleza) {
  const { rows } = await db.query(
    `SELECT cat_id AS value, cat_codigo || ' · ' || cat_nombre AS label
       FROM categoria
      WHERE cat_activo AND ($1::varchar IS NULL OR cat_naturaleza = $1)
      ORDER BY cat_codigo`,
    [naturaleza || null]
  );
  return rows;
}

module.exports = { listar, obtener, crear, actualizar, darDeBaja, reactivar, opciones };
