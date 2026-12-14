const path = require('path');
const express = require('express');
const rutas = require('./routes');

const app = express();

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(rutas);

app.use((req, res) => res.status(404).send('Página no encontrada'));

// Manejador de errores: registra el detalle en el servidor y no lo expone al cliente.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.code === '22P02') return res.status(404).send('Registro no encontrado');  // id con formato inválido
  console.error(err);
  res.status(500).send('Ocurrió un error interno. Revise el registro del servidor.');
});

module.exports = app;
