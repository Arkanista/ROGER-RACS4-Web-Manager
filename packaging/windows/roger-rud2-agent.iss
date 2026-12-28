#ifndef MyAppVersion
  #define MyAppVersion "1.1.0"
#endif

#ifndef SourceDir
  #define SourceDir "..\..\agent\windows\dist"
#endif

#ifndef OutputName
  #define OutputName "roger-rud2-agent-windows-x64-setup"
#endif

[Setup]
AppId={{9C4D1E82-6B3A-4F90-8E12-7A5B4C2D8E02}
AppName=Roger RUD-2 USB Reader Agent
AppVersion={#MyAppVersion}
AppVerName=Roger RUD-2 USB Reader Agent {#MyAppVersion}
VersionInfoVersion={#MyAppVersion}
AppPublisher=Arkanista
AppPublisherURL=https://github.com/Arkanista/ROGER-RACS4-Web-Manager
AppSupportURL=https://github.com/Arkanista/ROGER-RACS4-Web-Manager/issues
AppUpdatesURL=https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases
DefaultDirName={autopf}\RogerRUD2Agent
DefaultGroupName=Roger RUD-2 Agent
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=roger-rud2-agent.ico
UninstallDisplayIcon={app}\roger-agent.exe
UninstallDisplayName=Roger RUD-2 USB Reader Agent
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
Name: "autostart"; Description: "Uruchamiaj agenta automatycznie w tle przy logowaniu do Windows"; GroupDescription: "Autostart:"
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Dirs]
Name: "{app}"; Permissions: users-modify

[Files]
Source: "{#SourceDir}\roger-agent-tray.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\roger-agent.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "run_hidden.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\agent\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "RogerRUD2Agent"; ValueData: """{app}\roger-agent-tray.exe"" --config ""{app}\agent_config.json"""; Tasks: autostart; Flags: uninsdeletevalue

[Icons]
Name: "{group}\Roger RUD-2 Agent (ikona w zasobniku)"; Filename: "{app}\roger-agent-tray.exe"; Parameters: "--config ""{app}\agent_config.json"""; WorkingDir: "{app}"
Name: "{group}\Roger RUD-2 Agent (konsola diagnostyczna)"; Filename: "{app}\roger-agent.exe"; Parameters: "--config ""{app}\agent_config.json"""; WorkingDir: "{app}"
Name: "{group}\Test czytnika USB RUD-2"; Filename: "{cmd}"; Parameters: "/k """"{app}\roger-agent.exe"" --test-reader"""; WorkingDir: "{app}"; IconFilename: "{app}\roger-agent.exe"
Name: "{group}\Otwórz folder konfiguracji"; Filename: "{app}"
Name: "{group}\{cm:UninstallProgram,Roger RUD-2 Agent}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Roger RUD-2 Agent"; Filename: "{app}\roger-agent-tray.exe"; Parameters: "--config ""{app}\agent_config.json"""; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\roger-agent-tray.exe"; Parameters: "--config ""{app}\agent_config.json"""; WorkingDir: "{app}"; Description: "Uruchom Roger RUD-2 Agent (ikona w zasobniku)"; Flags: nowait postinstall skipifsilent

[Code]
var
  ConfigPage: TInputQueryWizardPage;
  SslPage: TInputOptionWizardPage;

function EscapeJson(const S: String): String;
var
  R: String;
begin
  R := S;
  StringChangeEx(R, '\', '\\', True);
  StringChangeEx(R, '"', '\"', True);
  Result := R;
end;

function SaveUtf8Text(const FileName, Content: String): Boolean;
var
  Lines: TArrayOfString;
begin
  SetArrayLength(Lines, 1);
  Lines[0] := Content;
  Result := SaveStringsToUTF8File(FileName, Lines, False);
end;

function RunHidden(const FileName, Params: String): Integer;
var
  ResultCode: Integer;
begin
  ResultCode := -1;
  Exec(FileName, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := ResultCode;
end;

procedure InitializeWizard;
begin
  ConfigPage := CreateInputQueryPage(
    wpSelectDir,
    'Konfiguracja połączenia z panelem WWW',
    'Podaj adres serwera ROGER RACS4 Web Manager oraz nazwę tego stanowiska.',
    'Podczas aktualizacji pozostaw domyślny adres, aby zachować istniejący plik agent_config.json.'
  );
  ConfigPage.Add('Adres panelu WWW (np. https://roger.twojadomena.pl):', False);
  ConfigPage.Add('Nazwa stanowiska (widoczna w panelu):', False);
  ConfigPage.Add('Token agenta (AGENT_TOKEN, opcjonalnie):', False);

  ConfigPage.Values[0] := 'https://roger.twojadomena.pl';
  ConfigPage.Values[1] := GetComputerNameString;
  ConfigPage.Values[2] := '';

  SslPage := CreateInputOptionPage(
    ConfigPage.ID,
    'Weryfikacja certyfikatu SSL',
    'Określ sposób weryfikacji certyfikatu HTTPS serwera WWW.',
    'Odznacz tę opcję tylko wtedy, gdy panel WWW używa certyfikatu samopodpisanego w sieci lokalnej.',
    False,
    False
  );
  SslPage.Add('Weryfikuj certyfikat SSL serwera (odznacz przy certyfikacie samopodpisanym)');
  SslPage.Values[0] := True;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  RunHidden(ExpandConstant('{sys}\taskkill.exe'), '/F /IM roger-agent-tray.exe');
  RunHidden(ExpandConstant('{sys}\taskkill.exe'), '/F /IM roger-agent.exe');
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  AppDir, CfgPath, TokPath: String;
  RawUrl, BaseUrl, WsUrl, HttpUrl, StationName, AgentToken, VerifyStr, JsonText: String;
begin
  if CurStep = ssPostInstall then
  begin
    AppDir := ExpandConstant('{app}');
    CfgPath := AppDir + '\agent_config.json';
    TokPath := AppDir + '\.agent_token';

    RawUrl := Trim(ConfigPage.Values[0]);
    if RawUrl = '' then RawUrl := 'https://roger.twojadomena.pl';
    StationName := Trim(ConfigPage.Values[1]);
    if StationName = '' then StationName := GetComputerNameString;
    AgentToken := Trim(ConfigPage.Values[2]);

    { Zachowaj istniejącą konfigurację przy aktualizacji, jeśli użytkownik nie zmienił placeholdera }
    if FileExists(CfgPath) and (Lowercase(RawUrl) = 'https://roger.twojadomena.pl') then
    begin
      if AgentToken <> '' then
        SaveUtf8Text(TokPath, AgentToken);
      Exit;
    end;

    { Normalizacja adresu panelu WWW -> wss://.../ws/reader-agent i https://.../api/reader/push-card }
    while (Length(RawUrl) > 0) and (RawUrl[Length(RawUrl)] = '/') do
      RawUrl := Copy(RawUrl, 1, Length(RawUrl) - 1);

    if (Length(RawUrl) > 16) and (Lowercase(Copy(RawUrl, Length(RawUrl) - 15, 16)) = '/ws/reader-agent') then
      RawUrl := Copy(RawUrl, 1, Length(RawUrl) - 16);

    while (Length(RawUrl) > 0) and (RawUrl[Length(RawUrl)] = '/') do
      RawUrl := Copy(RawUrl, 1, Length(RawUrl) - 1);

    if Pos('https://', Lowercase(RawUrl)) = 1 then
    begin
      BaseUrl := Copy(RawUrl, 9, Length(RawUrl));
      WsUrl := 'wss://' + BaseUrl + '/ws/reader-agent';
      HttpUrl := 'https://' + BaseUrl + '/api/reader/push-card';
    end
    else if Pos('wss://', Lowercase(RawUrl)) = 1 then
    begin
      BaseUrl := Copy(RawUrl, 7, Length(RawUrl));
      WsUrl := 'wss://' + BaseUrl + '/ws/reader-agent';
      HttpUrl := 'https://' + BaseUrl + '/api/reader/push-card';
    end
    else if Pos('http://', Lowercase(RawUrl)) = 1 then
    begin
      BaseUrl := Copy(RawUrl, 8, Length(RawUrl));
      WsUrl := 'ws://' + BaseUrl + '/ws/reader-agent';
      HttpUrl := 'http://' + BaseUrl + '/api/reader/push-card';
    end
    else if Pos('ws://', Lowercase(RawUrl)) = 1 then
    begin
      BaseUrl := Copy(RawUrl, 6, Length(RawUrl));
      WsUrl := 'ws://' + BaseUrl + '/ws/reader-agent';
      HttpUrl := 'http://' + BaseUrl + '/api/reader/push-card';
    end
    else
    begin
      WsUrl := 'wss://' + RawUrl + '/ws/reader-agent';
      HttpUrl := 'https://' + RawUrl + '/api/reader/push-card';
    end;

    if SslPage.Values[0] then
      VerifyStr := 'true'
    else
      VerifyStr := 'false';

    JsonText := '{' + #13#10 +
      '  "serverUrl": "' + EscapeJson(WsUrl) + '",' + #13#10 +
      '  "serverFallbackHttp": "' + EscapeJson(HttpUrl) + '",' + #13#10 +
      '  "workstationName": "' + EscapeJson(StationName) + '",' + #13#10 +
      '  "verifySsl": ' + VerifyStr + #13#10 +
      '}' + #13#10;
    SaveUtf8Text(CfgPath, JsonText);

    if AgentToken <> '' then
      SaveUtf8Text(TokPath, AgentToken);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  AppDir: String;
begin
  AppDir := ExpandConstant('{app}');

  if CurUninstallStep = usUninstall then
  begin
    RunHidden(ExpandConstant('{sys}\taskkill.exe'), '/F /IM roger-agent-tray.exe');
    RunHidden(ExpandConstant('{sys}\taskkill.exe'), '/F /IM roger-agent.exe');
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    if (not UninstallSilent) and
       (MsgBox('Czy usunąć również plik konfiguracji agent_config.json, .agent_token i roger-agent.log?', mbConfirmation, MB_YESNO) = IDYES) then
    begin
      DeleteFile(AppDir + '\agent_config.json');
      DeleteFile(AppDir + '\.agent_token');
      DeleteFile(AppDir + '\roger-agent.log');
      RemoveDir(AppDir);
    end;
  end;
end;
