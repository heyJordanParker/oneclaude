# A conversation runs where most of its prompt is cached, and never changes provider

Each account has its own cache, and a prompt an account has not cached is paid for at full price. So each request goes to the account that cached the longest start of its messages, while that account has room. The system prompt and tools alone never count, because every session shares them and would pile onto one account. A conversation stays on its account on a tie, and until it was idle for an hour when no account cached its messages. It never moves between Claude and Codex.

Rejected: a conversation that keeps its account whatever its prompt is, because sessions that share a prompt then write it once on each account. Rejected: the best account by quota for each request, because each move sends the whole prompt again.
