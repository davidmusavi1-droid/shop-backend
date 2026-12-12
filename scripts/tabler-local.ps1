param([ValidateSet('Start','StartCommerce','Stop','Clean')][string]$Action='Start',[switch]$NoLaunch)
$commerce=$Action -eq 'StartCommerce'
if($commerce){$Action='Start'}
$ErrorActionPreference='Stop'
$repo=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $repo
$data=Join-Path $repo '.tabler-local'
$pg='C:\Program Files\PostgreSQL\18\bin'
$node=(Get-Command node.exe -ErrorAction SilentlyContinue).Source
if(!(Get-Command npm.cmd -ErrorAction SilentlyContinue)){throw 'Install Node.js 22 LTS with npm from nodejs.org first.'}
if(!$node){throw 'Install Node.js 22 LTS from nodejs.org first.'}
if(!(Test-Path "$pg\postgres.exe")){throw 'Install PostgreSQL 18 from postgresql.org/download/windows first.'}
function Check-Home {
 if((Test-Path $data) -and ((Get-Item -LiteralPath $data).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unsafe preview directory'}
 if(!(Test-Path "$data\owner") -or (Get-Content "$data\owner" -Raw) -ne 'MOTIF-TABLER-LOCAL-1'){throw 'Preview ownership marker missing'}
}
function Stop-Preview {
 Check-Home
 if(Test-Path "$data\server.pid"){
  $taskPid=[int](Get-Content "$data\server.pid")
  $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$taskPid"
  if($proc -and $proc.CommandLine.Contains("$repo\scripts\tabler-local-server.cjs")){Stop-Process -Id $taskPid}
  elseif($proc){throw 'PID belongs to another process'}
  Remove-Item -LiteralPath "$data\server.pid"
 }
 if(Test-Path "$data\pg\postmaster.pid"){
  & "$pg\pg_ctl.exe" -D "$data\pg" -m fast -w stop
  if($LASTEXITCODE){throw 'Could not stop isolated PostgreSQL'}
 }
}
if($Action -ne 'Start'){
 Stop-Preview
 if($Action -eq 'Clean'){
  if((Read-Host 'Delete local synthetic products and images? Type DELETE') -eq 'DELETE'){
   $resolved=(Resolve-Path -LiteralPath $data).Path
   if($resolved -ne (Join-Path $repo '.tabler-local')){throw 'Unsafe cleanup path'}
   $links=Get-ChildItem -LiteralPath $resolved -Recurse -Force | Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}
   if($links){throw 'Cleanup refused: linked files'}
   Remove-Item -LiteralPath $resolved -Recurse -Force
  }
 }
 exit
}
if((Test-Path '.env') -or (Test-Path 'prisma/.env')){throw 'Use a fresh branch ZIP without a .env file.'}
if(!(Test-Path $data)){New-Item -ItemType Directory $data|Out-Null;[IO.File]::WriteAllText("$data\owner",'MOTIF-TABLER-LOCAL-1')}
Check-Home
if(Test-Path "$data\server.pid"){throw 'Use Stop-Tabler before starting again.'}
if(!(Test-Path "$data\settings.json")){
 $cfg=@{db=[guid]::NewGuid().ToString('N');admin='smart-test-'+[guid]::NewGuid().ToString('N')}
 $cfg|ConvertTo-Json|Set-Content "$data\settings.json"
}
$cfg=Get-Content "$data\settings.json"|ConvertFrom-Json
# Remove inherited production configuration before spawning tools or application.
Get-ChildItem Env:|Where-Object {$_.Name -match '^(LIARA_|S3_|AWS_|KAVENEGAR_|ZIBAL_|MOTIF_|ADMIN_|PG)|^(DATABASE_URL|DIRECT_URL|SHADOW_DATABASE_URL)$'}|ForEach-Object {Remove-Item "Env:\$($_.Name)"}
$env:NODE_ENV='test'
$env:PGPASSWORD=$cfg.db
$env:DATABASE_URL="postgresql://motif_smart_test:$($cfg.db)@127.0.0.1:59473/motif_smart_test"
$env:ADMIN_ORIGIN='https://127.0.0.1:4188'
$env:ADMIN_TOKEN=$cfg.admin
$env:PORT='4188'
if($commerce){
 $env:MOTIF_COMMERCE_V2='true'
 $env:MOTIF_CHECKOUT_PREVIEW='true'
 $env:MOTIF_POSTPAID_SHIPPING='true'
 $env:MOTIF_ZIBAL_PROVIDER='mock'
 $env:MOTIF_ACCOUNT_PROVIDER='local-file'
 $env:MOTIF_ACCOUNT_ORIGIN='https://127.0.0.1:4188'
 $env:MOTIF_ACCOUNT_SECRET=$cfg.db+$cfg.admin
 $env:MOTIF_TRACKING_PROVIDER='mock'
 $env:MOTIF_TRACKING_MOCK_PHONE='09111111111'
 $env:MOTIF_TRACKING_OTP_SECRET='tracking-'+$cfg.db+$cfg.admin
}
if(!(Test-Path 'node_modules\@tabler\core')){
 & npm.cmd install
 if($LASTEXITCODE){throw 'Dependency installation failed'}
}
if(!(Test-Path "$data\pg\PG_VERSION")){
 [IO.File]::WriteAllText("$data\pw",$cfg.db)
 & "$pg\initdb.exe" -D "$data\pg" -U motif_smart_test --auth=scram-sha-256 "--pwfile=$data\pw" --locale=C --encoding=UTF8
 if($LASTEXITCODE){throw 'initdb failed'}
 Remove-Item -LiteralPath "$data\pw"
}
if(!(Test-Path "$data\pg\postmaster.pid")){
 $pgProcess=Start-Process "$pg\postgres.exe" -ArgumentList @('-D',('"'+ "$data\pg" +'"'),'-h','127.0.0.1','-p','59473') -WindowStyle Hidden -RedirectStandardError "$data\pg.log" -PassThru
 Start-Sleep -Seconds 3
 if($pgProcess.HasExited){throw 'PostgreSQL startup failed. See pg.log'}
}
$env:PGHOST='127.0.0.1';$env:PGPORT='59473';$env:PGUSER='motif_smart_test'
$exists=& "$pg\psql.exe" -X -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='motif_smart_test'"
if($LASTEXITCODE){throw 'Database identity check failed'}
if($exists -ne '1'){& "$pg\createdb.exe" motif_smart_test;if($LASTEXITCODE){throw 'createdb failed'}}
& .\node_modules\.bin\prisma.cmd generate
if($LASTEXITCODE){throw 'Prisma generation failed'}
& .\node_modules\.bin\prisma.cmd db push --skip-generate
if($LASTEXITCODE){throw 'Isolated schema preparation failed'}
if($commerce){
 & $node scripts/prepare-commerce-local.cjs
 if($LASTEXITCODE){throw 'Local commerce preparation failed'}
}
if(!(Test-Path "$data\tls.json")){
 & $node -e "const fs=require('fs');const c=require('selfsigned').generate([{name:'commonName',value:'127.0.0.1'}],{days:30,keySize:2048,algorithm:'sha256',extensions:[{name:'subjectAltName',altNames:[{type:7,ip:'127.0.0.1'}]}]});fs.writeFileSync('.tabler-local/tls.json',JSON.stringify({key:c.private,cert:c.cert}));"
 if($LASTEXITCODE){throw 'Local TLS preparation failed'}
}
[IO.File]::WriteAllText("$data\LOGIN.txt","https://127.0.0.1:4188/tabler-preview/`r`n"+$cfg.admin)
$server=Start-Process $node -ArgumentList ('"'+ "$repo\scripts\tabler-local-server.cjs" +'"') -WindowStyle Hidden -RedirectStandardOutput "$data\app.log" -RedirectStandardError "$data\error.log" -PassThru
$server.Id|Set-Content "$data\server.pid"
Start-Sleep -Seconds 3
if($server.HasExited){throw 'Application startup failed. See .tabler-local/error.log'}
if(!$NoLaunch){
 Start-Process notepad.exe -ArgumentList ('"'+ "$data\LOGIN.txt" +'"')
 Start-Process 'https://127.0.0.1:4188/tabler-preview/'
}
Write-Host 'Use Stop-Tabler.cmd to stop. Browser certificate warning is expected for this local-only certificate.'
