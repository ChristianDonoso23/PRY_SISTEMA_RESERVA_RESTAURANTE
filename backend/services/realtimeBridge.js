/**
 * -------------------------------------------------------------
 * services/realtimeBridge.js
 * -------------------------------------------------------------
 * FASE AVANZADA (opcional): resuelve un problema real de escalar el
 * backend horizontalmente (Lab 6) cuando el servidor usa WebSockets
 * con estado en memoria (Lab de este proyecto, socketHandler.js).
 *
 * Problema: con 2+ réplicas de backend detrás del balanceador, si la
 * réplica A crea una reserva y hace io.emit(...), solo los clientes
 * conectados a la réplica A se enteran. Los clientes conectados a la
 * réplica B no reciben el evento.
 *
 * Solución (sin Redis, reutilizando RabbitMQ que ya está en el
 * proyecto por el Lab 5): cada réplica crea, al arrancar, una cola
 * EXCLUSIVA Y AUTO-GENERADA enlazada al exchange de tópicos con los
 * patrones de eventos "en tiempo real" que le interesan. Cuando llega
 * un mensaje, la réplica lo re-emite a SUS clientes conectados vía
 * io.emit(). Así, sin importar qué réplica atendió la petición HTTP
 * original, TODAS las réplicas terminan emitiendo el evento.
 *
 * Uso en server.js (después de registerSocketHandler(io)):
 *   const { iniciarRealtimeBridge } = require('./services/realtimeBridge');
 *   iniciarRealtimeBridge(io);
 */
const { getChannel, EVENTS_EXCHANGE } = require('../config/rabbitmq');

// Patrones de eventos que deben reflejarse en tiempo real en TODAS las réplicas
const PATRONES_REALTIME = ['reserva.expirada', 'reserva.finalizada', 'reserva.por_cobrar'];

async function iniciarRealtimeBridge(io) {
    const ch = await getChannel();

    // Cola exclusiva y auto-eliminada: cada réplica tiene la SUYA propia,
    // no compiten entre sí (a diferencia de notificaciones.q). Es el mismo
    // patrón "fanout a todos los suscriptores" usado por la cola
    // campus.alerts.q del Lab 5, pero aquí una cola por instancia.
    const { queue } = await ch.assertQueue('', { exclusive: true, autoDelete: true });

    for (const patron of PATRONES_REALTIME) {
        await ch.bindQueue(queue, EVENTS_EXCHANGE, patron);
    }

    ch.consume(
        queue,
        (msg) => {
            if (!msg) return;
            const evento = JSON.parse(msg.content.toString());
            const routingKey = msg.fields.routingKey;

            if (routingKey === 'reserva.expirada') {
                io.emit('mesa-liberada', { id_mesa: evento.id_mesa, motivo: 'expiracion-automatica' });
            }
            if (routingKey === 'reserva.finalizada') {
                io.emit('mesa-liberada', { id_mesa: evento.id_mesa });
            }
            if (routingKey === 'reserva.por_cobrar') {
                io.emit('mesa-por-cobrar', { id_mesa: evento.id_mesa, id_reserva: evento.id_reserva });
            }

            // No requiere ack porque la cola es exclusiva/autoDelete y su
            // único propósito es notificar en tiempo real (no persistir)
        },
        { noAck: true }
    );

    if (global.logger) {
        global.logger.info(`[RealtimeBridge] Sincronización entre réplicas activa (cola ${queue})`);
    }
}

module.exports = { iniciarRealtimeBridge };
