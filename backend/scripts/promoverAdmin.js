/**
 * -------------------------------------------------------------
 * scripts/promoverAdmin.js
 * -------------------------------------------------------------
 * No existe (a propósito) un endpoint público para registrarse como
 * admin: cualquiera podría dárselo a sí mismo. La única forma de crear
 * un administrador es: 1) registrarte normal como cliente desde la app,
 * 2) promover esa cuenta a mano con este script.
 *
 * Uso:
 *   node backend/scripts/promoverAdmin.js correo@ejemplo.com
 *   npm run make-admin -- correo@ejemplo.com
 *
 * Dentro de Docker (usa el MONGO_URI del contenedor, no el de tu .env local):
 *   docker compose exec backend1 node backend/scripts/promoverAdmin.js correo@ejemplo.com
 *
 * Después de promover una cuenta hay que volver a iniciar sesión: el rol
 * viaja dentro del JWT, así que un token ya emitido sigue teniendo el
 * rol viejo hasta que se genere uno nuevo.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Usuario = require('../models/mongo/Usuario');

const correo = process.argv[2];

if (!correo) {
    console.error('Uso: node backend/scripts/promoverAdmin.js correo@ejemplo.com');
    process.exit(1);
}

(async () => {
    await mongoose.connect(process.env.MONGO_URI);

    const usuario = await Usuario.findOne({ correo });
    if (!usuario) {
        console.error(`No existe ningún usuario registrado con el correo "${correo}". Regístrate primero desde la app (como cliente) y vuelve a correr este script.`);
        process.exit(1);
    }

    if (usuario.role === 'admin') {
        console.log(`"${correo}" ya es admin. No hay nada que hacer.`);
    } else {
        usuario.role = 'admin';
        await usuario.save();
        console.log(`Listo: "${correo}" ahora es admin. Cierra sesión y vuelve a iniciarla para obtener un token con el nuevo rol.`);
    }

    await mongoose.disconnect();
    process.exit(0);
})().catch((err) => {
    console.error('Error al promover el usuario:', err.message);
    process.exit(1);
});
