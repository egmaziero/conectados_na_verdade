<?php
/**
 * Migration 002: Importação inicial dos dados de assets/data/site-data.json para o MySQL.
 *
 * Idempotente: só importa se a tabela `site_configuracao` ainda estiver vazia.
 * Se você já populou o banco manualmente (ex.: via seed_initial_data.sql no phpMyAdmin),
 * esta migração apenas se registra como concluída sem sobrescrever nada.
 */

declare(strict_types=1);

return function (PDO $pdo, string $baseDir): string {
    $count = (int)$pdo->query('SELECT COUNT(*) FROM site_configuracao')->fetchColumn();
    if ($count > 0) {
        return 'Tabelas já possuem dados; importação inicial ignorada sem sobrescrever.';
    }

    $candidates = [
        $baseDir . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . 'site-data.json',
        $baseDir . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . 'site-data.example.json',
    ];

    $sourcePath = null;
    foreach ($candidates as $path) {
        if (is_file($path)) {
            $sourcePath = $path;
            break;
        }
    }

    if ($sourcePath === null) {
        throw new RuntimeException(
            'Arquivo assets/data/site-data.json não encontrado para a importação inicial.'
        );
    }

    $raw = file_get_contents($sourcePath);
    if ($raw === false) {
        throw new RuntimeException('Não foi possível ler o arquivo: ' . $sourcePath);
    }

    $data = json_decode($raw, true);
    if (!is_array($data)) {
        throw new RuntimeException('Arquivo JSON inicial inválido: ' . json_last_error_msg());
    }

    $saved = db_save_site_data(
        $pdo,
        $data,
        'Importação inicial do JSON (' . basename($sourcePath) . ')',
        true
    );

    return sprintf(
        'Dados importados de %s (%d professores, %d turmas, versão v%d).',
        basename($sourcePath),
        count($data['professores'] ?? []),
        count($data['turmas'] ?? []),
        (int)$saved['version']
    );
};
