import {
  getVapidPublicKey,
  isPushConfigured,
  removeSubscription,
  upsertSubscription,
} from "../services/pushService.js";

export const getPublicKey = async (_req, res) => {
  const publicKey = getVapidPublicKey();
  if (!publicKey || !isPushConfigured()) {
    return res.status(503).json({
      success: false,
      message: "Push notifications are not configured",
    });
  }

  return res.status(200).json({
    success: true,
    publicKey,
  });
};

export const subscribe = async (req, res) => {
  try {
    if (!isPushConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Push notifications are not configured",
      });
    }

    const { endpoint, keys } = req.body || {};
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({
        success: false,
        message: "endpoint and keys (p256dh, auth) are required",
      });
    }

    await upsertSubscription({
      role: req.user.role,
      ownerId: req.user.id,
      endpoint,
      keys,
      userAgent: req.headers["user-agent"] || "",
    });

    return res.status(200).json({
      success: true,
      message: "Push subscription saved",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const unsubscribe = async (req, res) => {
  try {
    const { endpoint } = req.body || {};
    if (!endpoint) {
      return res.status(400).json({
        success: false,
        message: "endpoint is required",
      });
    }

    await removeSubscription({
      endpoint,
      ownerId: req.user.id,
      role: req.user.role,
    });

    return res.status(200).json({
      success: true,
      message: "Push subscription removed",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
