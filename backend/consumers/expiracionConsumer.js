/**
 * -------------------------------------------------------------
 * consumers/expiracionConsumer.js
 * -------------------------------------------------------------
 * Este consumidor escucha la DLQ "dlq.expiracion". Los mensajes llegan
 * aquí SOLOS, sin que nadie los publique directamente: cuando se crea
 * una reserva con fecha de expiración, se publica un mensaje a
 * "reservas.expiracion.q" con un TTL (ver eventPublisher.js ->
 * programarExpiracionReserva). Si nadie confirma la reserva antes de
 * ese tiempo, RabbitMQ mueve el mensaje automáticamente a esta DLQ.
 *
 * Al recibir un mensaje aquí, significa: "esta reserva no fue
 * confirmada a tiempo", así que:
 *   1. Verifica que la reserva siga 'pendiente' (si ya fue confirmada
 *      o finalizada manualmente, no hace nada).
 *   2. La marca como 'finalizada' en MongoDB y MySQL.
 *   3. Publica "reserva.expirada" al exchange principal para que las
 *      réplicas del backend liberen la mesa vía WebSocket
 *      (ver services/realtimeBridge.js).
 *
 * Reemplaza/complementa la limpieza manual de "limpiarExpiradas" que
 * hoy solo se ejecuta cuando alguien intenta reservar la misma mesa.
 *
 * Ejecutar: node backend/consumers/expiracionConsumer.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { getChannel, EVENTS_EXCHANGE, DLQS } = require('../config/rabbitmq');
const MongoReserva = require('../models/mongo/Reserva');
const SqlReserva = require('../models/Reserva');

async function conectarMongo() {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('[expiracion-worker] Conectado a MongoDB');
}

async function procesarExpiracion(evento, ch) {
    const { idReserva, idMesa } = evento;

    // 1. Buscar la reserva vigente (por _id de Mongo o por mysql_id)
    let reserva = null;
    if (String(idReserva).match(/^[0-9a-fA-F]{24}$/)) {
        reserva = await MongoReserva.findById(idReserva);
    }
    if (!reserva) {
        reserva = await MongoReserva.findOne({ mysql_id: Number(idReserva) || -1 });
    }

    if (!reserva || reserva.estado !== 'pendiente') {
        // Ya fue confirmada, finalizada o cancelada manualmente: no hacer nada
        console.log(`[expiracion-worker] Reserva ${idReserva} ya no está pendiente, se ignora`);
        return;
    }

    // 2. Marcar como finalizada (expirada) en ambas bases
    reserva.estado = 'finalizada';
    await reserva.save();

    if (reserva.mysql_id) {
        try {
            await SqlReserva.updateEstado(reserva.mysql_id, 'finalizada');
        } catch (err) {
            console.error(`[expiracion-worker] Error al actualizar MySQL: ${err.message}`);
        }
    }

    console.log(`[expiracion-worker] Reserva ${idReserva} (mesa ${idMesa}) expirada automáticamente`);

    // 3. Avisar a las réplicas del backend para que liberen la mesa en tiempo real
    // (id_mesa/id_reserva en snake_case: es la convención que usa el resto
    // del proyecto y la que lee realtimeBridge.js)
    ch.publish(EVENTS_EXCHANGE, 'reserva.expirada', Buffer.from(JSON.stringify({ id_mesa: idMesa, id_reserva: idReserva })), {
        persistent: true,
        contentType: 'application/json',
    });
}

(async () => {
    await conectarMongo();

    const ch = await getChannel();
    ch.prefetch(1);

    console.log(`[expiracion-worker] Escuchando la cola "${DLQS.EXPIRACION_RESERVAS}"...`);

    ch.consume(DLQS.EXPIRACION_RESERVAS, async (msg) => {
        if (!msg) return;

        const evento = JSON.parse(msg.content.toString());

        try {
            await procesarExpiracion(evento, ch);
            ch.ack(msg);
        } catch (error) {
            console.error(`[expiracion-worker] Error procesando expiración: ${error.message}`);
            // Reintentar más tarde en vez de perder el mensaje
            ch.nack(msg, false, true);
        }
    });
})().catch((err) => {
    console.error('Error en expiracionConsumer:', err);
    process.exit(1);
});
