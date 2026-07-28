/**
 * -------------------------------------------------------------
 * services/eventPublisher.js
 * -------------------------------------------------------------
 * Módulo reutilizable para publicar eventos desde los controladores
 * (reservaController, facturaController, etc.) hacia RabbitMQ.
 *
 * No lanza excepciones hacia arriba: si RabbitMQ no está disponible,
 * se registra el error mediante el logger y la petición HTTP original
 * continúa con normalidad (el broker de mensajes es una mejora de
 * trazabilidad/notificación, no debe tumbar la operación principal).
 */
const { getChannel, EVENTS_EXCHANGE, QUEUES } = require('../config/rabbitmq');

/**
 * Publica un evento de dominio en el exchange de tópicos.
 * @param {string} routingKey - Ej: "reserva.creada", "factura.generada"
 * @param {object} payload - Cuerpo del evento (se serializa a JSON)
 */
async function publicarEvento(routingKey, payload) {
    try {
        const ch = await getChannel();
        const mensaje = {
            ...payload,
            ts: new Date().toISOString(),
        };

        ch.publish(EVENTS_EXCHANGE, routingKey, Buffer.from(JSON.stringify(mensaje)), {
            persistent: true, // el mensaje sobrevive un reinicio del broker
            contentType: 'application/json',
        });

        await ch.waitForConfirms();

        if (global.logger) {
            global.logger.info(`[RabbitMQ] Evento publicado: ${routingKey}`);
        }
    } catch (error) {
        if (global.logger) {
            global.logger.error(`[RabbitMQ] Error al publicar evento ${routingKey}: ${error.message}`);
        } else {
            console.error(`[RabbitMQ] Error al publicar evento ${routingKey}:`, error.message);
        }
    }
}

/**
 * Programa la expiración automática de una reserva pendiente.
 * Publica un mensaje directo a la cola reservas.expiracion.q con un TTL
 * (x-expiration) igual al tiempo restante hasta la fecha de expiración.
 * Si nadie confirma la reserva antes de ese tiempo, el mensaje "muere"
 * por TTL y cae a la DLQ dlq.expiracion (Parte 6 del Lab 5), donde un
 * consumidor la marca como expirada y libera la mesa automáticamente.
 *
 * @param {string|number} idReserva
 * @param {number} idMesa
 * @param {Date|string} expiracion - Fecha/hora en la que expira la reserva
 */
async function programarExpiracionReserva(idReserva, idMesa, expiracion) {
    if (!expiracion) return; // Reservas sin expiración no se programan

    const msRestantes = new Date(expiracion).getTime() - Date.now();
    if (msRestantes <= 0) return; // Ya expirada, no tiene sentido programar

    try {
        const ch = await getChannel();
        const mensaje = { idReserva, idMesa, expiracion, ts: new Date().toISOString() };

        ch.sendToQueue(QUEUES.EXPIRACION_RESERVAS, Buffer.from(JSON.stringify(mensaje)), {
            persistent: true,
            contentType: 'application/json',
            expiration: String(msRestantes), // TTL del mensaje en milisegundos
        });

        await ch.waitForConfirms();

        if (global.logger) {
            global.logger.info(`[RabbitMQ] Expiración programada para reserva ${idReserva} en ${Math.round(msRestantes / 1000)}s`);
        }
    } catch (error) {
        if (global.logger) {
            global.logger.error(`[RabbitMQ] Error al programar expiración de reserva ${idReserva}: ${error.message}`);
        }
    }
}

module.exports = { publicarEvento, programarExpiracionReserva };
