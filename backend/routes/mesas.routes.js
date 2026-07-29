const express = require('express');
const router = express.Router();
const mesaController = require('../controller/mesaController');
const authMiddleware = require('../middlewares/authMiddleware');

// Requiere sesión válida (cualquier cliente autenticado puede ver el plano de mesas)
router.use(authMiddleware);

router.get('/', mesaController.getMesas);
router.get('/:id', mesaController.getMesaPorId);

module.exports = router;