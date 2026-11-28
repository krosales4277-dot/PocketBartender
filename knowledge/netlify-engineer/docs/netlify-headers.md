# Netlify custom headers

Source: https://docs.netlify.com/manage/routing/headers/ (read 2026-11-28).

* `_headers` file in the **publish directory**: a path line, then indented `Name: value` lines; `#` starts a comment; header names are case-insensitive.
* Or `netlify.toml`: `[[headers]]` with `for = "/path"` and `[headers.values]`.
* `*` wildcards anywhere in a path segment; `:placeholders` only at the start of a segment; not both in one segment.
* **"Custom headers apply only to files Netlify serves from our own backing store. They will not be applied to content handled by a function or edge function, or when proxying content."** → every function must set its own `Content-Type`, `Cache-Control`, `X-Content-Type-Options` (and anything else it needs).
* Headers are global for all builds (not per deploy context by default).
* Ignored names: `Accept-Ranges`, `Age`, `Allow`, `Alt-Svc`, `Connection`, `Content-Encoding`, `Content-Length`, `Content-Range`, `Date`, `Location`, `Server`, **`Set-Cookie`**, `Trailer`, `Transfer-Encoding`, `Upgrade` (cookies are set by functions anyway).
