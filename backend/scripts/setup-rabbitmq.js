/**
 * -------------------------------------------------------------
 * scripts/setup-rabbitmq.js
 * -------------------------------------------------------------
 * Crea toda la topología de RabbitMQ para el proyecto:
 * - Exchange de tópicos "restaurante.events" (enruta por patrón).
 * - Dead-Letter Exchange "restaurante.dlx".
 * - Cola "notificaciones.q": recibe reserva.* y factura.* (competing
 *   consumers -> simula envío de confirmaciones al cliente).
 * - Cola "auditoria.q": recibe TODO (#) para trazabilidad transversal.
 * - Cola "reservas.expiracion.q": NO se enlaza al exchange; se publica
 *   directo a ella con TTL por mensaje para auto-expirar reservas
 *   pendientes (Parte 6 del Lab 5: TTL -> DLQ por expiración).
 *
 * Ejecutar una sola vez (o cada vez que cambie la topología):
 *   npm run setup:rabbit
 */
const { getChannel, EVENTS_EXCHANGE, DLX_EXCHANGE, QUEUES, DLQS } = require('../config/rabbitmq');

(async () => {
    const ch = await getChannel();

    // 1) Exchanges (durables -> sobreviven reinicios)
    await ch.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
    await ch.assertExchange(DLX_EXCHANGE, 'topic', { durable: true });

    // 2) Cola de notificaciones (competing consumers)
    await ch.assertQueue(QUEUES.NOTIFICACIONES, {
        durable: true,
        arguments: {
            'x-dead-letter-exchange': DLX_EXCHANGE,
            'x-dead-letter-routing-key': DLQS.NOTIFICACIONES,
        },
    });
    await ch.bindQueue(QUEUES.NOTIFICACIONES, EVENTS_EXCHANGE, 'reserva.*');
    await ch.bindQueue(QUEUES.NOTIFICACIONES, EVENTS_EXCHANGE, 'factura.*');

    // 3) Cola de auditoría (transversal, recibe todos los eventos)
    await ch.assertQueue(QUEUES.AUDITORIA, {
        durable: true,
        arguments: {
            'x-dead-letter-exchange': DLX_EXCHANGE,
            'x-dead-letter-routing-key': DLQS.AUDITORIA,
        },
    });
    await ch.bindQueue(QUEUES.AUDITORIA, EVENTS_EXCHANGE, '#');

    // 4) Cola de expiración de reservas (recibe mensajes directos con TTL,
    //    no está enlazada al exchange de tópicos)
    await ch.assertQueue(QUEUES.EXPIRACION_RESERVAS, {
        durable: true,
        arguments: {
            'x-dead-letter-exchange': DLX_EXCHANGE,
            'x-dead-letter-routing-key': DLQS.EXPIRACION_RESERVAS,
        },
    });

    // 5) Colas DLQ, enlazadas al DLX por su routing key correspondiente
    for (const dlq of Object.values(DLQS)) {
        await ch.assertQueue(dlq, { durable: true });
        await ch.bindQueue(dlq, DLX_EXCHANGE, dlq);
    }

    console.log('Setup completo: exchanges, colas, bindings y DLQs del restaurante creadas.');
    await ch.close();
    process.exit(0);
})().catch((err) => {
    console.error('Setup error:', err);
    process.exit(1);
});
