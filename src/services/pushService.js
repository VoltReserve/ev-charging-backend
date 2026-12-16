import { createRequire } from "module";
import PushSubscription from "../models/PushSubscription.js";

const require = createRequire(import.meta.url);
const webpush = require("web-push");

let configured = false;

const cleanEnv = (value) => {
  if (!value) return "";
  const trimmed = String(value).trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
};

const configureWebPush = () => {
  const publicKey = cleanEnv(process.env.VAPID_PUBLIC_KEY);
  const privateKey = cleanEnv(process.env.VAPID_PRIVATE_KEY);
  const subject =
    cleanEnv(process.env.VAPID_SUBJECT) ||
    cleanEnv(process.env.CLIENT_URL) ||
    "mailto:admin@voltreserve.local";

  if (!publicKey || !privateKey) {
    configured = false;
    return false;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    configured = true;
    return true;
  } catch (error) {
    configured = false;
    console.error("Web Push VAPID setup failed:", error.message);
    return false;
  }
};

export const isPushConfigured = () => {
  if (!configured) configureWebPush();
  return configured;
};

export const getVapidPublicKey = () => process.env.VAPID_PUBLIC_KEY || null;

const toWebPushSubscription = (doc) => ({
  endpoint: doc.endpoint,
  keys: {
    p256dh: doc.keys.p256dh,
    auth: doc.keys.auth,
  },
});

export const upsertSubscription = async ({
  role,
  ownerId,
  endpoint,
  keys,
  userAgent = "",
}) => {
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error("Invalid push subscription");
  }

  return PushSubscription.findOneAndUpdate(
    { endpoint },
    {
      role,
      ownerId,
      endpoint,
      keys: {
        p256dh: keys.p256dh,
        auth: keys.auth,
      },
      userAgent,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

export const removeSubscription = async ({ endpoint, ownerId, role }) => {
  const filter = { endpoint };
  if (ownerId) filter.ownerId = ownerId;
  if (role) filter.role = role;
  return PushSubscription.deleteOne(filter);
};

const sendToDocs = async (docs, payload) => {
  if (!isPushConfigured() || !docs.length) {
    return { sent: 0, failed: 0 };
  }

  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  let sent = 0;
  let failed = 0;

  await Promise.all(
    docs.map(async (doc) => {
      try {
        await webpush.sendNotification(toWebPushSubscription(doc), body);
        sent += 1;
      } catch (error) {
        failed += 1;
        const status = error?.statusCode;
        if (status === 404 || status === 410) {
          await PushSubscription.deleteOne({ _id: doc._id });
        } else {
          console.error("Push send failed:", error?.message || error);
        }
      }
    })
  );

  return { sent, failed };
};

export const sendPushToOwner = async ({ role, ownerId, payload }) => {
  if (!isPushConfigured() || !ownerId) return { sent: 0, failed: 0 };
  const docs = await PushSubscription.find({ role, ownerId });
  return sendToDocs(docs, payload);
};

export const sendPushToRole = async ({ role, payload }) => {
  if (!isPushConfigured()) return { sent: 0, failed: 0 };
  const docs = await PushSubscription.find({ role });
  return sendToDocs(docs, payload);
};

export const buildNotification = ({
  title,
  body,
  url = "/",
  tag,
  data = {},
}) => ({
  title,
  body,
  url,
  tag,
  data,
});
