// node:vm для браузера: cars.js сайта выполняется с отдельным объектом window.
export function runInNewContext(code, context = {}) {
  context.window ||= {};
  new Function("window", code).call(context.window, context.window);
  return context;
}

export default { runInNewContext };
