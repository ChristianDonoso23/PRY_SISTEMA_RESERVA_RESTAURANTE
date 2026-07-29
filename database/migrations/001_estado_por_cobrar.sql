-- Migración para bases de datos ya creadas antes de introducir el estado
-- 'por_cobrar' (ver AUDITORIA.md, sección "Flujo cliente pide cuenta / admin
-- confirma pago"). En instalaciones nuevas esto ya viene en database/schema.sql
-- y no hace falta ejecutar este archivo.
--
-- Uso: mysql -u root -p restaurante_db < database/migrations/001_estado_por_cobrar.sql

USE restaurante_db;

ALTER TABLE reservas
    MODIFY estado ENUM('pendiente', 'confirmada', 'por_cobrar', 'cancelada', 'finalizada') DEFAULT 'pendiente';
