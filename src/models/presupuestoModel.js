// Modelo (Repository) de VERSION_PRESUPUESTO y LINEA_PRESUPUESTO (cambiar presupuesto).
// RGN05: una versión validada no se modifica; los cambios van en una nueva
// revisión creada por el procedimiento sp_nueva_revision_presupuesto.
const db = require('../config/db');

async function listarVersiones(eveCodigo = null) {
  const { rows } = await db.query(
    `SELECT v.ver_id, v.eve_codigo, e.eve_nombre, v.ver_numero, v.ver_fecha_corte, v.ver_estado,
            v.ver_preparado_por, v.ver_validado_por,
            COALESCE(SUM(l.lin_monto_clp) FILTER (WHERE c.cat_naturaleza = 'COSTO'), 0)   AS costos_clp,
            COALESCE(SUM(l.lin_monto_clp) FILTER (WHERE c.cat_naturaleza = 'INGRESO'), 0) AS ingresos_clp,
            COUNT(l.lin_nro)::int AS lineas
       FROM version_presupuesto v
      INNER JOIN evento e USING (eve_codigo)
       LEFT JOIN linea_presupuesto l USING (ver_id)
       LEFT JOIN categoria c USING (cat_id)
      WHERE ($1::varchar IS NULL OR v.eve_codigo = $1)
      GROUP BY v.ver_id, e.eve_nombre
      ORDER BY v.eve_codigo, v.ver_numero DESC`,
    [eveCodigo]
  );
  return rows;
}

async function obtenerVersion(verId) {
  const { rows } = await db.query(
    `SELECT v.*, e.eve_nombre FROM version_presupuesto v INNER JOIN evento e USING (eve_codigo)
      WHERE v.ver_id = $1`,
    [verId]
  );
  return rows[0] || null;
}

async function lineas(verId) {
  const { rows } = await db.query(
    `SELECT l.lin_nro, l.cat_id, c.cat_codigo, c.cat_nombre, c.cat_naturaleza, l.lin_descripcion, l.lin_monto_clp
       FROM linea_presupuesto l INNER JOIN categoria c USING (cat_id)
      WHERE l.ver_id = $1 ORDER BY c.cat_naturaleza, l.lin_nro`,
    [verId]
  );
  return rows;
}

async function nuevaRevision(eveCodigo, preparador, fechaCorte) {
  const { rows } = await db.query('CALL sp_nueva_revision_presupuesto($1, $2, $3, NULL)',
    [eveCodigo, preparador, fechaCorte]);
  return rows[0].p_ver_id;
}

// Solo prospera en BORRADOR: el trigger tg_rgn05_linea rechaza versiones validadas
async function actualizarLinea(verId, linNro, monto, descripcion) {
  const { rows } = await db.query(
    `UPDATE linea_presupuesto SET lin_monto_clp = $3, lin_descripcion = COALESCE($4, lin_descripcion)
      WHERE ver_id = $1 AND lin_nro = $2 RETURNING lin_nro`,
    [verId, linNro, monto, descripcion]
  );
  return rows[0] || null;
}

async function agregarLinea(verId, d) {
  const { rows } = await db.query(
    `INSERT INTO linea_presupuesto (ver_id, lin_nro, cat_id, lin_descripcion, lin_monto_clp)
     SELECT $1, COALESCE(MAX(lin_nro), 0) + 1, $2, $3, $4 FROM linea_presupuesto WHERE ver_id = $1
     RETURNING lin_nro`,
    [verId, d.cat_id, d.lin_descripcion, d.lin_monto_clp]
  );
  return rows[0];
}

// El CHECK ck_version_validacion exige validador distinto del preparador
async function validar(verId, validador) {
  const { rows } = await db.query(
    `UPDATE version_presupuesto
        SET ver_estado = 'VALIDADA', ver_validado_por = $2, ver_fecha_validacion = NOW()
      WHERE ver_id = $1 AND ver_estado = 'BORRADOR'
      RETURNING ver_id`,
    [verId, validador]
  );
  return rows[0] || null;
}

module.exports = { listarVersiones, obtenerVersion, lineas, nuevaRevision, actualizarLinea, agregarLinea, validar };
