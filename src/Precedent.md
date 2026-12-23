# Precedent

The oneclaude mod's filters copy Envoy: [external processing](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/ext_proc_filter) runs them, and [xDS](https://www.envoyproxy.io/docs/envoy/latest/api-docs/xds_protocol) hands them to the proxy.

| Envoy | oneclaude |
| --- | --- |
| the control plane's wanted config | `saved` |
| a discovery response | the session record the mod posts |
| ACK: the proxy took it | the proxy answers 200, and `taken` is what that record held |
| NACK with its error, and the last accepted config stays | the proxy answers 400, the refused filter goes back to its `taken` form, and `addFilter` rejects |
| Client Status Discovery Service: what the proxy last accepted | `oneclaude/Filters` |

- Deviation: the mod pushes the record and the proxy never asks for it <- the proxy cannot reach a session on another computer.
- Deviation: no version and no nonce <- xDS needs them because many responses share one stream. Here each record is its own HTTP request, a session has one under way at a time, and its answer belongs to it.
