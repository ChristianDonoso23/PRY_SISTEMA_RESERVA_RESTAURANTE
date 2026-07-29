const express = require('express');
const router = express.Router();
const facturaController = require('../controller/facturaController');
const authMiddleware = require('../middlewares/authMiddleware');
const requireRole = require('../middlewares/roleMiddleware');

// Requiere sesión válida en todos los endpoints de facturación
router.use(authMiddleware);

// Confirmar pago y generar factura (una o varias reservas del mismo
// cliente agrupadas en una sola factura): solo administradores/cajeros.
// El cliente ya no se autofactura — solo pide la cuenta (ver
// reservaController.finalizarReserva, estado 'por_cobrar').
router.post('/admin/confirmar-pago', requireRole('admin'), facturaController.confirmarPagoAdmin);

module.exports = router;