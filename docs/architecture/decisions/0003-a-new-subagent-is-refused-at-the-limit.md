# A new subagent is refused when every account is at its limit

Too many agents of one model on one account make Anthropic throttle it. Each plan has one limit per model, shared by every account on that plan, and a person can change each limit. When every account is at its limit, oneclaude refuses the new subagent and tells the agent that started it when to try again. The agents a person talks to always run. An agent takes a place from its request until Claude ends its turn, tools included, because a finished one sends Anthropic nothing. A request that offers no tools is a question, and takes no place.

Rejected: a queue in which new subagents wait, because it is more complicated than a refusal. Rejected: counting every agent seen in the last minutes, because short runs then fill accounts that have room. Rejected: a limit learned for each account alone, because accounts on the same plan have the same limits.
