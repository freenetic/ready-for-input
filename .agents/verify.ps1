$ErrorActionPreference = 'Stop'

function Invoke-Step {
    param(
        [Parameter(Mandatory = $true)][string]$Label,
        [Parameter(Mandatory = $true)][scriptblock]$Command
    )
    Write-Host "==> $Label" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        Write-Host "FAILED: $Label (exit code $LASTEXITCODE)" -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    Invoke-Step 'Lint (eslint .)' { npm run lint }
    Invoke-Step 'Typecheck (tsc --noEmit)' { npm run typecheck }
    Invoke-Step 'Unit Tests (vitest run)' { npm run test }
    Invoke-Step 'Build (node scripts/build.mjs)' { npm run build }
    Invoke-Step 'E2E Tests (playwright test)' { npm run test:e2e }
    Write-Host 'All verification gates passed.' -ForegroundColor Green
}
finally {
    Pop-Location
}
