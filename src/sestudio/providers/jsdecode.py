"""Execute an embed's own inline `src:` decoder instead of reimplementing it.

Vidzy (and fsvid.lol, via premium.py) obfuscate the real m3u8 URL behind an
inline `src:(function(s){…})("<base64>")` construct whose scheme rotates. Every
pattern-matching decoder is therefore reactive: it survives recombinations of
primitives it already knows and breaks the moment a genuinely new derivation
appears — a key that isn't linear in `i`, a second XOR pass, a reversal moved to
the other side of the XOR (which is exactly what broke the enumerator once).

Running the function instead removes the modelling problem entirely: any
arithmetic the embed invents works for free, because we are not describing the
transform, we are evaluating it.

Safety: the body is attacker-controlled, so it runs in a fresh context with no
host bindings, a wall-clock limit and a memory cap. That is sound here because
the construct is a pure string→string transform — it needs no DOM, no network
and no filesystem. Neither engine is a browser, so the browser globals the
decoders read (`atob`, and `location`/`document` for the domain-bound variants)
do not exist and are shimmed below; nothing else is injected. The `location`
shim is inert data — a hostname string the caller supplies — not a real
navigation object, so it grants the body no capability it did not already have.

Two engines are supported:

* MiniRacer (V8) — a large download, but its wheels are ABI-agnostic
  (`py3-none-<platform>`) and cover every platform we care about, so nothing
  needs a C compiler. This is what the package depends on.
* QuickJS — tiny, and still preferred when importable, but not depended on: its
  wheels are CPython-ABI-specific and stop at cp312, absent entirely for macOS
  arm64 / Linux aarch64 / musl, and unbuildable on Windows. Install it by hand
  to trade the 21MB of V8 for ~1MB.

Both enforce the same time and memory caps, so the safety argument above holds
either way. The engine is optional: with neither installed, callers fall back to
the pattern enumeration in vidzy.py rather than failing outright.
"""

from __future__ import annotations

import json
import logging
import threading

logger = logging.getLogger(__name__)

try:  # pragma: no cover - exercised by whichever branch the environment takes
    import quickjs
except ImportError:  # pragma: no cover
    quickjs = None  # type: ignore[assignment]

try:  # pragma: no cover - the Windows engine; absent where QuickJS builds
    from py_mini_racer import MiniRacer, init_mini_racer
except ImportError:  # pragma: no cover
    MiniRacer = None  # type: ignore[assignment,misc]

# V8 write-protects its memory with CPU keys that only the thread starting it and
# that thread's later children hold. Started by a worker on a first decode, it
# segfaults the whole server when an older worker decodes next. So it starts here,
# at import, on the main thread and before the workers.
if quickjs is None and MiniRacer is not None:
    try:
        init_mini_racer(ignore_duplicate_init=True)
    except Exception as exc:  # noqa: BLE001 - a broken engine costs the decodes only
        logger.warning("MiniRacer can't start (%s)", exc)
        MiniRacer = None  # type: ignore[assignment,misc]

ENGINE_AVAILABLE = quickjs is not None or MiniRacer is not None
# Named for diagnostics — which engine a machine ended up with is the first
# thing worth knowing when a decode works on one box and not another.
ENGINE_NAME = "quickjs" if quickjs is not None else "mini_racer" if MiniRacer else ""

# Generous enough for any decoder seen in the wild, small enough that a runaway
# or memory-bomb body dies instead of taking the server with it.
_MEMORY_LIMIT_BYTES = 32 * 1024 * 1024
_TIME_LIMIT_SECONDS = 2
_MAX_STACK_BYTES = 1024 * 1024

# Two threads creating the process's first V8 at once set up its memory pools
# twice, and V8 aborts the whole server; no `except` can catch that.
_mini_racer_lock = threading.Lock()

# Browser built-in the decoders rely on; QuickJS has no DOM globals.
_ATOB_SHIM = """
var atob=function(input){
  var chars="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var str=String(input),out="",bs=0,bc=0;
  for(var i=0;i<str.length;i++){
    var c=chars.indexOf(str.charAt(i));
    if(c===-1)continue;
    bs=(bs<<6)|c;bc+=6;
    if(bc>=8){bc-=8;out+=String.fromCharCode((bs>>bc)&255)}
  }
  return out};
"""


def _location_shim(hostname: str) -> str:
    """Inert stand-ins for the browser globals a domain-bound decoder reads.

    Newer embeds key the XOR on `location.hostname`, so a decoder run outside a
    browser silently decodes garbage — or, as first observed, dies on a
    ReferenceError. Supplying the hostname the embed was served from reproduces
    what the page itself would compute.
    """
    host = json.dumps(hostname)
    return (
        f"var location={{hostname:{host},host:{host},"
        f"href:'https://'+{host}+'/',origin:'https://'+{host},protocol:'https:'}};"
        f"var document={{domain:{host},referrer:''}};"
        "var window=this;window.location=location;window.document=document;"
    )


def _preamble(hostname: str) -> str:
    return f"{_ATOB_SHIM}\n{_location_shim(hostname)}\n"


def _run_quickjs(body: str, payload_b64: str, hostname: str) -> object:
    """Run the decoder in QuickJS, with the payload bound as a variable.

    Binding rather than interpolating means the payload cannot terminate a string
    literal and inject code of its own.
    """
    ctx = quickjs.Context()
    ctx.set_memory_limit(_MEMORY_LIMIT_BYTES)
    ctx.set_time_limit(_TIME_LIMIT_SECONDS)
    ctx.set_max_stack_size(_MAX_STACK_BYTES)
    ctx.eval(_preamble(hostname))
    ctx.set("__payload", payload_b64)
    return ctx.eval(f"(function(s){{{body}}})(__payload)")


def _new_mini_racer() -> MiniRacer:
    """To use in a ``with``: one that ran out of time and is left open keeps its
    thread, and the process waits for it forever when it exits."""
    with _mini_racer_lock:
        return MiniRacer()


def _run_mini_racer(body: str, payload_b64: str, hostname: str) -> object:
    """Run the decoder in MiniRacer, with the payload as a JSON literal.

    MiniRacer has no variable-binding call, so the payload has to travel inside
    the source. `json.dumps` is the safe way to do that: it escapes quotes and
    backslashes, and its default ensure_ascii also escapes U+2028/U+2029, which
    are legal in JSON strings but terminate a line in JavaScript.
    """
    with _new_mini_racer() as ctx:
        return ctx.eval(
            f"{_preamble(hostname)}(function(s){{{body}}})({json.dumps(payload_b64)})",
            timeout_sec=_TIME_LIMIT_SECONDS,
            max_memory=_MEMORY_LIMIT_BYTES,
        )


def call_script_function(
    script: str, function: str, args: list[object], hostname: str = ""
) -> str | None:
    """Load a whole site script, then return ``function(*args)``.

    For sites whose request signer is a global defined by one of their own
    scripts (kisskh's ``common.js``). Same sandbox and caps as the inline
    decoders; *function* must be a bare identifier and *args* travel as a JSON
    literal, so neither can inject code. Returns None on any failure.
    """
    if not function.isidentifier():
        return None
    call = f"{function}.apply(null,{json.dumps(args)})"
    try:
        if quickjs is not None:
            ctx = quickjs.Context()
            ctx.set_memory_limit(_MEMORY_LIMIT_BYTES)
            ctx.set_time_limit(_TIME_LIMIT_SECONDS)
            ctx.set_max_stack_size(_MAX_STACK_BYTES)
            ctx.eval(_preamble(hostname))
            ctx.eval(script)
            result = ctx.eval(call)
        elif MiniRacer is not None:
            limits = {
                "timeout_sec": _TIME_LIMIT_SECONDS,
                "max_memory": _MEMORY_LIMIT_BYTES,
            }
            with _new_mini_racer() as ctx:
                ctx.eval(_preamble(hostname), **limits)
                ctx.eval(script, **limits)
                result = ctx.eval(call, **limits)
        else:
            return None
    except Exception as exc:  # noqa: BLE001 - any engine failure reads as "no result"
        logger.debug("Script function %s failed in %s: %s", function, ENGINE_NAME, exc)
        return None
    return result if isinstance(result, str) else None


def run_inline_decoder(body: str, payload_b64: str, hostname: str = "") -> str | None:
    """Evaluate `(function(s){<body>})("<payload_b64>")` and return its result.

    *hostname* is the host the embed was served from; domain-bound decoders mix
    it into the key, and a wrong or empty value decodes to garbage rather than
    failing loudly, so pass the real one.

    Returns None — never raises — when no engine is installed or the body fails
    to run, so the caller can fall back to pattern matching.
    """
    if quickjs is not None:
        runner = _run_quickjs
    elif MiniRacer is not None:
        runner = _run_mini_racer
    else:
        return None

    try:
        result = runner(body, payload_b64, hostname)
    except Exception as exc:  # noqa: BLE001 - any engine failure is a fallback
        logger.debug("Inline decoder failed to execute in %s: %s", ENGINE_NAME, exc)
        return None

    if not isinstance(result, str):
        logger.debug("Inline decoder returned %s, not a string", type(result).__name__)
        return None
    return result
