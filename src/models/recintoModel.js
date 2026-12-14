// Modelo (Repository) de RECINTO: todo el SQL de la entidad vive aquí.
const db = require('../config/db');

async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT r.rec_id, r.rec_nombre, r.rec_tipo, c.com_nombre, c.com_ciudad, r.rec_capacidad,
            r.rec_activo, r.rec_fecha_baja, COUNT(e.eve_codigo)::int AS eventos
       FROM recinto r
      INNER JOIN comuna c USING (com_id)
       LEFT JOIN evento e USING (rec_id)
      WHERE ($1::boolean OR r.rec_activo)
      GROUP BY r.rec_id, c.com_nombre, c.com_ciudad
      ORDER BY r.rec_activo DESC, r.rec_nombre`,
    [incluirBajas]
  );
  return rows;
}

async function obtener(id) {
  const { rows } = await db.query('SELECT * FROM recinto WHERE rec_id = $1', [id]);
  return rows[0] || null;
}

async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO recinto (rec_nombre, rec_tipo, rec_calle, rec_numero, com_id, rec_capacidad)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING rec_id`,
    [d.rec_nombre, d.rec_tipo, d.rec_calle, d.rec_numero, d.com_id, d.rec_capacidad]
  );
  return rows[0];
}

// La PK (rec_id) solo se usa para ubicar la fila: nunca se modifica.
async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE recinto
        SET rec_nombre = $2, rec_tipo = $3, rec_calle = $4, rec_numero = $5,
            com_id = $6, rec_capacidad = $7
      WHERE rec_id = $1
      RETURNING rec_id`,
    [id, d.rec_nombre, d.rec_tipo, d.rec_calle, d.rec_numero, d.com_id, d.rec_capacidad]
  );
  return rows[0] || null;
}

// Soft delete: la fila se conserva para no romper la historia de eventos.
async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE recinto SET rec_activo = FALSE, rec_fecha_baja = NOW()
      WHERE rec_id = $1 AND rec_activo
      RETURNING rec_id`,
    [id]
  );
  return rows[0] || null;
}

async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE recinto SET rec_activo = TRUE, rec_fecha_baja = NULL
      WHERE rec_id = $1 AND NOT rec_activo
      RETURNING rec_id`,
    [id]
  );
  return rows[0] || null;
}

async function opciones() {
  const { rows } = await db.query(
    `SELECT rec_id AS value, rec_nombre || ' (' || com_nombre || ')' AS label
       FROM recinto INNER JOIN comuna USING (com_id)
      WHERE rec_activo ORDER BY rec_nombre`
  );
  return rows;
}

// Catálogo de comunas (FNBC: la comuna determina la ciudad)
async function opcionesComuna() {
  const { rows } = await db.query(
    `SELECT com_id AS value, com_nombre || ', ' || com_ciudad AS label FROM comuna ORDER BY com_nombre`
  );
  return rows;
}

module.exports = { opcionesComuna, listar, obtener, crear, actualizar, darDeBaja, reactivar, opciones };
