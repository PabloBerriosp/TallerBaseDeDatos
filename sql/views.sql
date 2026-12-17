-- =====================================================================
--  Taller de Base de Datos 2-2026 · Hito 2
--  Vistas analíticas (Req. 5 y 6) — ejecutar después de schema.sql
--  psql -d <bd> -f sql/views.sql
--
--  Q1–Q4 materializan las consultas de álgebra relacional del Hito 1.
--  Los parámetros del álgebra (p, t, d1, d2) no se fijan en la vista:
--  el backend los aplica con WHERE parametrizado sobre la vista
--  (SELECT * FROM vw_... WHERE eve_codigo = $1).
--  Gracias al prefijado corporativo (FK = nombre de la PK referenciada),
--  todos los cruces se escriben con JOIN ... USING.
-- =====================================================================

SET search_path TO productora, public;

-- ---------------------------------------------------------------------
-- Q1 · Gastos fuera del canal de compras
-- AR: π id_gasto,descripcion,monto (σ VALIDADO (GASTO) ⋈ π id_gasto (σ VINCULADO ∧ fuente∈{RINDE_GASTOS,TARJETA} (REGISTRO_ORIGEN)))
-- El GROUP BY colapsa los documentos repetidos: cada gasto aparece una vez.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_q1_gasto_fuera_compras AS
SELECT eve_codigo,
       eve_nombre,
       gas_id,
       gas_descripcion,
       gas_monto_clp,
       STRING_AGG(DISTINCT reg_fuente, ', ' ORDER BY reg_fuente) AS fuentes,
       COUNT(reg_id)                                            AS documentos
  FROM gasto
 INNER JOIN registro_origen USING (gas_id, eve_codigo)
 INNER JOIN evento          USING (eve_codigo)
 WHERE gas_estado = 'VALIDADO'
   AND reg_estado = 'VINCULADO'
   AND reg_fuente IN ('RINDE_GASTOS', 'TARJETA')
 GROUP BY eve_codigo, eve_nombre, gas_id, gas_descripcion, gas_monto_clp;

-- ---------------------------------------------------------------------
-- Q2 · Gastos validados sin ningún pago (diferencia relacional)
-- AR: π id_gasto (G) − π id_gasto (PAGO_GASTO)  →  LEFT JOIN + IS NULL
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_q2_gasto_sin_pago AS
SELECT eve_codigo,
       eve_nombre,
       gas_id,
       con_nombre,
       gas_descripcion,
       gas_fecha_incurrido,
       gas_monto_clp
  FROM gasto
 INNER JOIN evento      USING (eve_codigo)
 INNER JOIN contraparte USING (con_id)
  LEFT JOIN pago_gasto  USING (gas_id)
 WHERE gas_estado = 'VALIDADO'
   AND pag_id IS NULL;

-- ---------------------------------------------------------------------
-- Q3 · Honorarios validados en conciertos de estadio
-- AR: theta joins EVENTO ⋈ RECINTO(ESTADIO) ⋈ GASTO(HONORARIOS) ⋈ PERSONA_NATURAL
-- El intervalo [d1,d2) se aplica sobre eve_fecha_show desde el backend.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_q3_honorarios_estadio AS
SELECT eve_codigo,
       eve_nombre,
       eve_fecha_show,
       rec_nombre,
       con_id,
       pna_nombres,
       pna_apellidos,
       gas_referencia_contrato,
       gas_monto_clp
  FROM gasto
 INNER JOIN evento          USING (eve_codigo)
 INNER JOIN recinto         USING (rec_id)
 INNER JOIN persona_natural USING (con_id)
 WHERE rec_tipo   = 'ESTADIO'
   AND gas_tipo   = 'HONORARIOS'
   AND gas_estado = 'VALIDADO';

-- ---------------------------------------------------------------------
-- Q4 · División relacional: contrapartes con gasto validado en TODOS los
-- eventos cerrados de un mismo tipo de show.  R ÷ S
-- Patrón de doble negación: no existe un evento del conjunto S en que la
-- contraparte no tenga gasto validado.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_q4_contraparte_todos_eventos AS
SELECT t.eve_tipo_show,
       c.con_id,
       c.con_nombre,
       c.con_tipo
  FROM contraparte c
 CROSS JOIN (SELECT DISTINCT eve_tipo_show
               FROM evento
              WHERE eve_estado = 'CERRADO' AND eve_activo) t
 WHERE c.con_activo
   AND NOT EXISTS (
        SELECT 1
          FROM evento e
         WHERE e.eve_estado = 'CERRADO'
           AND e.eve_activo
           AND e.eve_tipo_show = t.eve_tipo_show
           AND NOT EXISTS (
                SELECT 1
                  FROM gasto g
                 WHERE g.con_id     = c.con_id
                   AND g.eve_codigo = e.eve_codigo
                   AND g.gas_estado = 'VALIDADO'));

-- Q4 (variante de conteo estricto con HAVING COUNT), útil para verificar la
-- vista anterior y para mostrar la cobertura parcial de cada contraparte.
-- El HAVING deja fuera las coberturas parciales de un solo evento, pero conserva
-- siempre las completas: si el tipo de show tiene un único evento cerrado, una
-- contraparte con gasto en él cubre todo el divisor. Así, las filas con
-- cubre_todos = TRUE son exactamente las de vw_q4_contraparte_todos_eventos.
CREATE OR REPLACE VIEW vw_q4_cobertura_contraparte AS
WITH s AS (                       -- conjunto divisor por tipo de show
    SELECT eve_tipo_show, COUNT(*) AS total_eventos
      FROM evento
     WHERE eve_estado = 'CERRADO' AND eve_activo
     GROUP BY eve_tipo_show
)
SELECT eve_tipo_show,
       con_id,
       con_nombre,
       COUNT(DISTINCT eve_codigo) AS eventos_con_gasto,
       s.total_eventos,
       COUNT(DISTINCT eve_codigo) = s.total_eventos AS cubre_todos
  FROM gasto
 INNER JOIN evento      USING (eve_codigo)
 INNER JOIN contraparte USING (con_id)
 INNER JOIN s           USING (eve_tipo_show)
 WHERE gas_estado = 'VALIDADO'
   AND eve_estado = 'CERRADO'
   AND eve_activo
   AND con_activo
 GROUP BY eve_tipo_show, con_id, con_nombre, s.total_eventos
HAVING COUNT(DISTINCT eve_codigo) >= 2
    OR COUNT(DISTINCT eve_codigo) = s.total_eventos;

-- Q4 con los parámetros completos del Hito 1 (t, d1, d2). Una vista no
-- recibe parámetros, por eso se encapsula en una función SQL.
-- Si S es vacío no devuelve filas ("sin eventos comparables").
CREATE OR REPLACE FUNCTION fn_q4_contrapartes_todos(p_tipo VARCHAR, p_d1 DATE, p_d2 DATE)
RETURNS TABLE (con_id INTEGER, con_nombre VARCHAR) AS $$
    SELECT c.con_id, c.con_nombre
      FROM contraparte c
     WHERE c.con_activo
       AND EXISTS (SELECT 1 FROM evento
                    WHERE eve_estado = 'CERRADO' AND eve_activo AND eve_tipo_show = p_tipo
                      AND eve_fecha_show >= p_d1 AND eve_fecha_show < p_d2)
       AND NOT EXISTS (
            SELECT 1 FROM evento e
             WHERE e.eve_estado = 'CERRADO' AND e.eve_activo AND e.eve_tipo_show = p_tipo
               AND e.eve_fecha_show >= p_d1 AND e.eve_fecha_show < p_d2
               AND NOT EXISTS (SELECT 1 FROM gasto g
                                WHERE g.con_id = c.con_id
                                  AND g.eve_codigo = e.eve_codigo
                                  AND g.gas_estado = 'VALIDADO'))
     ORDER BY c.con_nombre;
$$ LANGUAGE sql STABLE;

-- ---------------------------------------------------------------------
-- KPI 1 · Desviación del costo incurrido respecto del presupuesto original
-- 100 × (costo incurrido − presupuesto original de costos) / presupuesto original
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_kpi1_desviacion_costo AS
WITH version_original AS (
    SELECT eve_codigo, ver_id
      FROM version_presupuesto
     WHERE ver_numero = 1 AND ver_estado = 'VALIDADA'
),
version_vigente AS (
    SELECT DISTINCT ON (eve_codigo) eve_codigo, ver_id, ver_numero
      FROM version_presupuesto
     WHERE ver_estado = 'VALIDADA'
     ORDER BY eve_codigo, ver_numero DESC
),
costo_original AS (
    SELECT eve_codigo, SUM(lin_monto_clp) AS presupuesto_original
      FROM version_original
     INNER JOIN linea_presupuesto USING (ver_id)
     INNER JOIN categoria         USING (cat_id)
     WHERE cat_naturaleza = 'COSTO'
     GROUP BY eve_codigo
),
costo_revisado AS (
    SELECT eve_codigo, ver_numero, SUM(lin_monto_clp) AS estimacion_revisada
      FROM version_vigente
     INNER JOIN linea_presupuesto USING (ver_id)
     INNER JOIN categoria         USING (cat_id)
     WHERE cat_naturaleza = 'COSTO'
     GROUP BY eve_codigo, ver_numero
),
incurrido AS (
    SELECT eve_codigo, SUM(gas_monto_clp) AS costo_incurrido
      FROM gasto
     WHERE gas_estado = 'VALIDADO'
     GROUP BY eve_codigo
)
SELECT eve_codigo,
       eve_nombre,
       eve_fecha_show,
       eve_estado,
       COALESCE(presupuesto_original, 0)                AS presupuesto_original,
       ver_numero                                       AS version_vigente,
       estimacion_revisada,
       COALESCE(costo_incurrido, 0)                     AS costo_incurrido,
       CASE WHEN COALESCE(presupuesto_original, 0) = 0 THEN NULL      -- "sin base"
            ELSE ROUND(100.0 * (COALESCE(costo_incurrido, 0) - presupuesto_original)
                       / presupuesto_original, 2)
       END                                              AS desviacion_pct,
       CASE WHEN COALESCE(presupuesto_original, 0) = 0 THEN 'SIN BASE'
            WHEN eve_estado <> 'CERRADO' THEN 'PROVISIONAL'
            WHEN 100.0 * (COALESCE(costo_incurrido, 0) - presupuesto_original)
                 / presupuesto_original > 5 THEN 'ALERTA'
            ELSE 'OK'
       END                                              AS semaforo
  FROM evento
  LEFT JOIN costo_original USING (eve_codigo)
  LEFT JOIN costo_revisado USING (eve_codigo)
  LEFT JOIN incurrido      USING (eve_codigo)
 WHERE eve_activo;

-- ---------------------------------------------------------------------
-- RGN10 · Categorías con sobrecosto (> 5 % sobre la línea base) — usa HAVING
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_alerta_sobrecosto_categoria AS
WITH linea_original AS (
    SELECT eve_codigo, cat_id, SUM(lin_monto_clp) AS presupuesto_original
      FROM version_presupuesto
     INNER JOIN linea_presupuesto USING (ver_id)
     WHERE ver_numero = 1 AND ver_estado = 'VALIDADA'
     GROUP BY eve_codigo, cat_id
)
SELECT eve_codigo,
       eve_nombre,
       eve_fecha_show,
       cat_codigo,
       cat_nombre,
       presupuesto_original,
       SUM(gas_monto_clp)                                         AS costo_incurrido,
       SUM(gas_monto_clp) - presupuesto_original                   AS sobrecosto_clp,
       ROUND(100.0 * (SUM(gas_monto_clp) - presupuesto_original)
             / presupuesto_original, 2)                            AS sobrecosto_pct
  FROM gasto
 INNER JOIN evento         USING (eve_codigo)
 INNER JOIN categoria      USING (cat_id)
 INNER JOIN linea_original USING (eve_codigo, cat_id)
 WHERE gas_estado = 'VALIDADO'
 GROUP BY eve_codigo, eve_nombre, eve_fecha_show, cat_codigo, cat_nombre, presupuesto_original
HAVING SUM(gas_monto_clp) > 1.05 * presupuesto_original;

-- ---------------------------------------------------------------------
-- KPI 2 · Cobertura documental del gasto validado
-- Gastos VALIDADO con ≥1 origen VINCULADO del mismo evento y revisor ≠ preparador
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_kpi2_cobertura_documental AS
SELECT eve_codigo,
       eve_nombre,
       eve_fecha_show,
       COUNT(gas_id)                                          AS gastos_validados,
       COUNT(gas_id) FILTER (WHERE trazable)                  AS gastos_trazables,
       CASE WHEN COUNT(gas_id) = 0 THEN NULL
            ELSE ROUND(100.0 * COUNT(gas_id) FILTER (WHERE trazable) / COUNT(gas_id), 1)
       END                                                    AS cobertura_pct
  FROM evento
  LEFT JOIN (
        SELECT gas_id,
               eve_codigo,
               gas_revisado_por <> gas_preparado_por
               AND EXISTS (SELECT 1 FROM registro_origen r
                            WHERE r.gas_id = g.gas_id
                              AND r.eve_codigo = g.eve_codigo
                              AND r.reg_estado = 'VINCULADO') AS trazable
          FROM gasto g
         WHERE gas_estado = 'VALIDADO') gv USING (eve_codigo)
 WHERE eve_activo
 GROUP BY eve_codigo, eve_nombre, eve_fecha_show;

-- ---------------------------------------------------------------------
-- Seguimiento económico (T10): ingreso económico, costo y resultado.
-- Ticketing: liquidación final si existe; si no, último corte acumulado
-- (nunca se suman cortes sucesivos). Adelantos y saldos son caja, no ingreso.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_resultado_economico AS
WITH ultimo_corte AS (
    SELECT DISTINCT ON (eve_codigo, con_id)
           eve_codigo, con_id, cor_neto_estimado_acumulado_clp
      FROM corte_venta
     ORDER BY eve_codigo, con_id, cor_instante DESC
),
ticketing AS (
    SELECT eve_codigo,
           SUM(COALESCE(liq_neto_final_clp, cor_neto_estimado_acumulado_clp)) AS ticketing_neto,
           BOOL_AND(liq_id IS NOT NULL)                                       AS todo_liquidado
      FROM ultimo_corte
      LEFT JOIN liquidacion USING (eve_codigo, con_id)
     GROUP BY eve_codigo
),
otros AS (
    SELECT eve_codigo, SUM(ing_monto_reconocido_clp) AS otros_ingresos
      FROM ingreso WHERE ing_estado = 'VALIDADO'
     GROUP BY eve_codigo
),
costos AS (
    SELECT eve_codigo, SUM(gas_monto_clp) AS costo_incurrido
      FROM gasto WHERE gas_estado = 'VALIDADO'
     GROUP BY eve_codigo
)
SELECT eve_codigo,
       eve_nombre,
       eve_tipo_show,
       eve_fecha_show,
       rec_nombre,
       COALESCE(ticketing_neto, 0)                                  AS ticketing_neto,
       COALESCE(otros_ingresos, 0)                                  AS otros_ingresos,
       COALESCE(ticketing_neto, 0) + COALESCE(otros_ingresos, 0)    AS ingreso_economico,
       COALESCE(costo_incurrido, 0)                                 AS costo_incurrido,
       COALESCE(ticketing_neto, 0) + COALESCE(otros_ingresos, 0)
         - COALESCE(costo_incurrido, 0)                             AS resultado_economico,
       CASE WHEN eve_estado = 'CERRADO' AND COALESCE(todo_liquidado, FALSE)
            THEN 'FINAL' ELSE 'PROVISIONAL' END                     AS condicion
  FROM evento
 INNER JOIN recinto   USING (rec_id)
  LEFT JOIN ticketing USING (eve_codigo)
  LEFT JOIN otros     USING (eve_codigo)
  LEFT JOIN costos    USING (eve_codigo)
 WHERE eve_activo;
