-- ============================================================================
-- SEGURIDAD, ROLES Y CONTROL DE ACCESO (MATRIZ RACI → MÍNIMO PRIVILEGIO)
-- ============================================================================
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
-- Implementa el modelo de seguridad en PostgreSQL alineado con los carriles
-- del flujo BPMN y la matriz RACI del Hito 1:
--
-- 1. Roles de grupo (NOLOGIN): Representan áreas funcionales. Ningún rol tiene
--    permisos DELETE ni TRUNCATE (las bajas son lógicas vía UPDATE y los gastos
--    se anulan conservando trazabilidad).
-- 2. Permisos granulares por columna: Tesorería y Finanzas solo pueden modificar
--    las columnas específicas bajo su responsabilidad (ej. validación o estado).
-- 3. Protección de auditoría: Nadie escribe directamente en `auditoria_gasto`;
--    solo el trigger con `SECURITY DEFINER` puede insertar registros allí.
-- 4. Row-Level Security (RLS): Restringe al auditor externo para que solo
--    pueda consultar gastos pertenecientes a eventos ya 'CERRADOS'.
-- 5. Usuario de aplicación (`productora_app`): Rol con LOGIN que hereda los
--    roles operativos para que la aplicación web atienda todas las pantallas.
--
-- Ejecución recomendada (como propietario/superusuario de la BD):
--  Ejecutar como dueño de la base, después de los demás scripts:
--   psql -d <bd> -v app_password='<clave_segura>' -f sql/roles.sql
--  La clave nunca se escribe en el repositorio.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. VALIDACIÓN DE PARÁMETROS DE ENTRADA (CLI psql)
-- ----------------------------------------------------------------------------
-- Verifica que se haya pasado la variable `app_password` por línea de comandos;
-- si falta, aborta inmediatamente la ejecución del script.
\if :{?app_password}
\else
  \echo 'Falta -v app_password=...'
  \quit
\endif

SET search_path TO productora, public;

-- ----------------------------------------------------------------------------
-- 2. LIMPIEZA PREVIA (IDEMPOTENCIA DEL SCRIPT)
-- ----------------------------------------------------------------------------
-- Los roles en PostgreSQL son objetos globales a nivel de clúster (instancia).
-- Se desactiva temporalmente ON_ERROR_STOP para que `DROP OWNED` no falle si es
-- la primera vez que se ejecuta el script en un servidor limpio.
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

-- ----------------------------------------------------------------------------
-- 3. CREACIÓN DE ROLES DE GRUPO (SIN CAPACIDAD DE LOGIN DIRECTO)
-- ----------------------------------------------------------------------------
CREATE ROLE rol_administracion  NOLOGIN;  -- Mantención de catálogos maestros (Tarea T01)
CREATE ROLE rol_contabilidad    NOLOGIN;  -- Responsable (R) de carga documental y conciliación (Tareas T03–T06)
CREATE ROLE rol_tesoreria       NOLOGIN;  -- Revisa/valida gastos, gestiona pagos y movimientos de caja (T08, T09, T11)
CREATE ROLE rol_finanzas        NOLOGIN;  -- Aprobador (A) de presupuestos, ingresos y cierre de eventos (T01, T10)
CREATE ROLE rol_gerencia        NOLOGIN;  -- Sponsor ejecutivo: acceso exclusivo de lectura a vistas KPI/reportes
CREATE ROLE rol_auditor_externo NOLOGIN;  -- Fiscalización posterior: lectura filtrada por RLS solo en shows cerrados

-- Permite a todos los roles localizar objetos dentro del esquema `productora`
GRANT USAGE ON SCHEMA productora TO rol_administracion, rol_contabilidad, rol_tesoreria,
                                    rol_finanzas, rol_gerencia, rol_auditor_externo;

-- ----------------------------------------------------------------------------
-- 4. PERMISOS BASE DE LECTURA PARA ROLES OPERATIVOS
-- ----------------------------------------------------------------------------
-- Necesarios para poblar selectores desplegables (dropdowns) y resolver claves foráneas
GRANT SELECT ON ALL TABLES IN SCHEMA productora
      TO rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;

-- Permite obtener el siguiente valor de columnas SERIAL / IDENTITY al insertar
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA productora
      TO rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;

-- ----------------------------------------------------------------------------
-- 5. ASIGNACIÓN DE PRIVILEGIOS POR ÁREA / CARRIL BPMN
-- ----------------------------------------------------------------------------

-- [Administración · T01] Alta y modificación de entidades maestras (baja lógica es UPDATE)
GRANT INSERT, UPDATE ON comuna, recinto, artista, categoria, contraparte, persona_natural,
                        organizacion, evento, evento_artista
      TO rol_administracion;

-- [Contabilidad · T03–T06] Ingesta de documentos de origen y preparación de gastos
GRANT INSERT, UPDATE ON registro_origen, gasto TO rol_contabilidad;
GRANT EXECUTE ON PROCEDURE sp_conciliar_registro, sp_crear_gasto_desde_registro TO rol_contabilidad;

-- [Tesorería · T08, T09, T11] Privilegios a nivel de columna (Column-Level Security):
-- No puede alterar montos ni descripciones originales del gasto, solo sus campos de revisión/anulación
GRANT UPDATE (gas_estado, gas_revisado_por, gas_fecha_revision, gas_motivo_anulacion) ON gasto TO rol_tesoreria;
GRANT UPDATE (reg_estado, reg_observacion, reg_revisado_por, gas_id) ON registro_origen TO rol_tesoreria;
GRANT INSERT ON pago_gasto, corte_venta, liquidacion, movimiento_ticketera TO rol_tesoreria;
GRANT EXECUTE ON PROCEDURE sp_registrar_pago, sp_conciliar_registro TO rol_tesoreria;

-- [Finanzas · Presupuestos, Ingresos y Cierre T10]
GRANT INSERT, UPDATE ON version_presupuesto, linea_presupuesto, ingreso, causa_desviacion_evento
      TO rol_finanzas;
-- Solo puede modificar el estado del evento (ej. transición a CERRADO), no su recinto ni fecha
GRANT UPDATE (eve_estado) ON evento TO rol_finanzas;
GRANT EXECUTE ON PROCEDURE sp_nueva_revision_presupuesto, sp_cerrar_evento TO rol_finanzas;

-- [Gerencia] Acceso exclusivo a vistas analíticas consolidados (nunca modifica datos)
GRANT SELECT ON vw_q1_gasto_fuera_compras, vw_q2_gasto_sin_pago, vw_q3_honorarios_estadio,
                vw_q4_contraparte_todos_eventos, vw_q4_cobertura_contraparte,
                vw_kpi1_desviacion_costo, vw_alerta_sobrecosto_categoria,
                vw_kpi2_cobertura_documental, vw_resultado_economico
      TO rol_gerencia, rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;
GRANT EXECUTE ON FUNCTION fn_q4_contrapartes_todos(VARCHAR, DATE, DATE) TO rol_gerencia, rol_finanzas;

-- [Auditor Externo y Gerencia] Acceso de lectura a pistas de auditoría
GRANT SELECT ON gasto, auditoria_gasto, evento TO rol_auditor_externo;
GRANT SELECT ON auditoria_gasto TO rol_gerencia;

-- ----------------------------------------------------------------------------
-- 6. RESTRICCIONES EXPLÍCITAS DE INMUTABILIDAD Y AUDITORÍA
-- ----------------------------------------------------------------------------
-- Ningún rol operativo puede alterar manualmente el log de auditoría;
-- solo el trigger con privilegios SECURITY DEFINER tiene permiso de escritura.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON auditoria_gasto
       FROM rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;

-- Prohíbe la eliminación física de filas o vaciado de tablas en todo el esquema
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA productora
       FROM rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas;

-- ----------------------------------------------------------------------------
-- 7. SEGURIDAD A NIVEL DE FILA (ROW-LEVEL SECURITY / RLS) EN TABLA `gasto`
-- ----------------------------------------------------------------------------
-- Activa RLS para filtrar qué filas de `gasto` puede ver cada rol:
-- - Los roles operativos internos ven todos los registros sin restricción.
-- - El auditor externo solo puede leer gastos asociados a eventos cuyo estado
--   sea 'CERRADO' (los eventos en curso o planificados permanecen ocultos).
-- Nota: El dueño (owner) de la tabla y las vistas analíticas no se ven afectados.
ALTER TABLE gasto ENABLE ROW LEVEL SECURITY;

CREATE POLICY pol_gasto_operacion ON gasto
    FOR ALL TO rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas
    USING (true) WITH CHECK (true);

CREATE POLICY pol_gasto_auditor ON gasto
    FOR SELECT TO rol_auditor_externo
    USING (EXISTS (
      SELECT 1
        FROM evento e
       WHERE e.eve_codigo = gasto.eve_codigo
         AND e.eve_estado = 'CERRADO'
    ));

-- ----------------------------------------------------------------------------
-- 8. USUARIO DE CONEXIÓN PARA LA APLICACIÓN WEB (NODE.JS / EXPRESS)
-- ----------------------------------------------------------------------------
-- Crea el rol con capacidad de autenticación (LOGIN) usando la contraseña inyectada
-- y le hereda los permisos de los cuatro roles operativos del negocio.
CREATE ROLE productora_app LOGIN PASSWORD :'app_password';
GRANT rol_administracion, rol_contabilidad, rol_tesoreria, rol_finanzas TO productora_app;

-- Fija el esquema por defecto para cada sesión abierta desde el pool de conexión
ALTER ROLE productora_app SET search_path = productora, public;