-- =====================================================================
--  Taller de Base de Datos 2-2026 · Seguridad (clase 4B)
--  Trazabilidad RACI → permisos y principio de mínimo privilegio.
--
--  Cada carril del BPMN / responsable de la matriz RACI del Hito 1 recibe un
--  rol de grupo (NOLOGIN) con solo los permisos de sus tareas. Ningún rol
--  tiene DELETE ni TRUNCATE: el borrado de maestras es lógico (UPDATE) y la
--  información financiera se anula, no se elimina.
--
--  La aplicación web se conecta con productora_app, miembro de los roles
--  operativos (integra las pantallas de todas las áreas).
--
--  Ejecutar como dueño de la base, después de los demás scripts:
--    psql -d <bd> -v app_password='<clave>' -f sql/roles.sql
--  La clave nunca se escribe en el repositorio.
-- =====================================================================

\if :{?app_password}
\else
  \echo 'Falta -v app_password=...'
  \quit
\endif

SET search_path TO productora, public;

-- Limpieza para que el script sea re-ejecutable (los roles son del clúster)
\set ON_ERROR_STOP off
DROP OWNED BY productora_app, rol_administracion, rol_contabilidad, rol_tesoreria,
              rol_finanzas, rol_gerencia, rol_auditor_externo;
\set ON_ERROR_STOP on
DROP ROLE IF EXISTS productora_app;
DROP ROLE IF EXISTS rol_administracion;
DROP ROLE IF EXISTS rol_contabilidad;
DROP ROLE IF EXISTS rol_tesoreria;
DROP ROLE IF EXISTS rol_finanzas;
DROP ROLE IF EXISTS rol_gerencia;
DROP ROLE IF EXISTS rol_auditor_externo;

CREATE ROLE rol_administracion  NOLOGIN;  -- mantención de catálogos maestros (T01)
CREATE ROLE rol_contabilidad    NOLOGIN;  -- R en "probar conciliación": carga y concilia (T03–T06)
CREATE ROLE rol_tesoreria       NOLOGIN;  -- revisa, valida y paga (T08, T09, T11)
CREATE ROLE rol_finanzas        NOLOGIN;  -- A en reglas e importes: presupuesto, ingresos, cierre (T01, T10)
CREATE ROLE rol_gerencia        NOLOGIN;  -- sponsor: solo lee indicadores
CREATE ROLE rol_auditor_externo NOLOGIN;  -- revisión posterior de shows cerrados (RLS)

GRANT USAGE ON SCHEMA productora TO rol_administracion, rol_contabilidad, rol_tesoreria,
                                    rol_finanzas, rol_gerencia, rol_auditor_externo;

-- Lectura de tablas para los roles operativos (necesaria para cruzar FKs)
GRANT SELECT ON ALL TABLES IN SCHEMA productora
      TO rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA productora
      TO rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;

-- T01 · Catálogos maestros: alta y modificación (la baja es un UPDATE)
GRANT INSERT, UPDATE ON comuna, recinto, artista, categoria, contraparte, persona_natural,
                        organizacion, evento, evento_artista
      TO rol_administracion;

-- T03–T06 · Contabilidad carga documentos y prepara gastos
GRANT INSERT, UPDATE ON registro_origen, gasto TO rol_contabilidad;
GRANT EXECUTE ON PROCEDURE sp_conciliar_registro, sp_crear_gasto_desde_registro TO rol_contabilidad;

-- T08, T09, T11 · Tesorería solo cambia columnas de revisión del gasto
-- (permiso por columna) y registra pagos y movimientos de caja
GRANT UPDATE (gas_estado, gas_revisado_por, gas_fecha_revision, gas_motivo_anulacion) ON gasto TO rol_tesoreria;
GRANT UPDATE (reg_estado, reg_observacion, reg_revisado_por, gas_id) ON registro_origen TO rol_tesoreria;
GRANT INSERT ON pago_gasto, corte_venta, liquidacion, movimiento_ticketera TO rol_tesoreria;
GRANT EXECUTE ON PROCEDURE sp_registrar_pago, sp_conciliar_registro TO rol_tesoreria;

-- Presupuesto, ingresos y cierre · Finanzas
GRANT INSERT, UPDATE ON version_presupuesto, linea_presupuesto, ingreso, causa_desviacion_evento
      TO rol_finanzas;
GRANT UPDATE (eve_estado) ON evento TO rol_finanzas;
GRANT EXECUTE ON PROCEDURE sp_nueva_revision_presupuesto, sp_cerrar_evento TO rol_finanzas;

-- Gerencia (sponsor): solo indicadores, nunca tablas base
GRANT SELECT ON vw_q1_gasto_fuera_compras, vw_q2_gasto_sin_pago, vw_q3_honorarios_estadio,
                vw_q4_contraparte_todos_eventos, vw_q4_cobertura_contraparte,
                vw_kpi1_desviacion_costo, vw_alerta_sobrecosto_categoria,
                vw_kpi2_cobertura_documental, vw_resultado_economico
      TO rol_gerencia, rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;
GRANT EXECUTE ON FUNCTION fn_q4_contrapartes_todos(VARCHAR, DATE, DATE) TO rol_gerencia, rol_finanzas;

-- Auditor externo: gastos y su historial, filtrados por RLS (abajo)
GRANT SELECT ON gasto, auditoria_gasto, evento TO rol_auditor_externo;
GRANT SELECT ON auditoria_gasto TO rol_gerencia;

-- Nadie escribe directamente en la auditoría: solo el trigger (SECURITY DEFINER)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON auditoria_gasto
       FROM rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;
-- Sin borrado físico para ningún rol
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA productora
       FROM rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;

-- ---------------------------------------------------------------------
-- Row-Level Security (clase 4B): el auditor externo solo ve gastos de
-- shows CERRADOS; los roles operativos ven todo. El dueño de las tablas
-- (y por lo tanto las vistas) no queda sujeto a la política.
-- ---------------------------------------------------------------------
ALTER TABLE gasto ENABLE ROW LEVEL SECURITY;

CREATE POLICY pol_gasto_operacion ON gasto
    FOR ALL TO rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas
    USING (true) WITH CHECK (true);

CREATE POLICY pol_gasto_auditor ON gasto
    FOR SELECT TO rol_auditor_externo
    USING (EXISTS (SELECT 1 FROM evento e
                    WHERE e.eve_codigo = gasto.eve_codigo
                      AND e.eve_estado = 'CERRADO'));

-- ---------------------------------------------------------------------
-- Usuario de conexión de la aplicación
-- ---------------------------------------------------------------------
CREATE ROLE productora_app LOGIN PASSWORD :'app_password';
GRANT rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas TO productora_app;
ALTER ROLE productora_app SET search_path = productora, public;
