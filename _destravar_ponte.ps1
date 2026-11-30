$ErrorActionPreference = 'SilentlyContinue'
Set-Location 'c:\Users\Lucas\Documents\RoboFluxoB3'

$alvos = Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -match 'bot_mt5_ciclo15' }
$pids = ($alvos | ForEach-Object { $_.ProcessId }) -join ', '
"PIDs encontrados: $pids" | Out-File '_restart.txt' -Encoding utf8

foreach ($p in $alvos) { Stop-Process -Id $p.ProcessId -Force }
Start-Sleep -Seconds 2

# ORDERS_BLOCKED=0 (destravada para entradas na conta DEMO)
$env:ORDERS_BLOCKED = '0'

Start-Process cmd -ArgumentList '/c', 'cd /d c:\Users\Lucas\Documents\RoboFluxoB3 && set ORDERS_BLOCKED=0 && venv\Scripts\python.exe -u bot_mt5_ciclo15.py >> ponte_mt5_live.log 2>&1' -WindowStyle Hidden
Start-Sleep -Seconds 8

$porta = Get-NetTCPConnection -LocalPort 8765 -State Listen | Select-Object -First 1
"PORTA 8765 DESTRAVADA PID=" + $porta.OwningProcess | Out-File '_restart.txt' -Append -Encoding utf8
