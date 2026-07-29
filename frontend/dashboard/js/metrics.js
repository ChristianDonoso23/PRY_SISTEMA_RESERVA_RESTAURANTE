(function (global) {
	const API = '/api';

	// Todos los endpoints del dashboard requieren JWT de administrador
	// (ver AUDITORIA.md). El login real vive en adminAuth.js; acá solo
	// leemos el token que haya guardado.
	function authHeaders() {
		const token = localStorage.getItem('token');
		return token ? { 'Authorization': `Bearer ${token}` } : {};
	}

	// Fetch autenticado compartido: si el token expiró o el rol ya no
	// alcanza (401/403), avisa a adminAuth.js para que regrese al login
	// en vez de dejar el dashboard mostrando ceros en silencio.
	async function apiFetch(url) {
		const res = await fetch(url, { headers: authHeaders() });
		if (res.status === 401 || res.status === 403) {
			window.dispatchEvent(new CustomEvent('admin:unauthorized'));
			throw new Error('No autorizado');
		}
		if (!res.ok) throw new Error('Error de red');
		return res.json();
	}

	async function fetchDashboard(date) {
		try {
			const url = date ? `${API}/dashboard?date=${date}` : `${API}/dashboard`;
			const data = await apiFetch(url);
			return data.data || { mesas_ocupadas: 0, ingresos_hoy: 0, reservas_hoy: 0 };
		} catch {
			return { mesas_ocupadas: 0, ingresos_hoy: 0, reservas_hoy: 0 };
		}
	}

	async function fetchMesas() {
		try {
			const data = await apiFetch(`${API}/mesas`);
			return data.data || [];
		} catch {
			return [];
		}
	}

	async function fetchEventos(date) {
		try {
			const url = date ? `${API}/eventos?date=${date}` : `${API}/eventos`;
			const data = await apiFetch(url);
			return data.data || [];
		} catch {
			return [];
		}
	}

	function formatMoney(value) {
		return `$${Number(value || 0).toFixed(2)}`;
	}

	function formatDate(date) {
		if (!date) return '--';
		return new Date(date).toLocaleString('es-EC');
	}

	// Protocol-specific grouping removed (no TCP/UDP panels)

	async function loadState(date) {
		const summary = await fetchDashboard(date);
		const mesas = await fetchMesas();
		const eventos = await fetchEventos(date);
		return {
			summary,
			mesas,
			eventos,
			occupied: summary.mesas_ocupadas || 0,
			available: Math.max(0, mesas.length - (summary.mesas_ocupadas || 0))
		};
	}

	global.DashboardMetrics = {
		loadState,
		fetchDashboard,
		fetchMesas,
		fetchEventos,
		formatMoney,
		formatDate
	};
})(window);
