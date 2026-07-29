// Lógica de cálculo de totales compartida por todos los flujos de
// facturación, para no repetir la tasa de IVA y la fórmula en cada
// controlador (antes duplicada 3 veces en facturaController.js).
const IVA = 0.15; // IVA vigente en Ecuador

function calcularTotales(subtotal) {
    const base = parseFloat(subtotal) || 0;
    const impuestos = parseFloat((base * IVA).toFixed(2));
    const total = parseFloat((base + impuestos).toFixed(2));
    return { subtotal: base, impuestos, total };
}

module.exports = { IVA, calcularTotales };
