-- ============================================================================
-- Migration 001: Schema relacional inicial + histórico de versões + auth
-- Projeto: Conectados na Verdade
-- Compatível com MySQL 5.7+ / MySQL 8.0+ / MariaDB 10.3+
-- ============================================================================

CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `version` VARCHAR(64) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `site_configuracao` (
  `id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `schema_version` INT UNSIGNED NOT NULL DEFAULT 1,
  `atualizado_em` DATE NOT NULL,
  `moeda` VARCHAR(10) NOT NULL DEFAULT 'BRL',
  `idioma` VARCHAR(16) NOT NULL DEFAULT 'pt-BR',
  `ano_letivo` SMALLINT UNSIGNED NOT NULL DEFAULT 2026,
  `pix_chave` VARCHAR(255) DEFAULT NULL,
  `pix_qr_code_url` VARCHAR(500) DEFAULT NULL,
  `pix_prazo_confirmacao_horas` SMALLINT UNSIGNED NOT NULL DEFAULT 24,
  `plano_titulo` VARCHAR(255) DEFAULT NULL,
  `plano_subtitulo` TEXT DEFAULT NULL,
  `plano_promocao_titulo` VARCHAR(255) DEFAULT NULL,
  `plano_promocao_texto` TEXT DEFAULT NULL,
  `plano_promocao_regras_json` LONGTEXT DEFAULT NULL,
  `extra_json` LONGTEXT DEFAULT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `professores` (
  `id` VARCHAR(100) NOT NULL,
  `nome` VARCHAR(255) NOT NULL,
  `tratamento` VARCHAR(100) NOT NULL DEFAULT 'Professor(a)',
  `foto_url` VARCHAR(500) DEFAULT NULL,
  `rota` VARCHAR(255) DEFAULT NULL,
  `instagram` VARCHAR(120) DEFAULT NULL,
  `versiculo` VARCHAR(500) DEFAULT NULL,
  `audio_url` VARCHAR(500) DEFAULT NULL,
  `audio_descricao` VARCHAR(500) DEFAULT NULL,
  `biografia_json` LONGTEXT DEFAULT NULL,
  `apresentacoes_por_materia_json` LONGTEXT DEFAULT NULL,
  `ativo` TINYINT(1) NOT NULL DEFAULT 1,
  `ordem` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_professores_ativo_ordem` (`ativo`, `ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `materias` (
  `id` VARCHAR(100) NOT NULL,
  `nome` VARCHAR(255) NOT NULL,
  `carga_semanal_minutos` INT UNSIGNED DEFAULT NULL,
  `preco_centavos` INT UNSIGNED DEFAULT NULL,
  `rotulo_preco` VARCHAR(120) DEFAULT NULL,
  `rota` VARCHAR(255) DEFAULT NULL,
  `oferta_ids_json` LONGTEXT DEFAULT NULL,
  `ordem` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_materias_ordem` (`ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ofertas` (
  `id` VARCHAR(100) NOT NULL,
  `nome` VARCHAR(255) NOT NULL,
  `materia_id` VARCHAR(100) DEFAULT NULL,
  `rota` VARCHAR(255) DEFAULT NULL,
  `ativo` TINYINT(1) NOT NULL DEFAULT 1,
  `ordem` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ofertas_materia_id` (`materia_id`),
  KEY `idx_ofertas_ativo_ordem` (`ativo`, `ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `materiais` (
  `id` VARCHAR(100) NOT NULL,
  `nome` VARCHAR(255) NOT NULL,
  `idade_min` TINYINT UNSIGNED DEFAULT NULL,
  `idade_max` TINYINT UNSIGNED DEFAULT NULL,
  `preco_centavos` INT UNSIGNED DEFAULT NULL,
  `preco_parcelado_centavos` INT UNSIGNED DEFAULT NULL,
  `max_parcelas` TINYINT UNSIGNED DEFAULT NULL,
  `frete` TINYINT(1) NOT NULL DEFAULT 1,
  `edicoes_json` LONGTEXT DEFAULT NULL,
  `links_json` LONGTEXT DEFAULT NULL,
  `ordem` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_materiais_ordem` (`ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `turmas` (
  `id` VARCHAR(100) NOT NULL,
  `oferta_id` VARCHAR(100) NOT NULL,
  `professor_id` VARCHAR(100) DEFAULT NULL,
  `material_id` VARCHAR(100) DEFAULT NULL,
  `publico_nivel` VARCHAR(150) DEFAULT NULL,
  `publico_idade_min` TINYINT UNSIGNED DEFAULT NULL,
  `publico_idade_max` TINYINT UNSIGNED DEFAULT NULL,
  `publico_rotulo` VARCHAR(255) DEFAULT NULL,
  `hora_inicio` VARCHAR(10) DEFAULT NULL,
  `dias_json` VARCHAR(100) DEFAULT NULL,
  `series_json` VARCHAR(255) DEFAULT NULL,
  `duracao_minutos` SMALLINT UNSIGNED DEFAULT NULL,
  `preco_centavos` INT UNSIGNED DEFAULT NULL,
  `ativo` TINYINT(1) NOT NULL DEFAULT 1,
  `ordem` INT NOT NULL DEFAULT 0,
  `audio_especifico_url` VARCHAR(500) DEFAULT NULL,
  `audio_especifico_titulo` VARCHAR(255) DEFAULT NULL,
  `audio_extra_url` VARCHAR(500) DEFAULT NULL,
  `audio_extra_titulo` VARCHAR(255) DEFAULT NULL,
  `material_url` VARCHAR(500) DEFAULT NULL,
  `foto_especifica_url` VARCHAR(500) DEFAULT NULL,
  `apresentacao_especifica_json` LONGTEXT DEFAULT NULL,
  `versiculo_especifico` TEXT DEFAULT NULL,
  `posicao` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_turmas_oferta_id` (`oferta_id`),
  KEY `idx_turmas_professor_id` (`professor_id`),
  KEY `idx_turmas_material_id` (`material_id`),
  KEY `idx_turmas_ativo_ordem` (`ativo`, `ordem`, `posicao`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `depoimentos` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `professor_id` VARCHAR(100) DEFAULT NULL,
  `materia` VARCHAR(120) DEFAULT NULL,
  `tipo` VARCHAR(20) NOT NULL DEFAULT 'texto',
  `autor` VARCHAR(255) NOT NULL,
  `autor_desc` VARCHAR(255) DEFAULT NULL,
  `estado` VARCHAR(120) DEFAULT NULL,
  `texto` TEXT DEFAULT NULL,
  `audio_url` VARCHAR(500) DEFAULT NULL,
  `audio_tipo` VARCHAR(100) DEFAULT NULL,
  `ordem` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_depoimentos_professor_id` (`professor_id`),
  KEY `idx_depoimentos_materia` (`materia`),
  KEY `idx_depoimentos_ordem` (`ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `series` (
  `id` VARCHAR(100) NOT NULL,
  `nome` VARCHAR(255) NOT NULL,
  `idade_min` TINYINT UNSIGNED DEFAULT NULL,
  `idade_max` TINYINT UNSIGNED DEFAULT NULL,
  `observacao` VARCHAR(500) DEFAULT NULL,
  `rota` VARCHAR(255) DEFAULT NULL,
  `encontros_json` LONGTEXT DEFAULT NULL,
  `ordem` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_series_ordem` (`ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `plano_valores_itens` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `materia` VARCHAR(255) NOT NULL,
  `carga` VARCHAR(120) NOT NULL,
  `com_alianca` VARCHAR(60) NOT NULL,
  `sem_alianca` VARCHAR(60) NOT NULL,
  `ordem` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_plano_valores_ordem` (`ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `site_programas` (
  `chave` VARCHAR(100) NOT NULL,
  `dados_json` LONGTEXT NOT NULL,
  `ordem` INT NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`chave`),
  KEY `idx_site_programas_ordem` (`ordem`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `site_versoes` (
  `version` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `filename` VARCHAR(120) NOT NULL,
  `payload_json` LONGTEXT NOT NULL,
  `size_bytes` INT UNSIGNED NOT NULL DEFAULT 0,
  `turmas_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `professores_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `note` VARCHAR(255) NOT NULL DEFAULT '',
  `is_current` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`version`),
  UNIQUE KEY `uq_site_versoes_filename` (`filename`),
  KEY `idx_site_versoes_is_current` (`is_current`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `admin_auth` (
  `id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `password_hash` VARCHAR(255) NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
