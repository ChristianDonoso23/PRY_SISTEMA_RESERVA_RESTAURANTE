const MongoReserva = require('../models/mongo/Reserva');

// Centraliza el patrón repetido en reservaController.js: una reserva se
// puede referenciar por su _id de Mongo (autoritativo) o por su mysql_id
// (usado por el frontend/dashboard, que históricamente hablaba con MySQL).
async function resolverReserva(id) {
    let reserva = null;

    if (typeof id === 'string' && id.match(/^[0-9a-fA-F]{24}$/)) {
        reserva = await MongoReserva.findById(id);
    }

    if (!reserva) {
        reserva = await MongoReserva.findOne({ mysql_id: Number(id) || -1 });
    }

    return reserva;
}

module.exports = { resolverReserva };
