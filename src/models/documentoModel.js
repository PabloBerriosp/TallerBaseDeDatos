// Modelo (Repository) de REGISTRO_ORIGEN: carga y conciliación de documentos
// (tareas T03, T04, T06 y T11 del BPMN). La conciliación y la creación de gastos
// desde un documento se delegan a procedimientos almacenados.
const db = require('../config/db');

async function listar({ eve_codigo = null, estado = null } = {}) {
  const { rows } = await db.query(
    `SELECT r.reg_id, r.reg_fuente, r.reg_id_externo, r.reg_nro_linea, r.reg_codigo_recibido,
            r.eve_codigo, e.eve_nombre, r.reg_fecha_documento, r.reg_monto_documentado_clp,
            r.reg_referencia_documento, r.reg_estado, r.reg_observacion, r.gas_id, g.gas_descripcion
       FROM registro_origen r
       LEFT JOIN evento e USING (eve_codigo)
       LEFT JOIN gasto  g USING (gas_id)
      WHERE ($1::varchar IS NULL OR r.eve_codigo = $1)
        AND ($2::varchar IS NULL OR r.reg_estado = $2)
      ORDER BY CASE r.reg_estado WHEN 'PENDIENTE' THEN 0 WHEN 'OBSERVADO' THEN 1 ELSE 2 END,
               r.reg_fecha_documento DESC, r.reg_id DESC`,
    [eve_codigo, estado]
  );
  return rows;
}

async function obtener(id) {
  const { rows } = await db.query(
    `SELECT r.*, e.eve_nombre, g.gas_descripcion, g.gas_monto_clp, g.gas_estado
       FROM registro_origen r
       LEFT JOIN evento e USING (eve_codigo)
       LEFT JOIN gasto  g USING (gas_id)
      WHERE r.reg_id = $1`,
    [id]
  );
  return rows[0] || null;
}

// El trigger tg_rgn01_registro resuelve reg_codigo_recibido → eve_codigo o
// marca el documento como OBSERVADO con PROYECTO_INVALIDO.
async function cargar(d) {
  const { rows } = await db.query(
    `INSERT INTO registro_origen (reg_fuente, reg_id_externo, reg_nro_linea, reg_codigo_recibido,
                                  reg_fecha_documento, reg_monto_documentado_clp,
                                  reg_referencia_documento, reg_cargado_por, reg_metadata)
     VALUES ($1, UPPER($2), $3, $4, $5, $6, $7, $8, $9::jsonb)
     RETURNING reg_id, reg_estado`,
    [d.reg_fuente, d.reg_id_externo, d.reg_nro_linea, d.reg_codigo_recibido, d.reg_fecha_documento,
      d.reg_monto_documentado_clp, d.reg_referencia_documento, d.reg_cargado_por, d.reg_metadata]
  );
  return rows[0];
}

// Gastos candidatos para conciliar: mismo evento, no anulados
async function gastosCandidatos(eveCodigo) {
  const { rows } = await db.query(
    `SELECT gas_id AS value,
            TO_CHAR(gas_fecha_incurrido, 'YYYY-MM-DD') || ' · ' || gas_descripcion
              || ' · $' || TO_CHAR(gas_monto_clp, 'FM999G999G999G999') || ' (' || gas_estado || ')' AS label
       FROM gasto
      WHERE eve_codigo = $1 AND gas_estado <> 'ANULADO'
      ORDER BY gas_fecha_incurrido DESC`,
    [eveCodigo]
  );
  return rows;
}

async function conciliar(regId, gasId, revisor) {
  const { rows } = await db.query('CALL sp_conciliar_registro($1, $2, $3, NULL)', [regId, gasId, revisor]);
  return rows[0].p_resultado;
}

async function crearGasto(regId, d) {
  const { rows } = await db.query(
    'CALL sp_crear_gasto_desde_registro($1, $2, $3, $4, $5, $6, $7, NULL)',
    [regId, d.con_id, d.cat_id, d.gas_tipo, d.gas_referencia_contrato, d.gas_descripcion, d.gas_preparado_por]
  );
  return rows[0].p_gas_id;
}

// Rechazar vínculo / dejar pendiente con observación (RGN01, RGN03)
async function observar(regId, motivo, revisor) {
  const { rows } = await db.query(
    `UPDATE registro_origen
        SET reg_estado = 'OBSERVADO', reg_observacion = $2, reg_revisado_por = $3
      WHERE reg_id = $1 AND reg_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING reg_id`,
    [regId, motivo, revisor]
  );
  return rows[0] || null;
}

// Documento repetido de un gasto ya acreditado (copia): se descarta sin borrarlo
async function descartar(regId, motivo, revisor) {
  const { rows } = await db.query(
    `UPDATE registro_origen
        SET reg_estado = 'DESCARTADO', reg_observacion = $2, reg_revisado_por = $3
      WHERE reg_id = $1 AND reg_estado IN ('PENDIENTE', 'OBSERVADO')
      RETURNING reg_id`,
    [regId, motivo, revisor]
  );
  return rows[0] || null;
}

// Corregir el proyecto de un documento observado (vuelve a PENDIENTE)
async function asignarEvento(regId, eveCodigo) {
  const { rows } = await db.query(
    `UPDATE registro_origen
        SET eve_codigo = $2, reg_estado = 'PENDIENTE', reg_observacion = NULL
      WHERE reg_id = $1 AND reg_estado = 'OBSERVADO' AND gas_id IS NULL
      RETURNING reg_id`,
    [regId, eveCodigo]
  );
  return rows[0] || null;
}

module.exports = { listar, obtener, cargar, gastosCandidatos, conciliar, crearGasto, observar, descartar, asignarEvento };
