# stop.ps1 - Para todos os serviços do Deye Bridge

Write-Host "Parando todos os serviços..." -ForegroundColor Red

# 1. Matar processos que ocupam as portas 8000 (API) e 8765 (WS)
$PortsToClear = @(8000, 8765)
foreach ($port in $PortsToClear) {
    Write-Host "Limpando porta $port..." -ForegroundColor Yellow
    Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | ForEach-Object {
        try {
            Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
        } catch { }
    }
}

# 2. Parar processos do Python (filtramos pelo nome do script no CommandLine)
$ScriptsToStop = @("backend\\api.py", "backend\\collector.py", "backend\\ws_server.py")

foreach ($script in $ScriptsToStop) {
    Write-Host "Encerrando $script..." -ForegroundColor Yellow
    Get-CimInstance Win32_Process -Filter "Name = 'python.exe' and CommandLine like '%$script%'" | ForEach-Object {
        try {
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        } catch { }
    }
}

# 3. Parar Frontend (Node.exe)
Write-Host "Encerrando Frontend (Node.js/Next)..." -ForegroundColor Yellow
Get-Process | Where-Object { $_.MainWindowTitle -like "*npm run dev*" -or ($_.ProcessName -eq "node" -and ($_.Path -match "frontend")) } | Stop-Process -Force -ErrorAction SilentlyContinue

# Alternativa para o Next.js
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | ForEach-Object {
    if ($_.CommandLine -match "next-remote-watch" -or $_.CommandLine -match "next-dev") {
        Write-Host "Matando processo Next.js ($($_.ProcessId))..."
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "`nServiços interrompidos!" -ForegroundColor Green
