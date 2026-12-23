# oneclaude supports no Intel Mac, and CI runs on no Mac

Go can't load a Go plugin into a Go program on an Intel Mac, and Jordan doesn't want time spent on those Macs. oneclaude is built on a Mac, so its Mac tests run there before each push, CI tests Linux, and a release runs on the Mac.

Rejected: an Intel Mac that only uses a proxy on another machine, because nobody does. A Mac in CI, because every push waited for one and it repeated what already ran.
