/**
 * ============================================================================
 * CONFIGURACIÓN Y CONEXIÓN A BASE DE DATOS (POSTGRESQL)
 * ============================================================================
 * Centraliza la creación del pool de conexiones usando el paquete 'pg'.
 * - Soporta conexión mediante URL única (entornos Cloud: Neon, Supabase, Render)
 *   o mediante variables individuales (entorno local).
 * - Valida el nombre del esquema (schema) para prevenir inyección SQL.
 * - Exporta una función única `query()` basada en consultas parametrizadas.
 */

// Carga las variables definidas en el archivo local .env hacia process.env
require('dotenv').config();
const { Pool } = require('pg');

// ----------------------------------------------------------------------------
// 1. VALIDACIÓN DEL ESQUEMA (SCHEMA)
// ----------------------------------------------------------------------------
// Usa el esquema definido en entorno o 'productora' por defecto.
const esquema = process.env.DB_SCHEMA || 'productora';

// Validación estricta (solo minúsculas, números y guion bajo, sin empezar por número).
// Es indispensable porque `SET search_path` no admite parámetros ($1) y se interpola directo.
if (!/^[a-z_][a-z0-9_]*$/.test(esquema)) {
  throw new Error('DB_SCHEMA contiene caracteres no permitidos');
}

// ----------------------------------------------------------------------------
// 2. CONFIGURACIÓN DE CREDENCIALES (CLOUD VS. LOCAL)
// ----------------------------------------------------------------------------
let config;

if (process.env.DATABASE_URL) {
  // MODO NUBE: Se entrega una única cadena de conexión (ej. postgres://user:pass@host/db)
  config = {
    connectionString: process.env.DATABASE_URL,
    // En proveedores cloud SSL suele ser obligatorio; se activa por defecto salvo que se indique 'false'
    ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
  };
} else {
  // MODO LOCAL: Requiere cada parámetro de conexión por separado
  const requeridas = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
  
  // Verifica que no falte ninguna variable crítica antes de intentar conectar
  const faltantes = requeridas.filter((v) => !process.env[v]);
  if (faltantes.length) {
    throw new Error(`Faltan variables de entorno: ${faltantes.join(', ')}. Copie .env.example como .env`);
  }

  config = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    // En local SSL suele estar desactivado; solo se enciende si DB_SSL es explícitamente 'true'
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  };
}

// ----------------------------------------------------------------------------
// 3. INICIALIZACIÓN DEL POOL DE CONEXIONES
// ----------------------------------------------------------------------------
// Mantiene hasta 10 conexiones simultáneas abiertas y reutilizables para mejorar el rendimiento
const pool = new Pool({ ...config, max: 10 });

// Evento que se dispara cada vez que el pool abre una nueva conexión física con PostgreSQL:
// Configura la ruta de búsqueda para que las tablas se busquen primero en el esquema del proyecto
// y luego en 'public' como respaldo.
pool.on('connect', (client) => client.query(`SET search_path TO ${esquema}, public`));

// ----------------------------------------------------------------------------
// 4. INTERFAZ DE CONSULTAS SEGURAS
// ----------------------------------------------------------------------------
/**
 * Única puerta de acceso recomendada para ejecutar consultas SQL en el proyecto.
 * Utiliza consultas parametrizadas ($1, $2...) mediante el protocolo extendido de PostgreSQL,
 * garantizando que los datos del usuario nunca se interpreten como código SQL (anti SQL Injection).
 *
 * @param {string} texto - Sentencia SQL con marcadores de posición (ej. 'SELECT * FROM gastos WHERE gas_id = $1').
 * @param {Array<any>} [parametros=[]] - Arreglo con los valores que reemplazarán a $1, $2, etc.
 * @returns {Promise<import('pg').QueryResult>} Resultado de la consulta (filas afectadas, rows, etc.).
 */
function query(texto, parametros = []) {
  return pool.query(texto, parametros);
}

// Exporta tanto el helper `query` (uso habitual) como el `pool` (útil para transacciones o cierre limpio)
module.exports = { query, pool };