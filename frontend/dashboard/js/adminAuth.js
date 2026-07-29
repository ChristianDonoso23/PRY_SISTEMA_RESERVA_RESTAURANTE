// -------------------------------------------------------------
// adminAuth.js
// -------------------------------------------------------------
// Reemplaza el viejo campo "pegar JWT a mano" por un login real
// (POST /api/auth/login) que valida que la cuenta tenga role: 'admin'.
// Usa las MISMAS claves de localStorage ('token', 'usuario') que la app
// de cliente (frontend/cliente/src/App.jsx): como ambas se sirven desde
// el mismo origen vía NGINX (/ y /admin/), si ya iniciaste sesión como
// admin en la app de cliente, este panel te reconoce sin pedirte nada.
(function (global) {
	const TOKEN_KEY = 'token';
	const USER_KEY = 'usuario';

	function getToken() {
		return localStorage.getItem(TOKEN_KEY);
	}

	function getUsuario() {
		try {
			return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
		} catch {
			return null;
		}
	}

	function isAdmin() {
		const usuario = getUsuario();
		return Boolean(getToken() && usuario && usuario.role === 'admin');
	}

	function showDashboard() {
		const loginScreen = document.getElementById('login-screen');
		const dashboard = document.getElementById('dashboard-content');
		if (loginScreen) loginScreen.hidden = true;
		if (dashboard) dashboard.hidden = false;

		const usuario = getUsuario();
		const emailEl = document.getElementById('session-email');
		if (emailEl) emailEl.textContent = usuario?.correo || '';

		window.dispatchEvent(new CustomEvent('admin:ready'));
	}

	function showLogin(mensaje) {
		const loginScreen = document.getElementById('login-screen');
		const dashboard = document.getElementById('dashboard-content');
		if (dashboard) dashboard.hidden = true;
		if (loginScreen) loginScreen.hidden = false;

		const errorEl = document.getElementById('login-error');
		if (errorEl) {
			if (mensaje) {
				errorEl.textContent = mensaje;
				errorEl.hidden = false;
			} else {
				errorEl.hidden = true;
			}
		}
	}

	function logout() {
		localStorage.removeItem(TOKEN_KEY);
		localStorage.removeItem(USER_KEY);
		window.location.reload();
	}

	async function handleLoginSubmit(event) {
		event.preventDefault();

		const correo = document.getElementById('login-email').value.trim();
		const contrasenia = document.getElementById('login-password').value;
		const submitBtn = document.getElementById('login-submit');
		const errorEl = document.getElementById('login-error');

		if (errorEl) errorEl.hidden = true;
		submitBtn.disabled = true;
		submitBtn.textContent = 'Ingresando...';

		try {
			const res = await fetch('/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ correo, contrasenia })
			});
			const data = await res.json();

			if (!res.ok) {
				throw new Error(data.msg || 'No se pudo iniciar sesión');
			}
			if (data.usuario?.role !== 'admin') {
				throw new Error('Esta cuenta no tiene permisos de administrador');
			}

			localStorage.setItem(TOKEN_KEY, data.token);
			localStorage.setItem(USER_KEY, JSON.stringify(data.usuario));
			showDashboard();
		} catch (err) {
			if (errorEl) {
				errorEl.textContent = err.message;
				errorEl.hidden = false;
			}
		} finally {
			submitBtn.disabled = false;
			submitBtn.textContent = 'Ingresar';
		}
	}

	function init() {
		document.getElementById('login-form')?.addEventListener('submit', handleLoginSubmit);
		document.getElementById('logout-button')?.addEventListener('click', logout);

		// Si el token deja de ser válido (expiró o el rol ya no alcanza),
		// metrics.js dispara este evento al recibir un 401/403.
		window.addEventListener('admin:unauthorized', () => {
			localStorage.removeItem(TOKEN_KEY);
			localStorage.removeItem(USER_KEY);
			showLogin('Tu sesión expiró o no tiene permisos de administrador. Inicia sesión de nuevo.');
		});

		if (isAdmin()) {
			showDashboard();
		} else {
			showLogin();
		}
	}

	// Se carga con "defer" y DELIBERADAMENTE AL FINAL de los <script> del
	// documento (después de dashboardSocket.js y pendingReservas.js, que
	// escuchan 'admin:ready'): así, si ya hay sesión guardada, init() puede
	// disparar ese evento sabiendo que alguien ya lo está escuchando.
	init();

	global.AdminAuth = { getToken, getUsuario, isAdmin, logout };
})(window);
