-- ============================================================================
-- Migration 005: Converte rotas estáticas de turmas/matérias para rotas dinâmicas
-- Projeto: Conectados na Verdade
--
-- Substitui rotas estáticas (turmas/turmas-*.html, turmas/_turmas-*.html,
-- materias/materia-*.html, materia.html?materia=*) pela página unificada
-- dinâmica `turmas.html?oferta=<id>` / `turmas.html?materia=<id>`.
-- ============================================================================

-- 1. Atualiza ofertas com rotas estáticas ou ausentes para turmas.html?oferta=<id>
UPDATE `ofertas`
SET `rota` = CONCAT('turmas.html?oferta=', `id`)
WHERE `rota` IS NULL
   OR `rota` = ''
   OR `rota` LIKE 'turmas/%'
   OR `rota` LIKE 'materias/%';

-- 2. Atualiza matérias com rotas estáticas ou ausentes para turmas.html?materia=<id>
UPDATE `materias`
SET `rota` = CONCAT('turmas.html?materia=', `id`)
WHERE `rota` IS NULL
   OR `rota` = ''
   OR `rota` LIKE 'turmas/%'
   OR `rota` LIKE 'materias/%'
   OR `rota` LIKE 'materia.html%';
