/**
 * ============================================================================
 * TRADUCTOR DE ERRORES DE POSTGRESQL A MENSAJES DE INTERFAZ
 * ============================================================================
 * Convierte excepciones técnicas del motor de base de datos (códigos SQLSTATE
 * y nombres de restricciones/constraints) en mensajes claros para el usuario final.
 *
 * Filosofía de diseño ("la BD se protege a sí misma"):
 * - Las reglas de unicidad, formato, exclusión y negocio viven en PostgreSQL
 *   (constraints UNIQUE, CHECK, EXCLUDE y triggers RGNxx).
 * - Cuando el motor rechaza una operación, este módulo intercepta el error
 *   y entrega una explicación comprensible en la vista (HTTP 422 / alertas).
 */

/**
 * Diccionario que mapea el nombre exacto de cada restricción (`err.constraint`)
 * definida en el esquema SQL con su mensaje amigable correspondiente.
 *
 * Prefijos utilizados en el esquema:
 * - `pk_*` : Clave primaria duplicada (Primary Key).
 * - `uq_*` : Valor único duplicado (Unique Constraint).
 * - `ck_*` : Regla de dominio o negocio incumplida (Check Constraint).
 * - `ex_*` : Solapamiento temporal/espacial rechazado (Exclusion Constraint).
 */
const MENSAJES_RESTRICCION = {
  // --- Recintos y Eventos ---
  uq_recinto_nombre_comuna: 'Ya existe un recinto con ese nombre en esa comuna.',
  ex_evento_recinto_periodo: 'El recinto ya tiene otro evento con montaje en esas fechas.',
  pk_evento: 'Ya existe un evento con ese código de proyecto.',
  ck_evento_codigo: 'El código de proyecto debe tener el formato PRJ-AAAA-NNN.',

  // --- Artistas, Categorías y Contrapartes ---
  uq_artista_nombre: 'Ya existe un artista con ese nombre artístico.',
  uq_categoria_codigo: 'Ya existe una categoría con ese código.',
  ck_categoria_codigo: 'El código de categoría debe tener el formato COS-01 o ING-01.',
  uq_contraparte_identificador: 'Ya existe una contraparte con ese identificador (RUT) en ese país.',
  uq_contraparte_email: 'Ese correo ya está registrado para otra contraparte.',
  ck_contraparte_rut: 'El RUT debe tener el formato 12345678-9 (sin puntos).',

  // --- Gastos, Pagos y Documentos de Origen ---
  ck_gasto_revision: 'El revisor debe ser distinto de quien preparó el gasto (RGN04).',
  ck_gasto_honorarios: 'Un gasto de honorarios requiere referencia de contrato (RGN07).',
  ck_gasto_anulacion: 'Debe indicar el motivo de la anulación.',
  ck_registro_metadata_moneda: 'Un documento en moneda extranjera debe indicar monto original y tipo de cambio.',
  uq_registro_origen_linea: 'Esa línea documental (fuente, N° de documento y línea) ya fue cargada (RGN02).',
  uq_pago_gasto_referencia: 'Ya existe un pago con esa referencia de transferencia.',

  // --- Presupuestos Versionados ---
  ck_version_validacion: 'La revisión debe validarla una persona distinta de quien la preparó.',
  uq_version_presupuesto_numero: 'Ya existe una versión con ese número para el evento.',
};

/**
 * Traduce un objeto de error lanzado por el driver `pg` (node-postgres) a un
 * mensaje legible para mostrar en formularios o alertas de redirección.
 *
 * Prioridad de resolución:
 * 1. Busca coincidencia exacta por nombre de restricción (`err.constraint`) en `MENSAJES_RESTRICCION`.
 * 2. Si no existe o no aplica, evalúa el código estándar SQLSTATE (`err.code`).
 * 3. Como respaldo final, entrega un mensaje genérico sin exponer detalles técnicos sensibles.
 *
 * @param {Error & {code?: string, constraint?: string, column?: string}} err - Error capturado desde PostgreSQL.
 * @returns {string} Mensaje descriptivo listo para renderizar en la UI.
 */
function traducirError(err) {
  // Si el error no proviene del motor SQL (no tiene SQLSTATE), retorna mensaje genérico
  if (!err || !err.code) return 'Error inesperado. Intente nuevamente.';

  // Intenta obtener el mensaje específico asociado a la restricción violada
  const porNombre = err.constraint && MENSAJES_RESTRICCION[err.constraint];

  switch (err.code) {
    // --- Clase 23: Violaciones de integridad referencial y restricciones ---
    case '23505': // unique_violation (UNIQUE o PRIMARY KEY)
      return porNombre || 'El registro ya existe (valor duplicado).';

    case '23503': // foreign_key_violation (FK inexistente o con hijos dependientes)
      return 'La operación referencia un registro inexistente o que aún tiene registros asociados.';

    case '23502': // not_null_violation (Columna obligatoria recibiendo NULL)
      return `Falta un dato obligatorio (${err.column || 'campo requerido'}).`;

    case '23P01': // exclusion_violation (ej. solapamiento de fechas en un mismo recinto)
      return porNombre || 'El registro se superpone con otro existente.';

    case '23514': // check_violation (Restricciones CHECK o excepciones lanzadas desde triggers)
      // Si no está en el diccionario, usa `err.message` porque los triggers traen mensajes propios (RGNxx: ...)
      return porNombre || err.message;

    // --- Clase 42: Errores de permisos o sintaxis ---
    case '42501': // insufficient_privilege (Rol de BD sin permisos sobre tabla/procedimiento)
      return 'Su rol de base de datos no tiene permiso para esta operación.';

    // --- Clase 22: Errores de formato o tipo de dato ---
    case '22P02': // invalid_text_representation (ej. texto enviado en campo numérico)
    case '22007': // invalid_datetime_format (ej. fecha mal formada)
    case '22008': // datetime_field_overflow (ej. fecha fuera de rango, mes 13)
      return 'Uno de los valores no tiene el formato esperado.';

    case '22001': // string_data_right_truncation (Texto supera el límite VARCHAR(n))
      return 'Uno de los textos excede el largo permitido.';

    // --- Respaldo para cualquier otro código SQLSTATE no contemplado ---
    default:
      return 'Error al acceder a la base de datos.';
  }
}

module.exports = { traducirError };