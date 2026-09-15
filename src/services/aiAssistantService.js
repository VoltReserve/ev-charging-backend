import mongoose from "mongoose";
import OpenAI from "openai";
import {
  ALLOWED_COLLECTIONS,
  ALLOWED_OPERATIONS,
  DATABASE_SCHEMA,
} from "../config/aiSchema.js";

const MAX_FIND_LIMIT = 50;
const MAX_AGGREGATE_LIMIT = 50;
const FORBIDDEN_KEYS = new Set([
  "$where",
  "$function",
  "$accumulator",
  "$out",
  "$merge",
  "mapReduce",
  "password",
]);

export class AssistantError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.status = status;
  }
}

const getModel = () =>
  process.env.OPENAI_MODEL || "google/gemma-4-31b-it:free";

const getOpenAI = () => {
  if (!process.env.OPENAI_API_KEY) {
    throw new AssistantError("OPENAI_API_KEY is not configured", 503);
  }

  const options = {
    apiKey: process.env.OPENAI_API_KEY,
  };

  if (process.env.OPENAI_BASE_URL) {
    options.baseURL = process.env.OPENAI_BASE_URL;
  }

  if (process.env.OPENAI_BASE_URL?.includes("openrouter.ai")) {
    options.defaultHeaders = {
      "HTTP-Referer":
        process.env.OPENROUTER_SITE_URL ||
        process.env.CLIENT_URL ||
        process.env.API_URL ||
        "http://localhost:7000",
      "X-Title": process.env.OPENROUTER_APP_NAME || "VoltReserve Admin Assistant",
    };
  }

  return new OpenAI(options);
};

const callChat = async (payload) => {
  const openai = getOpenAI();

  try {
    return await openai.chat.completions.create({
      ...payload,
      model: payload.model || getModel(),
      max_tokens: payload.max_tokens || 400,
    });
  } catch (error) {
    const status = error.status || error.statusCode;
    const raw = error.message || "AI provider error";

    if (status === 429 || String(raw).includes("429")) {
      throw new AssistantError(
        "OpenRouter rate limit reached. Wait 1-2 minutes and try again.",
        429
      );
    }

    throw new AssistantError(raw, status && status >= 400 ? status : 500);
  }
};

const getMessageText = (completion) => {
  const message = completion?.choices?.[0]?.message;
  if (!message) return "";

  const candidates = [
    message.content,
    message.reasoning,
    message.reasoning_content,
    typeof message.content === "string" ? message.content : null,
  ];

  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (Array.isArray(value)) {
      const joined = value
        .map((part) => (typeof part === "string" ? part : part?.text || ""))
        .join("")
        .trim();
      if (joined) return joined;
    }
  }

  return "";
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];

const getTimeGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
};

const getQuickChatReply = (question, { isFirstMessage = false } = {}) => {
  const text = question.trim().toLowerCase().replace(/[!?.]+$/g, "").trim();

  const isGreeting =
    /^(hi|hello|hey|hii+|helo|hola|yo|hai|good morning|good afternoon|good evening|gm|morning|evening)(\s+.*)?$/.test(
      text
    ) ||
    /^(hi|hello|hey|hii+)\s+(there|volty|admin)?$/.test(text);

  if (isGreeting) {
    const timePart = getTimeGreeting();
    if (isFirstMessage) {
      return pick([
        `${timePart}! I'm Volty, your VoltReserve admin assistant. How can I help you today?`,
        `Hi there! I'm Volty. Ask me anything about bookings, stations, chargers, or users.`,
        `Hello! Great to see you. I'm Volty — ready to help with your EV charging data.`,
      ]);
    }
    return pick([
      `${timePart}! How can I help?`,
      `Hey! What would you like to check?`,
      `Hi again! Happy to help — bookings, stations, chargers, or users?`,
      `Hello! What can I look up for you?`,
    ]);
  }

  if (
    /^(thanks|thank you|thankyou|thx|ty|ok|okay|cool|great|nice|perfect|awesome|got it)(\s+.*)?$/.test(
      text
    )
  ) {
    return pick([
      "You're welcome! Anything else I can help with?",
      "Happy to help! Just ask if you need more.",
      "Anytime! I'm here whenever you need insights.",
      "Glad that helped. Feel free to ask another question.",
    ]);
  }

  if (/^(bye|goodbye|see you|see ya|take care|later)(\s+.*)?$/.test(text)) {
    return pick([
      "Take care! Come back anytime you need help.",
      "Goodbye! Have a great day.",
      "See you later — Volty is here whenever you need me.",
    ]);
  }

  if (
    /^(who are you|what are you|what can you do|help|how can you help|what do you do)(\s+.*)?$/.test(
      text
    )
  ) {
    return (
      "I'm Volty, your friendly VoltReserve admin assistant. " +
      "I can answer questions about bookings, stations, chargers, and users using live data. " +
      'Try asking things like "How many users are registered?" or "Which station has the most bookings?"'
    );
  }

  if (/^(how are you|how's it going|how r you|whats up|what's up)(\s+.*)?$/.test(text)) {
    return pick([
      "I'm doing great, thanks for asking! Ready to dig into your charging data — what do you need?",
      "All good here! How can I help you today?",
      "Doing well! Want me to check bookings, stations, or users for you?",
    ]);
  }

  return null;
};

const DETAIL_PROJECTIONS = {
  users: {
    fullName: 1,
    mobile: 1,
    carModel: 1,
    registrationNumber: 1,
    isVerified: 1,
    createdAt: 1,
  },
  stations: {
    stationName: 1,
    status: 1,
    createdAt: 1,
  },
  chargers: {
    chargerCode: 1,
    chargerType: 1,
    powerRating: 1,
    slotDuration: 1,
    status: 1,
    stationId: 1,
    createdAt: 1,
  },
  bookings: {
    bookingId: 1,
    bookingDate: 1,
    startTime: 1,
    endTime: 1,
    totalMinutes: 1,
    status: 1,
    userId: 1,
    stationId: 1,
    chargerId: 1,
    createdAt: 1,
  },
  admins: {
    name: 1,
    email: 1,
    role: 1,
    createdAt: 1,
    password: 0,
  },
};

const isCountQuestion = (text) =>
  /(how many|number of|\bcount\b)/.test(text) ||
  /\btotal\b.+\b(users?|admins?|bookings?|stations?|chargers?)\b/.test(text) ||
  /\b(users?|admins?|bookings?|stations?|chargers?)\b.+\b(are there|do we have)\b/.test(
    text
  );

const isDetailsFollowUp = (text) =>
  /^(give|show|get|provide|fetch|tell me)?\s*(me\s+)?(the\s+)?(complete|full|all|more)?\s*(details?|info|information|list|data)\s*(please)?$/.test(
    text
  ) ||
  /^(details?|complete details?|full details?|show (them|more|all)|list (them|all)|more details?|all details?)$/.test(
    text
  );

const isOverviewQuestion = (text) =>
  /\b(overview|dashboard|summary|system status|overall stats?|key metrics)\b/.test(
    text
  );

const detectCollectionInText = (text) => {
  if (/\badmins?\b/.test(text)) return "admins";
  if (/\bbookings?\b/.test(text)) return "bookings";
  if (/\bstations?\b/.test(text)) return "stations";
  if (/\bchargers?\b/.test(text)) return "chargers";
  if (/\busers?\b|registered/.test(text)) return "users";
  return null;
};

const buildCountPlan = (collection, filter = {}) => ({
  mode: "query",
  operation: {
    collection,
    operation: "countDocuments",
    filter,
  },
});

const buildFindPlan = (collection, filter = {}) => ({
  mode: "query",
  operation: {
    collection,
    operation: "find",
    filter,
    projection: DETAIL_PROJECTIONS[collection] || {},
    options: {
      limit: MAX_FIND_LIMIT,
      sort: { createdAt: -1 },
    },
  },
});

const buildBookingDetailsPlan = (filter = {}) => ({
  mode: "query",
  operation: {
    collection: "bookings",
    operation: "aggregate",
    pipeline: [
      { $match: filter },
      { $sort: { startTime: 1 } },
      { $limit: MAX_FIND_LIMIT },
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "user",
        },
      },
      {
        $lookup: {
          from: "stations",
          localField: "stationId",
          foreignField: "_id",
          as: "station",
        },
      },
      {
        $lookup: {
          from: "chargers",
          localField: "chargerId",
          foreignField: "_id",
          as: "charger",
        },
      },
      { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
      { $unwind: { path: "$station", preserveNullAndEmptyArrays: true } },
      { $unwind: { path: "$charger", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          bookingId: 1,
          user: { $ifNull: ["$user.fullName", "Unknown user"] },
          mobile: { $ifNull: ["$user.mobile", "—"] },
          station: { $ifNull: ["$station.stationName", "Unknown station"] },
          charger: { $ifNull: ["$charger.chargerCode", "Unknown charger"] },
          chargerType: { $ifNull: ["$charger.chargerType", "—"] },
          bookingDate: 1,
          startTime: 1,
          endTime: 1,
          totalMinutes: 1,
          status: 1,
        },
      },
    ],
  },
});

const buildChargerDetailsPlan = (filter = {}) => ({
  mode: "query",
  operation: {
    collection: "chargers",
    operation: "aggregate",
    pipeline: [
      { $match: filter },
      { $sort: { createdAt: -1 } },
      { $limit: MAX_FIND_LIMIT },
      {
        $lookup: {
          from: "stations",
          localField: "stationId",
          foreignField: "_id",
          as: "station",
        },
      },
      { $unwind: { path: "$station", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          chargerCode: 1,
          chargerType: 1,
          powerRating: 1,
          slotDuration: 1,
          status: 1,
          station: { $ifNull: ["$station.stationName", "Unknown station"] },
        },
      },
    ],
  },
});

const buildDetailsPlan = (collection, filter = {}) => {
  if (collection === "bookings") return buildBookingDetailsPlan(filter);
  if (collection === "chargers") return buildChargerDetailsPlan(filter);
  return buildFindPlan(collection, filter);
};

const buildBusiestStationPlan = () => ({
  mode: "query",
  operation: {
    collection: "bookings",
    operation: "aggregate",
    pipeline: [
      { $group: { _id: "$stationId", bookings: { $sum: 1 } } },
      { $sort: { bookings: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: "stations",
          localField: "_id",
          foreignField: "_id",
          as: "station",
        },
      },
      { $unwind: "$station" },
      {
        $project: {
          _id: 0,
          station: "$station.stationName",
          bookings: 1,
        },
      },
    ],
  },
});

const wantsListLike = (text) =>
  /(list|show|get|give|display|fetch|provide|details?|info)\b/.test(text);

const statusFilterFromText = (collection, text) => {
  if (collection === "bookings") {
    if (/cancel/.test(text)) return { status: "Cancelled" };
    if (/\bactive\b/.test(text)) return { status: "Active" };
    if (/upcoming/.test(text)) return { status: "Upcoming" };
    if (/completed|complete\b/.test(text)) return { status: "Completed" };
  }

  if (collection === "chargers") {
    if (/maintenance/.test(text)) return { status: "Maintenance" };
    if (/available/.test(text)) return { status: "Available" };
    if (/\bbusy\b/.test(text)) return { status: "Busy" };
    if (/not working|offline|broken/.test(text)) return { status: "Not Working" };
    if (/\bac\b/.test(text)) return { chargerType: "AC" };
    if (/\bdc\b/.test(text)) return { chargerType: "DC" };
  }

  if (collection === "stations") {
    if (/inactive/.test(text)) return { status: "Inactive" };
    if (/\bactive\b/.test(text)) return { status: "Active" };
  }

  if (collection === "users") {
    if (/verified/.test(text) && !/unverified|not verified/.test(text)) {
      return { isVerified: true };
    }
    if (/unverified|not verified/.test(text)) return { isVerified: false };
  }

  return {};
};

const matchDirectQuery = (question, { lastCollection = null } = {}) => {
  const text = question.trim().toLowerCase().replace(/[!?.]+$/g, "").trim();
  const countMode = isCountQuestion(text);
  const mentioned = detectCollectionInText(text);

  if (isOverviewQuestion(text)) {
    return { mode: "overview" };
  }

  // Follow-ups like "give the complete details" after a count question
  if (isDetailsFollowUp(text) && lastCollection && ALLOWED_COLLECTIONS.includes(lastCollection)) {
    return buildDetailsPlan(lastCollection);
  }

  if (/most (bookings|popular|used).*station|station.*(most|busiest|popular)/.test(text)) {
    return buildBusiestStationPlan();
  }

  // Explicit list/detail requests (not counts)
  if (!countMode) {
    const wantsDetails =
      /(list|show|get|give|display|fetch|provide|complete|full|all|details?|info|need)\b/.test(
        text
      );

    if (wantsDetails && mentioned) {
      return buildDetailsPlan(mentioned, statusFilterFromText(mentioned, text));
    }
  }

  // Any "how many / count / are there" + collection → count (covers admins, users, etc.)
  if (countMode && mentioned) {
    return buildCountPlan(mentioned, statusFilterFromText(mentioned, text));
  }

  // Count-style without "how many" wording but clear intent
  if (mentioned && /\b(total|registered)\b/.test(text) && !wantsListLike(text)) {
    return buildCountPlan(mentioned, statusFilterFromText(mentioned, text));
  }

  // Maintenance chargers without requiring "how many"
  if (/chargers?.*(maintenance|under maintenance)|maintenance.*chargers?/.test(text)) {
    if (countMode || !/(list|show|details)/.test(text)) {
      return buildCountPlan("chargers", { status: "Maintenance" });
    }
  }

  return null;
};

/** Broader keyword fallback when OpenRouter is unavailable */
const matchHeuristicQuery = (question, { lastCollection = null } = {}) => {
  const direct = matchDirectQuery(question, { lastCollection });
  if (direct) return direct;

  const text = question.trim().toLowerCase().replace(/[!?.]+$/g, "").trim();
  const mentioned = detectCollectionInText(text) || lastCollection;

  if (!mentioned || !ALLOWED_COLLECTIONS.includes(mentioned)) return null;

  // Default: if they mention an entity, prefer details for "tell/show", else count
  if (wantsListLike(text) || isDetailsFollowUp(text) || /\bneed\b/.test(text)) {
    return buildDetailsPlan(mentioned, statusFilterFromText(mentioned, text));
  }

  if (
    /(how many|count|number|total|are there|do we have|we have|available|status)/.test(
      text
    )
  ) {
    return buildCountPlan(mentioned, statusFilterFromText(mentioned, text));
  }

  // Last resort for entity mentions: return a short list
  return buildDetailsPlan(mentioned, statusFilterFromText(mentioned, text));
};

const formatAnswer = (question, operation, data) => {
  if (operation.operation === "countDocuments") {
    const count = data?.count ?? 0;
    const label = operation.collection;
    if (operation.filter?.status) {
      const status = String(operation.filter.status).toLowerCase();
      return `You currently have ${count} ${status} ${label}.`;
    }
    if (operation.filter?.chargerType) {
      return `You currently have ${count} ${operation.filter.chargerType} chargers.`;
    }
    if (operation.filter?.isVerified === true) {
      return `There are currently ${count} verified users.`;
    }
    if (operation.filter?.isVerified === false) {
      return `There are currently ${count} unverified users.`;
    }
    if (label === "users") {
      return count === 1
        ? "There is currently 1 registered user."
        : `There are currently ${count} registered users.`;
    }
    if (label === "admins") {
      return count === 1
        ? "There is currently 1 admin account."
        : `There are currently ${count} admin accounts.`;
    }
    return count === 1
      ? `There is currently 1 ${label.replace(/s$/, "")}.`
      : `There are currently ${count} ${label}.`;
  }

  if (Array.isArray(data) && data.length === 0) {
    return "I couldn't find any matching records for that. Want to try a different question?";
  }

  if (
    Array.isArray(data) &&
    data[0]?.station &&
    typeof data[0]?.bookings === "number"
  ) {
    const top = data[0];
    return `Right now, ${top.station} leads with ${top.bookings} booking${top.bookings === 1 ? "" : "s"}.`;
  }

  if (
    Array.isArray(data) &&
    data[0]?.bookingId &&
    (operation.operation === "aggregate" || operation.operation === "find")
  ) {
    const n = data.length;
    const status = data[0]?.status ? String(data[0].status).toLowerCase() : "";
    if (n === 1) {
      const row = data[0];
      const typeLabel = row.chargerType && row.chargerType !== "—" ? `, ${row.chargerType}` : "";
      return (
        `Here are the details for ${status ? `${status} ` : ""}booking ${row.bookingId}: ` +
        `${row.user} at ${row.station} (${row.charger}${typeLabel}), ` +
        `${row.totalMinutes ?? "—"} minutes, status ${row.status}.`
      );
    }
    return status
      ? `Here are the details for ${n} ${status} bookings.`
      : `Here are the details for ${n} bookings.`;
  }

  if (operation.operation === "find" && Array.isArray(data)) {
    const label = operation.collection;
    const n = data.length;
    if (label === "users") {
      return n === 1
        ? "Here are the complete details for 1 registered user."
        : `Here are the complete details for ${n} registered users.`;
    }
    return n === 1
      ? `Here are the complete details for 1 ${label.replace(/s$/, "")}.`
      : `Here are the complete details for ${n} ${label}.`;
  }

  if (operation.operation === "aggregate" && Array.isArray(data)) {
    const n = data.length;
    if (data[0]?.chargerCode) {
      return n === 1
        ? "Here are the details for 1 charger."
        : `Here are the details for ${n} chargers.`;
    }
    return `I found ${n} result${n === 1 ? "" : "s"} for you.`;
  }

  if (Array.isArray(data)) {
    return `I found ${data.length} result${data.length === 1 ? "" : "s"} for you.`;
  }

  return "Here's what I found from your live data.";
};

const extractJson = (text) => {
  const cleaned = text
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");

  if (start === -1 || end === -1) {
    throw new AssistantError("AI did not return a valid JSON operation", 502);
  }

  return JSON.parse(cleaned.slice(start, end + 1));
};

const containsForbiddenKey = (value) => {
  if (Array.isArray(value)) return value.some(containsForbiddenKey);

  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, nested]) => {
      if (FORBIDDEN_KEYS.has(key)) return true;
      return containsForbiddenKey(nested);
    });
  }

  return false;
};

const reviveValue = (value) => {
  if (Array.isArray(value)) return value.map(reviveValue);

  if (value && typeof value === "object") {
    const result = {};
    for (const [key, nested] of Object.entries(value)) {
      result[key] = reviveValue(nested);
    }
    return result;
  }

  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}T/.test(value) || /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return date;
    }

    if (
      mongoose.Types.ObjectId.isValid(value) &&
      String(new mongoose.Types.ObjectId(value)) === value
    ) {
      return new mongoose.Types.ObjectId(value);
    }
  }

  return value;
};

export const validateMongoOperation = (operation) => {
  if (!operation || typeof operation !== "object") {
    throw new AssistantError("Invalid MongoDB operation", 502);
  }

  const { collection, operation: op } = operation;

  if (!ALLOWED_COLLECTIONS.includes(collection)) {
    throw new AssistantError(`Collection "${collection}" is not allowed`, 400);
  }

  if (!ALLOWED_OPERATIONS.includes(op)) {
    throw new AssistantError(
      `Operation "${op}" is not allowed. Only read operations are permitted`,
      400
    );
  }

  if (containsForbiddenKey(operation)) {
    throw new AssistantError("Operation contains forbidden operators or fields", 400);
  }

  if (op === "find") {
    operation.filter = reviveValue(operation.filter || {});
    operation.projection = operation.projection || {};
    operation.options = operation.options || {};
    operation.options.limit = Math.min(
      Number(operation.options.limit) || MAX_FIND_LIMIT,
      MAX_FIND_LIMIT
    );
    if (collection === "admins") operation.projection.password = 0;
  }

  if (op === "aggregate") {
    if (!Array.isArray(operation.pipeline)) {
      throw new AssistantError("Aggregate operation requires a pipeline array", 502);
    }

    operation.pipeline = reviveValue(operation.pipeline);
    const hasLimit = operation.pipeline.some(
      (stage) => stage && Object.prototype.hasOwnProperty.call(stage, "$limit")
    );

    if (!hasLimit) {
      operation.pipeline.push({ $limit: MAX_AGGREGATE_LIMIT });
    } else {
      operation.pipeline = operation.pipeline.map((stage) => {
        if (stage?.$limit) {
          return {
            $limit: Math.min(
              Number(stage.$limit) || MAX_AGGREGATE_LIMIT,
              MAX_AGGREGATE_LIMIT
            ),
          };
        }
        return stage;
      });
    }

    if (collection === "admins") {
      operation.pipeline.push({ $project: { password: 0 } });
    }
  }

  if (op === "countDocuments") {
    operation.filter = reviveValue(operation.filter || {});
  }

  return operation;
};

export const planAssistantResponse = async (
  question,
  { isFirstMessage = false, lastCollection = null } = {}
) => {
  const now = new Date().toISOString();

  const completion = await callChat({
    temperature: 0,
    max_tokens: 500,
    messages: [
      {
        role: "system",
        content: `You are Volty, the VoltReserve EV charging admin analyst.
Analyze the admin question, then return ONLY valid JSON (no markdown).

Step 1 — Understand intent (count, list/details, comparison, greeting, or unsupported).
Step 2 — Choose chat OR a READ-ONLY MongoDB plan.
Step 3 — Output JSON in one of these shapes:

Chat:
{"mode":"chat","reply":"friendly short reply"}

Count:
{"mode":"query","collection":"users","operation":"countDocuments","filter":{}}

Find:
{"mode":"query","collection":"users","operation":"find","filter":{},"projection":{"fullName":1,"mobile":1,"carModel":1,"registrationNumber":1,"isVerified":1},"options":{"limit":20,"sort":{"createdAt":-1}}}

Aggregate (preferred for bookings/chargers details and grouping):
{"mode":"query","collection":"bookings","operation":"aggregate","pipeline":[]}

Rules:
- Collections: ${ALLOWED_COLLECTIONS.join(", ")}
- Operations: ${ALLOWED_OPERATIONS.join(", ")}
- Greetings/thanks/bye/help 뿯↽ chat. isFirstMessage=${isFirstMessage}
- Data questions about users, admins, stations, chargers, bookings 뿯↽ query
- Follow-ups like "give details" with lastCollection=${lastCollection || "null"} 뿯↽ list that collection
- Booking/charger detail lists MUST use aggregate + $lookup (friendly names, not raw ObjectIds)
- Never invent data. Never write/update/delete.
- Now (ISO): ${now}

${DATABASE_SCHEMA}`,
      },
      { role: "user", content: `Admin question: ${question}` },
    ],
  });

  const content = getMessageText(completion);
  if (!content) {
    throw new AssistantError(
      "AI returned an empty analysis. Try another free model or wait and retry.",
      502
    );
  }

  const plan = extractJson(content);

  if (plan.mode === "chat") {
    if (!plan.reply || typeof plan.reply !== "string") {
      throw new AssistantError("AI returned an invalid chat reply", 502);
    }
    return { mode: "chat", reply: plan.reply.trim() };
  }

  if (plan.mode === "query") {
    const { mode, ...operation } = plan;
    return { mode: "query", operation: validateMongoOperation(operation) };
  }

  if (plan.collection && plan.operation) {
    return { mode: "query", operation: validateMongoOperation(plan) };
  }

  throw new AssistantError("AI did not return a valid assistant plan", 502);
};

const compactDataForReply = (data) => {
  if (data == null) return null;
  if (typeof data === "object" && !Array.isArray(data) && "count" in data) {
    return data;
  }
  if (!Array.isArray(data)) return data;

  return data.slice(0, 15).map((row) => {
    if (!row || typeof row !== "object") return row;
    const next = { ...row };
    delete next._id;
    delete next.__v;
    delete next.password;
    delete next.userId;
    delete next.stationId;
    delete next.chargerId;
    return next;
  });
};

export const composeAdminReply = async (question, operation, data) => {
  const fallback = formatAnswer(question, operation, data);
  const compact = compactDataForReply(data);

  try {
    const completion = await callChat({
      temperature: 0.2,
      max_tokens: 350,
      messages: [
        {
          role: "system",
          content: `You are Volty, a clear VoltReserve admin assistant.
Write a polished reply for the admin using ONLY the provided query results.
Rules:
- 1-4 short sentences, friendly and professional
- State key numbers/names clearly
- Do not invent records or IDs
- If results are empty, say so and suggest another question
- Do not mention MongoDB, JSON, pipelines, or ObjectIds
- If a table is useful, still lead with a plain-language summary`,
        },
        {
          role: "user",
          content: JSON.stringify({
            question,
            collection: operation?.collection,
            operation: operation?.operation,
            results: compact,
          }),
        },
      ],
    });

    const reply = getMessageText(completion);
    return reply || fallback;
  } catch {
    return fallback;
  }
};

const enrichOperation = (operation) => {
  if (!operation) return operation;

  if (operation.collection === "bookings" && operation.operation === "find") {
    return validateMongoOperation(
      buildBookingDetailsPlan(operation.filter || {}).operation
    );
  }

  if (operation.collection === "chargers" && operation.operation === "find") {
    return validateMongoOperation(
      buildChargerDetailsPlan(operation.filter || {}).operation
    );
  }

  return operation;
};

export const executeMongoOperation = async (operation) => {
  const db = mongoose.connection.db;
  if (!db) throw new AssistantError("Database is not connected", 503);

  const collection = db.collection(operation.collection);

  if (operation.operation === "find") {
    let cursor = collection.find(operation.filter || {}, {
      projection: operation.projection,
    });
    if (operation.options?.sort) cursor = cursor.sort(operation.options.sort);
    cursor = cursor.limit(operation.options?.limit || MAX_FIND_LIMIT);
    return cursor.toArray();
  }

  if (operation.operation === "aggregate") {
    return collection.aggregate(operation.pipeline).toArray();
  }

  if (operation.operation === "countDocuments") {
    const count = await collection.countDocuments(operation.filter || {});
    return { count };
  }

  throw new AssistantError("Unsupported operation", 400);
};

const runOverview = async (question = "") => {
  const db = mongoose.connection.db;
  if (!db) throw new AssistantError("Database is not connected", 503);

  const [
    users,
    admins,
    stations,
    activeStations,
    chargers,
    availableChargers,
    maintenanceChargers,
    bookings,
    upcomingBookings,
    activeBookings,
    completedBookings,
    cancelledBookings,
  ] = await Promise.all([
    db.collection("users").countDocuments({}),
    db.collection("admins").countDocuments({}),
    db.collection("stations").countDocuments({}),
    db.collection("stations").countDocuments({ status: "Active" }),
    db.collection("chargers").countDocuments({}),
    db.collection("chargers").countDocuments({ status: "Available" }),
    db.collection("chargers").countDocuments({ status: "Maintenance" }),
    db.collection("bookings").countDocuments({}),
    db.collection("bookings").countDocuments({ status: "Upcoming" }),
    db.collection("bookings").countDocuments({ status: "Active" }),
    db.collection("bookings").countDocuments({ status: "Completed" }),
    db.collection("bookings").countDocuments({ status: "Cancelled" }),
  ]);

  const data = {
    users,
    admins,
    stations,
    activeStations,
    chargers,
    availableChargers,
    maintenanceChargers,
    bookings,
    upcomingBookings,
    activeBookings,
    completedBookings,
    cancelledBookings,
  };

  const fallbackAnswer =
    `Here's a quick VoltReserve overview: ` +
    `${users} users, ${admins} admins, ${stations} stations (${activeStations} active), ` +
    `${chargers} chargers (${availableChargers} available, ${maintenanceChargers} in maintenance), ` +
    `and ${bookings} bookings (${upcomingBookings} upcoming, ${activeBookings} active, ${completedBookings} completed, ${cancelledBookings} cancelled).`;

  let answer = fallbackAnswer;
  try {
    answer = await composeAdminReply(
      question || "system overview",
      { collection: "overview", operation: "summary" },
      data
    );
  } catch {
    answer = fallbackAnswer;
  }

  return {
    answer,
    operation: { collection: "overview", operation: "summary" },
    data,
  };
};

const finalizeQueryPlan = async (
  plan,
  question = "",
  { useAiReply = false } = {}
) => {
  if (plan.mode === "overview") {
    return runOverview(question);
  }

  if (plan.mode === "chat") {
    return { answer: plan.reply, operation: null, data: null };
  }

  let operation = validateMongoOperation(plan.operation);
  operation = enrichOperation(operation);
  const data = await executeMongoOperation(operation);

  const answer = useAiReply
    ? await composeAdminReply(question, operation, data)
    : formatAnswer(question, operation, data);

  return {
    answer,
    operation: {
      collection: operation.collection,
      operation: operation.operation,
    },
    data,
  };
};

export const askAdminAssistant = async (
  question,
  { isFirstMessage = false, lastCollection = null } = {}
) => {
  // Instant greetings only - everything else goes through Analyze -> Query -> Reply
  const quickReply = getQuickChatReply(question, { isFirstMessage });
  if (quickReply) {
    return { answer: quickReply, operation: null, data: null };
  }

  // 1) Analyze with AI -> 2) Run query -> 3) Compose proper admin reply
  try {
    const plan = await planAssistantResponse(question, {
      isFirstMessage,
      lastCollection,
    });
    return finalizeQueryPlan(plan, question, { useAiReply: true });
  } catch (error) {
    // Fallback when OpenRouter is rate-limited or empty: keyword -> MongoDB -> coded reply
    const fallback =
      matchDirectQuery(question, { lastCollection }) ||
      matchHeuristicQuery(question, { lastCollection });

    if (fallback) {
      return finalizeQueryPlan(fallback, question, { useAiReply: false });
    }

    if (
      error.status === 429 ||
      String(error.message || "").includes("rate limit")
    ) {
      throw new AssistantError(
        'AI is temporarily rate-limited. Wait 1-2 minutes, or ask a clearer EV data question like "How many upcoming bookings?"',
        429
      );
    }

    throw error;
  }
};
