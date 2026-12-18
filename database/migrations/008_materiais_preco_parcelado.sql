-- ============================================================================
-- Migration 008: Campo `preco_parcelado_centavos` em `materiais`
-- Projeto: Conectados na Verdade
-- Compatível com MySQL 5.7+ / MySQL 8.0+ / MariaDB 10.3+ (CLI e phpMyAdmin)
-- ============================================================================

SET @cnv_has_mat_parcelado_col := (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'materiais'
    AND column_name = 'preco_parcelado_centavos'
);
SET @cnv_alter_mat_sql := IF(
  @cnv_has_mat_parcelado_col = 0,
  'ALTER TABLE `materiais` ADD COLUMN `preco_parcelado_centavos` INT UNSIGNED DEFAULT NULL AFTER `preco_centavos`',
  'SELECT 1'
);
PREPARE cnv_stmt FROM @cnv_alter_mat_sql;
EXECUTE cnv_stmt;
DEALLOCATE PREPARE cnv_stmt;
