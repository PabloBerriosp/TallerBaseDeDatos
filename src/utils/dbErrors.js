// Traduce los errores que levanta el motor (la BD "se protege a sí misma")
// a mensajes legibles para la interfaz.
const MENSAJES_RESTRICCION = {
  uq_recinto_nombre_comuna: 'Ya existe un recinto con ese nombre en esa comuna.',
  ex_evento_recinto_periodo: 'El recinto ya tiene otro evento con montaje en esas fechas.',
  ck_registro_metadata_moneda: 'Un documento en moneda extranjera debe indicar monto original y tipo de cambio.',
  uq_artista_nombre: 'Ya existe un artista con ese nombre artístico.',
  uq_categoria_codigo: 'Ya existe una categoría con ese código.',
  uq_contraparte_identificador: 'Ya existe una contraparte con ese identificador (RUT) en ese país.',
  uq_contraparte_email: 'Ese correo ya está registrado para otra contraparte.',
  pk_evento: 'Ya existe un evento con ese código de proyecto.',
  ck_contraparte_rut: 'El RUT debe tener el formato 12345678-9 (sin puntos).',
  ck_evento_codigo: 'El código de proyecto debe tener el formato PRJ-AAAA-NNN.',
  ck_categoria_codigo: 'El código de categoría debe tener el formato COS-01 o ING-01.',
  ck_gasto_revision: 'El revisor debe ser distinto de quien preparó el gasto (RGN04).',
  ck_gasto_honorarios: 'Un gasto de honorarios requiere referencia de contrato (RGN07).',
  ck_gasto_anulacion: 'Debe indicar el motivo de la anulación.',
  uq_registro_origen_linea: 'Esa línea documental (fuente, N° de documento y línea) ya fue cargada (RGN02).',
  uq_pago_gasto_referencia: 'Ya existe un pago con esa referencia de transferencia.',
  ck_version_validacion: 'La revisión debe validarla una persona distinta de quien la preparó.',
  uq_version_presupuesto_numero: 'Ya existe una versión con ese número para el evento.',
};

function traducirError(err) {
  if (!err || !err.code) return 'Error inesperado. Intente nuevamente.';
  const porNombre = err.constraint && MENSAJES_RESTRICCION[err.constraint];
  switch (err.code) {
    case '23505':
      return porNombre || 'El registro ya existe (valor duplicado).';
    case '23503':
      return 'La operación referencia un registro inexistente o que aún tiene registros asociados.';
    case '23502':
      return `Falta un dato obligatorio (${err.column || 'campo requerido'}).`;
    case '23P01':
      return porNombre || 'El registro se superpone con otro existente.';
    case '23514':
      // Las reglas de negocio de los triggers traen su propio mensaje (RGNxx: ...)
      return porNombre || err.message;
    case '42501':
      return 'Su rol de base de datos no tiene permiso para esta operación.';
    case '22P02':
    case '22007':
    case '22008':
      return 'Uno de los valores no tiene el formato esperado.';
    case '22001':
      return 'Uno de los textos excede el largo permitido.';
    default:
      return 'Error al acceder a la base de datos.';
  }
}

module.exports = { traducirError };
