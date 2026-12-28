//go:build windows

package main

import (
	"context"
	"errors"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"unsafe"
)

const (
	serviceWin32OwnProcess          = 0x00000010
	serviceAcceptStop               = 0x00000001
	serviceAcceptShutdown           = 0x00000004
	serviceControlStop              = 0x00000001
	serviceControlShutdown          = 0x00000005
	serviceStopped                  = 0x00000001
	serviceStartPending             = 0x00000002
	serviceStopPending              = 0x00000003
	serviceRunning                  = 0x00000004
	errorFailedServiceControllerCon = 1063
)

type serviceStatus struct {
	serviceType             uint32
	currentState            uint32
	controlsAccepted        uint32
	win32ExitCode           uint32
	serviceSpecificExitCode uint32
	checkPoint              uint32
	waitHint                uint32
}

type serviceTableEntry struct {
	serviceName *uint16
	serviceProc uintptr
}

var (
	advapi32                        = syscall.NewLazyDLL("advapi32.dll")
	procStartServiceCtrlDispatcherW = advapi32.NewProc("StartServiceCtrlDispatcherW")
	procRegisterServiceCtrlHandlerW = advapi32.NewProc("RegisterServiceCtrlHandlerW")
	procSetServiceStatus            = advapi32.NewProc("SetServiceStatus")

	svcStatusHandle uintptr
	svcCancel       context.CancelFunc
	svcCfgPath      string
	svcRunErr       error
)

func setWinServiceState(state, accepted uint32) {
	if svcStatusHandle == 0 {
		return
	}
	st := serviceStatus{
		serviceType:      serviceWin32OwnProcess,
		currentState:     state,
		controlsAccepted: accepted,
	}
	_, _, _ = procSetServiceStatus.Call(svcStatusHandle, uintptr(unsafe.Pointer(&st)))
}

func serviceCtrlHandler(control uint32) uintptr {
	switch control {
	case serviceControlStop, serviceControlShutdown:
		setWinServiceState(serviceStopPending, 0)
		if svcCancel != nil {
			svcCancel()
		}
	}
	return 0
}

func serviceMain(_ uint32, _ **uint16) uintptr {
	namePtr, err := syscall.UTF16PtrFromString(serviceName)
	if err != nil {
		return 0
	}
	handle, _, _ := procRegisterServiceCtrlHandlerW.Call(
		uintptr(unsafe.Pointer(namePtr)),
		syscall.NewCallback(serviceCtrlHandler),
	)
	if handle == 0 {
		return 0
	}
	svcStatusHandle = handle
	setWinServiceState(serviceStartPending, 0)

	// Zapisuj logi usługi do pliku obok pliku wykonywalnego
	logPath := filepath.Join(filepath.Dir(svcCfgPath), "roger-tls-proxy.log")
	if lf, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		os.Stdout = lf
		os.Stderr = lf
		defer lf.Close()
	}

	ctx, cancel := context.WithCancel(context.Background())
	svcCancel = cancel
	defer cancel()

	setWinServiceState(serviceRunning, serviceAcceptStop|serviceAcceptShutdown)
	svcRunErr = runProxy(ctx, svcCfgPath)
	setWinServiceState(serviceStopped, 0)
	return 0
}

func runWithServiceSupport(cfgPath string) error {
	svcCfgPath = cfgPath
	namePtr, err := syscall.UTF16PtrFromString(serviceName)
	if err != nil {
		return err
	}
	table := []serviceTableEntry{
		{serviceName: namePtr, serviceProc: syscall.NewCallback(serviceMain)},
		{serviceName: nil, serviceProc: 0},
	}
	r1, _, callErr := procStartServiceCtrlDispatcherW.Call(uintptr(unsafe.Pointer(&table[0])))
	if r1 == 0 {
		var errno syscall.Errno
		if errors.As(callErr, &errno) && errno == errorFailedServiceControllerCon {
			// Uruchomiono z konsoli (nie przez Windows SCM)
			ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
			defer stop()
			return runProxy(ctx, cfgPath)
		}
		return callErr
	}
	return svcRunErr
}
