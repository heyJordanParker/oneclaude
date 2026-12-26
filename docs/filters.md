# Filters

Every Claude Code request from every session that uses the proxy goes through oneclaude. A filter lets another mod rewrite, answer, or watch the requests of a session it chose, and their successful responses. It works the way Envoy's external processing filter does: oneclaude sends the filter each request, then each event of the response, and applies its answers.

A filter is a program your mod runs. oneclaude runs nothing itself, and reaches your program in one of two ways: as the program that provides a cmod interface, on any device cmod reaches, or at an address on the machine the proxy runs on.

## Add a filter

List oneclaude as a dependency in your mod's `.claude-plugin/plugin.json`:

```json
"dependencies": [{ "name": "cmod", "version": ">=4.3.2" }, { "name": "oneclaude", "version": ">=0.14.0" }]
```

Provide an interface from your mod's program, with a `request` method, and a `response` method when it reads responses:

```ts
await connect()
provide('memory/Filter', {
  request: async ({ request }, metadata) => ({ body: rewritten(request.body, metadata) }),
  response: async ({ response }, metadata) => remember(response.body, metadata),
})
```

Then add that interface in the session it should filter:

```ts
await mod.dependencies.oneclaude.addFilter({
  name: 'memory',
  interface: 'memory/Filter',
  metadata: { history: 'main' },
  responses: true,
  timeoutSeconds: 120,
})
```

- `name` is your mod's name, which oneclaude's log uses when the filter fails.
- `interface` is the cmod interface your program provides. oneclaude calls the program that provides it on the proxy's machine, and asks your other devices only when none there does. Exactly one program may provide it there, or on your other devices.
- `metadata` is an object of your own that each call gets as its second argument, unchanged.
- `url`, in place of `interface`, is your program's address on the proxy's machine: `http://127.0.0.1:<port>/…`, `http://localhost:<port>/…`, or `unix:<socket path>`. The proxy refuses any other address, so no request leaves its machine for a filter, and `addFilter` rejects with the reason.
- `responses: true` also sends the filter each successful response. It is off by default.
- `timeoutSeconds` is how long oneclaude waits for each answer: 2 by default, up to 120. With an `interface`, it includes the time your program or cmod is down, such as during a restart. When either stops before your program answered a request, oneclaude calls `request` again, so your program can get one request twice, with the same `id`. Once your program is down for `timeoutSeconds`, the next requests don't wait for it until it answers again.
- `failOpen: true` sends the traffic on unchanged when your program doesn't answer in time, can't be reached, or answers with an error or a redirect, and skips your program for the rest of that response. By default a failure answers Claude Code with a 503 error it retries, and ends a response in progress with an error event.
- `observabilityMode: true`, for a filter with a `url`, sends your program each request and response event in order, without waiting for it, and ignores its answers. When your program fails, oneclaude skips it for the rest of that response.

`removeFilter({ name })` takes the filter out of the session.

oneclaude saves the filter with the session as the call begins, and brings it to the proxy by itself from then on, also after Claude Code quits or oneclaude restarts. When the proxy refuses the filter, `addFilter` rejects with the reason, the filter goes back to the form the proxy last took or leaves the session, and every other mod's filter stays. The same call made while the first is on its way answers with the first.

## See which filters the proxy has

`addFilter` also answers when the proxy gave no answer, and a call can pass cmod's 30 seconds while a session starts. `oneclaude/Filters` tells the two apart, in the session it is asked in:

```ts
const [filters] = await providers('oneclaude/Filters')
const { saved, taken } = await filters.state()
filters.onChange(async () => draw(await filters.state()))
```

- `saved` lists the filters oneclaude keeps for the session and brings to the proxy. When yours is missing after a failed `addFilter`, call it again.
- `taken` lists the filters in the last record of the session the proxy took. It doesn't say that the proxy answers now. A session that `/clear`, `/resume`, or a fork starts has none until the proxy takes its own record.
- `Change` comes each time either list changes.

`oneclaude/Filters` needs oneclaude 0.15.1.

### Run an interface filter on the proxy's machine

Claude Code waits for your program on every request. From a proxy on a server, a 400 KB request took 8 ms at the median to a program on that server, and 268 ms to one on a Mac cmod reaches through anyhost.

oneclaude sends the proxy the session's filters with its management key ([Installation](installation.md#3-adding-oneclaude)). A filter added while the proxy doesn't answer reaches it with the next status the proxy answers, and `addFilter` doesn't wait for that.

## Which traffic a filter sees

A filter covers only the session that added it, and its subagents, which share the session's id. A mod that adds its filter in `setup` covers every session, because cmod starts each mod in every session. A request from no session that added a filter, such as your program's own model calls, passes every filter.

A filter lasts as long as its session: it outlasts a restart of oneclaude, a reload of the session's mods, and a resume. The proxy runs it only while your mod runs in that session, so a mod that is turned off or uninstalled leaves no filter behind. Add your filter again each time your mod starts, so a change to it reaches the proxy. Adding a filter again under its name replaces it in place, and costs nothing when nothing changed.

Requests go through a session's filters in the order its mods added them, and each filter sees what the one before it changed. Responses go through them in reverse, so the first filter to change a request is the last to change its response. oneclaude picks the account after the last filter.

A filter sees only successful responses. An error from Anthropic reaches Claude Code as Anthropic sent it, because the proxy writes errors without calling any plugin.

## Answer a request

oneclaude calls your interface's `request` method with each request, or posts it to your address as JSON, every endpoint Claude Code calls included:

```json
{
  "request": {
    "id": "…",
    "path": "/v1/messages",
    "headers": { "x-claude-code-session-id": "…", "anthropic-version": "2023-06-01" },
    "body": { "model": "claude-opus-5-5", "stream": true, "system": "…", "messages": [] }
  }
}
```

`id` stays the same across the proxy's own retries, and its response carries it. `path` is the endpoint, such as `/v1/messages` or `/v1/messages/count_tokens`. `headers` are Claude Code's, with lowercase names, without the key Claude Code sends the proxy.

Answer `{}` or nothing to send the request on as it is. Change it with `body`, the body to send instead, and `headers`, which sets each header you name and removes each one you set to `null`:

```json
{ "headers": { "anthropic-beta": "context-1m-2025-08-07", "x-trace": null }, "body": { "model": "claude-opus-5-5", "messages": [] } }
```

A filter can't set the credentials, `host`, `content-length`, `transfer-encoding`, or `connection`.

Or answer the request yourself, and Anthropic is never called:

```json
{ "immediateResponse": { "status": 403, "body": { "type": "error", "error": { "type": "permission_error", "message": "…" } } } }
```

For a streamed request, a successful `body` is the list of events Claude Code reads, in order. An error, or the answer to a request that isn't streamed, is one JSON body. A successful answer goes back through the filters before yours that asked for responses.

## Keep requests on one account's cache

oneclaude sends each request to the account that cached the longest start of its messages, while that account has room, and keeps a session where it is when its own account cached as much. A filter that makes several sessions share text, such as one conversation for every session, can name that text with a header, so sessions that start in the same second, before any account has cached it, start on one account too:

```json
{ "headers": { "x-oneclaude-cache-key": "memory-4f2a" } }
```

oneclaude starts each new session with the same value on the account that holds it, while that account has room for another agent, and otherwise on the account the shares pick, which then holds the value. Each session still counts as its own agent toward the account's limit. The value only places a session's start: later, the session moves when another account with room cached more of its messages. oneclaude removes the header before Anthropic sees it.

## Read a response through an interface

With `responses: true`, oneclaude calls your interface's `response` method once, after a response ends:

```json
{ "response": { "id": "…", "body": [{ "type": "message_start" }, { "type": "message_stop" }], "endOfStream": true } }
```

`id` is the request's. `body` is the list of events Claude Code read, or the one JSON body of a response that wasn't streamed. oneclaude doesn't wait for the call and ignores its answer, so the next request can reach your program first. A response Claude Code cancels is never sent.

## Answer a response at an address

With `responses: true` and a `url`, oneclaude posts each event of a streamed response before Claude Code reads it, and a response that wasn't streamed once, whole:

```json
{ "response": { "id": "…", "body": { "type": "content_block_delta", "index": 0, "delta": { "type": "text_delta", "text": "Hi" } }, "endOfStream": false } }
```

`id` is the request's. `endOfStream` is true on the last event, `message_stop` or `error`, and on a whole response.

Answer `{}` or nothing to pass it on, `{ "body": … }` with the event, or the whole body, Claude Code reads in its place, or `{ "clearBody": true }` to drop a streamed event.

## When a filter fails

The log says when a filter fails, once per filter until 10 minutes pass without a failure, such as `The memory filter didn't answer in 120 seconds, so oneclaude held the request back for Claude Code to retry.`
