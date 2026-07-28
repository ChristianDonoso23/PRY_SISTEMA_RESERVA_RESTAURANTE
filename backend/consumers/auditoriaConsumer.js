/**
 * -------------------------------------------------------------
 * consumers/auditoriaConsumer.js
 * -------------------------------------------------------------
 * Cola transversal enlazada con el patrón "#": recibe TODOS los eventos
 * del exchange restaurante.events, sin importar el tipo. Es el mismo
 * concepto que la cola "campus.alerts.q" del Laboratorio 5 (Parte 2,
 * Paso 3), aplicado aquí como bitácora central de auditoría.
 *
 * Ejecutar: node backend/consumers/auditoriaConsumer.js
 */
require('dotenv').config();
const { getChannel, QUEUES } = require('../config/rabbitmq');

(async () => {
    const ch = await getChannel();
    ch.prefetch(5); // este consumidor es liviano, puede procesar varios a la vez

    console.log(`[auditoria] Escuchando la cola "${QUEUES.AUDITORIA}" (todos los eventos)...`);

    ch.consume(QUEUES.AUDITORIA, (msg) => {
        if (!msg) return;

        const evento = JSON.parse(msg.content.toString());
        const routingKey = msg.fields.routingKey;

        console.log(`[auditoria] ${routingKey} :: ${JSON.stringify(evento)}`);

        if (global.logger) {
            global.logger.info(`[Auditoria] ${routingKey}: ${JSON.stringify(evento)}`);
        }

        ch.ack(msg);
    });
})().catch((err) => {
    console.error('Error en auditoriaConsumer:', err);
    process.exit(1);
});
