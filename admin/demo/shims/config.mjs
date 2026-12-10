// Настройки панели в демо: виртуальные папки в памяти браузера вместо admin/data.
export const ROOT = "/repo";
export const DATA = "/data";

export const randomAdminPath = () => "/panel-demo/";

export const config = {
  adminPath: "/panel-demo/",
  host: "demo",
  port: 0,
  siteUrl: "",
  siteRoot: "/data/site",
  siteSource: "/repo/taksimaniya-demo",
  buildCommand: "",
  serveSite: false,
  secureCookies: false,
  trustProxy: false,
  noAuth: false,
  demo: true,
  paths: {
    db: "/data/admin.db",
    uploads: "/data/uploads",
    base: "/data/base",
    build: "/data/build",
    exportDir: "/data/export",
    nginx: "/data/nginx-admin.conf"
  }
};

export function saveConfig() {}
