// Sistema de notificaciones ligero para el dashboard admin, reemplaza los
// alert() nativos (bloqueantes y poco cuidados visualmente) por toasts
// consistentes con los de la app de cliente (App.css .toast-notificacion).
(function (global) {
	function showToast(message, type) {
		const container = document.getElementById('toast-container');
		if (!container) return;

		const el = document.createElement('div');
		el.className = `toast-notificacion ${type || 'success'}`;
		el.textContent = message;
		container.appendChild(el);

		setTimeout(() => {
			el.classList.add('toast-out');
			setTimeout(() => el.remove(), 250);
		}, 3800);
	}

	global.showToast = showToast;
})(window);
