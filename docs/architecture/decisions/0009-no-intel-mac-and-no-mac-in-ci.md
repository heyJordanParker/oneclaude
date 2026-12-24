# oneclaude supports no Intel Mac, and CI runs on no Mac

Go can't load a Go plugin into a Go program on an Intel Mac, so support would need a second way to run the plugin, built and tested for that Mac alone. oneclaude is built on a Mac, so its Mac tests run there before each push, CI tests Linux, and a release runs on the Mac.

Rejected: an Intel Mac that only uses a proxy on another machine, because nobody does. A Mac in CI, because every push would wait for one, and it would repeat the tests that already ran.
