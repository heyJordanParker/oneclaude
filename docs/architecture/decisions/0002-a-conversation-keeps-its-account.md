# A conversation keeps its account until its cache expired, and never changes provider

A conversation that moves to another account sends its whole context again, at full price. So it moves only after it was idle for an hour, when its cache is gone anyway. It never moves between Claude and Codex.

Rejected: choosing the best account anew for each request.
