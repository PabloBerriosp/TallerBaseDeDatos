-- =====================================================================
--  Taller de Base de Datos 2-2026 · Hito 2
--  Sistema de consolidación y seguimiento económico de eventos masivos
--  Script estructural (DDL) — PostgreSQL 14+
--
--  Convenciones:
--   * Cada tabla usa un prefijo corporativo de 3 letras en todas sus
--     columnas propias (rec_, art_, eve_, ...).
--   * Una FK conserva el nombre de la PK que referencia (p. ej. gasto.eve_codigo
--     → evento.eve_codigo). Así los cruces pueden escribirse con JOIN ... USING.
--   * No se usa ON DELETE CASCADE: todas las FK son RESTRICT (por defecto
--     NO ACTION). Las tablas maestras usan borrado lógico (xxx_activo /
--     xxx_fecha_baja).
--   * Importes en CLP como NUMERIC(14,0): exactos, sin decimales (clase 4B).
--   * Claves (clase 4B, "regla de oro"): BIGINT IDENTITY en maestras y
--     catálogos; UUID (gen_random_uuid) en las tablas transaccionales del
--     proceso (gasto, registro_origen, pago_gasto, ingreso, ticketing).
--   * Modelo normalizado hasta FNBC (clase 4): la comuna determina la ciudad,
--     por eso vive en su propia tabla COMUNA.
--
--  Ejecución:  psql -d <bd> -f sql/schema.sql
--  El script es re-ejecutable: elimina el esquema "productora" completo
--  (DROP SCHEMA ... CASCADE elimina objetos del esquema, no es una regla de FK).
-- =====================================================================

SET client_min_messages = warning;
DROP SCHEMA IF EXISTS productora CASCADE;
CREATE SCHEMA productora;
-- Extensiones en el esquema public: pgcrypto (UUID, clase 4B) y btree_gist
-- (permite combinar = y && en una restricción EXCLUDE).
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
SET search_path TO productora, public;

-- ---------------------------------------------------------------------
-- 1. Catálogos maestros
-- ---------------------------------------------------------------------

-- FNBC (clase 4): en RECINTO(calle, comuna, ciudad) la dependencia
-- comuna → ciudad tiene un determinante que no es superllave. Se descompone:
-- COMUNA(com_id, com_nombre, com_ciudad) y RECINTO(..., com_id).
CREATE TABLE comuna (
    com_id      BIGINT       GENERATED ALWAYS AS IDENTITY,
    com_nombre  VARCHAR(60)  NOT NULL,
    com_ciudad  VARCHAR(60)  NOT NULL,
    CONSTRAINT pk_comuna PRIMARY KEY (com_id),
    CONSTRAINT uq_comuna_nombre UNIQUE (com_nombre)
);

CREATE TABLE recinto (
    rec_id          BIGINT       GENERATED ALWAYS AS IDENTITY,
    com_id          BIGINT       NOT NULL,
    rec_nombre      VARCHAR(120) NOT NULL,
    rec_tipo        VARCHAR(20)  NOT NULL,
    rec_calle       VARCHAR(120) NOT NULL,
    rec_numero      VARCHAR(10),                      -- NULL = sin número (S/N)
    rec_capacidad   INTEGER      NOT NULL,
    rec_activo      BOOLEAN      NOT NULL DEFAULT TRUE,
    rec_fecha_baja  TIMESTAMPTZ,
    CONSTRAINT pk_recinto PRIMARY KEY (rec_id),
    CONSTRAINT uq_recinto_nombre_comuna UNIQUE (rec_nombre, com_id),
    CONSTRAINT fk_recinto_comuna FOREIGN KEY (com_id) REFERENCES comuna (com_id),
    CONSTRAINT ck_recinto_tipo CHECK (rec_tipo IN ('TEATRO','CENTRO_EVENTOS','ESTADIO','PARQUE','ARENA')),
    CONSTRAINT ck_recinto_capacidad CHECK (rec_capacidad > 0),
    CONSTRAINT ck_recinto_baja CHECK ((rec_activo AND rec_fecha_baja IS NULL)
                                   OR (NOT rec_activo AND rec_fecha_baja IS NOT NULL))
);

CREATE TABLE artista (
    art_id               BIGINT       GENERATED ALWAYS AS IDENTITY,
    art_nombre_artistico VARCHAR(120) NOT NULL,
    art_tipo_acto        VARCHAR(20)  NOT NULL,
    art_pais             CHAR(2)      NOT NULL,
    art_activo           BOOLEAN      NOT NULL DEFAULT TRUE,
    art_fecha_baja       TIMESTAMPTZ,
    CONSTRAINT pk_artista PRIMARY KEY (art_id),
    CONSTRAINT uq_artista_nombre UNIQUE (art_nombre_artistico),
    CONSTRAINT ck_artista_tipo CHECK (art_tipo_acto IN ('SOLISTA','BANDA','DJ','ORQUESTA','COMEDIANTE')),
    CONSTRAINT ck_artista_pais CHECK (art_pais ~ '^[A-Z]{2}$'),
    CONSTRAINT ck_artista_baja CHECK ((art_activo AND art_fecha_baja IS NULL)
                                   OR (NOT art_activo AND art_fecha_baja IS NOT NULL))
);

CREATE TABLE categoria (
    cat_id          BIGINT      GENERATED ALWAYS AS IDENTITY,
    cat_codigo      VARCHAR(10) NOT NULL,
    cat_nombre      VARCHAR(80) NOT NULL,
    cat_naturaleza  VARCHAR(7)  NOT NULL,
    cat_activo      BOOLEAN     NOT NULL DEFAULT TRUE,
    cat_fecha_baja  TIMESTAMPTZ,
    CONSTRAINT pk_categoria PRIMARY KEY (cat_id),
    CONSTRAINT uq_categoria_codigo UNIQUE (cat_codigo),
    CONSTRAINT ck_categoria_codigo CHECK (cat_codigo ~ '^[A-Z]{3}-[0-9]{2}$'),
    CONSTRAINT ck_categoria_naturaleza CHECK (cat_naturaleza IN ('COSTO','INGRESO')),
    CONSTRAINT ck_categoria_baja CHECK ((cat_activo AND cat_fecha_baja IS NULL)
                                     OR (NOT cat_activo AND cat_fecha_baja IS NOT NULL))
);

-- Contraparte con especialización total y disjunta.
-- con_tipo es el discriminador; cada subtipo lo fija con CHECK y lo referencia
-- con una FK compuesta, de modo que una contraparte no puede estar en ambos.
CREATE TABLE contraparte (
    con_id             BIGINT       GENERATED ALWAYS AS IDENTITY,
    con_tipo           CHAR(2)      NOT NULL,
    con_nombre         VARCHAR(150) NOT NULL,
    con_identificador  VARCHAR(20)  NOT NULL,          -- RUT u otro id. tributario
    con_pais           CHAR(2)      NOT NULL DEFAULT 'CL',
    con_email          VARCHAR(120),                   -- opcional, pero único
    con_activo         BOOLEAN      NOT NULL DEFAULT TRUE,
    con_fecha_baja     TIMESTAMPTZ,
    CONSTRAINT pk_contraparte PRIMARY KEY (con_id),
    CONSTRAINT uq_contraparte_identificador UNIQUE (con_pais, con_identificador),
    CONSTRAINT uq_contraparte_email UNIQUE (con_email),
    CONSTRAINT uq_contraparte_tipo UNIQUE (con_id, con_tipo),
    CONSTRAINT ck_contraparte_tipo CHECK (con_tipo IN ('PN','OR')),
    CONSTRAINT ck_contraparte_pais CHECK (con_pais ~ '^[A-Z]{2}$'),
    CONSTRAINT ck_contraparte_rut CHECK (con_pais <> 'CL' OR con_identificador ~ '^[0-9]{7,8}-[0-9K]$'),
    CONSTRAINT ck_contraparte_email CHECK (con_email IS NULL OR con_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    CONSTRAINT ck_contraparte_baja CHECK ((con_activo AND con_fecha_baja IS NULL)
                                       OR (NOT con_activo AND con_fecha_baja IS NOT NULL))
);

CREATE TABLE persona_natural (
    con_id         BIGINT      NOT NULL,
    con_tipo       CHAR(2)     NOT NULL DEFAULT 'PN',
    pna_nombres    VARCHAR(80) NOT NULL,
    pna_apellidos  VARCHAR(80) NOT NULL,
    CONSTRAINT pk_persona_natural PRIMARY KEY (con_id),
    CONSTRAINT ck_persona_natural_tipo CHECK (con_tipo = 'PN'),
    CONSTRAINT fk_persona_natural_contraparte FOREIGN KEY (con_id, con_tipo)
        REFERENCES contraparte (con_id, con_tipo)
);

CREATE TABLE organizacion (
    con_id            BIGINT       NOT NULL,
    con_tipo          CHAR(2)      NOT NULL DEFAULT 'OR',
    org_razon_social  VARCHAR(150) NOT NULL,
    org_es_ticketera  BOOLEAN      NOT NULL DEFAULT FALSE,
    CONSTRAINT pk_organizacion PRIMARY KEY (con_id),
    CONSTRAINT ck_organizacion_tipo CHECK (con_tipo = 'OR'),
    CONSTRAINT fk_organizacion_contraparte FOREIGN KEY (con_id, con_tipo)
        REFERENCES contraparte (con_id, con_tipo)
);

-- ---------------------------------------------------------------------
-- 2. Evento y participación
-- ---------------------------------------------------------------------

CREATE TABLE evento (
    eve_codigo      VARCHAR(12)  NOT NULL,             -- código común de proyecto
    rec_id          BIGINT       NOT NULL,
    eve_nombre      VARCHAR(150) NOT NULL,
    eve_tipo_show   VARCHAR(20)  NOT NULL,
    eve_fecha_show  DATE         NOT NULL,
    eve_aforo_plan  INTEGER      NOT NULL,
    eve_estado      VARCHAR(15)  NOT NULL DEFAULT 'PLANIFICADO',
    eve_periodo_uso TSTZRANGE    NOT NULL,         -- montaje → desmontaje en el recinto
    eve_activo      BOOLEAN      NOT NULL DEFAULT TRUE,
    eve_fecha_baja  TIMESTAMPTZ,
    CONSTRAINT pk_evento PRIMARY KEY (eve_codigo),
    CONSTRAINT fk_evento_recinto FOREIGN KEY (rec_id) REFERENCES recinto (rec_id),
    CONSTRAINT ck_evento_codigo CHECK (eve_codigo ~ '^PRJ-[0-9]{4}-[0-9]{3}$'),
    CONSTRAINT ck_evento_tipo CHECK (eve_tipo_show IN ('CONCIERTO','FESTIVAL','STANDUP','TRIBUTO')),
    CONSTRAINT ck_evento_aforo CHECK (eve_aforo_plan > 0),
    CONSTRAINT ck_evento_estado CHECK (eve_estado IN ('PLANIFICADO','EN_EJECUCION','CERRADO','CANCELADO')),
    CONSTRAINT ck_evento_baja CHECK ((eve_activo AND eve_fecha_baja IS NULL)
                                  OR (NOT eve_activo AND eve_fecha_baja IS NOT NULL)),
    -- Rango temporal (clase 4B): el uso del recinto debe contener el día del show
    CONSTRAINT ck_evento_periodo CHECK (NOT isempty(eve_periodo_uso)
        AND lower(eve_periodo_uso)::date <= eve_fecha_show
        AND upper(eve_periodo_uso)::date >= eve_fecha_show),
    -- Exclusión nativa de solapamientos: un recinto no aloja dos montajes a la vez
    CONSTRAINT ex_evento_recinto_periodo EXCLUDE USING gist (rec_id WITH =, eve_periodo_uso WITH &&)
        WHERE (eve_activo AND eve_estado <> 'CANCELADO')
);

CREATE TABLE evento_artista (
    eve_codigo                  VARCHAR(12)   NOT NULL,
    art_id                      BIGINT        NOT NULL,
    eva_orden_presentacion      SMALLINT      NOT NULL,
    eva_honorario_estimado_clp  NUMERIC(14,0),          -- NULL = por negociar
    CONSTRAINT pk_evento_artista PRIMARY KEY (eve_codigo, art_id),
    CONSTRAINT uq_evento_artista_orden UNIQUE (eve_codigo, eva_orden_presentacion),
    CONSTRAINT fk_evento_artista_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT fk_evento_artista_artista FOREIGN KEY (art_id) REFERENCES artista (art_id),
    CONSTRAINT ck_evento_artista_orden CHECK (eva_orden_presentacion > 0),
    CONSTRAINT ck_evento_artista_honorario CHECK (eva_honorario_estimado_clp IS NULL OR eva_honorario_estimado_clp >= 0)
);

-- Atributo multivalorado causas_desviacion del evento
CREATE TABLE causa_desviacion_evento (
    eve_codigo   VARCHAR(12)  NOT NULL,
    cde_causa    VARCHAR(15)  NOT NULL,
    cde_detalle  VARCHAR(250),
    CONSTRAINT pk_causa_desviacion_evento PRIMARY KEY (eve_codigo, cde_causa),
    CONSTRAINT fk_causa_desviacion_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT ck_causa_desviacion CHECK (cde_causa IN ('MONTAJE','LOGISTICA','HONORARIOS','TIPO_CAMBIO','AFORO','PERMISOS','OTRA'))
);

-- ---------------------------------------------------------------------
-- 3. Presupuesto versionado
-- ---------------------------------------------------------------------

CREATE TABLE version_presupuesto (
    ver_id                BIGINT      GENERATED ALWAYS AS IDENTITY,
    eve_codigo            VARCHAR(12) NOT NULL,
    ver_numero            SMALLINT    NOT NULL,
    ver_fecha_corte       DATE        NOT NULL,
    ver_estado            VARCHAR(10) NOT NULL DEFAULT 'BORRADOR',
    ver_preparado_por     VARCHAR(40) NOT NULL,
    ver_validado_por      VARCHAR(40),
    ver_fecha_validacion  TIMESTAMPTZ,
    CONSTRAINT pk_version_presupuesto PRIMARY KEY (ver_id),
    CONSTRAINT uq_version_presupuesto_numero UNIQUE (eve_codigo, ver_numero),
    CONSTRAINT fk_version_presupuesto_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT ck_version_numero CHECK (ver_numero > 0),
    CONSTRAINT ck_version_estado CHECK (ver_estado IN ('BORRADOR','VALIDADA','ANULADA')),
    CONSTRAINT ck_version_validacion CHECK (ver_estado <> 'VALIDADA'
        OR (ver_validado_por IS NOT NULL AND ver_fecha_validacion IS NOT NULL
            AND ver_validado_por <> ver_preparado_por))
);

-- Entidad débil: se identifica por (ver_id, lin_nro)
CREATE TABLE linea_presupuesto (
    ver_id           BIGINT        NOT NULL,
    lin_nro          SMALLINT      NOT NULL,
    cat_id           BIGINT        NOT NULL,
    lin_descripcion  VARCHAR(200)  NOT NULL,
    lin_monto_clp    NUMERIC(14,0) NOT NULL,
    CONSTRAINT pk_linea_presupuesto PRIMARY KEY (ver_id, lin_nro),
    CONSTRAINT fk_linea_presupuesto_version FOREIGN KEY (ver_id) REFERENCES version_presupuesto (ver_id),
    CONSTRAINT fk_linea_presupuesto_categoria FOREIGN KEY (cat_id) REFERENCES categoria (cat_id),
    CONSTRAINT ck_linea_nro CHECK (lin_nro > 0),
    CONSTRAINT ck_linea_monto CHECK (lin_monto_clp >= 0)
);

-- ---------------------------------------------------------------------
-- 4. Gastos, documentos de origen y pagos
-- ---------------------------------------------------------------------

CREATE TABLE gasto (
    gas_id                   UUID          NOT NULL DEFAULT gen_random_uuid(),
    eve_codigo               VARCHAR(12)   NOT NULL,
    con_id                   BIGINT        NOT NULL,
    cat_id                   BIGINT        NOT NULL,
    gas_fecha_incurrido      DATE          NOT NULL,
    gas_monto_clp            NUMERIC(14,0) NOT NULL,
    gas_tipo                 VARCHAR(20)   NOT NULL,
    gas_referencia_contrato  VARCHAR(30),
    gas_descripcion          VARCHAR(200)  NOT NULL,
    gas_estado               VARCHAR(10)   NOT NULL DEFAULT 'PENDIENTE',
    gas_preparado_por        VARCHAR(40)   NOT NULL,
    gas_revisado_por         VARCHAR(40),
    gas_fecha_revision       TIMESTAMPTZ,
    gas_motivo_anulacion     VARCHAR(200),
    CONSTRAINT pk_gasto PRIMARY KEY (gas_id),
    CONSTRAINT fk_gasto_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT fk_gasto_contraparte FOREIGN KEY (con_id) REFERENCES contraparte (con_id),
    CONSTRAINT fk_gasto_categoria FOREIGN KEY (cat_id) REFERENCES categoria (cat_id),
    CONSTRAINT ck_gasto_monto CHECK (gas_monto_clp > 0),
    CONSTRAINT ck_gasto_tipo CHECK (gas_tipo IN ('COMPRA','RENDICION','TARJETA','HONORARIOS','SERV_EXTRANJERO')),
    CONSTRAINT ck_gasto_estado CHECK (gas_estado IN ('PENDIENTE','VALIDADO','OBSERVADO','ANULADO')),
    -- RGN04: validación con revisor distinto del preparador
    CONSTRAINT ck_gasto_revision CHECK (gas_estado <> 'VALIDADO'
        OR (gas_revisado_por IS NOT NULL AND gas_fecha_revision IS NOT NULL
            AND gas_revisado_por <> gas_preparado_por)),
    CONSTRAINT ck_gasto_anulacion CHECK (gas_estado <> 'ANULADO' OR gas_motivo_anulacion IS NOT NULL),
    -- RGN07 (parte estática): honorarios exigen contrato
    CONSTRAINT ck_gasto_honorarios CHECK (gas_tipo <> 'HONORARIOS' OR gas_referencia_contrato IS NOT NULL)
);

CREATE TABLE registro_origen (
    reg_id                     UUID          NOT NULL DEFAULT gen_random_uuid(),
    reg_fuente                 VARCHAR(15)   NOT NULL,
    reg_id_externo             VARCHAR(30)   NOT NULL,
    reg_nro_linea              SMALLINT      NOT NULL,
    reg_codigo_recibido        VARCHAR(20),               -- código tal como llegó de la fuente
    eve_codigo                 VARCHAR(12),               -- NULL mientras no se resuelve (RGN01)
    reg_fecha_documento        DATE          NOT NULL,
    reg_monto_documentado_clp  NUMERIC(14,0) NOT NULL,
    reg_referencia_documento   VARCHAR(60)   NOT NULL,
    reg_estado                 VARCHAR(12)   NOT NULL DEFAULT 'PENDIENTE',
    reg_observacion            VARCHAR(250),
    reg_metadata               JSONB,                     -- datos propios de cada fuente
    reg_cargado_por            VARCHAR(40)   NOT NULL,
    reg_revisado_por           VARCHAR(40),
    gas_id                     UUID   ,                   -- NULL mientras se concilia
    CONSTRAINT pk_registro_origen PRIMARY KEY (reg_id),
    -- RGN02: una línea documental se carga una sola vez
    CONSTRAINT uq_registro_origen_linea UNIQUE (reg_fuente, reg_id_externo, reg_nro_linea),
    CONSTRAINT fk_registro_origen_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT fk_registro_origen_gasto FOREIGN KEY (gas_id) REFERENCES gasto (gas_id),
    CONSTRAINT ck_registro_fuente CHECK (reg_fuente IN ('SAP','COMPRAS','RINDE_GASTOS','TARJETA','HONORARIOS')),
    CONSTRAINT ck_registro_linea CHECK (reg_nro_linea > 0),
    CONSTRAINT ck_registro_monto CHECK (reg_monto_documentado_clp > 0),
    CONSTRAINT ck_registro_estado CHECK (reg_estado IN ('PENDIENTE','VINCULADO','OBSERVADO','DESCARTADO')),
    CONSTRAINT ck_registro_vinculo CHECK (reg_estado <> 'VINCULADO'
        OR (gas_id IS NOT NULL AND eve_codigo IS NOT NULL AND reg_revisado_por IS NOT NULL)),
    CONSTRAINT ck_registro_observado CHECK (reg_estado <> 'OBSERVADO' OR reg_observacion IS NOT NULL),
    -- JSONB validado (clase 4B): los metadatos varían por fuente, pero si un
    -- documento declara moneda extranjera debe traer monto original y tipo de cambio.
    CONSTRAINT ck_registro_metadata_objeto CHECK (reg_metadata IS NULL OR jsonb_typeof(reg_metadata) = 'object'),
    CONSTRAINT ck_registro_metadata_moneda CHECK (reg_metadata IS NULL
        OR NOT reg_metadata ? 'moneda'
        OR reg_metadata->>'moneda' = 'CLP'
        OR (reg_metadata ? 'monto_original' AND reg_metadata ? 'tipo_cambio'))
);

CREATE TABLE pago_gasto (
    pag_id              UUID          NOT NULL DEFAULT gen_random_uuid(),
    gas_id              UUID          NOT NULL,
    pag_fecha           DATE          NOT NULL,
    pag_monto_clp       NUMERIC(14,0) NOT NULL,
    pag_referencia      VARCHAR(30)   NOT NULL,
    pag_registrado_por  VARCHAR(40)   NOT NULL,
    CONSTRAINT pk_pago_gasto PRIMARY KEY (pag_id),
    CONSTRAINT uq_pago_gasto_referencia UNIQUE (pag_referencia),
    CONSTRAINT fk_pago_gasto_gasto FOREIGN KEY (gas_id) REFERENCES gasto (gas_id),
    CONSTRAINT ck_pago_monto CHECK (pag_monto_clp > 0)
);

-- ---------------------------------------------------------------------
-- 5. Ingresos y ticketing
-- ---------------------------------------------------------------------

CREATE TABLE ingreso (
    ing_id                    UUID          NOT NULL DEFAULT gen_random_uuid(),
    eve_codigo                VARCHAR(12)   NOT NULL,
    con_id                    BIGINT        NOT NULL,
    cat_id                    BIGINT        NOT NULL,
    ing_fecha                 DATE          NOT NULL,
    ing_monto_reconocido_clp  NUMERIC(14,0) NOT NULL,
    ing_concepto              VARCHAR(15)   NOT NULL,
    ing_estado                VARCHAR(10)   NOT NULL DEFAULT 'PENDIENTE',
    ing_registrado_por        VARCHAR(40)   NOT NULL,
    CONSTRAINT pk_ingreso PRIMARY KEY (ing_id),
    CONSTRAINT fk_ingreso_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT fk_ingreso_contraparte FOREIGN KEY (con_id) REFERENCES contraparte (con_id),
    CONSTRAINT fk_ingreso_categoria FOREIGN KEY (cat_id) REFERENCES categoria (cat_id),
    CONSTRAINT ck_ingreso_monto CHECK (ing_monto_reconocido_clp > 0),
    -- RGN09: la venta de entradas solo se registra vía ticketing
    CONSTRAINT ck_ingreso_concepto CHECK (ing_concepto IN ('AUSPICIO','BAR','MERCHANDISING','COPRODUCCION','OTRO')),
    CONSTRAINT ck_ingreso_estado CHECK (ing_estado IN ('PENDIENTE','VALIDADO','ANULADO'))
);

-- Fotografías acumuladas de venta: tabla de mayor crecimiento (un corte por
-- ticketera cada pocas horas), por eso se particiona por rango de fecha.
CREATE TABLE corte_venta (
    cor_id                            UUID          NOT NULL DEFAULT gen_random_uuid(),
    eve_codigo                        VARCHAR(12)   NOT NULL,
    con_id                            BIGINT        NOT NULL,   -- ticketera
    cor_instante                      TIMESTAMPTZ   NOT NULL,
    cor_entradas_acumuladas           INTEGER       NOT NULL,
    cor_bruto_acumulado_clp           NUMERIC(14,0) NOT NULL,
    cor_neto_estimado_acumulado_clp   NUMERIC(14,0) NOT NULL,
    -- En una tabla particionada la PK debe incluir la clave de partición
    CONSTRAINT pk_corte_venta PRIMARY KEY (cor_id, cor_instante),
    CONSTRAINT uq_corte_venta_instante UNIQUE (eve_codigo, con_id, cor_instante),
    CONSTRAINT fk_corte_venta_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT fk_corte_venta_ticketera FOREIGN KEY (con_id) REFERENCES organizacion (con_id),
    CONSTRAINT ck_corte_entradas CHECK (cor_entradas_acumuladas >= 0),
    CONSTRAINT ck_corte_montos CHECK (cor_bruto_acumulado_clp >= 0
        AND cor_neto_estimado_acumulado_clp >= 0
        AND cor_neto_estimado_acumulado_clp <= cor_bruto_acumulado_clp)
) PARTITION BY RANGE (cor_instante);

-- Particionamiento por año (clase C): una consulta de 2026 lee solo su partición
CREATE TABLE corte_venta_2026 PARTITION OF corte_venta
    FOR VALUES FROM ('2026-01-01 00:00:00-03') TO ('2027-01-01 00:00:00-03');
CREATE TABLE corte_venta_2027 PARTITION OF corte_venta
    FOR VALUES FROM ('2027-01-01 00:00:00-03') TO ('2028-01-01 00:00:00-03');
CREATE TABLE corte_venta_otros PARTITION OF corte_venta DEFAULT;

CREATE TABLE liquidacion (
    liq_id              UUID          NOT NULL DEFAULT gen_random_uuid(),
    eve_codigo          VARCHAR(12)   NOT NULL,
    con_id              BIGINT        NOT NULL,   -- ticketera
    liq_fecha           DATE          NOT NULL,
    liq_neto_final_clp  NUMERIC(14,0) NOT NULL,
    liq_referencia      VARCHAR(30)   NOT NULL,
    CONSTRAINT pk_liquidacion PRIMARY KEY (liq_id),
    -- RGN08: una liquidación final por par evento/ticketera
    CONSTRAINT uq_liquidacion_par UNIQUE (eve_codigo, con_id),
    CONSTRAINT uq_liquidacion_referencia UNIQUE (liq_referencia),
    CONSTRAINT uq_liquidacion_id_par UNIQUE (liq_id, eve_codigo, con_id),
    CONSTRAINT fk_liquidacion_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT fk_liquidacion_ticketera FOREIGN KEY (con_id) REFERENCES organizacion (con_id),
    CONSTRAINT ck_liquidacion_neto CHECK (liq_neto_final_clp >= 0)
);

CREATE TABLE movimiento_ticketera (
    mov_id          UUID          NOT NULL DEFAULT gen_random_uuid(),
    eve_codigo      VARCHAR(12)   NOT NULL,
    con_id          BIGINT        NOT NULL,   -- ticketera
    mov_fecha       DATE          NOT NULL,
    mov_tipo        VARCHAR(8)    NOT NULL,
    mov_monto_clp   NUMERIC(14,0) NOT NULL,
    mov_referencia  VARCHAR(30)   NOT NULL,
    liq_id          UUID   ,                  -- NULL: adelanto aún sin imputar
    CONSTRAINT pk_movimiento_ticketera PRIMARY KEY (mov_id),
    CONSTRAINT uq_movimiento_referencia UNIQUE (con_id, mov_referencia),
    CONSTRAINT fk_movimiento_evento FOREIGN KEY (eve_codigo) REFERENCES evento (eve_codigo),
    CONSTRAINT fk_movimiento_ticketera FOREIGN KEY (con_id) REFERENCES organizacion (con_id),
    -- RGN08: el movimiento solo puede imputarse a la liquidación de su mismo par
    CONSTRAINT fk_movimiento_liquidacion FOREIGN KEY (liq_id, eve_codigo, con_id)
        REFERENCES liquidacion (liq_id, eve_codigo, con_id),
    CONSTRAINT ck_movimiento_tipo CHECK (mov_tipo IN ('ADELANTO','SALDO')),
    CONSTRAINT ck_movimiento_monto CHECK (mov_monto_clp > 0),
    CONSTRAINT ck_movimiento_saldo CHECK (mov_tipo <> 'SALDO' OR liq_id IS NOT NULL)
);

-- ---------------------------------------------------------------------
-- 5b. Auditoría del gasto (clase 4B). PostgreSQL no tiene SYSTEM VERSIONING
-- nativo (SQL:2011); se emula con un trigger que guarda cada versión de la
-- fila en JSONB. La tabla solo admite inserciones del trigger.
-- ---------------------------------------------------------------------
CREATE TABLE auditoria_gasto (
    aud_id         BIGINT       GENERATED ALWAYS AS IDENTITY,
    gas_id         UUID         NOT NULL,
    aud_operacion  VARCHAR(6)   NOT NULL,
    aud_usuario    VARCHAR(63)  NOT NULL DEFAULT current_user,
    aud_instante   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    aud_antes      JSONB,
    aud_despues    JSONB        NOT NULL,
    CONSTRAINT pk_auditoria_gasto PRIMARY KEY (aud_id),
    CONSTRAINT fk_auditoria_gasto FOREIGN KEY (gas_id) REFERENCES gasto (gas_id),
    CONSTRAINT ck_auditoria_operacion CHECK (aud_operacion IN ('INSERT','UPDATE')),
    CONSTRAINT ck_auditoria_antes CHECK ((aud_operacion = 'INSERT') = (aud_antes IS NULL))
);

-- ---------------------------------------------------------------------
-- 6. Índices de apoyo a FKs y consultas analíticas
-- ---------------------------------------------------------------------
CREATE INDEX ix_evento_recinto          ON evento (rec_id);
CREATE INDEX ix_evento_tipo_fecha       ON evento (eve_tipo_show, eve_fecha_show);
CREATE INDEX ix_gasto_evento_estado     ON gasto (eve_codigo, gas_estado);
CREATE INDEX ix_gasto_contraparte       ON gasto (con_id);
CREATE INDEX ix_registro_origen_gasto   ON registro_origen (gas_id);
CREATE INDEX ix_pago_gasto_gasto        ON pago_gasto (gas_id);
CREATE INDEX ix_ingreso_evento          ON ingreso (eve_codigo);
CREATE INDEX ix_linea_presupuesto_cat   ON linea_presupuesto (cat_id);
CREATE INDEX ix_recinto_comuna          ON recinto (com_id);
CREATE INDEX ix_auditoria_gasto         ON auditoria_gasto (gas_id, aud_instante);
-- GIN sobre JSONB: búsquedas como reg_metadata @> '{"moneda":"USD"}'
CREATE INDEX ix_registro_metadata       ON registro_origen USING gin (reg_metadata);

-- ---------------------------------------------------------------------
-- 7. Reglas dinámicas (triggers) — RGN01, RGN04, RGN05, RGN06, RGN07, RGN08, RGN09
-- ---------------------------------------------------------------------

-- RGN05: una versión VALIDADA y sus líneas son inmutables
CREATE OR REPLACE FUNCTION fn_rgn05_version_inmutable() RETURNS trigger AS $$
BEGIN
    IF TG_OP IN ('UPDATE','DELETE') AND OLD.ver_estado = 'VALIDADA' THEN
        RAISE EXCEPTION 'RGN05: la versión % está validada; cree una nueva revisión', OLD.ver_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE TRIGGER tg_rgn05_version
    BEFORE UPDATE OR DELETE ON version_presupuesto
    FOR EACH ROW EXECUTE FUNCTION fn_rgn05_version_inmutable();

CREATE OR REPLACE FUNCTION fn_rgn05_linea_inmutable() RETURNS trigger AS $$
DECLARE v_estado VARCHAR(10);
BEGIN
    SELECT ver_estado INTO v_estado
      FROM version_presupuesto
     WHERE ver_id = COALESCE(NEW.ver_id, OLD.ver_id);
    IF v_estado = 'VALIDADA' THEN
        RAISE EXCEPTION 'RGN05: no se pueden modificar líneas de una versión validada'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE TRIGGER tg_rgn05_linea
    BEFORE INSERT OR UPDATE OR DELETE ON linea_presupuesto
    FOR EACH ROW EXECUTE FUNCTION fn_rgn05_linea_inmutable();

-- RGN04 / RGN07: categoría de costo y honorarios solo a persona natural
CREATE OR REPLACE FUNCTION fn_rgn07_gasto() RETURNS trigger AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM categoria
                    WHERE cat_id = NEW.cat_id AND cat_naturaleza = 'COSTO') THEN
        RAISE EXCEPTION 'RGN04: la categoría % no es de costo', NEW.cat_id
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.gas_tipo = 'HONORARIOS' AND NOT EXISTS
         (SELECT 1 FROM persona_natural WHERE con_id = NEW.con_id) THEN
        RAISE EXCEPTION 'RGN07: CONTRATACION_INVALIDA, honorarios requieren persona natural'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER tg_rgn07_gasto
    BEFORE INSERT OR UPDATE OF cat_id, con_id, gas_tipo ON gasto
    FOR EACH ROW EXECUTE FUNCTION fn_rgn07_gasto();

-- RGN09: un ingreso usa una categoría de naturaleza INGRESO
CREATE OR REPLACE FUNCTION fn_rgn09_ingreso() RETURNS trigger AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM categoria
                    WHERE cat_id = NEW.cat_id AND cat_naturaleza = 'INGRESO') THEN
        RAISE EXCEPTION 'RGN09: la categoría % no es de ingreso', NEW.cat_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER tg_rgn09_ingreso
    BEFORE INSERT OR UPDATE OF cat_id ON ingreso
    FOR EACH ROW EXECUTE FUNCTION fn_rgn09_ingreso();

-- RGN01 (trigger automático): al cargar un documento se resuelve el código de
-- proyecto recibido. Si corresponde a un evento activo se asigna; si no, el
-- documento queda OBSERVADO con PROYECTO_INVALIDO (no se rechaza la carga:
-- el antecedente se conserva fuera del consolidado hasta que se aclare).
-- Además, un registro vinculado debe pertenecer al mismo evento que su gasto.
CREATE OR REPLACE FUNCTION fn_rgn01_registro() RETURNS trigger AS $$
DECLARE v_codigo VARCHAR(20);
BEGIN
    IF NEW.eve_codigo IS NULL AND NEW.reg_codigo_recibido IS NOT NULL
       AND NEW.reg_estado = 'PENDIENTE' THEN
        v_codigo := UPPER(TRIM(NEW.reg_codigo_recibido));
        IF EXISTS (SELECT 1 FROM evento WHERE eve_codigo = v_codigo AND eve_activo) THEN
            NEW.eve_codigo := v_codigo;
        ELSE
            NEW.reg_estado := 'OBSERVADO';
            NEW.reg_observacion := 'PROYECTO_INVALIDO: el código "' || NEW.reg_codigo_recibido
                                   || '" no corresponde a un evento activo';
        END IF;
    END IF;
    IF NEW.gas_id IS NOT NULL AND NOT EXISTS
         (SELECT 1 FROM gasto WHERE gas_id = NEW.gas_id AND eve_codigo = NEW.eve_codigo) THEN
        RAISE EXCEPTION 'RGN01: PROYECTO_INVALIDO, el registro y el gasto pertenecen a eventos distintos'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER tg_rgn01_registro
    BEFORE INSERT OR UPDATE OF gas_id, eve_codigo ON registro_origen
    FOR EACH ROW EXECUTE FUNCTION fn_rgn01_registro();

-- RGN06: pago solo sobre gasto VALIDADO y sin exceder su monto.
-- El SELECT ... FOR UPDATE bloquea el gasto: dos pagos concurrentes se serializan.
CREATE OR REPLACE FUNCTION fn_rgn06_pago() RETURNS trigger AS $$
DECLARE
    v_monto   NUMERIC(14,0);
    v_estado  VARCHAR(10);
    v_pagado  NUMERIC(14,0);
BEGIN
    SELECT gas_monto_clp, gas_estado INTO v_monto, v_estado
      FROM gasto WHERE gas_id = NEW.gas_id FOR UPDATE;
    IF v_estado IS DISTINCT FROM 'VALIDADO' THEN
        RAISE EXCEPTION 'RGN06: el gasto % no está validado', NEW.gas_id
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT COALESCE(SUM(pag_monto_clp), 0) INTO v_pagado
      FROM pago_gasto
     WHERE gas_id = NEW.gas_id
       AND pag_id IS DISTINCT FROM NEW.pag_id;
    IF v_pagado + NEW.pag_monto_clp > v_monto THEN
        RAISE EXCEPTION 'RGN06: los pagos (% CLP) superarían el gasto (% CLP)',
            v_pagado + NEW.pag_monto_clp, v_monto
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER tg_rgn06_pago
    BEFORE INSERT OR UPDATE ON pago_gasto
    FOR EACH ROW EXECUTE FUNCTION fn_rgn06_pago();

-- RGN08: movimientos imputados no pueden superar el neto final de la liquidación
CREATE OR REPLACE FUNCTION fn_rgn08_movimiento() RETURNS trigger AS $$
DECLARE
    v_neto   NUMERIC(14,0);
    v_total  NUMERIC(14,0);
BEGIN
    IF NEW.liq_id IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT liq_neto_final_clp INTO v_neto
      FROM liquidacion
     WHERE liq_id = NEW.liq_id
       AND eve_codigo = NEW.eve_codigo
       AND con_id = NEW.con_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RETURN NEW;   -- par distinto: lo rechaza la FK compuesta fk_movimiento_liquidacion
    END IF;
    SELECT COALESCE(SUM(mov_monto_clp), 0) INTO v_total
      FROM movimiento_ticketera
     WHERE liq_id = NEW.liq_id
       AND mov_id IS DISTINCT FROM NEW.mov_id;
    IF v_total + NEW.mov_monto_clp > v_neto THEN
        RAISE EXCEPTION 'RGN08: movimientos (% CLP) superan el neto final (% CLP)',
            v_total + NEW.mov_monto_clp, v_neto
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER tg_rgn08_movimiento
    BEFORE INSERT OR UPDATE ON movimiento_ticketera
    FOR EACH ROW EXECUTE FUNCTION fn_rgn08_movimiento();

-- Auditoría (trigger automático AFTER): registra el alta y cada cambio real
-- del gasto. SECURITY DEFINER: el rol de la aplicación no necesita (ni
-- tiene) permiso para escribir en auditoria_gasto directamente.
CREATE OR REPLACE FUNCTION fn_auditar_gasto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = productora, public AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN
        RETURN NEW;
    END IF;
    INSERT INTO auditoria_gasto (gas_id, aud_operacion, aud_usuario, aud_antes, aud_despues)
    VALUES (NEW.gas_id, TG_OP, session_user,
            CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW));
    RETURN NEW;
END $$;

CREATE TRIGGER tg_auditar_gasto
    AFTER INSERT OR UPDATE ON gasto
    FOR EACH ROW EXECUTE FUNCTION fn_auditar_gasto();
