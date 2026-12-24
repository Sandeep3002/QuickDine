# Starts the QuickDine backend and frontend in separate windows, from any folder.
$root = $PSScriptRoot

if (-not (Test-Path "$root\backend\.env")) {
    Copy-Item "$root\backend\.env.example" "$root\backend\.env"
}

Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\backend'; uvicorn app.main:app --reload --port 8000"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\frontend'; npm run dev"

Write-Host 'Backend:  http://localhost:8000/docs'
Write-Host 'Frontend: http://localhost:5173/owner.html'
