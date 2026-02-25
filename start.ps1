# start.ps1 - Inicia todos os serviços do Deye Bridge
#
# Arquivos de produção (backend/):
#   backend\api.py, backend\collector.py, backend\ws_server.py, backend\ws_client.py
#   backend\db.py, backend\config.py, backend\log_manager.py, backend\telegram_notifier.py
#
# Scripts utilitários (backend/scripts/):
#   python backend\scripts\setup_db.py       → inicializa o banco
#   python backend\scripts\init_db.py        → verifica/cria tabelas
#   python backend\scripts\check_db.py       → inspeciona registros do banco
#   python backend\scripts\check_db_config.py → mostra configurações salvas
#   python backend\scripts\seed_test_data.py  → insere dados de teste
#
# Diagnósticos (backend/scripts/diagnostics/):
#   python backend\scripts\diagnostics\test_modbus.py
#   python backend\scripts\diagnostics\test_aggressive.py
#   python backend\scripts\diagnostics\listener_8898.py
#   python backend\scripts\diagnostics\listener_udp_9100.py

Write-Host "Iniciando Deye Bridge..." -ForegroundColor Cyan

$CurrentDir = Get-Location

# 1. Iniciar WebSocket Server
Write-Host "[1/4] Iniciando WebSocket Server..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$CurrentDir'; python backend\ws_server.py" -WindowStyle Normal

# 2. Iniciar API REST
Write-Host "[2/4] Iniciando API REST..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$CurrentDir'; python backend\api.py" -WindowStyle Normal

# 3. Iniciar Coletor (Modbus)
Write-Host "[3/4] Iniciando Coletor de Dados..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$CurrentDir'; python backend\collector.py" -WindowStyle Normal

# 4. Iniciar Frontend (Next.js)
Write-Host "[4/4] Iniciando Interface Web (Frontend)..." -ForegroundColor Yellow
Set-Location "$CurrentDir\frontend"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "npm run dev" -WindowStyle Normal
Set-Location $CurrentDir

Write-Host "`nServiços iniciados!" -ForegroundColor Green
Write-Host "API: http://localhost:8000"
Write-Host "Web: http://localhost:3000"
Write-Host "WS:  port 8765"
