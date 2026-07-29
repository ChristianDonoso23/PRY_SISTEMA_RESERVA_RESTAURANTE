const jwt = require('jsonwebtoken');

function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
        return res.status(401).json({ msg: 'Acceso denegado. Token no proporcionado.' });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.id;
        req.correo = decoded.correo;
        // Tokens emitidos antes de introducir roles no traen "role": se
        // asume 'cliente' (el rol menos privilegiado) hasta que el usuario
        // vuelva a iniciar sesión y reciba un token con el rol real.
        req.role = decoded.role || 'cliente';
        next();
    } catch (error) {
        return res.status(403).json({ msg: 'Token inválido o expirado.' });
    }
}

module.exports = authMiddleware;