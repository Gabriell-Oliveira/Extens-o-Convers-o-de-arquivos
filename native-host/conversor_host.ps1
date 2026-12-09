<#
  Auxiliar nativo do "Conversor de Arquivos".
  O Chrome inicia este script (via conversor_host.bat) e conversa com ele pelo stdin/stdout:
  cada mensagem = 4 bytes com o tamanho (little-endian) + JSON em UTF-8.

  Protocolo (extensão -> auxiliar):
    {cmd:'ping'}                                        -> {type:'pong', version, soffice, source}
    {cmd:'begin', name, size, options:{target, excelOnePage}} -> {type:'ready'}
         target = 'pdf'  (Office -> PDF)   ou   'docx' (PDF -> Word, modo visual)
    {cmd:'chunk', data:<base64>}  (repetido)            -> {type:'ack', received}
    {cmd:'end'}                                         -> {type:'converting'}, {type:'result', size, ext},
                                                           {type:'chunk', data} (repetido), {type:'done'}
  Erros: {type:'error', code, detail}. As mensagens em português ficam na extensão.

  SEGURANÇA
  - O Chrome só deixa a extensão com o ID registrado no manifesto falar com este auxiliar.
  - Só aceita os formatos da lista, até 200 MB; o arquivo é salvo com nome fixo (sem caminhos do usuário).
  - Nunca executa comandos recebidos: só chama o soffice com parâmetros fixos.
  - O LibreOffice roda com um perfil próprio em que macros, OLE/DDE e links não confiáveis estão desligados.
  - O log não guarda nomes de arquivos.

  IMPORTANTE: nada pode ser escrito no stdout além das mensagens do protocolo.
#>
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'comum.ps1')

$VERSION    = '1.1.0'
$CHUNK      = 512KB          # pedaço devolvido ao Chrome (limite do Chrome: 1 MB por mensagem)
$MAX_SIZE   = 200MB
$TIMEOUT_MS = 180000         # 3 minutos por arquivo
$OFFICE     = @('doc', 'docx', 'odt', 'rtf', 'txt', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp')
$CALC       = @('xls', 'xlsx', 'ods', 'csv')

$stdin  = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()
$utf8   = New-Object System.Text.UTF8Encoding($false)
$logFile = Join-Path $BASE 'auxiliar.log'

function Write-Log([string]$text) {
  try {
    # rotação simples: o log nunca passa de ~512 KB
    if ((Test-Path -LiteralPath $logFile) -and (Get-Item -LiteralPath $logFile).Length -gt 512KB) {
      Move-Item -LiteralPath $logFile -Destination "$logFile.old" -Force
    }
    Add-Content -LiteralPath $logFile -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $text) -Encoding UTF8
  } catch { }
}

function Fail([string]$code, [string]$detail = '') { throw [System.Exception]::new("$code|$detail") }

# ---------- protocolo ----------
function Read-Exact([int]$n) {
  $buf = New-Object byte[] $n
  $off = 0
  while ($off -lt $n) {
    $r = $stdin.Read($buf, $off, $n - $off)
    if ($r -le 0) { return $null }   # o Chrome fechou a conexão
    $off += $r
  }
  return , $buf
}

function Read-Message {
  $len = Read-Exact 4
  if ($null -eq $len) { return $null }
  $n = [BitConverter]::ToInt32($len, 0)
  if ($n -le 0 -or $n -gt 4MB) { Fail 'PROTOCOL' "tamanho de mensagem invalido: $n" }
  $body = Read-Exact $n
  if ($null -eq $body) { return $null }
  return $utf8.GetString($body)
}

function Send-Raw([string]$json) {
  $b = $utf8.GetBytes($json)
  $stdout.Write([BitConverter]::GetBytes([int]$b.Length), 0, 4)
  $stdout.Write($b, 0, $b.Length)
  $stdout.Flush()
}
function Send-Message($obj) { Send-Raw (ConvertTo-Json $obj -Compress -Depth 4) }

# ---------- LibreOffice ----------
function Format-Arg([string]$a) {
  # regras de aspas do Windows (CommandLineToArgvW)
  if ($a -notmatch '[\s"]') { return $a }
  $s = $a -replace '(\\*)"', '$1$1\"'
  $s = $s -replace '(\\+)$', '$1$1'
  return '"' + $s + '"'
}

function Stop-Tree([int]$processId) {
  try { & taskkill.exe /PID $processId /T /F | Out-Null } catch { }
}

<#
  Perfil exclusivo do LibreOffice com configurações de segurança.
  Nomes conferidos no esquema oficial (share/registry/main.xcd):
   - DisableMacrosExecution: desliga Basic, Python, JavaScript e BeanShell
   - MacroSecurityLevel 3 ("muito alto"): reforço caso a opção acima seja ignorada
   - DisableActiveContent: desliga objetos OLE embutidos e DDE
   - BlockUntrustedRefererLinks: não segue links de documentos não confiáveis
#>
function Initialize-SecureProfile([string]$profileDir) {
  $userDir = Join-Path $profileDir 'user'
  $xcu = Join-Path $userDir 'registrymodifications.xcu'
  if ((Test-Path -LiteralPath $xcu) -and (Select-String -LiteralPath $xcu -Pattern 'DisableActiveContent' -SimpleMatch -Quiet)) { return }
  [void](New-Item -ItemType Directory -Force -Path $userDir)
  $sec = '/org.openoffice.Office.Common/Security/Scripting'
  $item = { param($name, $value) "<item oor:path=`"$sec`"><prop oor:name=`"$name`" oor:op=`"fuse`"><value>$value</value></prop></item>" }
  $content = '<?xml version="1.0" encoding="UTF-8"?>' + "`r`n" +
    '<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' + "`r`n" +
    (& $item 'DisableMacrosExecution' 'true') + "`r`n" +
    (& $item 'MacroSecurityLevel' '3') + "`r`n" +
    (& $item 'DisableActiveContent' 'true') + "`r`n" +
    (& $item 'BlockUntrustedRefererLinks' 'true') + "`r`n" +
    '</oor:items>'
  [System.IO.File]::WriteAllText($xcu, $content, $utf8)
  Write-Log 'perfil seguro do LibreOffice aplicado'
}

function Invoke-Soffice([string]$exe, [string]$inFile, [string]$outDir, [string]$convertTo, [string]$inFilter) {
  $profileDir = Join-Path $BASE 'perfil'
  Initialize-SecureProfile $profileDir
  $profileUri = ([System.Uri]$profileDir).AbsoluteUri
  $argList = @("-env:UserInstallation=$profileUri", '--headless', '--invisible', '--norestore', '--nologo',
    '--nodefault', '--nolockcheck', '--nofirststartwizard')
  if ($inFilter) { $argList += "--infilter=$inFilter" }
  $argList += @('--convert-to', $convertTo, '--outdir', $outDir, $inFile)

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = ($argList | ForEach-Object { Format-Arg $_ }) -join ' '
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  # redireciona tudo: o LibreOffice NÃO pode herdar nosso stdin/stdout (são do protocolo)
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  Write-Log "executando: --convert-to $convertTo $(if ($inFilter) { "--infilter=$inFilter" })"

  $p = [System.Diagnostics.Process]::Start($psi)
  $p.StandardInput.Close()
  $outTask = $p.StandardOutput.ReadToEndAsync()
  $errTask = $p.StandardError.ReadToEndAsync()
  if (-not $p.WaitForExit($TIMEOUT_MS)) {
    Stop-Tree $p.Id
    Fail 'TIMEOUT' ''
  }
  # o soffice.exe repassa a conversão ao soffice.bin; esperar o fim da saída garante que terminou
  [void]$outTask.Wait(30000)
  [void]$errTask.Wait(5000)
  $out = ''
  if ($outTask.IsCompleted) { $out = $outTask.Result }
  if ($errTask.IsCompleted) { $out += $errTask.Result }
  # a saída do LibreOffice contém caminhos; no log fica só o filtro usado
  $filterUsed = if ($out -match 'using filter\s*:\s*(.+)') { $Matches[1].Trim() } else { $out.Trim() -replace '[A-Za-z]:\\[^\s]*', '<caminho>' }
  Write-Log "soffice terminou (codigo $($p.ExitCode)): $filterUsed"
  return @{ code = $p.ExitCode; output = $filterUsed }
}

# ---------- limpeza de trabalhos antigos (ex.: conversões canceladas) ----------
function Clear-OldJobs {
  $jobs = Join-Path $BASE 'jobs'
  if (-not (Test-Path -LiteralPath $jobs)) { return }
  Get-ChildItem -LiteralPath $jobs -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddHours(-2) } |
    ForEach-Object { try { Remove-Item -LiteralPath $_.FullName -Recurse -Force } catch { } }
}

# ---------- programa principal ----------
function Main {
  [void](New-Item -ItemType Directory -Force -Path $BASE)
  $job = $null; $stream = $null
  $state = @{ size = 0; received = 0; ext = ''; target = 'pdf'; inFile = ''; outDir = ''; onePage = $false; soffice = $null }

  try {
    while ($true) {
      $raw = Read-Message
      if ($null -eq $raw) { break }

      # caminho rápido para os pedaços (evita o ConvertFrom-Json, lento em textos grandes)
      $prefix = '{"cmd":"chunk","data":"'
      if ($raw.StartsWith($prefix)) {
        if ($null -eq $stream) { Fail 'PROTOCOL' 'chunk antes de begin' }
        $bytes = [Convert]::FromBase64String($raw.Substring($prefix.Length, $raw.Length - $prefix.Length - 2))
        if ($state.received + $bytes.Length -gt $state.size) { Fail 'PROTOCOL' 'recebido mais que o tamanho informado' }
        $stream.Write($bytes, 0, $bytes.Length)
        $state.received += $bytes.Length
        Send-Message @{ type = 'ack'; received = $state.received }
        continue
      }

      $msg = $raw | ConvertFrom-Json

      if ($msg.cmd -eq 'ping') {
        $s = Find-Soffice
        Send-Message @{ type = 'pong'; version = $VERSION; soffice = $s.path; source = $s.source }
      }
      elseif ($msg.cmd -eq 'begin') {
        if ($null -ne $stream) { Fail 'PROTOCOL' 'begin repetido' }
        $name = [string]$msg.name
        if ($name.Length -gt 255) { Fail 'PROTOCOL' 'nome longo demais' }
        $state.ext = ([System.IO.Path]::GetExtension($name)).TrimStart('.').ToLowerInvariant()
        $state.target = if ([string]$msg.options.target -eq 'docx') { 'docx' } else { 'pdf' }
        $ok = if ($state.target -eq 'docx') { $state.ext -eq 'pdf' } else { $OFFICE -contains $state.ext }
        if (-not $ok) { Fail 'BAD_EXT' $state.ext }
        $state.size = [int64]$msg.size
        if ($state.size -le 0) { Fail 'EMPTY' '' }
        if ($state.size -gt $MAX_SIZE) { Fail 'TOO_BIG' '' }
        $state.soffice = (Find-Soffice).path
        if (-not $state.soffice) { Fail 'NO_SOFFICE' '' }
        $state.onePage = ($msg.options.excelOnePage -eq $true)

        Clear-OldJobs
        $job = Join-Path (Join-Path $BASE 'jobs') ([guid]::NewGuid().ToString('N'))
        $state.outDir = Join-Path $job 'saida'
        [void](New-Item -ItemType Directory -Force -Path (Join-Path $job 'entrada'))
        [void](New-Item -ItemType Directory -Force -Path $state.outDir)
        # nome fixo e seguro (o nome original fica só na extensão)
        $state.inFile = Join-Path (Join-Path $job 'entrada') ("documento." + $state.ext)
        $stream = [System.IO.File]::Create($state.inFile)
        Write-Log "inicio: .$($state.ext) -> $($state.target) ($($state.size) bytes)"
        Send-Message @{ type = 'ready' }
      }
      elseif ($msg.cmd -eq 'end') {
        if ($null -eq $stream) { Fail 'PROTOCOL' 'end antes de begin' }
        $stream.Close(); $stream = $null
        if ($state.received -ne $state.size) { Fail 'PROTOCOL' "incompleto: $($state.received)/$($state.size)" }

        # valida a assinatura do arquivo PDF (evita mandar outro tipo de arquivo disfarçado)
        if ($state.ext -eq 'pdf') {
          $head = New-Object byte[] 5
          $fs = [System.IO.File]::OpenRead($state.inFile)
          try { [void]$fs.Read($head, 0, 5) } finally { $fs.Dispose() }
          if ([System.Text.Encoding]::ASCII.GetString($head) -ne '%PDF-') { Fail 'BAD_EXT' 'pdf' }
        }

        Send-Message @{ type = 'converting' }
        $inFilter = $null
        if ($state.target -eq 'docx') {
          # PDF -> Word: abre o PDF no Writer (cada bloco vira uma caixa de texto posicionada)
          $convertTo = 'docx:MS Word 2007 XML'
          $inFilter = 'writer_pdf_import'
        } elseif ($state.onePage -and ($CALC -contains $state.ext)) {
          # LibreOffice 7.4+: cada planilha vira uma única página
          $convertTo = 'pdf:calc_pdf_Export:{"SinglePageSheets":{"type":"boolean","value":"true"}}'
        } else {
          $convertTo = 'pdf'
        }
        $r = Invoke-Soffice $state.soffice $state.inFile $state.outDir $convertTo $inFilter

        $outFile = Get-ChildItem -LiteralPath $state.outDir -Filter "*.$($state.target)" -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $outFile) { Fail 'CONVERT_FAILED' ("codigo " + $r.code + ". " + $r.output) }

        $bytes = [System.IO.File]::ReadAllBytes($outFile.FullName)
        Send-Message @{ type = 'result'; size = $bytes.Length; ext = $state.target }
        for ($off = 0; $off -lt $bytes.Length; $off += $CHUNK) {
          $len = [Math]::Min($CHUNK, $bytes.Length - $off)
          Send-Raw ('{"type":"chunk","data":"' + [Convert]::ToBase64String($bytes, $off, $len) + '"}')
        }
        Send-Message @{ type = 'done' }
        Write-Log "concluido: $($bytes.Length) bytes"
        break
      }
      else {
        Fail 'PROTOCOL' 'comando desconhecido'
      }
    }
  }
  catch {
    $m = $_.Exception.Message
    if ($m -match '^([A-Z_]+)\|(.*)$') { $code = $Matches[1]; $detail = $Matches[2] }
    else { $code = 'INTERNAL'; $detail = $m -replace '[A-Za-z]:\\[^\s]*', '<caminho>' }
    Write-Log "ERRO $code $detail"
    try { Send-Message @{ type = 'error'; code = $code; detail = $detail } } catch { }
  }
  finally {
    if ($stream) { $stream.Dispose() }
    if ($job -and (Test-Path -LiteralPath $job)) {
      try { Remove-Item -LiteralPath $job -Recurse -Force } catch { }
    }
  }
}

Main | Out-Null
