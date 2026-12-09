-- ============================================================================
-- Migration 006: Limpa encontros legados da tabela `series`
-- Projeto: Conectados na Verdade
--
-- A grade de horários (`horarios.html`) deriva as aulas diretamente das
-- turmas ativas cadastradas na tabela `turmas`. Este script remove os
-- encontros legados de `series.encontros_json` (ex.: História às 08:30 e
-- Inglês I às 15:30 no 3º ano), mantendo apenas os metadados das séries.
-- ============================================================================

UPDATE `series`
SET `encontros_json` = '[]'
WHERE `encontros_json` IS NOT NULL
  AND `encontros_json` <> '[]';
