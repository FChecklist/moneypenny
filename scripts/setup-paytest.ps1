# Project: MONEYPENNY | Change ID: CHG-MNP-20261228-PAYTESTSETUP | Date: 2026-12-28
# Purpose: the owner runs this ONCE to get the one rupee / one US dollar payment tests ready. It:
#   1. adds the item "rs1_test" (100 credits) to the price list for tambola, bingo, luckydraw, townhall, dpdp and startup;
#   2. sets the one rupee test pack (inr_test_pack = {"100": 100});
#   3. makes one new product key each for townhall, dpdp and startup and saves it straight into that product's hosting settings.
#      The games console already has its keys: they are not touched.
# Nothing secret is shown or written to disk. Secrets are typed with hidden input and handed to wrangler through its input pipe.
# (The Supabase tool cannot read a value from a pipe, so the DPDP values are passed to it directly; they are not printed.)
# After the tests run:  .\scripts\setup-paytest.ps1 -Cleanup   removes the test pack and switches the test items off.
# Needs: you are signed in to Cloudflare (npx wrangler login) and to Supabase (supabase login).
param(
  [string]$Url = 'https://moneypenny.corporatetambola.com',
  [string]$TenantId = '',
  [string]$DpdpProjectRef = 'pcrjmlpuqsbocqfwoxod',
  [string]$TownhallProject = 'voter-list',
  [string]$StartupProject = 'rajat-agarwal-startup-coach',
  [switch]$TurnOn,    # also sets PAYTEST_ENABLED=1 for the three products. Without it the tests stay off.
  [switch]$Cleanup
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$Url = $Url.TrimEnd('/')
$Products = 'tambola', 'bingo', 'luckydraw', 'townhall', 'dpdp', 'startup'

function Read-Hidden([string]$Prompt) {
  $s = Read-Host -Prompt $Prompt -AsSecureString
  ([System.Net.NetworkCredential]::new('', $s)).Password.Trim()
}
function Get-Hmac([string]$Secret, [string]$Text) {
  $h = [System.Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($Secret))
  -join ($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)) | ForEach-Object { $_.ToString('x2') })
}
function Get-Sha256([string]$Text) {
  $h = [System.Security.Cryptography.SHA256]::Create()
  -join ($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)) | ForEach-Object { $_.ToString('x2') })
}
function Get-NowMs { [string][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

# A call signed with the master secret (making and removing keys).
function Invoke-Setup([hashtable]$Body) {
  if ($TenantId) { $Body.tenant_id = $TenantId }
  $raw = $Body | ConvertTo-Json -Compress
  $ts = Get-NowMs
  $sig = Get-Hmac $script:Master "mnp-setup`n$ts`n$raw"
  Invoke-RestMethod -Method Post -Uri "$Url/v1/setup" -ContentType 'application/json' -Headers @{ 'x-setup-ts' = $ts; 'x-setup-sig' = $sig } -Body $raw
}
# A call signed with an admin key (price list and settings).
function Invoke-Admin([string]$Path, [hashtable]$Body) {
  $raw = $Body | ConvertTo-Json -Compress -Depth 5
  $ts = Get-NowMs
  $nonce = [guid]::NewGuid().ToString('N')
  $idem = [guid]::NewGuid().ToString('N')
  $sig = Get-Hmac $script:AdminSecret (@($ts, $nonce, 'PUT', $Path, (Get-Sha256 $raw), $idem) -join "`n")
  $headers = @{ 'x-mnp-key' = $script:AdminKeyId; 'x-mnp-timestamp' = $ts; 'x-mnp-nonce' = $nonce; 'x-mnp-signature' = $sig; 'idempotency-key' = $idem }
  Invoke-RestMethod -Method Put -Uri "$Url$Path" -ContentType 'application/json' -Headers $headers -Body $raw | Out-Null
}
function Set-PagesSecret([string]$Project, [string]$Name, [string]$Value) {
  $Value | & npx --yes wrangler@3 pages secret put $Name --project-name $Project | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "wrangler could not save $Name on $Project. Run 'npx wrangler login' and try again." }
  Write-Host "  saved $Name on $Project"
}
function Set-DpdpSecrets([string[]]$Pairs) {
  & supabase secrets set @Pairs --project-ref $DpdpProjectRef | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "supabase could not save the DPDP settings. Run 'supabase login' and try again." }
  Write-Host "  saved $(($Pairs | ForEach-Object { $_.Split('=')[0] }) -join ', ') on the DPDP project"
}
function Confirm-Step([string]$Question) { (Read-Host -Prompt "$Question (y/n)").Trim() -match '^(y|yes)$' }

$script:Master = Read-Hidden 'Moneypenny master secret (MNP_MASTER_SECRET)'
if ($script:Master.Length -lt 32) { throw 'The master secret has at least 32 characters.' }
$script:AdminKeyId = (Read-Host -Prompt 'Moneypenny admin key id (press Enter to make a temporary one)').Trim()
$temporary = $false
if ($script:AdminKeyId) { $script:AdminSecret = Read-Hidden 'Moneypenny admin key secret' }
else {
  $k = Invoke-Setup @{ action = 'issue_key'; scope = 'admin'; label = 'paytest-setup-temporary' }
  $script:AdminKeyId = $k.key_id; $script:AdminSecret = $k.secret; $temporary = $true
}

try {
  if ($Cleanup) {
    Invoke-Admin '/v1/admin/settings' @{ inr_test_pack = $null }
    foreach ($p in $Products) { Invoke-Admin '/v1/admin/catalogue' @{ product = $p; item = 'rs1_test'; credits = 100; active = 0 } }
    Write-Host 'Test pack removed and test items switched off. Also delete PAYTEST_ENABLED on each product.'
    return
  }
  foreach ($p in $Products) {
    Invoke-Admin '/v1/admin/catalogue' @{ product = $p; item = 'rs1_test'; credits = 100 }
    Write-Host "price list: $p rs1_test = 100 credits"
  }
  Invoke-Admin '/v1/admin/settings' @{ inr_test_pack = @{ '100' = 100 } }
  Write-Host 'test pack: 100 credits = 1 rupee (US$ 1 is already 100 credits)'

  # name of the product, and the names its hosting uses for the key id and the key secret
  $targets = @(
    @{ product = 'townhall'; idName = 'MNP_KEY'; secretName = 'MNP_SECRET' },
    @{ product = 'dpdp'; idName = 'MNP_KEY_ID'; secretName = 'MNP_KEY_SECRET' },
    @{ product = 'startup'; idName = 'MNP_KEY'; secretName = 'MNP_SECRET' }
  )
  foreach ($t in $targets) {
    $name = $t.product
    if (-not (Confirm-Step "Make a new key for $name and save it in its hosting settings?")) { continue }
    $extra = @{}
    if ($name -eq 'townhall') { $extra.PAYTEST_OWNER_EMAIL = (Read-Host -Prompt 'Townhall: your sign-in e-mail on the console').Trim().ToLower() }
    if ($name -eq 'startup') {
      $extra.PAYTEST_OWNER_KEY = Read-Hidden 'Rajat Sir: make up a test key of 16 or more characters (you will type it on /console/)'
      if ($extra.PAYTEST_OWNER_KEY.Length -lt 16) { Write-Host '  too short; startup skipped'; continue }
    }
    if ($TurnOn) { $extra.PAYTEST_ENABLED = '1' }
    $key = Invoke-Setup @{ action = 'issue_key'; scope = 'api'; product = $name; label = "paytest-$name" }
    try {
      $values = @{ MNP_URL = $Url; $t.idName = $key.key_id; $t.secretName = $key.secret } + $extra
      if ($name -eq 'dpdp') { Set-DpdpSecrets @($values.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) }
      else {
        $project = if ($name -eq 'townhall') { $TownhallProject } else { $StartupProject }
        foreach ($v in $values.GetEnumerator()) { Set-PagesSecret $project $v.Key $v.Value }
      }
    }
    catch {
      # a key that was not saved anywhere is of no use to anybody: take it away again
      Invoke-Setup @{ action = 'revoke_key'; key_id = $key.key_id } | Out-Null
      throw
    }
  }
  Write-Host 'Done. Cloudflare settings take effect at the next deployment of that project.'
}
finally {
  if ($temporary) {
    Invoke-Setup @{ action = 'revoke_key'; key_id = $script:AdminKeyId } | Out-Null
    Write-Host 'temporary admin key removed'
  }
  $script:Master = $null; $script:AdminSecret = $null
}
