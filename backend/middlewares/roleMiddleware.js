// Debe usarse SIEMPRE después de authMiddleware (necesita req.role ya establecido).
function requireRole(...rolesPermitidos) {
    return (req, res, next) => {
        if (!rolesPermitidos.includes(req.role)) {
            if (global.logger) {
                global.logger.warn(`Acceso denegado por rol: usuario ${req.correo || req.userId} (rol: ${req.role}) intentó acceder a ${req.originalUrl}`);
            }
            return res.status(403).json({ success: false, message: 'No tienes permisos para realizar esta acción' });
        }
        next();
    };
}

module.exports = requireRole;
