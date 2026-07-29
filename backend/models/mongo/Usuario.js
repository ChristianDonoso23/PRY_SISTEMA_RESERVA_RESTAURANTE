const mongoose = require('mongoose');

const usuarioSchema = new mongoose.Schema({
    correo: {
        type: String,
        required: true,
        unique: true
    },
    contrasenia: {
        type: String,
        required: false
    },
    googleId: {
        type: String,
        required: false
    },
    role: {
        type: String,
        enum: ['cliente', 'admin'],
        default: 'cliente'
    }
}, { timestamps: true });

module.exports = mongoose.model('Usuario', usuarioSchema);