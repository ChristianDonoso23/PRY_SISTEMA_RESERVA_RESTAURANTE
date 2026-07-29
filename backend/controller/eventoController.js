const Evento = require('../models/Evento');

const FECHA_REGEX = /^\d{4}-\d{2}-\d{2}$/;

exports.getEventos = async (req, res) => {
    try {
        // Obtener fecha del query string (validada contra formato YYYY-MM-DD
        // y siempre pasada como parámetro, nunca concatenada al SQL)
        const dateParam = req.query.date;
        const fechaValida = typeof dateParam === 'string' && FECHA_REGEX.test(dateParam) ? dateParam : null;

        const db = require('../config/db');
        const [eventos] = fechaValida
            ? await db.query('SELECT * FROM eventos WHERE DATE(fecha_evento) = ? ORDER BY fecha_evento DESC LIMIT 100', [fechaValida])
            : await db.query('SELECT * FROM eventos WHERE DATE(fecha_evento) = CURDATE() ORDER BY fecha_evento DESC LIMIT 100');

        res.status(200).json({ success: true, data: eventos });
    } catch (error) {
        if (global.logger) global.logger.error(`[eventoController.getEventos] Error: ${error.message}`);
        res.status(500).json({ success: false, message: "Error al obtener eventos", error: error.message });
    }
};