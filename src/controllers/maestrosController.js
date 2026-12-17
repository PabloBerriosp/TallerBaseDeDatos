/**
 * ============================================================================
 * CONTROLADOR DE ENTIDADES MAESTRAS (MATRIZ CRUD - TAREA T01)
 * ============================================================================
 * Centraliza la configuración declarativa de todos los mantenedores base del sistema
 * utilizando la fábrica genérica `crearMantenedor`:
 * 1. Recintos (lugares físicos donde se realizan los shows).
 * 2. Artistas (solistas, bandas, DJs, orquestas o comediantes).
 * 3. Categorías (clasificación contable de COSTO o INGRESO).
 * 4. Contrapartes (proveedores, clientes o ticketeras: Persona Natural u Organización).
 * 5. Eventos (proyectos/shows principales del negocio).
 *
 * Cada configuración define: rutas, clave primaria, campos de borrado lógico,
 * columnas visibles en tabla, validaciones de formulario y scripts dinámicos.
 */

// --- Fábrica genérica de CRUD y Modelos asociados ---
const { crearMantenedor } = require('./mantenedorController');
const recintoModel = require('../models/recintoModel');
const artistaModel = require('../models/artistaModel');
const categoriaModel = require('../models/categoriaModel');
const contraparteModel = require('../models/contraparteModel');
const eventoModel = require('../models/eventoModel');

/**
 * Helper utilitario para transformar strings en constantes (ej. 'CENTRO_EVENTOS')
 * a un formato de opciones compatible con selectores HTML ({ value, label }),
 * reemplazando guiones bajos por espacios para mejorar la lectura.
 *
 * @param {...string} valores - Lista de códigos internos.
 * @returns {Array<{value: string, label: string}>}
 */
const lista = (...valores) =>
  valores.map((v) => ({ value: v, label: v.replace(/_/g, ' ') }));

// ============================================================================
// 1. MANTENEDOR DE RECINTOS
// ============================================================================
const recintos = crearMantenedor({
  titulo: 'Recintos',
  singular: 'Recinto',
  ruta: '/recintos',
  pk: 'rec_id',
  campoActivo: 'rec_activo',       // Columna booleana para soft-delete (borrado lógico)
  campoBaja: 'rec_fecha_baja',     // Marca de tiempo cuando se desactiva el registro
  modelo: recintoModel,

  // Columnas que se renderizan en la vista de listado (tabla principal)
  columnas: [
    { campo: 'rec_id', etiqueta: 'ID' },
    { campo: 'rec_nombre', etiqueta: 'Nombre' },
    { campo: 'rec_tipo', etiqueta: 'Tipo' },
    { campo: 'com_nombre', etiqueta: 'Comuna' },
    { campo: 'com_ciudad', etiqueta: 'Ciudad' },
    { campo: 'rec_capacidad', etiqueta: 'Capacidad', tipo: 'num' },
    { campo: 'eventos', etiqueta: 'Eventos', tipo: 'num' }, // Contador de eventos asociados
  ],

  // Definición de inputs, tipos y reglas de validación para crear/editar
  campos: [
    { campo: 'rec_nombre', etiqueta: 'Nombre', requerido: true, max: 120 },
    {
      campo: 'rec_tipo',
      etiqueta: 'Tipo de recinto',
      tipo: 'select',
      requerido: true,
      opciones: lista('TEATRO', 'CENTRO_EVENTOS', 'ESTADIO', 'PARQUE', 'ARENA')
    },
    { campo: 'rec_calle', etiqueta: 'Calle', requerido: true, max: 120 },
    { campo: 'rec_numero', etiqueta: 'Número', max: 10, ayuda: 'Dejar vacío si es S/N' },
    {
      campo: 'com_id',
      etiqueta: 'Comuna',
      tipo: 'select',
      requerido: true,
      cargarOpciones: recintoModel.opcionesComuna, // Carga dinámica desde BD
      ayuda: 'La ciudad se obtiene de la comuna (tabla COMUNA, FNBC)' // Normalización: evita redundancia de ciudad
    },
    { campo: 'rec_capacidad', etiqueta: 'Capacidad', tipo: 'num', requerido: true, min: 1 },
  ],
});

// ============================================================================
// 2. MANTENEDOR DE ARTISTAS
// ============================================================================
const artistas = crearMantenedor({
  titulo: 'Artistas',
  singular: 'Artista',
  ruta: '/artistas',
  pk: 'art_id',
  campoActivo: 'art_activo',
  campoBaja: 'art_fecha_baja',
  modelo: artistaModel,

  columnas: [
    { campo: 'art_id', etiqueta: 'ID' },
    { campo: 'art_nombre_artistico', etiqueta: 'Nombre artístico' },
    { campo: 'art_tipo_acto', etiqueta: 'Tipo de acto' },
    { campo: 'art_pais', etiqueta: 'País' },
    { campo: 'eventos', etiqueta: 'Eventos', tipo: 'num' },
  ],

  campos: [
    { campo: 'art_nombre_artistico', etiqueta: 'Nombre artístico', requerido: true, max: 120 },
    {
      campo: 'art_tipo_acto',
      etiqueta: 'Tipo de acto',
      tipo: 'select',
      requerido: true,
      opciones: lista('SOLISTA', 'BANDA', 'DJ', 'ORQUESTA', 'COMEDIANTE')
    },
    {
      campo: 'art_pais',
      etiqueta: 'País (ISO 2 letras)',
      requerido: true,
      max: 2,
      patron: '[A-Za-z]{2}' // Exige código ISO 3166-1 alfa-2 (ej. CL, AR, US)
    },
  ],
});

// ============================================================================
// 3. MANTENEDOR DE CATEGORÍAS CONTABLES
// ============================================================================
const categorias = crearMantenedor({
  titulo: 'Categorías',
  singular: 'Categoría',
  ruta: '/categorias',
  pk: 'cat_id',
  campoActivo: 'cat_activo',
  campoBaja: 'cat_fecha_baja',
  modelo: categoriaModel,

  columnas: [
    { campo: 'cat_codigo', etiqueta: 'Código' },
    { campo: 'cat_nombre', etiqueta: 'Nombre' },
    { campo: 'cat_naturaleza', etiqueta: 'Naturaleza' }, // Define si aparece en Gastos (COSTO) o Ingresos (INGRESO)
    { campo: 'gastos', etiqueta: 'Gastos asociados', tipo: 'num' },
  ],

  campos: [
    { campo: 'cat_codigo', etiqueta: 'Código', requerido: true, max: 10, ayuda: 'Formato COS-01 o ING-01' },
    { campo: 'cat_nombre', etiqueta: 'Nombre', requerido: true, max: 80 },
    {
      campo: 'cat_naturaleza',
      etiqueta: 'Naturaleza',
      tipo: 'select',
      requerido: true,
      opciones: lista('COSTO', 'INGRESO')
    },
  ],
});

// ============================================================================
// 4. MANTENEDOR DE CONTRAPARTES (MODELO SUPERTIPO / SUBTIPO)
// ============================================================================
const contrapartes = crearMantenedor({
  titulo: 'Contrapartes',
  singular: 'Contraparte',
  ruta: '/contrapartes',
  pk: 'con_id',
  campoActivo: 'con_activo',
  campoBaja: 'con_fecha_baja',
  modelo: contraparteModel,

  // Valores precargados al abrir el formulario de creación
  valoresIniciales: { con_pais: 'CL', con_tipo: 'OR', org_es_ticketera: 'false' },

  columnas: [
    { campo: 'con_id', etiqueta: 'ID' },
    { campo: 'con_nombre', etiqueta: 'Nombre' },
    { campo: 'tipo_detalle', etiqueta: 'Subtipo' },
    { campo: 'con_identificador', etiqueta: 'RUT / ID' },
    { campo: 'con_pais', etiqueta: 'País' },
    { campo: 'con_email', etiqueta: 'Correo' },
    { campo: 'gastos', etiqueta: 'Gastos', tipo: 'num' },
  ],

  campos: [
    // Discriminador de herencia: una vez creada la contraparte, no puede cambiar entre PN y OR
    {
      campo: 'con_tipo',
      etiqueta: 'Tipo',
      tipo: 'select',
      requerido: true,
      inmutable: true,
      opciones: [
        { value: 'PN', label: 'Persona natural' },
        { value: 'OR', label: 'Organización' }
      ]
    },
    // Atributos comunes (Supertipo CONTRAPARTE)
    { campo: 'con_identificador', etiqueta: 'RUT o identificador', requerido: true, max: 20, ayuda: 'RUT chileno sin puntos: 12345678-9' },
    { campo: 'con_pais', etiqueta: 'País (ISO)', requerido: true, max: 2 },
    { campo: 'con_email', etiqueta: 'Correo', max: 120 },

    // Atributos exclusivos de Persona Natural (Subtipo PN)
    { campo: 'pna_nombres', etiqueta: 'Nombres', max: 80, grupo: 'PN' },
    { campo: 'pna_apellidos', etiqueta: 'Apellidos', max: 80, grupo: 'PN' },

    // Atributos exclusivos de Organización (Subtipo OR)
    { campo: 'con_nombre', etiqueta: 'Nombre de fantasía', max: 150, grupo: 'OR' },
    { campo: 'org_razon_social', etiqueta: 'Razón social', max: 150, grupo: 'OR' },
    {
      campo: 'org_es_ticketera',
      etiqueta: '¿Es ticketera?',
      tipo: 'select',
      grupo: 'OR',
      opciones: [{ value: 'false', label: 'No' }, { value: 'true', label: 'Sí' }]
    },
  ],

  // Script cliente inyectado en el HTML: alterna dinámicamente la visibilidad de los campos
  // pertenecientes al subtipo seleccionado ('PN' o 'OR') para evitar confusión al usuario.
  scriptFormulario: `<script>
    const sel = document.querySelector('[name=con_tipo]');
    const sync = () => {
      document.querySelectorAll('.grupo-PN').forEach(e => e.style.display = sel.value === 'PN' ? '' : 'none');
      document.querySelectorAll('.grupo-OR').forEach(e => e.style.display = sel.value === 'OR' ? '' : 'none');
    };
    sel.addEventListener('change', sync); sync();
  </script>`,
});

// ============================================================================
// 5. MANTENEDOR DE EVENTOS (PROYECTOS)
// ============================================================================
const eventos = crearMantenedor({
  titulo: 'Eventos',
  singular: 'Evento',
  ruta: '/eventos',
  pk: 'eve_codigo', // Clave primaria natural (ej. 'PRJ-2026-001') en lugar de ID autoincremental
  campoActivo: 'eve_activo',
  campoBaja: 'eve_fecha_baja',
  modelo: eventoModel,
  valoresIniciales: { eve_estado: 'PLANIFICADO' },

  /**
   * Acción personalizada por fila en la tabla de eventos (Tarea T10 del flujo BPMN).
   * Renderiza un botón rápido "Cerrar" solo si el evento sigue activo ('PLANIFICADO' o 'EN_EJECUCION'),
   * el cual invoca un procedimiento almacenado en BD para consolidar el cierre del proyecto.
   */
  accionExtra: (f) => (
    ['PLANIFICADO', 'EN_EJECUCION'].includes(f.eve_estado)
      ? `<form method="post" action="/eventos/${encodeURIComponent(f.eve_codigo)}/cerrar" class="inline">
           <button class="btn chico">Cerrar</button>
         </form>`
      : ''
  ),

  columnas: [
    { campo: 'eve_codigo', etiqueta: 'Código' },
    { campo: 'eve_nombre', etiqueta: 'Nombre' },
    { campo: 'eve_tipo_show', etiqueta: 'Tipo' },
    { campo: 'eve_fecha_show', etiqueta: 'Fecha', tipo: 'fecha' },
    { campo: 'rec_nombre', etiqueta: 'Recinto' },
    { campo: 'artistas', etiqueta: 'Artistas' },
    { campo: 'eve_estado', etiqueta: 'Estado' },
  ],

  campos: [
    {
      campo: 'eve_codigo',
      etiqueta: 'Código de proyecto',
      requerido: true,
      inmutable: true, // Al ser la PK referenciada por gastos e ingresos, no se permite editar tras crearse
      max: 12,
      patron: 'PRJ-[0-9]{4}-[0-9]{3}',
      ayuda: 'Formato PRJ-AAAA-NNN; no puede cambiarse después'
    },
    { campo: 'eve_nombre', etiqueta: 'Nombre del show', requerido: true, max: 150 },
    { campo: 'rec_id', etiqueta: 'Recinto', tipo: 'select', requerido: true, cargarOpciones: recintoModel.opciones },
    {
      campo: 'eve_tipo_show',
      etiqueta: 'Tipo de show',
      tipo: 'select',
      requerido: true,
      opciones: lista('CONCIERTO', 'FESTIVAL', 'STANDUP', 'TRIBUTO')
    },
    { campo: 'eve_fecha_show', etiqueta: 'Fecha del show', tipo: 'fecha', requerido: true },
    { campo: 'eve_aforo_plan', etiqueta: 'Aforo planificado', tipo: 'num', requerido: true, min: 1 },
    {
      campo: 'eve_estado',
      etiqueta: 'Estado',
      tipo: 'select',
      requerido: true,
      opciones: lista('PLANIFICADO', 'EN_EJECUCION', 'CERRADO', 'CANCELADO')
    },
  ],
});

// Exporta todos los mantenedores configurados para ser montados en el enrutador principal
module.exports = { recintos, artistas, categorias, contrapartes, eventos };