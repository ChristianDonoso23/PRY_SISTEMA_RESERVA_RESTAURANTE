/**
 * -------------------------------------------------------------
 * scripts/reconciliar.js
 * -------------------------------------------------------------
 * MongoDB es la fuente autoritativa de reservas (ver reservaController.js);
 * MySQL se escribe de forma síncrona "best effort" justo después y puede
 * quedar desincronizado si esa segunda escritura falla (ver AUDITORIA.md,
 * sección "Consistencia de datos"). Este script NO se ejecuta
 * automáticamente: es una herramienta manual para detectar y, si se pide
 * explícitamente, reparar esa desincronización.
 *
 * Uso:
 *   node backend/scripts/reconciliar.js            -> solo reporta (dry-run)
 *   node backend/scripts/reconciliar.js --fix       -> además corrige
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectMongo = require('../config/mongo');
const db = require('../config/db');
const MongoReserva = require('../models/mongo/Reserva');
const SqlReserva = require('../models/Reserva');

const FIX = process.argv.includes('--fix');

async function main() {
    await connectMongo();

    const reservasMongo = await MongoReserva.find();
    const reporte = {
        totalMongo: reservasMongo.length,
        faltantesEnMySQL: [],
        estadoDesincronizado: [],
        errores: []
    };

    for (const r of reservasMongo) {
        if (!r.mysql_id) {
            // Nunca se replicó en MySQL (la escritura secundaria falló al crear la reserva)
            reporte.faltantesEnMySQL.push({ mongoId: r._id.toString(), mesa: r.mesa, estado: r.estado });

            if (FIX) {
                try {
                    const nuevoId = await SqlReserva.create({
                        id_mesa: r.mesa,
                        cliente_id: r.cliente_id,
                        nombre_cliente: r.nombre_cliente,
                        expiracion: r.expiracion
                    });
                    await db.query('UPDATE reservas SET estado = ? WHERE id_reserva = ?', [r.estado, nuevoId]);
                    r.mysql_id = nuevoId;
                    await r.save();
                    console.log(`[reconciliar] Creada en MySQL la reserva faltante (Mongo ${r._id} -> MySQL ${nuevoId})`);
                } catch (err) {
                    reporte.errores.push({ mongoId: r._id.toString(), error: err.message });
                    console.error(`[reconciliar] No se pudo crear en MySQL la reserva ${r._id}: ${err.message}`);
                }
            }
            continue;
        }

        const [rows] = await db.query('SELECT estado FROM reservas WHERE id_reserva = ?', [r.mysql_id]);
        const filaSQL = rows[0];

        if (!filaSQL) {
            reporte.faltantesEnMySQL.push({ mongoId: r._id.toString(), mysqlId: r.mysql_id, mesa: r.mesa, estado: r.estado });
            if (FIX) {
                try {
                    await db.query(
                        'INSERT INTO reservas (id_reserva, id_mesa, cliente_id, nombre_cliente, expiracion, estado) VALUES (?, ?, ?, ?, ?, ?)',
                        [r.mysql_id, r.mesa, r.cliente_id, r.nombre_cliente, r.expiracion, r.estado]
                    );
                    console.log(`[reconciliar] Recreada en MySQL la fila borrada/perdida para reserva ${r.mysql_id}`);
                } catch (err) {
                    reporte.errores.push({ mongoId: r._id.toString(), error: err.message });
                }
            }
            continue;
        }

        if (filaSQL.estado !== r.estado) {
            reporte.estadoDesincronizado.push({
                mongoId: r._id.toString(),
                mysqlId: r.mysql_id,
                estadoMongo: r.estado,
                estadoMySQL: filaSQL.estado
            });

            if (FIX) {
                await SqlReserva.updateEstado(r.mysql_id, r.estado);
                console.log(`[reconciliar] Sincronizado estado de reserva ${r.mysql_id}: MySQL "${filaSQL.estado}" -> "${r.estado}"`);
            }
        }
    }

    console.log('\n===== Reporte de reconciliación Mongo -> MySQL =====');
    console.log(`Reservas en Mongo: ${reporte.totalMongo}`);
    console.log(`Faltantes/perdidas en MySQL: ${reporte.faltantesEnMySQL.length}`);
    console.log(`Con estado desincronizado: ${reporte.estadoDesincronizado.length}`);
    console.log(`Errores al reparar: ${reporte.errores.length}`);
    if (!FIX && (reporte.faltantesEnMySQL.length || reporte.estadoDesincronizado.length)) {
        console.log('\nEjecuta con --fix para aplicar las correcciones.');
    }
    console.log(JSON.stringify(reporte, null, 2));

    await mongoose.disconnect();
    process.exit(0);
}

main().catch((err) => {
    console.error('[reconciliar] Error fatal:', err.message);
    process.exit(1);
});
