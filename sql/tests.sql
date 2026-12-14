-- =====================================================================
--  Taller de Base de Datos 2-2026 · Hito 2
--  Casos de control: cada bloque intenta violar una regla y debe ser
--  rechazado por el motor. Si una regla no se cumple, el bloque termina
--  con "FALLA". Ejecutar después de schema.sql y seed.sql:
--      psql -d <bd> -f sql/tests.sql
--  Todo ocurre dentro de una transacción que se revierte al final.
-- =====================================================================
SET search_path TO productora, public;
BEGIN;

-- RGN02 · una línea documental no puede cargarse dos veces
DO $$ BEGIN
    INSERT INTO registro_origen (reg_fuente, reg_id_externo, reg_nro_linea, eve_codigo, reg_fecha_documento,
                                 reg_monto_documentado_clp, reg_referencia_documento, reg_cargado_por)
    SELECT reg_fuente, reg_id_externo, reg_nro_linea, eve_codigo, reg_fecha_documento,
           reg_monto_documentado_clp, reg_referencia_documento, 'rpinto.contab'
      FROM registro_origen WHERE reg_fuente = 'SAP' ORDER BY reg_id_externo LIMIT 1;
    RAISE EXCEPTION 'FALLA RGN02';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'OK  RGN02 documento duplicado rechazado (UNIQUE)';
END $$;

-- RGN04 · el revisor debe ser distinto del preparador
DO $$ BEGIN
    UPDATE gasto SET gas_revisado_por = gas_preparado_por WHERE gas_id = (SELECT gas_id FROM gasto WHERE gas_descripcion = 'Honorario artístico Valentina Rocha (contrato de booking)');
    RAISE EXCEPTION 'FALLA RGN04';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN04 autorrevisión rechazada (CHECK)';
END $$;

-- RGN04 · un gasto debe usar una categoría de COSTO
DO $$ BEGIN
    UPDATE gasto SET cat_id = (SELECT cat_id FROM categoria WHERE cat_codigo = 'ING-02') WHERE gas_id = (SELECT gas_id FROM gasto WHERE gas_descripcion = 'Montaje de escenario y rigging Movistar Arena');
    RAISE EXCEPTION 'FALLA RGN04 categoría';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN04 categoría de ingreso en gasto rechazada (trigger)';
END $$;

-- RGN05 · una versión validada es inmutable
DO $$ BEGIN
    UPDATE linea_presupuesto SET lin_monto_clp = lin_monto_clp + 1 WHERE ver_id = 1 AND lin_nro = 1;
    RAISE EXCEPTION 'FALLA RGN05';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN05 modificación de línea validada rechazada (trigger)';
END $$;

-- RGN06 · los pagos no pueden superar el monto del gasto
DO $$ DECLARE v_id UUID; BEGIN
    SELECT gas_id INTO v_id FROM vw_q2_gasto_sin_pago ORDER BY gas_id LIMIT 1;
    INSERT INTO pago_gasto (gas_id, pag_fecha, pag_monto_clp, pag_referencia, pag_registrado_por)
    SELECT v_id, CURRENT_DATE, gas_monto_clp + 1, 'TRF-TEST-1', 'ngarrido.tesoreria' FROM gasto WHERE gas_id = v_id;
    RAISE EXCEPTION 'FALLA RGN06 saldo';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN06 sobrepago rechazado (trigger con bloqueo FOR UPDATE)';
END $$;

-- RGN06 · no se paga un gasto no validado
DO $$ BEGIN
    INSERT INTO pago_gasto (gas_id, pag_fecha, pag_monto_clp, pag_referencia, pag_registrado_por)
    SELECT gas_id, CURRENT_DATE, 1000, 'TRF-TEST-2', 'ngarrido.tesoreria'
      FROM gasto WHERE gas_estado = 'PENDIENTE' LIMIT 1;
    RAISE EXCEPTION 'FALLA RGN06 estado';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN06 pago de gasto pendiente rechazado';
END $$;

-- RGN07 · honorarios solo a persona natural
DO $$ BEGIN
    INSERT INTO gasto (eve_codigo, con_id, cat_id, gas_fecha_incurrido, gas_monto_clp, gas_tipo,
                       gas_referencia_contrato, gas_descripcion, gas_preparado_por)
    VALUES ('PRJ-2026-010', 11, 7, CURRENT_DATE, 500000, 'HONORARIOS', 'HON-X', 'Honorario a empresa', 'rpinto.contab');
    RAISE EXCEPTION 'FALLA RGN07';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN07 honorarios a organización rechazados (CONTRATACION_INVALIDA)';
END $$;

-- RGN07 · honorarios sin contrato
DO $$ BEGIN
    INSERT INTO gasto (eve_codigo, con_id, cat_id, gas_fecha_incurrido, gas_monto_clp, gas_tipo,
                       gas_descripcion, gas_preparado_por)
    VALUES ('PRJ-2026-010', 1, 7, CURRENT_DATE, 500000, 'HONORARIOS', 'Honorario sin contrato', 'rpinto.contab');
    RAISE EXCEPTION 'FALLA RGN07 contrato';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN07 honorarios sin contrato rechazados (CHECK)';
END $$;

-- RGN08 · una sola liquidación por par evento/ticketera
DO $$ BEGIN
    INSERT INTO liquidacion (eve_codigo, con_id, liq_fecha, liq_neto_final_clp, liq_referencia)
    SELECT eve_codigo, con_id, CURRENT_DATE, 1, 'LIQ-TEST' FROM liquidacion WHERE liq_id = (SELECT liq_id FROM liquidacion WHERE liq_referencia = 'LIQ-001-9');
    RAISE EXCEPTION 'FALLA RGN08 liquidación';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'OK  RGN08 segunda liquidación del par rechazada (UNIQUE)';
END $$;

-- RGN08 · un movimiento no se imputa a la liquidación de otro par
DO $$ BEGIN
    INSERT INTO movimiento_ticketera (eve_codigo, con_id, mov_fecha, mov_tipo, mov_monto_clp, mov_referencia, liq_id)
    VALUES ('PRJ-2026-010', 9, CURRENT_DATE, 'SALDO', 1000, 'MOV-TEST', (SELECT liq_id FROM liquidacion WHERE liq_referencia = 'LIQ-001-9'));
    RAISE EXCEPTION 'FALLA RGN08 par';
EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'OK  RGN08 movimiento cruzado entre pares rechazado (FK compuesta)';
END $$;

-- RGN08 · los movimientos no superan el neto final
DO $$ BEGIN
    INSERT INTO movimiento_ticketera (eve_codigo, con_id, mov_fecha, mov_tipo, mov_monto_clp, mov_referencia, liq_id)
    SELECT eve_codigo, con_id, CURRENT_DATE, 'SALDO', 1, 'MOV-TEST-2', liq_id FROM liquidacion WHERE liq_id = (SELECT liq_id FROM liquidacion WHERE liq_referencia = 'LIQ-001-9');
    RAISE EXCEPTION 'FALLA RGN08 neto';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN08 movimiento sobre el neto final rechazado (trigger)';
END $$;

-- RGN09 · las entradas no se registran como ingreso
DO $$ BEGIN
    INSERT INTO ingreso (eve_codigo, con_id, cat_id, ing_fecha, ing_monto_reconocido_clp, ing_concepto, ing_registrado_por)
    VALUES ('PRJ-2026-010', 9, 12, CURRENT_DATE, 1000, 'ENTRADAS', 'acastro.finanzas');
    RAISE EXCEPTION 'FALLA RGN09';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  RGN09 ingreso por entradas rechazado (CHECK)';
END $$;

-- Especialización disjunta · una persona natural no puede ser organización
DO $$ BEGIN
    INSERT INTO organizacion (con_id, org_razon_social) VALUES (1, 'Camila Soto SpA');
    RAISE EXCEPTION 'FALLA disjunción';
EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'OK  Subtipo disjunto: PN registrada como organización rechazada (FK compuesta)';
END $$;

-- Integridad referencial sin cascada · no se borra físicamente un recinto con eventos
DO $$ BEGIN
    DELETE FROM recinto WHERE rec_id = 1;
    RAISE EXCEPTION 'FALLA FK';
EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'OK  DELETE de recinto con eventos rechazado (FK sin CASCADE)';
END $$;

-- Dominios · monto no positivo y correo repetido
DO $$ BEGIN
    UPDATE gasto SET gas_monto_clp = 0 WHERE gas_id = (SELECT gas_id FROM gasto WHERE gas_descripcion = 'Arriendo de sistema de sonido line array');
    RAISE EXCEPTION 'FALLA CHECK monto';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  Monto 0 rechazado (CHECK)';
END $$;

DO $$ BEGIN
    UPDATE contraparte SET con_email = 'camila.soto@gmail.com' WHERE con_id = 3;
    RAISE EXCEPTION 'FALLA UNIQUE email';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'OK  Correo duplicado rechazado (UNIQUE)';
END $$;

-- Caso de control del Hito 1 · una compra registrada en COMPRAS y SAP cuenta una vez
DO $$ DECLARE v_docs INTEGER; v_costo NUMERIC; v_monto NUMERIC; BEGIN
    SELECT COUNT(*), MAX(g.gas_monto_clp) INTO v_docs, v_monto
      FROM gasto g JOIN registro_origen r USING (gas_id)
     WHERE g.gas_id = (SELECT gas_id FROM gasto WHERE gas_descripcion = 'Montaje de escenario y rigging Movistar Arena') AND r.reg_estado = 'VINCULADO';
    SELECT SUM(gas_monto_clp) INTO v_costo FROM gasto WHERE gas_id = (SELECT gas_id FROM gasto WHERE gas_descripcion = 'Montaje de escenario y rigging Movistar Arena') AND gas_estado = 'VALIDADO';
    IF v_docs < 2 OR v_costo <> v_monto THEN RAISE EXCEPTION 'FALLA control compras+SAP'; END IF;
    RAISE NOTICE 'OK  El montaje de Movistar Arena tiene % documentos y aporta % CLP al costo una sola vez', v_docs, v_costo;
END $$;

-- Borrado lógico · el recinto queda inactivo con fecha de baja
DO $$ BEGIN
    UPDATE recinto SET rec_activo = FALSE, rec_fecha_baja = NOW() WHERE rec_id = 11;
    IF NOT EXISTS (SELECT 1 FROM recinto WHERE rec_id = 11 AND NOT rec_activo) THEN
        RAISE EXCEPTION 'FALLA soft delete';
    END IF;
    RAISE NOTICE 'OK  Soft delete de recinto 11 aplicado; la fila se conserva';
END $$;

DO $$ BEGIN
    UPDATE recinto SET rec_activo = FALSE WHERE rec_id = 10;
    RAISE EXCEPTION 'FALLA baja sin fecha';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  Baja lógica sin fecha rechazada (CHECK)';
END $$;

-- ---------------------------------------------------------------------
-- Trigger automático RGN01: el motor resuelve el código de proyecto al cargar
-- ---------------------------------------------------------------------
DO $$ DECLARE v_eve VARCHAR; v_est VARCHAR; BEGIN
    INSERT INTO registro_origen (reg_fuente, reg_id_externo, reg_nro_linea, reg_codigo_recibido,
                                 reg_fecha_documento, reg_monto_documentado_clp, reg_referencia_documento, reg_cargado_por)
    VALUES ('RINDE_GASTOS', 'RG-TEST-1', 1, ' prj-2026-010 ', CURRENT_DATE, 45000, 'Rendición prueba', 'rpinto.contab')
    RETURNING eve_codigo, reg_estado INTO v_eve, v_est;
    IF v_eve <> 'PRJ-2026-010' OR v_est <> 'PENDIENTE' THEN RAISE EXCEPTION 'FALLA trigger resolver'; END IF;
    INSERT INTO registro_origen (reg_fuente, reg_id_externo, reg_nro_linea, reg_codigo_recibido,
                                 reg_fecha_documento, reg_monto_documentado_clp, reg_referencia_documento, reg_cargado_por)
    VALUES ('RINDE_GASTOS', 'RG-TEST-2', 1, 'EVENTO-X', CURRENT_DATE, 45000, 'Rendición prueba', 'rpinto.contab')
    RETURNING eve_codigo, reg_estado INTO v_eve, v_est;
    IF v_eve IS NOT NULL OR v_est <> 'OBSERVADO' THEN RAISE EXCEPTION 'FALLA trigger PROYECTO_INVALIDO'; END IF;
    RAISE NOTICE 'OK  Trigger RGN01 asigna el evento a un código válido y marca PROYECTO_INVALIDO al resto';
END $$;

-- ---------------------------------------------------------------------
-- Procedimientos almacenados
-- ---------------------------------------------------------------------
DO $$ DECLARE v_gas UUID; v_saldo NUMERIC; v_pag UUID; BEGIN
    SELECT gas_id, gas_monto_clp INTO v_gas, v_saldo FROM vw_q2_gasto_sin_pago ORDER BY gas_id LIMIT 1;
    BEGIN
        CALL sp_registrar_pago(v_gas, CURRENT_DATE, v_saldo + 1, 'TRF-SP-1', 'ngarrido.tesoreria', v_pag);
        RAISE EXCEPTION 'FALLA sp_registrar_pago sobrepago';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    CALL sp_registrar_pago(v_gas, CURRENT_DATE, v_saldo, 'TRF-SP-2', 'ngarrido.tesoreria', v_pag);
    IF v_pag IS NULL THEN RAISE EXCEPTION 'FALLA sp_registrar_pago'; END IF;
    RAISE NOTICE 'OK  sp_registrar_pago rechaza el sobrepago y registra el pago exacto';
END $$;

DO $$ DECLARE v_reg UUID; v_gas UUID; v_res VARCHAR; BEGIN
    SELECT reg_id INTO v_reg FROM registro_origen WHERE reg_id_externo = 'RG-TEST-1';
    SELECT gas_id INTO v_gas FROM gasto WHERE gas_descripcion = 'Honorario artístico Valentina Rocha (contrato de booking)';
    CALL sp_conciliar_registro(v_reg, v_gas, 'ngarrido.tesoreria', v_res);  -- gasto de PRJ-2026-001
    IF v_res <> 'PROYECTO_INVALIDO' THEN RAISE EXCEPTION 'FALLA conciliar evento distinto'; END IF;
    RAISE NOTICE 'OK  sp_conciliar_registro no vincula un documento a un gasto de otro evento (%)', v_res;
END $$;

DO $$ DECLARE v_ver BIGINT; v_lineas INTEGER; BEGIN
    CALL sp_nueva_revision_presupuesto('PRJ-2026-010', 'acastro.finanzas', CURRENT_DATE, v_ver);
    SELECT COUNT(*) INTO v_lineas FROM linea_presupuesto WHERE ver_id = v_ver;
    IF v_lineas = 0 THEN RAISE EXCEPTION 'FALLA copia de líneas'; END IF;
    BEGIN
        CALL sp_nueva_revision_presupuesto('PRJ-2026-010', 'acastro.finanzas', CURRENT_DATE, v_ver);
        RAISE EXCEPTION 'FALLA segundo borrador';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RAISE NOTICE 'OK  sp_nueva_revision_presupuesto copia % líneas y no permite dos borradores', v_lineas;
END $$;

DO $$ DECLARE v_res VARCHAR; BEGIN
    CALL sp_cerrar_evento('PRJ-2026-010', v_res);
    IF v_res NOT LIKE 'NO CERRADO%' THEN RAISE EXCEPTION 'FALLA cierre con pendientes'; END IF;
    RAISE NOTICE 'OK  sp_cerrar_evento no cierra con pendientes: %', v_res;
END $$;

-- ---------------------------------------------------------------------
-- Diseño físico (clase 4B y clase C)
-- ---------------------------------------------------------------------
DO $$ BEGIN
    INSERT INTO evento (eve_codigo, rec_id, eve_nombre, eve_tipo_show, eve_fecha_show, eve_aforo_plan, eve_periodo_uso)
    VALUES ('PRJ-2026-099', 2, 'Show superpuesto', 'CONCIERTO', DATE '2026-03-14', 5000,
            tstzrange('2026-03-14 10:00-03', '2026-03-15 02:00-03'));
    RAISE EXCEPTION 'FALLA exclusión';
EXCEPTION WHEN exclusion_violation THEN RAISE NOTICE 'OK  EXCLUDE: dos montajes solapados en Movistar Arena rechazados (tstzrange)';
END $$;

DO $$ BEGIN
    UPDATE registro_origen SET reg_metadata = '{"moneda": "USD"}'
     WHERE reg_id = (SELECT reg_id FROM registro_origen WHERE reg_fuente = 'TARJETA' ORDER BY reg_id_externo LIMIT 1);
    RAISE EXCEPTION 'FALLA JSONB';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK  JSONB: moneda extranjera sin monto original ni tipo de cambio rechazada (CHECK)';
END $$;

DO $$ DECLARE v_gas UUID; v_n INTEGER; v_antes TEXT; BEGIN
    v_gas := (SELECT gas_id FROM gasto WHERE gas_estado = 'PENDIENTE' ORDER BY gas_fecha_incurrido LIMIT 1);
    UPDATE gasto SET gas_estado = 'VALIDADO', gas_revisado_por = 'ngarrido.tesoreria', gas_fecha_revision = NOW()
     WHERE gas_id = v_gas;
    SELECT COUNT(*), MAX(aud_antes->>'gas_estado') INTO v_n, v_antes
      FROM auditoria_gasto WHERE gas_id = v_gas AND aud_operacion = 'UPDATE';
    IF v_n <> 1 OR v_antes <> 'PENDIENTE' THEN RAISE EXCEPTION 'FALLA auditoría'; END IF;
    RAISE NOTICE 'OK  Auditoría: el cambio de estado quedó registrado con la versión anterior (%)', v_antes;
END $$;

DO $$ DECLARE v_part TEXT; BEGIN
    INSERT INTO corte_venta (eve_codigo, con_id, cor_instante, cor_entradas_acumuladas, cor_bruto_acumulado_clp, cor_neto_estimado_acumulado_clp)
    VALUES ('PRJ-2027-001', 9, '2027-01-15 23:59-03', 1200, 30000000, 26700000)
    RETURNING tableoid::regclass::text INTO v_part;
    IF v_part <> 'corte_venta_2027' THEN RAISE EXCEPTION 'FALLA partición %', v_part; END IF;
    RAISE NOTICE 'OK  Particionamiento: el corte de enero de 2027 quedó en %', v_part;
END $$;

ROLLBACK;
