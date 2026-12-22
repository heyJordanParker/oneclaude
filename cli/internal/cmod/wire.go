// Package cmod speaks to cmod serve as a program with no connect() does:
// JSON-RPC 2.0 over HTTP on serve.sock in the cmod store, as cmod's
// dependencies.md describes it.
package cmod

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	path      = "http://localhost/rpc"
	pollLimit = 30 * time.Second
)

// ErrNotConnected is a post before Open, or after the connection closed.
var ErrNotConnected = errors.New("oneclaude is not connected to cmod serve")

// DeviceOf is the cmod device id of this computer, from the store.
func DeviceOf(store string) string {
	var device struct {
		ID string `json:"id"`
	}
	text, _ := os.ReadFile(filepath.Join(store, "device.json"))
	_ = json.Unmarshal(text, &device)
	return device.ID
}

// SocketOf is where the store's cmod serve answers.
func SocketOf(store string) string {
	return filepath.Join(store, "serve.sock")
}

// A Message is one JSON-RPC message cmod serve sent: a request or a
// notification when it names a method, else the answer to a request.
type Message struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
	Result json.RawMessage `json:"result"`
	Error  *Error          `json:"error"`
}

// An Error is a JSON-RPC error cmod serve or the program it called answered.
type Error struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (e *Error) Error() string { return e.Message }

// A Wire is one connection to cmod serve.
type Wire struct {
	client *http.Client

	mu         sync.Mutex
	connection string
}

func NewWire(socket string) *Wire {
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}
	return &Wire{client: &http.Client{Transport: transport, Timeout: pollLimit}}
}

func (w *Wire) Open(ctx context.Context) error {
	var opened struct {
		Connection string `json:"connection"`
	}
	if err := w.send(ctx, http.MethodPost, path+"/connect", nil, &opened); err != nil {
		return fmt.Errorf("oneclaude could not connect to cmod serve: %w", err)
	}
	w.mu.Lock()
	w.connection = opened.Connection
	w.mu.Unlock()
	return nil
}

// Forget drops the connection, so a post fails until the next Open.
func (w *Wire) Forget() {
	w.mu.Lock()
	w.connection = ""
	w.mu.Unlock()
}

// Close ends the connection, so cmod serve holds nothing for it.
func (w *Wire) Close(ctx context.Context) {
	if address, err := w.address(); err == nil {
		_ = w.send(ctx, http.MethodDelete, address, nil, nil)
	}
	w.Forget()
	w.client.CloseIdleConnections()
}

func (w *Wire) address() (string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.connection == "" {
		return "", ErrNotConnected
	}
	return path + "/" + w.connection, nil
}

func (w *Wire) Post(ctx context.Context, message any) error {
	address, err := w.address()
	if err != nil {
		return err
	}
	return w.send(ctx, http.MethodPost, address, message, nil)
}

// Poll waits for the messages cmod serve has for this program, none when it
// had none for a while.
func (w *Wire) Poll(ctx context.Context) ([]Message, error) {
	address, err := w.address()
	if err != nil {
		return nil, err
	}
	var messages []Message
	if err := w.send(ctx, http.MethodGet, address, nil, &messages); err != nil {
		return nil, fmt.Errorf("oneclaude lost its connection to cmod serve: %w", err)
	}
	return messages, nil
}

func (w *Wire) send(ctx context.Context, method, url string, body, into any) error {
	var reader io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(encoded)
	}
	request, err := http.NewRequestWithContext(ctx, method, url, reader)
	if err != nil {
		return err
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := w.client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	if response.StatusCode == http.StatusGone {
		return ErrNotConnected
	}
	if response.StatusCode >= 300 {
		return fmt.Errorf("cmod serve answered %s %s with %d: %s", method, url, response.StatusCode, bytes.TrimSpace(text))
	}
	if into == nil || len(bytes.TrimSpace(text)) == 0 {
		return nil
	}
	return json.Unmarshal(text, into)
}
