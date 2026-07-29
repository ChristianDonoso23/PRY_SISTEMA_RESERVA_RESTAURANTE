const Factura = require('../models/Factura');
const Mesa = require('../models/Mesa');
const Evento = require('../models/Evento');
const Reserva = require('../models/Reserva');
const { broadcast } = require('../services/websocketService');
const { publicarEvento } = require('../services/eventPublisher');
const { calcularTotales } = require('../services/facturacion');

const ALLOWED_METODOS = ['efectivo', 'tarjeta', 'transferencia'];

// Endpoint para que ADMIN confirme el pago de una o varias reservas del
// MISMO cliente (ej: pidió la cuenta de 3 mesas juntas) y genere una sola
// factura agrupada. El cliente nunca se autofactura: solo "pide la cuenta"
// (pasa a 'por_cobrar', ver reservaController.finalizarReserva) y es el
// admin quien confirma el pago real y elige el método — antes existía un
// endpoint paralelo (pedirCuenta) donde el propio cliente se autofacturaba
// sin ninguna validación de un cajero, lo cual no reflejaba cómo se cobra
// en un restaurante real (ver AUDITORIA.md).
exports.confirmarPagoAdmin = async (req, res) => {
    const { id_reservas, metodo_pago } = req.body;

    try {
        if (!Array.isArray(id_reservas) || id_reservas.length === 0) {
            return res.status(400).json({ success: false, message: 'Debe enviar un arreglo id_reservas con al menos un elemento' });
        }
        if (!ALLOWED_METODOS.includes(metodo_pago)) {
            return res.status(400).json({ success: false, message: `metodo_pago debe ser uno de: ${ALLOWED_METODOS.join(', ')}` });
        }

        let subtotal = 0;
        let clienteIdGrupo = null;
        let nombreClienteGrupo = null;
        const numeros = [];
        const reservasValidas = [];
        const detalle_por_mesa = [];

        for (const idRes of id_reservas) {
            const reserva = await Reserva.getById(idRes);
            if (!reserva) {
                return res.status(404).json({ success: false, message: `Reserva ${idRes} no encontrada` });
            }
            // El admin puede cobrar tanto reservas recién creadas ('pendiente')
            // como las que el cliente ya marcó 'por_cobrar' pidiendo la cuenta
            if (!['pendiente', 'por_cobrar'].includes(reserva.estado)) {
                return res.status(400).json({ success: false, message: `La reserva ${idRes} ya fue ${reserva.estado}` });
            }
            // Todas las reservas del grupo deben ser del mismo cliente: evita
            // mezclar por error la cuenta de dos clientes distintos en una factura
            if (clienteIdGrupo && String(reserva.cliente_id) !== String(clienteIdGrupo)) {
                return res.status(400).json({ success: false, message: 'Todas las reservas del grupo deben pertenecer al mismo cliente' });
            }
            clienteIdGrupo = reserva.cliente_id;
            nombreClienteGrupo = reserva.nombre_cliente;

            const mesa = await Mesa.getById(reserva.id_mesa);
            const precio = parseFloat(mesa.precio_base || 0);
            const { impuestos: impuestosMesa, total: totalMesa } = calcularTotales(precio);

            subtotal += precio;
            numeros.push(mesa.numero_mesa);
            reservasValidas.push({ id_reserva: idRes, id_mesa: reserva.id_mesa });
            detalle_por_mesa.push({ id_reserva: idRes, id_mesa: reserva.id_mesa, numero_mesa: mesa.numero_mesa, zona: mesa.zona, precio_base: precio, impuestos: impuestosMesa, total: totalMesa });
        }

        const { impuestos, total } = calcularTotales(subtotal);
        const esGrupo = reservasValidas.length > 1;

        const facturaData = {
            id_reserva: esGrupo ? null : reservasValidas[0].id_reserva,
            id_mesa: esGrupo ? null : reservasValidas[0].id_mesa,
            nombre_cliente: nombreClienteGrupo,
            detalle_mesa: esGrupo ? `Mesas: ${numeros.join(', ')}` : `Mesa ${numeros[0]}`,
            subtotal,
            impuestos,
            total_pagado: total,
            metodo_pago
        };

        // Crear factura y asociar todas las reservas del grupo (transaccional)
        const id_factura = await Factura.createWithReservas(facturaData, id_reservas);

        // Finalizar cada reserva del grupo y liberar su mesa
        for (const r of reservasValidas) {
            await Reserva.updateEstado(r.id_reserva, 'finalizada');

            broadcast('mesa-liberada', { id_mesa: parseInt(r.id_mesa) });
            // Además de la notificación local anterior, publicamos a RabbitMQ
            // para que TODAS las réplicas del backend (no solo la que atendió
            // esta petición) liberen la mesa vía WebSocket — mismo mecanismo
            // que ya usan las expiraciones automáticas (realtimeBridge.js).
            publicarEvento('reserva.finalizada', {
                id_reserva: r.id_reserva,
                id_mesa: parseInt(r.id_mesa),
                cliente_id: clienteIdGrupo
            });
        }

        await Evento.registrar('PAGO_CONFIRMADO_ADMIN', 'HTTP', `Admin confirmó pago de ${reservasValidas.length} reserva(s) (mesas ${numeros.join(', ')}). Factura ${id_factura} generada por $${total}`);
        if (global.logger) global.logger.info(`Pago confirmado por admin. Factura ${id_factura}, Cliente ${nombreClienteGrupo}, Mesas ${numeros.join(', ')}, Total $${total}`);

        // Avisar al cliente dueño de las reservas: le manda el detalle
        // completo de la factura para que la app le muestre el recibo
        broadcast('reserva-pagada', {
            cliente_id: clienteIdGrupo,
            id_factura,
            data: facturaData,
            items: detalle_por_mesa
        });

        publicarEvento('factura.generada', {
            id_factura,
            nombre_cliente: nombreClienteGrupo,
            total_pagado: total
        });

        res.status(201).json({
            success: true,
            message: 'Pago confirmado y factura generada',
            id_factura,
            data: facturaData,
            items: detalle_por_mesa
        });
    } catch (error) {
        if (global.logger) global.logger.error(`[facturaController.confirmarPagoAdmin] Error: ${error.message}`);
        res.status(500).json({ success: false, message: "Error al confirmar pago", error: error.message });
    }
};
