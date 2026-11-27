<#
  FUWA POS — fija la IP de esta mini PC para la red del LOCAL (producción).

  Uso, YA CONECTADA a la wifi del local (con su contraseña, como cualquier
  equipo nuevo) — si se corre antes de unirse a esa wifi no hay nada que
  configurar todavía y el script se detiene solo:

    powershell -ExecutionPolicy Bypass -File deploy\windows\fijar-ip-local.ps1

  Deja esta mini PC en 192.168.0.200/24, gateway 192.168.0.1 — los mismos
  datos que ya trae deploy\env-local.example para la impresora de cocina
  (192.168.0.201) y para las tablets (http://192.168.0.200:5174).

  Por qué no se puede correr esto antes, estando en la oficina: una IP
  estática solo tiene sentido dentro de la red para la que se fijó. Si aquí
  (red 192.168.1.x) se le pone 192.168.0.200, Windows le cree — pero el
  router de la oficina no reconoce esa dirección como suya y dejaría de
  enrutarle tráfico: la mini PC se queda sin wifi/LAN en el acto, aunque el
  cable o la señal sigan ahí. No es un fallo de la app: es cómo funciona el
  direccionamiento IP. Por eso este paso va SIEMPRE en el sitio, con la mini
  PC ya asociada a la wifi real del local.
#>

param(
  [string]$Ip = "192.168.0.200",
  [int]$PrefixLength = 24,
  [string]$Gateway = "192.168.0.1",
  [string]$Interfaz = "Wi-Fi"
)

$ErrorActionPreference = "Stop"
function Paso($t) { Write-Host "`n[*] $t" -ForegroundColor Cyan }
function Ok($t)   { Write-Host "    OK  $t" -ForegroundColor Green }
function Alto($t) { Write-Host "    X   $t" -ForegroundColor Red; exit 1 }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Alto "Abre PowerShell como administrador y vuelve a intentarlo." }

Paso "Buscando el adaptador '$Interfaz'"
$adaptador = Get-NetAdapter -Name $Interfaz -ErrorAction SilentlyContinue
if (-not $adaptador -or $adaptador.Status -ne "Up") {
  Alto "El adaptador '$Interfaz' no está conectado. Únete primero a la wifi del local (con su contraseña) y vuelve a correr este script."
}
Ok "$Interfaz conectado"

Paso "Confirmando que ya estás en la red del local"
$actual = Get-NetIPAddress -InterfaceAlias $Interfaz -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.PrefixOrigin -eq "Dhcp" } | Select-Object -First 1
if (-not $actual) {
  Write-Host "    !   No se detectó una IP por DHCP en '$Interfaz' — puede que ya tenga una estática puesta. Continuo de todas formas." -ForegroundColor Yellow
} else {
  Ok "IP actual por DHCP: $($actual.IPAddress) (esto se va a reemplazar por la fija $Ip)"
}

Paso "Quitando la configuración IP anterior (DHCP) de '$Interfaz'"
Get-NetIPAddress -InterfaceAlias $Interfaz -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Remove-NetIPAddress -Confirm:$false -ErrorAction SilentlyContinue
Get-NetRoute -InterfaceAlias $Interfaz -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.NextHop -ne "0.0.0.0" } | Remove-NetRoute -Confirm:$false -ErrorAction SilentlyContinue
Ok "limpio"

Paso "Asignando IP fija $Ip/$PrefixLength · gateway $Gateway"
New-NetIPAddress -InterfaceAlias $Interfaz -IPAddress $Ip -PrefixLength $PrefixLength -DefaultGateway $Gateway | Out-Null
Set-DnsClientServerAddress -InterfaceAlias $Interfaz -ServerAddresses $Gateway
Ok "asignada"

Paso "Verificando conectividad contra el router ($Gateway)"
if (Test-Connection -ComputerName $Gateway -Count 2 -Quiet) {
  Ok "el router responde — la mini PC ya está en la red del local"
} else {
  Write-Host "    !   El router no respondió al ping. Revisa la wifi (SSID/contraseña) y que $Gateway sea de verdad su IP." -ForegroundColor Yellow
}

Write-Host "`n=== Listo ===" -ForegroundColor Green
Write-Host "Falta: copy deploy\env-local.example .env  y reiniciar FUWA (ver deploy\windows\LEEME.md)." -ForegroundColor Gray
