---
"@jeremie/chat-pi": patch
---

Add an application-owned request-scope hook around the native Pi prompt lifecycle so AsyncLocalStorage, tracing, and tenant context propagate into tool callbacks without coupling the runtime adapter to a product.
