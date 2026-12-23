/**
 * Минималистичный роутер: шаблоны вида '/api/businesses/:id', методы GET/POST/PUT/DELETE.
 */
export class Router {
  #routes = [];

  add(method, pattern, ...handlers) {
    const keys = [];
    const regex = new RegExp(
      '^' +
        pattern
          .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
          .replace(/:(\w+)/g, (_, key) => {
            keys.push(key);
            return '([^/]+)';
          }) +
        '/?$',
    );
    this.#routes.push({ method, regex, keys, handlers });
    return this;
  }

  get(p, ...h) { return this.add('GET', p, ...h); }
  post(p, ...h) { return this.add('POST', p, ...h); }
  put(p, ...h) { return this.add('PUT', p, ...h); }
  delete(p, ...h) { return this.add('DELETE', p, ...h); }

  /** Возвращает { handlers, params } или { methodNotAllowed: true } или null. */
  match(method, pathname) {
    let pathMatched = false;
    for (const route of this.#routes) {
      const m = route.regex.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params = {};
      route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { handlers: route.handlers, params };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  }
}
