#ifndef MyAppVersion
  #define MyAppVersion "1.1.0"
#endif

#ifndef SourceDir
  #define SourceDir "..\..\proxy-tls\dist"
#endif

#ifndef OutputName
  #define OutputName "roger-tls-proxy-windows-x64-setup"
#endif

[Setup]
AppId={{4E2A9B71-8C1F-4D63-A520-9F7E3D1C6B01}
AppName=Roger PR Master TLS Proxy
AppVersion={#MyAppVersion}
AppVerName=Roger PR Master TLS Proxy {#MyAppVersion}
VersionInfoVersion={#MyAppVersion}
AppPublisher=Arkanista
AppPublisherURL=https://github.com/Arkanista/ROGER-RACS4-Web-Manager
AppSupportURL=https://github.com/Arkanista/ROGER-RACS4-Web-Manager/issues
AppUpdatesURL=https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases
DefaultDirName={autopf}\RogerTlsProxy
DefaultGroupName=Roger PR Master TLS Proxy
AllowNoIcons=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=roger-tls-proxy.ico
UninstallDisplayIcon={app}\roger-tls-proxy.exe
UninstallDisplayName=Roger PR Master TLS Proxy
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
OutputBaseFilename={#OutputName}
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "polish"; MessagesFile: "compiler:Languages\Polish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "trayautostart"; Description: "Uruchamiaj ikonę stanu w zasobniku systemowym przy logowaniu do Windows"; GroupDescription: "Zasobnik systemowy:"

[Files]
Source: "{#SourceDir}\roger-tls-proxy.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\roger-tls-proxy-tray.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\proxy-tls\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Registry]
Root: HKLM; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "RogerTlsProxyTray"; ValueData: """{app}\roger-tls-proxy-tray.exe"""; Tasks: trayautostart; Flags: uninsdeletevalue

[Icons]
Name: "{group}\Roger PR Master TLS Proxy (ikona w zasobniku)"; Filename: "{app}\roger-tls-proxy-tray.exe"; WorkingDir: "{app}"
Name: "{group}\Otwórz folder certyfikatów i konfiguracji"; Filename: "{app}"
Name: "{group}\Podgląd logu (roger-tls-proxy.log)"; Filename: "notepad.exe"; Parameters: """{app}\roger-tls-proxy.log"""
Name: "{group}\Pokaż odcisk SHA-256 certyfikatu"; Filename: "{cmd}"; Parameters: "/k """"{app}\roger-tls-proxy.exe"" fingerprint --cert ""{app}\server.crt"""""; IconFilename: "{app}\roger-tls-proxy.exe"
Name: "{group}\{cm:UninstallProgram,Roger PR Master TLS Proxy}"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\roger-tls-proxy-tray.exe"; WorkingDir: "{app}"; Description: "Uruchom ikonę stanu w zasobniku systemowym"; Flags: nowait postinstall skipifsilent runasoriginaluser

[Code]
var
  ConfigPage: TInputQueryWizardPage;
  OptionsPage: TInputOptionWizardPage;

procedure InitializeWizard;
begin
  ConfigPage := CreateInputQueryPage(
    wpSelectDir,
    'Konfiguracja proxy TLS 1.3 / mTLS',
    'Podaj parametry nasłuchu szyfrowanego i lokalnego serwera Roger PR Master.',
    'Jeśli aktualizujesz istniejącą instalację, dotychczasowy plik proxy_config.json i certyfikaty zostaną zachowane.'
  );
  ConfigPage.Add('Port nasłuchu szyfrowanego TLS:', False);
  ConfigPage.Add('Lokalny adres Roger PR Master (host:port):', False);
  ConfigPage.Add('Dodatkowe IP lub domena serwera (SAN, opcjonalnie):', False);
  ConfigPage.Add('Dozwolone IP serwera WWW (allowlista, opcjonalnie):', False);

  ConfigPage.Values[0] := '64443';
  ConfigPage.Values[1] := '127.0.0.1:64181';
  ConfigPage.Values[2] := '';
  ConfigPage.Values[3] := '';

  OptionsPage := CreateInputOptionPage(
    ConfigPage.ID,
    'Opcje bezpieczeństwa i usługi Windows',
    'Wybierz ustawienia zabezpieczeń oraz uruchomienia usługi RogerTlsProxy.',
    'Wskazówka: najpierw przetestuj połączenie TLS w panelu WWW, zanim zablokujesz jawny port 64181.',
    False,
    False
  );
  OptionsPage.Add('Wymagaj certyfikatu klienta mTLS (zalecane)');
  OptionsPage.Add('Zablokuj w Zaporze Windows zewnętrzny dostęp do jawnego portu 64181');
  OptionsPage.Add('Uruchom usługę RogerTlsProxy od razu po instalacji');
  OptionsPage.Add('Otwórz folder z certyfikatami po zakończeniu instalacji');

  OptionsPage.Values[0] := True;
  OptionsPage.Values[1] := False;
  OptionsPage.Values[2] := True;
  OptionsPage.Values[3] := True;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM roger-tls-proxy-tray.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop RogerTlsProxy', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(1200);
  Result := '';
end;

function RunHidden(const FileName, Params: String): Integer;
var
  ResultCode: Integer;
begin
  ResultCode := -1;
  Exec(FileName, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := ResultCode;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  AppDir, ExePath, CfgPath, CertPath, FpPath, ScPath, NetshPath, CmdPath: String;
  ListenPort, TargetAddr, ExtraHosts, AllowIps: String;
  InitArgs, BinPath, CreateParams, ConfigParams: String;
  QueryCode: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    AppDir := ExpandConstant('{app}');
    ExePath := AppDir + '\roger-tls-proxy.exe';
    CfgPath := AppDir + '\proxy_config.json';
    CertPath := AppDir + '\server.crt';
    FpPath := AppDir + '\SERVER_FINGERPRINT.txt';
    ScPath := ExpandConstant('{sys}\sc.exe');
    NetshPath := ExpandConstant('{sys}\netsh.exe');
    CmdPath := ExpandConstant('{cmd}');

    ListenPort := Trim(ConfigPage.Values[0]);
    if ListenPort = '' then ListenPort := '64443';
    TargetAddr := Trim(ConfigPage.Values[1]);
    if TargetAddr = '' then TargetAddr := '127.0.0.1:64181';
    ExtraHosts := Trim(ConfigPage.Values[2]);
    AllowIps := Trim(ConfigPage.Values[3]);

    { 1. Generowanie certyfikatów i proxy_config.json (tylko jeśli nie istnieją) }
    if not FileExists(CfgPath) then
    begin
      InitArgs := 'init --dir "' + AppDir + '" --listen "0.0.0.0:' + ListenPort + '" --target "' + TargetAddr + '"';
      if ExtraHosts <> '' then
        InitArgs := InitArgs + ' --hosts "' + ExtraHosts + '"';
      if AllowIps <> '' then
        InitArgs := InitArgs + ' --allow "' + AllowIps + '"';
      if not OptionsPage.Values[0] then
        InitArgs := InitArgs + ' --no-mtls';
      RunHidden(ExePath, InitArgs);
    end;

    { 2. Zapis odcisku SHA-256 certyfikatu serwera }
    if FileExists(CertPath) then
    begin
      RunHidden(CmdPath, '/c ""' + ExePath + '" fingerprint --cert "' + CertPath + '" > "' + FpPath + '""');
    end;

    { 3. Reguły Zapory Windows }
    RunHidden(NetshPath, 'advfirewall firewall delete rule name="Roger TLS Proxy (TCP ' + ListenPort + ')"');
    RunHidden(NetshPath, 'advfirewall firewall add rule name="Roger TLS Proxy (TCP ' + ListenPort + ')" dir=in action=allow protocol=TCP localport=' + ListenPort);

    if OptionsPage.Values[1] then
    begin
      RunHidden(NetshPath, 'advfirewall firewall delete rule name="Roger PR Master Block Plain TCP 64181"');
      RunHidden(NetshPath, 'advfirewall firewall add rule name="Roger PR Master Block Plain TCP 64181" dir=in action=block protocol=TCP localport=64181 remoteip=Any');
    end;

    { 4. Rejestracja lub aktualizacja usługi Windows }
    BinPath := '\"' + ExePath + '\" run --config \"' + CfgPath + '\"';
    QueryCode := RunHidden(ScPath, 'query RogerTlsProxy');
    if QueryCode = 0 then
    begin
      ConfigParams := 'config RogerTlsProxy binPath= "' + BinPath + '" start= auto';
      RunHidden(ScPath, ConfigParams);
    end
    else
    begin
      CreateParams := 'create RogerTlsProxy binPath= "' + BinPath + '" start= auto DisplayName= "Roger PR Master TLS Proxy"';
      RunHidden(ScPath, CreateParams);
    end;

    RunHidden(ScPath, 'description RogerTlsProxy "Szyfrujace proxy TLS 1.3 / mTLS dla serwera kontroli dostepu Roger PR Master"');
    RunHidden(ScPath, 'failure RogerTlsProxy reset= 86400 actions= restart/3000/restart/5000/restart/10000');

    if OptionsPage.Values[2] then
    begin
      RunHidden(ScPath, 'start RogerTlsProxy');
    end;
  end
  else if CurStep = ssDone then
  begin
    if (not WizardSilent) and OptionsPage.Values[3] then
    begin
      ShellExec('open', ExpandConstant('{app}'), '', '', SW_SHOWNORMAL, ewNoWait, QueryCode);
    end;
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  AppDir, ScPath, NetshPath, PsPath: String;
begin
  AppDir := ExpandConstant('{app}');
  ScPath := ExpandConstant('{sys}\sc.exe');
  NetshPath := ExpandConstant('{sys}\netsh.exe');

  if CurUninstallStep = usUninstall then
  begin
    RunHidden(ExpandConstant('{sys}\taskkill.exe'), '/F /IM roger-tls-proxy-tray.exe');
    RunHidden(ScPath, 'stop RogerTlsProxy');
    Sleep(1000);
    RunHidden(ScPath, 'delete RogerTlsProxy');
    RunHidden(NetshPath, 'advfirewall firewall delete rule name="Roger PR Master Block Plain TCP 64181"');
    PsPath := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
    RunHidden(PsPath, '-NoProfile -ExecutionPolicy Bypass -Command "Get-NetFirewallRule -DisplayName ''Roger TLS Proxy*'' -ErrorAction SilentlyContinue | Remove-NetFirewallRule"');
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    if (not UninstallSilent) and
       (MsgBox('Czy usunąć również wygenerowane certyfikaty, logi oraz plik proxy_config.json z katalogu instalacji?', mbConfirmation, MB_YESNO) = IDYES) then
    begin
      DeleteFile(AppDir + '\proxy_config.json');
      DeleteFile(AppDir + '\ca.crt');
      DeleteFile(AppDir + '\ca.key');
      DeleteFile(AppDir + '\server.crt');
      DeleteFile(AppDir + '\server.key');
      DeleteFile(AppDir + '\client.crt');
      DeleteFile(AppDir + '\client.key');
      DeleteFile(AppDir + '\SERVER_FINGERPRINT.txt');
      DeleteFile(AppDir + '\roger-tls-proxy.log');
      RemoveDir(AppDir);
    end;
  end;
end;
