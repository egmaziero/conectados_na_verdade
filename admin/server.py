#!/usr/bin/env python3
"""
Servidor local do Painel Administrativo de Conectados na Verdade.
Roda em Python 3 puro sem dependências externas.
Usa a mesma estrutura versionada de produção (assets/data/versions/ + assets/data/latest.json).
"""

import http.server
import socketserver
import json
import os
import re
import sys
import shutil
import datetime
import urllib.parse
import webbrowser
import mimetypes

# Diretório raiz do projeto (um nível acima de admin/)
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADMIN_DIR = os.path.join(BASE_DIR, 'admin')
DATA_DIR = os.path.join(BASE_DIR, 'assets', 'data')
VERSIONS_DIR = os.path.join(DATA_DIR, 'versions')
BACKUP_DIR = os.path.join(DATA_DIR, 'backups')

LATEST_MANIFEST = os.path.join(DATA_DIR, 'latest.json')
PRIMARY_JSON = os.path.join(DATA_DIR, 'site-data.example.json')
PRODUCTION_JSON = os.path.join(DATA_DIR, 'site-data.json')

VERSION_FILENAME_RE = re.compile(r'^site-data\.v(\d{1,6})_(\d{8}_\d{6})\.json$')

# Garantir existência de diretórios
os.makedirs(VERSIONS_DIR, exist_ok=True)
os.makedirs(os.path.join(BASE_DIR, 'assets', 'img'), exist_ok=True)
os.makedirs(os.path.join(BASE_DIR, 'assets', 'audio'), exist_ok=True)


def parse_version_number(filename):
    m = VERSION_FILENAME_RE.match(filename)
    return int(m.group(1)) if m else 0


def read_manifest():
    if not os.path.isfile(LATEST_MANIFEST):
        return None
    try:
        with open(LATEST_MANIFEST, 'r', encoding='utf-8') as f:
            data = json.load(f)
            return data if isinstance(data, dict) else None
    except Exception:
        return None


def list_versions():
    manifest = read_manifest()
    meta_by_file = {}
    if manifest and isinstance(manifest.get('versions'), list):
        for entry in manifest['versions']:
            if isinstance(entry, dict) and entry.get('filename'):
                meta_by_file[entry['filename']] = entry

    active_file = os.path.basename(manifest.get('file', '')) if manifest else ''
    items = []

    if os.path.isdir(VERSIONS_DIR):
        for fname in os.listdir(VERSIONS_DIR):
            if not VERSION_FILENAME_RE.match(fname):
                continue
            fpath = os.path.join(VERSIONS_DIR, fname)
            if not os.path.isfile(fpath):
                continue
            stat = os.stat(fpath)
            meta = meta_by_file.get(fname, {})
            created_iso = meta.get('createdAt') or datetime.datetime.fromtimestamp(stat.st_mtime).astimezone().isoformat(timespec='seconds')
            try:
                dt = datetime.datetime.fromisoformat(created_iso)
                criado_em = dt.strftime('%d/%m/%Y %H:%M:%S')
            except Exception:
                criado_em = datetime.datetime.fromtimestamp(stat.st_mtime).strftime('%d/%m/%Y %H:%M:%S')

            items.append({
                "version": parse_version_number(fname),
                "filename": fname,
                "arquivo": fname,
                "file": f"versions/{fname}",
                "createdAt": created_iso,
                "criadoEm": criado_em,
                "size": stat.st_size,
                "tamanho": stat.st_size,
                "turmas": meta.get("turmas"),
                "professores": meta.get("professores"),
                "note": meta.get("note", ""),
                "isCurrent": (active_file != '' and fname == active_file),
            })

    items.sort(key=lambda x: (x['version'], x['filename']), reverse=True)
    if items and not any(x['isCurrent'] for x in items):
        items[0]['isCurrent'] = True
    return items


def load_latest():
    manifest = read_manifest()
    if manifest and manifest.get('file'):
        fname = os.path.basename(manifest['file'])
        vpath = os.path.join(VERSIONS_DIR, fname)
        if VERSION_FILENAME_RE.match(fname) and os.path.isfile(vpath):
            with open(vpath, 'r', encoding='utf-8') as f:
                return {
                    "version": manifest.get('version', parse_version_number(fname)),
                    "filename": fname,
                    "file": f"versions/{fname}",
                    "updatedAt": manifest.get('updatedAt'),
                    "data": json.load(f),
                }

    versions = list_versions()
    if versions:
        newest = versions[0]
        vpath = os.path.join(VERSIONS_DIR, newest['filename'])
        with open(vpath, 'r', encoding='utf-8') as f:
            return {
                "version": newest['version'],
                "filename": newest['filename'],
                "file": newest['file'],
                "updatedAt": newest['createdAt'],
                "data": json.load(f),
            }

    for path in (PRODUCTION_JSON, PRIMARY_JSON):
        if os.path.isfile(path):
            with open(path, 'r', encoding='utf-8') as f:
                return {
                    "version": 0,
                    "filename": os.path.basename(path),
                    "file": os.path.basename(path),
                    "updatedAt": None,
                    "data": json.load(f),
                }

    return {
        "version": 0,
        "filename": "site-data.json",
        "file": "site-data.json",
        "updatedAt": None,
        "data": {"erro": "Arquivo de dados não encontrado", "professores": [], "turmas": []},
    }


def atomic_write(target_path, content):
    directory = os.path.dirname(target_path)
    os.makedirs(directory, exist_ok=True)
    tmp_path = os.path.join(directory, f".tmp_{os.getpid()}_{datetime.datetime.now().timestamp()}")
    with open(tmp_path, 'w', encoding='utf-8') as f:
        f.write(content)
    os.replace(tmp_path, target_path)


def save_data(data, note="Salvo pelo painel administrativo (local)"):
    """Salva uma nova versão imutável em assets/data/versions/ e atualiza latest.json."""
    if not isinstance(data, dict):
        raise ValueError("Os dados enviados devem ser um objeto JSON.")
    if not isinstance(data.get('professores'), list) or not isinstance(data.get('turmas'), list):
        raise ValueError("Estrutura inválida: campos 'professores' e 'turmas' são obrigatórios.")

    existing = list_versions()
    max_version = max((v['version'] for v in existing), default=0)

    now = datetime.datetime.now().astimezone()
    now_iso = now.isoformat(timespec='seconds')
    now_date = now.strftime('%Y-%m-%d')
    ts = now.strftime('%Y%m%d_%H%M%S')

    next_version = max_version + 1
    data['atualizadoEm'] = now_date
    encoded = json.dumps(data, indent=2, ensure_ascii=False) + '\n'

    new_filename = f"site-data.v{next_version:04d}_{ts}.json"
    new_rel = f"versions/{new_filename}"
    new_path = os.path.join(VERSIONS_DIR, new_filename)

    # 1. Grava nova versão imutável
    atomic_write(new_path, encoded)

    # 2. Atualiza manifesto latest.json
    new_entry = {
        "version": next_version,
        "filename": new_filename,
        "file": new_rel,
        "createdAt": now_iso,
        "size": len(encoded.encode('utf-8')),
        "turmas": len(data.get('turmas', [])),
        "professores": len(data.get('professores', [])),
        "note": note or "Salvo pelo painel administrativo (local)",
    }

    history = [new_entry]
    for ev in existing:
        if ev['filename'] == new_filename:
            continue
        history.append({
            "version": ev['version'],
            "filename": ev['filename'],
            "file": ev['file'],
            "createdAt": ev['createdAt'],
            "size": ev['size'],
            "turmas": ev['turmas'],
            "professores": ev['professores'],
            "note": ev['note'],
        })

    manifest = {
        "version": next_version,
        "filename": new_filename,
        "file": new_rel,
        "updatedAt": now_iso,
        "atualizadoEm": now_date,
        "note": new_entry['note'],
        "versions": history,
    }
    atomic_write(LATEST_MANIFEST, json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')

    # 3. Sincroniza arquivos legados
    for legacy_path in (PRODUCTION_JSON, PRIMARY_JSON):
        try:
            atomic_write(legacy_path, encoded)
        except Exception as e:
            print(f"Aviso ao sincronizar {legacy_path}: {e}")

    return {
        "sucesso": True,
        "version": next_version,
        "filename": new_filename,
        "file": new_rel,
        "atualizadoEm": now_date,
        "updatedAt": now_iso,
        "mensagem": f"Versão v{next_version} salva com sucesso!",
    }


class AdminHandler(http.server.SimpleHTTPRequestHandler):
    """Handler HTTP customizado com rotas de API para o CRUD e versionamento."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, format, *args):
        sys.stdout.write(f"[{datetime.datetime.now().strftime('%H:%M:%S')}] {format % args}\n")

    def send_json(self, data, status_code=200):
        payload = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(payload)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token')
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == '/api/site-data.php':
            action = (query.get('action') or ['latest'])[0].strip().lower()
            try:
                if action == 'latest':
                    latest = load_latest()
                    self.send_json({
                        "sucesso": True,
                        "source": "local-json",
                        **latest,
                    })
                elif action == 'session':
                    latest = load_latest()
                    self.send_json({
                        "sucesso": True,
                        "serverMode": "python-local",
                        "storage": "local-json",
                        "dbConnected": True,
                        "dbError": None,
                        "migrationsPending": 0,
                        "authenticated": True,
                        "csrfToken": "local-dev",
                        "currentVersion": latest.get("version"),
                        "latestFile": latest.get("filename"),
                        "updatedAt": latest.get("updatedAt"),
                        "writable": True,
                        "hasCustomPassword": False,
                    })
                elif action == 'versions':
                    versions = list_versions()
                    active = next((v for v in versions if v['isCurrent']), versions[0] if versions else None)
                    self.send_json({
                        "sucesso": True,
                        "source": "local-json",
                        "activeVersion": active['version'] if active else None,
                        "activeFile": active['filename'] if active else None,
                        "versions": versions,
                    })
                else:
                    self.send_json({"sucesso": False, "erro": f"Ação não suportada no modo local: {action}"}, status_code=404)
            except Exception as e:
                self.send_json({"sucesso": False, "erro": str(e)}, status_code=500)
            return

        if path == '/api/data':
            try:
                latest = load_latest()
                self.send_json(latest['data'])
            except Exception as e:
                self.send_json({"erro": str(e)}, status_code=500)
            return

        elif path == '/api/latest':
            try:
                latest = load_latest()
                self.send_json({"sucesso": True, **latest})
            except Exception as e:
                self.send_json({"sucesso": False, "erro": str(e)}, status_code=500)
            return

        elif path in ('/api/versions', '/api/backups'):
            try:
                versions = list_versions()
                active = next((v for v in versions if v['isCurrent']), versions[0] if versions else None)
                self.send_json({
                    "sucesso": True,
                    "activeVersion": active['version'] if active else None,
                    "activeFile": active['file'] if active else None,
                    "versions": versions,
                    "backups": versions,
                })
            except Exception as e:
                self.send_json({"sucesso": False, "erro": str(e)}, status_code=500)
            return

        elif path == '/api/download':
            fname = os.path.basename((query.get('file') or [''])[0])
            if not VERSION_FILENAME_RE.match(fname):
                self.send_json({"sucesso": False, "erro": "Nome de arquivo inválido."}, status_code=400)
                return
            fpath = os.path.join(VERSIONS_DIR, fname)
            if not os.path.isfile(fpath):
                self.send_json({"sucesso": False, "erro": "Versão não encontrada."}, status_code=404)
                return
            with open(fpath, 'rb') as f:
                content = f.read()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Disposition', f'attachment; filename="{fname}"')
            self.send_header('Content-Length', str(len(content)))
            self.end_headers()
            self.wfile.write(content)
            return

        elif path == '/api/stats':
            try:
                data = load_latest()['data']
                stats = {
                    "professores": len(data.get("professores", [])),
                    "turmas": len(data.get("turmas", [])),
                    "depoimentos": len(data.get("depoimentos", [])),
                    "materias": len(data.get("materias", [])),
                    "ofertas": len(data.get("ofertas", [])),
                    "materiais": len(data.get("materiais", [])),
                    "atualizadoEm": data.get("atualizadoEm", "N/A"),
                }
                self.send_json(stats)
            except Exception as e:
                self.send_json({"erro": str(e)}, status_code=500)
            return

        if path in ('/', '/admin', '/admin/'):
            index_path = os.path.join(ADMIN_DIR, 'index.html')
            self.serve_file(index_path, 'text/html; charset=utf-8')
            return

        if path.startswith('/admin/'):
            rel_path = path[len('/admin/'):]
            target_path = os.path.join(ADMIN_DIR, rel_path)
            if os.path.exists(target_path) and os.path.isfile(target_path):
                mime, _ = mimetypes.guess_type(target_path)
                self.serve_file(target_path, mime or 'application/octet-stream')
                return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        content_length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_length)

        if path == '/api/save':
            try:
                payload = json.loads(body.decode('utf-8'))
                if isinstance(payload, dict) and isinstance(payload.get('data'), dict):
                    data = payload['data']
                    note = str(payload.get('note', '')).strip()
                else:
                    data = payload
                    note = ''
                res = save_data(data, note=note)
                self.send_json(res)
            except Exception as e:
                self.send_json({"sucesso": False, "erro": str(e)}, status_code=500)
            return

        elif path == '/api/restore':
            try:
                payload = json.loads(body.decode('utf-8'))
                arquivo = os.path.basename(str(payload.get('arquivo', '')))
                if not VERSION_FILENAME_RE.match(arquivo):
                    self.send_json({"sucesso": False, "erro": "Nome do arquivo de versão inválido."}, status_code=400)
                    return

                target_path = os.path.join(VERSIONS_DIR, arquivo)
                if not os.path.isfile(target_path):
                    self.send_json({"sucesso": False, "erro": "Arquivo de versão não encontrado."}, status_code=404)
                    return

                with open(target_path, 'r', encoding='utf-8') as f:
                    restored_data = json.load(f)

                src_version = parse_version_number(arquivo)
                res = save_data(restored_data, note=f"Restaurado da versão v{src_version} ({arquivo})")
                restored_data['atualizadoEm'] = res['atualizadoEm']
                res['data'] = restored_data
                res['restoredFrom'] = arquivo
                res['mensagem'] = f"Versão v{src_version} restaurada e publicada como nova versão v{res['version']}!"
                self.send_json(res)
            except Exception as e:
                self.send_json({"sucesso": False, "erro": str(e)}, status_code=500)
            return

        elif path == '/api/upload':
            try:
                payload = json.loads(body.decode('utf-8'))
                import base64
                tipo = payload.get('tipo', 'img')
                nome_arquivo = payload.get('nomeArquivo')
                b64_data = payload.get('conteudoBase64')
                subpasta = payload.get('subpasta', '')

                if not nome_arquivo or not b64_data:
                    self.send_json({"erro": "Arquivo ou dados incompletos."}, status_code=400)
                    return

                if ',' in b64_data:
                    b64_data = b64_data.split(',', 1)[1]

                file_bytes = base64.b64decode(b64_data)
                clean_name = os.path.basename(nome_arquivo).replace(' ', '_')
                target_folder = os.path.join(BASE_DIR, 'assets', tipo)
                if subpasta:
                    target_folder = os.path.join(target_folder, subpasta)
                os.makedirs(target_folder, exist_ok=True)

                file_dest = os.path.join(target_folder, clean_name)
                with open(file_dest, 'wb') as f:
                    f.write(file_bytes)

                rel_url = f"assets/{tipo}/" + (f"{subpasta}/" if subpasta else "") + clean_name

                self.send_json({
                    "sucesso": True,
                    "url": rel_url,
                    "mensagem": f"Arquivo salvo com sucesso em {rel_url}"
                })
            except Exception as e:
                self.send_json({"sucesso": False, "erro": str(e)}, status_code=500)
            return

        self.send_error(404, "Rota POST não encontrada")

    def serve_file(self, file_path, content_type):
        try:
            with open(file_path, 'rb') as f:
                content = f.read()
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(content)))
            self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            self.wfile.write(content)
        except Exception as e:
            self.send_error(500, f"Erro ao ler arquivo: {e}")


def find_available_port(start_port=8080, max_attempts=20):
    import socket
    for port in range(start_port, start_port + max_attempts):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(('127.0.0.1', port))
                return port
            except OSError:
                continue
    return start_port


def run_server():
    port = find_available_port(8080)
    server_address = ('127.0.0.1', port)

    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(server_address, AdminHandler) as httpd:
        url = f"http://localhost:{port}/"
        print("=" * 60)
        print("  CONECTADOS NA VERDADE - PAINEL ADMINISTRATIVO LOCAL")
        print("=" * 60)
        print(f" Servidor iniciado com sucesso!")
        print(f" Endereço: {url}")
        print(f" Pasta de dados: {DATA_DIR}")
        print(f" Versões salvas: {VERSIONS_DIR}")
        print("-" * 60)
        print(" Pressione Ctrl+C para encerrar o servidor.")
        print("=" * 60)

        try:
            webbrowser.open(url)
        except Exception:
            pass

        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nEncerrando servidor administrativo. Até logo!")


if __name__ == '__main__':
    run_server()
