import {
  clientFailureReason,
  mealHasRecipe,
  messageSentProperties,
  newChatProperties,
  requestIncludedPhoto,
  responseDurationMs,
  responseReceivedProperties,
  textLengthBucket,
} from "../mobile/conversation/analyticsEvents.ts";

const results: string[] = [];
function check(name: string, ok: boolean) {
  results.push(`${ok ? "pass" : "fail"} ${name}`);
  if (!ok) process.exitCode = 1;
}

check("empty text is none", textLengthBucket(0) === "none");
check("short text stays a bucket", textLengthBucket(11) === "short");
check("medium text stays a bucket", textLengthBucket(80) === "medium");
check("long text stays a bucket", textLengthBucket(400) === "long");

const breakfast = messageSentProperties({
  input: "chip",
  hasPhoto: false,
  photoCount: 0,
  textLength: "Breakfast".length,
  fromWelcome: false,
  chipLabel: "Breakfast",
});
check("known chip becomes an id", breakfast.chip === "breakfast");

const customChip = messageSentProperties({
  input: "chip",
  hasPhoto: false,
  photoCount: 0,
  textLength: 48,
  fromWelcome: false,
  chipLabel: "Make it a complete meal with extra poha",
});
check("freeform chip text is dropped", customChip.chip === undefined);
check(
  "chip properties do not keep the meal text",
  !JSON.stringify(customChip).toLowerCase().includes("poha"),
);

const photoMessage = messageSentProperties({
  input: "text",
  hasPhoto: true,
  photoCount: 2,
  textLength: 0,
  fromWelcome: true,
});
check("photo submission keeps a count", photoMessage.has_photo === true && photoMessage.photo_count === 2);
check("photo submission does not invent a caption", photoMessage.text_length === "none");

check("duration is capped", responseDurationMs(0, 500_000) === 180_000);
check("negative duration becomes zero", responseDurationMs(50, 10) === 0);
const received = responseReceivedProperties(1_000, 2_400, true, false);
check(
  "received properties are only timing and flags",
  JSON.stringify(received) ===
    JSON.stringify({ duration_ms: 1400, has_photo: true, has_recommendation: false }),
);

const limit = new Error("slow down");
limit.name = "ChatLimitError";
check("rate limit stays a reason code", clientFailureReason(limit) === "rate_limit");
check("unread photo stays a reason code", clientFailureReason(new Error("image read failed")) === "photo_read");
check("http failure stays a reason code", clientFailureReason(new Error("chat failed")) === "api_error");
check(
  "unknown errors do not keep the message",
  clientFailureReason(new Error("the user wrote poha")) === "network",
);

check(
  "only the latest user turn decides that photos were sent",
  requestIncludedPhoto([
    { role: "user", imageCount: 1 },
    { role: "assistant", imageCount: 0 },
    { role: "user", imageCount: 0 },
  ]) === false,
);
check(
  "an earlier photo still counts when it is the latest user turn",
  requestIncludedPhoto([
    { role: "user", imageCount: 2 },
    { role: "assistant", imageCount: 0 },
  ]) === true,
);

check("recipe presence needs ingredients and steps", mealHasRecipe({ recipe: { ingredients: ["rice"], steps: ["cook"] } }));
check("a title alone is not a recipe", mealHasRecipe({ recipe: { ingredients: [], steps: ["cook"] } }) === false);

check("new chat counts turns without transcripts", JSON.stringify(newChatProperties(3)) === JSON.stringify({ had_messages: true, turn_count: 3 }));
check("empty new chat is explicit", newChatProperties(0).had_messages === false);

console.log(results.join("\n"));
