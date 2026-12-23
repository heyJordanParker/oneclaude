# A new subagent is refused when every account is at its limit

Too many agents of one model on one account make Anthropic throttle it. Each plan has one limit per model, shared by every account on that plan, and a person can change each limit. When every account is at its limit, oneclaude refuses the new subagent and tells the agent that started it when to try again. The agents a person talks to always run.

Rejected: a queue in which new subagents wait, because it is more complicated than a refusal. Rejected: a limit learned for each account alone, because accounts on the same plan have the same limits.
