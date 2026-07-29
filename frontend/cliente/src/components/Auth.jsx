import { useState } from 'react';
import './Auth.css';

export default function Auth({ onLoginSuccess }) {
    const [isLogin, setIsLogin] = useState(true);
    const [correo, setCorreo] = useState('');
    const [contrasenia, setContrasenia] = useState('');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [cargando, setCargando] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError(''); setSuccess(''); setCargando(true);
        const endpoint = isLogin ? '/api/auth/login' : '/api/auth/register';
        
        try {
            const response = await fetch(`${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ correo, contrasenia })
            });

            const data = await response.json();
            if (!response.ok) throw new Error(data.msg || 'Error en la autenticación');

            if (isLogin) {
                onLoginSuccess(data.token, data.usuario);
            } else {
                setIsLogin(true); 
                setCorreo(''); 
                setContrasenia('');
                setSuccess('Registro exitoso. Por favor, inicia sesión.');
            }
        } catch (err) {
            setError(err.message);
        } finally {
            setCargando(false);
        }
    };

    // Función para alternar la vista limpiando los campos
    const toggleAuthMode = () => {
        setIsLogin(!isLogin);
        setError('');
        setSuccess('');
        setCorreo('');
        setContrasenia('');
    };

    return (
        /* La clase 'reverse-layout' invierte los paneles dinámicamente */
        <div className={`auth-layout ${!isLogin ? 'reverse-layout' : ''}`}>
            
            {/* Panel del Formulario */}
            <div className="auth-form-side">
                {/* La key fuerza a React a re-renderizar la animación CSS al cambiar de vista */}
                <div className="auth-card" key={isLogin ? 'login' : 'register'}>
                    <div className="auth-brand">
                        <h1>E-Restaurante</h1>
                    </div>
                    
                    <h2>{isLogin ? 'Inicia sesión en tu cuenta' : 'Crea una cuenta nueva'}</h2>
                    <p className="auth-subtitle">
                        {isLogin ? '¡Bienvenido de nuevo! Ingresa tus credenciales.' : 'Regístrate para reservar tus mesas en tiempo real.'}
                    </p>
                    
                    {error && <div className="auth-error">{error}</div>}
                    {success && <div className="auth-success">{success}</div>}
                    
                    <form onSubmit={handleSubmit}>
                        <div className="auth-form-group">
                            <input 
                                type="email" 
                                className="auth-input"
                                placeholder="Correo electrónico" 
                                value={correo}
                                onChange={(e) => setCorreo(e.target.value)}
                                required 
                            />
                        </div>
                        
                        <div className="auth-form-group">
                            <input 
                                type="password" 
                                className="auth-input"
                                placeholder="Contraseña" 
                                value={contrasenia}
                                onChange={(e) => setContrasenia(e.target.value)}
                                required 
                            />
                        </div>

                        <button type="submit" className="btn-auth-primary" disabled={cargando}>
                            {cargando ? 'Procesando...' : (isLogin ? 'Ingresar' : 'Registrarse')}
                        </button>
                    </form>

                    {/* Separador */}
                    <div className="auth-divider">O continuar con</div>

                    {/* Botón de Google */}
                    <a href="/api/auth/google" className="btn-google">
                        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                            <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.9c1.7-1.57 2.7-3.87 2.7-6.62z" />
                            <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.9-2.26c-.8.54-1.84.86-3.06.86-2.35 0-4.34-1.59-5.05-3.72H.96v2.33A9 9 0 0 0 9 18z" />
                            <path fill="#FBBC05" d="M3.95 10.7A5.4 5.4 0 0 1 3.67 9c0-.59.1-1.17.28-1.7V4.97H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.03l2.99-2.33z" />
                            <path fill="#EA4335" d="M9 3.58c1.32 0 2.51.46 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.97l2.99 2.33C4.66 5.17 6.65 3.58 9 3.58z" />
                        </svg>
                        Continuar con Google
                    </a>

                    <div className="auth-toggle">
                        {isLogin ? '¿No tienes una cuenta? ' : '¿Ya tienes una cuenta? '}
                        <span onClick={toggleAuthMode}>
                            {isLogin ? 'Regístrate aquí' : 'Inicia sesión'}
                        </span>
                    </div>
                </div>
            </div>

            {/* Panel de Imagen (Tu imagen de ensalada) */}
            <div className="auth-image-side">
                <img src="/comida_vertical.jpg" alt="Platillo destacado" className="auth-hero-img" />
            </div>
            
        </div>
    );
}