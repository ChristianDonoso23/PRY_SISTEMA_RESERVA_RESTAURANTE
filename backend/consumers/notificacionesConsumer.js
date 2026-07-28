/**
 * -------------------------------------------------------------
 * consumers/notificacionesConsumer.js
 * -------------------------------------------------------------
 * Simula el envío de una notificación al cliente (email/SMS) cada vez
 * que se crea, finaliza o factura una reserva.
 *
 * - "Competing consumers": se pueden levantar varias instancias de este
 *   mismo consumidor (varios contenedores) y RabbitMQ reparte los
 *   mensajes en round-robin entre ellas automáticamente.
 * - Confirmación manual (ACK/NACK): si la notificación "falla"
 *   (simulado aleatoriamente), se hace NACK sin requeue, y el mensaje
 *   cae a la DLQ configurada en el setup (dlq.notificaciones).
 *
 * Ejecutar: node backend/consumers/notificacionesConsumer.js
 */
require('dotenv').config();
const { getChannel, QUEUES } = require('../config/rabbitmq');

const NOMBRE_CONSUMIDOR = process.env.INSTANCE_NAME || 'notificaciones-worker';

function log(msg) {
    console.log(`[${NOMBRE_CONSUMIDOR}] ${msg}`);
}

async function simularEnvioNotificacion(evento) {
    // Simula latencia real de un proveedor de email/SMS
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Simula un 20% de fallos (proveedor caído, correo inválido, etc.)
    const falla = Math.random() < 0.2;
    if (falla) throw new Error('Fallo simulado del proveedor de notificaciones');

    log(`Notificación enviada a "${evento.nombre_cliente || evento.cliente_id}" -> ${evento.routingKey}`);
}

(async () => {
    const ch = await getChannel();

    // Un consumidor procesa un mensaje a la vez antes de pedir el siguiente
    // (útil para observar el estado "unacked" en la UI de RabbitMQ)
    ch.prefetch(1);

    log(`Escuchando la cola "${QUEUES.NOTIFICACIONES}"...`);

    ch.consume(QUEUES.NOTIFICACIONES, async (msg) => {
        if (!msg) return;

        const evento = JSON.parse(msg.content.toString());
        evento.routingKey = msg.fields.routingKey;

        try {
            await simularEnvioNotificacion(evento);
            ch.ack(msg);
        } catch (error) {
            log(`Rechazado (${error.message}) -> enviado a DLQ`);
            // requeue: false -> el mensaje NO vuelve a la misma cola,
            // se enruta a la Dead-Letter Queue configurada
            ch.nack(msg, false, false);
        }
    });
})().catch((err) => {
    console.error('Error en notificacionesConsumer:', err);
    process.exit(1);
});
