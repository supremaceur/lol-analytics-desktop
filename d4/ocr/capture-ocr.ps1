# Diablo 4 — Phase 4 : capture d'écran + OCR Windows (décision DD3).
#
# Lancé par l'application (d4/ocr.js) avec PowerShell 5.1. Sort UNE ligne
# JSON UTF-8 sur stdout : { ok, langue, lignes } ou { ok: false, motif }.
# Ne lève jamais : tout échec devient un motif court, à l'application de
# le dire honnêtement (jamais deviner).
#
# -Image <chemin> : lit ce fichier au lieu de capturer l'écran — c'est la
# voie du prototype hors jeu (lot 2) et des essais.
#
# Sans -Image : capture l'écran où se trouve le curseur (l'infobulle d'un
# objet s'affiche près du curseur). L'application rend l'overlay invisible
# pendant la capture pour ne pas se lire elle-même.
#
# ⚠️ Fichier encodé en UTF-8 AVEC BOM : sans lui, PowerShell 5.1 lit le
# script en ANSI et les accents des motifs sont brouillés (piège consigné
# le 27 déc. 2026 dans ETAT.md du chantier).

param([string]$Image = "")

$ErrorActionPreference = "Stop"

function Send-Reponse($objet) {
  $json = ConvertTo-Json -InputObject $objet -Compress -Depth 4
  $octets = [Text.Encoding]::UTF8.GetBytes($json)
  $flux = [Console]::OpenStandardOutput()
  $flux.Write($octets, 0, $octets.Length)
  $flux.Flush()
}

$temporaire = $null
try {
  [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
  Add-Type -AssemblyName System.Runtime.WindowsRuntime

  # WinRT exige des antislashs : un chemin venu avec des barres obliques
  # est normalisé plutôt que refusé.
  $chemin = $Image -replace "/", "\"
  if ($chemin -eq "") {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $curseur = [System.Windows.Forms.Cursor]::Position
    $ecran = [System.Windows.Forms.Screen]::FromPoint($curseur).Bounds
    $bmp = New-Object System.Drawing.Bitmap($ecran.Width, $ecran.Height)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($ecran.X, $ecran.Y, 0, 0, $bmp.Size)
    $g.Dispose()
    $temporaire = Join-Path ([IO.Path]::GetTempPath()) ("draftelyx-d4-" + [Guid]::NewGuid().ToString("N") + ".png")
    $bmp.Save($temporaire, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    $chemin = $temporaire
  }
  if (-not (Test-Path -LiteralPath $chemin)) {
    Send-Reponse @{ ok = $false; motif = "image-introuvable" }
    exit 0
  }

  # Aide : attendre une opération WinRT asynchrone depuis .NET Framework.
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation``1"
  })[0]
  function Wait-WinRt($operation, [Type]$type) {
    $t = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    $t.Wait()
    $t.Result
  }

  $fichier = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($chemin)) ([Windows.Storage.StorageFile])
  $fluxImage = Wait-WinRt ($fichier.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decodeur = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($fluxImage)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $imageLogicielle = Wait-WinRt ($decodeur.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

  $moteur = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $moteur) {
    Send-Reponse @{ ok = $false; motif = "aucun-pack-ocr" }
    exit 0
  }

  $resultat = Wait-WinRt ($moteur.RecognizeAsync($imageLogicielle)) ([Windows.Media.Ocr.OcrResult])
  $lignes = @($resultat.Lines | ForEach-Object { $_.Text })
  Send-Reponse @{ ok = $true; langue = $moteur.RecognizerLanguage.LanguageTag; lignes = $lignes }
  exit 0
} catch {
  Send-Reponse @{ ok = $false; motif = "echec-ocr" }
  exit 0
} finally {
  if ($temporaire -and (Test-Path -LiteralPath $temporaire)) {
    Remove-Item -LiteralPath $temporaire -Force -ErrorAction SilentlyContinue
  }
}
