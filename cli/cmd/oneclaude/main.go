// Command oneclaude puts the oneclaude routing plugin into the CLIProxyAPI
// that Claude Code talks to, and takes it out again. It carries the plugin
// library inside it, so a release is one file per machine, and cmod runs it
// from the mod's install and uninstall steps.
package main

import (
	"bytes"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/claudecode"
	"golang.org/x/crypto/bcrypt"
	"gopkg.in/yaml.v3"
)

const (
	pluginID      = "oneclaude"
	seatPacerID   = "claude-seat-pacer"
	defaultPort   = "8317"
	managementKey = "oneclaude"
	// keyFile is the file in the data folder that holds the management key
	// the mod sends, written only once the proxy takes it.
	keyFile = "management-key"
	steps   = 5
)

// library is the routing plugin for the machine this program runs on, which
// make copies here before it builds the program for that machine.
//
//go:embed plugin.lib
var library []byte

// goos is the system the install runs on. Tests set it.
var goos = runtime.GOOS

// version is the routing plugin's version, which make sets from main.go.
var version = "dev"

// plugin is the routing plugin an install puts into the proxy.
type plugin struct {
	library []byte
	version string
}

const usage = `oneclaude uses every Claude account you have together, through CLIProxyAPI.
cmod runs this program when it installs and removes the oneclaude mod.

Usage:
  oneclaude install [--config <file>] [--data <folder>]
  oneclaude remove  [--config <file>] [--data <folder>]
  oneclaude serve   provides oneclaude/Pool to every app on the computer,
                    run by cmod as the mod's program
  oneclaude --version

  --config  the proxy's config file, found on its own when left out
  --data    the folder that keeps the plugin's files and what remove puts back,
            cmod's data folder for oneclaude when left out
`

// hashCost is what one hash of the management key costs. The tests lower it.
var hashCost = bcrypt.DefaultCost

func main() {
	command := ""
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	switch command {
	case "--version", "-v", "version":
		fmt.Println(version)
		return
	case "serve":
		if err := runServe(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	case "install", "remove":
	default:
		fmt.Fprint(os.Stderr, usage)
		os.Exit(2)
	}
	flags := flag.NewFlagSet("oneclaude "+command, flag.ExitOnError)
	config := flags.String("config", "", "the proxy's config file, found on its own when left out")
	data := flags.String("data", expandHome("~/.local/share/cmod/data/oneclaude"), "the folder that keeps the plugin's files and what remove puts back")
	_ = flags.Parse(os.Args[2:])
	if err := run(plugin{library, version}, *config, *data, command == "remove"); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(built plugin, configPath, data string, remove bool) error {
	isGiven := configPath != ""
	if !remove {
		progress(0, "Finding CLIProxyAPI")
		if data == "" {
			return errors.New("oneclaude install needs --data, the folder that keeps the plugin's files")
		}
		forgetOldFiles(data)
	}
	base := baseURL(home())
	folder := ""
	if !isGiven {
		if pool := remotePool(base); pool != "" {
			if remove {
				return nil
			}
			fmt.Printf("Claude Code uses the proxy at %s, so oneclaude sets up no proxy here.\n", pool)
			if err := keepKey(data, func(key string) bool { return takesKey(pool, key) }); err != nil {
				return err
			}
			progress(steps, "oneclaude uses the proxy at "+pool)
			return nil
		}
		found, at, err := findConfig()
		if err != nil && remove {
			return nil
		}
		if err != nil && !isAccountHome(home()) {
			fmt.Printf("%s is not this account's home folder and names no proxy, so oneclaude sets up no proxy.\n", home())
			progress(steps, "oneclaude set up no proxy")
			return nil
		}
		if err != nil {
			progress(1, "Installing CLIProxyAPI")
			if found, err = installProxy(listenHost(base)); err != nil {
				return err
			}
		}
		configPath, folder = found, at
	}
	if !remove {
		progress(2, "Adding oneclaude")
	}
	authDir, err := apply(built, configPath, folder, data, isShared(base), remove)
	if err != nil || remove {
		return err
	}
	progress(3, "Bringing over your Claude login")
	if err := bringLogin(authDir, home()); err != nil {
		return err
	}
	// The proxy starts last, so it starts with oneclaude and the login in
	// place: a proxy started first can miss a change made before its file
	// watcher runs.
	progress(4, "Starting the proxy")
	switch {
	case isGiven:
	case isHomebrewConfig(configPath):
		err = keepProxyCurrent(portOf(configPath))
	case isReleaseConfig(configPath):
		err = keepReleaseCurrent()
	}
	if err != nil {
		return err
	}
	progress(steps, "oneclaude routes your Claude accounts")
	return nil
}

// minimumProxy is the CLIProxyAPI this oneclaude is tested with. 8.0.12 added
// the routing reset that clears a block, 8.0.14 stopped Claude Code's 404 for
// an expired conversation from blocking a model for 12 hours, and 8.0.30 stopped
// a late reply from undoing a block's end.
const minimumProxy = "8.0.35"

// keepProxyCurrent brings the Homebrew proxy to minimumProxy, then starts it,
// or restarts it when it runs an older version than the one installed.
// Claude Code resends a reply the restart drops.
func keepProxyCurrent(port string) error {
	installed := brewVersion()
	if isOlder(installed, minimumProxy) {
		if out, err := exec.Command("brew", "upgrade", "cliproxyapi").CombinedOutput(); err != nil {
			return fmt.Errorf("brew upgrade cliproxyapi failed: %s", lastLine(out))
		}
		fmt.Printf("CLIProxyAPI %s is now %s\n", installed, brewVersion())
	}
	action := ""
	switch {
	case !isListening(port):
		action = "start"
	case startedBefore(port, brewInstalledAt()):
		action = "restart"
	default:
		return nil
	}
	if out, err := exec.Command("brew", "services", action, "cliproxyapi").CombinedOutput(); err != nil {
		return fmt.Errorf("brew services %s cliproxyapi failed: %s", action, lastLine(out))
	}
	return nil
}

// brewVersion is the newest CLIProxyAPI Homebrew holds, or "" for none.
func brewVersion() string {
	out, err := exec.Command("brew", "list", "--versions", "cliproxyapi").Output()
	if err != nil {
		return ""
	}
	newest := ""
	for _, v := range strings.Fields(string(out))[1:] {
		if newest == "" || isOlder(newest, v) {
			newest = v
		}
	}
	return newest
}

// brewInstalledAt is when Homebrew put the linked CLIProxyAPI in place.
func brewInstalledAt() time.Time {
	prefix, err := exec.Command("brew", "--prefix", "cliproxyapi").Output()
	if err != nil {
		return time.Time{}
	}
	info, err := os.Stat(strings.TrimSpace(string(prefix)))
	if err != nil {
		return time.Time{}
	}
	return info.ModTime()
}

// startedBefore reports whether the process listening on port started before
// at, so it still runs the program it started with.
func startedBefore(port string, at time.Time) bool {
	if at.IsZero() {
		return false
	}
	for _, pid := range listeners(port) {
		out, err := exec.Command("ps", "-o", "lstart=", "-p", pid).Output()
		if err != nil {
			continue
		}
		started, err := time.ParseInLocation("Mon Jan _2 15:04:05 2006", strings.TrimSpace(string(out)), time.Local)
		if err == nil && started.Before(at) {
			return true
		}
	}
	return false
}

// isOlder compares dotted versions number by number, without Homebrew's
// revision, the _1 of 8.0.35_1. An unknown version is older than any.
func isOlder(version, than string) bool {
	if version == "" {
		return true
	}
	version, _, _ = strings.Cut(version, "_")
	than, _, _ = strings.Cut(than, "_")
	a, b := strings.Split(version, "."), strings.Split(than, ".")
	for i := range max(len(a), len(b)) {
		x, y := 0, 0
		if i < len(a) {
			x, _ = strconv.Atoi(a[i])
		}
		if i < len(b) {
			y, _ = strconv.Atoi(b[i])
		}
		if x != y {
			return x < y
		}
	}
	return false
}

// progress moves the bar cmod draws while the install step runs.
func progress(done int, label string) {
	fmt.Printf("progress %d %d %s\n", done, steps, label)
}

func home() string {
	dir, _ := os.UserHomeDir()
	return dir
}

func isHomebrewConfig(path string) bool {
	return filepath.Base(path) == "cliproxyapi.conf" && filepath.Base(filepath.Dir(path)) == "etc"
}

func portOf(configPath string) string {
	var config struct {
		Server struct {
			Port int `yaml:"port"`
		} `yaml:"server"`
	}
	if raw, err := os.ReadFile(configPath); err == nil && yaml.Unmarshal(raw, &config) == nil && config.Server.Port != 0 {
		return fmt.Sprint(config.Server.Port)
	}
	return defaultPort
}

func isListening(port string) bool {
	conn, err := net.DialTimeout("tcp", "127.0.0.1:"+port, time.Second)
	if err != nil {
		return false
	}
	conn.Close()
	return true
}

// bringLogin copies the account Claude Code is logged in to into the proxy
// as a credential file, the same file the proxy writes after its own login,
// unless the proxy already holds that account. The copy holds no refresh
// token, so the proxy never refreshes it: the plugin follows Claude Code's
// own refreshes. A Claude Code with no login, such as one that uses an API
// key, brings nothing.
func bringLogin(authDir, home string) error {
	login, err := claudecode.StoredLogin(home)
	if err != nil {
		fmt.Printf("%s, so oneclaude brings no login\n", err)
		return nil
	}
	if holds, err := holdsAccount(authDir, login.Email); err != nil || holds {
		if holds {
			fmt.Printf("the proxy already holds %s\n", login.Email)
		}
		return err
	}
	credential, err := json.Marshal(map[string]string{
		"type":              "claude",
		"email":             login.Email,
		"access_token":      login.AccessToken,
		"expired":           login.ExpiresAt.Format(time.RFC3339),
		"last_refresh":      time.Now().Format(time.RFC3339),
		"account_uuid":      login.Account,
		"organization_uuid": login.Organization,
		"organization_name": login.OrganizationName,
	})
	if err != nil {
		return err
	}
	target := filepath.Join(authDir, credentialName(login.Email, login.Organization, login.Account))
	if err := writeAtomically(target, credential, 0o600); err != nil {
		return err
	}
	fmt.Printf("the proxy now holds %s, the account Claude Code is logged in to\n", login.Email)
	return nil
}

func holdsAccount(authDir, email string) (bool, error) {
	files, err := filepath.Glob(filepath.Join(authDir, "*.json"))
	if err != nil {
		return false, err
	}
	for _, path := range files {
		var credential struct {
			Type  string `json:"type"`
			Email string `json:"email"`
		}
		if raw, err := os.ReadFile(path); err == nil && json.Unmarshal(raw, &credential) == nil && credential.Type == "claude" && strings.EqualFold(credential.Email, email) {
			return true, nil
		}
	}
	return false, nil
}

// credentialName names the file as CLIProxyAPI's CredentialFileName does,
// so a later login to the same account in the proxy replaces it.
func credentialName(email, organization, account string) string {
	identity := organization
	if identity == "" {
		identity = account
	}
	if identity == "" {
		return "claude-" + email + ".json"
	}
	digest := sha256.Sum256([]byte(identity))
	return "claude-" + hex.EncodeToString(digest[:])[:8] + "-" + email + ".json"
}

func writeAtomically(path string, content []byte, mode os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	partial := filepath.Join(filepath.Dir(path), "."+filepath.Base(path)+".partial")
	if err := os.WriteFile(partial, content, mode); err != nil {
		return err
	}
	return os.Rename(partial, path)
}

// installProxy installs CLIProxyAPI, with Homebrew on macOS and from its
// release on Linux, and makes its example config safe to run, listening on
// host.
func installProxy(host string) (string, error) {
	if goos == "linux" {
		return installRelease(host)
	}
	if _, err := exec.LookPath("brew"); err != nil {
		return "", errors.New("oneclaude routes through CLIProxyAPI, which installs with Homebrew, and Homebrew is not installed: install it from https://brew.sh, then install oneclaude again")
	}
	if out, err := exec.Command("brew", "install", "cliproxyapi").CombinedOutput(); err != nil {
		return "", fmt.Errorf("brew install cliproxyapi failed: %s", lastLine(out))
	}
	prefix, err := exec.Command("brew", "--prefix").Output()
	if err != nil {
		return "", err
	}
	config := filepath.Join(strings.TrimSpace(string(prefix)), "etc", "cliproxyapi.conf")
	return config, secure(config, host)
}

// secure makes an example config safe to run: the proxy listens on host only
// and takes requests with no client key, as Claude Code sends none of its
// own. It also names the plugins folder from home, as the example's relative
// one resolves against whichever folder a program runs in.
func secure(configPath, host string) error {
	before, err := os.ReadFile(configPath)
	if err != nil {
		return err
	}
	var doc yaml.Node
	if err := yaml.Unmarshal(before, &doc); err != nil {
		return fmt.Errorf("%s is not valid YAML: %w", configPath, err)
	}
	if len(doc.Content) == 0 || doc.Content[0].Kind != yaml.MappingNode {
		return fmt.Errorf("%s holds no settings", configPath)
	}
	root := doc.Content[0]
	set(child(root, "server"), "host", host, "!!str")
	if plugins := child(root, "plugins"); !filepath.IsAbs(expandHome(scalar(plugins, "dir", ""))) {
		set(plugins, "dir", "~/.cli-proxy-api/plugins", "!!str")
	}
	if keys := lookup(child(root, "access"), "api-keys"); keys != nil && keys.Kind == yaml.SequenceNode {
		kept := keys.Content[:0]
		for _, key := range keys.Content {
			if !strings.HasPrefix(key.Value, "your-api-key") {
				kept = append(kept, key)
			}
		}
		keys.Content = kept
		if len(kept) == 0 {
			keys.Style = yaml.FlowStyle
		}
	}
	return write(configPath, before, &doc, "server", "access", "plugins")
}

func lastLine(out []byte) string {
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	return lines[len(lines)-1]
}

// apply adds oneclaude to the proxy config, or takes it out, and answers the
// folder the proxy keeps its credential files in. The config's relative
// folders resolve against folder, where the proxy runs.
func apply(built plugin, configPath, folder, data string, shared, remove bool) (string, error) {
	before, err := os.ReadFile(configPath)
	if err != nil {
		return "", err
	}
	var doc yaml.Node
	if err := yaml.Unmarshal(before, &doc); err != nil {
		return "", fmt.Errorf("%s is not valid YAML: %w", configPath, err)
	}
	if len(doc.Content) == 0 || doc.Content[0].Kind != yaml.MappingNode {
		return "", fmt.Errorf("%s holds no settings", configPath)
	}
	root := doc.Content[0]
	plugins := child(root, "plugins")
	configs := child(plugins, "configs")
	dir := resolve(folder, scalar(plugins, "dir", "~/.cli-proxy-api/plugins"))
	authDir := expandHome("~/.cli-proxy-api")
	if oauth := lookup(root, "oauth"); oauth != nil {
		authDir = resolve(folder, scalar(oauth, "auth-dir", authDir))
	}
	pacerMark := filepath.Join(data, "seat-pacer-was-on")
	keyMark := filepath.Join(data, "management-key-was")

	if remove {
		drop(configs, pluginID)
		if len(configs.Content) == 0 {
			drop(plugins, "configs")
		}
		if pacer := lookup(configs, seatPacerID); pacer != nil && data != "" && exists(pacerMark) {
			set(pacer, "enabled", "true", "!!bool")
		}
		if management := lookup(root, "management"); management != nil {
			if was, err := os.ReadFile(keyMark); err == nil && isManagementKey(scalar(management, "secret-key", "")) {
				set(management, "secret-key", string(was), "!!str")
			}
		}
		if err := write(configPath, before, &doc, "plugins", "management"); err != nil {
			return "", err
		}
		libraries, _ := filepath.Glob(filepath.Join(dir, "*", "*", pluginID+"-v*"))
		for _, path := range libraries {
			_ = os.Remove(path)
		}
		fmt.Printf("oneclaude is out of %s\n", configPath)
		return authDir, nil
	}

	kept := expandHome("~/.cli-proxy-api/plugins/" + pluginID)
	if own := lookup(configs, pluginID); own != nil {
		kept = resolve(folder, scalar(own, "data-dir", kept))
	}
	if filepath.Clean(kept) != filepath.Clean(data) {
		if err := moveData(kept, data); err != nil {
			return "", err
		}
	}
	extension := ".so"
	if goos == "darwin" {
		extension = ".dylib"
	}
	target := filepath.Join(dir, goos, runtime.GOARCH, pluginID+"-v"+built.version+extension)
	if err := place(built.library, target); err != nil {
		return "", err
	}
	if err := os.MkdirAll(data, 0o700); err != nil {
		return "", err
	}
	management := child(root, "management")
	if shared {
		set(management, "allow-remote", "true", "!!bool")
	}
	secret := scalar(management, "secret-key", "")
	if remote := lookup(root, "remote-management"); remote != nil && remote.Kind == yaml.MappingNode {
		secret = scalar(remote, "secret-key", secret)
	}
	if err := keepKey(data, func(key string) bool { return secret == "" || fits(key, secret) }); err != nil {
		return "", err
	}
	if secret == "" {
		hash, err := bcrypt.GenerateFromPassword([]byte(managementKey), hashCost)
		if err != nil {
			return "", err
		}
		if err := os.WriteFile(keyMark, nil, 0o600); err != nil {
			return "", err
		}
		set(management, "secret-key", string(hash), "!!str")
	}
	set(plugins, "enabled", "true", "!!bool")
	own := child(configs, pluginID)
	set(own, "enabled", "true", "!!bool")
	set(own, "data-dir", data, "!!str")
	set(child(own, "store"), "version", built.version, "!!str")
	set(own, "auth-dir", authDir, "!!str")
	if pacer := lookup(configs, seatPacerID); pacer != nil && scalar(pacer, "enabled", "false") == "true" {
		set(pacer, "enabled", "false", "!!bool")
		if data != "" {
			if err := os.MkdirAll(data, 0o755); err != nil {
				return "", err
			}
			if err := os.WriteFile(pacerMark, nil, 0o644); err != nil {
				return "", err
			}
		}
	}
	if err := write(configPath, before, &doc, "plugins", "management"); err != nil {
		return "", err
	}
	fmt.Printf("oneclaude %s routes through %s\n", built.version, configPath)
	return authDir, nil
}

// moveData moves the files the plugin kept in from, its folder before this
// version, into data, before the proxy loads this version. A file data
// already holds stays, and an old log's lines go after the lines there, so
// the log's first line, where the transcript import stopped, stays first.
func moveData(from, data string) error {
	entries, err := os.ReadDir(from)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := os.MkdirAll(data, 0o700); err != nil {
		return err
	}
	for _, e := range entries {
		old, target := filepath.Join(from, e.Name()), filepath.Join(data, e.Name())
		if !exists(target) {
			if err := os.Rename(old, target); err != nil {
				return err
			}
			continue
		}
		if e.Name() == "requests.jsonl" {
			if err := appendFile(old, target); err != nil {
				return err
			}
		}
		if err := os.Remove(old); err != nil {
			return err
		}
	}
	_ = os.Remove(from)
	return nil
}

func appendFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}

// isManagementKey says whether the config's secret-key, a bcrypt hash as the
// proxy keeps it, is oneclaude's own management key.
func isManagementKey(hash string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(managementKey)) == nil
}

// computerConfigs are where Homebrew keeps the config of the one proxy a
// computer has. Tests point it at their own.
var computerConfigs = []string{
	"/opt/homebrew/etc/cliproxyapi.conf",
	"/usr/local/etc/cliproxyapi.conf",
	"/home/linuxbrew/.linuxbrew/etc/cliproxyapi.conf",
}

// findConfig finds the config of the proxy Claude Code talks to, and the
// folder that proxy runs in: the -config the process on its port was started
// with, else the places CLIProxyAPI's installs keep it. A home that is not the
// account's own, as a test's, reaches only a proxy it names or holds, never the
// one the computer runs for the account.
func findConfig() (config, folder string, err error) {
	home, _ := os.UserHomeDir()
	base, places := baseURL(home), []string{filepath.Join(home, ".cli-proxy-api", "config.yaml")}
	isOwn := isAccountHome(home)
	if isOwn {
		places = append(slices.Clone(computerConfigs), places...)
	}
	if isOwn || base != "" {
		if config, folder := runningConfig(portOfURL(base)); config != "" && exists(config) {
			return config, folder, nil
		}
	}
	for _, path := range places {
		if exists(path) {
			return path, "", nil
		}
	}
	return "", "", errors.New("no CLIProxyAPI config found: Claude Code's ANTHROPIC_BASE_URL names no running proxy started with -config, and none of the usual config files exists")
}

// isAccountHome says whether home is the home folder of the account that runs
// this program, and not one HOME was pointed at. An account the system can't
// look up counts as home.
func isAccountHome(home string) bool {
	account, err := user.LookupId(strconv.Itoa(os.Getuid()))
	if err != nil {
		return true
	}
	own, err := os.Stat(account.HomeDir)
	if err != nil {
		return true
	}
	given, err := os.Stat(home)
	return err == nil && os.SameFile(own, given)
}

// baseURL is the proxy Claude Code sends its traffic to, or "" for none.
func baseURL(home string) string {
	if base := os.Getenv("ANTHROPIC_BASE_URL"); base != "" {
		return base
	}
	return settingsBaseURL(home)
}

// settingsBaseURL is the proxy Claude Code's user settings name, or "" for none.
func settingsBaseURL(home string) string {
	var settings struct {
		Env map[string]string `json:"env"`
	}
	if raw, err := os.ReadFile(filepath.Join(home, ".claude", "settings.json")); err == nil && json.Unmarshal(raw, &settings) == nil {
		return settings.Env["ANTHROPIC_BASE_URL"]
	}
	return ""
}

func portOfURL(base string) string {
	if parsed, err := url.Parse(base); err == nil && parsed.Port() != "" {
		return parsed.Port()
	}
	return defaultPort
}

// isShared says whether Claude Code reaches the proxy by a name other
// machines can use too, as http://homeserver:8317, so they need its management API.
func isShared(base string) bool {
	parsed, err := url.Parse(base)
	if err != nil || base == "" {
		return false
	}
	switch parsed.Hostname() {
	case "127.0.0.1", "localhost", "::1":
		return false
	}
	return true
}

// remotePool is the pool Claude Code uses when it runs on another machine:
// base names a shared host that none of this machine's addresses answer for.
func remotePool(base string) string {
	if !isShared(base) {
		return ""
	}
	parsed, _ := url.Parse(base)
	if hereAt(parsed.Hostname()) != "" {
		return ""
	}
	return strings.TrimRight(base, "/")
}

// hereAt is the address of this machine that host names, or "" when it names
// another machine or doesn't resolve.
func hereAt(host string) string {
	ips, err := net.LookupHost(host)
	if err != nil {
		return ""
	}
	addresses, _ := net.InterfaceAddrs()
	for _, ip := range ips {
		for _, address := range addresses {
			if network, ok := address.(*net.IPNet); ok && network.IP.Equal(net.ParseIP(ip)) {
				return ip
			}
		}
	}
	return ""
}

// listenHost is where a proxy oneclaude installs listens: the address of this
// machine that a shared base URL names, so the other machines reach it, else
// this machine only.
func listenHost(base string) string {
	if parsed, err := url.Parse(base); err == nil && isShared(base) {
		if ip := hereAt(parsed.Hostname()); ip != "" {
			return ip
		}
	}
	return "127.0.0.1"
}

// takesKey says whether the pool's management API takes key.
func takesKey(pool, key string) bool {
	req, err := http.NewRequest(http.MethodGet, pool+"/v0/management/plugins/"+pluginID+"/status", nil)
	if err != nil {
		return false
	}
	req.Header.Set("Authorization", "Bearer "+key)
	response, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return false
	}
	response.Body.Close()
	return response.StatusCode == http.StatusOK
}

// fits says whether key is the config's secret-key, a bcrypt hash as the
// proxy keeps it, or the plain key the proxy hasn't hashed yet.
func fits(key, secret string) bool {
	return key == secret || bcrypt.CompareHashAndPassword([]byte(secret), []byte(key)) == nil
}

// keepKey stores oneclaude's management key for the mod once the proxy takes
// it. A stored key stays, as it may be the one the person entered.
func keepKey(data string, takes func(key string) bool) error {
	path := filepath.Join(data, keyFile)
	if stored, err := os.ReadFile(path); err == nil && strings.TrimSpace(string(stored)) != "" {
		return nil
	}
	if !takes(managementKey) {
		fmt.Println("the proxy didn't take the management key oneclaude, so oneclaude's setup asks for yours")
		return nil
	}
	return writeAtomically(path, []byte(managementKey), 0o600)
}

// forgetOldFiles deletes what versions before 0.9.0 kept in the data folder:
// the proxy config's path, and each session's filters, which the session
// record carries now.
func forgetOldFiles(data string) {
	_ = os.Remove(filepath.Join(data, "proxy-config"))
	_ = os.RemoveAll(filepath.Join(data, "filters"))
}

// listeners are the processes listening on port on any address here, read
// with ss on Linux, where a minimal install such as Ubuntu's has no lsof.
func listeners(port string) []string {
	if runtime.GOOS == "linux" {
		out, _ := exec.Command("ss", "-Hltnp", "sport = :"+port).Output()
		var pids []string
		for _, match := range regexp.MustCompile(`pid=(\d+)`).FindAllStringSubmatch(string(out), -1) {
			pids = append(pids, match[1])
		}
		return pids
	}
	pids, err := exec.Command("lsof", "-nP", "-iTCP:"+port, "-sTCP:LISTEN", "-t").Output()
	if err != nil {
		return nil
	}
	return strings.Fields(string(pids))
}

// runningConfig answers the -config of the process listening on port, and
// the folder it runs in, which the proxy resolves a relative path against.
func runningConfig(port string) (config, folder string) {
	for _, pid := range listeners(port) {
		args, err := exec.Command("ps", "-o", "args=", "-p", pid).Output()
		if err != nil {
			continue
		}
		config := configFlag(strings.Fields(string(args)))
		folder := workingFolder(pid)
		if config != "" && folder != "" {
			return resolve(folder, config), folder
		}
	}
	return "", ""
}

func configFlag(args []string) string {
	for i, arg := range args {
		switch {
		case (arg == "-config" || arg == "--config") && i+1 < len(args):
			return args[i+1]
		case strings.HasPrefix(arg, "-config="), strings.HasPrefix(arg, "--config="):
			return arg[strings.Index(arg, "=")+1:]
		}
	}
	return ""
}

func workingFolder(pid string) string {
	if runtime.GOOS == "linux" {
		folder, _ := os.Readlink("/proc/" + pid + "/cwd")
		return folder
	}
	out, _ := exec.Command("lsof", "-a", "-p", pid, "-d", "cwd", "-Fn").Output()
	for _, line := range strings.Split(string(out), "\n") {
		if strings.HasPrefix(line, "n") {
			return line[1:]
		}
	}
	return ""
}

func resolve(folder, path string) string {
	path = expandHome(path)
	if folder == "" || filepath.IsAbs(path) {
		return path
	}
	return filepath.Join(folder, path)
}

// place writes the library beside its final name and renames it in, so the
// proxy never sees half a file. A version already in place stays untouched,
// because the proxy may have it loaded.
func place(library []byte, target string) error {
	if exists(target) {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	return writeAtomically(target, library, 0o755)
}

// write puts each named top-level block, as edited, in place of the original
// one and keeps every other byte of the file. It writes in place, so a
// symbolic link stays one.
func write(path string, before []byte, doc *yaml.Node, blocks ...string) error {
	if len(blocks) == 0 {
		blocks = []string{"plugins"}
	}
	text := string(before)
	root := doc.Content[0]
	for _, name := range blocks {
		for i := 0; i+1 < len(root.Content); i += 2 {
			if root.Content[i].Value != name {
				continue
			}
			headless := *root.Content[i]
			headless.HeadComment = ""
			var buf bytes.Buffer
			encoder := yaml.NewEncoder(&buf)
			encoder.SetIndent(indentOf(before))
			if err := encoder.Encode(&yaml.Node{Kind: yaml.MappingNode, Tag: "!!map", Content: []*yaml.Node{&headless, root.Content[i+1]}}); err != nil {
				return err
			}
			if err := encoder.Close(); err != nil {
				return err
			}
			text = splice(text, name, buf.String())
		}
	}
	if text == string(before) {
		return nil
	}
	return os.WriteFile(path, []byte(text), 0o600)
}

// splice replaces the top-level key's block of text with block, or adds block
// at the end when text has none. The blank lines and comments before the next
// top-level key stay with that key.
func splice(text, key, block string) string {
	lines := strings.SplitAfter(text, "\n")
	start, end := -1, len(lines)
	for i, line := range lines {
		bare := strings.TrimRight(line, "\r\n")
		if start < 0 {
			if bare == key+":" || strings.HasPrefix(bare, key+": ") || strings.HasPrefix(bare, key+":#") {
				start = i
			}
			continue
		}
		if bare != "" && bare[0] != ' ' && bare[0] != '#' {
			end = i
			break
		}
	}
	if start < 0 {
		if text != "" && !strings.HasSuffix(text, "\n") {
			text += "\n"
		}
		return text + block
	}
	for end > start+1 {
		bare := strings.TrimRight(lines[end-1], "\r\n")
		if bare != "" && bare[0] != '#' {
			break
		}
		end--
	}
	return strings.Join(lines[:start], "") + block + strings.Join(lines[end:], "")
}

// indentOf returns the indent the file's first nested line uses, so the saved
// file keeps it.
func indentOf(text []byte) int {
	for _, line := range strings.Split(string(text), "\n") {
		trimmed := strings.TrimLeft(line, " ")
		if indent := len(line) - len(trimmed); indent >= 2 && trimmed != "" && trimmed[0] != '#' {
			return indent
		}
	}
	return 4
}

func lookup(mapping *yaml.Node, key string) *yaml.Node {
	for i := 0; i+1 < len(mapping.Content); i += 2 {
		if mapping.Content[i].Value == key {
			return mapping.Content[i+1]
		}
	}
	return nil
}

func child(mapping *yaml.Node, key string) *yaml.Node {
	if found := lookup(mapping, key); found != nil {
		if found.Kind != yaml.MappingNode {
			*found = yaml.Node{Kind: yaml.MappingNode, Tag: "!!map"}
		}
		return found
	}
	value := &yaml.Node{Kind: yaml.MappingNode, Tag: "!!map"}
	mapping.Content = append(mapping.Content, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: key}, value)
	return value
}

func scalar(mapping *yaml.Node, key, fallback string) string {
	if found := lookup(mapping, key); found != nil && found.Kind == yaml.ScalarNode && found.Value != "" {
		return found.Value
	}
	return fallback
}

func set(mapping *yaml.Node, key, value, tag string) {
	if found := lookup(mapping, key); found != nil {
		if found.Kind == yaml.ScalarNode && found.Value == value {
			return
		}
		style := found.Style
		*found = yaml.Node{Kind: yaml.ScalarNode, Tag: tag, Value: value, Style: style}
		return
	}
	mapping.Content = append(mapping.Content, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: key}, &yaml.Node{Kind: yaml.ScalarNode, Tag: tag, Value: value})
}

func drop(mapping *yaml.Node, key string) {
	for i := 0; i+1 < len(mapping.Content); i += 2 {
		if mapping.Content[i].Value == key {
			mapping.Content = slices.Delete(mapping.Content, i, i+2)
			return
		}
	}
}

func expandHome(path string) string {
	if strings.HasPrefix(path, "~/") {
		home, _ := os.UserHomeDir()
		return filepath.Join(home, path[2:])
	}
	return path
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}
