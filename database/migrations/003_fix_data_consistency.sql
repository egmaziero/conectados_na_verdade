-- ============================================================================
-- Migration 003: Correções de consistência nos dados iniciais
-- - Corrige preco_centavos de projeto-de-vida (530000 -> 5300)
-- - Corrige turma ING_11_SEG_A_QUI_MAR (professor mariana-lacerda, 11:00)
-- - Corrige caminhos de foto/áudio de matheus-dias-magnani
-- - Padroniza horários '8:30' -> '08:30' e 'GRAV' -> 'GRAVAÇÃO'
-- - Corrige rotas e vínculos de clube-leitura / book-club / espanhol-i / projeto-de-vida
-- - Garante cadastro em materias para ofertas extras e material-teens em materiais
-- ============================================================================

-- 1. Corrigir preço e rota da matéria projeto-de-vida (R$ 53,00 = 5300 centavos)
UPDATE `materias`
SET `preco_centavos` = 5300,
    `rota` = 'turmas/_turmas-projeto-de-vida.html'
WHERE `id` = 'projeto-de-vida';

-- 2. Corrigir vínculo e rota de espanhol-i
UPDATE `materias`
SET `oferta_ids_json` = '["espanhol"]',
    `rota` = 'turmas/turmas-espanhol.html'
WHERE `id` = 'espanhol-i';

-- 3. Cadastrar matérias correspondentes às ofertas extras/clubes (se ainda não existirem)
INSERT IGNORE INTO `materias` (`id`, `nome`, `carga_semanal_minutos`, `preco_centavos`, `rotulo_preco`, `rota`, `oferta_ids_json`, `ordem`) VALUES
('astronomia-e-fe', 'Astronomia e Fé', 60, 5300, 'R$ 53,00', 'turmas/turmas-astronomia-e-fe.html', '["astronomia-e-fe"]', 16),
('clube-leitura', 'Clube da Leitura', 60, 5300, 'R$ 53,00', 'turmas/turmas-clube-leitura.html', '["clube-leitura","book-club"]', 17),
('clube-adao', 'Clube de Adão', 60, 0, 'R$ 0,00', 'turmas/turmas-clube-adao.html', '["clube-adao"]', 18),
('clube-eva', 'Clube de Eva', 60, 0, 'R$ 0,00', 'turmas/turmas-clube-eva.html', '["clube-eva"]', 19),
('latim', 'Latim', 60, 5300, 'R$ 53,00', 'turmas/turmas-latim.html', '["latim"]', 20),
('robotica', 'Robótica', 60, 5300, 'R$ 53,00', 'turmas/turmas-robotica.html', '["robotica"]', 21),
('xadrez', 'Xadrez', 60, 5300, 'R$ 53,00', 'turmas/turmas-xadrez.html', '["xadrez"]', 22);

-- 4. Corrigir rotas/vínculos de ofertas (book-club, clube-leitura, projeto-de-vida)
UPDATE `ofertas`
SET `materia_id` = 'clube-leitura',
    `rota` = 'turmas/turmas-clube-leitura.html'
WHERE `id` = 'book-club';

INSERT IGNORE INTO `ofertas` (`id`, `nome`, `materia_id`, `rota`, `ativo`, `ordem`) VALUES
('clube-leitura', 'Clube da Leitura', 'clube-leitura', 'turmas/turmas-clube-leitura.html', 1, 23);

UPDATE `ofertas`
SET `rota` = 'turmas/_turmas-projeto-de-vida.html'
WHERE `id` = 'projeto-de-vida';

-- 5. Cadastrar material-teens (referenciado por 10 turmas)
INSERT IGNORE INTO `materiais` (`id`, `nome`, `idade_min`, `idade_max`, `preco_centavos`, `max_parcelas`, `frete`, `edicoes_json`, `links_json`, `ordem`) VALUES
('material-teens', 'Material Teens', 11, 16, NULL, 12, 1, NULL, NULL, 2);

-- 6. Corrigir caminhos reais da foto e áudio de Matheus Dias Magnani
UPDATE `professores`
SET `foto_url` = 'assets/audio/turmas/the-maker/matheus-dias-magnani/matheus-dias-magnani.png',
    `audio_url` = 'assets/audio/turmas/the-maker/matheus-dias-magnani/matheus-dias-magnani.ogg'
WHERE `id` = 'matheus-dias-magnani';

-- 7. Restaurar professor e horário corretos de ING_11_SEG_A_QUI_MAR (Mariana Lacerda às 11:00)
UPDATE `turmas`
SET `professor_id` = 'mariana-lacerda',
    `hora_inicio` = '11:00'
WHERE `id` = 'ING_11_SEG_A_QUI_MAR'
  AND `professor_id` = 'karine-guillem'
  AND `hora_inicio` = '16:00';

-- 8. Padronizar horários ('8:30' -> '08:30' e 'GRAV' -> 'GRAVAÇÃO')
UPDATE `turmas`
SET `hora_inicio` = '08:30'
WHERE `hora_inicio` = '8:30';

UPDATE `turmas`
SET `hora_inicio` = 'GRAVAÇÃO'
WHERE `hora_inicio` = 'GRAV';
