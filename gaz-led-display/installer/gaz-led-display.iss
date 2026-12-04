; Windows installer for GAZ LED Display for OBS (Inno Setup 6).
;
; CI builds it after the plugin:
;   iscc /DAppVersion=<version> /DSourceDir=<release\RelWithDebInfo\gaz-led-display> ^
;        /DOutputDir=<release> installer\gaz-led-display.iss
;
; It copies the plugin to C:\ProgramData\obs-studio\plugins\gaz-led-display,
; the folder OBS 30+ loads third-party plugins from, and registers an
; uninstaller under Settings > Apps.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\release\RelWithDebInfo\gaz-led-display"
#endif
#ifndef OutputDir
  #define OutputDir "..\release"
#endif

[Setup]
AppId={{B3F1A7D2-5C8E-4F61-9D2A-7E4C1B9F0A63}
AppName=GAZ LED Display for OBS
AppVersion={#AppVersion}
AppVerName=GAZ LED Display for OBS {#AppVersion}
AppPublisher=GAZ Media
AppPublisherURL=https://gazgoc.com.ng/
AppSupportURL=https://github.com/GAZMEDIA/gazcast-obs-docks/issues
DefaultDirName={commonappdata}\obs-studio\plugins\gaz-led-display
UsePreviousAppDir=no
DisableDirPage=yes
DisableProgramGroupPage=yes
UninstallFilesDir={app}\uninstall
UninstallDisplayName=GAZ LED Display for OBS
UninstallDisplayIcon={app}\uninstall\gaz.ico
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
SetupIconFile=gaz.ico
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
OutputDir={#OutputDir}
OutputBaseFilename=gaz-led-display-{#AppVersion}-windows-x64-setup

[Messages]
WelcomeLabel2=This adds GAZ LED Display to OBS Studio: a three-zone LED wall with its own canvas next to Preview and Program, lyrics (also straight from GazPresenter), 50 video templates, cameras, NDI and your live Program.%n%nPlease close OBS Studio before you continue.
FinishedHeadingLabel=GAZ LED Display is installed
FinishedLabelNoIcons=Open OBS Studio. The LED Wall appears beside Preview and Program, and the GAZ LED Display panel is under Docks.%n%nTo send the wall to the LED processor: LED Wall > Output, or Setup > Send to monitor in the panel.

[InstallDelete]
; drop files left by an older version
Type: filesandordirs; Name: "{app}\bin"
Type: filesandordirs; Name: "{app}\data"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "*.pdb"; Flags: recursesubdirs ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "gaz.ico"; DestDir: "{app}\uninstall"; Flags: ignoreversion

[Run]
Filename: "{code:ObsExe}"; WorkingDir: "{code:ObsBinDir}"; Description: "Open OBS Studio now"; Check: ObsFound; Flags: postinstall nowait skipifsilent

[Code]
function ObsInstallDir: String;
begin
  if not RegQueryStringValue(HKLM, 'SOFTWARE\OBS Studio', '', Result) then
    Result := ExpandConstant('{commonpf64}\obs-studio');
end;

function ObsBinDir(Param: String): String;
begin
  Result := AddBackslash(ObsInstallDir) + 'bin\64bit';
end;

function ObsExe(Param: String): String;
begin
  Result := ObsBinDir('') + '\obs64.exe';
end;

function ObsFound: Boolean;
begin
  Result := FileExists(ObsExe(''));
end;

function ObsRunning: Boolean;
var
  Locator, Service, Procs: Variant;
begin
  Result := False;
  try
    Locator := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Locator.ConnectServer('.', 'root\CIMV2');
    Procs := Service.ExecQuery('SELECT ProcessId FROM Win32_Process WHERE Name = ''obs64.exe''');
    Result := Procs.Count > 0;
  except
    Result := CheckForMutexes('OBSStudioCore');
  end;
end;

function InitializeSetup: Boolean;
begin
  Result := True;
  if not ObsFound then
    if SuppressibleMsgBox('OBS Studio was not found on this computer.' + #13#10 + #13#10 +
        'Install OBS Studio 31.1 or newer from https://obsproject.com first.' + #13#10 + #13#10 +
        'Install GAZ LED Display anyway?', mbConfirmation, MB_YESNO, IDYES) = IDNO then
    begin
      Result := False;
      exit;
    end;
  while ObsRunning do
    if SuppressibleMsgBox('OBS Studio is open. Please close OBS Studio, then click OK.',
        mbInformation, MB_OKCANCEL, IDOK) = IDCANCEL then
    begin
      Result := False;
      exit;
    end;
end;

function InitializeUninstall: Boolean;
begin
  Result := True;
  while ObsRunning do
    if SuppressibleMsgBox('OBS Studio is open. Please close OBS Studio, then click OK.',
        mbInformation, MB_OKCANCEL, IDOK) = IDCANCEL then
    begin
      Result := False;
      exit;
    end;
end;
