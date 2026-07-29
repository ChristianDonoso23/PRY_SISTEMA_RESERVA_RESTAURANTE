const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { register, login, recover } = require('../controller/authController');
const passport = require('../config/passport');

// URL pública del frontend a la que se redirige tras el login con Google.
// En desarrollo local sin Docker suele ser el puerto de Vite (5173);
// con Docker, el frontend se sirve por NGINX en el puerto 8080.
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:8080';

// ==========================================
// 1. RUTAS TRADICIONALES (JWT + Contraseña)
// ==========================================
router.post('/register', register);
router.post('/login', login);
router.post('/recover', recover);

// ==========================================
// 2. RUTAS OAUTH 2.0 (GOOGLE -> JWT)
// ==========================================

router.get('/google', passport.authenticate('google', { 
    scope: ['profile', 'email'],
    session: false
}));

router.get('/google/callback', 
    passport.authenticate('google', { session: false, failureRedirect: `${FRONTEND_URL}/?error=auth_failed` }), 
    (req, res) => {
        const usuario = req.user;

        const token = jwt.sign(
            { id: usuario._id, correo: usuario.correo, role: usuario.role || 'cliente' },
            process.env.JWT_SECRET,
            { expiresIn: '8h' }
        );

        res.redirect(`${FRONTEND_URL}/?token=${token}&correo=${usuario.correo}&id=${usuario._id}`);
    }
);

module.exports = router;