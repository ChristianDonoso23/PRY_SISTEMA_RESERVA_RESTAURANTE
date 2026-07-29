// Gestión de Reservas Pendientes de Pago para Admin

const API_BASE = '/api';

// Escapa HTML para evitar XSS almacenado: nombre_cliente proviene del
// correo que el propio usuario eligió al registrarse (ver AUDITORIA.md,
// sección 1.4) y se inserta en el DOM de este dashboard administrativo.
function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[ch]));
}

function authHeaders() {
    const token = localStorage.getItem('token');
    return token ? { 'Authorization': `Bearer ${token}` } : {};
}

// Pide confirmación con el modal en vez de un confirm() nativo o, peor,
// ejecutar directo una acción destructiva como "liberar todas las mesas".
function pedirConfirmacion(titulo, cuerpo) {
    return new Promise((resolve) => {
        const modal = document.getElementById('confirm-modal');
        document.getElementById('confirm-modal-title').textContent = titulo;
        document.getElementById('confirm-modal-body').textContent = cuerpo;
        modal.hidden = false;

        const btnAceptar = document.getElementById('confirm-modal-accept');
        const btnCancelar = document.getElementById('confirm-modal-cancel');

        const cerrar = (resultado) => {
            modal.hidden = true;
            btnAceptar.removeEventListener('click', onAceptar);
            btnCancelar.removeEventListener('click', onCancelar);
            resolve(resultado);
        };
        const onAceptar = () => cerrar(true);
        const onCancelar = () => cerrar(false);

        btnAceptar.addEventListener('click', onAceptar);
        btnCancelar.addEventListener('click', onCancelar);
    });
}

async function liberarTodasLasMesas() {
    const confirmado = await pedirConfirmacion(
        'Liberar todas las mesas',
        'Esto finaliza TODAS las reservas activas y deja el restaurante completo como disponible. ¿Continuar?'
    );
    if (!confirmado) return;

    const button = document.getElementById('release-all-tables');
    if (button) {
        button.disabled = true;
        button.textContent = 'Liberando...';
    }

    try {
        const response = await fetch(`${API_BASE}/reservas/admin/liberar-todas`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || 'No se pudieron liberar las mesas');
        }

        showToast(data.message || 'Mesas liberadas correctamente', 'success');

        if (window.DashboardSocket && typeof window.DashboardSocket.refresh === 'function') {
            window.DashboardSocket.refresh();
        } else {
            cargarReservasPendientes();
        }
    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = 'Liberar todas las mesas';
        }
    }
}

// Cargar reservas pendientes al iniciar
async function cargarReservasPendientes() {
    try {
        const response = await fetch(`${API_BASE}/reservas/admin/pendientes`, { headers: authHeaders() });
        const data = await response.json();

        if (data.success && data.data) {
            const grupos = agruparPorCliente(data.data);
            renderGruposPendientes(grupos);
            document.getElementById('pending-badge').textContent = `${data.data.length} reserva(s) en ${grupos.length} cuenta(s)`;
        }
    } catch (error) {
        console.error('Error cargando reservas pendientes:', error);
    }
}

// Une en un solo grupo todas las reservas activas de un mismo cliente:
// así el admin cobra de una vez la cuenta completa de una mesa/grupo de
// mesas en lugar de confirmar mesa por mesa (ver AUDITORIA.md).
function agruparPorCliente(reservas) {
    const porCliente = new Map();

    for (const r of reservas) {
        const key = String(r.cliente_id || r.nombre_cliente);
        if (!porCliente.has(key)) {
            porCliente.set(key, { cliente_id: r.cliente_id, nombre_cliente: r.nombre_cliente, reservas: [] });
        }
        porCliente.get(key).reservas.push(r);
    }

    return Array.from(porCliente.values()).sort((a, b) => {
        const fechaA = a.reservas[0]?.fecha_reserva || 0;
        const fechaB = b.reservas[0]?.fecha_reserva || 0;
        return new Date(fechaB) - new Date(fechaA);
    });
}

function badgeEstado(estado) {
    if (estado === 'por_cobrar') {
        return '<span class="estado-badge estado-badge-por-cobrar">Pidió la cuenta</span>';
    }
    return '<span class="estado-badge estado-badge-pendiente">Activa</span>';
}

function renderGruposPendientes(grupos) {
    const container = document.getElementById('pending-reservas-list');

    if (!grupos || grupos.length === 0) {
        container.innerHTML = '<div class="empty-state">No hay reservas pendientes de pago</div>';
        return;
    }

    const html = grupos.map((grupo) => {
        const idsReservas = grupo.reservas.map((r) => r.id_reserva);
        const mesasHtml = grupo.reservas.map((r) => `
            <span class="pending-mesa-chip">
                Mesa <strong>${escapeHtml(r.numero_mesa ?? r.id_mesa)}</strong>${r.zona ? ` (${escapeHtml(r.zona)})` : ''}
                ${badgeEstado(r.estado)}
            </span>
        `).join('');

        return `
            <div class="pending-item">
                <div class="pending-info">
                    <div class="pending-info-top">
                        <strong>${escapeHtml(grupo.nombre_cliente)}</strong>
                    </div>
                    <div class="pending-mesas-list">${mesasHtml}</div>
                    <p class="pending-meta pending-meta-muted">Reserva más reciente: ${escapeHtml(new Date(grupo.reservas[0]?.fecha_reserva).toLocaleString('es-EC'))}</p>
                </div>
                <div class="pending-actions">
                    <select class="metodo-pago-select" data-reservas='${escapeHtml(JSON.stringify(idsReservas))}'>
                        <option value="">Seleccionar pago...</option>
                        <option value="efectivo">💵 Efectivo</option>
                        <option value="tarjeta">💳 Tarjeta</option>
                        <option value="transferencia">🏦 Transferencia</option>
                    </select>
                    <button class="btn-confirmar-pago" data-reservas='${escapeHtml(JSON.stringify(idsReservas))}'>
                        ✓ Confirmar Pago${idsReservas.length > 1 ? ` (${idsReservas.length} mesas)` : ''}
                    </button>
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = html;

    document.querySelectorAll('.btn-confirmar-pago').forEach((btn) => {
        btn.addEventListener('click', confirmarPago);
    });
}

// Confirmar pago y generar factura (una o varias reservas del mismo cliente)
async function confirmarPago(e) {
    const btn = e.target.closest('.btn-confirmar-pago');
    const idReservas = JSON.parse(btn.dataset.reservas);

    const metodoSelect = btn.parentElement.querySelector('.metodo-pago-select');
    const metodoPago = metodoSelect.value;

    if (!metodoPago) {
        showToast('Selecciona un método de pago', 'error');
        return;
    }

    btn.disabled = true;
    btn.textContent = '⏳ Procesando...';

    try {
        const response = await fetch(`${API_BASE}/facturas/admin/confirmar-pago`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
            body: JSON.stringify({
                id_reservas: idReservas,
                metodo_pago: metodoPago
            })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || 'Error al confirmar pago');
        }

        showToast(`Factura ${data.id_factura} generada exitosamente`, 'success');
        cargarReservasPendientes();
    } catch (error) {
        showToast(error.message, 'error');
        btn.disabled = false;
        btn.textContent = '✓ Confirmar Pago';
    }
}

// Solo arranca una vez que adminAuth.js confirma sesión de administrador
let iniciado = false;
function iniciar() {
    if (iniciado) return;
    iniciado = true;

    cargarReservasPendientes();
    document.getElementById('release-all-tables')?.addEventListener('click', liberarTodasLasMesas);

    // Actualizar cada 10 segundos
    setInterval(cargarReservasPendientes, 10000);
}

window.addEventListener('admin:ready', iniciar);
