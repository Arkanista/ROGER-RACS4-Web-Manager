package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"flag"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var (
	appVersion  = "1.2.4"
	buildCommit = "dev"
	buildDate   = "unknown"
)
const serviceName = "RogerTlsProxy"

type ProxyConfig struct {
	ListenAddr         string   `json:"listenAddr"`
	TargetAddr         string   `json:"targetAddr"`
	RequireClientCert  bool     `json:"requireClientCert"`
	CACertFile         string   `json:"caCertFile"`
	ServerCertFile     string   `json:"serverCertFile"`
	ServerKeyFile      string   `json:"serverKeyFile"`
	AllowedIPs         []string `json:"allowedIps"`
	MinTLSVersion      string   `json:"minTlsVersion"`
	DialTimeoutSeconds int      `json:"dialTimeoutSeconds"`
}

func defaultBaseDir() string {
	exe, err := os.Executable()
	if err == nil {
		return filepath.Dir(exe)
	}
	wd, err := os.Getwd()
	if err == nil {
		return wd
	}
	return "."
}

func resolvePath(baseDir, p string) string {
	if p == "" {
		return ""
	}
	if filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(baseDir, p)
}

func formatFingerprint(der []byte) string {
	sum := sha256.Sum256(der)
	hexStr := strings.ToUpper(hex.EncodeToString(sum[:]))
	parts := make([]string, 0, len(hexStr)/2)
	for i := 0; i < len(hexStr); i += 2 {
		parts = append(parts, hexStr[i:i+2])
	}
	return strings.Join(parts, ":")
}

func writePEMFile(path, pemType string, der []byte, mode os.FileMode) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	defer f.Close()
	if err := pem.Encode(f, &pem.Block{Type: pemType, Bytes: der}); err != nil {
		return err
	}
	return f.Chmod(mode)
}

func localIPs() []net.IP {
	ips := []net.IP{net.ParseIP("127.0.0.1"), net.ParseIP("::1")}
	seen := map[string]bool{"127.0.0.1": true, "::1": true}
	ifaces, err := net.Interfaces()
	if err != nil {
		return ips
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			var ip net.IP
			switch v := addr.(type) {
			case *net.IPNet:
				ip = v.IP
			case *net.IPAddr:
				ip = v.IP
			}
			if ip == nil || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
				continue
			}
			key := ip.String()
			if !seen[key] {
				seen[key] = true
				ips = append(ips, ip)
			}
		}
	}
	return ips
}

func randomSerial() (*big.Int, error) {
	limit := new(big.Int).Lsh(big.NewInt(1), 128)
	return rand.Int(rand.Reader, limit)
}

func cmdInit(args []string) error {
	fs := flag.NewFlagSet("init", flag.ContinueOnError)
	dir := fs.String("dir", defaultBaseDir(), "Katalog docelowy na certyfikaty i proxy_config.json")
	listen := fs.String("listen", "0.0.0.0:64443", "Adres i port nasłuchu TLS")
	target := fs.String("target", "127.0.0.1:64181", "Docelowy adres serwera Roger PR Master")
	hosts := fs.String("hosts", "", "Dodatkowe adresy IP lub domeny do certyfikatu serwera (oddzielone przecinkami)")
	allow := fs.String("allow", "", "Dozwolone adresy IP lub podsieci CIDR klientów (oddzielone przecinkami)")
	noMTLS := fs.Bool("no-mtls", false, "Wyłącz wymóg certyfikatu klienta (mTLS)")
	force := fs.Bool("force", false, "Nadpisz istniejące certyfikaty i konfigurację")
	if err := fs.Parse(args); err != nil {
		return err
	}

	if err := os.MkdirAll(*dir, 0o700); err != nil {
		return fmt.Errorf("nie można utworzyć katalogu %s: %w", *dir, err)
	}

	cfgPath := filepath.Join(*dir, "proxy_config.json")
	if !*force {
		if _, err := os.Stat(cfgPath); err == nil {
			return fmt.Errorf("plik %s już istnieje (użyj --force, aby nadpisać)", cfgPath)
		}
	}

	now := time.Now().Add(-5 * time.Minute)
	validUntil := now.Add(10 * 365 * 24 * time.Hour)

	// 1. CA ECDSA P-256
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	caSerial, err := randomSerial()
	if err != nil {
		return err
	}
	caTpl := &x509.Certificate{
		SerialNumber:          caSerial,
		Subject:               pkix.Name{CommonName: "Roger RACS4 Local Proxy CA", Organization: []string{"ROGER RACS4 Web Manager"}},
		NotBefore:             now,
		NotAfter:              validUntil,
		IsCA:                  true,
		BasicConstraintsValid: true,
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageCRLSign | x509.KeyUsageDigitalSignature,
		MaxPathLen:            1,
	}
	caDER, err := x509.CreateCertificate(rand.Reader, caTpl, caTpl, &caKey.PublicKey, caKey)
	if err != nil {
		return err
	}
	caCert, err := x509.ParseCertificate(caDER)
	if err != nil {
		return err
	}
	caKeyDER, err := x509.MarshalECPrivateKey(caKey)
	if err != nil {
		return err
	}

	// 2. Certyfikat serwera TLS (SAN: localhost + wykryte IP + --hosts)
	srvKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	srvSerial, err := randomSerial()
	if err != nil {
		return err
	}
	dnsNames := []string{"localhost"}
	ips := localIPs()
	hostname, _ := os.Hostname()
	if hostname != "" && !strings.EqualFold(hostname, "localhost") {
		dnsNames = append(dnsNames, hostname)
	}
	if strings.TrimSpace(*hosts) != "" {
		for _, h := range strings.Split(*hosts, ",") {
			item := strings.TrimSpace(h)
			if item == "" {
				continue
			}
			if ip := net.ParseIP(item); ip != nil {
				ips = append(ips, ip)
			} else {
				dnsNames = append(dnsNames, item)
			}
		}
	}
	srvTpl := &x509.Certificate{
		SerialNumber: srvSerial,
		Subject:      pkix.Name{CommonName: "roger-prmaster-proxy", Organization: []string{"ROGER RACS4 Web Manager"}},
		NotBefore:    now,
		NotAfter:     validUntil,
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     dnsNames,
		IPAddresses:  ips,
	}
	srvDER, err := x509.CreateCertificate(rand.Reader, srvTpl, caCert, &srvKey.PublicKey, caKey)
	if err != nil {
		return err
	}
	srvKeyDER, err := x509.MarshalECPrivateKey(srvKey)
	if err != nil {
		return err
	}

	// 3. Certyfikat klienta (dla mTLS w panelu WWW)
	cliKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	cliSerial, err := randomSerial()
	if err != nil {
		return err
	}
	cliTpl := &x509.Certificate{
		SerialNumber: cliSerial,
		Subject:      pkix.Name{CommonName: "roger-web-manager-client", Organization: []string{"ROGER RACS4 Web Manager"}},
		NotBefore:    now,
		NotAfter:     validUntil,
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth},
	}
	cliDER, err := x509.CreateCertificate(rand.Reader, cliTpl, caCert, &cliKey.PublicKey, caKey)
	if err != nil {
		return err
	}
	cliKeyDER, err := x509.MarshalECPrivateKey(cliKey)
	if err != nil {
		return err
	}

	if err := writePEMFile(filepath.Join(*dir, "ca.crt"), "CERTIFICATE", caDER, 0o644); err != nil {
		return err
	}
	if err := writePEMFile(filepath.Join(*dir, "ca.key"), "EC PRIVATE KEY", caKeyDER, 0o600); err != nil {
		return err
	}
	if err := writePEMFile(filepath.Join(*dir, "server.crt"), "CERTIFICATE", srvDER, 0o644); err != nil {
		return err
	}
	if err := writePEMFile(filepath.Join(*dir, "server.key"), "EC PRIVATE KEY", srvKeyDER, 0o600); err != nil {
		return err
	}
	if err := writePEMFile(filepath.Join(*dir, "client.crt"), "CERTIFICATE", cliDER, 0o644); err != nil {
		return err
	}
	if err := writePEMFile(filepath.Join(*dir, "client.key"), "EC PRIVATE KEY", cliKeyDER, 0o600); err != nil {
		return err
	}

	var allowed []string
	if strings.TrimSpace(*allow) != "" {
		for _, a := range strings.Split(*allow, ",") {
			if t := strings.TrimSpace(a); t != "" {
				allowed = append(allowed, t)
			}
		}
	}
	if allowed == nil {
		allowed = []string{}
	}

	cfg := ProxyConfig{
		ListenAddr:         strings.TrimSpace(*listen),
		TargetAddr:         strings.TrimSpace(*target),
		RequireClientCert:  !*noMTLS,
		CACertFile:         "ca.crt",
		ServerCertFile:     "server.crt",
		ServerKeyFile:      "server.key",
		AllowedIPs:         allowed,
		MinTLSVersion:      "1.3",
		DialTimeoutSeconds: 5,
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(cfgPath, append(data, '\n'), 0o600); err != nil {
		return err
	}

	fp := formatFingerprint(srvDER)
	fmt.Println("======================================================================")
	fmt.Println("  WYGENEROWANO CERTYFIKATY TLS 1.3 / mTLS I KONFIGURACJĘ PROXY")
	fmt.Println("======================================================================")
	fmt.Printf("  Katalog:           %s\n", *dir)
	fmt.Printf("  Nasłuch TLS:       %s\n", cfg.ListenAddr)
	fmt.Printf("  Cel (PR Master):   %s\n", cfg.TargetAddr)
	fmt.Printf("  Wymagany mTLS:     %v\n", cfg.RequireClientCert)
	fmt.Printf("  Odcisk SHA-256:    %s\n", fp)
	fmt.Println("----------------------------------------------------------------------")
	fmt.Println("  Wgraj do panelu WWW (konfiguracja PR Master -> Szyfrowanie TLS):")
	fmt.Printf("    - CA:              %s\n", filepath.Join(*dir, "ca.crt"))
	if cfg.RequireClientCert {
		fmt.Printf("    - Certyfikat kli.: %s\n", filepath.Join(*dir, "client.crt"))
		fmt.Printf("    - Klucz klienta:   %s\n", filepath.Join(*dir, "client.key"))
	}
	fmt.Println("  UWAGA: Nie udostępniaj pliku ca.key ani server.key!")
	fmt.Println("======================================================================")
	return nil
}

func cmdFingerprint(args []string) error {
	fs := flag.NewFlagSet("fingerprint", flag.ContinueOnError)
	certFile := fs.String("cert", filepath.Join(defaultBaseDir(), "server.crt"), "Ścieżka do pliku certyfikatu PEM")
	if err := fs.Parse(args); err != nil {
		return err
	}
	raw, err := os.ReadFile(*certFile)
	if err != nil {
		return err
	}
	block, _ := pem.Decode(raw)
	if block == nil {
		return fmt.Errorf("nieprawidłowy plik PEM: %s", *certFile)
	}
	fmt.Println(formatFingerprint(block.Bytes))
	return nil
}

func parseAllowList(entries []string) ([]*net.IPNet, []net.IP, error) {
	var nets []*net.IPNet
	var ips []net.IP
	for _, raw := range entries {
		s := strings.TrimSpace(raw)
		if s == "" {
			continue
		}
		if strings.Contains(s, "/") {
			_, ipNet, err := net.ParseCIDR(s)
			if err != nil {
				return nil, nil, fmt.Errorf("nieprawidłowy CIDR %q w allowedIps: %w", s, err)
			}
			nets = append(nets, ipNet)
		} else {
			ip := net.ParseIP(s)
			if ip == nil {
				return nil, nil, fmt.Errorf("nieprawidłowy adres IP %q w allowedIps", s)
			}
			ips = append(ips, ip)
		}
	}
	return nets, ips, nil
}

func isAllowed(remoteIP net.IP, nets []*net.IPNet, ips []net.IP) bool {
	if len(nets) == 0 && len(ips) == 0 {
		return true
	}
	for _, allowed := range ips {
		if allowed.Equal(remoteIP) {
			return true
		}
	}
	for _, ipNet := range nets {
		if ipNet.Contains(remoteIP) {
			return true
		}
	}
	return false
}

func setTCPOptions(conn net.Conn) {
	if tcp, ok := conn.(*net.TCPConn); ok {
		_ = tcp.SetNoDelay(true)
		_ = tcp.SetKeepAlive(true)
		_ = tcp.SetKeepAlivePeriod(30 * time.Second)
	}
}

func setupLogFile(cfgPath string, includeConsole bool) func() {
	logDir := filepath.Dir(cfgPath)
	if logDir == "" || logDir == "." {
		logDir = defaultBaseDir()
	}
	logPath := filepath.Join(logDir, "roger-tls-proxy.log")
	const maxLogBytes = 5 * 1024 * 1024 // 5 MB
	if info, err := os.Stat(logPath); err == nil && info.Size() > maxLogBytes {
		backup := logPath + ".old"
		_ = os.Remove(backup)
		_ = os.Rename(logPath, backup)
	}
	lf, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		log.Printf("[UWAGA] Nie można otworzyć pliku logu %s: %v", logPath, err)
		return func() {}
	}
	if includeConsole {
		log.SetOutput(io.MultiWriter(os.Stderr, lf))
	} else {
		log.SetOutput(lf)
		os.Stdout = lf
		os.Stderr = lf
	}
	return func() {
		if includeConsole {
			log.SetOutput(os.Stderr)
		}
		_ = lf.Close()
	}
}

func loadConfig(cfgPath string) (ProxyConfig, string, error) {
	var cfg ProxyConfig
	data, err := os.ReadFile(cfgPath)
	if err != nil {
		if os.IsNotExist(err) {
			return cfg, "", fmt.Errorf("nie znaleziono pliku konfiguracji (%s) — uruchom najpierw 'roger-tls-proxy.exe init' lub użyj graficznego instalatora Windows (roger-tls-proxy-*-windows-x64-setup.exe)", cfgPath)
		}
		return cfg, "", err
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return cfg, "", fmt.Errorf("błąd parsowania %s: %w", cfgPath, err)
	}
	if cfg.ListenAddr == "" {
		cfg.ListenAddr = "0.0.0.0:64443"
	}
	if cfg.TargetAddr == "" {
		cfg.TargetAddr = "127.0.0.1:64181"
	}
	if cfg.DialTimeoutSeconds <= 0 {
		cfg.DialTimeoutSeconds = 5
	}
	if cfg.MinTLSVersion == "" {
		cfg.MinTLSVersion = "1.3"
	}
	return cfg, filepath.Dir(cfgPath), nil
}

func runProxy(ctx context.Context, cfgPath string) error {
	cfg, baseDir, err := loadConfig(cfgPath)
	if err != nil {
		return fmt.Errorf("nie udało się wczytać konfiguracji (%s): %w", cfgPath, err)
	}

	srvCertPath := resolvePath(baseDir, cfg.ServerCertFile)
	srvKeyPath := resolvePath(baseDir, cfg.ServerKeyFile)
	cert, err := tls.LoadX509KeyPair(srvCertPath, srvKeyPath)
	if err != nil {
		return fmt.Errorf("błąd wczytywania certyfikatu serwera: %w", err)
	}

	minVer := uint16(tls.VersionTLS13)
	if cfg.MinTLSVersion == "1.2" {
		minVer = tls.VersionTLS12
	}

	tlsCfg := &tls.Config{
		Certificates: []tls.Certificate{cert},
		MinVersion:   minVer,
	}

	if cfg.RequireClientCert {
		caPath := resolvePath(baseDir, cfg.CACertFile)
		caPEM, err := os.ReadFile(caPath)
		if err != nil {
			return fmt.Errorf("błąd wczytywania CA (%s): %w", caPath, err)
		}
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(caPEM) {
			return fmt.Errorf("nieprawidłowy certyfikat CA w pliku %s", caPath)
		}
		tlsCfg.ClientCAs = pool
		tlsCfg.ClientAuth = tls.RequireAndVerifyClientCert
	}

	allowedNets, allowedIPs, err := parseAllowList(cfg.AllowedIPs)
	if err != nil {
		return err
	}

	rawListener, err := net.Listen("tcp", cfg.ListenAddr)
	if err != nil {
		return fmt.Errorf("nie można otworzyć portu %s: %w", cfg.ListenAddr, err)
	}
	defer rawListener.Close()

	log.Printf("[ROGER-TLS-PROXY v%s] Nasłuch TLS (%s, mTLS=%v) na %s -> %s", appVersion, cfg.MinTLSVersion, cfg.RequireClientCert, cfg.ListenAddr, cfg.TargetAddr)
	if len(allowedNets) > 0 || len(allowedIPs) > 0 {
		log.Printf("[ROGER-TLS-PROXY] Aktywna biała lista IP: %v", cfg.AllowedIPs)
	}
	if len(cert.Certificate) > 0 {
		log.Printf("[ROGER-TLS-PROXY] Odcisk SHA-256 serwera: %s", formatFingerprint(cert.Certificate[0]))
	}

	var wg sync.WaitGroup
	go func() {
		<-ctx.Done()
		_ = rawListener.Close()
	}()

	for {
		rawConn, err := rawListener.Accept()
		if err != nil {
			select {
			case <-ctx.Done():
				wg.Wait()
				log.Printf("[ROGER-TLS-PROXY] Proxy zatrzymane.")
				return nil
			default:
				log.Printf("[BŁĄD] Accept: %v", err)
				time.Sleep(100 * time.Millisecond)
				continue
			}
		}

		remoteHost, _, _ := net.SplitHostPort(rawConn.RemoteAddr().String())
		remoteIP := net.ParseIP(remoteHost)
		if remoteIP != nil && !isAllowed(remoteIP, allowedNets, allowedIPs) {
			log.Printf("[ODRZUCONO] Nieautoryzowany adres IP: %s", remoteHost)
			_ = rawConn.Close()
			continue
		}

		setTCPOptions(rawConn)
		wg.Add(1)
		go func(c net.Conn, ip string) {
			defer wg.Done()
			handleConn(ctx, c, ip, tlsCfg, cfg)
		}(rawConn, remoteHost)
	}
}

func handleConn(ctx context.Context, rawConn net.Conn, remoteIP string, tlsCfg *tls.Config, cfg ProxyConfig) {
	started := time.Now()
	tlsConn := tls.Server(rawConn, tlsCfg)
	defer tlsConn.Close()

	_ = tlsConn.SetDeadline(time.Now().Add(10 * time.Second))
	if err := tlsConn.HandshakeContext(ctx); err != nil {
		log.Printf("[TLS BŁĄD] %s: %v", remoteIP, err)
		return
	}
	_ = tlsConn.SetDeadline(time.Time{})

	state := tlsConn.ConnectionState()
	clientCN := "-"
	if len(state.PeerCertificates) > 0 && state.PeerCertificates[0].Subject.CommonName != "" {
		clientCN = state.PeerCertificates[0].Subject.CommonName
	}

	dialer := net.Dialer{Timeout: time.Duration(cfg.DialTimeoutSeconds) * time.Second, KeepAlive: 30 * time.Second}
	backendConn, err := dialer.DialContext(ctx, "tcp", cfg.TargetAddr)
	if err != nil {
		log.Printf("[PR MASTER BŁĄD] %s (CN=%s): nie można połączyć z %s: %v", remoteIP, clientCN, cfg.TargetAddr, err)
		return
	}
	defer backendConn.Close()
	setTCPOptions(backendConn)

	log.Printf("[POŁĄCZONO] %s (CN=%s, %s) -> %s", remoteIP, clientCN, tls.VersionName(state.Version), cfg.TargetAddr)

	var upBytes, downBytes int64
	var copyWG sync.WaitGroup
	copyWG.Add(2)

	go func() {
		defer copyWG.Done()
		n, _ := io.Copy(backendConn, tlsConn)
		upBytes = n
		if tcp, ok := backendConn.(*net.TCPConn); ok {
			_ = tcp.CloseWrite()
		}
	}()

	go func() {
		defer copyWG.Done()
		n, _ := io.Copy(tlsConn, backendConn)
		downBytes = n
		_ = tlsConn.CloseWrite()
	}()

	done := make(chan struct{})
	go func() {
		copyWG.Wait()
		close(done)
	}()

	select {
	case <-done:
	case <-ctx.Done():
		_ = tlsConn.Close()
		_ = backendConn.Close()
		<-done
	}

	log.Printf("[ROZŁĄCZONO] %s (CN=%s) czas=%s up=%dB down=%dB", remoteIP, clientCN, time.Since(started).Round(time.Millisecond), upBytes, downBytes)
}

func main() {
	args := os.Args[1:]
	if len(args) > 0 {
		switch args[0] {
		case "init":
			if err := cmdInit(args[1:]); err != nil {
				log.Fatalf("[BŁĄD] %v", err)
			}
			return
		case "fingerprint":
			if err := cmdFingerprint(args[1:]); err != nil {
				log.Fatalf("[BŁĄD] %v", err)
			}
			return
		case "version", "--version", "-v":
			if buildCommit != "" && buildCommit != "dev" {
				fmt.Printf("roger-tls-proxy v%s (commit %s, built %s)\n", appVersion, buildCommit, buildDate)
			} else {
				fmt.Printf("roger-tls-proxy v%s\n", appVersion)
			}
			return
		case "help", "--help", "-h":
			fmt.Println("Użycie:")
			fmt.Println("  roger-tls-proxy init [--dir KATALOG] [--listen 0.0.0.0:64443] [--target 127.0.0.1:64181] [--hosts IP,DOMENA] [--allow IP/CIDR] [--no-mtls]")
			fmt.Println("  roger-tls-proxy run [--config proxy_config.json]")
			fmt.Println("  roger-tls-proxy fingerprint [--cert server.crt]")
			fmt.Println("  roger-tls-proxy version")
			return
		case "run":
			args = args[1:]
		}
	}

	fs := flag.NewFlagSet("run", flag.ContinueOnError)
	cfgPath := fs.String("config", filepath.Join(defaultBaseDir(), "proxy_config.json"), "Ścieżka do pliku proxy_config.json")
	if err := fs.Parse(args); err != nil {
		log.Fatalf("[BŁĄD] %v", err)
	}

	if err := runWithServiceSupport(*cfgPath); err != nil {
		log.Fatalf("[BŁĄD] %v", err)
	}
}
