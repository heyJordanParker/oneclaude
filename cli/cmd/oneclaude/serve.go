package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/heyJordanParker/oneclaude/cli/internal/cmod"
)

// runServe provides oneclaude/Pool for every app on the computer until cmod
// stops the program. cmod runs it as the mod's singleInstance program, with
// CMOD_DATA, CMOD_MOD and CMOD_PROGRAM set.
func runServe() error {
	data, mod, program := os.Getenv("CMOD_DATA"), os.Getenv("CMOD_MOD"), os.Getenv("CMOD_PROGRAM")
	if data == "" || mod == "" || program == "" {
		return errors.New("oneclaude serve runs only as the mod's program, which cmod starts with CMOD_DATA, CMOD_MOD and CMOD_PROGRAM set")
	}
	store := filepath.Dir(filepath.Dir(data))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool := newWatchedPool(data, home(), cmod.DeviceOf(store))
	provider := poolProvider(pool, cmod.SocketOf(store), mod, program)
	go pool.follow(ctx)
	provider.serve(ctx)
	return nil
}

// poolProvider answers oneclaude/Pool from the pool the program follows, and
// tells Change at each new reading or problem.
func poolProvider(pool *watchedPool, socket, mod, program string) *provided {
	provider := newProvided(socket, poolInterface, mod, program)
	pool.told = func(change *int64) {
		payload := map[string]any{}
		if change != nil {
			payload["change"] = *change
		}
		provider.tell(context.Background(), "Change", payload)
	}
	type query struct {
		Period  string `json:"period"`
		By      string `json:"by"`
		Units   string `json:"units"`
		Project string `json:"project"`
		Account string `json:"account"`
		Page    string `json:"page"`
	}
	read := func(params json.RawMessage) query {
		var asked query
		_ = json.Unmarshal(params, &asked)
		return asked
	}
	provider.methods["status"] = func(context.Context, json.RawMessage) (any, error) {
		return pool.snapshot(), nil
	}
	provider.methods["usage"] = func(ctx context.Context, params json.RawMessage) (any, error) {
		asked := read(params)
		return pool.usage(ctx, asked.Period, asked.By, asked.Units, asked.Project), nil
	}
	provider.methods["history"] = func(ctx context.Context, _ json.RawMessage) (any, error) {
		return pool.history(ctx), nil
	}
	provider.methods["retry"] = func(ctx context.Context, params json.RawMessage) (any, error) {
		return nil, pool.act(ctx, read(params).Account, "retry")
	}
	provider.methods["reset"] = func(ctx context.Context, params json.RawMessage) (any, error) {
		return nil, pool.act(ctx, read(params).Account, "reset")
	}
	provider.methods["panelLink"] = func(_ context.Context, params json.RawMessage) (any, error) {
		href, err := pool.panelLink(read(params).Page)
		if err != nil {
			return nil, err
		}
		return map[string]string{"href": href}, nil
	}
	provider.methods["openPanel"] = func(_ context.Context, params json.RawMessage) (any, error) {
		return nil, pool.openPanel(read(params).Page)
	}
	provider.methods["optimizePrompt"] = func(ctx context.Context, _ json.RawMessage) (any, error) {
		text, err := pool.optimizePrompt(ctx)
		if err != nil {
			return nil, err
		}
		return map[string]string{"text": text}, nil
	}
	return provider
}
