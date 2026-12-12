-- ============================================================================
-- Migration 007: Vínculo explícito entre `turmas` e `series` (grade de horários)
-- Projeto: Conectados na Verdade
-- Compatível com MySQL 5.7+ / MySQL 8.0+ / MariaDB 10.3+ (CLI e phpMyAdmin)
--
-- 1. Garante as 6 séries oficiais na tabela `series` (com encontros_json = '[]').
-- 2. Adiciona a coluna `series_json` na tabela `turmas` (se ainda não existir).
-- 3. Preenche inicialmente `series_json` apenas para as matérias curriculares
--    (Português, Matemática, História, Geografia, Ciências e Química/Física)
--    e turmas de Adultos; Inglês e Aulas Extras ficam com '[]' para definição
--    manual no painel administrativo.
-- ============================================================================

-- 1. Garantir catálogo oficial de séries
INSERT IGNORE INTO `series` (`id`, `nome`, `idade_min`, `idade_max`, `observacao`, `rota`, `encontros_json`, `ordem`) VALUES
('1-ano', '1º ano', 5, 7, NULL, 'horarios.html?serie=1-ano', '[]', 10),
('3-ano', '3º ano', 7, 9, 'crianças alfabetizadas', 'horarios.html?serie=3-ano', '[]', 20),
('5-ano', '5º ano', 9, 11, NULL, 'horarios.html?serie=5-ano', '[]', 30),
('7-ano', '7º ano', 11, 13, NULL, 'horarios.html?serie=7-ano', '[]', 40),
('9-ano', '9º ano', 13, 16, NULL, 'horarios.html?serie=9-ano', '[]', 50),
('adultos', 'Adultos', NULL, NULL, NULL, 'horarios.html?serie=adultos', '[]', 60);

UPDATE `series` SET `ordem` = 10 WHERE `id` = '1-ano';
UPDATE `series` SET `ordem` = 20 WHERE `id` = '3-ano';
UPDATE `series` SET `ordem` = 30 WHERE `id` = '5-ano';
UPDATE `series` SET `ordem` = 40 WHERE `id` = '7-ano';
UPDATE `series` SET `ordem` = 50 WHERE `id` = '9-ano';
UPDATE `series` SET `ordem` = 60 WHERE `id` = 'adultos';

UPDATE `series`
SET `encontros_json` = '[]'
WHERE `encontros_json` IS NOT NULL
  AND `encontros_json` <> '[]';

-- 2. Adicionar coluna `series_json` em `turmas` de forma idempotente
SET @cnv_has_series_col := (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'turmas'
    AND column_name = 'series_json'
);
SET @cnv_alter_sql := IF(
  @cnv_has_series_col = 0,
  'ALTER TABLE `turmas` ADD COLUMN `series_json` VARCHAR(255) DEFAULT NULL AFTER `dias_json`',
  'SELECT 1'
);
PREPARE cnv_stmt FROM @cnv_alter_sql;
EXECUTE cnv_stmt;
DEALLOCATE PREPARE cnv_stmt;

-- 3. Carga inicial conservadora apenas onde `series_json` ainda está NULL
--    Curriculares: Português, Matemática, História, Geografia, Ciências e Química/Física
UPDATE `turmas`
SET `series_json` = '["1-ano"]'
WHERE `series_json` IS NULL
  AND `oferta_id` IN ('portugues', 'matematica', 'historia', 'geografia', 'ciencias', 'quimica-fisica', 'quimica-fisica-5', 'fisica-quimica-7', 'quimica-fisica-9')
  AND (
    COALESCE(`publico_nivel`, '') LIKE '%1º ano%'
    OR COALESCE(`publico_nivel`, '') LIKE '%1o ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%1º ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%1o ano%'
  );

UPDATE `turmas`
SET `series_json` = '["3-ano"]'
WHERE `series_json` IS NULL
  AND `oferta_id` IN ('portugues', 'matematica', 'historia', 'geografia', 'ciencias', 'quimica-fisica', 'quimica-fisica-5', 'fisica-quimica-7', 'quimica-fisica-9')
  AND (
    COALESCE(`publico_nivel`, '') LIKE '%3º ano%'
    OR COALESCE(`publico_nivel`, '') LIKE '%3o ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%3º ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%3o ano%'
  );

UPDATE `turmas`
SET `series_json` = '["5-ano"]'
WHERE `series_json` IS NULL
  AND `oferta_id` IN ('portugues', 'matematica', 'historia', 'geografia', 'ciencias', 'quimica-fisica', 'quimica-fisica-5', 'fisica-quimica-7', 'quimica-fisica-9')
  AND (
    COALESCE(`publico_nivel`, '') LIKE '%5º ano%'
    OR COALESCE(`publico_nivel`, '') LIKE '%5o ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%5º ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%5o ano%'
  );

UPDATE `turmas`
SET `series_json` = '["7-ano"]'
WHERE `series_json` IS NULL
  AND `oferta_id` IN ('portugues', 'matematica', 'historia', 'geografia', 'ciencias', 'quimica-fisica', 'quimica-fisica-5', 'fisica-quimica-7', 'quimica-fisica-9')
  AND (
    COALESCE(`publico_nivel`, '') LIKE '%7º ano%'
    OR COALESCE(`publico_nivel`, '') LIKE '%7o ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%7º ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%7o ano%'
  );

UPDATE `turmas`
SET `series_json` = '["9-ano"]'
WHERE `series_json` IS NULL
  AND `oferta_id` IN ('portugues', 'matematica', 'historia', 'geografia', 'ciencias', 'quimica-fisica', 'quimica-fisica-5', 'fisica-quimica-7', 'quimica-fisica-9')
  AND (
    COALESCE(`publico_nivel`, '') LIKE '%9º ano%'
    OR COALESCE(`publico_nivel`, '') LIKE '%9o ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%9º ano%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%9o ano%'
  );

-- Turmas de Adultos / Adolescentes (exceto tutoria)
UPDATE `turmas`
SET `series_json` = '["adultos"]'
WHERE `series_json` IS NULL
  AND `oferta_id` NOT LIKE 'tutoria%'
  AND `oferta_id` NOT LIKE 'turoria%'
  AND (
    COALESCE(`publico_rotulo`, '') LIKE '%Adulto%'
    OR COALESCE(`publico_rotulo`, '') LIKE '%Adolescent%'
    OR COALESCE(`publico_nivel`, '') LIKE '%Adulto%'
    OR `oferta_id` LIKE '%adulto%'
  );

-- Demais turmas (Inglês infantil/juvenil, Aulas Extras, Tutoria) ficam desmarcadas
UPDATE `turmas`
SET `series_json` = '[]'
WHERE `series_json` IS NULL;
