package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/cmod"
)

// A provided interface answers its methods for cmod serve and tells its
// events to the listeners cmod serve sends it, as cmod's dependencies.md
// describes the wire for a program with no connect().
type provided struct {
	name    string
	mod     string
	program string
	methods map[string]func(ctx context.Context, params json.RawMessage) (any, error)

	wire *cmod.Wire

	mu        sync.Mutex
	listeners map[string]listening
	cursor    int
}

// listening is one listener cmod serve sent: the event it hears, and the
// payload fields it wants.
type listening struct {
	event   string
	matcher map[string]json.RawMessage
}

const rpcRetry = time.Second

func newProvided(socket, name, mod, program string) *provided {
	return &provided{name: name, mod: mod, program: program, methods: map[string]func(context.Context, json.RawMessage) (any, error){}, listeners: map[string]listening{}, wire: cmod.NewWire(socket)}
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
	if err := p.wire.Open(ctx); err != nil {
		return err
	}
	defer p.wire.Forget()
	p.mu.Lock()
	p.listeners = map[string]listening{}
	p.mu.Unlock()
	if err := p.wire.Post(ctx, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "$/provide", "params": map[string]string{"interface": p.name, "mod": p.mod, "program": p.program}}); err != nil {
		return err
	}
	for ctx.Err() == nil {
		messages, err := p.wire.Poll(ctx)
		if err != nil {
			return err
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
func (p *provided) answer(ctx context.Context, message cmod.Message) {
	result, err := p.run(ctx, message)
	if len(message.ID) == 0 {
		return
	}
	reply := map[string]any{"jsonrpc": "2.0", "id": message.ID, "result": result}
	if err != nil {
		reply = map[string]any{"jsonrpc": "2.0", "id": message.ID, "error": map[string]any{"code": -32000, "message": err.Error()}}
	}
	_ = p.wire.Post(ctx, reply)
}

func (p *provided) run(ctx context.Context, message cmod.Message) (any, error) {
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
		_ = p.wire.Post(ctx, map[string]any{"jsonrpc": "2.0", "method": "$/on", "params": map[string]any{"id": id, "payload": payload, "cursor": cursor}})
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
