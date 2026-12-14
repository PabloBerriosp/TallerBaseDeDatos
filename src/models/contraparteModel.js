// Modelo (Repository) de CONTRAPARTE con sus subtipos PERSONA_NATURAL y ORGANIZACION.
// La inserción del supertipo y del subtipo se hace en una sola sentencia
// (CTE de modificación), por lo que es atómica sin abrir una transacción manual.
const db = require('../config/db');

async function listar({ incluirBajas = false } = {}) {
  const { rows } = await db.query(
    `SELECT c.con_id, c.con_tipo, c.con_nombre, c.con_identificador, c.con_pais, c.con_email,
            CASE c.con_tipo WHEN 'PN' THEN 'Persona natural'
                            ELSE CASE WHEN o.org_es_ticketera THEN 'Organización (ticketera)'
                                      ELSE 'Organización' END END AS tipo_detalle,
            c.con_activo, c.con_fecha_baja,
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

async function obtener(id) {
  const { rows } = await db.query(
    `SELECT c.*, p.pna_nombres, p.pna_apellidos, o.org_razon_social, o.org_es_ticketera
       FROM contraparte c
       LEFT JOIN persona_natural p USING (con_id)
       LEFT JOIN organizacion    o USING (con_id)
      WHERE c.con_id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function crear(d) {
  if (d.con_tipo === 'PN') {
    const { rows } = await db.query(
      `WITH nueva AS (
          INSERT INTO contraparte (con_tipo, con_nombre, con_identificador, con_pais, con_email)
          VALUES ('PN', $1 || ' ' || $2, UPPER($3), UPPER($4), LOWER($5))
          RETURNING con_id)
       INSERT INTO persona_natural (con_id, pna_nombres, pna_apellidos)
       SELECT con_id, $1, $2 FROM nueva
       RETURNING con_id`,
      [d.pna_nombres, d.pna_apellidos, d.con_identificador, d.con_pais, d.con_email]
    );
    return rows[0];
  }
  const { rows } = await db.query(
    `WITH nueva AS (
        INSERT INTO contraparte (con_tipo, con_nombre, con_identificador, con_pais, con_email)
        VALUES ('OR', $1, UPPER($2), UPPER($3), LOWER($4))
        RETURNING con_id)
     INSERT INTO organizacion (con_id, org_razon_social, org_es_ticketera)
     SELECT con_id, $5, $6 FROM nueva
     RETURNING con_id`,
    [d.con_nombre, d.con_identificador, d.con_pais, d.con_email, d.org_razon_social || d.con_nombre,
      d.org_es_ticketera === 'true']
  );
  return rows[0];
}

// El tipo (PN/OR) y la PK no se modifican: se actualizan supertipo y subtipo juntos.
async function actualizar(id, d) {
  const { rows } = await db.query(
    `WITH sup AS (
        UPDATE contraparte
           SET con_nombre = CASE WHEN con_tipo = 'PN' THEN $5 || ' ' || $6 ELSE $2 END,
               con_identificador = UPPER($3), con_pais = UPPER($4), con_email = LOWER($9)
         WHERE con_id = $1
         RETURNING con_id),
     pn AS (
        UPDATE persona_natural SET pna_nombres = $5, pna_apellidos = $6
         WHERE con_id = (SELECT con_id FROM sup)
         RETURNING con_id),
     org AS (
        UPDATE organizacion SET org_razon_social = COALESCE($7, org_razon_social), org_es_ticketera = $8
         WHERE con_id = (SELECT con_id FROM sup)
         RETURNING con_id)
     SELECT con_id FROM sup`,
    [id, d.con_nombre, d.con_identificador, d.con_pais, d.pna_nombres, d.pna_apellidos,
      d.org_razon_social, d.org_es_ticketera === 'true', d.con_email]
  );
  return rows[0] || null;
}

async function darDeBaja(id) {
  const { rows } = await db.query(
    `UPDATE contraparte SET con_activo = FALSE, con_fecha_baja = NOW()
      WHERE con_id = $1 AND con_activo RETURNING con_id`,
    [id]
  );
  return rows[0] || null;
}

async function reactivar(id) {
  const { rows } = await db.query(
    `UPDATE contraparte SET con_activo = TRUE, con_fecha_baja = NULL
      WHERE con_id = $1 AND NOT con_activo RETURNING con_id`,
    [id]
  );
  return rows[0] || null;
}

async function opciones() {
  const { rows } = await db.query(
    `SELECT con_id AS value,
            con_nombre || CASE con_tipo WHEN 'PN' THEN ' (persona natural)' ELSE '' END AS label
       FROM contraparte WHERE con_activo ORDER BY con_nombre`
  );
  return rows;
}

module.exports = { listar, obtener, crear, actualizar, darDeBaja, reactivar, opciones };
