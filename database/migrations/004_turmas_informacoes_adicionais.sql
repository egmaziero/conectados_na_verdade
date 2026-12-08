-- ============================================================================
-- Migration 004: Campos de "Informações adicionais" (Link/Áudio 2 + Texto) em turmas
-- Projeto: Conectados na Verdade
-- Compatível com MySQL 5.7+ / MySQL 8.0+ / MariaDB 10.3+
-- ============================================================================

ALTER TABLE `turmas`
  ADD COLUMN `info_adicional_2_url` VARCHAR(500) DEFAULT NULL AFTER `audio_extra_titulo`,
  ADD COLUMN `info_adicional_2_titulo` VARCHAR(255) DEFAULT NULL AFTER `info_adicional_2_url`,
  ADD COLUMN `info_adicional_texto` TEXT DEFAULT NULL AFTER `info_adicional_2_titulo`;
