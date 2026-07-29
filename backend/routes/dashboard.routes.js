const express = require('express');
const router = express.Router();
const dashboardController = require('../controller/dashboardController');
const authMiddleware = require('../middlewares/authMiddleware');
const requireRole = require('../middlewares/roleMiddleware');

// Métricas operativas: solo administradores
router.use(authMiddleware, requireRole('admin'));

router.get('/', dashboardController.getStats);

module.exports = router;