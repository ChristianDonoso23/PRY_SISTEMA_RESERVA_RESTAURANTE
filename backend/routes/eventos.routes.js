const express = require('express');
const router = express.Router();
const eventoController = require('../controller/eventoController');
const authMiddleware = require('../middlewares/authMiddleware');
const requireRole = require('../middlewares/roleMiddleware');

// Bitácora de trazabilidad interna: solo administradores
router.use(authMiddleware, requireRole('admin'));

router.get('/', eventoController.getEventos);

module.exports = router;