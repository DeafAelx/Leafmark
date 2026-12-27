param([switch]$Remove)
$ErrorActionPreference='Stop'
$exe=Join-Path $PSScriptRoot 'Leafmark.exe'
$cmd='"'+$exe+'" "%1"'
$classes=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Classes')
$app='Applications\Leafmark.exe'
$prog='Leafmark.Markdown'
$ext='.md\OpenWithProgids'
foreach($name in @($app,$prog)){
 $key=$classes.OpenSubKey("$name\shell\open\command")
 if($key -and $key.GetValue('') -ne $cmd){throw 'A different Leafmark installation is registered. Unregister it from its original folder first.'}
}
if($Remove){
 $classes.DeleteSubKeyTree($app,$false);$classes.DeleteSubKeyTree($prog,$false)
 $k=$classes.OpenSubKey($ext,$true);if($k){$k.DeleteValue($prog,$false)}
}else{
 if(!(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'Leafmark.exe not found'}
 foreach($name in @($app,$prog)){
  $classes.CreateSubKey($name).SetValue('FriendlyAppName','Leafmark')
  $classes.CreateSubKey("$name\shell\open\command").SetValue('',$cmd)
  $classes.CreateSubKey("$name\DefaultIcon").SetValue('',('"'+$exe+'",0'))
 }
 $classes.CreateSubKey("$app\SupportedTypes").SetValue('.md','')
 $classes.CreateSubKey($prog).SetValue('','Leafmark Markdown')
 $classes.CreateSubKey($ext).SetValue($prog,'')
}
Write-Output 'Leafmark: Open With settings updated.'
