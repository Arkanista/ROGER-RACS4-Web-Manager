//go:build windows

package main

import (
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"log"
	"math"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	appVersion  = "1.4.0"
	buildCommit = "dev"
	buildDate   = "unknown"
)

const (
	serviceName = "RogerTlsProxy"
	trayIconID  = 1
	timerID     = 1

	wmDestroy       = 0x0002
	wmClose         = 0x0010
	wmTimer         = 0x0113
	wmCommand       = 0x0111
	wmUser          = 0x0400
	wmTrayCallback  = wmUser + 1
	wmLButtonUp     = 0x0202
	wmLButtonDblClk = 0x0203
	wmRButtonUp     = 0x0205
	wmContextMenu   = 0x007B

	nimAdd    = 0x00000000
	nimModify = 0x00000001
	nimDelete = 0x00000002

	nifMessage = 0x00000001
	nifIcon    = 0x00000002
	nifTip     = 0x00000004
	nifInfo    = 0x00000010

	niifInfo    = 0x00000001
	niifWarning = 0x00000002

	mfString    = 0x00000000
	mfGrayed    = 0x00000001
	mfSeparator = 0x00000800

	tpmLeftAlign   = 0x0000
	tpmBottomAlign = 0x0020
	tpmRightButton = 0x0002
	tpmReturnCmd   = 0x0100
	tpmNonotify    = 0x0080

	swShowNormal = 1

	scManagerConnect   = 0x0001
	serviceQueryStatus = 0x0004
	serviceRunning     = 0x00000004

	errorAlreadyExists = 183

	cfUnicodeText = 13
	gmemMoveable  = 0x0002

	biRGB       = 0
	dibRGBColor = 0

	menuStart   = 1001
	menuStop    = 1002
	menuRestart = 1003
	menuCopyFP  = 1004
	menuOpenDir = 1005
	menuOpenLog = 1006
	menuEditCfg = 1007
	menuExit    = 1008
)

var (
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	user32   = syscall.NewLazyDLL("user32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")

	procCreateMutexW         = kernel32.NewProc("CreateMutexW")
	procCloseHandle          = kernel32.NewProc("CloseHandle")
	procGetModuleHandleW     = kernel32.NewProc("GetModuleHandleW")
	procGlobalAlloc          = kernel32.NewProc("GlobalAlloc")
	procGlobalLock           = kernel32.NewProc("GlobalLock")
	procGlobalUnlock         = kernel32.NewProc("GlobalUnlock")
	procGlobalFree           = kernel32.NewProc("GlobalFree")
	procRtlMoveMemory        = kernel32.NewProc("RtlMoveMemory")

	procRegisterClassExW     = user32.NewProc("RegisterClassExW")
	procCreateWindowExW      = user32.NewProc("CreateWindowExW")
	procDefWindowProcW       = user32.NewProc("DefWindowProcW")
	procGetMessageW          = user32.NewProc("GetMessageW")
	procTranslateMessage     = user32.NewProc("TranslateMessage")
	procDispatchMessageW     = user32.NewProc("DispatchMessageW")
	procPostQuitMessage      = user32.NewProc("PostQuitMessage")
	procPostMessageW         = user32.NewProc("PostMessageW")
	procSetTimer             = user32.NewProc("SetTimer")
	procKillTimer            = user32.NewProc("KillTimer")
	procRegisterWindowMsgW   = user32.NewProc("RegisterWindowMessageW")
	procCreatePopupMenu      = user32.NewProc("CreatePopupMenu")
	procAppendMenuW          = user32.NewProc("AppendMenuW")
	procDestroyMenu          = user32.NewProc("DestroyMenu")
	procTrackPopupMenu       = user32.NewProc("TrackPopupMenu")
	procGetCursorPos         = user32.NewProc("GetCursorPos")
	procSetForegroundWindow  = user32.NewProc("SetForegroundWindow")
	procCreateIconIndirect   = user32.NewProc("CreateIconIndirect")
	procDestroyIcon          = user32.NewProc("DestroyIcon")
	procOpenClipboard        = user32.NewProc("OpenClipboard")
	procEmptyClipboard       = user32.NewProc("EmptyClipboard")
	procSetClipboardData     = user32.NewProc("SetClipboardData")
	procCloseClipboard       = user32.NewProc("CloseClipboard")

	procShellNotifyIconW     = shell32.NewProc("Shell_NotifyIconW")
	procShellExecuteW        = shell32.NewProc("ShellExecuteW")

	procOpenSCManagerW       = advapi32.NewProc("OpenSCManagerW")
	procOpenServiceW         = advapi32.NewProc("OpenServiceW")
	procQueryServiceStatus   = advapi32.NewProc("QueryServiceStatus")
	procCloseServiceHandle   = advapi32.NewProc("CloseServiceHandle")

	procCreateDIBSection     = gdi32.NewProc("CreateDIBSection")
	procCreateBitmap         = gdi32.NewProc("CreateBitmap")
	procDeleteObject         = gdi32.NewProc("DeleteObject")
)

type point struct {
	X int32
	Y int32
}

type wndClassExW struct {
	CbSize        uint32
	Style         uint32
	LpfnWndProc   uintptr
	CbClsExtra    int32
	CbWndExtra    int32
	HInstance     uintptr
	HIcon         uintptr
	HCursor       uintptr
	HbrBackground uintptr
	LpszMenuName  *uint16
	LpszClassName *uint16
	HIconSm       uintptr
}

type winMsg struct {
	HWnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      point
}

type notifyIconDataW struct {
	CbSize           uint32
	HWnd             uintptr
	UID              uint32
	UFlags           uint32
	UCallbackMessage uint32
	HIcon            uintptr
	SzTip            [128]uint16
	DwState          uint32
	DwStateMask      uint32
	SzInfo           [256]uint16
	UVersion         uint32
	SzInfoTitle      [64]uint16
	DwInfoFlags      uint32
	GuidItem         [16]byte
	HBalloonIcon     uintptr
}

type iconInfo struct {
	FIcon    uint32
	XHotspot uint32
	YHotspot uint32
	HbmMask  uintptr
	HbmColor uintptr
}

type bitmapInfoHeader struct {
	BiSize          uint32
	BiWidth         int32
	BiHeight        int32
	BiPlanes        uint16
	BiBitCount      uint16
	BiCompression   uint32
	BiSizeImage     uint32
	BiXPelsPerMeter int32
	BiYPelsPerMeter int32
	BiClrUsed       uint32
	BiClrImportant  uint32
}

type bitmapInfo struct {
	BmiHeader bitmapInfoHeader
	BmiColors [1]uint32
}

type serviceStatus struct {
	DwServiceType             uint32
	DwCurrentState            uint32
	DwControlsAccepted        uint32
	DwWin32ExitCode           uint32
	DwServiceSpecificExitCode uint32
	DwCheckPoint              uint32
	DwWaitHint                uint32
}

type proxyConfig struct {
	ListenAddr        string `json:"listenAddr"`
	TargetAddr        string `json:"targetAddr"`
	RequireClientCert bool   `json:"requireClientCert"`
}

type trayApp struct {
	hwnd           uintptr
	taskbarCreated uint32
	baseDir        string
	iconOnline     uintptr
	iconOffline    uintptr
	running        bool
	serviceMode    bool
	listenPort     string
	requireMtls    bool
	lastRunningSet bool
	menuOpen       bool
}

var app *trayApp

func utf16Ptr(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func copyUTF16(dst []uint16, s string) {
	for i := range dst {
		dst[i] = 0
	}
	u, err := syscall.UTF16FromString(s)
	if err != nil {
		return
	}
	n := len(u)
	if n > len(dst) {
		n = len(dst)
		u[n-1] = 0
	}
	copy(dst, u[:n])
}

func readProxyConfig(baseDir string) (port string, requireMtls bool) {
	port = "64443"
	requireMtls = true
	data, err := os.ReadFile(filepath.Join(baseDir, "proxy_config.json"))
	if err != nil {
		return port, requireMtls
	}
	var cfg proxyConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return port, requireMtls
	}
	if _, p, err := net.SplitHostPort(cfg.ListenAddr); err == nil && p != "" {
		port = p
	}
	return port, cfg.RequireClientCert
}

func checkStatus(listenPort string) (running bool, isService bool) {
	scm, _, _ := procOpenSCManagerW.Call(0, 0, scManagerConnect)
	if scm != 0 {
		defer procCloseServiceHandle.Call(scm)
		svc, _, _ := procOpenServiceW.Call(scm, uintptr(unsafe.Pointer(utf16Ptr(serviceName))), serviceQueryStatus)
		if svc != 0 {
			defer procCloseServiceHandle.Call(svc)
			var st serviceStatus
			ok, _, _ := procQueryServiceStatus.Call(svc, uintptr(unsafe.Pointer(&st)))
			if ok != 0 {
				return st.DwCurrentState == serviceRunning, true
			}
		}
	}
	// Tryb portable (brak zainstalowanej usługi) — sprawdź lokalny port TCP
	conn, err := net.DialTimeout("tcp", "127.0.0.1:"+listenPort, 400*time.Millisecond)
	if err == nil {
		_ = conn.Close()
		return true, false
	}
	return false, false
}

func readFingerprint(baseDir string) (string, error) {
	certPath := filepath.Join(baseDir, "server.crt")
	data, err := os.ReadFile(certPath)
	if err != nil {
		return "", err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return "", fmt.Errorf("nieprawidłowy format PEM")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(cert.Raw)
	hexStr := strings.ToUpper(hex.EncodeToString(sum[:]))
	parts := make([]string, 0, len(hexStr)/2)
	for i := 0; i < len(hexStr); i += 2 {
		parts = append(parts, hexStr[i:i+2])
	}
	return strings.Join(parts, ":"), nil
}

func setClipboardText(text string) bool {
	u16, err := syscall.UTF16FromString(text)
	if err != nil || len(u16) == 0 {
		return false
	}
	sizeBytes := uintptr(len(u16) * 2)
	ok, _, _ := procOpenClipboard.Call(0)
	if ok == 0 {
		return false
	}
	defer procCloseClipboard.Call()
	procEmptyClipboard.Call()

	hMem, _, _ := procGlobalAlloc.Call(gmemMoveable, sizeBytes)
	if hMem == 0 {
		return false
	}
	ptr, _, _ := procGlobalLock.Call(hMem)
	if ptr == 0 {
		procGlobalFree.Call(hMem)
		return false
	}
	procRtlMoveMemory.Call(ptr, uintptr(unsafe.Pointer(&u16[0])), sizeBytes)
	procGlobalUnlock.Call(hMem)

	res, _, _ := procSetClipboardData.Call(cfUnicodeText, hMem)
	if res == 0 {
		procGlobalFree.Call(hMem)
		return false
	}
	return true
}

func setupTrayLog() func() {
	logDir := os.Getenv("LOCALAPPDATA")
	if logDir == "" {
		logDir = os.TempDir()
	}
	logDir = filepath.Join(logDir, "RogerTlsProxy")
	if err := os.MkdirAll(logDir, 0o755); err != nil {
		return func() {}
	}
	logPath := filepath.Join(logDir, "tray.log")
	const maxLogBytes = 1 * 1024 * 1024 // 1 MB
	if info, err := os.Stat(logPath); err == nil && info.Size() > maxLogBytes {
		backup := logPath + ".old"
		_ = os.Remove(backup)
		_ = os.Rename(logPath, backup)
	}
	lf, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return func() {}
	}
	log.SetOutput(lf)
	return func() { _ = lf.Close() }
}

func shellExec(verb, file, params, dir string) {
	var verbU16, paramsU16, dirU16 *uint16
	if verb != "" {
		verbU16 = utf16Ptr(verb)
	}
	fileU16 := utf16Ptr(file)
	if params != "" {
		paramsU16 = utf16Ptr(params)
	}
	if dir != "" {
		dirU16 = utf16Ptr(dir)
	}
	procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(verbU16)),
		uintptr(unsafe.Pointer(fileU16)),
		uintptr(unsafe.Pointer(paramsU16)),
		uintptr(unsafe.Pointer(dirU16)),
		swShowNormal,
	)
	runtime.KeepAlive(verbU16)
	runtime.KeepAlive(fileU16)
	runtime.KeepAlive(paramsU16)
	runtime.KeepAlive(dirU16)
}

func blendPx(dst [4]float64, r, g, b, a float64) [4]float64 {
	sa := a / 255.0
	da := dst[3] / 255.0
	oa := sa + da*(1-sa)
	if oa <= 0 {
		return [4]float64{}
	}
	return [4]float64{
		(r*sa + dst[0]*da*(1-sa)) / oa,
		(g*sa + dst[1]*da*(1-sa)) / oa,
		(b*sa + dst[2]*da*(1-sa)) / oa,
		oa * 255.0,
	}
}

func roundedRectSDF(u, v, cx, cy, hw, hh, rad float64) float64 {
	dx := math.Abs(u-cx) - hw + rad
	dy := math.Abs(v-cy) - hh + rad
	return math.Hypot(math.Max(dx, 0), math.Max(dy, 0)) + math.Min(math.Max(dx, dy), 0) - rad
}

func createTrayIcon(online bool) uintptr {
	const size = 32
	var bi bitmapInfo
	bi.BmiHeader.BiSize = uint32(unsafe.Sizeof(bi.BmiHeader))
	bi.BmiHeader.BiWidth = size
	bi.BmiHeader.BiHeight = -size // top-down
	bi.BmiHeader.BiPlanes = 1
	bi.BmiHeader.BiBitCount = 32
	bi.BmiHeader.BiCompression = biRGB

	var bits unsafe.Pointer
	hColor, _, _ := procCreateDIBSection.Call(0, uintptr(unsafe.Pointer(&bi)), dibRGBColor, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if hColor == 0 || bits == nil {
		return 0
	}
	defer procDeleteObject.Call(hColor)

	pixels := unsafe.Slice((*byte)(bits), size*size*4)
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			u := (float64(x) + 0.5) / size
			v := (float64(y) + 0.5) / size
			col := [4]float64{}

			bgD := roundedRectSDF(u, v, 0.48, 0.48, 0.44, 0.44, 0.18)
			if bgD <= 0.02 {
				alpha := math.Max(0, math.Min(1, (0.02-bgD)/0.04))
				grad := 1.0 - v*0.45
				col = [4]float64{15 + 22*grad, 23 + 30*grad, 42 + 40*grad, 255 * alpha}
			}

			// Tarcza
			dx := math.Abs(u - 0.48)
			sy := (v - 0.16) / 0.64
			if sy >= 0 && sy <= 1 {
				var hw float64
				if sy < 0.55 {
					hw = 0.27 - 0.02*(sy/0.55)
				} else {
					t := (sy - 0.55) / 0.45
					hw = 0.25 * (1 - t*t)
				}
				if dx <= hw {
					col = blendPx(col, 16, 185, 129, 245)
				}
			}

			// Biała kłódka
			bodyD := roundedRectSDF(u, v, 0.48, 0.54, 0.115, 0.095, 0.025)
			if bodyD <= 0.015 {
				a := math.Max(0, math.Min(1, (0.015-bodyD)/0.03)) * 255
				col = blendPx(col, 248, 250, 252, a)
			}
			shD := math.Hypot(u-0.48, v-0.44)
			if v <= 0.46 && shD >= 0.05 && shD <= 0.09 {
				col = blendPx(col, 248, 250, 252, 255)
			}

			// Kropka statusu w prawym dolnym rogu
			dotD := math.Hypot(u-0.78, v-0.78)
			if dotD <= 0.21 {
				col = blendPx(col, 15, 23, 42, 255)
			}
			if dotD <= 0.16 {
				if online {
					col = blendPx(col, 34, 197, 94, 255)
				} else {
					col = blendPx(col, 239, 68, 68, 255)
				}
			}

			i := (y*size + x) * 4
			// BGRA premultiplied-safe
			pixels[i+0] = uint8(math.Max(0, math.Min(255, col[2])))
			pixels[i+1] = uint8(math.Max(0, math.Min(255, col[1])))
			pixels[i+2] = uint8(math.Max(0, math.Min(255, col[0])))
			pixels[i+3] = uint8(math.Max(0, math.Min(255, col[3])))
		}
	}

	// Maska 1-bitowa (wszystkie zera — Windows używa kanału alfa 32-bitowego)
	mask := make([]byte, (size/8)*size)
	hMask, _, _ := procCreateBitmap.Call(size, size, 1, 1, uintptr(unsafe.Pointer(&mask[0])))
	if hMask == 0 {
		return 0
	}
	defer procDeleteObject.Call(hMask)

	ii := iconInfo{
		FIcon:    1,
		HbmMask:  hMask,
		HbmColor: hColor,
	}
	hIcon, _, _ := procCreateIconIndirect.Call(uintptr(unsafe.Pointer(&ii)))
	return hIcon
}

func (a *trayApp) buildTooltip() string {
	state := "Zatrzymana"
	if a.running {
		if a.serviceMode {
			state = fmt.Sprintf("Działa (port %s)", a.listenPort)
		} else {
			state = fmt.Sprintf("Działa portable (port %s)", a.listenPort)
		}
	}
	return fmt.Sprintf("Roger TLS Proxy v%s — %s", appVersion, state)
}

func (a *trayApp) currentIcon() uintptr {
	if a.running {
		return a.iconOnline
	}
	return a.iconOffline
}

func (a *trayApp) addTrayIcon() {
	var nid notifyIconDataW
	nid.CbSize = uint32(unsafe.Sizeof(nid))
	nid.HWnd = a.hwnd
	nid.UID = trayIconID
	nid.UFlags = nifMessage | nifIcon | nifTip
	nid.UCallbackMessage = wmTrayCallback
	nid.HIcon = a.currentIcon()
	copyUTF16(nid.SzTip[:], a.buildTooltip())
	procShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&nid)))
}

func (a *trayApp) updateTrayIcon() {
	var nid notifyIconDataW
	nid.CbSize = uint32(unsafe.Sizeof(nid))
	nid.HWnd = a.hwnd
	nid.UID = trayIconID
	nid.UFlags = nifIcon | nifTip
	nid.HIcon = a.currentIcon()
	copyUTF16(nid.SzTip[:], a.buildTooltip())
	procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&nid)))
}

func (a *trayApp) showBalloon(title, message string, warning bool) {
	var nid notifyIconDataW
	nid.CbSize = uint32(unsafe.Sizeof(nid))
	nid.HWnd = a.hwnd
	nid.UID = trayIconID
	nid.UFlags = nifInfo
	if warning {
		nid.DwInfoFlags = niifWarning
	} else {
		nid.DwInfoFlags = niifInfo
	}
	copyUTF16(nid.SzInfoTitle[:], title)
	copyUTF16(nid.SzInfo[:], message)
	procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&nid)))
}

func (a *trayApp) removeTrayIcon() {
	var nid notifyIconDataW
	nid.CbSize = uint32(unsafe.Sizeof(nid))
	nid.HWnd = a.hwnd
	nid.UID = trayIconID
	procShellNotifyIconW.Call(nimDelete, uintptr(unsafe.Pointer(&nid)))
}

func (a *trayApp) refreshStatus() {
	port, reqMtls := readProxyConfig(a.baseDir)
	running, svcMode := checkStatus(port)
	changed := !a.lastRunningSet || running != a.running || port != a.listenPort || svcMode != a.serviceMode || reqMtls != a.requireMtls
	a.listenPort = port
	a.requireMtls = reqMtls
	a.running = running
	a.serviceMode = svcMode
	a.lastRunningSet = true
	if changed {
		a.updateTrayIcon()
	}
}

func (a *trayApp) showContextMenu() {
	if a.menuOpen {
		return
	}
	a.menuOpen = true
	defer func() { a.menuOpen = false }()

	a.refreshStatus()
	hMenu, _, _ := procCreatePopupMenu.Call()
	if hMenu == 0 {
		return
	}
	defer procDestroyMenu.Call(hMenu)

	appendItem := func(flags uint32, id uintptr, text string) {
		procAppendMenuW.Call(hMenu, uintptr(flags), id, uintptr(unsafe.Pointer(utf16Ptr(text))))
	}
	appendSep := func() {
		procAppendMenuW.Call(hMenu, mfSeparator, 0, 0)
	}

	appendItem(mfString|mfGrayed, 0, fmt.Sprintf("Roger PR Master TLS Proxy v%s", appVersion))
	if a.running {
		mtlsTxt := "mTLS"
		if !a.requireMtls {
			mtlsTxt = "TLS"
		}
		appendItem(mfString|mfGrayed, 0, fmt.Sprintf("Status: Działa (TLS 1.3 • %s • port %s)", mtlsTxt, a.listenPort))
	} else {
		appendItem(mfString|mfGrayed, 0, "Status: Zatrzymana")
	}
	appendSep()

	if a.serviceMode {
		if !a.running {
			appendItem(mfString, menuStart, "Uruchom usługę")
		} else {
			appendItem(mfString, menuStop, "Zatrzymaj usługę")
			appendItem(mfString, menuRestart, "Restartuj usługę")
		}
		appendSep()
	}

	appendItem(mfString, menuCopyFP, "Kopiuj odcisk SHA-256 certyfikatu")
	appendItem(mfString, menuOpenDir, "Otwórz folder certyfikatów")
	appendItem(mfString, menuOpenLog, "Podgląd logu (roger-tls-proxy.log)")
	appendItem(mfString, menuEditCfg, "Edytuj konfigurację (proxy_config.json)")
	appendSep()
	appendItem(mfString, menuExit, "Zamknij ikonę w zasobniku")

	var pt point
	procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	procSetForegroundWindow.Call(a.hwnd)
	cmd, _, _ := procTrackPopupMenu.Call(hMenu, tpmLeftAlign|tpmBottomAlign|tpmRightButton|tpmReturnCmd|tpmNonotify, uintptr(pt.X), uintptr(pt.Y), 0, a.hwnd, 0)
	procPostMessageW.Call(a.hwnd, 0, 0, 0)

	if cmd != 0 {
		a.handleMenuCommand(cmd)
	}
}

func (a *trayApp) handleMenuCommand(cmd uintptr) {
	switch cmd {
	case menuStart:
		shellExec("runas", "sc.exe", "start "+serviceName, a.baseDir)
	case menuStop:
		shellExec("runas", "sc.exe", "stop "+serviceName, a.baseDir)
	case menuRestart:
		shellExec("runas", "cmd.exe", fmt.Sprintf("/c sc stop %s & timeout /t 2 /nobreak >nul & sc start %s", serviceName, serviceName), a.baseDir)
	case menuCopyFP:
		fp, err := readFingerprint(a.baseDir)
		if err != nil {
			a.showBalloon("Roger TLS Proxy", "Brak pliku server.crt w folderze proxy.", true)
			return
		}
		if setClipboardText(fp) {
			a.showBalloon("Roger TLS Proxy", "Skopiowano odcisk SHA-256 certyfikatu do schowka.", false)
		} else {
			a.showBalloon("Roger TLS Proxy", "Nie udało się skopiować odcisku do schowka.", true)
		}
	case menuOpenDir:
		shellExec("open", a.baseDir, "", a.baseDir)
	case menuOpenLog:
		logPath := filepath.Join(a.baseDir, "roger-tls-proxy.log")
		if _, err := os.Stat(logPath); err != nil {
			a.showBalloon("Roger TLS Proxy", "Plik roger-tls-proxy.log jeszcze nie istnieje.", true)
			return
		}
		shellExec("open", "notepad.exe", `"`+logPath+`"`, a.baseDir)
	case menuEditCfg:
		cfgPath := filepath.Join(a.baseDir, "proxy_config.json")
		if _, err := os.Stat(cfgPath); err != nil {
			a.showBalloon("Roger TLS Proxy", "Brak pliku proxy_config.json.", true)
			return
		}
		shellExec("open", "notepad.exe", `"`+cfgPath+`"`, a.baseDir)
	case menuExit:
		procPostMessageW.Call(a.hwnd, wmClose, 0, 0)
	}
}

func wndProc(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
	if app != nil && app.taskbarCreated != 0 && msg == app.taskbarCreated {
		app.addTrayIcon()
		return 0
	}
	switch msg {
	case wmTrayCallback:
		switch uint32(lParam) {
		case wmRButtonUp, wmLButtonUp, wmContextMenu:
			app.showContextMenu()
		case wmLButtonDblClk:
			shellExec("open", app.baseDir, "", app.baseDir)
		}
		return 0
	case wmTimer:
		if app != nil && !app.menuOpen {
			app.refreshStatus()
		}
		return 0
	case wmCommand:
		app.handleMenuCommand(wParam & 0xFFFF)
		return 0
	case wmClose:
		procKillTimer.Call(hwnd, timerID)
		app.removeTrayIcon()
		procPostQuitMessage.Call(0)
		return 0
	case wmDestroy:
		procPostQuitMessage.Call(0)
		return 0
	}
	r, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
	return r
}

func main() {
	// Zablokuj goroutine główną na jednym wątku OS — wymagane przez Win32 HWND / GetMessageW
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	cleanupLog := setupTrayLog()
	defer cleanupLog()
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[PANIC] %v", r)
		}
	}()

	// Single-instance mutex (błąd ERROR_ALREADY_EXISTS odczytywany z callErr)
	mutexName := utf16Ptr(`Local\RogerTlsProxyTrayMutex`)
	mutex, _, callErr := procCreateMutexW.Call(0, 1, uintptr(unsafe.Pointer(mutexName)))
	runtime.KeepAlive(mutexName)
	if callErr == syscall.Errno(errorAlreadyExists) {
		if mutex != 0 {
			procCloseHandle.Call(mutex)
		}
		return
	}
	if mutex != 0 {
		defer procCloseHandle.Call(mutex)
	}

	exePath, err := os.Executable()
	baseDir := "."
	if err == nil {
		baseDir = filepath.Dir(exePath)
	}
	log.Printf("[TRAY v%s] Start (dir=%s)", appVersion, baseDir)
	defer log.Printf("[TRAY v%s] Zamknięto", appVersion)

	port, reqMtls := readProxyConfig(baseDir)
	running, svcMode := checkStatus(port)

	app = &trayApp{
		baseDir:        baseDir,
		iconOnline:     createTrayIcon(true),
		iconOffline:    createTrayIcon(false),
		running:        running,
		serviceMode:    svcMode,
		listenPort:     port,
		requireMtls:    reqMtls,
		lastRunningSet: true,
	}
	defer func() {
		if app.iconOnline != 0 {
			procDestroyIcon.Call(app.iconOnline)
		}
		if app.iconOffline != 0 {
			procDestroyIcon.Call(app.iconOffline)
		}
	}()

	hInst, _, _ := procGetModuleHandleW.Call(0)
	className := utf16Ptr("RogerTlsProxyTrayWindow")
	wc := wndClassExW{
		CbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		LpfnWndProc:   syscall.NewCallback(wndProc),
		HInstance:     hInst,
		LpszClassName: className,
	}
	procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	hwnd, _, _ := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(utf16Ptr("RogerTlsProxyTray"))),
		0,
		0, 0, 0, 0,
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return
	}
	app.hwnd = hwnd

	tbMsg, _, _ := procRegisterWindowMsgW.Call(uintptr(unsafe.Pointer(utf16Ptr("TaskbarCreated"))))
	app.taskbarCreated = uint32(tbMsg)

	app.addTrayIcon()
	procSetTimer.Call(hwnd, timerID, 3000, 0)

	var m winMsg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
}
