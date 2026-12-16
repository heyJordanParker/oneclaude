package main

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
	"strconv"
	"strings"
	"sync"
	"time"
)

// A provided interface answers its methods for cmod serve and tells its
// events to the listeners cmod serve sends it, as cmod's dependencies.md
// describes the wire for a program with no connect(): JSON-RPC 2.0 over HTTP
// on serve.sock in the cmod store.
type provided struct {
	name    string
	mod     string
	program string
	methods map[string]func(ctx context.Context, params json.RawMessage) (any, error)

	mu         sync.Mutex
	connection string
	listeners  map[string]listening
	cursor     int
	client     *http.Client
}

// listening is one listener cmod serve sent: the event it hears, and the
// payload fields it wants.
type listening struct {
	event   string
	matcher map[string]json.RawMessage
}

type rpcMessage struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
}

const (
	rpcPath      = "http://localhost/rpc"
	rpcRetry     = time.Second
	rpcPollLimit = 30 * time.Second
)

func newProvided(socket, name, mod, program string) *provided {
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}
	return &provided{name: name, mod: mod, program: program, methods: map[string]func(context.Context, json.RawMessage) (any, error){}, listeners: map[string]listening{}, client: &http.Client{Transport: transport, Timeout: rpcPollLimit}}
}

// serve keeps the interface provided while ctx runs, connecting again a
// second after cmod serve closes or loses the connection.
func (p *provided) serve(ctx context.Context) {
	for ctx.Err() == nil {
		if err := p.connect(ctx); err != nil && ctx.Err() == nil {
			fmt.Fprintln(os.Stderr, err)
		}
		select {
		case <-ctx.Done():
		case <-time.After(rpcRetry):
		}
	}
}

func (p *provided) connect(ctx context.Context) error {
	var opened struct {
		Connection string `json:"connection"`
	}
	if err := p.send(ctx, http.MethodPost, rpcPath+"/connect", nil, &opened); err != nil {
		return fmt.Errorf("oneclaude could not connect to cmod serve: %w", err)
	}
	p.mu.Lock()
	p.connection = opened.Connection
	p.listeners = map[string]listening{}
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.connection = ""
		p.mu.Unlock()
	}()
	if err := p.post(ctx, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "$/provide", "params": map[string]string{"interface": p.name, "mod": p.mod, "program": p.program}}); err != nil {
		return err
	}
	for ctx.Err() == nil {
		var messages []rpcMessage
		if err := p.send(ctx, http.MethodGet, rpcPath+"/"+opened.Connection, nil, &messages); err != nil {
			return fmt.Errorf("oneclaude lost its connection to cmod serve: %w", err)
		}
		for _, message := range messages {
			if message.Method != "" {
				go p.answer(ctx, message)
			}
		}
	}
	return nil
}

// answer runs one request or notification cmod serve sent, and answers a
// request with its result or error.
func (p *provided) answer(ctx context.Context, message rpcMessage) {
	result, err := p.run(ctx, message)
	if len(message.ID) == 0 {
		return
	}
	reply := map[string]any{"jsonrpc": "2.0", "id": message.ID, "result": result}
	if err != nil {
		reply = map[string]any{"jsonrpc": "2.0", "id": message.ID, "error": map[string]any{"code": -32000, "message": err.Error()}}
	}
	_ = p.post(ctx, reply)
}

func (p *provided) run(ctx context.Context, message rpcMessage) (any, error) {
	switch message.Method {
	case "$/listen":
		var asked struct {
			ID        string                     `json:"id"`
			Interface string                     `json:"interface"`
			Event     string                     `json:"event"`
			Kind      string                     `json:"kind"`
			Matcher   map[string]json.RawMessage `json:"matcher"`
		}
		if err := json.Unmarshal(message.Params, &asked); err != nil || asked.ID == "" || asked.Interface != p.name {
			return nil, fmt.Errorf("this program provides no %s", asked.Interface)
		}
		p.mu.Lock()
		if asked.Kind == "on" {
			p.listeners[asked.ID] = listening{event: asked.Event, matcher: asked.Matcher}
		}
		p.mu.Unlock()
		return nil, nil
	case "$/unlisten":
		var asked struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(message.Params, &asked)
		p.mu.Lock()
		delete(p.listeners, asked.ID)
		p.mu.Unlock()
		return nil, nil
	case "$/cancelRequest":
		return nil, nil
	}
	method, ok := p.methods[strings.TrimPrefix(message.Method, p.name+".")]
	if !ok {
		return nil, fmt.Errorf("This program answers no %s.", message.Method)
	}
	var args []json.RawMessage
	_ = json.Unmarshal(message.Params, &args)
	var first json.RawMessage
	if len(args) > 0 {
		first = args[0]
	}
	return method(ctx, first)
}

// tell tells event with payload to each listener whose matcher the payload
// fits.
func (p *provided) tell(ctx context.Context, event string, payload map[string]any) {
	fields := map[string]json.RawMessage{}
	for key, value := range payload {
		fields[key], _ = json.Marshal(value)
	}
	p.mu.Lock()
	p.cursor++
	cursor := strconv.Itoa(p.cursor)
	var heard []string
	for id, each := range p.listeners {
		if each.event == event && fitsMatcher(fields, each.matcher) {
			heard = append(heard, id)
		}
	}
	p.mu.Unlock()
	for _, id := range heard {
		_ = p.post(ctx, map[string]any{"jsonrpc": "2.0", "method": "$/on", "params": map[string]any{"id": id, "payload": payload, "cursor": cursor}})
	}
}

func fitsMatcher(fields, matcher map[string]json.RawMessage) bool {
	for key, wanted := range matcher {
		if !bytes.Equal(bytes.TrimSpace(fields[key]), bytes.TrimSpace(wanted)) {
			return false
		}
	}
	return true
}

func (p *provided) post(ctx context.Context, message any) error {
	p.mu.Lock()
	connection := p.connection
	p.mu.Unlock()
	if connection == "" {
		return errors.New("oneclaude is not connected to cmod serve")
	}
	return p.send(ctx, http.MethodPost, rpcPath+"/"+connection, message, nil)
}

func (p *provided) send(ctx context.Context, method, url string, body, into any) error {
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
	response, err := p.client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	if response.StatusCode >= 300 {
		return fmt.Errorf("cmod serve answered %s %s with %d: %s", method, url, response.StatusCode, bytes.TrimSpace(text))
	}
	if into == nil || len(bytes.TrimSpace(text)) == 0 {
		return nil
	}
	return json.Unmarshal(text, into)
}
