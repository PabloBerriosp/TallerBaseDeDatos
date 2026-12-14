// Modelo (Repository) de GASTO y de sus PAGOS.
// Un gasto es información financiera: no se borra; se anula (operación U)
// conservando el motivo, tal como define la matriz CRUD del Hito 1.
const db = require('../config/db');

async function listar({ eve_codigo = null, estado = null } = {}) {
  const { rows } = await db.query(
    `SELECT g.gas_id, g.eve_codigo, e.eve_nombre, c.con_nombre, cat.cat_codigo, cat.cat_nombre,
            g.gas_fecha_incurrido, g.gas_tipo, g.gas_descripcion, g.gas_monto_clp, g.gas_estado,
            g.gas_preparado_por, g.gas_revisado_por,
            COALESCE(p.pagado, 0)                   AS pagado_clp,
            g.gas_monto_clp - COALESCE(p.pagado, 0) AS saldo_clp
       FROM gasto g
      INNER JOIN evento      e   USING (eve_codigo)
      INNER JOIN contraparte c   USING (con_id)
      INNER JOIN categoria   cat USING (cat_id)
       LEFT JOIN (SELECT gas_id, SUM(pag_monto_clp) AS pagado
                    FROM pago_gasto GROUP BY gas_id) p USING (gas_id)
      WHERE ($1::varchar IS NULL OR g.eve_codigo = $1)
        AND ($2::varchar IS NULL OR g.gas_estado = $2)
      ORDER BY g.gas_fecha_incurrido DESC, g.gas_id DESC`,
    [eve_codigo, estado]
  );
  return rows;
}

async function obtener(id) {
  const { rows } = await db.query(
    `SELECT g.*, e.eve_nombre, c.con_nombre, cat.cat_codigo, cat.cat_nombre
       FROM gasto g
      INNER JOIN evento      e   USING (eve_codigo)
      INNER JOIN contraparte c   USING (con_id)
      INNER JOIN categoria   cat USING (cat_id)
      WHERE g.gas_id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function documentos(id) {
  const { rows } = await db.query(
    `SELECT reg_id, reg_fuente, reg_id_externo, reg_nro_linea, reg_referencia_documento,
            reg_fecha_documento, reg_monto_documentado_clp, reg_estado
       FROM registro_origen WHERE gas_id = $1 ORDER BY reg_fuente`,
    [id]
  );
  return rows;
}

async function pagos(id) {
  const { rows } = await db.query(
    `SELECT pag_id, pag_fecha, pag_monto_clp, pag_referencia, pag_registrado_por
       FROM pago_gasto WHERE gas_id = $1 ORDER BY pag_fecha, pag_id`,
    [id]
  );
  return rows;
}

// Historial de versiones registrado por el trigger tg_auditar_gasto (JSONB)
async function historial(id) {
  const { rows } = await db.query(
    `SELECT aud_instante, aud_operacion, aud_usuario,
            aud_antes->>'gas_estado' AS estado_antes, aud_despues->>'gas_estado' AS estado_despues,
            aud_antes->>'gas_monto_clp' AS monto_antes, aud_despues->>'gas_monto_clp' AS monto_despues,
            aud_despues->>'gas_revisado_por' AS revisado_por
       FROM auditoria_gasto WHERE gas_id = $1 ORDER BY aud_instante, aud_id`,
    [id]
  );
  return rows;
}

async function crear(d) {
  const { rows } = await db.query(
    `INSERT INTO gasto (eve_codigo, con_id, cat_id, gas_fecha_incurrido, gas_monto_clp, gas_tipo,
                        gas_referencia_contrato, gas_descripcion, gas_preparado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING gas_id`,
    [d.eve_codigo, d.con_id, d.cat_id, d.gas_fecha_incurrido, d.gas_monto_clp, d.gas_tipo,
      d.gas_referencia_contrato, d.gas_descripcion, d.gas_preparado_por]
  );
  return rows[0];
}

// Edición permitida solo mientras el gasto no está validado ni anulado.
async function actualizar(id, d) {
  const { rows } = await db.query(
    `UPDATE gasto
        SET con_id = $2, cat_id = $3, gas_fecha_incurrido = $4, gas_monto_clp = $5, gas_tipo = $6,
            gas_referencia_contrato = $7, gas_descripcion = $8
      WHERE gas_id = $1 AND gas_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING gas_id`,
    [id, d.con_id, d.cat_id, d.gas_fecha_incurrido, d.gas_monto_clp, d.gas_tipo,
      d.gas_referencia_contrato, d.gas_descripcion]
  );
  return rows[0] || null;
}

// RGN04: el CHECK ck_gasto_revision rechaza que el revisor sea el preparador.
async function validar(id, revisor) {
  const { rows } = await db.query(
    `UPDATE gasto
        SET gas_estado = 'VALIDADO', gas_revisado_por = $2, gas_fecha_revision = NOW()
      WHERE gas_id = $1 AND gas_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING gas_id`,
    [id, revisor]
  );
  return rows[0] || null;
}

async function anular(id, motivo, revisor) {
  const { rows } = await db.query(
    `UPDATE gasto
        SET gas_estado = 'ANULADO', gas_motivo_anulacion = $2,
            gas_revisado_por = COALESCE(gas_revisado_por, $3), gas_fecha_revision = COALESCE(gas_fecha_revision, NOW())
      WHERE gas_id = $1 AND gas_estado <> 'ANULADO'
        AND NOT EXISTS (SELECT 1 FROM pago_gasto WHERE gas_id = $1)
      RETURNING gas_id`,
    [id, motivo, revisor]
  );
  return rows[0] || null;
}

// RGN06: el procedimiento sp_registrar_pago bloquea el gasto (SELECT ... FOR UPDATE)
// y verifica estado y saldo en la misma transacción; el trigger tg_rgn06_pago
// repite la verificación como segunda barrera.
async function registrarPago(id, d) {
  const { rows } = await db.query(
    'CALL sp_registrar_pago($1, $2, $3, $4, $5, NULL)',
    [id, d.pag_fecha, d.pag_monto_clp, d.pag_referencia, d.pag_registrado_por]
  );
  return rows[0].p_pag_id;
}

module.exports = { historial, listar, obtener, documentos, pagos, crear, actualizar, validar, anular, registrarPago };
