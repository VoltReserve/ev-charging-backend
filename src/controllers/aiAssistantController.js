import { askAdminAssistant } from "../services/aiAssistantService.js";

export const askAssistant = async (req, res) => {
  try {
    const { question, isFirstMessage = false, lastCollection = null } = req.body;

    if (!question || typeof question !== "string" || !question.trim()) {
      return res.status(400).json({
        success: false,
        message: "Question is required",
      });
    }

    if (question.trim().length > 500) {
      return res.status(400).json({
        success: false,
        message: "Question is too long (max 500 characters)",
      });
    }

    const allowedLast =
      typeof lastCollection === "string" &&
      ["users", "stations", "chargers", "bookings", "admins"].includes(
        lastCollection
      )
        ? lastCollection
        : null;

    const result = await askAdminAssistant(question.trim(), {
      isFirstMessage: Boolean(isFirstMessage),
      lastCollection: allowedLast,
    });

    res.status(200).json({
      success: true,
      question: question.trim(),
      answer: result.answer,
      meta: result.operation
        ? {
            collection: result.operation.collection,
            operation: result.operation.operation,
          }
        : null,
      data: result.data,
    });
  } catch (error) {
    const message = error.message || "Failed to process assistant request";
    let status = error.status || 500;

    if (message.includes("OPENAI_API_KEY")) status = 503;
    if (message.includes("429") || error.status === 429) status = 429;

    res.status(status).json({
      success: false,
      message,
    });
  }
};