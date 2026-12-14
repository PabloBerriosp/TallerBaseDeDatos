-- =====================================================================
--  Taller de Base de Datos 2-2026 · Hitos 2 y 3
--  Procedimientos almacenados (se invocan con CALL, de forma manual o
--  programada). Complementan a los triggers de schema.sql, que reaccionan
--  de forma automática a cada INSERT/UPDATE.
--
--  Ejecutar después de schema.sql:  psql -d <bd> -f sql/procedures.sql
--
--  Todos los procedimientos:
--   * bloquean con SELECT ... FOR UPDATE la fila que van a modificar, para
--     que dos usuarios concurrentes no actúen sobre el mismo dato a la vez;
--   * bloquean en orden fijo (evento → gasto → registro) para evitar deadlocks;
--   * si una validación falla levantan una excepción y PostgreSQL revierte
--     todo lo hecho dentro del CALL (atomicidad).
-- =====================================================================

SET search_path TO productora, public;

-- ---------------------------------------------------------------------
-- T09 · RGN06: registrar un pago bloqueando el gasto y verificando el saldo
-- en una sola transacción.
--   CALL sp_registrar_pago('<uuid-gasto>', DATE '2026-12-06', 500000, 'TRF-90001', 'ngarrido.tesoreria', NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_registrar_pago(
    p_gas_id      UUID,
    p_fecha       DATE,
    p_monto       NUMERIC(14,0),
    p_referencia  VARCHAR(30),
    p_usuario     VARCHAR(40),
    INOUT p_pag_id UUID DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_monto   NUMERIC(14,0);
    v_estado  VARCHAR(10);
    v_pagado  NUMERIC(14,0);
BEGIN
    -- Bloqueo pesimista: un segundo pago al mismo gasto espera aquí
    SELECT gas_monto_clp, gas_estado INTO v_monto, v_estado
      FROM gasto WHERE gas_id = p_gas_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El gasto % no existe', p_gas_id USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF v_estado <> 'VALIDADO' THEN
        RAISE EXCEPTION 'RGN06: el gasto % está %, solo se pagan gastos validados', p_gas_id, v_estado
            USING ERRCODE = 'check_violation';
    END IF;

    SELECT COALESCE(SUM(pag_monto_clp), 0) INTO v_pagado
      FROM pago_gasto WHERE gas_id = p_gas_id;
    IF p_monto <= 0 OR v_pagado + p_monto > v_monto THEN
        RAISE EXCEPTION 'RGN06: saldo disponible % CLP, pago solicitado % CLP', v_monto - v_pagado, p_monto
            USING ERRCODE = 'check_violation';
    END IF;

    INSERT INTO pago_gasto (gas_id, pag_fecha, pag_monto_clp, pag_referencia, pag_registrado_por)
    VALUES (p_gas_id, p_fecha, p_monto, p_referencia, p_usuario)
    RETURNING pag_id INTO p_pag_id;
END $$;

-- ---------------------------------------------------------------------
-- T04/T06 · RGN01 y RGN03: vincular un documento de origen a un gasto
-- existente (conciliar). Si el evento no coincide no se vincula: el
-- documento queda OBSERVADO con PROYECTO_INVALIDO y se informa el motivo.
--   CALL sp_conciliar_registro('<uuid-documento>', '<uuid-gasto>', 'ngarrido.tesoreria', NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_conciliar_registro(
    p_reg_id   UUID,
    p_gas_id   UUID,
    p_revisor  VARCHAR(40),
    INOUT p_resultado VARCHAR(30) DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_reg_evento  VARCHAR(12);
    v_reg_estado  VARCHAR(12);
    v_gas_evento  VARCHAR(12);
    v_gas_estado  VARCHAR(10);
BEGIN
    SELECT eve_codigo, gas_estado INTO v_gas_evento, v_gas_estado
      FROM gasto WHERE gas_id = p_gas_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El gasto % no existe', p_gas_id USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF v_gas_estado = 'ANULADO' THEN
        RAISE EXCEPTION 'No se vinculan documentos a un gasto anulado' USING ERRCODE = 'check_violation';
    END IF;

    SELECT eve_codigo, reg_estado INTO v_reg_evento, v_reg_estado
      FROM registro_origen WHERE reg_id = p_reg_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El registro % no existe', p_reg_id USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF v_reg_estado NOT IN ('PENDIENTE', 'OBSERVADO') THEN
        RAISE EXCEPTION 'El registro % ya está %', p_reg_id, v_reg_estado USING ERRCODE = 'check_violation';
    END IF;

    IF v_reg_evento IS DISTINCT FROM v_gas_evento THEN
        UPDATE registro_origen
           SET reg_estado = 'OBSERVADO', reg_revisado_por = p_revisor,
               reg_observacion = 'PROYECTO_INVALIDO: el documento es de '
                                 || COALESCE(v_reg_evento, 'un proyecto no resuelto')
                                 || ' y el gasto de ' || v_gas_evento
         WHERE reg_id = p_reg_id;
        p_resultado := 'PROYECTO_INVALIDO';
        RETURN;
    END IF;

    UPDATE registro_origen
       SET reg_estado = 'VINCULADO', gas_id = p_gas_id,
           reg_revisado_por = p_revisor, reg_observacion = NULL
     WHERE reg_id = p_reg_id;
    p_resultado := 'VINCULADO';
END $$;

-- ---------------------------------------------------------------------
-- T06 · Crear el gasto a partir de un documento que no corresponde a un
-- gasto existente. El gasto nace PENDIENTE (lo valida otra persona en T08)
-- y toma fecha, monto y evento del documento.
--   CALL sp_crear_gasto_desde_registro('<uuid-documento>', 13, 4, 'RENDICION', NULL, 'Peajes', 'rpinto.contab', NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_crear_gasto_desde_registro(
    p_reg_id       UUID,
    p_con_id       BIGINT,
    p_cat_id       BIGINT,
    p_tipo         VARCHAR(20),
    p_contrato     VARCHAR(30),
    p_descripcion  VARCHAR(200),
    p_preparador   VARCHAR(40),
    INOUT p_gas_id UUID DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE r registro_origen%ROWTYPE;
BEGIN
    SELECT * INTO r FROM registro_origen WHERE reg_id = p_reg_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El registro % no existe', p_reg_id USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF r.reg_estado <> 'PENDIENTE' OR r.eve_codigo IS NULL THEN
        RAISE EXCEPTION 'RGN01: solo un documento PENDIENTE con proyecto resuelto genera un gasto'
            USING ERRCODE = 'check_violation';
    END IF;

    -- Los triggers de gasto validan categoría de costo y honorarios (RGN04, RGN07)
    INSERT INTO gasto (eve_codigo, con_id, cat_id, gas_fecha_incurrido, gas_monto_clp, gas_tipo,
                       gas_referencia_contrato, gas_descripcion, gas_preparado_por)
    VALUES (r.eve_codigo, p_con_id, p_cat_id, r.reg_fecha_documento, r.reg_monto_documentado_clp,
            p_tipo, p_contrato, p_descripcion, p_preparador)
    RETURNING gas_id INTO p_gas_id;

    UPDATE registro_origen
       SET reg_estado = 'VINCULADO', gas_id = p_gas_id, reg_revisado_por = p_preparador
     WHERE reg_id = p_reg_id;
END $$;

-- ---------------------------------------------------------------------
-- Cambiar presupuesto · RGN05: una versión validada no se modifica; se crea
-- una nueva revisión en BORRADOR copiando las líneas de la última versión
-- validada. Solo puede haber un borrador abierto por evento.
--   CALL sp_nueva_revision_presupuesto('PRJ-2026-010', 'acastro.finanzas', CURRENT_DATE, NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_nueva_revision_presupuesto(
    p_eve_codigo  VARCHAR(12),
    p_preparador  VARCHAR(40),
    p_fecha_corte DATE,
    INOUT p_ver_id BIGINT DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_base    BIGINT;
    v_numero  SMALLINT;
BEGIN
    -- Bloquear el evento serializa dos revisiones simultáneas del mismo show
    PERFORM 1 FROM evento WHERE eve_codigo = p_eve_codigo AND eve_activo FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El evento % no existe o está dado de baja', p_eve_codigo
            USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM version_presupuesto
                WHERE eve_codigo = p_eve_codigo AND ver_estado = 'BORRADOR') THEN
        RAISE EXCEPTION 'RGN05: el evento % ya tiene una revisión en borrador', p_eve_codigo
            USING ERRCODE = 'check_violation';
    END IF;

    SELECT ver_id INTO v_base
      FROM version_presupuesto
     WHERE eve_codigo = p_eve_codigo AND ver_estado = 'VALIDADA'
     ORDER BY ver_numero DESC LIMIT 1;
    SELECT COALESCE(MAX(ver_numero), 0) + 1 INTO v_numero
      FROM version_presupuesto WHERE eve_codigo = p_eve_codigo;

    INSERT INTO version_presupuesto (eve_codigo, ver_numero, ver_fecha_corte, ver_estado, ver_preparado_por)
    VALUES (p_eve_codigo, v_numero, p_fecha_corte, 'BORRADOR', p_preparador)
    RETURNING ver_id INTO p_ver_id;

    IF v_base IS NOT NULL THEN
        INSERT INTO linea_presupuesto (ver_id, lin_nro, cat_id, lin_descripcion, lin_monto_clp)
        SELECT p_ver_id, lin_nro, cat_id, lin_descripcion, lin_monto_clp
          FROM linea_presupuesto WHERE ver_id = v_base;
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- T10 · Cierre del show (procedimiento manual o programado, p. ej. cada
-- lunes): solo cierra si no quedan gastos por revisar, documentos por
-- conciliar ni ticketeras sin liquidación. Si algo falta no cierra y
-- devuelve el motivo.
--   CALL sp_cerrar_evento('PRJ-2026-010', NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_cerrar_evento(
    p_eve_codigo  VARCHAR(12),
    INOUT p_resultado VARCHAR(200) DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    v_estado      VARCHAR(15);
    v_gastos      INTEGER;
    v_documentos  INTEGER;
    v_sin_liq     INTEGER;
BEGIN
    SELECT eve_estado INTO v_estado FROM evento WHERE eve_codigo = p_eve_codigo FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El evento % no existe', p_eve_codigo USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF v_estado IN ('CERRADO', 'CANCELADO') THEN
        p_resultado := 'El evento ya está ' || v_estado;
        RETURN;
    END IF;

    SELECT COUNT(*) INTO v_gastos FROM gasto
     WHERE eve_codigo = p_eve_codigo AND gas_estado IN ('PENDIENTE', 'OBSERVADO');
    SELECT COUNT(*) INTO v_documentos FROM registro_origen
     WHERE eve_codigo = p_eve_codigo AND reg_estado IN ('PENDIENTE', 'OBSERVADO');
    SELECT COUNT(DISTINCT c.con_id) INTO v_sin_liq
      FROM corte_venta c
      LEFT JOIN liquidacion l USING (eve_codigo, con_id)
     WHERE c.eve_codigo = p_eve_codigo AND l.liq_id IS NULL;

    IF v_gastos + v_documentos + v_sin_liq > 0 THEN
        p_resultado := format('NO CERRADO: %s gastos por revisar, %s documentos por conciliar, %s ticketeras sin liquidar',
                              v_gastos, v_documentos, v_sin_liq);
        RETURN;
    END IF;

    UPDATE evento SET eve_estado = 'CERRADO' WHERE eve_codigo = p_eve_codigo;
    p_resultado := 'CERRADO';
END $$;
