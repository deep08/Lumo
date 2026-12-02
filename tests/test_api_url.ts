import { devApiHostname, resolveApiBaseUrl } from "../mobile/conversation/apiUrl.ts";

const results: string[] = [];
function check(name: string, ok: boolean) {
  results.push(`${ok ? "pass" : "fail"} ${name}`);
  if (!ok) process.exitCode = 1;
}

check(
  "dev_metro_http",
  resolveApiBaseUrl({ envUrl: null, metroHost: "192.168.1.8", isDev: true }) ===
    "http://192.168.1.8:5001",
);
check(
  "dev_localhost_fallback",
  resolveApiBaseUrl({ envUrl: "", metroHost: null, isDev: true }) === "http://127.0.0.1:5001",
);
check("web_lan_page_host", devApiHostname(null, "192.168.1.7") === "192.168.1.7");
check("web_localhost_page_has_no_lan_host", devApiHostname("localhost", "127.0.0.1") === null);
check(
  "web_lan_page_beats_loopback_bundle",
  devApiHostname("localhost", "192.168.1.7") === "192.168.1.7",
);
check("native_metro_lan_host", devApiHostname("192.168.1.7", null) === "192.168.1.7");
check(
  "web_lan_api",
  resolveApiBaseUrl({
    envUrl: null,
    metroHost: devApiHostname(null, "192.168.1.7"),
    isDev: true,
  }) === "http://192.168.1.7:5001",
);
check(
  "dev_allows_http_env",
  resolveApiBaseUrl({ envUrl: "http://192.168.1.8:5001/", metroHost: null, isDev: true }) ===
    "http://192.168.1.8:5001",
);
check(
  "prod_https_env",
  resolveApiBaseUrl({ envUrl: "https://api.example.com/", metroHost: "192.168.1.8", isDev: false }) ===
    "https://api.example.com",
);

let prodHttpRejected = false;
try {
  resolveApiBaseUrl({ envUrl: "http://192.168.1.8:5001", metroHost: null, isDev: false });
} catch (error) {
  prodHttpRejected = error instanceof Error && error.message === "production API URL must use HTTPS";
}
check("prod_rejects_http_env", prodHttpRejected);

let prodMissingRejected = false;
try {
  resolveApiBaseUrl({ envUrl: "", metroHost: "192.168.1.8", isDev: false });
} catch (error) {
  prodMissingRejected =
    error instanceof Error && error.message === "EXPO_PUBLIC_API_URL must be an https URL";
}
check("prod_rejects_metro_fallback", prodMissingRejected);

console.log(results.join("\n"));
