package cmod

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// notProvided is cmod serve's code for a program that does not run, or a
// device it does not reach. closed is its code for a program that stopped
// before it answered.
const (
	notProvided = -32097
	closed      = -32099
)

// lookAgain is how long a call waits before it looks for its program again.
const lookAgain = 250 * time.Millisecond

var (
	errAway = errors.New("no program answers this now")
	errLost = errors.New("the program stopped before it answered")
)

// A Problem is why no program answered a call, in words for the log.
type Problem string

func (p Problem) Error() string { return string(p) }

// A Caller calls the program that provides an interface, one on this computer
// before one on another device cmod serve reaches. It opens one connection at
// its first call, and again at the next call after it lost it.
type Caller struct {
	store string
	spawn func(func())
	ctx   context.Context
	stop  context.CancelFunc

	opening sync.Mutex

	mu        sync.Mutex
	wire      *Wire
	last      int
	waiting   map[string]chan Message
	providers map[string]provider
	downSince map[string]time.Time
}

// provider names one program that provides an interface, as $/providers lists
// it and $/call takes it.
type provider struct {
	Mod     string `json:"mod"`
	Program string `json:"program,omitempty"`
	Device  struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	} `json:"device"`
}

// NewCaller calls through the cmod serve of store. spawn runs its poll.
func NewCaller(store string, spawn func(func())) *Caller {
	ctx, stop := context.WithCancel(context.Background())
	return &Caller{store: store, spawn: spawn, ctx: ctx, stop: stop, waiting: map[string]chan Message{}, providers: map[string]provider{}, downSince: map[string]time.Time{}}
}

// Close ends the connection and every call that still waits.
func (c *Caller) Close() {
	c.stop()
}

// Call answers what the interface's method answers args. While no program
// provides the interface, as while it or cmod serve restarts, Call waits for
// one until ctx ends, as a gRPC call that waits for ready does. A program that
// stops before it answers is called again, so it can get one call twice. Once a
// program is down for as long as ctx allows, Call fails at once until it answers.
func (c *Caller) Call(ctx context.Context, name, method string, args ...any) (json.RawMessage, error) {
	return c.call(ctx, true, name, method, args)
}

// CallOnce is Call for a method a program must not get twice: it fails when
// the program stops before it answers.
func (c *Caller) CallOnce(ctx context.Context, name, method string, args ...any) (json.RawMessage, error) {
	return c.call(ctx, false, name, method, args)
}

func (c *Caller) call(ctx context.Context, repeats bool, name, method string, args []any) (json.RawMessage, error) {
	looked := time.Now()
	deadline, _ := ctx.Deadline()
	limit := deadline.Sub(looked)
	var away error
	for ; ; looked = time.Now() {
		to, err := c.providerOf(ctx, name)
		if ctx.Err() != nil && away != nil {
			return nil, away
		}
		if err == nil {
			var result json.RawMessage
			result, err = c.request(ctx, "$/call", map[string]any{"interface": name, "method": method, "args": args, "mod": to.Mod, "program": to.Program, "device": to.Device})
			if !isAway(err) && !(repeats && isLost(err)) {
				if ctx.Err() == nil {
					c.answered(name)
				}
				return result, err
			}
			c.mu.Lock()
			delete(c.providers, name)
			c.mu.Unlock()
		} else if !isAway(err) && !isLost(err) {
			return nil, err
		}
		away = err
		if isLost(err) {
			looked = time.Now()
		}
		if c.downFor(name, looked) >= limit {
			return nil, away
		}
		select {
		case <-ctx.Done():
			return nil, away
		case <-c.ctx.Done():
			return nil, away
		case <-time.After(lookAgain):
		}
	}
}

// downFor is how long calls have found the interface's program down, from the
// first that did. looked is when this call found it down.
func (c *Caller) downFor(name string, looked time.Time) time.Duration {
	c.mu.Lock()
	defer c.mu.Unlock()
	since, ok := c.downSince[name]
	if !ok {
		since = looked
		c.downSince[name] = since
	}
	return time.Since(since)
}

func (c *Caller) answered(name string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.downSince, name)
}

// isAway is a call no program got, because none that answers it runs now.
func isAway(err error) bool {
	var refused *Error
	return errors.Is(err, errAway) || errors.Is(err, ErrNotConnected) || (errors.As(err, &refused) && refused.Code == notProvided)
}

// isLost is a call whose program, or cmod serve, stopped before the answer.
func isLost(err error) bool {
	var refused *Error
	return errors.Is(err, errLost) || (errors.As(err, &refused) && refused.Code == closed)
}

func (c *Caller) providerOf(ctx context.Context, name string) (provider, error) {
	c.mu.Lock()
	known, ok := c.providers[name]
	c.mu.Unlock()
	if ok {
		return known, nil
	}
	found, err := c.list(ctx, map[string]string{"interface": name, "device": DeviceOf(c.store)})
	if err == nil && len(found) == 0 {
		found, err = c.list(ctx, map[string]string{"interface": name})
	}
	switch {
	case err != nil:
		return provider{}, err
	case len(found) == 0:
		return provider{}, fmt.Errorf("%w: %w", errAway, Problem("no program on the devices cmod reaches provides "+name))
	case len(found) > 1:
		var names []string
		for _, each := range found {
			names = append(names, fmt.Sprintf("%s on %s", each.Mod, each.Device.Name))
		}
		return provider{}, Problem(strings.Join(names, " and ") + " provide " + name)
	}
	c.mu.Lock()
	c.providers[name] = found[0]
	c.mu.Unlock()
	return found[0], nil
}

func (c *Caller) list(ctx context.Context, asked map[string]string) ([]provider, error) {
	result, err := c.request(ctx, "$/providers", asked)
	if err != nil {
		return nil, err
	}
	var found []provider
	return found, json.Unmarshal(result, &found)
}

func (c *Caller) request(ctx context.Context, method string, params any) (json.RawMessage, error) {
	wire, err := c.connected(ctx)
	if err != nil {
		return nil, err
	}
	answer := make(chan Message, 1)
	c.mu.Lock()
	if c.wire != wire {
		c.mu.Unlock()
		return nil, ErrNotConnected
	}
	c.last++
	id := strconv.Itoa(c.last)
	c.waiting[id] = answer
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		delete(c.waiting, id)
		c.mu.Unlock()
	}()
	if err := wire.Post(ctx, map[string]any{"jsonrpc": "2.0", "id": json.RawMessage(id), "method": method, "params": params}); err != nil {
		var unsent *url.Error
		switch {
		case ctx.Err() != nil:
			return nil, ctx.Err()
		case errors.Is(err, ErrNotConnected):
			c.lose(wire)
		case errors.As(err, &unsent):
			c.lose(wire)
			return nil, fmt.Errorf("%w: %w", errLost, err)
		}
		return nil, err
	}
	select {
	case message, ok := <-answer:
		if !ok {
			return nil, fmt.Errorf("%w: %w", errLost, Problem("cmod serve stopped before it answered"))
		}
		if message.Error != nil {
			return nil, message.Error
		}
		return message.Result, nil
	case <-ctx.Done():
		c.spawn(func() {
			cancelling, done := context.WithTimeout(c.ctx, time.Second)
			defer done()
			_ = wire.Post(cancelling, map[string]any{"jsonrpc": "2.0", "method": "$/cancelRequest", "params": map[string]any{"id": json.RawMessage(id)}})
		})
		return nil, ctx.Err()
	}
}

// connected is the open connection, opened first when there is none.
func (c *Caller) connected(ctx context.Context) (*Wire, error) {
	c.opening.Lock()
	defer c.opening.Unlock()
	c.mu.Lock()
	wire := c.wire
	c.mu.Unlock()
	if wire != nil {
		return wire, nil
	}
	wire = NewWire(SocketOf(c.store))
	if err := wire.Open(ctx); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("%w: %w", errAway, Problem("cmod serve does not run on the computer the proxy runs on"))
	}
	c.mu.Lock()
	c.wire = wire
	c.mu.Unlock()
	c.spawn(func() { c.poll(wire) })
	return wire, nil
}

// poll hands each answer to the call that waits for it, until the connection
// is lost or the caller closes.
func (c *Caller) poll(wire *Wire) {
	for {
		messages, err := wire.Poll(c.ctx)
		if err != nil {
			c.lose(wire)
			if c.ctx.Err() != nil {
				closing, done := context.WithTimeout(context.Background(), time.Second)
				defer done()
				wire.Close(closing)
			}
			return
		}
		for _, message := range messages {
			if message.Method != "" {
				continue
			}
			c.mu.Lock()
			answer := c.waiting[string(message.ID)]
			delete(c.waiting, string(message.ID))
			c.mu.Unlock()
			if answer != nil {
				answer <- message
			}
		}
	}
}

// lose drops the connection and what was learned through it, and ends each
// call that waits on it.
func (c *Caller) lose(wire *Wire) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.wire != wire {
		return
	}
	c.wire = nil
	c.providers = map[string]provider{}
	for id, answer := range c.waiting {
		close(answer)
		delete(c.waiting, id)
	}
}
