import { chatLimitFromPayload, chatLimitMessage } from "../mobile/conversation/rateLimit.ts";

const results: string[] = [];
function check(name: string, ok: boolean) {
  results.push(`${ok ? "pass" : "fail"} ${name}`);
  if (!ok) process.exitCode = 1;
}

check(
  "hourly device message uses the remaining time",
  chatLimitMessage({ scope: "device", window: "hourly", retryAfterSeconds: 90 }) ===
    "You've reached your hourly message limit. You can chat with me again in 2 minutes.",
);
check(
  "daily device message uses the rolling remaining time",
  chatLimitMessage({ scope: "device", window: "daily", retryAfterSeconds: 82400 }) ===
    "You've reached your daily message limit. You can chat with me again in 22 hours 54 minutes.",
);
check(
  "ip limit is a temporary availability message",
  chatLimitMessage({ scope: "ip", window: "hourly", retryAfterSeconds: 3585 }) ===
    "Lumo is temporarily unavailable. You can try again in 1 hour.",
);
check(
  "global limit is a temporary availability message",
  chatLimitMessage({ scope: "global", window: "daily", retryAfterSeconds: 5400 }) ===
    "Lumo is temporarily unavailable. You can try again in 1 hour 30 minutes.",
);
check(
  "payload reset time is accepted",
  chatLimitFromPayload({ scope: "device", window: "hourly", retry_after_seconds: 3570 })
    ?.retryAfterSeconds === 3570,
);
check("a missing reset time is not invented", chatLimitFromPayload({ scope: "device", window: "hourly" }) === null);

console.log(results.join("\n"));
