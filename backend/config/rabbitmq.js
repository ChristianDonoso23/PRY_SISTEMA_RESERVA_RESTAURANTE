/**
 * -------------------------------------------------------------
 * config/rabbitmq.js
 * -------------------------------------------------------------
 * Conexión y constantes de topología para RabbitMQ, siguiendo el
 * mismo patrón trabajado en el Laboratorio 5 (exchange de tópicos +
 * Dead-Letter Exchange), adaptado al dominio de este proyecto:
 * reservas, facturas y notificaciones del restaurante.
 */
const amqp = require('amqplib');

const RABBIT_URL = process.env.RABBIT_URL || 'amqp://espe:espe123@localhost:5672/%2f';

// Exchange principal de eventos del restaurante (topic = enruta por patrón)
const EVENTS_EXCHANGE = 'restaurante.events';

// Exchange para Dead Letters (mensajes rechazados o expirados)
const DLX_EXCHANGE = 'restaurante.dlx';

// Colas de trabajo (competing consumers para notificaciones)
const QUEUES = {
    NOTIFICACIONES: 'notificaciones.q',
    AUDITORIA: 'auditoria.q',
    // Cola especial: NO se enlaza al exchange de eventos. Los mensajes se
    // publican directo a esta cola con un TTL (x-expiration) igual al
    // tiempo restante hasta la hora de expiración de la reserva.
    EXPIRACION_RESERVAS: 'reservas.expiracion.q',
};

const DLQS = {
    NOTIFICACIONES: 'dlq.notificaciones',
    AUDITORIA: 'dlq.auditoria',
    EXPIRACION_RESERVAS: 'dlq.expiracion',
};

let connection = null;
let channel = null;

/**
 * Devuelve un canal AMQP reutilizable (singleton por proceso).
 * Cada proceso Node (API o consumidor) debe llamar a esta función
 * una sola vez y reutilizar el canal para todas sus operaciones.
 */
async function getChannel() {
    if (channel) return channel;

    connection = await amqp.connect(RABBIT_URL);

    connection.on('error', (err) => {
        if (global.logger) global.logger.error(`[RabbitMQ] Error de conexión: ${err.message}`);
    });
    connection.on('close', () => {
        if (global.logger) global.logger.warn('[RabbitMQ] Conexión cerrada');
        channel = null;
        connection = null;
    });

    channel = await connection.createConfirmChannel();
    return channel;
}

module.exports = {
    RABBIT_URL,
    EVENTS_EXCHANGE,
    DLX_EXCHANGE,
    QUEUES,
    DLQS,
    getChannel,
};
